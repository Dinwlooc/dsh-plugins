/**
 * Regression for dsh-meta-tools v3 pure logic (no harness needed).
 * Run: node dsh-plugins/meta-tools/test/run.mjs
 * Convention: line output, PASS/FAIL per case, RESULT summary line (public/tools style).
 */
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "./memory.test.mjs";
import "./attention-tool.test.mjs";
import "./seat.test.mjs";
import "./skill-visibility.test.mjs";
import "./tool-search.test.mjs";
import "./names-only.test.mjs";
import { createMetaRouteTool } from "../lib/route.js";
import { BOOTSTRAP_CONTEXT, BOOTSTRAP_ORDER, BOOTSTRAP_SECTION, SUBAGENT_ORDER, SUBAGENT_SECTION, installBootstrap, loadMetaBootstrap, loadSubagentPrompt } from "../lib/bootstrap.js";
import { createMetaConfigTool } from "../lib/config-tool.js";
import { createMetaSeatTool } from "../lib/seat-tool.js";
import { modelMapProjection } from "../lib/model-map.js";
import {
    composeTaskTypes, configTaskTypes, confine, metaSettingsState, modelLibraryPath, rememberWorkspace,
    normalizeAliases, normalizeConfig, readProjectConfig, readTaskTypeRegistry,
    registerTaskType, removeTaskType, resolveModelIdentity, safeName, setPresetTheme,
    setThemes, systemDirOf, themeState, themeStateSync,
} from "../lib/library.js";

// 隔离持久化：settings.js 在模块顶层读 DSH_HOME，必须在任何动态 import("../lib/index.js") 之前设好，
// 否则夹具读的是真实 ~/.dsh/meta-tools/config.json（设置端点 POST 还会写它）。
process.env.DSH_HOME = await mkdtemp(join(tmpdir(), "mt-test-"));

let pass = 0;
let failCount = 0;
function check(name, fn) {
    return Promise.resolve()
        .then(fn)
        .then(() => { pass++; console.log(`PASS ${name}`); })
        .catch((e) => { failCount++; console.log(`FAIL ${name}: ${e.message}`); });
}

const ctx = { sessionProjections: { stateOf: () => ({ model: "glm-5.3-flash" }) } };
const exec = { agent: { session: { id: "s1" } } };

const tmp = await mkdtemp(join(tmpdir(), "dsh-meta-tools-"));
const workspace = join(tmp, "ws");
await mkdir(join(workspace, ".dsh", "public"), { recursive: true });
const cfg = normalizeConfig({ root: workspace, presets: [{ theme: "t", taskTypes: ["business", "plugin"] }] });

await check("normalizeConfig defaults (v3)", () => {
    const c = normalizeConfig(undefined);
    assert.equal(c.scaffold, "fill");
    assert.equal(c.routeMaxFiles, 40);
    // the route list stays the Owner-typed string; routeEnabled parses it
});

await check("safeName / systemDirOf", () => {
    assert.equal(systemDirOf("glm-5.3-flash"), "glm");
    assert.equal(systemDirOf("deepseek-flash"), "deepseek");
    assert.equal(safeName("a/b:c"), "a_b_c");
});

await check("modelAliases: normalize drops junk, resolve is transitive and cycle-safe", () => {
    const aliases = normalizeAliases({
        "deepseek-reasoner": "deepseek-flash",
        "a-model": "deepseek-flash",
        "self": "self",
        "bad-key": 3,
        "": "x",
    });
    assert.deepEqual(Object.keys(aliases).sort(), ["a-model", "deepseek-reasoner"]);
    // plain model: identity == model, no alias
    const plain = resolveModelIdentity(aliases, "glm-5.3-flash");
    assert.equal(plain.model, "glm-5.3-flash");
    assert.equal(plain.identity, "glm-5.3-flash");
    assert.equal(plain.aliasOf, null);
    // one hop
    const one = resolveModelIdentity(aliases, "deepseek-reasoner");
    assert.equal(one.model, "deepseek-reasoner", "model stays FACTUAL for the revlog");
    assert.equal(one.identity, "deepseek-flash");
    assert.equal(one.aliasOf, "deepseek-reasoner");
    // transitive chain
    const chain = resolveModelIdentity({ x: "y", y: "z" }, "x");
    assert.equal(chain.identity, "z");
    assert.equal(chain.aliasOf, "x");
    // cycle -> falls back to raw model with a warning, never throws
    const cyc = resolveModelIdentity({ p: "q", q: "p" }, "p");
    assert.equal(cyc.identity, "p");
    assert.equal(cyc.aliasOf, null);
    assert.ok(typeof cyc.warning === "string" && cyc.warning.includes("cycle"));
    // deep chain guard (8 hops) also falls back instead of looping
    const deep = {};
    for (let i = 0; i < 20; i++) deep[`m${i}`] = `m${i + 1}`;
    const deepRes = resolveModelIdentity(deep, "m0");
    assert.equal(deepRes.aliasOf, null);
    assert.ok(typeof deepRes.warning === "string");
});

await check("modelLibraryPath: alias identity selects the target library dir", () => {
    const base = join(workspace, ".dsh");
    assert.equal(safeName("deepseek-reasoner"), "deepseek-reasoner");
    assert.equal(
        modelLibraryPath(base, "deepseek-flash"),
        join(base, "deepseek", "deepseek-flash"),
    );
});

await check("normalizeConfig theme presets", () => {
    const themed = normalizeConfig({ themes: { sample: { taskTypes: ["评审", "architecture"] } }, presetTheme: "sample" });
    assert.deepEqual(configTaskTypes(themed).slice().sort(), ["评审", "architecture"].sort());
    let live = "sample";
    const cellCfg = normalizeConfig({ themes: { sample: { taskTypes: ["评审", "architecture"] } }, presetTheme: { get: () => live } });
    assert.deepEqual(configTaskTypes(cellCfg).slice().sort(), ["评审", "architecture"].sort());
    live = "nope";
    assert.deepEqual(configTaskTypes(cellCfg), [], "live cell pointing at an unknown theme falls back to the static presets");
    const unknownTheme = normalizeConfig({ themes: { sample: { taskTypes: ["评审"] } }, presetTheme: "nope", presets: [{ theme: "t", taskTypes: ["business"] }] });
    assert.deepEqual(configTaskTypes(unknownTheme), ["business"]);
});

await check("confine rejects outside and .tmp; accepts .dsh-prefixed shape", async () => {
    assert.equal((await confine(cfg, "../escape.md")).ok, false);
    assert.equal((await confine(cfg, ".tmp/x.md")).code, "PROTECTED");
    assert.equal((await confine(cfg, "meta/a.md")).ok, true);
    assert.equal((await confine(cfg, ".dsh/meta/a.md")).ok, true);
});

await check("tasktype registry: register/remove/tombstone-beats-theme, folders untouched", async () => {
    // compose = (theme ∪ public scan ∪ active) − removed
    let types = await composeTaskTypes(cfg);
    assert.deepEqual([...types].sort(), ["business", "plugin"]);
    await registerTaskType(cfg, "评审");
    types = await composeTaskTypes(cfg);
    assert.deepEqual([...types].sort(), ["business", "plugin", "评审"]);
    // tombstone beats theme AND public adoption
    await mkdir(join(workspace, ".dsh", "public", "协作"), { recursive: true });
    await registerTaskType(cfg, "协作");
    types = await composeTaskTypes(cfg);
    assert.ok(types.includes("协作"));
    await removeTaskType(cfg, "协作");
    types = await composeTaskTypes(cfg);
    assert.ok(!types.includes("协作"), "removed type must not route");
    const reg = await readTaskTypeRegistry(cfg);
    assert.ok(reg.removed.includes("协作"));
    // idempotent ops
    await registerTaskType(cfg, "协作"); // restore
    assert.ok((await composeTaskTypes(cfg)).includes("协作"));
    await removeTaskType(cfg, "协作");
    await removeTaskType(cfg, "协作");
    assert.equal((await readTaskTypeRegistry(cfg)).removed.filter((t) => t === "协作").length, 1);
});
await check("public/ folders never become task types (Owner 2026-11-20)", async () => {
    await mkdir(join(workspace, ".dsh", "public", "着色器"), { recursive: true });
    await writeFile(join(workspace, ".dsh", "public", "着色器", "S001-paper.md"), "# paper\n", "utf8");
    await mkdir(join(workspace, ".dsh", "public", "评审2"), { recursive: true });
    await writeFile(join(workspace, ".dsh", "public", "评审2", "细则.md"), "# legacy\n", "utf8");
    const types = await composeTaskTypes(cfg);
    assert.ok(!types.includes("着色器"), "knowledge folder must not route");
    assert.ok(!types.includes("评审2"), "a legacy 细则.md no longer registers a type");
    await registerTaskType(cfg, "评审2");
    assert.ok((await composeTaskTypes(cfg)).includes("评审2"), "the registry is the only source");
});
await check("meta_config tool: taskType list/register/remove", async () => {
    const tool = createMetaConfigTool(ctx, cfg);
    const l1 = await tool.execute({ domain: "taskType" }, exec);
    assert.equal(l1.code, "OK");
    assert.ok(Array.isArray(l1.active));
    const r1 = await tool.execute({ domain: "taskType", action: "register", taskType: "测试型" }, exec);
    assert.equal(r1.code, "OK");
    assert.ok(r1.active.includes("测试型"));
    const r2 = await tool.execute({ domain: "taskType", action: "remove", taskType: "测试型" }, exec);
    assert.equal(r2.code, "OK");
    assert.ok(r2.removed.includes("测试型"));
    const bad = await tool.execute({ domain: "taskType", action: "register", taskType: "bad type!" }, exec);
    assert.equal(bad.code, "USAGE");
    assert.equal((await tool.execute({ action: "list" }, exec)).code, "USAGE", "domain is required");
});

await check("readProjectConfig: missing/invalid falls back with warning, never throws", async () => {
    const fallback = await readProjectConfig(normalizeConfig({ root: join(tmp, "nope") }));
    assert.ok(typeof fallback.configWarning === "string");
    await writeFile(join(workspace, ".dsh", "meta", "config.json"), "not json", "utf8");
    const bad = await readProjectConfig(cfg);
    assert.ok(bad.configWarning);
    await writeFile(join(workspace, ".dsh", "meta", "config.json"), JSON.stringify({ version: 1 }), "utf8");
});

await check("taskTypeAliases: 业务 routes to business, and the canonical name is what comes back", async () => {
    const metaDir = join(workspace, ".dsh", "meta");
    await mkdir(metaDir, { recursive: true });
    await writeFile(join(metaDir, "config.json"), JSON.stringify({ version: 1, taskTypeAliases: { "业务": "business" } }), "utf8");
    const tool = createMetaRouteTool({ sessionProjections: ctx.sessionProjections, get: () => undefined }, cfg);
    const routed = await tool.execute({ taskType: "业务" }, exec);
    assert.equal(routed.code, "OK");
    assert.equal(routed.taskType, "business", "the alias resolves to the folder name");
    assert.equal(routed.requested, "业务", "the alias the caller used is reported back");
    const inv = await tool.execute({}, exec);
    assert.deepEqual(inv.taskTypeAliases, { "业务": "business" }, "the inventory carries the alias table");
    const bad = await tool.execute({ taskType: "不存在的类型" }, exec);
    assert.equal(bad.code, "USAGE");
    assert.deepEqual(bad.taskTypeAliases, { "业务": "business" }, "a rejected type still reports the aliases");
    await writeFile(join(metaDir, "config.json"), JSON.stringify({ version: 1 }), "utf8");
});
await check("skillDeclarations: a type names skills, the route carries names and no path", async () => {
    const metaDir = join(workspace, ".dsh", "meta");
    await mkdir(metaDir, { recursive: true });
    await writeFile(join(metaDir, "config.json"), JSON.stringify({
        version: 1,
        skillDeclarations: { business: ["godot-ai-orchestration", "godot-ai-orchestration", "", 5], "no-such-type": ["x"] },
    }), "utf8");
    const tool = createMetaRouteTool({ sessionProjections: ctx.sessionProjections, get: () => undefined }, cfg);
    const inv = await tool.execute({}, exec);
    const declared = inv.skills.filter((s) => s.declared);
    assert.deepEqual(declared, [{ type: "business", skill: "godot-ai-orchestration", declared: true }], "dupes and junk drop, inactive types stay out");
    assert.equal(declared[0].found, undefined, "a declared skill carries no found flag - there is no path to check");
    const routed = await tool.execute({ taskType: "business" }, exec);
    assert.deepEqual(routed.skills, [{ type: "business", skill: "godot-ai-orchestration", declared: true }]);
    assert.ok(String(routed.skillHint).includes("skill tool"));
    const plain = await tool.execute({ taskType: "plugin" }, exec);
    assert.equal(plain.skills, undefined, "types without declarations keep the old shape");
    await writeFile(join(metaDir, "config.json"), JSON.stringify({ version: 1 }), "utf8");
});
await check("meta_route inventory provisions with session root (no registry.json, no constants)", async () => {
    const routeCtx = { sessionProjections: ctx.sessionProjections, get: () => undefined };
    const tool = createMetaRouteTool(routeCtx, cfg);
    const inv = await tool.execute({}, exec);
    assert.equal(inv.code, "OK");
    assert.equal(inv.model, "glm-5.3-flash");
    assert.equal(inv.modelDir, ".dsh/glm/glm-5.3-flash");
    assert.ok(inv.taskTypes.includes("business"));
    assert.ok(Array.isArray(inv.skills) && inv.skills.filter((s) => !s.declared).length === inv.taskTypes.length, "skills[] covers every routable type");
    for (const s of inv.skills) {
        assert.ok(s.skill.startsWith(".dsh/skills/") && s.skill.endsWith("/SKILL.md"), "skill path shape");
        assert.equal(typeof s.found, "boolean", "found flag is boolean");
    }
    assert.ok(!inv.taskTypes.includes("协作")); // tombstoned in the earlier test
    assert.equal(inv.knowledgeBase, ".dsh/public");
    assert.equal(inv.setup, undefined);
    // Inventory is cold-start output: only what the model needs to start (no tombstones, no internal paths).
    assert.equal(inv.removed, undefined, "no tombstone list in inventory");
    assert.equal(inv.registryPath, undefined);
    assert.equal(inv.configPath, undefined);
    assert.equal(inv.criteriaPath, undefined);
    // provisioning created the model dir, but NO character constant / registry rows
    const sysMeta = join(workspace, ".dsh", "glm", "meta");
    let noConstant = true;
    try { await readFile(join(sysMeta, "glm-5.3-flash.md"), "utf8"); noConstant = false; } catch { /* good */ }
    assert.ok(noConstant, "v3 must not write character constants");
    let noRegistry = true;
    try { await readFile(join(workspace, ".dsh", "meta", "registry.json"), "utf8"); noRegistry = false; } catch { /* good */ }
    assert.ok(noRegistry, "registry.json must be retired");
});

await check("meta_route inventory with no task types returns setup steps", async () => {
    const emptyWs = join(tmp, "empty");
    await mkdir(join(emptyWs, ".dsh", "public"), { recursive: true });
    const emptyTool = createMetaRouteTool(ctx, normalizeConfig({ root: emptyWs }));
    const inv = await emptyTool.execute({}, exec);
    assert.equal(inv.code, "OK");
    assert.equal(inv.taskTypes.length, 0);
    assert.ok(inv.setup && inv.setup.steps.join(" ").includes("meta_config"));
    assert.ok(inv.setup.steps.join(" ").includes("meta_route"));
    const rendered = emptyTool.output.render({}, inv)[0].text;
    assert.ok(rendered.includes("setup"), "render must surface the setup path");
});

await check("meta_route routing returns PATHS ONLY, .dsh-prefixed, no bodies", async () => {
    await mkdir(join(workspace, ".dsh", "public", "meta"), { recursive: true });
    await writeFile(join(workspace, ".dsh", "public", "meta", "META策略.md"), "# META 策略\nkeywords: x\n正文", "utf8");
    await mkdir(join(workspace, ".dsh", "public", "business"), { recursive: true });
    await writeFile(join(workspace, ".dsh", "public", "business", "J007-paper.md"), "# J007 论文\nkeywords: x\n正文", "utf8");
    // public/<t>/ is search-only; the type manual is a skill (Owner 2026-11-20)
    const tool = createMetaRouteTool(ctx.sessionProjections && { sessionProjections: ctx.sessionProjections, get: () => undefined }, cfg);
    const route = await tool.execute({ taskType: "business" }, exec);
    assert.equal(route.code, "OK");
    assert.ok(Array.isArray(route.mustRead) && route.mustRead.length > 0);
    for (const m of route.mustRead) {
        assert.ok(typeof m.path === "string" && !m.path.includes("\n"));
        assert.ok(m.path.startsWith(".dsh/"), `workspace-relative with .dsh prefix, got ${m.path}`);
        assert.equal(m.body, undefined, "v3 must not inline bodies");
        assert.ok(Number.isInteger(m.lines));
    }
    assert.ok(route.mustRead.some((m) => m.path.endsWith("public/meta/META策略.md")));
    assert.ok(!route.mustRead.some((m) => m.path.includes("public/business/")), "public/<t>/ is never routed: kb owns papers, the manual is a skill");
    assert.equal(route.knowledgeBase, ".dsh/public");
    // unknown + tombstoned type
    const unknown = await tool.execute({ taskType: "协作" }, exec);
    assert.equal(unknown.code, "USAGE");
    assert.ok(unknown.hint.includes("tombstoned"));
});

await check("meta_route opportunities: once per session, inventory and rejected routes ignored", async () => {
    const ws = join(tmp, "opp");
    await mkdir(join(ws, ".dsh", "public"), { recursive: true });
    const ocfg = normalizeConfig({ root: ws, presets: [{ theme: "t", taskTypes: ["business", "plugin"] }] });
    const tool = createMetaRouteTool({ sessionProjections: ctx.sessionProjections, get: () => undefined }, ocfg);
    const e1 = { agent: { session: { id: "opp-s1" } } };
    const inv = await tool.execute({}, e1);
    const attentionPath = join(ws, inv.modelDir, "memory", "attention.json");
    await tool.execute({ taskType: "business" }, e1);
    await tool.execute({ taskType: "business" }, e1);
    await tool.execute({ taskType: "plugin" }, e1);
    const layer1 = JSON.parse(await readFile(attentionPath, "utf8"));
    assert.equal(layer1.opportunities?.business?.count, 1, "repeat route and other type in the same session are not double-counted");
    assert.equal(layer1.opportunities?.plugin, undefined);
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(layer1.opportunities.business.firstSeen) && layer1.opportunities.business.firstSeen === layer1.opportunities.business.lastSeen);
    const e2 = { agent: { session: { id: "opp-s2" } } };
    await tool.execute({}, e2);
    await tool.execute({ taskType: "business" }, e2);
    const e3 = { agent: { session: { id: "opp-s3" } } };
    await tool.execute({ taskType: "does-not-exist" }, e3);
    const layer2 = JSON.parse(await readFile(attentionPath, "utf8"));
    assert.equal(layer2.opportunities.business.count, 2, "a new session adds one opportunity; inventory and rejected route add none");
});

await check("projection folds request/context", () => {
    let state = modelMapProjection.init();
    state = modelMapProjection.apply(state, { type: "user/message" });
    assert.equal(state.model, null);
    state = modelMapProjection.apply(state, { type: "request/context", data: { provider: "zai", model: "glm-5.3-flash" } });
    assert.equal(state.model, "glm-5.3-flash");
    const same = modelMapProjection.apply(state, { type: "request/context", data: { provider: "zai", model: "glm-5.3-flash" } });
    assert.ok(same === state);
    assert.equal(modelMapProjection.stateSchema.parse({ model: "m" }).model, "m");
    assert.equal(modelMapProjection.stateSchema.parse({ model: null }).model, null);
    assert.equal(modelMapProjection.wire.viewSchema.parse(modelMapProjection.wire.view(state)).model, "glm-5.3-flash");
    assert.throws(() => modelMapProjection.stateSchema.parse("junk"));
});

await check("theme state / set (volatile cell)", async () => {
    const { createVolatile } = await import("@deepseek-ai/cosmokit");
    const cell = createVolatile("sample");
    const themesCell = createVolatile({ sample: { taskTypes: ["评审"] }, Other: { taskTypes: ["chore"] } });
    const tcfg = normalizeConfig({ themes: themesCell, presetTheme: cell, root: workspace });
    const s1 = await themeState(tcfg);
    assert.equal(s1.presetTheme, "sample");
    await setPresetTheme(tcfg, "Other");
    assert.equal(themeStateSync(tcfg).presetTheme, "Other");
    await assert.rejects(setPresetTheme(tcfg, "nope"), /unknown theme/);
    await setThemes(tcfg, { Fresh: { taskTypes: ["评审", "计算"] } });
    await setPresetTheme(tcfg, "Fresh");
    assert.deepEqual(configTaskTypes(tcfg), ["评审", "计算"]);
    await assert.rejects(setThemes(normalizeConfig({ root: workspace }), {}), /not volatile/);
});

await check("junction-escaped target rejected (existing file)", async () => {
    const { symlinkSync, rmdirSync } = await import("node:fs");
    const outDir = join(tmp, "outside");
    await mkdir(outDir, { recursive: true });
    await writeFile(join(outDir, "secret.md"), "outside", "utf8");
    const link = join(workspace, ".dsh", "public", "escape");
    symlinkSync(outDir, link, "junction");
    try {
        // existing target -> realpath resolves the junction -> OUTSIDE_LIB
        assert.equal((await confine(cfg, "public/escape/secret.md")).ok, false);
        // a nonexistent target under the junction stays lexical-ok (no realpath yet)
        assert.equal((await confine(cfg, "public/escape/ghost.md")).ok, true);
    } finally {
        rmdirSync(link);
    }
});

await check("meta_route: alias routes to the TARGET library, model stays factual", async () => {
    // Canon library owns a must-read that the raw model must receive.
    const canonType = join(workspace, ".dsh", "deepseek", "deepseek-flash", "business");
    await mkdir(canonType, { recursive: true });
    await writeFile(join(canonType, "flash-calibration.md"), "# flash 校准\n正文", "utf8");
    await writeFile(
        join(workspace, ".dsh", "meta", "config.json"),
        JSON.stringify({ version: 1, modelAliases: { "deepseek-reasoner": "deepseek-flash" } }),
        "utf8",
    );
    const aliasedCtx = { sessionProjections: { stateOf: () => ({ model: "deepseek-reasoner" }) }, get: () => undefined };
    const tool = createMetaRouteTool(aliasedCtx, cfg);

    const inv = await tool.execute({}, exec);
    assert.equal(inv.code, "OK");
    assert.equal(inv.model, "deepseek-reasoner", "factual model preserved");
    assert.equal(inv.identity, "deepseek-flash");
    assert.equal(inv.aliasOf, "deepseek-reasoner");
    assert.equal(inv.modelDir, ".dsh/deepseek/deepseek-flash");
    // provisioning created the TARGET dir, never a reasoner fork
    const targetDir = await readFile(join(workspace, ".dsh", "deepseek", "deepseek-flash", "meta.md"), "utf8").catch(() => null);
    assert.equal(targetDir, null); // no stub written (v3)
    const reasonerDir = join(workspace, ".dsh", "deepseek", "deepseek-reasoner");
    const forkExists = await readFile(reasonerDir, "utf8").then(() => true).catch(() => false);
    assert.equal(forkExists, false, "alias must not fork a new library dir");

    const route = await tool.execute({ taskType: "business" }, exec);
    assert.equal(route.code, "OK");
    assert.ok(route.mustRead.some((m) => m.path.endsWith("deepseek/deepseek-flash/business/flash-calibration.md")));
    assert.ok(!route.mustRead.some((m) => m.path.includes("deepseek-reasoner")), "no raw-model paths");

    // Rendered text must disclose the alias (identity is visible, not silent).
    const rendered = tool.output.render({}, inv)[0].text;
    assert.ok(rendered.includes("deepseek-reasoner -> deepseek-flash"), rendered);

    // Unaliased model is unaffected by the same config.
    const plainCtx = { sessionProjections: { stateOf: () => ({ model: "glm-5.3-flash" }) }, get: () => undefined };
    const plain = await createMetaRouteTool(plainCtx, cfg).execute({}, exec);
    assert.equal(plain.identity, undefined);
    assert.equal(plain.aliasOf, undefined);
    assert.equal(plain.modelDir, ".dsh/glm/glm-5.3-flash");

    // Cycle in config: route still works, model unchanged, warning surfaced.
    await writeFile(
        join(workspace, ".dsh", "meta", "config.json"),
        JSON.stringify({ version: 1, modelAliases: { "loopa": "loopb", "loopb": "loopa" } }),
        "utf8",
    );
    const loopCtx = { sessionProjections: { stateOf: () => ({ model: "loopa" }) }, get: () => undefined };
    const loop = await createMetaRouteTool(loopCtx, cfg).execute({}, exec);
    assert.equal(loop.code, "OK");
    assert.equal(loop.model, "loopa");
    assert.equal(loop.aliasOf, undefined);
    assert.ok(typeof loop.aliasWarning === "string");
    // restore a clean config for later tests
    await writeFile(join(workspace, ".dsh", "meta", "config.json"), JSON.stringify({ version: 1 }), "utf8");
});


await check("meta_config alias: set/list/remove preserves other keys, allows cross-family, rejects cycle", async () => {
    const configFile = join(workspace, ".dsh", "meta", "config.json");
    await mkdir(join(workspace, ".dsh", "meta"), { recursive: true });
    await writeFile(configFile, JSON.stringify({ version: 1 }), "utf8");
    const tool = createMetaConfigTool(ctx, cfg);
    const alias = (args) => tool.execute({ domain: "alias", ...args }, exec);

    let r = await alias({ action: "set", from: "deepseek-reasoner", to: "deepseek-flash" });
    assert.equal(r.code, "OK");
    assert.equal(r.warning, undefined, "same family has no warning");

    r = await alias({ action: "set", from: "glm-4.6v", to: "deepseek-flash" });
    assert.equal(r.code, "OK");
    assert.ok(typeof r.warning === "string", "cross-family is allowed but warned");

    const onDisk = JSON.parse(await readFile(configFile, "utf8"));
    assert.equal(onDisk.version, 1, "unrelated keys survive");
    assert.deepEqual(onDisk.modelAliases, { "deepseek-reasoner": "deepseek-flash", "glm-4.6v": "deepseek-flash" });

    const list = await alias({ action: "list" });
    assert.deepEqual(list.modelAliases, onDisk.modelAliases);

    assert.equal((await alias({ action: "set", from: "solo", to: "solo" })).code, "USAGE", "self alias rejected");
    assert.equal((await alias({ action: "set", from: "deepseek-flash", to: "deepseek-reasoner" })).code, "USAGE", "cycle rejected");
    assert.equal((await alias({ action: "set", from: "a" })).code, "USAGE", "to required");
    assert.equal((await alias({ action: "remove", from: "nope" })).code, "USAGE", "unknown alias");

    r = await alias({ action: "remove", from: "glm-4.6v" });
    assert.equal(r.code, "OK");
    assert.equal(r.modelAliases["glm-4.6v"], undefined);

    await writeFile(configFile, JSON.stringify({ version: 1 }), "utf8");
});

await check("v3.1: inventory carries every type's path plan (paths only)", async () => {
    await mkdir(join(workspace, ".dsh", "public", "meta"), { recursive: true });
    await writeFile(join(workspace, ".dsh", "public", "meta", "META策略.md"), "# META\n正文", "utf8");
    await mkdir(join(workspace, ".dsh", "public", "business"), { recursive: true });
    await writeFile(join(workspace, ".dsh", "public", "business", "细则.md"), "# 细则\n正文", "utf8");
    await writeFile(join(workspace, ".dsh", "public", "business", "J007-paper.md"), "# 0001\n正文", "utf8");
    const planCtx = { sessionProjections: ctx.sessionProjections, get: () => undefined };
    const planCfg = normalizeConfig({ root: workspace, inventoryPlan: true, presets: [{ theme: "t", taskTypes: ["business", "plugin"] }] });
    const tool = createMetaRouteTool(planCtx, planCfg);
    const inv = await tool.execute({}, exec);
    assert.ok(inv.plan, "inventory must carry the plan when opted in");
    // v3.2: public/meta bodies are injected into the system prompt, so the plan
    // must NOT list them again (double payment).
    assert.equal(inv.plan.bootstrapInjected, true);
    assert.ok(!inv.plan.shared.some((p) => p.endsWith("public/meta/META策略.md")), "injected files are not re-listed");
    const noInject = normalizeConfig({ root: workspace, bootstrap: false, inventoryPlan: true, presets: [{ theme: "t", taskTypes: ["business", "plugin"] }] });
    const plain = await createMetaRouteTool(planCtx, noInject).execute({}, exec);
    assert.equal(plain.plan.bootstrapInjected, false);
    assert.ok(plain.plan.shared.some((p) => p.endsWith("public/meta/META策略.md")), "without bootstrap the plan carries public/meta");
    assert.ok((inv.plan.perType["business"] ?? []).every((p) => !p.includes("/public/")), "per-type part never lists public/ — the manual is a skill");
    assert.ok(!inv.plan.perType["business"].some((p) => p.endsWith("0001-paper.md")), "knowledge papers stay search-only");
    const all = [...inv.plan.shared, ...Object.values(inv.plan.perType).flat()];
    for (const p of all) {
        assert.ok(p.startsWith(".dsh/"), `plan path must be .dsh-prefixed, got ${p}`);
        assert.ok(!p.includes("\n"));
    }
    const rendered = tool.output.render({}, inv)[0].text;
    assert.ok(rendered.includes("shared:") && rendered.includes("business:"), "render must surface the plan");
    // default: the zero-arg inventory stays small; type mode is explicit
    const offCfg = normalizeConfig({ root: workspace, presets: [{ theme: "t", taskTypes: ["business", "plugin"] }] });
    const off = await createMetaRouteTool(planCtx, offCfg).execute({}, exec);
    assert.equal(off.plan, undefined, "inventoryPlan must default to off");
    assert.equal(off.routeMode, "type", "inventory must declare type mode");
    assert.ok(String(off.nextHint).includes("taskType"), "nextHint must demand taskType");
});

await check("v3.2: loadMetaBootstrap injects bodies, skips revlogs and papers", async () => {
    const dir = join(workspace, ".dsh", "public", "meta");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "META策略.md"), "# META\n正文A", "utf8");
    await writeFile(join(dir, "META策略.md.revlog.md"), "# 修订日志\n- x", "utf8");
    await writeFile(join(dir, "J007-paper.md"), "# 论文\n正文B", "utf8");
    const loaded = loadMetaBootstrap(dir, 0);
    assert.ok(loaded.text.includes("正文A"), "body must be injected");
    assert.ok(!loaded.text.includes("修订日志"), "signing mirror must not be injected");
    assert.ok(!loaded.text.includes("正文B"), "papers stay search-only");
    assert.deepEqual(loaded.files, ["META策略.md"]);
    assert.ok(loaded.text.startsWith("## Meta library: always-read prompts\n"), "english header first");
    assert.ok(!loaded.text.includes("(already loaded)"), "framework header does not restate what the section already shows");
    // cap: every block beyond the budget is skipped, and reported
    const capped = loadMetaBootstrap(dir, 5);
    assert.equal(capped.truncated, true);
    assert.equal(capped.files.length, 0);
    // absent dir -> empty, no throw
    assert.equal(loadMetaBootstrap(join(workspace, "nope"), 0).text, "");
});

await check("v3.2: installBootstrap registers a per-agent section", async () => {
    const handlers = [];
    const fakeCtx = {
        get: (name) => (name === "workingDirectory" ? { get: () => workspace } : undefined),
        on: (name, fn) => { if (name === "agent/created") handlers.push(fn); },
        effect: (fn) => fn(),
    };
    installBootstrap(fakeCtx, normalizeConfig({ root: workspace }));
    assert.equal(handlers.length, 1, "must listen to agent/created");
    const sections = [];
    const agent = {
        session: { id: "s" },
        ctx: { effect: (fn) => fn(), systemPrompt: { section: (s) => { sections.push(s); return () => {}; } } },
    };
    handlers[0]({ agent });
    assert.equal(sections.length, 1);
    assert.equal(sections[0].name, BOOTSTRAP_SECTION);
    assert.ok(Number.isFinite(sections[0].order));
    assert.ok(sections[0].text.includes("正文A"), "section text carries the workspace bodies");
    // off switch: no listener, no section
    const off = [];
    installBootstrap({ get: () => undefined, on: (n, fn) => off.push(fn), effect: (fn) => fn() }, normalizeConfig({ root: workspace, bootstrap: false }));
    assert.equal(off.length, 0, "bootstrap:false must not register anything");
});

await check("v4: a reload keeps the Leader's section instead of re-injecting it", async () => {
    const disposers = [];
    const live = [];
    const fakeCtx = {
        get: (name) => (name === "workingDirectory" ? { get: () => workspace }
            : name === "agents" ? { list: () => live } : undefined),
        on: () => () => {},
        effect: (fn) => { const dispose = fn(); if (typeof dispose === "function") disposers.push(dispose); return dispose; },
    };
    const sections = [];
    const agent = {
        session: { id: "s" },
        ctx: { effect: (fn) => fn(), systemPrompt: { section: (s) => { sections.push(s); return () => {}; } } },
    };
    live.push(agent);
    installBootstrap(fakeCtx, normalizeConfig({ root: workspace }));
    assert.equal(sections.length, 1, "an agent that already exists is adopted at install");
    assert.equal(sections[0].name, BOOTSTRAP_SECTION);
    for (const dispose of disposers) dispose();
    assert.equal(sections.length, 1, "unloading the row must not dispose the agent's section");

    // A reload runs the same install again: the host throws on a duplicate name,
    // and that throw must stay inside the plugin.
    const dupCtx = {
        get: (name) => (name === "workingDirectory" ? { get: () => workspace }
            : name === "agents" ? { list: () => [{ session: { id: "s" }, ctx: { effect: (fn) => fn(), systemPrompt: { section: () => { throw new Error("duplicate section"); } } } }] } : undefined),
        on: () => () => {},
        effect: (fn) => fn(),
    };
    let threw = false;
    try {
        installBootstrap(dupCtx, normalizeConfig({ root: workspace }));
    } catch {
        threw = true;
    }
    assert.equal(threw, false, "a duplicate registration is swallowed, never thrown");
});


await check("v3.3: subagents skip the bootstrap by default, project config opts them back in", async () => {
    const handlers = [];
    const fakeCtx = {
        get: (name) => (name === "workingDirectory" ? { get: () => workspace } : undefined),
        on: (name, fn) => { if (name === "agent/created") handlers.push(fn); },
        effect: (fn) => fn(),
    };
    installBootstrap(fakeCtx, normalizeConfig({ root: workspace }));
    const make = (origin) => {
        const sections = [];
        return {
            session: origin === undefined ? { id: "s" } : { id: "s", header: { origin } },
            ctx: { effect: (fn) => fn(), systemPrompt: { section: (sec) => { sections.push(sec); return () => {}; } } },
            sections,
        };
    };
    const main = make(undefined);
    handlers[0]({ agent: main });
    assert.equal(main.sections.length, 1, "main agent still gets the bootstrap");
    const child = make("subagent");
    handlers[0]({ agent: child });
    assert.equal(child.sections.length, 0, "subagent is skipped by default");
    const metaDir = join(workspace, ".dsh", "meta");
    await mkdir(metaDir, { recursive: true });
    await writeFile(join(metaDir, "config.json"), JSON.stringify({ bootstrapSubagents: true }), "utf8");
    const child2 = make("subagent");
    handlers[0]({ agent: child2 });
    assert.equal(child2.sections.length, 1, "bootstrapSubagents:true opts children back in");
    await rm(join(metaDir, "config.json"), { force: true });
});

await check("v4: loadSubagentPrompt reads the configured prompt file", async () => {
    const dir = join(workspace, ".dsh", "meta");
    await mkdir(dir, { recursive: true });
    const file = join(dir, "SUBAGENTS.md");
    assert.equal(loadSubagentPrompt(workspace).text, "", "absent file -> empty");
    await writeFile(file, "\uFEFF# 子代理\n子代理正文", "utf8");
    const loaded = loadSubagentPrompt(workspace);
    assert.ok(loaded.text.includes("子代理正文"), "bodies are injected");
    assert.ok(loaded.text.startsWith("## Subagent prompt\n"), "english header first");
    assert.ok(!loaded.text.includes("(already loaded)"), "framework header does not restate what the section already shows");
    assert.equal(loaded.file, ".dsh/meta/SUBAGENTS.md");
    // the file name is Owner config: any flat .md name is honored, paths are refused
    await writeFile(join(dir, "HOLDER.md"), "# 席\n席位正文", "utf8");
    assert.equal(loadSubagentPrompt(workspace, "HOLDER.md").file, ".dsh/meta/HOLDER.md");
    assert.equal(loadSubagentPrompt(workspace, "../evil.md").file, ".dsh/meta/SUBAGENTS.md", "path traversal falls back to the default name");
    await rm(join(dir, "HOLDER.md"), { force: true });
    await writeFile(file, "   \n", "utf8");
    assert.equal(loadSubagentPrompt(workspace).text, "", "blank file -> empty");
    await rm(file, { force: true });
});

await check("v4: a child gets the subagent prompt INSTEAD of the parent prefix", async () => {
    const handlers = [];
    const fakeCtx = {
        get: (name) => (name === "workingDirectory" ? { get: () => workspace } : undefined),
        on: (name, fn) => { if (name === "agent/created") handlers.push(fn); },
        effect: (fn) => fn(),
    };
    installBootstrap(fakeCtx, normalizeConfig({ root: workspace }));
    const make = () => {
        const sections = [];
        return {
            session: { id: "s", header: { origin: "subagent" } },
            ctx: { effect: (fn) => fn(), systemPrompt: { section: (s) => { sections.push(s); return () => {}; } } },
            sections,
        };
    };
    const noPrompt = make();
    handlers[0]({ agent: noPrompt });
    assert.equal(noPrompt.sections.length, 0, "no child prompt and no opt-in -> nothing");
    await mkdir(join(workspace, ".dsh", "meta"), { recursive: true });
    await writeFile(join(workspace, ".dsh", "meta", "SUBAGENTS.md"), "# 子代理\n子代理正文", "utf8");
    const child = make();
    handlers[0]({ agent: child });
    assert.equal(child.sections.length, 1);
    assert.equal(child.sections[0].name, SUBAGENT_SECTION);
    assert.ok(child.sections[0].text.includes("子代理正文"));
    assert.ok(!child.sections[0].text.includes("正文A"), "parent prefix is replaced, not appended");
    await writeFile(join(workspace, ".dsh", "meta", "config.json"), JSON.stringify({ subagentPrompt: false }), "utf8");
    const off = make();
    handlers[0]({ agent: off });
    assert.equal(off.sections.length, 0, "subagentPrompt:false disables the child prompt");
    await rm(join(workspace, ".dsh", "meta", "config.json"), { force: true });
    await rm(join(workspace, ".dsh", "meta", "SUBAGENTS.md"), { force: true });
});

await check("v4: readProjectConfig surfaces both subagent switches", async () => {
    const dir = join(workspace, ".dsh", "meta");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "config.json"), JSON.stringify({ bootstrapSubagents: true, subagentPrompt: false }), "utf8");
    const p = await readProjectConfig(normalizeConfig({ root: workspace }), { bootstrapSubagents: false, subagentPrompt: true });
    assert.equal(p.bootstrapSubagents, true);
    assert.equal(p.subagentPrompt, false);
    // the file name is project config as well
    await writeFile(join(dir, "config.json"), JSON.stringify({ subagentPromptFile: "HOLDER.md" }), "utf8");
    const q = await readProjectConfig(normalizeConfig({ root: workspace }), {});
    assert.equal(q.subagentPromptFile, "HOLDER.md");
    await rm(join(dir, "config.json"), { force: true });
});

await check("v5: bootstrap sits at the end of the system prompt", () => {
    assert.ok(BOOTSTRAP_ORDER > 10200, "bootstrap order follows DEPLOYMENT_PERSONA_SUFFIX (10200)");
    assert.ok(SUBAGENT_ORDER > 10200, "subagent prompt order follows the last host section");
});

await check("v5: context channel places the bootstrap before or after the deferred catalog", async () => {
    const metaDir = join(workspace, ".dsh", "public", "meta");
    await mkdir(metaDir, { recursive: true });
    await writeFile(join(metaDir, "META策略.md"), "# META\n正文A", "utf8");
    const setup = (placement) => {
        let assemble;
        let created;
        const fakeCtx = {
            get: (name) => (name === "workingDirectory" ? { get: () => workspace } : undefined),
            on: (name, fn) => { if (name === "agent/created") created = fn; else if (name === "system-prompt/assemble") assemble = fn; },
            effect: (fn) => fn(),
        };
        installBootstrap(fakeCtx, normalizeConfig({ root: workspace, bootstrapChannel: "context", bootstrapContextPlacement: placement }));
        const agent = {
            session: { id: "s-context-" + placement },
            ctx: { effect: (fn) => fn(), systemPrompt: { section: () => { throw new Error("context channel must not register a system section"); } } },
        };
        created({ agent });
        return { assemble, agent };
    };
    const catalog = { name: "tool-search:catalog", text: "- deferred_tool" };
    const base = { sections: [], contexts: [{ name: "working_directory", text: "wd" }, catalog] };
    const before = setup("before");
    const settledBefore = await before.assemble(base, { agent: before.agent }, async () => base);
    const namesBefore = settledBefore.contexts.map((e) => e && e.name);
    assert.ok(namesBefore.includes(BOOTSTRAP_CONTEXT), "bootstrap context is injected");
    assert.ok(namesBefore.indexOf(BOOTSTRAP_CONTEXT) < namesBefore.indexOf("tool-search:catalog"), "default placement is before the catalog");
    assert.ok(settledBefore.contexts.find((e) => e.name === BOOTSTRAP_CONTEXT).text.includes("正文A"));
    const after = setup("after");
    const settledAfter = await after.assemble(base, { agent: after.agent }, async () => base);
    const namesAfter = settledAfter.contexts.map((e) => e && e.name);
    assert.ok(namesAfter.indexOf(BOOTSTRAP_CONTEXT) === namesAfter.indexOf("tool-search:catalog") + 1, "after placement follows the catalog");
    await rm(join(metaDir, "META策略.md"), { force: true });
});

await check("v4: presence probe requires a regular file (not a folder)", async () => {
    const dir = join(workspace, ".dsh", "meta");
    await mkdir(join(dir, "DIR.md"), { recursive: true });
    await writeFile(join(dir, "config.json"), JSON.stringify({ subagentPromptFile: "DIR.md" }), "utf8");
    const st = await metaSettingsState(normalizeConfig({ root: workspace }));
    assert.equal(st.subagentPromptFile, "DIR.md");
    assert.equal(st.subagentPromptPresent, false, "a directory must not read as present");
    await writeFile(join(dir, "REAL.md"), "# x", "utf8");
    await writeFile(join(dir, "config.json"), JSON.stringify({ subagentPromptFile: "REAL.md" }), "utf8");
    const st2 = await metaSettingsState(normalizeConfig({ root: workspace }));
    assert.equal(st2.subagentPromptPresent, true);
    await rm(join(dir, "DIR.md"), { recursive: true, force: true });
    await rm(join(dir, "REAL.md"), { force: true });
    await rm(join(dir, "config.json"), { force: true });
});

await check("v4: session-less settings scope to the last session workspace", async () => {
    const dir = join(workspace, ".dsh", "meta");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "SUBAGENTS.md"), "# 子代理\n正文", "utf8");
    await writeFile(join(dir, "config.json"), JSON.stringify({ subagentPromptFile: "SUBAGENTS.md" }), "utf8");
    rememberWorkspace(workspace);
    const st = await metaSettingsState(normalizeConfig({}));
    assert.equal(st.subagentPromptFile, "SUBAGENTS.md", "the column follows the last session workspace");
    assert.equal(st.subagentPromptPresent, true);
    await rm(join(dir, "config.json"), { force: true });
    await rm(join(dir, "SUBAGENTS.md"), { force: true });
});


await check("custToolBackgroundAfterMs: normalizeConfig, Config schema, SETTINGS_FIELDS, knobs HTTP & client UI", async () => {
    const defCfg = normalizeConfig(undefined);
    assert.equal(defCfg.custToolBackgroundAfterMs, 1000, "default threshold is 1000ms");
    assert.equal(normalizeConfig({ custToolBackgroundAfterMs: 0 }).custToolBackgroundAfterMs, 0, "0ms is valid");
    assert.equal(normalizeConfig({ custToolBackgroundAfterMs: 2500 }).custToolBackgroundAfterMs, 2500);
    for (const bad of [-1, 1.5, NaN, Infinity, "fast", null, 600001]) {
        assert.equal(normalizeConfig({ custToolBackgroundAfterMs: bad }).custToolBackgroundAfterMs, 1000, "invalid value falls back to 1000: " + String(bad));
    }

    const { apply, Config, SETTINGS_FIELDS } = await import("../lib/index.js");
    const { readStored } = await import("../settings.js");
    const field = SETTINGS_FIELDS.find((f) => f.key === "custToolBackgroundAfterMs");
    assert.ok(field, "SETTINGS_FIELDS contains custToolBackgroundAfterMs");
    assert.equal(field.type, "number");
    assert.equal(field.min, 0);
    assert.equal(field.max, 600000);
    assert.ok(/[\u4e00-\u9fff]/.test(field.label) && /[\u4e00-\u9fff]/.test(field.hint), "field carries Chinese label and hint");
    const validatedDefault = Config({ enabled: true });
    assert.equal(validatedDefault.custToolBackgroundAfterMs, 1000, "Config schema defaults custToolBackgroundAfterMs to 1000");

    // Mount plugin with mock webServer + fake jobs to verify knobs persistence & hot effect on custom_tool
    const routes = new Map();
    const registeredTools = new Map();
    const fakeJobs = {
        calls: [],
        records: new Map(),
        start(spec) {
            const id = "k-job-1";
            this.calls.push(["start", spec]);
            const chunks = [];
            const handle = { append(text, opts) { chunks.push({ channel: opts?.channel || "stdout", text: String(text) }); }, progress() {} };
            const hooks = spec.run(handle);
            assert.ok(hooks && typeof hooks === "object" && !(hooks instanceof Promise) && typeof hooks.then !== "function", "run(job) must synchronously return JobHooks, not Promise");
            assert.equal(typeof hooks.cancel, "function", "JobHooks must expose cancel");
            assert.ok(hooks.done instanceof Promise, "JobHooks.done must be a Promise");
            const boundCancel = hooks.cancel.bind(hooks);
            const rec = { id, status: "running", exitCode: undefined, detail: "", chunks, hooks, boundCancel, donePromise: null };
            rec.donePromise = hooks.done.then((outcome) => {
                rec.status = outcome?.status ?? "completed";
                rec.exitCode = outcome?.exitCode;
                rec.detail = outcome?.detail || "";
                return outcome;
            });
            this.records.set(id, rec);
            return id;
        },
        async wait(id, ms, owner) {
            this.calls.push(["wait", id, ms, owner]);
            const rec = this.records.get(id);
            if (ms > 0) await Promise.race([rec.donePromise, new Promise((r) => setTimeout(r, ms))]);
            return { id, status: rec.status, exitCode: rec.exitCode, detail: rec.detail };
        },
        async read(id, owner) {
            this.calls.push(["read", id, owner]);
            const rec = this.records.get(id);
            return { job: { id, status: rec.status, exitCode: rec.exitCode, detail: rec.detail }, chunks: rec.chunks, result: undefined };
        },
        async detach(id, owner) {
            this.calls.push(["detach", id, owner]);
            const rec = this.records.get(id);
            return { id, attached: false, status: rec.status };
        },
        async remove(id, owner) {
            this.calls.push(["remove", id, owner]);
            this.records.delete(id);
        },
    };
    const disposers = [];
    const pluginCtx = {
        effect(fn) { const d = fn(); if (typeof d === "function") disposers.push(d); return d || (() => {}); },
        on: () => () => {},
        get: (name) => (name === "jobs" ? fakeJobs : undefined),
        sessionProjections: { register: () => () => {} },
        systemPrompt: { section: () => () => {} },
        webServer: { register(r) { routes.set(r.path, r.handler); return () => {}; } },
        tools: { register(t) { registeredTools.set(t.name, t); return () => {}; }, get: () => undefined, getAll: () => [] },
    };
    await mkdir(join(workspace, ".dsh", "custom_tools", "plugin"), { recursive: true });
    await writeFile(join(workspace, ".dsh", "custom_tools", "plugin", "noop.mjs"), "// noop\nexport const x = 1;\n", "utf8");
    apply(pluginCtx, { root: workspace, bootstrap: false });
    const knobsHandler = routes.get("/api/meta-tools/knobs");
    assert.ok(typeof knobsHandler === "function", "/api/meta-tools/knobs route registered");

    const callKnobs = async (method, payload) => {
        const body = payload === undefined ? "" : JSON.stringify(payload);
        const req = {
            method,
            on(evt, fn) {
                if (evt === "data" && body !== "") fn(Buffer.from(body));
                if (evt === "end") queueMicrotask(fn);
                return this;
            },
        };
        const out = { status: 200, body: "" };
        const res = { writeHead(s) { out.status = s; }, end(b) { out.body = b; } };
        await knobsHandler(req, res);
        return { status: out.status, json: JSON.parse(out.body) };
    };

    const g1 = await callKnobs("GET");
    assert.equal(g1.status, 200);
    assert.equal(g1.json.values.custToolBackgroundAfterMs, 1000);
    assert.ok(g1.json.fields.some((f) => f.key === "custToolBackgroundAfterMs"));

    // Invalid POST rejected with 400
    for (const invalidVal of [-1, 600001, "nope"]) {
        const badRes = await callKnobs("POST", { custToolBackgroundAfterMs: invalidVal });
        assert.equal(badRes.status, 400, "invalid knobs POST returns 400 for " + String(invalidVal));
    }

    // Valid POST persists and updates live cfg hot (1000 -> 0 immediately changes custom_tool run behavior)
    const p1 = await callKnobs("POST", { custToolBackgroundAfterMs: 0 });
    assert.equal(p1.status, 200);
    assert.equal(p1.json.values.custToolBackgroundAfterMs, 0);
    assert.equal(readStored("meta-tools").custToolBackgroundAfterMs, 0);

    const customTool = registeredTools.get("custom_tool");
    const runAfterHotSet = await customTool.execute({ op: "run", tool: "plugin/noop" }, { agent: { session: { id: "knobs-hot-sess" } } });
    assert.equal(runAfterHotSet.background, true, "hot setting custToolBackgroundAfterMs=0 takes effect immediately without reload");
    assert.equal(runAfterHotSet.jobId, "k-job-1");
    assert.ok(fakeJobs.calls.some(([op, id, ms]) => op === "wait" && id === "k-job-1" && ms === 0));

    // Restore valid positive threshold via knobs POST
    const p2 = await callKnobs("POST", { custToolBackgroundAfterMs: 2500 });
    assert.equal(p2.status, 200);
    assert.equal(p2.json.values.custToolBackgroundAfterMs, 2500);
    assert.equal(readStored("meta-tools").custToolBackgroundAfterMs, 2500);

    // Client UI test: ensure KnobsInline renders custToolBackgroundAfterMs label & hint and number input
    const clientCode = await readFile(join(import.meta.dirname, "..", "lib", "client.js"), "utf8");
    const vm = await import("node:vm");
    let loadedFactory = null;
    const prevFetch = globalThis.fetch;
    globalThis.fetch = async (url) => ({
        ok: true,
        status: 200,
        async json() {
            if (String(url).includes("/knobs")) return g1.json;
            return { ok: true, themes: {}, activeTheme: "", settingsFile: "", hasDsh: false, seats: [] };
        },
    });
    const fakeReact = {
        useState(init) { return [init, () => {}]; },
        useEffect(fn) { try { fn(); } catch { /* noop */ } },
        useCallback(fn) { return fn; },
        createElement(type, props, ...children) { return { type, props: props || {}, children }; },
    };
    const sandbox = {
        window: { __ModuleLoader__: { load({ factory }) { loadedFactory = factory; } } },
        document: undefined,
        navigator: { language: "zh-CN" },
        fetch: globalThis.fetch,
        setInterval: () => 1,
        clearInterval: () => {},
        console,
        Buffer,
    };
    try {
        vm.runInNewContext(clientCode, sandbox);
        assert.ok(typeof loadedFactory === "function", "client.js registers module loader factory");
        const exported = loadedFactory((dep) => (dep === "react" ? fakeReact : {}));
        assert.ok(typeof exported === "object");
        assert.ok(g1.json.fields.find((f) => f.key === "custToolBackgroundAfterMs").label.includes("后台阈值"));
        assert.ok(g1.json.fields.find((f) => f.key === "custToolBackgroundAfterMs").hint.includes("1000"));
    } finally {
        globalThis.fetch = prevFetch;
        for (const d of disposers) { try { d(); } catch {} }
    }
    // Wait cleanly for background noop job launched by knobs hot test before cleaning workspace
    const hotRec = fakeJobs.records.get("k-job-1");
    if (hotRec) await hotRec.donePromise;
    await rm(join(workspace, ".dsh", "custom_tools"), { recursive: true, force: true });
});

await check("freezeSdk: frontend-configurable (Config default, normalizeConfig, SETTINGS_FIELDS)", async () => {
    const { Config, SETTINGS_FIELDS } = await import("../lib/index.js");
    assert.equal(Config({ enabled: true }).freezeSdk, false, "Config schema defaults freezeSdk to false");
    assert.equal(Config({ enabled: true, freezeSdk: true }).freezeSdk, true, "Config schema accepts freezeSdk");
    assert.equal(normalizeConfig({}).freezeSdk, false);
    assert.equal(normalizeConfig({ freezeSdk: true }).freezeSdk, true);
    const field = SETTINGS_FIELDS.find((f) => f.key === "freezeSdk");
    assert.ok(field, "SETTINGS_FIELDS exposes freezeSdk");
    assert.equal(field.type, "boolean");
    assert.ok(/[\u4e00-\u9fff]/.test(field.label) && /[\u4e00-\u9fff]/.test(field.hint), "field carries Chinese label and hint");
    assert.equal(Config({ enabled: true }).incrementalCatalog, false, "Config schema defaults incrementalCatalog to false");
    assert.equal(Config({ enabled: true, incrementalCatalog: true }).incrementalCatalog, true, "Config schema accepts incrementalCatalog");
    assert.equal(Config({ enabled: true }).catalogNoticeChannel, "context", "Config schema defaults catalogNoticeChannel to context");
    assert.equal(normalizeConfig({}).incrementalCatalog, false);
    assert.equal(normalizeConfig({ incrementalCatalog: true }).incrementalCatalog, true);
    assert.equal(normalizeConfig({ catalogNoticeChannel: "user" }).catalogNoticeChannel, "user");
    assert.equal(normalizeConfig({ catalogNoticeChannel: "bogus" }).catalogNoticeChannel, "context");
    const incField = SETTINGS_FIELDS.find((f) => f.key === "incrementalCatalog");
    assert.ok(incField && incField.type === "boolean" && /[\u4e00-\u9fff]/.test(incField.label), "SETTINGS_FIELDS exposes incrementalCatalog");
    const chField = SETTINGS_FIELDS.find((f) => f.key === "catalogNoticeChannel");
    assert.ok(chField && chField.type === "enum" && chField.options.map((o) => o.value).join(",") === "context,user", "SETTINGS_FIELDS exposes catalogNoticeChannel with both modes");
});

const summary = `RESULT run.mjs: pass=${pass} fail=${failCount}`;
console.log(summary);
await rm(tmp, { recursive: true, force: true });
if (failCount > 0) process.exit(1);
