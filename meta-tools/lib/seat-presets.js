/**
 * Seat presets — one Agent preset per registered seat, composed from seat.json.
 *
 * Why: a preset's `plugins` own the model-visible tool face (the shipped
 * presets/standard.patch.yml mounts tool-fs, tool-pwsh, workflow-ptc, ... row by
 * row). Before this module a seat's `tools` list was a dispatch-side promise with
 * no host-side effect. Composing a preset per seat makes the same list structural:
 * an agent created under `seat-<id>` cannot see the rows the seat did not mount.
 *
 * Contract notes (DSH 0.2.2-rc.5):
 *   - the registry service is `agentPresets`, `register(definition)` is async and
 *     throws on a duplicate id, so every registration is caught and reported;
 *   - preset changes apply to NEW Agents only (existing Agents keep their composition);
 *   - tools registered by HOST-level rows (MCP servers, godot-files, this plugin's
 *     own meta_* tools) stay registered in every scope, so mounting rows alone
 *     cannot shrink a seat. Each seat preset therefore also mounts its own PTC root
 *   - the host `PresetDefinition` is { id, name?, description?, order?, plugins }
 *     only (dsh-agent-preset-registry 0.2.3-alpha.3), and no host package maps a
 *     preset to a model: a preset CANNOT state a model or a reasoning effort. The
 *     seat's provider/model/think therefore stay dispatch arguments (OWLE 3.25);
 *   - the seat body (SEAT.md) is mounted as the preset persona prefix, so a child
 *     started under `seat-<id>` gets its unique prompt from the composition.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { listSeats, readSeat } from "./seats.js";

/** Prefix that keeps seat presets apart from the shipped `standard`/`ptc` ones. */
export const SEAT_PRESET_PREFIX = "seat-";

/** Row that owns read / write / edit / read_image. */
const TOOL_FS = { id: "tool-fs", name: "@deepseek-ai/dsh-tool-fs" };
/** Rows for glob / grep / working_directory. */
const TOOL_FS_SEARCH = {
    id: "tool-fs-search",
    name: "@deepseek-ai/dsh-tool-fs-search",
    // This build's schema requires the key; mounting the row bare fails preset activation.
    config: { sampleOverCapGlobResults: false },
};
/** Rows for job_output / job_list / job_kill. */
const TOOL_JOBS = { id: "tool-jobs", name: "@deepseek-ai/dsh-tool-jobs" };
/** Rows for pwsh. */
const TOOL_PWSH = { id: "tool-pwsh", name: "@deepseek-ai/dsh-tool-pwsh" };
/** Rows for web_fetch; search stays off in this deployment (Owner ruling). */
const TOOL_WEB = {
    id: "tool-web",
    name: "@deepseek-ai/dsh-tool-web",
    config: { search: false, fetch: true, searchTimeoutMs: 60000 },
};
/** Rows for bash (kept out of the default map: the Windows host has no bash). */
const TOOL_BASH = { id: "tool-bash", name: "@deepseek-ai/dsh-tool-bash" };
/** Rows for ask_user_question. */
const TOOL_ASK_USER = { id: "tool-ask-user", name: "@deepseek-ai/dsh-tool-ask-user" };
/** Skill catalog rows mounted only by seats that declare business skills. */
const TOOL_SKILL_FS = { id: "skill-filesystem", name: "@deepseek-ai/dsh-skill-filesystem" };
const TOOL_SKILL = { id: "tool-skill", name: "@deepseek-ai/dsh-tool-skill" };
/** Preset-row plugin that gates unlockable tools until their skill loads. */
export const SEAT_POLICY_ROW = { id: "seat-skill-policy", name: "@dinwlooc/dsh-meta-tools/seat-policy" };
const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEAT_TOOL_NAME_RE = /^[a-z][a-z0-9_-]{0,40}$/;

/**
 * Root registry that makes the seat's face `run_code` plus generated declarations.
 * Seat children therefore pay for one transport and the named tools in their SDK,
 * not for every host-level schema; the rest stays discoverable through the bridge.
 */
const TOOL_PTC = { id: "tool-registry-ptc", name: "@deepseek-ai/dsh-tool-registry-ptc" };
/**
 * Model-facing tool name → the preset row that provides it.
 * A name here is a row this plugin is willing to mount; anything absent (MCP
 * tools, godot-files, meta_*) is host-level and out of scope by construction.
 */
export const TOOL_ROWS = Object.freeze({
    read: TOOL_FS,
    write: TOOL_FS,
    edit: TOOL_FS,
    read_image: TOOL_FS,
    glob: TOOL_FS_SEARCH,
    grep: TOOL_FS_SEARCH,
    working_directory: TOOL_FS_SEARCH,
    job_output: TOOL_JOBS,
    job_list: TOOL_JOBS,
    job_kill: TOOL_JOBS,
    pwsh: TOOL_PWSH,
    web_fetch: TOOL_WEB,
    bash: TOOL_BASH,
    ask_user_question: TOOL_ASK_USER,
});

/**
 * One `tool-fs` row stands behind four separate tools, so mounting it for `read`
 * would hand the seat `write`, `edit`, `apply_patch` and `read_image` as well.
 * The row is therefore built with its own switches closed to everything the seat
 * did not declare.
 * @param declared every declared tool name of the seat
 * @returns the tool-fs row narrowed to the declared names
 */
function toolFsRow(declared) {
    const has = (name) => declared.includes(name);
    return {
        id: "tool-fs",
        name: "@deepseek-ai/dsh-tool-fs",
        config: {
            read: has("read"),
            write: has("write"),
            edit: has("edit"),
            applyPatch: has("edit"),
            readImage: has("read_image"),
        },
    };
}

/** Identity preamble every seat child receives before its own body. */
const PERSONA_PREFIX = "You are a delegated seat agent: the seat body below is your contract; the task prompt carries the work. "
    + "Do the assigned work with the tools you have; do not delegate further.";

/**
 * Rows every seat preset needs: identity, workspace instructions, clock, compaction.
 * @param seatBody the seat's SEAT.md text, or "" when the file is absent
 * @returns preset rows
 */
function baseRows(seatBody) {
    const prefix = seatBody === "" ? PERSONA_PREFIX : PERSONA_PREFIX + "\n\n" + seatBody;
    return [
        { id: "persona", name: "@deepseek-ai/dsh-persona", config: { prefix } },
        { id: "agent-instructions", name: "@deepseek-ai/dsh-agent-instructions", config: { maxBytes: 65536 } },
        { id: "time-context", name: "@deepseek-ai/dsh-time-context" },
        {
            id: "compaction",
            name: "cordis:group",
            group: true,
            isolate: { compaction: true, toolResultPruner: true },
            config: [
                { id: "compaction-basic", name: "@deepseek-ai/dsh-compaction-basic" },
                { id: "command-compact", name: "@deepseek-ai/dsh-command-compact" },
                {
                    id: "tool-result-pruner",
                    name: "@deepseek-ai/dsh-compaction-tool-result-pruner",
                    config: { thresholdChars: 8192, headChars: 4096, tailChars: 1024 },
                },
            ],
        },
    ];
}

/**
 * One seat's body text: options.readBody wins, else options.libRoot reads SEAT.md.
 * A missing or unreadable body yields "" (the child gets the generic preamble).
 * @param seat seat metadata from listSeats()
 * @param options build options
 * @returns SEAT.md text without BOM and outer blank lines, or ""
 */
function seatBodyOf(seat, options) {
    try {
        const read = typeof options.readBody === "function"
            ? options.readBody
            : (typeof options.libRoot === "string" ? (s) => readSeat(options.libRoot, s.id)?.text : undefined);
        const body = typeof read === "function" ? read(seat) : undefined;
        return typeof body === "string" ? neutralizePlaceholders(body.replace(/^\uFEFF+/, "").trim()) : "";
    } catch {
        return "";
    }
}
/**
 * Keep `{{NAME}}` out of the persona section: the host renders persona as a prompt
 * variable template, so an uppercase or underscore name fails the whole turn. The
 * seat body is a dispatch template — its real values arrive in the task prompt.
 * @param text raw seat body
 * @returns the same text with double-brace placeholders bracketed
 */
function neutralizePlaceholders(text) {
    return text.replace(/\{\{([^{}]*)\}\}/g, "[[$1]]");
}

/** Preset id for one seat. */
export function seatPresetId(seatId) {
    return SEAT_PRESET_PREFIX + seatId;
}

/**
 * Rows for one seat's declared tool names, deduplicated and in declaration order.
 * Unknown names are reported, never invented: a name this table cannot map is
 * either a host-level tool (it comes for free) or a typo.
 * @param tools declared tool names
 * @returns {{rows: object[], unmapped: string[]}}
 */
export function rowsForTools(tools) {
    const rows = [];
    const unmapped = [];
    const seen = new Set();
    const accepted = new Set();
    const declared = (Array.isArray(tools) ? tools : []).filter((name) => typeof name === "string" && name !== "");
    for (const name of declared) {
        if (typeof name !== "string" || name === "") continue;
        const row = TOOL_ROWS[name];
        if (row === undefined) { if (!unmapped.includes(name)) unmapped.push(name); continue; }
        accepted.add(name);
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        rows.push(row.id === TOOL_FS.id ? toolFsRow(declared) : { ...row });
    }
    return { rows, unmapped, accepted: [...accepted] };
}

/** Read a skill name from a SKILL.md frontmatter, falling back to the directory name. */
function skillNameFromFile(file, fallback) {
    try {
        const text = readFileSync(file, "utf8").replace(/^\uFEFF+/, "");
        const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
        if (block !== null) {
            const name = /^name:\s*['"]?([^'"\r\n]+)['"]?\s*$/m.exec(block[1]);
            const value = name !== null ? name[1].trim() : "";
            if (SKILL_NAME_RE.test(value)) return value;
        }
    } catch { /* fall back to the folder name */ }
    return SKILL_NAME_RE.test(fallback) ? fallback : "";
}

/** Names of business skills discoverable under skillsDir (bundle SKILL.md or flat <name>.md). */
export function listBusinessSkillNames(skillsDir) {
    let entries;
    try { entries = readdirSync(skillsDir, { withFileTypes: true }); } catch { return []; }
    const names = [];
    for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const bundle = join(skillsDir, entry.name, "SKILL.md");
        const flat = join(skillsDir, entry.name, entry.name + ".md");
        const file = existsSync(bundle) ? bundle : existsSync(flat) ? flat : "";
        if (file === "") continue;
        const name = skillNameFromFile(file, entry.name);
        if (name !== "") names.push(name);
    }
    return [...new Set(names)].sort();
}

/** Resolve the business skill root from a seat-preset build option. */
export function seatSkillsDirOf(options = {}) {
    const raw = typeof options.skillsDir === "string" && options.skillsDir !== "" ? options.skillsDir : "business-skills";
    return isAbsolute(raw) ? raw : join(typeof options.libRoot === "string" ? options.libRoot : "", raw);
}

/**
 * Build one preset definition per seat that declares tools.
 * @param seats seats as returned by listSeats()
 * @param options.orderBase first roster order to use
 * @returns {{definitions: object[], skipped: object[]}}
 */
export function buildSeatPresets(seats, options = {}) {
    const orderBase = Number.isInteger(options.orderBase) ? options.orderBase : 40;
    const definitions = [];
    const skipped = [];
    const skillsDir = seatSkillsDirOf(options);
    let businessNames;
    const allBusinessNames = () => {
        if (businessNames === undefined) businessNames = listBusinessSkillNames(skillsDir);
        return businessNames;
    };
    for (const seat of Array.isArray(seats) ? seats : []) {
        const id = typeof seat?.id === "string" ? seat.id : "";
        const baseTools = Array.isArray(seat?.tools) ? seat.tools.filter((name) => typeof name === "string" && name !== "") : [];
        const skills = Array.isArray(seat?.skills) ? seat.skills.filter((name) => typeof name === "string" && SKILL_NAME_RE.test(name)) : [];
        const skillUnlocks = seat?.skillUnlocks !== null && typeof seat?.skillUnlocks === "object" && !Array.isArray(seat.skillUnlocks) ? seat.skillUnlocks : {};
        const visibleSkills = new Set(skills);
        const unlockedTools = [...new Set(Object.entries(skillUnlocks)
            .filter(([skill]) => visibleSkills.has(skill))
            .flatMap(([, value]) => (Array.isArray(value) ? value : []))
            .filter((name) => typeof name === "string" && SEAT_TOOL_NAME_RE.test(name)))];
        const tools = [...new Set([...baseTools, ...unlockedTools])];
        if (id === "" || (tools.length === 0 && skills.length === 0)) { skipped.push({ id, reason: "no tools declared" }); continue; }
        const { rows, unmapped } = rowsForTools(tools);
        if (rows.length === 0 && skills.length === 0) { skipped.push({ id, reason: "no row maps the declared tools", unmapped }); continue; }
        const skillRows = [];
        if (skills.length > 0) {
            const allowed = new Set(skills);
            const known = new Set([...allBusinessNames(), ...(Array.isArray(options.globalSkills) ? options.globalSkills : [])]);
            const excludedSkills = [...known].filter((name) => !allowed.has(name)).sort();
            const locked = {};
            for (const [skill, value] of Object.entries(skillUnlocks)) {
                if (!allowed.has(skill)) continue;
                for (const tool of Array.isArray(value) ? value : []) {
                    if (typeof tool !== "string" || !SEAT_TOOL_NAME_RE.test(tool) || baseTools.includes(tool)) continue;
                    const owners = locked[tool] ?? (locked[tool] = []);
                    if (!owners.includes(skill)) owners.push(skill);
                }
            }
            skillRows.push(
                { ...TOOL_SKILL_FS, config: { providerName: "seat-" + id + "-skills", includeDefaultRoots: false, customSkillDirs: [skillsDir] } },
                { ...TOOL_SKILL, config: { excludedSkills } },
                { ...SEAT_POLICY_ROW, config: { skills, locked } },
            );
        }
        const seatBody = seatBodyOf(seat, options);
        const description = typeof seat.description === "string" && seat.description !== ""
            ? seat.description.slice(0, 180)
            : "Seat " + id;
        definitions.push({
            id: seatPresetId(id),
            name: "席位 · " + id,
            description,
            order: orderBase + definitions.length,
            plugins: [...baseRows(seatBody).map((row) => cloneRow(row)), ...rows, ...skillRows, { ...TOOL_PTC }],
            // No model here: the host PresetDefinition has no such field, so the
            // seat's strength travels with the dispatch (OWLE 3.25).
            seatBodyMounted: seatBody !== "",
            unmapped,
        });
    }
    return { definitions, skipped };
}

function cloneRow(row) {
    return JSON.parse(JSON.stringify(row));
}

/**
 * Where the registry keeps the book of definitions this plugin registered.
 * It lives on the service object, not in this module, so a RELOADED plugin
 * instance can still find and unregister its predecessor's definitions — the
 * registry refuses a duplicate id, and a stale definition otherwise survives
 * every reload until the process restarts.
 */
const BOOK = Symbol.for("dsh-meta-tools.seat-preset-book");

/** The book on one registry service, created on first use. */
function bookOf(registry) {
    const existing = registry[BOOK];
    if (existing instanceof Map) return existing;
    const book = new Map();
    try {
        Object.defineProperty(registry, BOOK, { value: book, enumerable: false, configurable: true });
    } catch {
        /* frozen service: the caller falls back to idempotent re-registration */
    }
    return registry[BOOK] instanceof Map ? registry[BOOK] : book;
}

/** What has to change for a definition to be re-registered. */
function signatureOf(definition) {
    return JSON.stringify({
        name: definition.name,
        description: definition.description,
        order: definition.order,
        plugins: definition.plugins,
    });
}

/**
 * Register every seat preset on the host registry, feature-detected and
 * replace-aware: an unchanged definition is left alone, a changed one is
 * unregistered through its own disposer and registered again.
 * A host without `agentPresets` keeps every other meta-tools feature.
 * @param ctx plugin context
 * @param seats seats as returned by listSeats()
 * @param options.logger optional logger (defaults to ctx.logger)
 * @returns {Promise<{registered: string[], activated: string[], unchanged: string[], failed: object[]}>}
 */
export async function registerSeatPresets(ctx, seats, options = {}) {
    const result = { registered: [], activated: [], unchanged: [], failed: [] };
    const logger = options.logger ?? ctx?.logger;
    const built = buildSeatPresets(seats, options);
    for (const definition of built.definitions) {
        if (definition.unmapped.length > 0) {
            safeWarn(logger, "[seat-presets] " + definition.id + " leaves host-level tools as-is: "
                + definition.unmapped.join(", "));
        }
    }
    for (const entry of built.skipped) result.failed.push(entry);
    let registry;
    try {
        registry = ctx?.get ? ctx.get("agentPresets") : undefined;
    } catch {
        registry = undefined;
    }
    const usable = registry !== undefined && registry !== null && typeof registry.register === "function";
    const book = usable ? bookOf(registry) : null;
    if (usable) {
        for (const definition of built.definitions) {
            const signature = signatureOf(definition);
            const prior = book.get(definition.id);
            if (prior !== undefined && prior.signature === signature) {
                result.registered.push(definition.id);
                result.unchanged.push(definition.id);
                continue;
            }
            if (prior !== undefined) {
                try {
                    await prior.dispose();
                } catch (error) {
                    safeWarn(logger, "[seat-presets] " + definition.id + " unregister failed: " + messageOf(error));
                }
                book.delete(definition.id);
            }
            const payload = {
                id: definition.id,
                name: definition.name,
                description: definition.description,
                order: definition.order,
                plugins: definition.plugins,
            };
            try {
                const dispose = await registry.register(payload);
                book.set(definition.id, { signature, dispose });
                result.registered.push(definition.id);
                result.activated.push(definition.id);
            } catch (error) {
                const reason = messageOf(error);
                const stale = /duplicate agent preset/i.test(reason);
                if (stale) {
                    safeWarn(logger, "[seat-presets] " + definition.id + " still holds a definition registered by an "
                        + "earlier plugin instance and cannot be replaced; restart the app to apply the current one");
                } else {
                    safeWarn(logger, "[seat-presets] " + definition.id + " registration failed: " + reason);
                }
                result.failed.push({ id: definition.id, reason, stale });
            }
        }
    } else {
        result.registered.push(...built.definitions.map((definition) => definition.id));
    }
    lastReport = {
        at: new Date().toISOString(),
        registry: usable ? "agentPresets" : "absent",
        registered: [...result.registered],
        activated: [...result.activated],
        unchanged: [...result.unchanged],
        failed: [...result.failed],
        skipped: [...built.skipped],
    };
    return result;
}

function safeWarn(logger, text) {
    try { logger?.warn?.(text); } catch { /* never take the plugin down */ }
}

function messageOf(error) {
    return error instanceof Error ? error.message : String(error);
}

/** Last registration report, for the settings route (diagnostics, not a control surface). */
let lastReport = null;

/** The most recent registration outcome, or null before the first call. */
export function lastSeatPresetReport() {
    return lastReport;
}

/** Reads the registry from disk and registers; the apply() convenience entry. */
export async function installSeatPresets(ctx, libRootAbs, options = {}) {
    const seats = listSeats(libRootAbs);
    const rawDir = typeof options.seatSkillsDir === "string" && options.seatSkillsDir !== "" ? options.seatSkillsDir : "business-skills";
    const skillsDir = isAbsolute(rawDir) ? rawDir : join(libRootAbs, rawDir);
    let globalSkills = [];
    try {
        const skills = ctx?.get?.("skills") ?? ctx?.skills;
        if (typeof skills?.list === "function") {
            const list = await skills.list({ cwd: dirname(libRootAbs) });
            if (Array.isArray(list)) globalSkills = list.map((entry) => entry?.name).filter((name) => typeof name === "string" && name !== "");
        }
    } catch { /* no global skill layer: the isolated seat provider still works */ }
    return registerSeatPresets(ctx, seats, { libRoot: libRootAbs, skillsDir, globalSkills });
}
