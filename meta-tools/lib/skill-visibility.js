/**
 * Skill-gated tool visibility (tool-face level).
 *
 * Packaged groups stay REGISTERED and callable (`typeof tools.<name>` stays function inside
 * run_code), but they leave every discovery surface — catalog manifest, tool_search,
 * tool_describe, tool_call — until the matching skill loads. The model therefore learns the
 * names from the skill text, not from the tool face.
 *
 * Why not the host registry: `set(agent, names)` on the AgentToolRegistry only accepts names
 * already in its own entries, and registering through `agent.ctx.tools.register()` does not
 * land there (probed 2026-12-08: "cannot add unregistered tool ... to an Agent"). Root-level
 * rows (MCP, plugin_manager, godot-files) are therefore out of the registry's reach, so the
 * catalog this plugin renders is the surface that can actually be gated.
 */

/** Group name (a skill name or an explicit key) → tool name patterns. `*` is a wildcard. */
export const DEFAULT_GROUPS = Object.freeze({
    // Godot Creator: the MCP tool set only makes sense with its orchestration skill.
    "godot-ai-orchestration": ["mcp__godot-ai__*", "godot-files", "godot_check"],
    // Plugin work: install/stop channels are meaningless for other task types.
    "cordis-plugin-development": ["plugin_manager", "plugin_market"],
    "official-plugins": ["plugin_manager", "plugin_market"],
    "plugin": ["plugin_manager", "plugin_market"],
});

/** Wildcard match against a tool name (`mcp__godot-ai__*` → every godot MCP tool). */
export function matches(pattern, name) {
    if (typeof pattern !== "string" || typeof name !== "string") return false;
    if (pattern === name) return true;
    if (!pattern.includes("*")) return false;
    const escaped = pattern.split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*");
    return new RegExp("^" + escaped + "$").test(name);
}

/**
 * Per-Agent gate. A tool inside a group is hidden until that Agent's skill has loaded;
 * a name matching several groups is revealed as soon as ANY of them is revealed.
 * Keyed by session id, not by the Agent object: the host hands each tool call its own
 * agent wrapper, so object identity does not survive from the `skill` call to the next
 * `tool_search` (observed 2026-12-08: a WeakMap-keyed reveal never matched).
 */
export function createSkillGate(cfg) {
    const groups = { ...DEFAULT_GROUPS, ...(cfg?.skillVisibility ?? {}) };
    // Process-wide, not module-wide: a reload re-imports this module, and a fresh Map
    const storeKey = Symbol.for("dsh-meta-tools:skill-gate");
    if (!(globalThis[storeKey] instanceof Map))
        globalThis[storeKey] = new Map();
    const revealed = globalThis[storeKey];
    // Controlled face-refresh signal: one increment per newly unlocked group, per Agent.
    const revKey = Symbol.for("dsh-meta-tools:skill-gate-revision");
    if (!(globalThis[revKey] instanceof Map))
        globalThis[revKey] = new Map();
    const revisions = globalThis[revKey];
    const keyOf = (agent) => {
        const id = agent?.session?.id ?? agent?.id;
        return typeof id === "string" ? id : undefined;
    };
    const groupsFor = (name) => Object.keys(groups).filter((key) => (groups[key] ?? []).some((pattern) => matches(pattern, name)));
    return {
        groups,
        /** True when the name belongs to a group this Agent has not unlocked yet. */
        isHidden(name, agent) {
            const owners = groupsFor(name);
            if (owners.length === 0) return false;
            const seen = revealed.get(keyOf(agent));
            return !owners.some((key) => seen?.has(key) === true);
        },
        /** Unlock the skill's group for that Agent; returns the patterns applied. */
        reveal(skillName, agent) {
            const key = keyOf(agent);
            if (key === undefined) return [];
            const patterns = groups[skillName];
            if (!Array.isArray(patterns) || patterns.length === 0) return [];
            const seen = revealed.get(key) ?? new Set();
            const isNew = !seen.has(skillName);
            seen.add(skillName);
            revealed.set(key, seen);
            if (isNew) revisions.set(key, (revisions.get(key) ?? 0) + 1);
            return patterns;
        },
        /** Monotonic unlock revision for one Agent; a changed value means its face may grow. */
        revision(agent) { return revisions.get(keyOf(agent)) ?? 0; },
        /** Group keys this Agent has unlocked so far (for diagnostics/fixtures). */
        revealedGroups(agent) { return [...(revealed.get(keyOf(agent)) ?? [])]; },
    };
}

/**
 * Wire the gate: a successful `skill` call unlocks that skill's group for the calling
 * Agent, so its tools enter the next catalog render. Failures never touch the turn.
 */
export function installSkillVisibility(ctx, gate) {
    return ctx.on("tools/post-execute", async (exec, result, next) => {
        const out = await next();
        try {
            if (exec?.name !== "skill") return out;
            const skillName = exec?.arguments?.name;
            if (typeof skillName !== "string") return out;
            gate.reveal(skillName, exec?.agent);
        } catch { /* unlocking is best-effort */ }
        return out;
    });
}
