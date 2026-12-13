// tool-search.test.mjs - session-frozen manifest fixtures (bad sample must FAIL).
// Compares the FULL rendered runtime-context snapshot, not just the manifest text.
import { HOST_MODULES_OK } from "./host-hooks.mjs";

const real = HOST_MODULES_OK;

const { createToolSearch, freezeManifest, installToolSearch } = await import("../lib/tool-search.js");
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
ok("registrations are effect-scoped", effects.length === 3, effects.join(","));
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
ok("name clash skips tools but keeps the freeze hook", !clashThrew && registeredOnClash === 0 && clashHooks === 1 && clashEffects === 1);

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
console.log("RESULT tool-search-fixtures: " + out.filter((l) => l.startsWith("PASS")).length + "/" + out.length + (real ? " (host modules)" : " (stubs)"));
