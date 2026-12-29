// dsh-meta-tools · tool-search integration (vendored engine + session-frozen manifest).
//
// WHY: the catalog manifest rides the runtime-context channel. Whenever its text
// changes (a tool warms, a plugin installs or uninstalls), the agent loop appends a
// FULL runtime-context snapshot to history. Freezing the manifest for the lifetime
// of one session keeps that channel byte-stable: zero re-entry per session.
// Sessions are assumed disposable, so a stale listing is cheaper than a re-push.
//
// Freeze granularity: one key per session id (fallback: the assemble scope object).
// The first assembly that carries a NON-EMPTY manifest records it verbatim; every
// later assembly reuses it even if the registry or the warm set changed. A session
// that starts below the disclosure threshold freezes nothing and keeps behaving
// live until a manifest actually exists, then freezes it once.
//
// Tools that appear after the freeze stay discoverable through tool_search: the
// search path reads the live registry, only the listing text is frozen.

import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { RuntimeConfigStore, ToolSearchConfigSchema } from "./tools/config.js";
import { ToolSearchEngine } from "./tools/engine.js";
import { BRIDGE_NAMES, registerBridgeTools } from "./tools/bridge.js";
import { MANAGEMENT_NAMES, registerManagementTools } from "./tools/setup.js";
import { MANIFEST_CONTEXT } from "./tools/disclosure.js";
import { SDK_SECTION } from "./tools/sdk.js";
import { PTC_TRANSPORT_TOOL } from "./tools/ptc.js";
import { matches } from "./skill-visibility.js";

/**
 * Names-only catalog (Owner ruling 2026-12-08): EVERY deferred entry is listed by name
 * alone. A precise tool name is enough to judge applicability, and the description is
 * fetched on demand through `tool_describe`, so cold starts stop paying for prose.
 * This replaces the earlier per-tool allowlist (2026-11-13/11-16), which left most
 * entries with a description and made the catalog cost depend on curation.
 */
export function collapseNamesOnly(manifest) {
    if (typeof manifest !== "string" || manifest === "") return manifest;
    // Tool names may contain hyphens (MCP servers, godot-files) and dots; names-only
    // must collapse every deferred entry, not just plain snake_case ones.
    const re = /^- ([A-Za-z_][A-Za-z0-9_.-]*): /;
    return manifest.split("\n").map((line) => {
        const match = re.exec(line);
        return match ? "- " + match[1] : line;
    }).join("\n");
}

/** Apply the name-only listing to every manifest context in an assembly. */
export function applyNamesOnly(assembly) {
    if (!assembly || !Array.isArray(assembly.contexts)) return assembly;
    let changed = false;
    const contexts = assembly.contexts.map((entry) => {
        if (!entry || entry.name !== MANIFEST_CONTEXT) return entry;
        const text = collapseNamesOnly(entry.text);
        if (text === entry.text) return entry;
        changed = true;
        return { ...entry, text };
    });
    return changed ? { ...assembly, contexts } : assembly;
}
/** run_code and the bridge itself are never invoked through the bridge. */
const BLOCKED_FROM_BRIDGE = new Set([...BRIDGE_NAMES, ...MANAGEMENT_NAMES, "skill", PTC_TRANSPORT_TOOL]);

/** Mirror of the upstream schema defaults (the vendored engine reads these fields). */
const TUNING = {
    enabled: "auto",
    thresholdPct: 5,
    listingMaxTokens: 4000,
    contextWindow: 128000,
    searchDefaultLimit: 5,
    maxSearchLimit: 20,
    minCatalogSize: 12,
    configScope: "auto",
    core: ["todo_write"],
    matcherTimeoutMs: 15000,
    maxWarmTools: 8,
};

const GLOBAL_KEY = Symbol("no-scope");

/** Validate the static tuning through the vendored schema, falling back to TUNING. */
function resolveTuning() {
    try {
        return { ...TUNING, ...ToolSearchConfigSchema({ ...TUNING }) };
    } catch {
        return { ...TUNING };
    }
}

/** Freeze key: the session id when the host exposes one, else the scope identity. */
function sessionIdOf(scope) {
    const candidates = [scope?.session?.id, scope?.agent?.session?.id, scope?.sessionId];
    for (const id of candidates) if (typeof id === "string" && id !== "") return id;
    return undefined;
}

function scopeKey(scope) {
    const id = sessionIdOf(scope);
    if (id !== undefined) return "session:" + id;
    if (scope && typeof scope === "object") return scope;
    return GLOBAL_KEY;
}

/**
 * What the freeze is keyed on. The hook hands `context` ({ agent, scope? }); keying on
 * `context.scope` alone silently disabled the freeze (every assembly a fresh key).
 */
function freezeScopeOf(context) {
    const scope = context?.scope;
    if (sessionIdOf(scope) !== undefined) return scope;
    return scope ?? context?.agent ?? context;
}

/** The rendered SDK declaration block of an assembly (undefined when absent). */
function sdkTextOf(assembly) {
    const sections = assembly?.sections;
    if (!Array.isArray(sections)) return undefined;
    return sections.find((entry) => entry && entry.name === SDK_SECTION)?.text;
}

/** All catalog entries currently in an assembly (two engines would leave two). */
function catalogsOf(contexts) {
    return contexts.filter((entry) => entry && entry.name === MANIFEST_CONTEXT);
}

/**
 * Force the assembly manifest to the frozen text for this scope.
 * Also collapses duplicate catalog contexts, so a stray second engine can never
 * reintroduce a second, drifting listing. Pure for an already-frozen scope: no
 * other context is added, removed or edited.
 * @param {object} assembled settled assembly whose contexts carry the manifest
 * @param {object|undefined} scope the assemble scope (agent)
 * @param {Map} frozen scope key -> manifest text captured on first non-empty assembly
 * @returns {object} the assembly to hand to the agent loop
 */
export function freezeManifest(assembled, scope, frozen) {
    if (!assembled || !Array.isArray(assembled.contexts)) return assembled;
    const key = scopeKey(scope);
    const catalogs = catalogsOf(assembled.contexts);
    const current = catalogs.length > 0 ? catalogs[0].text : "";
    let contexts = assembled.contexts;
    if (catalogs.length > 1) {
        const keep = catalogs[0];
        contexts = contexts.filter((entry) => entry.name !== MANIFEST_CONTEXT || entry === keep);
    }
    const unchangedShape = contexts === assembled.contexts;
    if (!frozen.has(key)) {
        // Freeze the WHOLE face (tool table + manifest), not just the listing text:
        // tier/warm churn otherwise rewrites the tool table and re-pushes the prompt.
        if (current !== "") frozen.set(key, { text: current, tools: assembled.tools, sdk: sdkTextOf(assembled) });
        return unchangedShape ? assembled : { ...assembled, contexts };
    }
    const stored = frozen.get(key);
    const want = typeof stored === "string" ? stored : stored.text;
    const frozenTools = typeof stored === "object" && stored !== null && "tools" in stored ? stored.tools : undefined;
    const frozenSdk = typeof stored === "object" && stored !== null && "sdk" in stored ? stored.sdk : undefined;
    const at = contexts.findIndex((entry) => entry && entry.name === MANIFEST_CONTEXT);
    const textSame = (at >= 0 ? contexts[at].text : "") === want;
    const toolsSame = frozenTools === undefined || assembled.tools === frozenTools;
    const sdkText = sdkTextOf(assembled);
    const sdkSame = frozenSdk === undefined || sdkText === undefined || sdkText === frozenSdk;
    if (textSame && toolsSame && sdkSame) {
        return unchangedShape ? assembled : { ...assembled, contexts };
    }
    if (at >= 0) {
        contexts = contexts.map((entry, index) => (index === at ? { ...entry, text: want } : entry));
    } else {
        contexts = [...contexts, { name: MANIFEST_CONTEXT, text: want }];
    }
    // The SDK declaration block is rendered from the live registry on every assembly;
    // without restoring it, one newly registered tool grows the system prompt again.
    let sections = assembled.sections;
    if (frozenSdk !== undefined && Array.isArray(sections)) {
        sections = sections.map((entry) => (entry && entry.name === SDK_SECTION ? { ...entry, text: frozenSdk } : entry));
    }
    const next = { ...assembled, contexts };
    if (sections !== undefined && sections !== assembled.sections) next.sections = sections;
    if (frozenTools !== undefined) next.tools = frozenTools;
    return next;
}

/**
 * Build the engine and the frozen-manifest registry without touching the plugin context.
 * @param {object} ctx plugin context (needs tools, and logger for warnings)
 * @returns {{engine: object, frozen: Map, config: object}}
 */
export function createToolSearch(ctx) {
    const config = resolveTuning();
    const warn = (message) => { try { ctx.logger?.warn?.(message); } catch { /* logging is best-effort */ } };
    const store = new RuntimeConfigStore(warn);
    const engine = new ToolSearchEngine(ctx, config, store);
    return { engine, frozen: new Map(), config };
}

/**
 * Install the disclosure hook and the five bridge/management tools on the plugin.
 * Every registration goes through ctx.effect, so a hot reload disposes the old
 * engine and tool set instead of leaking them or colliding on names.
 * @param {object} ctx plugin context
 * @param {{engine: object, frozen: Map, config: object}} [built] reuse a prepared state (tests)
 * @returns {{engine: object, frozen: Map, config: object}}
 */
/**
 * Tools a seat declared in its own seat.json. A seat preset narrows preset-owned rows,
 * but host-level rows stay visible to every child, so the deferred catalog would
 * otherwise advertise tools the seat may not use — and a listed tool is, in practice,
 * a tool the model can reach. Returns undefined for non-seat agents (host dispatch).
 */
function seatDeclaredTools(agent) {
    try {
        const preset = agent?.session?.header?.agentPreset;
        if (typeof preset !== "string" || !preset.startsWith(SEAT_PREFIX)) return undefined;
        const root = agent?.session?.header?.cwd;
        if (typeof root !== "string" || root === "") return undefined;
        const path = root + "/.dsh/meta/seats/" + preset.slice(SEAT_PREFIX.length) + "/seat.json";
        const parsed = JSON.parse(readFileSync(path, "utf8"));
        const tools = Array.isArray(parsed?.tools) ? parsed.tools : [];
        if (tools.length === 0) return undefined;
        return new Set([...tools, ...BRIDGE_NAMES]);
    } catch {
        return undefined;
    }
}
/** Cut catalog lines the seat never declared; header and grouping lines survive. */
function trimManifestForSeat(assembled, agent) {
    const allowed = seatDeclaredTools(agent);
    if (allowed === undefined || !Array.isArray(assembled?.contexts)) return assembled;
    let changed = false;
    const contexts = assembled.contexts.map((entry) => {
        if (!entry || entry.name !== MANIFEST_CONTEXT || typeof entry.text !== "string") return entry;
        const text = entry.text.split("\n").filter((line) => {
            const match = /^- ([A-Za-z_][\w-]*)/.exec(line);
            return match === null || allowed.has(match[1]);
        }).join("\n");
        if (text === entry.text) return entry;
        changed = true;
        return { ...entry, text };
    });
    return changed ? { ...assembled, contexts } : assembled;
}
/** Build the incremental deferred-catalog notice: exact tool names only, one per line. */
export function formatCatalogDelta(names) {
    return [
        "Deferred tool catalog update — newly unlocked tools (exact names; use tool_search / tool_describe for schemas):",
        ...names.map((name) => "- " + name),
    ].join("\n");
}

/** Build the incremental-mode baseline notice: exact deferred tool names only, one per line. */
export function formatCatalogBaseline(names) {
    return [
        "Deferred tool catalog — available deferred tools (exact names; use tool_search / tool_describe for schemas):",
        ...names.map((name) => "- " + name),
    ].join("\n");
}

/** Extract exact tool names from a names-only catalog manifest text (headers ignored). */
export function catalogNamesOf(text) {
    if (typeof text !== "string") return [];
    const names = [];
    for (const line of text.split("\n")) {
        const match = /^- ([A-Za-z_][A-Za-z0-9_.-]*)$/.exec(line.trim());
        if (match !== null) names.push(match[1]);
    }
    return names;
}

/** Append one incremental catalog notice through the configured independent channel. */
function emitCatalogDelta(agent, turn, step, text, channel) {
    const session = agent?.session;
    if (!session || typeof session.append !== "function") return false;
    if (!Number.isInteger(turn) || !Number.isInteger(step) || turn < 1 || step < 1) return false;
    const body = (role) => ({
        role,
        id: randomUUID(),
        content: [{ type: "text", text }],
        source: { kind: "dsh-meta-tools", form: "tool-catalog-delta" },
    });
    try {
        if (channel === "user") {
            session.append("user/message", body("user"), { surfaceOp: "append" });
        } else {
            session.append("developer/message", { turn, step, message: body("developer") }, { surfaceOp: "append" });
        }
        return true;
    } catch { return false; }
}

/** Seat preset id prefix; mirrors seat-presets.js without importing the registry. */
const SEAT_PREFIX = "seat-";

export function installToolSearch(ctx, built = createToolSearch(ctx), gate = undefined, cfg = undefined) {
    const { engine, frozen, config } = built;
    if (gate !== undefined) engine.skillGate = gate;
    // Per freeze key: the last SKILL-unlock revision this face was built at.
    // A bump is the ONE sanctioned face change (unlock adds tools); ordinary drift stays frozen.
    const gateRevisions = new Map();
    // Per freeze key: the tool names the frozen face was built from. An unlock refresh
    // keeps this baseline and adds only names matching the newly revealed SKILL groups,
    // so registration drift accumulated before the unlock is not absorbed.
    const faceMeta = new Map();
    // Per freeze key: queued incremental deferred-catalog notices (experimental mode).
    const pendingDeltas = new Map();
    // Per freeze key: whether the incremental baseline has been queued for this freeze epoch.
    const incrementalBaselineSent = new Set();
    // bridge names: freezing is independent of who serves the five tools, and a
    // later unload of that engine must not leave the session without a manifest.
    ctx.effect(() => ctx.on("system-prompt/assemble", async (_assembly, context, next) => {
        const settled = await next();
        if (config.enabled === "off") return settled;
        // The disclosure face must be the SESSION's own registry. `scope` only counts as
        // an agent when it carries a session; without it the engine reads the global
        // catalog, which lists tools this seat cannot call and bloats every prompt.
        const agent = context?.scope?.session !== undefined ? context.scope : (context?.agent ?? context?.scope);
        // A seat declares a short tool list and mounts its own PTC root registry, so the
        // declarations ARE its face: keep the declared names eager and let every other
        // tool stay discoverable through the bridge without being listed up front.
        const seatTools = seatDeclaredTools(agent);
        const seatFace = seatTools === undefined ? undefined : { eager: seatTools, manifest: false };
        const freezeScope = freezeScopeOf(context);
        const freezeKey = scopeKey(freezeScope);
        const gateRevision = gate !== undefined && typeof gate.revision === 'function' ? gate.revision(agent) : 0;
        const seenRevision = gateRevisions.get(freezeKey);
        // SDK pin (option A): `freezeSdk` (meta-tools settings, or the runtime config file) keeps the frozen
        // `tools:sdk` declaration text for the whole session. An unlock refresh may
        // widen the deferred catalog, but the SDK block itself is never re-rendered.
        let freezeSdk = cfg?.freezeSdk === true;
        let incrementalCatalog = cfg?.incrementalCatalog === true;
        let catalogNoticeChannel = cfg?.catalogNoticeChannel === "user" ? "user" : "context";
        try {
            if (engine.store !== undefined && typeof engine.store.resolve === 'function') {
                const resolved = await engine.store.resolve(config.configScope ?? 'auto', agent?.session?.header?.cwd);
                freezeSdk = freezeSdk || resolved?.config?.freezeSdk === true;
                incrementalCatalog = incrementalCatalog || resolved?.config?.incrementalCatalog === true;
                if (resolved?.config?.catalogNoticeChannel === "user" || resolved?.config?.catalogNoticeChannel === "context") {
                    catalogNoticeChannel = resolved.config.catalogNoticeChannel;
                }
            }
        } catch { /* a broken runtime config must not fail the turn */ }
        // The frozen `tools:sdk` text from before this refresh, when there is one.
        const priorEntry = frozen.get(freezeKey);
        const priorSdk = typeof priorEntry === 'object' && priorEntry !== null && typeof priorEntry.sdk === 'string' ? priorEntry.sdk : undefined;
        const revisionChanged = seenRevision !== undefined && gateRevision !== seenRevision;
        let refreshFace = seatFace;
        let refreshing = false;
        const hadFrozen = frozen.has(freezeKey);
        if (revisionChanged) {
            const meta = faceMeta.get(freezeKey);
            let freshNames = [];
            if (meta !== undefined && gate !== undefined && agent !== undefined) {
                const revealed = typeof gate.revealedGroups === 'function' ? gate.revealedGroups(agent) : [];
                const known = meta.groups ?? new Set();
                const freshGroups = revealed.filter((key) => !known.has(key));
                const patterns = freshGroups.flatMap((key) => gate.groups?.[key] ?? []);
                const current = await engine.entriesFor(agent, []);
                const knownNames = meta.names ?? new Set();
                freshNames = [...new Set(current
                    .filter((entry) => !knownNames.has(entry.name) && patterns.some((pattern) => matches(pattern, entry.name)))
                    .map((entry) => entry.name))];
                const allowedNames = new Set(meta.names);
                for (const entry of current) {
                    if (patterns.some((pattern) => matches(pattern, entry.name))) allowedNames.add(entry.name);
                }
                refreshFace = { ...(seatFace ?? {}), visibleNames: allowedNames, groups: new Set(revealed) };
                refreshing = true;
            }
            if (incrementalCatalog) {
                if (hadFrozen && freshNames.length > 0) {
                    const queue = pendingDeltas.get(freezeKey) ?? [];
                    queue.push({ text: formatCatalogDelta(freshNames), channel: catalogNoticeChannel });
                    pendingDeltas.set(freezeKey, queue);
                }
            } else {
                frozen.delete(freezeKey);
            }
            engine.clearLock(agent);
        }
        gateRevisions.set(freezeKey, gateRevision);
        if (agent !== undefined && !engine.isMounted(agent)) {
            try { await engine.mountAgent(agent); } catch (error) { warn("dsh-meta-tools: could not mount agent tools: " + (error instanceof Error ? error.message : String(error))); }
        }
        const assembled = trimManifestForSeat(await engine.assemble(settled, agent, refreshing ? refreshFace : seatFace), agent);
        // Name-only listing runs BEFORE the freeze so the frozen text is the slim one.
        const wasFrozen = frozen.has(freezeKey);
        let result = freezeManifest(applyNamesOnly(assembled), freezeScope, frozen);
        if (frozen.has(freezeKey) && (!wasFrozen || refreshing)) {
            engine.lockAgent(agent);
            if (refreshing && refreshFace !== undefined && refreshFace.visibleNames !== undefined) {
                faceMeta.set(freezeKey, { names: new Set(refreshFace.visibleNames), groups: new Set(refreshFace.groups ?? []) });
            } else if (agent !== undefined) {
                try {
                    const entries = await engine.entriesFor(agent, []);
                    const groups = gate !== undefined && typeof gate.revealedGroups === 'function' ? gate.revealedGroups(agent) : [];
                    faceMeta.set(freezeKey, { names: new Set(entries.map((entry) => entry.name)), groups: new Set(groups) });
                } catch { /* metadata is best-effort */ }
            }
        }
        if (incrementalCatalog) {
            // Plan A: the deferred catalog never rides runtime-context in incremental mode.
            // The baseline (and the post-compaction resync) goes through the independent channel.
            const stored = frozen.get(freezeKey);
            if (stored !== undefined && typeof stored === 'object' && !incrementalBaselineSent.has(freezeKey)) {
                const names = catalogNamesOf(stored.text);
                if (names.length > 0) {
                    const queue = pendingDeltas.get(freezeKey) ?? [];
                    queue.push({ text: formatCatalogBaseline(names), channel: catalogNoticeChannel });
                    pendingDeltas.set(freezeKey, queue);
                    incrementalBaselineSent.add(freezeKey);
                }
            }
            if (result !== undefined && Array.isArray(result.contexts)) {
                const contexts = result.contexts.filter((entry) => !entry || entry.name !== MANIFEST_CONTEXT);
                if (contexts.length !== result.contexts.length) result = { ...result, contexts };
            }
        }
        // Option A: pin the previously frozen SDK declaration text across the refresh.
        if (revisionChanged && freezeSdk && priorSdk !== undefined) {
            const storedNow = frozen.get(freezeKey);
            if (typeof storedNow === 'object' && storedNow !== null) frozen.set(freezeKey, { ...storedNow, sdk: priorSdk });
            if (Array.isArray(result?.sections)) {
                result = {
                    ...result,
                    sections: result.sections.map((entry) => entry && entry.name === SDK_SECTION ? { ...entry, text: priorSdk } : entry),
                };
            }
        }
        return result;
    }), "dsh-meta-tools: tool-search disclosure");

    // Experimental incremental mode: deliver queued catalog notices at the request boundary.
    // agent/request runs inside step() after step/start and before the loop commits pre-step
    // messages (time-context appends itself last in agent/pre-step), so every notice lands
    // BEFORE time-context in message order and stays inside the cacheable prefix.
    // developer/message requires the open turn/step coordinates (agent/request carries them);
    // user/message is the alternative for providers without mid-history system roles.
    ctx.on("agent/request", async (payload, next) => {
        try {
            const agent = payload?.agent;
            const id = agent?.session?.id;
            if (typeof id === "string" && id !== "") {
                const key = "session:" + id;
                const queue = pendingDeltas.get(key);
                if (queue !== undefined) {
                    while (queue.length > 0) {
                        const notice = queue[0];
                        if (!emitCatalogDelta(agent, payload?.turn, payload?.step, notice.text, notice.channel)) break;
                        queue.shift();
                    }
                    if (queue.length === 0) pendingDeltas.delete(key);
                }
            }
        } catch { /* a failed notice must never block the request */ }
        return typeof next === "function" ? next() : undefined;
    });
    // Context compaction releases the frozen face; the next assembly re-freezes fresh content.
    ctx.on("session/event", (session, event) => {
        try {
            const type = typeof event?.type === "string" ? event.type : "";
            if (!type.startsWith("compaction/")) return;
            const id = session?.id;
            if (typeof id !== "string" || id === "") return;
            const key = "session:" + id;
            frozen.delete(key);
            pendingDeltas.delete(key);
            incrementalBaselineSent.delete(key);
        } catch { /* compaction must never fail on bookkeeping */ }
    });

    const warn = (message) => { try { ctx.logger?.warn?.(message); } catch { /* logging is best-effort */ } };
    // Host 0.3.0+: declarations come from the per-agent provider, so deferred
    // tools are hidden by restricting each agent's own scope.
    const mount = (agent) => {
        void engine.mountAgent(agent).catch((error) => {
            warn("dsh-meta-tools: could not mount agent tools: " + (error instanceof Error ? error.message : String(error)));
        });
    };
    ctx.on("agent/created", ({ agent }) => { mount(agent); return undefined; }, { global: true });
    ctx.on("agent/disposed", ({ agent }) => { engine.unmountAgent(agent); }, { global: true });
    ctx.effect(() => () => { engine.dispose(); }, "dsh-meta-tools: tool-search restrictions");
    ctx.on("tools/change", () => { void engine.refreshAgents().catch(() => undefined); });

    // Read-only live view for the settings panel (lib/client.js "工具检索"). Optional
    // `?cwd=<workspace>` resolves the project layer; without it the view is global.
    if (typeof ctx.webServer?.register === "function") {
        ctx.effect(() => ctx.webServer.register({
            kind: "exact",
            auth: "required",
            path: "/api/meta-tools/tool-search",
            handler: async (req, res) => {
                const send = (status, value) => {
                    const body = JSON.stringify(value);
                    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
                    res.end(body);
                };
                try {
                    const cwd = new URL(req.url ?? "", "http://local").searchParams.get("cwd") ?? undefined;
                    const agent = cwd === undefined ? undefined : { session: { header: { cwd } } };
                    send(200, { ok: true, ...(await engine.status(agent, frozen)) });
                }
                catch (error) {
                    send(500, { ok: false, error: error instanceof Error ? error.message : String(error) });
                }
            },
        }), "dsh-meta-tools: tool-search status");
    }

    // Never take the whole meta-tools plugin down over a name clash: another
    // disclosure engine (usually the original dsh-tool-search) may still hold the
    // bridge names. Skip our registration, warn once, and keep meta-tools alive.
    const clash = [...BRIDGE_NAMES, ...MANAGEMENT_NAMES].filter((name) => {
        try { return ctx.tools.get(name) !== undefined; } catch { return false; }
    });
    if (clash.length > 0) {
        try {
            ctx.logger?.warn?.("dsh-meta-tools: tool-search bridge skipped, names already registered: " + clash.join(", "));
        } catch { /* logging is best-effort */ }
        return built;
    }
    const deps = {
        search: (query, limit, agent) => engine.search(query, limit, agent),
        describe: (name, agent) => engine.describe(name, agent), // Promise (shadow lookup is async)
        warm: (names, agent, mode) => engine.warmTools(agent, names, mode),
        canCall: async (name, agent) => {
            if (BLOCKED_FROM_BRIDGE.has(name)) return false;
            if (engine.hasTool(name, agent)) return true;
            try { return ctx.tools.get(name, agent) !== undefined; } catch { return false; }
        },
        // Workspace shadow set (Owner 2026-11-06): a shadowed tool answers exactly like
        // an unknown one, so the model cannot probe for the hidden list.
        isShadowed: (name, agent) => engine.isShadowed(name, agent),
        exists: (name, agent) => {
            if (engine.hasTool(name, agent)) return true;
            try { return ctx.tools.get(name, agent) !== undefined; } catch { return false; }
        },
        expose: (agent, run) => engine.withDeferredVisible(agent, run),
    };
    ctx.effect(() => registerBridgeTools(ctx, deps), "dsh-meta-tools: tool-search bridge");
    ctx.effect(() => registerManagementTools(ctx, engine), "dsh-meta-tools: tool-search management");
    return built;
}
