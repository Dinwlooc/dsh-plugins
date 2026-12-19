/**
 * Seat registry — .dsh/meta/seats/<id>/.
 *
 * One seat = one expert role dispatched as a child agent (review, aesthetic, ...).
 *   seat.json  { id, description, provider, model|models, reasoning_effort?, role?, tools?, think?, template }
 *   SEAT.md    the seat body, delivered to the child as its prompt / persona
 *
 * v1.0.0: a seat carries an ordered candidate list. `models` is the canonical
 * array of { provider?, model, reasoning_effort?, think? }; the legacy singular
 * `model` + `reasoning_effort` (string or parallel array) stays readable.
 * The first candidate is the default; a dispatch may start at a later candidate
 * index to roll over when the default model fails.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ID_RE = /^[a-z][a-z0-9-]{0,31}$/;
const TEMPLATE_RE = /^[\w.-]+\.md$/i;
const ROLE_RE = /^(leader|worker|expert)$/;
const TOOL_NAME_RE = /^[a-z][a-z0-9_-]{0,40}$/;
const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EFFORT_RE = /^[\w.-]{1,32}$/;

function isFile(abs) {
    try { return statSync(abs).isFile(); } catch { return false; }
}

function slimEffort(value) {
    return typeof value === "string" && EFFORT_RE.test(value.trim()) ? value.trim() : undefined;
}

function candidateOf(provider, model, effort, think) {
    const p = typeof provider === "string" ? provider.trim() : "";
    const m = typeof model === "string" ? model.trim() : "";
    if (p === "" || m === "") return null;
    const c = { provider: p, model: m };
    const e = slimEffort(effort);
    if (e !== undefined && e !== "off") c.reasoning_effort = e;
    if (think === false) c.think = false;
    return c;
}

/**
 * Normalize the candidate list from canonical `models` or legacy singular/array
 * fields. Invalid candidates are dropped individually; an empty list rejects the seat.
 */
export function normalizeCandidates(meta) {
    if (meta === null || typeof meta !== "object" || Array.isArray(meta)) return [];
    const baseProvider = typeof meta.provider === "string" ? meta.provider : "";
    const out = [];
    if (Array.isArray(meta.models)) {
        for (const entry of meta.models) {
            let c = null;
            if (typeof entry === "string") {
                c = candidateOf(baseProvider, entry, undefined, meta.think);
            } else if (entry !== null && typeof entry === "object" && !Array.isArray(entry)) {
                c = candidateOf(entry.provider ?? baseProvider, entry.model, entry.reasoning_effort, entry.think ?? meta.think);
            }
            if (c !== null) out.push(c);
        }
        return out;
    }
    if (Array.isArray(meta.model)) {
        const efforts = Array.isArray(meta.reasoning_effort) ? meta.reasoning_effort : null;
        for (let i = 0; i < meta.model.length; i++) {
            const effort = efforts !== null ? efforts[i] : (i === 0 ? meta.reasoning_effort : undefined);
            const c = candidateOf(baseProvider, meta.model[i], effort, meta.think);
            if (c !== null) out.push(c);
        }
        return out;
    }
    const single = candidateOf(baseProvider, meta.model, meta.reasoning_effort, meta.think);
    if (single !== null) out.push(single);
    return out;
}

/** Validate a candidate list supplied by the settings UI / tool. */
export function normalizeCandidateInput(input, fallbackProvider = "") {
    const list = Array.isArray(input?.models) ? input.models
        : Array.isArray(input?.model) ? input.model.map((m, i) => ({
            provider: input.provider ?? fallbackProvider,
            model: m,
            ...(Array.isArray(input.reasoning_effort) ? { reasoning_effort: input.reasoning_effort[i] } : {}),
        }))
        : typeof input?.model === "string" ? [{
            provider: input.provider ?? fallbackProvider,
            model: input.model,
            reasoning_effort: input.reasoning_effort,
            think: input.think,
        }]
        : [];
    const out = [];
    for (const entry of list) {
        let c = null;
        if (typeof entry === "string") c = candidateOf(fallbackProvider, entry, undefined, undefined);
        else if (entry !== null && typeof entry === "object" && !Array.isArray(entry)) {
            c = candidateOf(entry.provider ?? input?.provider ?? fallbackProvider, entry.model, entry.reasoning_effort, entry.think);
        }
        if (c !== null) out.push(c);
    }
    return out;
}

/** Normalize a seat skill allowlist: names or comma/space separated text, deduplicated. */
function normalizeSkillList(value) {
    const list = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[\s,，、]+/u) : [];
    return [...new Set(list.map((name) => String(name).trim()).filter((name) => SKILL_NAME_RE.test(name)))];
}

/** Normalize skill -> unlockable tool names; invalid names and empty entries are dropped. */
function normalizeSkillUnlocks(value, allowed = null) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
    const out = {};
    for (const [skill, raw] of Object.entries(value)) {
        const key = String(skill).trim();
        if (!SKILL_NAME_RE.test(key)) continue;
        if (allowed !== null && !allowed.has(key)) continue;
        const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[\s,，、]+/u) : [];
        const tools = [...new Set(list.map((tool) => String(tool).trim()).filter((tool) => TOOL_NAME_RE.test(tool)))];
        if (tools.length > 0) out[key] = tools;
    }
    return out;
}

/**
 * List registered seats, live from disk.
 * @param {string} libRootAbs absolute .dsh root
 * @returns {Array<{id,description,provider,model,candidates,reasoning_effort?,role?,tools?,think?,template,present}>}
 */
export function listSeats(libRootAbs) {
    const dir = join(libRootAbs, "meta", "seats");
    let names;
    try {
        names = readdirSync(dir, { withFileTypes: true })
            .filter((e) => e.isDirectory() && ID_RE.test(e.name))
            .map((e) => e.name)
            .sort();
    } catch {
        return [];
    }
    const seats = [];
    for (const id of names) {
        let meta;
        try {
            meta = JSON.parse(readFileSync(join(dir, id, "seat.json"), "utf8"));
        } catch {
            continue;
        }
        if (meta === null || typeof meta !== "object" || Array.isArray(meta)) continue;
        if (typeof meta.provider !== "string" && !Array.isArray(meta.models) && !Array.isArray(meta.model)) continue;
        if (meta.provider === "" && !Array.isArray(meta.models)) continue;
        if (meta.id !== undefined && meta.id !== id) continue;
        const candidates = normalizeCandidates(meta);
        if (candidates.length === 0) continue;
        const template = typeof meta.template === "string" && TEMPLATE_RE.test(meta.template) ? meta.template : "SEAT.md";
        const first = candidates[0];
        const seat = {
            id,
            description: typeof meta.description === "string" ? meta.description : "",
            provider: first.provider,
            model: first.model,
            candidates,
            template: ".dsh/meta/seats/" + id + "/" + template,
            present: isFile(join(dir, id, template)),
        };
        if (first.reasoning_effort !== undefined) seat.reasoning_effort = first.reasoning_effort;
        if (first.think === false) seat.think = false;
        else if (meta.think === false) seat.think = false;
        if (typeof meta.role === "string" && ROLE_RE.test(meta.role)) seat.role = meta.role;
        if (Array.isArray(meta.tools)) {
            const tools = meta.tools.filter((t) => typeof t === "string" && TOOL_NAME_RE.test(t));
            if (tools.length > 0) seat.tools = tools;
        }
        const skills = normalizeSkillList(meta.skills);
        if (skills.length > 0) seat.skills = skills;
        const skillUnlocks = normalizeSkillUnlocks(meta.skillUnlocks, new Set(skills));
        if (Object.keys(skillUnlocks).length > 0) seat.skillUnlocks = skillUnlocks;
        seats.push(seat);
    }
    return seats;
}

/**
 * Read one seat's metadata and body.
 * @param {string} libRootAbs absolute .dsh root
 * @param {string} id seat id
 * @returns {{meta, text}|null}
 */
export function readSeat(libRootAbs, id) {
    if (typeof id !== "string" || !ID_RE.test(id)) return null;
    const found = listSeats(libRootAbs).find((s) => s.id === id);
    if (!found || !found.present) return null;
    const abs = join(libRootAbs, "meta", "seats", id, found.template.split("/").pop());
    if (!existsSync(abs)) return null;
    try {
        return { meta: found, text: readFileSync(abs, "utf8").replace(/^\uFEFF+/, "") };
    } catch {
        return null;
    }
}

function writeAtomic(file, text) {
    const tmp = file + ".tmp-" + process.pid;
    writeFileSync(tmp, text, "utf8");
    renameSync(tmp, file);
}

/**
 * Create or update one seat on disk. `input` may carry description, provider,
 * models (candidate array), model/reasoning_effort legacy fields, tools, role,
 * think, template and promptText. Other seat.json keys are preserved.
 * @returns the seat as listSeats reports it
 */
export function saveSeat(libRootAbs, id, input = {}) {
    if (typeof id !== "string" || !ID_RE.test(id)) throw new Error("invalid seat id: lowercase letters, digits and '-' (max 32)");
    if (input === null || typeof input !== "object" || Array.isArray(input)) throw new Error("seat input must be an object");
    const dir = join(libRootAbs, "meta", "seats", id);
    let raw = {};
    try {
        const parsed = JSON.parse(readFileSync(join(dir, "seat.json"), "utf8"));
        if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) raw = parsed;
    } catch { raw = {}; }
    const next = { ...raw, id };
    if (typeof input.description === "string") next.description = input.description;
    if (typeof input.provider === "string" && input.provider.trim() !== "") next.provider = input.provider.trim();
    const provider = typeof next.provider === "string" ? next.provider : "";
    const hasCandidateInput = input.models !== undefined || input.model !== undefined;
    let candidates;
    if (hasCandidateInput) {
        candidates = normalizeCandidateInput({ ...input, provider: input.provider ?? provider }, provider);
        if (candidates.length === 0) throw new Error("at least one candidate with provider and model is required");
        next.models = candidates;
        next.provider = candidates[0].provider;
        next.model = candidates[0].model;
        if (candidates[0].reasoning_effort !== undefined) next.reasoning_effort = candidates[0].reasoning_effort;
        else delete next.reasoning_effort;
        if (candidates[0].think === false) next.think = false;
        else if (input.think !== false) delete next.think;
    } else if (normalizeCandidates(next).length === 0) {
        throw new Error("at least one candidate with provider and model is required");
    }
    if (input.tools !== undefined) {
        const list = Array.isArray(input.tools) ? input.tools
            : typeof input.tools === "string" ? input.tools.split(/[\s,，、]+/u) : [];
        const tools = [...new Set(list.map((t) => String(t).trim()).filter((t) => TOOL_NAME_RE.test(t)))];
        if (tools.length > 0) next.tools = tools;
        else delete next.tools;
    }
    if (input.role !== undefined) {
        if (typeof input.role === "string" && ROLE_RE.test(input.role)) next.role = input.role;
        else delete next.role;
    }
    if (input.skills !== undefined) {
        const skills = normalizeSkillList(input.skills);
        if (skills.length > 0) next.skills = skills;
        else delete next.skills;
    }
    if (input.skillUnlocks !== undefined) {
        const unlocks = normalizeSkillUnlocks(input.skillUnlocks, new Set(Array.isArray(next.skills) ? next.skills : []));
        if (Object.keys(unlocks).length > 0) next.skillUnlocks = unlocks;
        else delete next.skillUnlocks;
    }
    if (typeof input.think === "boolean" && input.models === undefined && input.model === undefined) next.think = input.think;
    if (typeof input.template === "string" && TEMPLATE_RE.test(input.template)) next.template = input.template;
    const template = typeof next.template === "string" && TEMPLATE_RE.test(next.template) ? next.template : "SEAT.md";
    mkdirSync(dir, { recursive: true });
    writeAtomic(join(dir, "seat.json"), JSON.stringify(next, null, 2) + "\n");
    if (typeof input.promptText === "string") writeAtomic(join(dir, template), input.promptText);
    return listSeats(libRootAbs).find((s) => s.id === id) ?? null;
}

/** Remove one seat directory. Returns true when a seat directory existed. */
export function deleteSeat(libRootAbs, id) {
    if (typeof id !== "string" || !ID_RE.test(id)) throw new Error("invalid seat id");
    const dir = join(libRootAbs, "meta", "seats", id);
    if (!existsSync(dir)) return false;
    rmSync(dir, { recursive: true, force: true });
    return true;
}

/** Read a seat's prompt file (path workspace-relative and text). */
export function readSeatFile(libRootAbs, id) {
    if (typeof id !== "string" || !ID_RE.test(id)) return null;
    const found = listSeats(libRootAbs).find((s) => s.id === id);
    if (!found) return null;
    const template = found.template.split("/").pop();
    const abs = join(libRootAbs, "meta", "seats", id, template);
    let text = "";
    try { text = readFileSync(abs, "utf8").replace(/^\uFEFF+/, ""); } catch { text = ""; }
    return { seat: id, path: found.template, present: isFile(abs), text };
}

/** Write one seat's prompt file, creating the seat directory when absent. */
export function writeSeatPrompt(libRootAbs, id, text) {
    if (typeof id !== "string" || !ID_RE.test(id)) throw new Error("invalid seat id");
    if (typeof text !== "string") throw new Error("prompt text must be a string");
    const found = listSeats(libRootAbs).find((s) => s.id === id);
    const template = found ? found.template.split("/").pop() : "SEAT.md";
    const dir = join(libRootAbs, "meta", "seats", id);
    mkdirSync(dir, { recursive: true });
    writeAtomic(join(dir, template), text);
    return { seat: id, path: ".dsh/meta/seats/" + id + "/" + template, present: true };
}

export const SEAT_ID_RE = ID_RE;
export const SEAT_TEMPLATE_RE = TEMPLATE_RE;
export const SEAT_ROLE_RE = ROLE_RE;
export const SEAT_TOOL_NAME_RE = TOOL_NAME_RE;
export const SEAT_SKILL_NAME_RE = SKILL_NAME_RE;
