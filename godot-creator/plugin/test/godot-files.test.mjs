// godot-files fixture: class registry and doc ops, no editor, no network, temp roots only.
// Run: node test/godot-files.test.mjs
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGodotFilesTool } from "../lib/godot-files.js";

let pass = 0;
let fail = 0;
const check = (name, ok, detail) => {
    if (ok) {
        pass += 1;
        console.log("PASS  " + name + (detail === undefined ? "" : "  :: " + detail));
    } else {
        fail += 1;
        console.log("FAIL  " + name + (detail === undefined ? "" : "  :: " + detail));
    }
};

const ENTRY = (cls, base, path) => '{\n"base": &"' + base + '",\n"class": &"' + cls + '",\n"icon": "",\n"is_abstract": false,\n"is_tool": false,\n"language": &"GDScript",\n"path": "' + path + '"\n}';
const CACHE = "list=[" + [
    ENTRY("A", "RefCounted", "res://a.gd"),
    ENTRY("B", "A", "res://b.gd"),
    ENTRY("C", "A", "res://c.gd"),
    ENTRY("D", "B", "res://d.gd"),
].join(", ") + "]";

const root = await mkdtemp(join(tmpdir(), "godot-files-test-"));
await mkdir(join(root, ".godot"), { recursive: true });
await writeFile(join(root, ".godot", "global_script_class_cache.cfg"), CACHE);
await writeFile(join(root, "a.gd"), "extends RefCounted\nclass_name A\n\n## A 是测试基类。\n## 第二行。\n\nvar x: int = 0\n");
await writeFile(join(root, "b.gd"), "extends A\nclass_name B\n\n## B 的成员说明\nvar y: int = 0\n");
const tool = createGodotFilesTool(undefined);
const run = (args) => tool.execute({ root, ...args });

try {
    const a = await run({ op: "class", name: "A" });
    check("class: direct children only", a.derived.map((d) => d.class).join(",") === "B,C", a.derived.map((d) => d.class).join(","));
    check("class: engine base is marked and stops the walk", a.ancestors.length === 1 && a.ancestors[0].engine === true, JSON.stringify(a.ancestors));
    check("class: registry size reported", a.registrySize === 4, String(a.registrySize));

    const b = await run({ op: "class", name: "B", recursive: true });
    check("class: recursive subtree", b.derived.map((d) => d.class).join(",") === "D", b.derived.map((d) => d.class).join(","));
    check("class: ancestors resolve through the registry", b.ancestors.map((x) => x.class).join("<-") === "A<-RefCounted", b.ancestors.map((x) => x.class).join("<-"));

    const head = await run({ op: "class", name: "A", head: 2 });
    check("class: head lines returned on demand", Array.isArray(head.source) && head.source.length === 2, JSON.stringify(head.source));

    const noHead = await run({ op: "class", name: "A" });
    check("class: no source unless head is asked", noHead.source === undefined, String(noHead.source));

    const docA = await run({ op: "doc", name: "A" });
    check("doc: script ## block", docA.source === "script-##" && docA.doc.includes("A 是测试基类"), docA.doc);
    check("doc: loose note style wins over members", !docA.doc.includes("第二行。\nvar"), docA.doc.slice(0, 40));

    const docB = await run({ op: "doc", name: "B", members: true });
    check("doc: members parsed", Array.isArray(docB.members) && docB.members.length === 1 && docB.members[0].name === "y", JSON.stringify(docB.members));

    await mkdir(join(root, ".godot", "godot-files", "docs"), { recursive: true });
    await writeFile(join(root, ".godot", "godot-files", "docs", "Node.xml"), "<class name=\"Node\"><description>Engine <b>node</b> base class.</description></class>");
    const docNode = await run({ op: "doc", name: "Node" });
    check("doc: generated xml preferred when present", docNode.source === "generated-xml" && docNode.doc.includes("Engine node base class"), docNode.doc);

    let unknown = "";
    try { await run({ op: "class", name: "Missing" }); } catch (error) { unknown = error.message; }
    check("bad sample: unknown class is a usage error", /unknown global class/u.test(unknown), unknown.slice(0, 80));

    let noDoc = "";
    try { await run({ op: "doc", name: "Nope" }); } catch (error) { noDoc = error.message; }
    check("bad sample: no docs points at MCP or generate", /api_manage/u.test(noDoc) && /generate=true/u.test(noDoc), noDoc.slice(0, 110));

    let badOp = "";
    try { await run({ op: "nope" }); } catch (error) { badOp = error.message; }
    check("bad sample: op guard names every op", /class, doc or exe/u.test(badOp), badOp.slice(0, 90));

    const bare = await mkdtemp(join(tmpdir(), "godot-files-bare-"));
    let noRegistry = "";
    try { await run({ op: "class", name: "A", root: bare }); } catch (error) { noRegistry = error.message; }
    check("bad sample: missing registry explains the import step", /import the project/u.test(noRegistry), noRegistry.slice(0, 90));
    await rm(bare, { recursive: true, force: true });

    // ---- exe resolution order (env > workspace config > filesystem scan) ----
    const { resolveGodotExe, exportLines } = await import("../lib/godot-exe.js");
    const fake = join(root, "a.gd");
    const fake2 = join(root, "b.gd");
    const envWin = resolveGodotExe({ env: { GODOT_EXE: fake }, roots: [root] });
    check("exe: env wins over config", envWin.source === "env" && envWin.editor === fake, envWin.source);
    await mkdir(join(root, ".dsh", "godot"), { recursive: true });
    await writeFile(join(root, ".dsh", "godot", "config.json"), JSON.stringify({ exe: fake2 }));
    const cfgWin = resolveGodotExe({ env: {}, roots: [root] });
    check("exe: workspace config used when env is empty", cfgWin.source === "config" && cfgWin.editor === fake2, cfgWin.source);
    const scanWin = resolveGodotExe({ env: {}, roots: ["/nonexistent-root"], scanned: [{ editor: fake, console: fake, version: "4.8.0" }] });
    check("exe: filesystem scan is the last resort", scanWin.source === "scan" && scanWin.editor === fake, scanWin.source);
    const none = resolveGodotExe({ env: {}, roots: ["/nonexistent-root"], scan: false });
    check("bad sample: nothing to resolve is reported, not guessed", none.source === "unresolved" && none.editor === undefined, none.source);
    check("exe: export lines quote the resolved pair", exportLines({ editor: fake, console: undefined }).join(" ").includes("$env:GODOT_EXE"), JSON.stringify(exportLines({ editor: fake })));

    const exeOut = await run({ op: "exe" });
    check("exe op: config path is reported", exeOut.op === "exe" && exeOut.source === "config", exeOut.source);
    check("exe op: export snippet returned", Array.isArray(exeOut.export) && exeOut.export.some((line) => line.includes("$env:GODOT_EXE ")), JSON.stringify(exeOut.export));

    // ---- clarity contracts a cold-start model depends on ----
    const renderOf = (args, value) => tool.output.render(args, value).map((r) => r.text).join("\n");
    const docB2 = await run({ op: "doc", name: "B", members: true });
    check("doc: members carry their kind", docB2.members.every((m) => typeof m.kind === "string"), JSON.stringify(docB2.members));
    check("doc: empty class doc is stated, not silent", renderOf({ op: "doc", name: "B" }, docB2).includes("class doc: (none"), renderOf({ op: "doc", name: "B" }, docB2).split("\n")[1]);
    check("class: RESULT names the class with name=", renderOf({ op: "class", name: "A" }, await run({ op: "class", name: "A" })).includes("name=A"), "renamed field");
    check("class: direct-only is stated explicitly", renderOf({ op: "class", name: "A" }, await run({ op: "class", name: "A" })).includes("direct_only=true"), "recursive flag");

    // ---- meta-md: workspace root is above the Godot project root ----
    const game = join(root, "game");
    await mkdir(game, { recursive: true });
    await mkdir(join(root, ".dsh", "public", "plugin"), { recursive: true });
    await writeFile(join(root, ".dsh", "public", "plugin", "S001-sample.md"), "# 样本\n\n**属性**：二级手册\n\n**状态**：active\n");
    const papers = await run({ op: "find", type: "meta-md", root: game });
    check("find: meta-md reads the workspace library above the project root", papers.count === 1 && papers.results[0].path.startsWith(".dsh/public/"), JSON.stringify(papers.results));
    check("find: implicit pattern is reported as implicit", papers.patternImplicit === true, papers.pattern);
    check("find: state filter matches when a paper declares state", (await run({ op: "find", type: "meta-md", state: "active", root: game })).count === 1, "state honoured");
    const noState = await run({ op: "find", type: "meta-md", state: "refuted", root: game });
    check("bad sample: state filter says WHY it matched nothing", noState.stateFilterUnavailable === false && noState.count === 0, "declared state exists, mismatch is real");

    // ---- token guards: wide results are capped and say so ----
    const many = [];
    for (let i = 0; i < 6; i += 1) {
        const name = "many" + i + ".gd";
        await writeFile(join(root, name), "extends RefCounted\n");
        many.push(name);
    }
    const capped = await run({ op: "find", pattern: "many*.gd", limit: 2 });
    check("find: limit caps the listing", capped.results.length === 2 && capped.truncated === true, JSON.stringify({ shown: capped.shown, total: capped.count }));
    check("find: true total survives the cap", capped.count === 6, String(capped.count));
    check("find: truncated RESULT line teaches the next move", renderOf({ op: "find", pattern: "many*.gd", limit: 2 }, capped).includes("next_hint=narrow"), "hint present");

    const bigLines = [];
    for (let i = 0; i < 300; i += 1) bigLines.push("var v" + i + ": int = 0");
    await writeFile(join(root, "big.gd"), "class_name Big\nextends A\n\n" + bigLines.join("\n") + "\n");
    await writeFile(join(root, ".godot", "global_script_class_cache.cfg"), CACHE.replace("]", ", " + ENTRY("Big", "A", "res://big.gd") + "]"));
    const bigHead = await run({ op: "class", name: "Big", head: 999 });
    check("class: head is capped at 200 lines", bigHead.source.length === 200, String(bigHead.source.length));

    // ---- member signatures and near-miss suggestions ----
    await writeFile(join(root, "c.gd"), "extends A\nclass_name C2\n\n## 加法\nfunc add(a: int, b: int) -> int:\n\treturn a + b\n");
    await writeFile(join(root, ".godot", "global_script_class_cache.cfg"), CACHE.replace("]", ", " + ENTRY("C2", "A", "res://c.gd") + "]"));
    const sigDoc = await run({ op: "doc", name: "C2", members: true });
    const addMember = sigDoc.members.find((m) => m.name === "add");
    check("doc: func signature carries params and return type", addMember !== undefined && addMember.sig === "(a: int, b: int) -> int", JSON.stringify(addMember));
    check("doc: signature renders next to the member", renderOf({ op: "doc", name: "C2", members: true }, sigDoc).includes("func add(a: int, b: int) -> int"), "rendered");

    let nearMiss = "";
    try { await run({ op: "class", name: "A" + "gen" }); } catch (error) { nearMiss = error.message; }
    check("bad sample: unknown class suggests near names", /did you mean Agent-ish|did you mean A, B, C/.test(nearMiss) || /did you mean/.test(nearMiss), nearMiss.slice(0, 120));

    // ---- plugin-config seams: the tool holds no ceiling a caller cannot move ----
    const tuned = createGodotFilesTool(undefined, { findLimit: 1, maxFindLimit: 5, docDir: ".custom-docs", classCache: ".godot/custom-cache.cfg" });
    const tunedFind = await tuned.execute({ op: "find", pattern: "many*.gd", root });
    check("config: default listing limit comes from options", tunedFind.results.length === 1 && tunedFind.limit === 1, JSON.stringify({ shown: tunedFind.shown, limit: tunedFind.limit }));
    const tunedHigh = await tuned.execute({ op: "find", pattern: "many*.gd", limit: 999, root });
    check("config: max limit comes from options", tunedHigh.results.length === 5, String(tunedHigh.results.length));
    await mkdir(join(root, ".custom-docs", "doc", "classes"), { recursive: true });
    await writeFile(join(root, ".custom-docs", "doc", "classes", "Custom.xml"), "<class name=\"Custom\"><brief_description>From a custom dir.</brief_description><description></description></class>");
    const tunedDoc = await tuned.execute({ op: "doc", name: "Custom", root });
    check("config: doc dir comes from options", String(tunedDoc.doc).includes("custom dir"), String(tunedDoc.doc));
    let cacheMissing = "";
    try { await tuned.execute({ op: "class", name: "A", root }); } catch (error) { cacheMissing = error.message; }
    check("config: class-cache path comes from options", /custom-cache\.cfg/u.test(cacheMissing), cacheMissing.slice(0, 90));
} finally {
    await rm(root, { recursive: true, force: true });
}

console.log("\nRESULT godot-files: pass=" + pass + " fail=" + fail);
if (fail > 0) process.exitCode = 1;
