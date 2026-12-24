// Skill-gated tool face: a packaged group stays registered and callable but leaves every
// discovery surface until its skill loads. Gate state is per Agent.
import assert from "node:assert/strict";
import { DEFAULT_GROUPS, createSkillGate, installSkillVisibility, matches } from "../lib/skill-visibility.js";

// 1) wildcard matcher + the Owner grouping defaults.
assert.equal(matches("mcp__godot-ai__*", "mcp__godot-ai__scene_manage"), true);
assert.equal(matches("mcp__godot-ai__*", "godot-files"), false);
assert.equal(matches("plugin_manager", "plugin_manager"), true);
assert.deepEqual(DEFAULT_GROUPS["cordis-plugin-development"], ["plugin_manager", "plugin_market"]);
assert.ok(DEFAULT_GROUPS["godot-ai-orchestration"].includes("godot-files"));

// 2) hidden before the skill loads; generic tools are never in a group.
{
    const gate = createSkillGate({});
    const agent = { id: "a1" };
    assert.equal(gate.isHidden("mcp__godot-ai__scene_manage", agent), true);
    assert.equal(gate.isHidden("plugin_manager", agent), true);
    assert.equal(gate.isHidden("read", agent), false, "generic tools stay on the face");
    assert.equal(gate.isHidden("pwsh", agent), false);
}

// 3) a successful skill call unlocks only its own group, through the post-execute hook.
{
    const gate = createSkillGate({});
    const handlers = [];
    const ctx = { on: (event, handler) => { if (event === "tools/post-execute") handlers.push(handler); return () => {}; } };
    installSkillVisibility(ctx, gate);
    const agent = { id: "a2" };
    const fire = async (name, skill) => {
        for (const handler of handlers) await handler({ name, arguments: { name: skill }, agent }, {}, async () => ({ kind: "accept" }));
    };
    await fire("read", "godot-ai-orchestration");
    assert.equal(gate.isHidden("godot-files", agent), true, "an unrelated tool unlocks nothing");
    await fire("skill", "godot-ai-orchestration");
    assert.equal(gate.isHidden("godot-files", agent), false);
    assert.equal(gate.isHidden("mcp__godot-ai__project_run", agent), false);
    assert.equal(gate.isHidden("plugin_manager", agent), true, "another group stays hidden");
    assert.deepEqual(gate.revealedGroups(agent), ["godot-ai-orchestration"]);
}

// 4) unlocking is per Agent: another Agent keeps its face unchanged.
{
    const gate = createSkillGate({});
    const a = { id: "a3" };
    const b = { id: "b3" };
    gate.reveal("plugin", a);
    assert.equal(gate.isHidden("plugin_manager", a), false);
    assert.equal(gate.isHidden("plugin_manager", b), true);
}

// 5) config groups merge over the defaults; an unknown skill is a no-op.
{
    const gate = createSkillGate({ skillVisibility: { custom: ["mcp__godot-ai__*"] } });
    const agent = { id: "a4" };
    assert.deepEqual(gate.reveal("unknown-skill", agent), []);
    assert.equal(gate.isHidden("mcp__godot-ai__scene_manage", agent), true);
    assert.deepEqual(gate.reveal("custom", agent), ["mcp__godot-ai__*"]);
    assert.equal(gate.isHidden("mcp__godot-ai__scene_manage", agent), false);
    assert.equal(gate.isHidden("godot-files", agent), true, "only the configured pattern is unlocked");
    assert.equal(DEFAULT_GROUPS["plugin"] !== undefined, true, "defaults are not replaced");
}

// 6) a name owned by two groups is visible as soon as either one is unlocked.
{
    const gate = createSkillGate({ skillVisibility: { alpha: ["shared_tool"], beta: ["shared_tool"] } });
    const agent = { id: "a5" };
    assert.equal(gate.isHidden("shared_tool", agent), true);
    gate.reveal("alpha", agent);
    assert.equal(gate.isHidden("shared_tool", agent), false);
    assert.equal(gate.isHidden("shared_tool", undefined), true, "no Agent means no unlock");
    assert.deepEqual(gate.reveal("alpha", undefined), []);
}

// 7) unlock revision: monotonic per Agent, bumps only on a new group, no-op for unknown/repeat.
{
    const gate = createSkillGate({});
    const agent = { id: "a6" };
    assert.equal(gate.revision(agent), 0);
    gate.reveal("unknown-skill", agent);
    assert.equal(gate.revision(agent), 0);
    gate.reveal("plugin", agent);
    assert.equal(gate.revision(agent), 1);
    gate.reveal("plugin", agent);
    assert.equal(gate.revision(agent), 1, "repeat unlock is idempotent");
    gate.reveal("godot-ai-orchestration", agent);
    assert.equal(gate.revision(agent), 2);
    assert.equal(gate.revision({ id: "other" }), 0, "another Agent keeps its own revision");
}
console.log("RESULT skill-visibility: 7/7");
