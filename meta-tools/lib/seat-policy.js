/**
 * Seat skill policy — one preset-row plugin that gates a seat's unlockable tools.
 *
 * The seat preset mounts the union of base tools and every tool any allowed
 * skill can unlock. Until a skill loads, this policy:
 *   - registers a per-Agent tool restriction (agent.ctx.tools.restrict) that
 *     removes still-locked tools from that Agent's visible face;
 *   - registers a scope guard (ctx.tools.guard) that denies a locked tool even
 *     when a program calls it by name before the next discovery refresh.
 * A successful `skill` call adds that skill to the calling Agent's loaded set;
 * the next pre-step refreshes the restriction. Loaded state is keyed by the
 * Agent session id, so a reused Worker keeps its unlocks and another Worker
 * under the same preset starts locked.
 */
import { MESSAGES, render } from "./messages.js";

const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TOOL_NAME_RE = /^[a-z][a-z0-9_-]{0,40}$/;

function normalizeToolList(value) {
    const list = Array.isArray(value) ? value : [];
    return [...new Set(list.map((name) => String(name).trim()).filter((name) => TOOL_NAME_RE.test(name)))];
}

/** Normalize { tool: [skill, ...] } from the preset row config. */
export function normalizeLockedMap(value) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
    const out = {};
    for (const [tool, raw] of Object.entries(value)) {
        const name = String(tool).trim();
        if (!TOOL_NAME_RE.test(name)) continue;
        const list = Array.isArray(raw) ? raw : [];
        const skills = [...new Set(list.map((skill) => String(skill).trim()).filter((skill) => SKILL_NAME_RE.test(skill)))];
        if (skills.length > 0) out[name] = skills;
    }
    return out;
}

function normalizeSkills(value) {
    const list = Array.isArray(value) ? value : [];
    return [...new Set(list.map((name) => String(name).trim()).filter((name) => SKILL_NAME_RE.test(name)))];
}

/**
 * Pure policy state plus host-facing operations; exported for fixtures.
 * @param {{ locked?: object, skills?: string[] }} config preset row config
 */
export function createSeatPolicy(config = {}) {
    const locked = normalizeLockedMap(config?.locked);
    const gateTools = Object.keys(locked);
    const visible = new Set(normalizeSkills(config?.skills));
    const loaded = new Map();
    const states = new Map();
    const keyOf = (agent) => {
        const id = agent?.session?.id ?? agent?.id;
        return typeof id === "string" ? id : undefined;
    };
    const loadedOf = (key) => (key === undefined ? undefined : loaded.get(key));
    const isAllowed = (key, tool) => {
        const requirements = locked[tool];
        if (!Array.isArray(requirements) || requirements.length === 0) return true;
        const seen = loadedOf(key);
        return requirements.some((skill) => seen?.has(skill) === true);
    };
    const toolDenyList = (key) => gateTools.filter((tool) => !isAllowed(key, tool));
    return {
        locked,
        gateTools,
        loadedSkills(agent) {
            const seen = loadedOf(keyOf(agent));
            return seen === undefined ? [] : [...seen];
        },
        /** Guard entry: a denial reason or undefined. */
        checkTool(exec) {
            const tool = exec?.name;
            if (!Object.prototype.hasOwnProperty.call(locked, tool)) return undefined;
            if (isAllowed(keyOf(exec?.agent), tool)) return undefined;
            return render(MESSAGES.seatToolLocked, { tool, skills: locked[tool].join(", ") });
        },
        /** Record a successful skill load for this Agent; only seat-visible skills count. */
        markSkillLoaded(agent, skill) {
            const key = keyOf(agent);
            if (key === undefined || !visible.has(skill)) return false;
            const seen = loaded.get(key) ?? new Set();
            seen.add(skill);
            loaded.set(key, seen);
            return true;
        },
        /** Install or refresh this Agent's restriction to match its loaded skills. */
        ensureRestriction(agent) {
            const key = keyOf(agent);
            if (key === undefined) return;
            const deny = toolDenyList(key);
            const prior = states.get(key);
            if (prior !== undefined && prior.agent === agent && prior.deny.join("\n") === deny.join("\n")) return;
            try { prior?.dispose?.(); } catch { /* best-effort */ }
            let dispose;
            if (deny.length > 0) {
                const tools = agent?.ctx?.tools ?? agent?.ctx?.get?.("tools");
                if (typeof tools?.restrict === "function") dispose = tools.restrict({ deny });
            }
            states.set(key, { agent, deny, dispose });
        },
        /** Current restriction names for diagnostics/fixtures. */
        restrictedTools(agent) {
            return [...(states.get(keyOf(agent))?.deny ?? [])];
        },
        dispose() {
            for (const state of states.values()) { try { state.dispose?.(); } catch { /* best-effort */ } }
            states.clear();
            loaded.clear();
        },
    };
}

export const name = "dsh-meta-tools-seat-policy";
export const inject = ["tools"];

export function apply(ctx, config = {}) {
    const policy = createSeatPolicy(config);
    ctx.effect(() => ctx.tools.guard((exec) => policy.checkTool(exec)), "dsh-meta-tools: seat skill guard");
    ctx.effect(() => ctx.on("agent/pre-step", async (payload, next) => {
        try { policy.ensureRestriction(payload?.agent); } catch { /* guard still applies */ }
        return next();
    }), "dsh-meta-tools: seat skill restriction");
    ctx.effect(() => ctx.on("tools/post-execute", async (exec, result, next) => {
        const out = await next();
        try {
            if (exec?.name === "skill" && result?.isError === false && typeof exec?.arguments?.name === "string") {
                policy.markSkillLoaded(exec.agent, exec.arguments.name);
            }
        } catch { /* never touch the turn */ }
        return out;
    }), "dsh-meta-tools: seat skill unlock");
    ctx.effect(() => () => policy.dispose(), "dsh-meta-tools: seat skill policy");
}
