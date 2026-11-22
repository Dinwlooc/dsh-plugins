/**
 * meta_kb 夹具：字头编号的正样本与坏样本，以及清点/编号的读数。
 * Run: node --import ./test/host-hooks.mjs test/kb.test.mjs
 */
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkPaper, createMetaKbTool, nextNumber, scanLibrary } from "../lib/kb.js";
import { normalizeConfig } from "../lib/library.js";

let pass = 0;
let failCount = 0;
function check(name, fn) {
    return Promise.resolve()
        .then(fn)
        .then(() => { pass++; console.log("PASS " + name); })
        .catch((error) => { failCount++; console.log("FAIL " + name + ": " + error.message); });
}

const codes = (file, text) => checkPaper(file, text).map((issue) => issue.code);

await check("正样本：字头编号、标题、keywords 齐备", () => {
    assert.deepEqual(codes("G001-mjs函数包书写规则.md", "# G001 mjs 函数包书写与维护规则\n\nkeywords: a,b\n\n## 1 范围\n"), ["TITLE_DRIFT"]);
    assert.deepEqual(codes("G001-规则.md", "# G001 规则\nkeywords: a\n"), []);
    assert.deepEqual(codes("B004-角色.md", "# B004 角色\nkeywords: a\n"), []);
});

await check("坏样本：缺字头、首行缺编号、编号不符、缺 keywords、文件名不合规", () => {
    assert.ok(codes("0003-架构说明.md", "# 0003 架构说明\nkeywords: a\n").includes("BAD_NAME"));
    assert.ok(codes("J002-架构说明.md", "# NFN 架构说明\nkeywords: a\n").includes("H1_NO_NUMBER"));
    assert.ok(codes("J003-基线.md", "# B001 基线\nkeywords: a\n").includes("H1_NUMBER_MISMATCH"));
    assert.ok(codes("S010-x.md", "# S010 x\n").includes("NO_KEYWORDS"));
    assert.ok(codes("细则.md", "# 细则\nkeywords: a\n").includes("BAD_NAME"));
    assert.ok(codes("G011-x.md", "正文没有标题\nkeywords: a\n").includes("H1_MISSING"));
});

await check("编号分配：同一字头取最大号加一，空序列从全零起", () => {
    assert.equal(nextNumber(["G001", "G005", "J003"], "G"), "G006");
    assert.equal(nextNumber(["G001", "J003"], "S"), "S001");
    assert.equal(nextNumber([], "J"), "J001");
});

const workspace = await mkdtemp(join(tmpdir(), "dsh-kb-"));
const kbRoot = join(workspace, ".dsh", "public");
await mkdir(join(kbRoot, "plugin"), { recursive: true });
await mkdir(join(kbRoot, "texture"), { recursive: true });
await mkdir(join(kbRoot, "meta"), { recursive: true });
await writeFile(join(kbRoot, "plugin", "G001-守卫.md"), "# G001 守卫\nkeywords: a\n");
await writeFile(join(kbRoot, "plugin", "G001-守卫.md.revlog.md"), "log\n");
await writeFile(join(kbRoot, "plugin", "细则.md"), "# 细则\nkeywords: a\n");
await writeFile(join(kbRoot, "texture", "G001-冲突.md"), "# G001 冲突\nkeywords: a\n");
await writeFile(join(kbRoot, "texture", "S002-缺号.md"), "# 缺号\nkeywords: a\n");
await writeFile(join(kbRoot, "meta", "AGENTS.md"), "# 会话规程\nkeywords: a\n");
await writeFile(join(kbRoot, "plugin", "G099-已删.md.revlog.md"), "log\n");

const cfg = normalizeConfig({ root: workspace });
const ctx = { sessionProjections: { stateOf: () => ({ model: "glm-5.3-flash" }) } };
const exec = { agent: { session: { id: "s1" } } };
const tool = createMetaKbTool(ctx, cfg);

await check("清点：文章、残留、修订日志分开计数，meta 目录不计入", async () => {
    const scan = await scanLibrary(join(workspace, ".dsh"));
    assert.deepEqual(scan.types.map((entry) => entry.type).sort(), ["plugin", "texture"]);
    const plugin = scan.types.find((entry) => entry.type === "plugin");
    assert.equal(plugin.papers.length, 1);
    assert.deepEqual(plugin.strays, ["细则.md"]);
    assert.deepEqual(plugin.revlogs, ["G001-守卫.md.revlog.md", "G099-已删.md.revlog.md"]);
});

await check("check：残留文件、跨目录同号、缺编号都判红", async () => {
    const value = await tool.execute({ action: "check" }, exec);
    assert.equal(value.code, "OK");
    assert.equal(value.ok, false);
    const found = value.issues.map((issue) => issue.code);
    assert.ok(found.includes("STRAY_FILE"));
    assert.ok(found.includes("DUPLICATE_NUMBER"));
    assert.ok(found.includes("H1_NO_NUMBER"));
    assert.ok(found.includes("ORPHAN_REVLOG"));
});

await check("check 单类型过滤后只报该目录", async () => {
    const value = await tool.execute({ action: "check", taskType: "texture" }, exec);
    assert.ok(value.issues.every((issue) => issue.type === "texture"));
});

await check("list 与 next 的读数", async () => {
    const list = await tool.execute({ action: "list" }, exec);
    assert.equal(list.papers, 3);
    assert.equal(list.types.length, 2);
    const next = await tool.execute({ action: "next", letter: "S" }, exec);
    assert.equal(next.next, "S003");
});

await check("未知类型回 NOT_FOUND", async () => {
    const value = await tool.execute({ action: "list", taskType: "nope" }, exec);
    assert.equal(value.code, "NOT_FOUND");
});

await rm(workspace, { recursive: true, force: true });

console.log("RESULT " + (failCount === 0 ? "PASS" : "FAIL") + " pass=" + pass + " fail=" + failCount);
if (failCount > 0) process.exitCode = 1;
