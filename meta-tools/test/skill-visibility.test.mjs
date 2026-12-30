// Skill-gated tool face: a configured group stays registered and callable but leaves every
// discovery surface until its skill loads. Gate state is per Agent.
import assert from "node:assert/strict";
import { DEFAULT_GROUPS, createSkillGate, installSkillVisibility, matches } from "../lib/skill-visibility.js";

// 1) wildcard matcher + empty built-in defaults (groups come from deployment config).
assert.equal(matches("mcp__godot-ai__*", "mcp__godot-ai__scene_manage"), true);
assert.equal(matches("mcp__godot-ai__*", "godot-files"), false);
assert.equal(matches("plugin_manager", "plugin_manager"), true);
assert.deepEqual(DEFAULT_GROUPS, {}, "no concrete groups are hard-coded");

// 2) hidden before the skill loads; tools outside any configured group stay on the face.
{
    const gate = createSkillGate({ skillVisibility: { alpha: ["alpha_*"] } });
    const agent = { id: "a1" };
    assert.equal(gate.isHidden("alpha_one", agent), true);
    assert.equal(gate.isHidden("read", agent), false, "generic tools stay on the face");
    assert.equal(gate.isHidden("pwsh", agent), false);
}

// 3) a successful skill call unlocks only its own group, through the post-execute hook.
{
    const gate = createSkillGate({ skillVisibility: { alpha: ["alpha_*"], beta: ["beta_*"] } });
    const handlers = [];
    const ctx = { on: (event, handler) => { if (event === "tools/post-execute") handlers.push(handler); return () => {}; } };
    installSkillVisibility(ctx, gate);
    const agent = { id: "a2" };
    const fire = async (name, skill) => {
        for (const handler of handlers) await handler({ name, arguments: { name: skill }, agent }, {}, async () => ({ kind: "accept" }));
    };
    await fire("read", "alpha");
    assert.equal(gate.isHidden("alpha_one", agent), true, "an unrelated tool unlocks nothing");
    await fire("skill", "alpha");
    assert.equal(gate.isHidden("alpha_one", agent), false);
    assert.equal(gate.isHidden("alpha_two", agent), false);
    assert.equal(gate.isHidden("beta_one", agent), true, "another group stays hidden");
    assert.deepEqual(gate.revealedGroups(agent), ["alpha"]);
}

// 4) unlocking is per Agent: another Agent keeps its face unchanged.
{
    const gate = createSkillGate({ skillVisibility: { plugin: ["plugin_manager", "plugin_market"] } });
    const a = { id: "a3" };
    const b = { id: "b3" };
    gate.reveal("plugin", a);
    assert.equal(gate.isHidden("plugin_manager", a), false);
    assert.equal(gate.isHidden("plugin_manager", b), true);
}

// 5) configured groups apply without touching built-in defaults; an unknown skill is a no-op.
{
    const gate = createSkillGate({ skillVisibility: { custom: ["prefix_a_*", "exact_tool"], other: ["prefix_b_*"] } });
    const agent = { id: "a4" };
    assert.deepEqual(gate.reveal("unknown-skill", agent), []);
    assert.equal(gate.isHidden("prefix_a_one", agent), true);
    assert.deepEqual(gate.reveal("custom", agent), ["prefix_a_*", "exact_tool"]);
    assert.equal(gate.isHidden("prefix_a_one", agent), false);
    assert.equal(gate.isHidden("exact_tool", agent), false);
    assert.equal(gate.isHidden("prefix_b_one", agent), true, "another configured group stays hidden");
    assert.deepEqual(DEFAULT_GROUPS, {}, "built-in defaults stay empty");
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
    const gate = createSkillGate({ skillVisibility: { plugin: ["plugin_manager"], alpha: ["alpha_*"] } });
    const agent = { id: "a6" };
    assert.equal(gate.revision(agent), 0);
    gate.reveal("unknown-skill", agent);
    assert.equal(gate.revision(agent), 0);
    gate.reveal("plugin", agent);
    assert.equal(gate.revision(agent), 1);
    gate.reveal("plugin", agent);
    assert.equal(gate.revision(agent), 1, "repeat unlock is idempotent");
    gate.reveal("alpha", agent);
    assert.equal(gate.revision(agent), 2);
    assert.equal(gate.revision({ id: "other" }), 0, "another Agent keeps its own revision");
}
console.log("RESULT skill-visibility: 7/7");
