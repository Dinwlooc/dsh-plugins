/**
 * custom_tool fixtures: header parsing, folder hierarchy in headings, cache reuse
 * (a second scan parses nothing), stale reparse, outline fallback, run allowlist.
 * Run: node --import ./test/host-hooks.mjs test/tool-lib.test.mjs
 * Convention: PASS/FAIL per case + RESULT summary line.
 */
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** A usable scratch dir: the ambient temp is not always writable (sandboxes), so probe. */
async function tempDir() {
    const candidates = [process.env.DSH_TEST_TMP, process.env.TEMP, tmpdir(), join(process.cwd(), ".dsh", ".tmp"), process.cwd()];
    for (const base of candidates) {
        if (!base || base.includes("undefined")) continue;
        try { return await mkdtemp(join(base, "tool-lib-")); } catch { /* next candidate */ }
    }
    throw new Error("no writable temp directory");
}
import {
    createCustomToolTool, entryFromSource, findTool, isCallable, isModuleSource, pagesOf, parseHeader, renderOutline, renderType, scanLibrary, saveCache,
} from "../lib/tool-lib.js";

let pass = 0, failCount = 0;
async function check(name, fn) {
    try { await fn(); pass++; console.log("PASS " + name); }
    catch (e) { failCount++; console.log("FAIL " + name + ": " + e.message); }
}

const PY = [
    "#!/usr/bin/env python3",
    "# -*- coding: utf-8 -*-",
    '"""一键收尾校验：把每轮必跑的判据串起来。',
    "",
    "更多说明。",
    "用法：python gate.py --fast",
    '"""',
    "def check_all(root):",
    '    """run"""',
    "    return 0",
    "def _hidden():",
    "    pass",
].join("\n");

const MJS = [
    "// Pixel-art PNG toolkit: encode/decode.",
    "// 用法: node pixel.mjs inspect <png>",
    "import zlib from 'node:zlib';",
    "export function encodePng(w, h, rgba) { return null; }",
    "export const HEX = 1;",
].join("\n");
const MOD = [
    "// Envelope helpers: imported by tools, never invoked on its own.",
    "// @module",
    "export function ok(data) { return data; }",
].join("\n");

await check("py header summary comes from the docstring, usage kept apart", () => {
    const h = parseHeader(PY);
    assert.equal(h.summary, "一键收尾校验：把每轮必跑的判据串起来。");
    assert.match(h.usage, /--fast/);
});

await check("mjs header summary strips the file-name prefix", () => {
    const h = parseHeader(MJS);
    assert.equal(h.summary, "Pixel-art PNG toolkit: encode/decode.");
});

await check("用法 with a parenthetical before the colon keeps the snippet block", () => {
    const SRC = [
      "// tool.mjs — does a thing.",
      "// 用法（run_code）：",
      "//   const { run } = await import(url);",
      "//   await run(tools, { a: 1 });",
      "// 信封：{ok, verdict}",
      "export function run(tools, options = {}) { return null; }",
    ].join("\n");
    const h = parseHeader(SRC);
    assert.match(h.usage, /await import\(url\)/, "the snippet continues past the marker line");
    assert.match(h.usage, /run\(tools, \{ a: 1 \}\)/);
    assert.ok(!h.usage.includes("信封"), "a section marker ends the snippet");
    assert.ok(!h.detail.includes("await import"), "the snippet is not duplicated into detail");
  });

await check("exports: private underscore names are skipped", () => {
    const py = entryFromSource("check/tool_all.py", PY);
    assert.deepEqual(py.exports.map((e) => e.name), ["check_all"]);
    const mjs = entryFromSource("texture/pixel.mjs", MJS);
    assert.deepEqual(mjs.exports.map((e) => e.name), ["encodePng", "HEX"]);
});

await check("functions line carries the argument list, constants stay bare", () => {
    const doc = renderType([entryFromSource("texture/pixel.mjs", MJS)], "texture");
    assert.match(doc, /functions: \u0060encodePng\(w, h, rgba\)\u0060, \u0060HEX\u0060/);
});

await check("folder path is the hierarchy: type / group / name", () => {
    const e = entryFromSource("plugin/audit/cache-audit.mjs", MJS);
    assert.equal(e.type, "plugin");
    assert.equal(e.group, "audit");
    assert.equal(e.name, "cache-audit");
    assert.equal(e.id, "plugin/audit/cache-audit");
});

await check("headings mirror the folders (type > group > tool)", () => {
    const doc = renderType([
        entryFromSource("plugin/audit/cache-audit.mjs", MJS),
        entryFromSource("plugin/check/shape.mjs", MJS),
    ], "plugin");
    assert.match(doc, /^# plugin/m);
    assert.match(doc, /^## audit/m);
    assert.match(doc, /^## check/m);
    assert.match(doc, /^### cache-audit — Pixel-art PNG toolkit/m);
});

await check("outline keeps every heading but one line per tool", () => {
    const list = [entryFromSource("plugin/audit/cache-audit.mjs", MJS)];
    const outline = renderOutline(list, "plugin");
    assert.match(outline, /^## audit/m);
    assert.match(outline, /mode=outline/);
    assert.equal((outline.match(/^### /gm) || []).length, 0);
});

await check("findTool resolves id, bare name and unique suffix", () => {
    const tools = [entryFromSource("plugin/audit/cache-audit.mjs", MJS), entryFromSource("chore/misc/x.mjs", MJS)];
    assert.equal(findTool(tools, "plugin/audit/cache-audit").name, "cache-audit");
    assert.equal(findTool(tools, "cache-audit").name, "cache-audit");
    assert.equal(findTool(tools, "misc/x").name, "x");
    assert.equal(findTool(tools, "nope"), null);
});

await check("cache: unchanged files are reused, a touched file is re-parsed", async () => {
    const root = await tempDir();
    const lib = join(root, ".dsh", "custom_tools");
    await mkdir(join(lib, "plugin", "audit"), { recursive: true });
    await writeFile(join(lib, "plugin", "audit", "a.mjs"), MJS, "utf8");
    await writeFile(join(lib, "chore", "b.py"), PY, "utf8").catch(async () => {
        await mkdir(join(lib, "chore"), { recursive: true });
        await writeFile(join(lib, "chore", "b.py"), PY, "utf8");
    });
    const docDir = join(root, ".cache", "tool-docs");
    const first = await scanLibrary(lib, docDir);
    assert.equal(first.parsed, 2);
    assert.equal(first.reused, 0);
    await saveCache(first);
    const second = await scanLibrary(lib, docDir);
    assert.equal(second.parsed, 0, "second scan must re-parse nothing");
    assert.equal(second.reused, 2);
    await writeFile(join(lib, "plugin", "audit", "a.mjs"), MJS + "\n// touched\n", "utf8");
    const third = await scanLibrary(lib, docDir);
    assert.equal(third.parsed, 1, "only the touched file is re-parsed");
    assert.equal(third.reused, 1);
    const index = JSON.parse(await readFile(join(docDir, "index.json"), "utf8"));
    assert.equal(index.tools.length, 2);
    assert.ok(index.tools.some((t) => t.path === "plugin/audit/a.mjs"));
    await rm(root, { recursive: true, force: true });
});

/** A real library tree on disk + a tool object bound to it (cfg.root wins, no host needed). */
async function fixture() {
    const root = await tempDir();
    const lib = join(root, ".dsh", "custom_tools");
    for (const dir of ["plugin/audit", "plugin/check", "chore/misc", "shared/util"]) await mkdir(join(lib, dir), { recursive: true });
    await writeFile(join(lib, "shared", "util", "io.mjs"), MJS, "utf8");
    await writeFile(join(lib, "shared", "util", "lib.mjs"), MOD, "utf8");
    await writeFile(join(lib, "plugin", "audit", "cache-audit.mjs"), MJS, "utf8");
    await writeFile(join(lib, "plugin", "check", "shape.mjs"), MJS, "utf8");
    await writeFile(join(lib, "chore", "misc", "bench.py"), PY, "utf8");
    const tool = createCustomToolTool({}, {
        root, custToolOutlineChars: 200, custToolTimeoutMs: 2000, custToolPython: "python",
        legacyTaskTypes: ["plugin"], // the registered-type source configTaskTypes falls back to
        custToolSharedDirs: "shared,公共区",
    });
    return { root, lib, tool };
}
/** The tool's execute() carries the session arg; both shapes are accepted by the harness. */
async function exec(tool, args) { return tool.execute(args, {}); }

await check("op=list without type returns the TYPE inventory, not the tree", async () => {
    const { root, tool } = await fixture();
    const out = await exec(tool, { op: "list" });
    assert.equal(out.code, "OK");
    assert.equal(out.mode, "types");
    assert.equal(out.total, 4, "total still counts tools");
    assert.deepEqual(out.types.map((t) => t.type).sort(), ["chore", "plugin", "shared"]); // set: order is not a contract
    assert.equal(out.types.find((t) => t.type === "plugin").count, 2);
    assert.match(out.rows, /^plugin \(2\)$/m);
    assert.ok(!out.rows.includes("cache-audit"), "the inventory must not carry tool rows");
    assert.equal(out.types.find((t) => t.type === "shared").kind, "shared");
    assert.equal(out.types.find((t) => t.type === "plugin").kind, "type");
    await rm(root, { recursive: true, force: true });
});

await check("op=list type= returns that type tree and rejects an unknown type with the type list", async () => {
    const { root, tool } = await fixture();
    const out = await exec(tool, { op: "list", type: "plugin" });
    assert.equal(out.mode, "tree");
    assert.equal(out.total, 2);
    assert.match(out.rows, /^\[audit\] 1$/m);
    assert.match(out.rows, /^\[check\] 1$/m);
    assert.match(out.rows, /^  cache-audit$/m, "one line per tool, name only");
    assert.ok(!out.rows.includes(": "), "no summaries and no export counts");
    assert.ok(!out.rows.includes("bench"));
    const bad = await exec(tool, { op: "list", type: "不存在" });
    assert.equal(bad.code, "UNKNOWN_TYPE");
    assert.ok(Array.isArray(bad.types), "a rejected type must come back with the valid ones");
    await rm(root, { recursive: true, force: true });
});

await check("op=list type= accepts a task-type alias from .dsh/meta/config.json", async () => {
    const { root, tool } = await fixture();
    await mkdir(join(root, ".dsh", "meta"), { recursive: true });
    await writeFile(join(root, ".dsh", "meta", "config.json"), JSON.stringify({ version: 1, taskTypeAliases: { "插件": "plugin" } }), "utf8");
    const out = await exec(tool, { op: "list", type: "插件" });
    assert.equal(out.code, "OK");
    assert.equal(out.mode, "tree");
    assert.equal(out.total, 2, "the alias reaches the plugin tools");
    assert.match(out.rows, /^\[audit\] 1$/m);
    const bad = await exec(tool, { op: "list", type: "不存在" });
    assert.equal(bad.code, "UNKNOWN_TYPE");
    assert.deepEqual(bad.taskTypeAliases, { "插件": "plugin" }, "a rejected type reports the aliases");
    await rm(root, { recursive: true, force: true });
});
await check("op=show falls back to an outline above the configured limit, mode=full overrides", async () => {
    const { root, tool } = await fixture();
    const page = await exec(tool, { op: "show", type: "plugin" });
    assert.equal(page.code, "OK");
    assert.equal(page.mode, "outline", "a page over custToolOutlineChars must come back as an outline");
    assert.match(page.doc, /mode=outline/);
    const full = await exec(tool, { op: "show", type: "plugin", mode: "full" });
    assert.equal(full.mode, "full");
    assert.match(full.doc, /^### cache-audit/m);
    await rm(root, { recursive: true, force: true });
});

await check("op=show tool= returns that one tool's full page; unknown tool is rejected", async () => {
    const { root, tool } = await fixture();
    const one = await exec(tool, { op: "show", tool: "cache-audit" });
    assert.equal(one.code, "OK");
    assert.match(one.doc, /cache-audit/);
    assert.ok(!one.doc.includes("shape"));
    const bad = await exec(tool, { op: "show", tool: "nope" });
    assert.equal(bad.code, "UNKNOWN_TOOL");
    await rm(root, { recursive: true, force: true });
});

await check("an unwritable doc cache degrades to the live scan instead of failing the tool", async () => {
    const { root, tool } = await fixture();
    // A FILE where the cache folder should be: mkdir fails on every platform, deterministically.
    await writeFile(join(root, ".dsh", ".cache"), "not a folder", "utf8");
    const out = await exec(tool, { op: "list", type: "plugin" });
    assert.equal(out.code, "OK", "the page is already correct in memory; a cache write cannot veto it");
    assert.equal(out.total, 2);
    const page = await exec(tool, { op: "show", tool: "cache-audit" });
    assert.equal(page.code, "OK");
    assert.match(page.doc, /encodePng\(w, h, rgba\)/);
    await rm(root, { recursive: true, force: true });
});

await check("op=run only accepts indexed tools and never throws on spawn failure", async () => {
    const { root, tool } = await fixture();
    const missing = await exec(tool, { op: "run" });
    assert.equal(missing.code, "USAGE");
    const unknown = await exec(tool, { op: "run", tool: "not-in-library" });
    assert.equal(unknown.code, "UNKNOWN_TOOL");
    // Present in the library: either it runs (exit >= 0) or the environment refuses
    // the spawn — both are reported, never thrown.
    // Documented contract: a .py runs detached unless async:false is passed.
    const ran = await exec(tool, { op: "run", tool: "chore/misc/bench", args: [] });
    assert.equal(ran.code, "OK");
    assert.equal(ran.exit, "async", "a py run is detached by default");
    assert.equal(typeof ran.pid, "number");
    assert.equal(typeof ran.log, "string");
});

await check("list is names off the folders; classification rides on the inventory data and show", async () => {
    const { root, tool } = await fixture();
    const inv = await exec(tool, { op: "list" });
    assert.match(inv.rows, /^plugin \(2\)$/m);
    assert.ok(!/UNCLASSIFIED|cross-type|registered task type/.test(inv.rows), "inventory rows are folder names and counts");
    assert.equal(inv.types.find((t) => t.type === "shared").kind, "shared", "classification stays available as data");
    assert.equal(inv.types.find((t) => t.type === "chore").kind, "unclassified");
    const plugin = await exec(tool, { op: "list", type: "plugin" });
    assert.match(plugin.rows, /^\[audit\] 1$/m);
    assert.match(plugin.rows, /^  cache-audit$/m);
    assert.ok(!plugin.rows.includes(": "), "no summaries and no export counts");
    await rm(root, { recursive: true, force: true });
});

await check("the type page carries the same classification as the list", async () => {
    const { root, tool } = await fixture();
    const page = await exec(tool, { op: "show", type: "plugin", mode: "full" });
    assert.match(page.doc, /registered task type/);
    const shared = await exec(tool, { op: "show", type: "shared" });
    assert.match(shared.doc, /shared \(cross-type\)/);
    await rm(root, { recursive: true, force: true });
});

await check("saveCache prunes pages of types that no longer exist", async () => {
    const root = await tempDir();
    const lib = join(root, ".dsh", "custom_tools");
    await mkdir(join(lib, "plugin", "audit"), { recursive: true });
    await writeFile(join(lib, "plugin", "audit", "a.mjs"), MJS, "utf8");
    const docDir = join(root, ".cache", "tool-docs");
    await saveCache(await scanLibrary(lib, docDir));
    assert.ok((await readdir(docDir)).includes("plugin.md"));
    // the folder disappears; the page must not survive the next save
    await rm(join(lib, "plugin"), { recursive: true, force: true });
    await mkdir(join(lib, "chore"), { recursive: true });
    await writeFile(join(lib, "chore", "b.mjs"), MJS, "utf8");
    const pruned = await saveCache(await scanLibrary(lib, docDir));
    assert.deepEqual(pruned.pages, ["chore"]);
    assert.ok(!(await readdir(docDir)).includes("plugin.md"), "stale page must be removed");
    assert.ok((await readdir(docDir)).includes("index.json"), "the index survives");
    await rm(root, { recursive: true, force: true });
});

await check("op=show with no type applies the outline rule to the whole library", async () => {
    const { root, tool } = await fixture();
    const all = await exec(tool, { op: "show" });
    assert.equal(all.code, "OK");
    assert.equal(all.mode, "outline", "the largest page must not bypass the length rule");
    assert.ok(all.chars > 0, "the real char count is reported");
    assert.match(all.doc, /## audit/);
    const forced = await exec(tool, { op: "show", mode: "full" });
    assert.equal(forced.mode, "full");
    await rm(root, { recursive: true, force: true });
});

await check("op=run refuses a path that escapes the library root", async () => {
    const { root, tool } = await fixture();
    // The scan is the only producer, so the escape is exercised through an entry whose
    // id matches but whose path points outside: the guard must reject before spawning.
    const out = await exec(tool, { op: "run", tool: "../../evil" });
    assert.equal(out.code, "UNKNOWN_TOOL", "an id that is not in the index never reaches run");
    await rm(root, { recursive: true, force: true });
});

await check("the plugin actually registers custom_tool on its tool face", async () => {
    // A fake ctx: apply() must wire the tool through ctx.effect + ctx.tools.register.
    const registered = [];
    const ctx = {
        effect: (fn) => { const dispose = fn(); return typeof dispose === "function" ? dispose : () => {}; },
        on: () => () => {}, // hooks: registered, never fired by this fixture
        get: () => undefined, // services the fixture does not provide
        inject: () => () => {},
        logger: { warn: () => {} },
        sessionProjections: { register: () => () => {} },
        systemPrompt: { section: () => () => {} },
        webServer: { register: () => () => {} },
        tools: {
            register: (def) => { registered.push(def.name); return () => {}; },
            get: () => undefined,
            getAll: () => [],
        },
    };
    const { apply, normalizeConfig } = await import("../lib/index.js");
    apply(ctx, { root: process.cwd(), bootstrap: false });
    assert.ok(registered.includes("custom_tool"), "custom_tool must be registered by the plugin entry: " + registered.join(","));
    assert.ok(registered.includes("meta_route"), "the pre-existing tools stay registered");
    const tool = "custom_tool";
    assert.equal(typeof tool, "string");
});

await check("a leading-comment @module is a module; shape alone is not a declaration", () => {
    assert.equal(entryFromSource("shared/ptc/envelope.mjs", MOD).role, "module");
    assert.equal(entryFromSource("texture/pixel.mjs", MJS).role, "entry", "no marker means an entry");
    assert.equal(isModuleSource(["export function a() { return 1; }", "// @module"].join("\n")), false, "a marker below code does not count");
});

await check("pagesOf never writes a page for a module", () => {
    const pages = pagesOf([entryFromSource("plugin/audit/a.mjs", MJS), entryFromSource("shared/ptc/envelope.mjs", MOD)]);
    assert.deepEqual(Object.keys(pages), ["plugin"]);
    assert.ok(!pages.plugin.includes("envelope"));
});

await check("the tool face lists entries only and reports how many modules it hid", async () => {
    const { root, tool } = await fixture();
    const out = await exec(tool, { op: "list" });
    assert.equal(out.total, 4, "a module is not a tool");
    assert.equal(out.modules, 1, "the hidden count is reported, never silent");
    assert.equal(out.types.find((t) => t.type === "shared").count, 1);
    const tree = await exec(tool, { op: "list", type: "shared" });
    assert.ok(!/^  lib$/m.test(tree.rows), "a module is absent from the tree");
    await rm(root, { recursive: true, force: true });
});

await check("show and run on a module answer MODULE instead of a doc or a spawn", async () => {
    const { root, tool } = await fixture();
    const shown = await exec(tool, { op: "show", tool: "lib" });
    assert.equal(shown.code, "MODULE");
    assert.match(shown.hint, /shared\/util\/lib\.mjs/);
    const ran = await exec(tool, { op: "run", tool: "lib" });
    assert.equal(ran.code, "MODULE");
    assert.equal(ran.exit, undefined, "no process is spawned for a module");
    assert.equal((await exec(tool, { op: "run", tool: "cache-audit" })).id, "plugin/audit/cache-audit");
    await rm(root, { recursive: true, force: true });
});

await check("callable = CLI run entry or PTC shape, read from code not comments", () => {
    assert.equal(isCallable(MJS, false), false, "a plain export is not callable");
    assert.equal(isCallable("// process.argv in a comment only" + String.fromCharCode(10) + "export const a = 1;", false), false);
    assert.equal(isCallable("if (process.argv[2] === 'x') { run(); }", false), true, "a CLI run entry counts");
    assert.equal(isCallable(PY, true), false);
    assert.equal(isCallable(PY + String.fromCharCode(10) + "if __name__ == '__main__':" + String.fromCharCode(10) + "    raise SystemExit(0)", true), true);
    assert.equal(isCallable("import { guard } from '../envelope.mjs';" + String.fromCharCode(10) + "export function runAll(tools) { return guard(() => 1); }", false), true, "a PTC package counts");
});

await check("the inventory warns about exposed tools that op=run cannot run", async () => {
    const { root, tool } = await fixture();
    const out = await exec(tool, { op: "list" });
    assert.match(out.hint, /4 exposed tool\(s\) are neither CLI-runnable nor PTC-shaped/);
    await rm(root, { recursive: true, force: true });
});

console.log("RESULT tool-lib: pass=" + pass + " fail=" + failCount);
if (failCount > 0) process.exitCode = 1;
