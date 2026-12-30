// tool-search.test.mjs - session-frozen manifest fixtures (bad sample must FAIL).
// Compares the FULL rendered runtime-context snapshot, not just the manifest text.
import { HOST_MODULES_OK } from "./host-hooks.mjs";

const real = HOST_MODULES_OK;

const { createToolSearch, freezeManifest, installToolSearch } = await import("../lib/tool-search.js");
const TEST_GROUPS = {
    "godot-ai-orchestration": ["mcp__godot-ai__*", "godot-files", "godot_check"],
    "cordis-plugin-development": ["plugin_manager", "plugin_market"],
    "official-plugins": ["plugin_manager", "plugin_market"],
    plugin: ["plugin_manager", "plugin_market"],
};
const out = [];
const ok = (n, c, note = "") => out.push((c ? "PASS " : "FAIL ") + n + (note ? " | " + note : ""));
// Same join as the host's renderContextSnapshot (contexts joined, fixed preamble).
const snapshot = (assembly) => {
    const body = assembly.contexts.map((c) => c.text).join("\n\n");
    return body === "" ? "" : "Current runtime context. This snapshot supersedes earlier runtime-context snapshots.\n\n" + body;
};
const makeTools = () => {
    let schemas = Array.from({ length: 20 }, (_, i) => ({ name: "tool_" + i, description: "does thing " + i, parameters: { type: "object", properties: {} } }));
    return {
        add: (name) => schemas.push({ name, description: "registered later", parameters: { type: "object", properties: {} } }),
        shrink: (n) => { schemas = schemas.slice(0, n); },
        get: () => schemas,
        ctx: {
            tools: { getAll: () => schemas.map((s) => ({ ...s })), get: (n) => schemas.find((s) => s.name === n), execute: async () => ({}) },
            logger: { warn() {} },
            on() {},
        },
    };
};
const assembly = (schemas) => ({
    sections: [{ name: "tools:sdk", text: "SDK" }],
    tools: schemas.map((s) => ({ name: s.name, description: s.description, parameters: s.parameters })),
    contexts: [],
});

// 1. warm-set + registry change inside one session -> identical snapshot
const t1 = makeTools();
const b1 = createToolSearch(t1.ctx);
const scope = { session: { id: "s1", header: { cwd: process.cwd() } } };
const first = freezeManifest(await b1.engine.assemble(assembly(t1.get()), scope), scope, b1.frozen);
const s1 = snapshot(first);
ok("first assembly carries a catalog", s1.includes("tool-search:catalog") || s1.includes("tool_0"));
t1.add("late_tool");
const secondRaw = await b1.engine.assemble(assembly(t1.get()), scope);
const second = freezeManifest(secondRaw, scope, b1.frozen);
ok("registry change -> identical snapshot", snapshot(second) === s1);
ok("bad sample: engine alone drifts", snapshot(secondRaw) !== s1);
// The frozen FACE (tool table), not only the listing text, must survive a registry change.
ok("frozen face keeps the tool table",
    Array.isArray(second.tools) && JSON.stringify(second.tools) === JSON.stringify(first.tools)
    && !second.tools.some((t) => t.name === "late_tool"),
    "tools=" + (Array.isArray(second.tools) ? second.tools.length : "none"));

// 2. a second session gets its own live snapshot
const scope2 = { session: { id: "s2", header: { cwd: process.cwd() } } };
const other = freezeManifest(await b1.engine.assemble(assembly(t1.get()), scope2), scope2, b1.frozen);
ok("per-session isolation", snapshot(other) !== s1 && snapshot(other).includes("late_tool"));

// 3. tier 0 first: no manifest, no freeze; the first manifest freezes once and stays
const t2 = makeTools();
t2.shrink(4);
const b2 = createToolSearch(t2.ctx);
const s3 = { session: { id: "s3", header: { cwd: process.cwd() } } };
const t0 = freezeManifest(await b2.engine.assemble(assembly(t2.get()), s3), s3, b2.frozen);
ok("tier 0 leaves nothing frozen", !b2.frozen.has("session:s3") && !snapshot(t0).includes("Deferred tool catalog"));
for (let i = 0; i < 25; i++) t2.add("extra_" + i);
const grow = freezeManifest(await b2.engine.assemble(assembly(t2.get()), s3), s3, b2.frozen);
const growSnap = snapshot(grow);
ok("tier 0 -> 1 freezes the first real manifest", b2.frozen.has("session:s3") && growSnap.includes("Deferred tool catalog"));
t2.add("post_freeze");
const after = freezeManifest(await b2.engine.assemble(assembly(t2.get()), s3), s3, b2.frozen);
ok("post-freeze registration stays invisible", snapshot(after) === growSnap);

// 6. names stay listed even when the full listing blows the budget (tier capped at 2)
const t3 = makeTools();
const b3 = createToolSearch(t3.ctx);
const s6 = { session: { id: "s6", header: { cwd: process.cwd() } } };
for (let i = 0; i < 400; i++) t3.add("bulk_" + i);
const capped = freezeManifest(await b3.engine.assemble(assembly(t3.get()), s6), s6, b3.frozen);
const capSnap = snapshot(capped);
ok("tier capped at 2: every tool stays listed by name", capSnap.includes("tool_0") && capSnap.includes("bulk_399"));

// 7. the SDK declaration block is part of the frozen face (a new tool must not grow it)
const sdkFrozen = new Map();
const asm1 = { sections: [{ name: "tools:sdk", text: "SDK-A" }], tools: [{ name: "a" }], contexts: [{ name: "tool-search:catalog", text: "CAT-A" }] };
const asm2 = { sections: [{ name: "tools:sdk", text: "SDK-B" }], tools: [{ name: "a" }, { name: "ask_user_question" }], contexts: [{ name: "tool-search:catalog", text: "CAT-B" }] };
const sc = { session: { id: "s7" } };
freezeManifest(asm1, sc, sdkFrozen);
const kept = freezeManifest(asm2, sc, sdkFrozen);
ok("frozen face keeps the SDK block",
    kept.sections[0].text === "SDK-A" && kept.tools.length === 1 && kept.contexts[0].text === "CAT-A");

// 4. two engines -> one catalog context after freeze (duplicates collapsed)
const dup = { contexts: [{ name: "tool-search:catalog", text: "A" }, { name: "tool-search:catalog", text: "B" }, { name: "sandbox", text: "S" }] };
const deduped = freezeManifest(dup, { session: { id: "s4" } }, new Map());
ok("duplicate catalogs collapsed", deduped.contexts.filter((c) => c.name === "tool-search:catalog").length === 1);

// 5. wiring: every registration is effect-scoped, all five tools land
const effects = [];
const registered = [];
const fakeCtx = {
    tools: { getAll: () => [], get: () => undefined, execute: async () => ({}), register: (tool) => { registered.push(tool.name); return () => {}; } },
    logger: { warn() {} },
    on: () => () => {},
    effect: (fn, label) => { effects.push(label); return fn(); },
};
installToolSearch(fakeCtx);
ok("registrations are effect-scoped", effects.length === 4 && effects.includes("dsh-meta-tools: tool-search restrictions"), effects.join(","));
ok("all five tools registered", ["tool_search", "tool_describe", "tool_call", "tool_slimmer_catalog", "tool_slimmer_update_config"].every((n) => registered.includes(n)), registered.join(","));

// 6. another engine already owns the bridge names -> skip, never take meta-tools down
let registeredOnClash = 0;
let clashEffects = 0;
let clashHooks = 0;
const clashCtx = {
    tools: { getAll: () => [], get: (n) => (n === "tool_search" ? {} : undefined), execute: async () => ({}), register: () => { registeredOnClash++; return () => {}; } },
    logger: { warn() {} },
    on: () => { clashHooks++; return () => {}; },
    effect: (fn) => { clashEffects++; return fn(); },
};
let clashThrew = false;
try { installToolSearch(clashCtx); } catch { clashThrew = true; }
ok("name clash skips tools but keeps the freeze hook", !clashThrew && registeredOnClash === 0 && clashHooks === 6 && clashEffects === 2, "hooks=" + clashHooks + " effects=" + clashEffects);

// 7. strict ptc: tool_call is not declared (nested dispatch cannot work there)
{
    const t4 = makeTools();
    t4.ctx.ptcSections = true;
    const b4 = createToolSearch(t4.ctx);
    const s8 = { session: { id: "s8", header: { cwd: process.cwd() } } };
    const ptcAssembly = {
        sections: [
            { name: "tools:sdk", text: "interface ToolArgsMap {\n}" },
            { name: "tools:ptc-only", text: "only run_code may be called directly" },
        ],
        tools: [{ name: "run_code" }],
        contexts: [],
    };
    const assembled = await b4.engine.assemble(ptcAssembly, s8);
    ok("ptc: the run_code transport survives", Array.isArray(assembled.tools) && assembled.tools.some((x) => x.name === "run_code"));
    // Declaration-level rule, asserted without any renderer (stub renderer emits '').
    const { withoutPtcUndeclared } = await import("../lib/tools/ptc.js");
    const schemas = [{ name: "tool_search" }, { name: "tool_describe" }, { name: "tool_call" }, { name: "run_code" }];
    const kept = withoutPtcUndeclared(schemas).map((s) => s.name);
    ok("ptc: tool_call is dropped from the declarations", !kept.includes("tool_call"), kept.join(","));
    ok("ptc: the other bridges stay declared", kept.includes("tool_search") && kept.includes("tool_describe"), kept.join(","));
    ok("ptc: run_code is not filtered", kept.includes("run_code"), kept.join(","));
    // The filter itself is unconditional; only the PTC branch applies it, so a native
    // scope still declares tool_call. Assert that the branch is the only caller.
    const engineSource = await (await import("node:fs/promises")).readFile(new URL("../lib/tools/engine.js", import.meta.url), "utf8");
    const filterCalls = (engineSource.match(/withoutPtcUndeclared/g) || []).length;
    ok("the filter is applied only on the ptc branch", filterCalls === 2, "occurrences=" + filterCalls);
}

// 8. tool_call answers an actionable message when the nested dispatch is refused
{
    const { registerBridgeTools } = await import("../lib/tools/bridge.js");
    const registered = [];
    const ctx = {
        tools: {
            register(tool) { registered.push(tool); return () => {}; },
            get: (n) => ({ name: n }),
            execute: async () => { throw new Error("Tool batch execution failed"); },
        },
    };
    registerBridgeTools(ctx, {
        search: async () => ({ matches: [], mode: "keyword" }),
        describe: async () => undefined,
        warm: () => {},
        canCall: async () => true,
        isShadowed: async () => false,
        exists: () => true,
    });
    const call = registered.find((t) => t.name === "tool_call");
    const value = await call.execute({ name: "glob", arguments: {} }, { callId: "c1", agent: undefined });
    const parsed = JSON.parse(value);
    ok("nested failure is explained, not echoed", parsed.ok === false && /call the tool directly/.test(parsed.error), value);
    // A program call (parent token set) is refused before the nested batch: no execute()
    // attempt, and the message names the PTC limit rather than a batch error.
    let nestedAttempts = 0;
    ctx.tools.execute = async () => { nestedAttempts++; throw new Error("Tool batch execution failed"); };
    const ptcValue = await call.execute({ name: "glob", arguments: {} }, { callId: "c2", agent: undefined, parent: Symbol("program") });
    const ptcParsed = JSON.parse(ptcValue);
    ok("program call names the PTC limit", ptcParsed.ok === false && /inside run_code/.test(ptcParsed.error) && nestedAttempts === 0, ptcValue);
}

// 9. seat face: the eager override trims the SDK and suppresses the catalog
{
    const names = ["read", "write", "edit", "grep", "glob", "pwsh", "job_output", "godot-files"];
    for (const bridge of ["tool_search", "tool_describe", "tool_call"]) names.push(bridge);
    const seatSchemas = names.map((n) => ({ name: n, description: "d " + n, parameters: { type: "object", properties: {} } }));
    for (let i = 0; i < 20; i++) seatSchemas.push({ name: "mcp__srv__tool_" + i, description: "d", parameters: { type: "object", properties: {} } });
    const sdkText = "interface ToolArgsMap {\n" + seatSchemas.map((s) => "  " + s.name + ": { a?: string; };").join("\n")
        + "\n}\ninterface ToolOutputMap {\n" + seatSchemas.map((s) => "  " + s.name + ": unknown;").join("\n") + "\n}";
    const ptcAssembly = () => ({
        sections: [{ name: "tools:ptc-only", text: "only run_code" }, { name: "tools:sdk", text: sdkText }],
        tools: [{ name: "run_code" }],
        contexts: [],
    });
    const seatCtx = { tools: { getAll: () => seatSchemas.map((s) => ({ ...s })), get: () => undefined }, logger: { warn() {} }, on() {} };
    const seatEngine = createToolSearch(seatCtx);
    const seatScope = { session: { id: "seat1", header: { cwd: process.cwd() } } };
    const trimmed = await seatEngine.engine.assemble(ptcAssembly(), seatScope, { eager: new Set(["read", "write"]), manifest: false });
    const declared = trimmed.sections.find((s) => s.name === "tools:sdk").text;
    ok("seat face keeps the declared names", declared.includes("read:") && declared.includes("write:"));
    ok("seat face drops undeclared host tools", !declared.includes("mcp__srv__tool_0"));
    ok("seat face keeps the bridge declarations", declared.includes("tool_search:") && declared.includes("tool_describe:"));
    ok("seat face adds no catalog", !trimmed.contexts.some((c) => c.name === "tool-search:catalog"));
    const untrimmed = await seatEngine.engine.assemble(ptcAssembly(), seatScope, { eager: new Set(["read", "write"]) });
    ok("control: without suppression the catalog returns", untrimmed.contexts.some((c) => c.name === "tool-search:catalog"));
}
// 11. core mode: "replace" drops the base table, never the forced bridge names
{
    const { FORCED_EAGER } = await import("../lib/tools/groups.js");
    const { parseRuntimeFile } = await import("../lib/tools/config.js");
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const b = createToolSearch(makeTools().ctx);
    const base = b.config.core[0];
    const extend = await b.engine.eagerNames(undefined, [], { core: ["x_extra"] });
    const legacy = await b.engine.eagerNames(undefined, [], { core: ["x_extra"] }); // no coreMode
    const replace = await b.engine.eagerNames(undefined, [], { core: ["x_extra"], coreMode: "replace" });
    const empty = await b.engine.eagerNames(undefined, [], { core: [], coreMode: "replace" });
    ok("extend keeps base core and runtime core", extend.has(base) && extend.has("x_extra") && [...FORCED_EAGER].every((n) => extend.has(n)));
    ok("legacy file without coreMode is extend", legacy.has(base) && [...legacy].every((n) => extend.has(n)));
    ok("replace drops the base core, keeps runtime core", !replace.has(base) && replace.has("x_extra"));
    ok("replace keeps every FORCED_EAGER", [...FORCED_EAGER].every((n) => replace.has(n)));
    ok("empty replace leaves only FORCED_EAGER", [...empty].every((n) => FORCED_EAGER.includes(n)) && empty.size === FORCED_EAGER.length);
    ok("bad sample: replace is not extend", replace.size < extend.size);
    ok("parser accepts coreMode", parseRuntimeFile('{"core":[],"coreMode":"replace"}', "x").coreMode === "replace");
    let rejected = false;
    try { parseRuntimeFile('{"coreMode":"bogus"}', "x"); } catch { rejected = true; }
    ok("parser rejects an unknown coreMode", rejected);
    // write path: a project file in a throwaway workspace carries coreMode
    const tmp = await mkdtemp(join(tmpdir(), "mt-coremode-"));
    try {
        const agent = { session: { id: "coremode", header: { cwd: tmp } } };
        const written = await b.engine.updateConfig({ scope: "project", core: ["x_extra"], coreMode: "replace" }, agent);
        ok("update writes coreMode", written.coreMode === "replace" && written.core.join() === "x_extra" && written.newSessionsOnly === true);
        const view = await b.engine.status(agent);
        ok("status reports the project layer", view.activeScope === "project" && view.coreSource === "project" && view.core.join() === "x_extra" && view.coreMode === "replace");
        ok("status lists the three layers", view.layers.length === 3 && view.layers[0].present === true && view.layers[2].scope === "default");
        ok("status counts deferred tools", view.deferredCount > 0 && view.forcedEAGER === undefined && view.forcedEager.length === FORCED_EAGER.length);
        const after = await b.engine.eagerNames(agent, [], { core: ["x_extra"], coreMode: "replace" });
        ok("live status and eagerNames agree on the base", !after.has(base));
    } finally {
        await rm(tmp, { recursive: true, force: true });
    }
    // malformed project file: reported, not silently dropped
    const bad = await mkdtemp(join(tmpdir(), "mt-corebad-"));
    try {
        const { mkdir, writeFile } = await import("node:fs/promises");
        await mkdir(join(bad, ".dsh"), { recursive: true });
        await writeFile(join(bad, ".dsh", "dsh-tool-search.json"), "{ not json", "utf8");
        const view = await b.engine.status({ session: { id: "bad", header: { cwd: bad } } });
        ok("status names the malformed file", view.activeScope === "user" && view.notes.some((n) => n.startsWith("project config ignored")));
    } finally {
        await rm(bad, { recursive: true, force: true });
    }
}
// 12. run_code present -> tool_call is never assembled (2026-12-13)
{
    const names = ["run_code", "tool_search", "tool_describe", "tool_call", "read", "glob"];
    for (let i = 0; i < 20; i++) names.push("deferred_" + i);
    const schemas = names.map((n) => ({ name: n, description: "d " + n, parameters: { type: "object", properties: {} } }));
    const sdkText = "interface ToolArgsMap {\n" + schemas.map((s) => "  " + s.name + ": { a?: string; };").join("\n")
        + "\n}\ninterface ToolOutputMap {\n" + schemas.map((s) => "  " + s.name + ": unknown;").join("\n") + "\n}";
    const ctx = { tools: { getAll: () => schemas.map((s) => ({ ...s })), get: (n) => schemas.find((s) => s.name === n) }, logger: { warn() {} }, on() {} };
    const b = createToolSearch(ctx);
    const scope = (id) => ({ session: { id, header: { cwd: process.cwd() } } });
    // strict `ptc`: the transport is the table; declarations are the surface.
    const ptc = { sections: [{ name: "tools:ptc-only", text: "only run_code" }, { name: "tools:sdk", text: sdkText }], tools: [{ name: "run_code" }], contexts: [] };
    const pout = await b.engine.assemble(ptc, scope("tc-ptc"));
    const pdecl = pout.sections.find((s) => s.name === "tools:sdk").text;
    ok("ptc: tool_call leaves the declarations", !pdecl.includes("tool_call:"));
    ok("ptc: tool_search/tool_describe stay", pdecl.includes("tool_search:") && pdecl.includes("tool_describe:"));
    // run_code declared beside a native table (no tools:ptc-only section).
    const both = { sections: [{ name: "tools:sdk", text: sdkText }], tools: [{ name: "run_code" }], contexts: [] };
    const bout = await b.engine.assemble(both, scope("tc-both"));
    ok("run_code face drops tool_call from the table", Array.isArray(bout.tools) && bout.tools.length > 0 && !bout.tools.some((t) => t.name === "tool_call"), "tools=" + (bout.tools || []).map((t) => t.name).join(","));
    ok("run_code face keeps the other bridges", bout.tools.some((t) => t.name === "tool_search") && bout.tools.some((t) => t.name === "tool_describe"));
    const manifest = bout.contexts.find((c) => c.name === "tool-search:catalog");
    ok("run_code catalog never lists tool_call", manifest === undefined || !/^- tool_call$/m.test(manifest.text));
    // control: without the transport the bridge keeps tool_call.
    const native = { sections: [{ name: "tools:sdk", text: sdkText }], tools: [], contexts: [] };
    const nout = await b.engine.assemble(native, scope("tc-native"));
    ok("without run_code tool_call stays declared", nout.tools.some((t) => t.name === "tool_call"));
}
// 10. skill gate: a packaged group leaves the catalog until its skill loads; the unlock
// 13. warm fill: search fills free slots without evicting or reordering; lru still evicts
{
    const t = makeTools();
    const b = createToolSearch(t.ctx);
    const agent = { session: { id: "warm-fill", header: { cwd: process.cwd() } } };
    b.engine.warmTools(agent, ["a", "b"]);
    b.engine.warmTools(agent, ["c", "d", "e", "f", "g", "h", "i", "j"], "fill");
    ok("fill keeps existing warm tools and fills free slots in order", JSON.stringify(b.engine.warmNamesFor(agent)) === JSON.stringify(["a", "b", "c", "d", "e", "f", "g", "h"]), String(b.engine.warmNamesFor(agent)));
    b.engine.warmTools(agent, ["z"], "fill");
    ok("fill does not evict when full", b.engine.warmNamesFor(agent).includes("a") && !b.engine.warmNamesFor(agent).includes("z"));
    b.engine.warmTools(agent, ["z"]);
    ok("lru still evicts the oldest", !b.engine.warmNamesFor(agent).includes("a") && b.engine.warmNamesFor(agent).includes("z"), String(b.engine.warmNamesFor(agent)));
}
// 14. agent-scoped restriction (dsh 0.3.0+): mounted agent gets denied deferred tools,
//     workspace-less assembly keeps no synthetic tool table, tool_call lifts/restores it
{
    const { mkdtemp, rm, mkdir } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const tmp = await mkdtemp(join(tmpdir(), "mt-restrict-"));
    try {
        const names = ["tool_search", "tool_describe", "tool_call", "tool_slimmer_catalog", "tool_slimmer_update_config", "skill", "todo_write", "read", "glob"];
        for (let i = 0; i < 20; i++) names.push("deferred_" + i);
        const root = names.map((n) => ({ name: n, description: "d " + n, parameters: { type: "object", properties: {} } }));
        const state = { deny: new Set() };
        const agent = { session: { id: "restrict-1", header: { cwd: tmp } }, ctx: { tools: { restrict: ({ deny }) => { state.deny = new Set(deny); return () => { state.deny = new Set(); }; } } } };
        const live = (scope) => root.filter((t) => !(scope === agent && state.deny.has(t.name)));
        const ctx = { tools: { getAll: (scope) => live(scope).map((t) => ({ ...t })), get: (n, scope) => live(scope).find((t) => t.name === n), execute: async () => ({}) }, logger: { warn() {} }, on() {} };
        const b = createToolSearch(ctx);
        await b.engine.mountAgent(agent);
        ok("mount denies deferred tools on the agent scope", state.deny.has("deferred_0") && state.deny.has("read"), [...state.deny].join(","));
        ok("mount keeps core/bridge tools allowed", !state.deny.has("tool_search") && !state.deny.has("todo_write") && !state.deny.has("skill"));
        const assembled = await b.engine.assemble({ sections: [], contexts: [] }, agent);
        ok("no-table assembly gets the catalog but no synthetic tool table", !("tools" in assembled) && assembled.contexts.some((c) => c.name === "tool-search:catalog"));
        ok("restricted agent catalog still lists deferred tools", await b.engine.hasTool("deferred_0", agent));
        let seen;
        const value = await b.engine.withDeferredVisible(agent, async () => { seen = [...state.deny]; return 7; });
        ok("tool_call lifts the restriction only for the dispatch", value === 7 && seen.length === 0 && state.deny.has("deferred_0"));
        b.engine.lockAgent(agent);
        root.push({ name: "deferred_late", description: "late", parameters: { type: "object", properties: {} } });
        await b.engine.refreshAgents();
        ok("a frozen face still denies a newly registered tool", state.deny.has("deferred_late") && state.deny.has("deferred_0"), [...state.deny].filter((n) => n.startsWith("deferred_late")).join(","));
        b.engine.unmountAgent(agent);
        ok("unmount lifts the restriction", state.deny.size === 0);
    } finally { await rm(tmp, { recursive: true, force: true }); }
}
// 15. bridge: batch execute shape, expose hook, and search warms in fill mode
{
    const { registerBridgeTools } = await import("../lib/tools/bridge.js");
    const registered = [];
    const calls = [];
    const warmCalls = [];
    let lifted = 0;
    const ctx = { tools: { register(tool) { registered.push(tool); return () => {}; }, get: (n) => ({ name: n }), execute: async (input) => { calls.push(input); return { results: [{ callId: input.calls[0].id, result: { isError: false, value: { ok: 1 } } }] }; } } };
    registerBridgeTools(ctx, {
        search: async () => ({ matches: [{ name: "glob" }], mode: "keyword" }),
        describe: async () => ({ name: "glob" }),
        warm: (names, agent, mode) => { warmCalls.push({ names, mode }); },
        canCall: async () => true,
        isShadowed: async () => false,
        exists: () => true,
        expose: async (agent, run) => { lifted++; return run(); },
    });
    const search = registered.find((t) => t.name === "tool_search");
    await search.execute({ query: "glob" }, { callId: "s1", agent: undefined });
    ok("tool_search warms matches in fill mode", warmCalls.length > 0 && warmCalls.every((w) => w.mode === "fill"), JSON.stringify(warmCalls));
    const call = registered.find((t) => t.name === "tool_call");
    const value = await call.execute({ name: "glob", arguments: { p: 1 } }, { callId: "c9", agent: undefined });
    const parsed = JSON.parse(value);
    ok("tool_call dispatches through a batch input inside expose", parsed.ok === true && parsed.value.ok === 1 && lifted === 1 && Array.isArray(calls[0].calls) && calls[0].calls[0].name === "glob" && calls[0].calls[0].arguments === '{"p":1}', value);
}
// 16. DSH 0.4.x SDK text (per-tool markdown blocks): catalog parses, trims, searches
{
    const names = ["run_code", "tool_search", "tool_describe", "tool_call", "todo_write", "read", "glob"];
    for (let i = 0; i < 20; i++) names.push("deferred_" + i);
    const schemas = names.map((n) => ({ name: n, description: "d " + n, parameters: { type: "object", properties: {} } }));
    const block = (s) => "Available `run_code` tool `" + s.name + "`:\n\n" + s.description + "\n\n```ts\ntools." + s.name + ": (args: {}) => Promise<unknown>\n```";
    const sdkText = ["```ts\ntype JsonValue = 1;\n```", ...schemas.map(block)].join("\n\n");
    const ctx = { tools: { getAll: () => schemas.map((s) => ({ ...s })), get: (n) => schemas.find((s) => s.name === n) }, logger: { warn() {} }, on() {} };
    const b = createToolSearch(ctx);
    const scope = { session: { id: "v04", header: { cwd: process.cwd() } } };
    const ptc = { sections: [{ name: "tools:ptc-only", text: "only run_code" }, { name: "tools:sdk", text: sdkText }], contexts: [] };
    const out04 = await b.engine.assemble(ptc, scope);
    const decl = out04.sections.find((s) => s.name === "tools:sdk").text;
    ok("0.4 ptc: deferred declarations trimmed", decl.includes("tools.todo_write:") && decl.includes("tools.tool_search:") && !decl.includes("tools.deferred_0:") && !decl.includes("tools.tool_call:"));
    ok("0.4 ptc: preamble survives trimming", decl.includes("type JsonValue = 1;"));
    const manifest = out04.contexts.find((c) => c.name === "tool-search:catalog");
    ok("0.4 ptc: manifest carries deferred tool names", manifest !== undefined && manifest.text.includes("deferred_0") && manifest.text.includes("deferred_19"), manifest && manifest.text.slice(0, 160));
    const view = await b.engine.catalogView(scope);
    ok("0.4 ptc: catalog view is non-empty", view.count > 0, JSON.stringify(view).slice(0, 160));
    let searchResult;
    let searchError;
    try { searchResult = await b.engine.search("deferred_0", 5, scope); } catch (error) { searchError = error; }
    ok("0.4 ptc: search warms without the warm-name collision", searchError === undefined && Array.isArray(searchResult.matches) && searchResult.matches.some((m) => m.name === "deferred_0"), searchError ? String(searchError) : JSON.stringify(searchResult).slice(0, 160));
}
// 17. SKILL unlock on a frozen face: only the unlock refreshes the catalog; ordinary drift stays frozen
{
    const { createSkillGate } = await import("../lib/skill-visibility.js");
    const names = ["run_code", "tool_search", "tool_describe", "tool_call", "todo_write", "read", "glob", "godot-files", "godot_check", "plugin_manager", "plugin_market"];
    for (let i = 0; i < 20; i++) names.push("tool_" + i);
    let schemas = names.map((n) => ({ name: n, description: "d " + n, parameters: { type: "object", properties: {} } }));
    let hook;
    const ctx = {
        tools: {
            getAll: () => schemas.map((s) => ({ ...s })),
            get: (n) => schemas.find((s) => s.name === n),
            execute: async () => ({}),
            register: () => () => {},
        },
        logger: { warn() {} },
        on: (event, fn) => { if (event === "system-prompt/assemble") hook = fn; return () => {}; },
        effect: (fn) => fn(),
    };
    const gate = createSkillGate({ skillVisibility: TEST_GROUPS });
    const built = createToolSearch(ctx);
    installToolSearch(ctx, built, gate);
    const agent = { session: { id: "unlock-face", header: { cwd: process.cwd() } } };
    const assembly = () => ({
        sections: [{ name: "tools:sdk", text: "interface ToolArgsMap {\n}\ninterface ToolOutputMap {\n}" }],
        tools: schemas.map((s) => ({ ...s })),
        contexts: [],
    });
    const run = async () => hook(undefined, { scope: agent, session: agent.session }, async () => assembly());
    const catalogOf = (a) => (a.contexts.find((c) => c.name === "tool-search:catalog") || { text: "" }).text;
    const first = await run();
    ok("skill gate hides the packaged group from the frozen catalog", !catalogOf(first).includes("godot-files") && catalogOf(first).includes("tool_0"));
    schemas = [...schemas, { name: "pre_unlock_late", description: "drift before unlock", parameters: { type: "object", properties: {} } }];
    const frozenBefore = await run();
    ok("registration drift before the unlock stays invisible", !catalogOf(frozenBefore).includes("pre_unlock_late"));
    gate.reveal("godot-ai-orchestration", agent);
    const second = await run();
    ok("SKILL unlock refreshes the frozen face and reveals the gated tools", catalogOf(second).includes("godot-files") && catalogOf(second).includes("godot_check"));
    ok("unlock catalog stays names-only", !catalogOf(second).includes("d godot-files") && catalogOf(second).includes("godot-files"));
    ok("pre-unlock drift is not absorbed by the unlock refresh", !catalogOf(second).includes("pre_unlock_late"));
    schemas = [...schemas, { name: "mcp__godot-ai__late_old_group", description: "old-group drift before second unlock", parameters: { type: "object", properties: {} } }];
    gate.reveal("plugin", agent);
    const secondUnlock = await run();
    ok("second unlock adds only the newly revealed group", catalogOf(secondUnlock).includes("plugin_manager") && catalogOf(secondUnlock).includes("plugin_market"));
    ok("old-group drift registered after its unlock is not absorbed by a later unlock", !catalogOf(secondUnlock).includes("mcp__godot-ai__late_old_group"));
    schemas = [...schemas, { name: "late_tool", description: "registered after unlock", parameters: { type: "object", properties: {} } }];
    const third = await run();
    ok("ordinary registration drift stays frozen after the unlock", !catalogOf(third).includes("late_tool") && catalogOf(third).includes("godot-files"));
    const e = built.engine;
    const wrapA = { session: { id: "lock-session" } };
    const wrapB = { session: { id: "lock-session" } };
    e.lastAllowed.set("lock-session", new Set(["x"]));
    e.lockAgent(wrapA);
    e.clearLock(wrapB);
    ok("lock release is keyed by session id across Agent wrappers", !e.locks.has("lock-session") && !e.lastAllowed.has("lock-session"));
}
// 18. option A: `freezeSdk` pins the frozen SDK declaration block across a SKILL unlock
{
    const { createSkillGate } = await import("../lib/skill-visibility.js");
    const { parseRuntimeFile } = await import("../lib/tools/config.js");
    const { mkdtemp, rm, mkdir, writeFile } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const names = ["run_code", "tool_search", "tool_describe", "tool_call", "todo_write", "read", "glob", "godot-files", "godot_check", "plugin_manager", "plugin_market"];
    for (let i = 0; i < 20; i++) names.push("tool_" + i);
    const makeFace = async (dir, freezeSdk, cfg) => {
        await mkdir(join(dir, ".dsh"), { recursive: true });
        await writeFile(join(dir, ".dsh", "dsh-tool-search.json"), JSON.stringify(freezeSdk === undefined ? {} : { freezeSdk }), "utf8");
        const schemas = names.map((n) => ({ name: n, description: "d " + n, parameters: { type: "object", properties: {} } }));
        let hook;
        const ctx = {
            tools: {
                getAll: () => schemas.map((s) => ({ ...s })),
                get: (n) => schemas.find((s) => s.name === n),
                execute: async () => ({}),
                register: () => () => {},
            },
            logger: { warn() {} },
            on: (event, fn) => { if (event === "system-prompt/assemble") hook = fn; return () => {}; },
            effect: (fn) => fn(),
        };
        const gate = createSkillGate({ skillVisibility: TEST_GROUPS });
        const built = createToolSearch(ctx);
    installToolSearch(ctx, built, gate, cfg);
        const agent = { session: { id: "freeze-sdk-" + dir, header: { cwd: dir } } };
        const assembly = () => ({
            sections: [{ name: "tools:sdk", text: "interface ToolArgsMap {\n}\ninterface ToolOutputMap {\n}" }],
            tools: schemas.map((s) => ({ ...s })),
            contexts: [],
        });
        const run = async () => hook(undefined, { scope: agent, session: agent.session }, async () => assembly());
        return { built, gate, agent, run };
    };
    const sdkOf = (a) => { const s = (a.sections || []).find((x) => x.name === "tools:sdk"); return s ? s.text : ""; };
    const catalogOf = (a) => (a.contexts.find((c) => c.name === "tool-search:catalog") || { text: "" }).text;
    ok("freezeSdk parser accepts true", parseRuntimeFile('{"freezeSdk":true}', "x").freezeSdk === true);
    let badFreeze = false;
    try { parseRuntimeFile('{"freezeSdk":"yes"}', "x"); } catch { badFreeze = true; }
    ok("freezeSdk parser rejects a non-boolean", badFreeze);
    const tmpOn = await mkdtemp(join(tmpdir(), "mt-freeze-sdk-on-"));
    const tmpOff = await mkdtemp(join(tmpdir(), "mt-freeze-sdk-off-"));
    const tmpCfg = await mkdtemp(join(tmpdir(), "mt-freeze-sdk-cfg-"));
    try {
        const on = await makeFace(tmpOn, true);
        const firstOn = await on.run();
        // The stub renderer emits an empty SDK block, so seed the frozen face with a
        // distinctive text to simulate the host-rendered `tools:sdk` block.
        const frozenOn = on.built.frozen.get("session:" + on.agent.session.id);
        if (frozenOn && typeof frozenOn === "object") frozenOn.sdk = "SDK-FROZEN-A";
        ok("control: the first face freezes per session", frozenOn !== undefined && typeof frozenOn === "object");
        on.built.engine.warmTools(on.agent, ["read"]);
        on.gate.reveal("godot-ai-orchestration", on.agent);
        const secondOn = await on.run();
        ok("freezeSdk: unlock keeps the frozen SDK block", sdkOf(secondOn) === "SDK-FROZEN-A", "got: " + sdkOf(secondOn).slice(0, 60));
        ok("freezeSdk: unlock still refreshes the deferred catalog", catalogOf(secondOn).includes("godot-files") && catalogOf(secondOn).includes("godot_check"));
        const found = await on.built.engine.search("godot-files", 5, on.agent);
        ok("freezeSdk: search still finds unlocked tools", Array.isArray(found.matches) && found.matches.some((m) => m.name === "godot-files"));
        const off = await makeFace(tmpOff, undefined);
        const firstOff = await off.run();
        const frozenOff = off.built.frozen.get("session:" + off.agent.session.id);
        if (frozenOff && typeof frozenOff === "object") frozenOff.sdk = "SDK-FROZEN-B";
        off.built.engine.warmTools(off.agent, ["read"]);
        off.gate.reveal("godot-ai-orchestration", off.agent);
        const secondOff = await off.run();
        ok("bad sample: without freezeSdk the unlock re-renders the SDK block", sdkOf(secondOff) !== "SDK-FROZEN-B");
        // frontend switch: the Meta-tools settings value (cfg.freezeSdk) drives the same pin
        const cfgFace = await makeFace(tmpCfg, undefined, { freezeSdk: true });
        await cfgFace.run();
        const frozenCfg = cfgFace.built.frozen.get("session:" + cfgFace.agent.session.id);
        if (frozenCfg && typeof frozenCfg === "object") frozenCfg.sdk = "SDK-FROZEN-C";
        cfgFace.built.engine.warmTools(cfgFace.agent, ["read"]);
        cfgFace.gate.reveal("godot-ai-orchestration", cfgFace.agent);
        const secondCfg = await cfgFace.run();
        ok("freezeSdk from settings cfg keeps the frozen SDK block", sdkOf(secondCfg) === "SDK-FROZEN-C", "got: " + sdkOf(secondCfg).slice(0, 60));
    } finally {
        await rm(tmpOn, { recursive: true, force: true });
        await rm(tmpOff, { recursive: true, force: true });
        await rm(tmpCfg, { recursive: true, force: true });
    }
}
// 19. experimental incremental mode (Plan A): baseline + deltas through the independent channel,
// exact names, dual mode, runtime-context untouched, compaction resync, notice order before time-context
{
    const { createSkillGate } = await import("../lib/skill-visibility.js");
    const { formatCatalogDelta, formatCatalogBaseline, catalogNamesOf } = await import("../lib/tool-search.js");
    const { parseRuntimeFile } = await import("../lib/tools/config.js");
    const { mkdtemp, rm, mkdir, writeFile } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const names = ["run_code", "tool_search", "tool_describe", "tool_call", "todo_write", "read", "glob", "godot-files", "godot_check", "plugin_manager", "plugin_market"];
    for (let i = 0; i < 20; i++) names.push("tool_" + i);
    const makeFace = async (dir, cfg, runtime) => {
        await mkdir(join(dir, ".dsh"), { recursive: true });
        if (runtime !== undefined) await writeFile(join(dir, ".dsh", "dsh-tool-search.json"), JSON.stringify(runtime), "utf8");
        const schemas = names.map((n) => ({ name: n, description: "d " + n, parameters: { type: "object", properties: {} } }));
        const hooks = new Map();
        const appended = [];
        const ctx = {
            tools: { getAll: () => schemas.map((s) => ({ ...s })), get: (n) => schemas.find((s) => s.name === n), execute: async () => ({}), register: () => () => {} },
            logger: { warn() {} },
            on: (event, fn) => { const list = hooks.get(event) ?? []; list.push(fn); hooks.set(event, list); return () => {}; },
            effect: (fn) => fn(),
        };
        const gate = createSkillGate({ skillVisibility: TEST_GROUPS });
        const built = createToolSearch(ctx);
        installToolSearch(ctx, built, gate, cfg);
        const agent = { session: { id: "inc-" + dir, header: { cwd: dir }, append: (kind, payload) => { appended.push({ kind, payload }); return {}; } } };
        const assembly = () => ({
            sections: [{ name: "tools:sdk", text: "interface ToolArgsMap {\n}\ninterface ToolOutputMap {\n}" }],
            tools: schemas.map((s) => ({ ...s })),
            contexts: [],
        });
        const run = async () => (hooks.get("system-prompt/assemble")[0])(undefined, { scope: agent, session: agent.session }, async () => assembly());
        const request = async (turn = 1, step = 1) => { for (const fn of hooks.get("agent/request") ?? []) await fn({ agent, turn, step }, async () => ({})); };
        const sessionEvent = (event) => { for (const fn of hooks.get("session/event") ?? []) fn(agent.session, event); };
        return { built, gate, agent, run, request, sessionEvent, appended, hooks };
    };
    const catalogOf = (a) => (a.contexts.find((c) => c.name === "tool-search:catalog") || { text: "" }).text;
    const textOf = (entry) => (entry?.payload?.message?.content?.[0]?.text) ?? (entry?.payload?.content?.[0]?.text) ?? "";
    ok("incremental parser accepts mode and channel", parseRuntimeFile('{"incrementalCatalog":true,"catalogNoticeChannel":"user"}', "x").incrementalCatalog === true && parseRuntimeFile('{"catalogNoticeChannel":"user"}', "x").catalogNoticeChannel === "user");
    let badChannel = false;
    try { parseRuntimeFile('{"catalogNoticeChannel":"system"}', "x"); } catch { badChannel = true; }
    ok("incremental parser rejects unknown channel", badChannel);
    ok("incremental formatters keep exact names and the parser extracts them", catalogNamesOf(formatCatalogBaseline(["tool_0", "mcp__godot-ai__scene_manage"])).join(",") === "tool_0,mcp__godot-ai__scene_manage" && formatCatalogDelta(["a"]) .includes("- a"));
    const tmp1 = await mkdtemp(join(tmpdir(), "mt-inc-ctx-"));
    try {
        const face = await makeFace(tmp1, { incrementalCatalog: true, catalogNoticeChannel: "context" });
        const first = await face.run();
        ok("incremental: runtime-context carries no deferred catalog", catalogOf(first) === "" && !first.contexts.some((c) => c.name === "tool-search:catalog"));
        ok("incremental: notices use agent/request, not agent/pre-step", (face.hooks.get("agent/request") ?? []).length === 1 && (face.hooks.get("agent/pre-step") ?? []).length === 0);
        await face.request(1, 1);
        ok("incremental: baseline notice uses developer/message", face.appended.length === 1 && face.appended[0].kind === "developer/message" && face.appended[0].payload.turn === 1 && face.appended[0].payload.step === 1);
        const baselineText = textOf(face.appended[0]);
        ok("incremental: baseline lists every exact deferred tool name", baselineText.includes("- tool_0") && baselineText.includes("- tool_19") && !baselineText.includes("godot-files"), baselineText.slice(0, 160));
        await face.request(1, 2);
        ok("incremental: baseline is delivered once per freeze epoch", face.appended.length === 1);
        face.gate.reveal("godot-ai-orchestration", face.agent);
        const second = await face.run();
        ok("incremental: unlock still leaves runtime-context without the catalog", catalogOf(second) === "");
        await face.request(3, 4);
        ok("incremental: delta uses developer/message at request boundary", face.appended.length === 2 && face.appended[1].kind === "developer/message" && face.appended[1].payload.turn === 3 && face.appended[1].payload.step === 4);
        const msg = face.appended[1]?.payload?.message ?? {};
        const text = textOf(face.appended[1]);
        ok("incremental: delta lists only the newly unlocked exact names", text.includes("- godot-files") && text.includes("- godot_check") && !text.includes("- tool_0") && !text.includes("plugin_manager"), text.slice(0, 200));
        ok("incremental: notice source is meta-tools catalog-delta", msg.source?.kind === "dsh-meta-tools" && msg.source?.form === "tool-catalog-delta" && msg.role === "developer");
        await face.run();
        await face.request(3, 5);
        ok("incremental: delta is delivered once per unlock", face.appended.length === 2);
        face.built.engine.warmTools(face.agent, ["read"]);
        await face.run();
        await face.request(3, 6);
        ok("incremental: ordinary drift stays hidden and silent", face.appended.length === 2);
        face.gate.reveal("plugin", face.agent);
        await face.run();
        await face.request(3, 6);
        const text2 = textOf(face.appended[2]);
        ok("incremental: second delta lists only newly revealed group names", face.appended.length === 3 && text2.includes("- plugin_manager") && text2.includes("- plugin_market") && !text2.includes("- godot-files"), text2.slice(0, 160));
        face.sessionEvent({ type: "compaction/end" });
        ok("incremental: compaction releases the frozen face", !face.built.frozen.has("session:" + face.agent.session.id));
        const afterCompact = await face.run();
        ok("incremental: runtime-context stays clean after compaction", catalogOf(afterCompact) === "");
        await face.request(3, 7);
        const resync = textOf(face.appended[3]);
        ok("incremental: compaction resync sends the current full exact catalog", face.appended.length === 4 && resync.includes("- godot-files") && resync.includes("- plugin_manager") && resync.includes("- tool_0") && face.built.frozen.has("session:" + face.agent.session.id), resync.slice(0, 160));
    } finally { await rm(tmp1, { recursive: true, force: true }); }
    const tmp2 = await mkdtemp(join(tmpdir(), "mt-inc-user-"));
    try {
        const face = await makeFace(tmp2, { incrementalCatalog: true, catalogNoticeChannel: "user" });
        await face.run();
        await face.request(1, 1);
        ok("incremental: user channel baseline appends user/message", face.appended.length === 1 && face.appended[0].kind === "user/message" && face.appended[0].payload.role === "user" && face.appended[0].payload.source?.form === "tool-catalog-delta");
        face.gate.reveal("godot-ai-orchestration", face.agent);
        await face.run();
        face.sessionEvent({ type: "compaction/start" });
        await face.request(1, 2);
        ok("incremental: compaction clears queued deltas and baseline marker", face.appended.length === 1);
        await face.run();
        await face.request(1, 3);
        ok("incremental: next assembly after compaction queues a fresh user baseline", face.appended.length === 2 && textOf(face.appended[1]).includes("- godot-files") && textOf(face.appended[1]).includes("- tool_0"));
    } finally { await rm(tmp2, { recursive: true, force: true }); }
    const tmp3 = await mkdtemp(join(tmpdir(), "mt-inc-file-"));
    try {
        const face = await makeFace(tmp3, undefined, { incrementalCatalog: true, catalogNoticeChannel: "user" });
        await face.run();
        await face.request(1, 1);
        face.gate.reveal("godot-ai-orchestration", face.agent);
        await face.run();
        await face.request(1, 2);
        ok("incremental: runtime config file selects mode and channel", face.appended.length === 2 && face.appended[0].kind === "user/message" && face.appended[1].kind === "user/message");
    } finally { await rm(tmp3, { recursive: true, force: true }); }
}
console.log(out.join("\n"));
console.log("RESULT tool-search-fixtures: " + out.filter((l) => l.startsWith("PASS")).length + "/" + out.length + (real ? " (host modules)" : " (stubs)"));
if (out.some((l) => l.startsWith("FAIL"))) process.exitCode = 1;
