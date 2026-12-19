// dsh-meta-tools / seat-skills fixture: seat skill allowlist, preset assembly, policy gate.
// Run: node test/seat-skills.mjs
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { listSeats, saveSeat } from "../lib/seats.js";
import { buildSeatPresets, listBusinessSkillNames } from "../lib/seat-presets.js";
import { createSeatPolicy } from "../lib/seat-policy.js";
import { normalizeConfig } from "../lib/library.js";

const tmp = join(process.cwd(), "test", ".tmp-seat-skills-" + process.pid);
const libRoot = join(tmp, ".dsh");
const skillsDir = join(libRoot, "business-skills");
let pass = 0;
let fail = 0;
function check(name, fn) {
    try { fn(); pass += 1; console.log("PASS  " + name); }
    catch (error) { fail += 1; console.log("FAIL  " + name + "  :: " + (error?.message ?? error)); }
}
async function checkAsync(name, fn) {
    try { await fn(); pass += 1; console.log("PASS  " + name); }
    catch (error) { fail += 1; console.log("FAIL  " + name + "  :: " + (error?.message ?? error)); }
}
function writeSkill(root, folder, name, description) {
    mkdirSync(join(root, folder), { recursive: true });
    writeFileSync(join(root, folder, "SKILL.md"), "---\nname: " + name + "\ndescription: " + description + "\n---\n# " + name + "\nbody\n", "utf8");
}
function fakeAgent(id) {
    const calls = [];
    const ctx = {
        tools: {
            restrict(filter) {
                const entry = { filter, disposed: false };
                calls.push(entry);
                return () => { entry.disposed = true; };
            },
        },
    };
    return { session: { id }, ctx, restrictCalls: calls };
}

rmSync(tmp, { recursive: true, force: true });
writeSkill(skillsDir, "ui-design", "ui-design", "界面设计法");
writeSkill(skillsDir, "image-iteration", "image-iteration", "读图迭代法");
writeSkill(skillsDir, "shader-dev", "shader-dev", "着色器开发法");
writeSkill(skillsDir, "animation-control", "animation-control", "动画控制法");
writeSkill(skillsDir, "not-visible", "not-visible", "未被席位选择");

check("business skill names come from SKILL.md frontmatter", () => {
    assert.deepEqual(listBusinessSkillNames(skillsDir), ["animation-control", "image-iteration", "not-visible", "shader-dev", "ui-design"]);
});

check("seat save/list normalizes skills and skillUnlocks", () => {
    saveSeat(libRoot, "ui-animator", {
        provider: "p", model: "m", role: "worker", tools: ["read", "read_image"],
        skills: ["ui-design", "shader-dev", "Bad Skill", "ui-design"],
        skillUnlocks: { "shader-dev": ["pwsh", "Bad Tool"], "ghost-skill": ["web_fetch"], "ui-design": [] },
    });
    const seat = listSeats(libRoot).find((s) => s.id === "ui-animator");
    assert.deepEqual(seat.skills, ["ui-design", "shader-dev"]);
    assert.deepEqual(seat.skillUnlocks, { "shader-dev": ["pwsh"] });
});

const seats = listSeats(libRoot);
const built = buildSeatPresets(seats, { libRoot, skillsDir, globalSkills: ["leader-plugin"] });
assert.equal(built.definitions.length, 1);
const def = built.definitions[0];
const row = (id) => def.plugins.find((plugin) => plugin.id === id);

check("seat preset mounts base tools plus unlockable tool rows", () => {
    const ids = def.plugins.map((plugin) => plugin.id);
    assert.ok(ids.includes("tool-fs") && ids.includes("tool-pwsh"), ids.join(","));
    assert.equal(ids.at(-1), "tool-registry-ptc");
    const fsRow = row("tool-fs");
    assert.equal(fsRow.config.read, true);
    assert.equal(fsRow.config.readImage, true);
    assert.equal(fsRow.config.write, false);
});

check("seat preset mounts an isolated business-skill filesystem provider", () => {
    const rowSkillFs = row("skill-filesystem");
    assert.deepEqual(rowSkillFs.config, {
        providerName: "seat-ui-animator-skills",
        includeDefaultRoots: false,
        customSkillDirs: [skillsDir],
    });
});

check("seat skill catalog excludes non-visible business and global skills", () => {
    const excluded = row("tool-skill").config.excludedSkills;
    for (const name of ["image-iteration", "animation-control", "not-visible", "leader-plugin"]) {
        assert.ok(excluded.includes(name), "missing excluded " + name + ": " + excluded.join(","));
    }
    assert.ok(!excluded.includes("ui-design") && !excluded.includes("shader-dev"));
});

check("seat policy locks only unlockable non-base tools and ties them to visible skills", () => {
    assert.deepEqual(row("seat-skill-policy").config, {
        skills: ["ui-design", "shader-dev"],
        locked: { pwsh: ["shader-dev"] },
    });
    assert.equal(row("seat-skill-policy").name, "@dinwlooc/dsh-meta-tools/seat-policy");
});

check("an unlock declared for a non-visible skill neither mounts nor unlocks a tool", () => {
    const direct = buildSeatPresets([{
        id: "direct", provider: "p", model: "m", tools: ["read"],
        skills: ["shader-dev"],
        skillUnlocks: { "shader-dev": ["pwsh"], "ghost-skill": ["web_fetch"] },
    }], { libRoot, skillsDir });
    const ids = direct.definitions[0].plugins.map((plugin) => plugin.id);
    assert.ok(ids.includes("tool-pwsh"));
    assert.ok(!ids.includes("tool-web"), ids.join(","));
    const policyRow = direct.definitions[0].plugins.find((plugin) => plugin.id === "seat-skill-policy");
    assert.deepEqual(policyRow.config.locked, { pwsh: ["shader-dev"] });
});

check("changing the configured skill directory changes the preset", () => {
    const other = join(tmp, "other-skills");
    writeSkill(other, "ui-design", "ui-design", "另一个目录的界面技能");
    const changed = buildSeatPresets(seats, { libRoot, skillsDir: other });
    const rowFs = changed.definitions[0].plugins.find((plugin) => plugin.id === "skill-filesystem");
    assert.deepEqual(rowFs.config.customSkillDirs, [other]);
    const excluded = changed.definitions[0].plugins.find((plugin) => plugin.id === "tool-skill").config.excludedSkills;
    assert.ok(!excluded.includes("image-iteration"), "old directory names must not leak into the new preset");
});

check("seat without skills keeps the old row shape", () => {
    const plain = buildSeatPresets([{ id: "plain", provider: "p", model: "m", tools: ["read"] }], { libRoot });
    assert.deepEqual(plain.definitions[0].plugins.map((plugin) => plugin.id), [
        "persona", "agent-instructions", "time-context", "compaction", "tool-fs", "tool-registry-ptc",
    ]);
});

check("normalizeConfig carries the seat skill directory with a default", () => {
    assert.equal(normalizeConfig({}).seatSkillsDir, "business-skills");
    assert.equal(normalizeConfig({ seatSkillsDir: " custom-skills " }).seatSkillsDir, "custom-skills");
});

check("policy hides and denies locked tools, unlocks after a visible skill loads", () => {
    const policy = createSeatPolicy({ skills: ["ui-design", "shader-dev"], locked: { pwsh: ["shader-dev"] } });
    const a = fakeAgent("a");
    const b = fakeAgent("b");
    policy.ensureRestriction(a);
    assert.deepEqual(policy.restrictedTools(a), ["pwsh"]);
    assert.equal(a.restrictCalls.length, 1);
    assert.deepEqual(a.restrictCalls[0].filter, { deny: ["pwsh"] });
    assert.match(policy.checkTool({ name: "pwsh", agent: a }), /shader-dev/);
    assert.equal(policy.checkTool({ name: "read", agent: a }), undefined);
    assert.equal(policy.markSkillLoaded(a, "ghost-skill"), false);
    assert.equal(policy.markSkillLoaded(a, "shader-dev"), true);
    assert.deepEqual(policy.loadedSkills(a), ["shader-dev"]);
    policy.ensureRestriction(a);
    assert.deepEqual(policy.restrictedTools(a), []);
    assert.equal(a.restrictCalls[0].disposed, true);
    assert.equal(policy.checkTool({ name: "pwsh", agent: a }), undefined);
    assert.match(policy.checkTool({ name: "pwsh", agent: b }), /shader-dev/);
    assert.deepEqual(policy.loadedSkills(b), []);
});

await checkAsync("policy apply wires guard, pre-step restriction and successful-skill unlock", async () => {
    const guards = []; const handlers = {}; const effects = [];
    const fakeCtx = {
        tools: { guard(fn) { guards.push(fn); return () => { guards.length = 0; }; } },
        on(name, fn) { handlers[name] = fn; return () => { delete handlers[name]; }; },
        effect(fn) { effects.push(fn()); },
    };
    const { apply } = await import("../lib/seat-policy.js");
    apply(fakeCtx, { skills: ["shader-dev"], locked: { pwsh: ["shader-dev"] } });
    const a = fakeAgent("apply-a");
    assert.equal(guards.length, 1);
    assert.equal(typeof handlers["agent/pre-step"], "function");
    assert.equal(typeof handlers["tools/post-execute"], "function");
    let nextCalled = 0;
    await handlers["agent/pre-step"]({ agent: a }, async () => { nextCalled += 1; return { kind: "continue" }; });
    assert.equal(nextCalled, 1);
    assert.deepEqual(a.restrictCalls[0].filter, { deny: ["pwsh"] });
    assert.match(guards[0]({ name: "pwsh", agent: a }), /shader-dev/);
    await handlers["tools/post-execute"]({ name: "skill", arguments: { name: "shader-dev" }, agent: a }, { isError: true }, async () => ({}));
    assert.match(guards[0]({ name: "pwsh", agent: a }), /shader-dev/);
    await handlers["tools/post-execute"]({ name: "skill", arguments: { name: "shader-dev" }, agent: a }, { isError: false }, async () => ({}));
    assert.equal(guards[0]({ name: "pwsh", agent: a }), undefined);
    await handlers["agent/pre-step"]({ agent: a }, async () => ({}));
    assert.equal(a.restrictCalls[0].disposed, true);
    for (const dispose of effects) { if (typeof dispose === "function") dispose(); }
});

const failed = fail;
console.log(`RESULT seat-skills: pass=${pass} fail=${failed}`);
rmSync(tmp, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
