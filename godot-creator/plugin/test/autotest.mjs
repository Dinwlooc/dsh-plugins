import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAutotest, collectScriptPaths } from "../lib/autotest.js";

const root = await mkdtemp(join(tmpdir(), "autotest-"));
await mkdir(join(root, "core"), { recursive: true });
const good = join(root, "core", "good.gd");
const bad = join(root, "core", "bad.gd");
await writeFile(good, "extends Node\n", "utf8");
await writeFile(bad, "extends Node\nfunc broken(:\n", "utf8");

let writes = 0;
const probe = {
    async snapshot() {
        return { editor: { sessions: [{ projectPath: root, isActive: true }] } };
    },
    async callTool(name, args) {
        if (name !== "filesystem_manage") throw new Error("unexpected tool " + name);
        const rel = args.path.replace("res://", "");
        if (args.op === "read_text") {
            const text = await (await import("node:fs/promises")).readFile(join(root, rel), "utf8");
            return { value: { content: text } };
        }
        if (args.op === "write_text") {
            writes += 1;
            const current = await (await import("node:fs/promises")).readFile(join(root, rel), "utf8");
            const diagnostics = current.includes("func broken(")
                ? [{ error_type_name: "script", level: "error", line: 2, text: "Parse Error: Expected parameter name." }]
                : [];
            return { value: { diagnostics } };
        }
        throw new Error("unexpected op");
    },
};

const at = createAutotest({ probe });
at.note("write", { file_path: bad });
const first = await at.check();
if (first.failures.length !== 1) throw new Error("expected one failure, got " + JSON.stringify(first));
if (!at.noticeText(first.failures).includes("bad.gd:2")) throw new Error("notice text misses location");
// a failing file is re-checked (it may have been fixed); passes are cached, failures are not
at.note("write", { file_path: bad });
const again = await at.check();
if (again.failures.length !== 1) throw new Error("failing file should still fail");

await writeFile(bad, "extends Node\n", "utf8");
at.note("write", { file_path: bad });
const healed = await at.check();
if (healed.failures.length !== 0) throw new Error("healed file still failing");
if (writes !== 3) throw new Error("expected re-check after content change, writes=" + writes);

at.note("edit", { file_path: good });
const clean = await at.check();
if (clean.failures.length !== 0) throw new Error("good file failed");
at.note("edit", { file_path: good });
await at.check();
if (writes !== 4) throw new Error("cached pass should not rewrite, writes=" + writes);

const paths = collectScriptPaths({ a: [{ b: "project/x.gd" }], c: "project/y.tscn" });
if (paths.length !== 1 || paths[0] !== "project/x.gd") throw new Error("path collection broke: " + JSON.stringify(paths));

// non-mutating tools must not mark dirty
at.note("read", { file_path: bad });
if (at.hasDirty()) throw new Error("read tool should not mark dirty");

// relative paths resolve against the project root, not the host cwd
at.note("write", { file_path: "core/bad.gd" });
const relativeRun = await at.check();
if (relativeRun.checked !== 1) throw new Error("relative path was not resolved: " + JSON.stringify(relativeRun));

// a file deleted after being marked dirty stays deleted: the check must not write it back
const gone = join(root, "core", "gone.gd");
await writeFile(gone, "extends Node\n", "utf8");
at.note("write", { file_path: gone });
await rm(gone);
const writesBefore = writes;
const deletedRun = await at.check();
if (deletedRun.failures.length !== 0) throw new Error("deleted file reported as failure: " + JSON.stringify(deletedRun));
if (writes !== writesBefore) throw new Error("deleted file was rewritten by the check");

// editor sync lag is a channel finding, not a deletion: keep the path dirty for the retry
const synced = join(root, "core", "synced.gd");
await writeFile(synced, "extends Node\n", "utf8");
const syncProbe = {
    async snapshot() { return { editor: { sessions: [{ projectPath: root, isActive: true }] } }; },
    async callTool() { throw new Error("RESOURCE_NOT_FOUND: File not found"); },
};
const syncAt = createAutotest({ probe: syncProbe });
syncAt.note("write", { file_path: synced }, "worker-a");
const syncRun = await syncAt.check(undefined, "worker-a");
if (syncRun.failures.length !== 1 || !String(syncRun.failures[0].message).includes("EDITOR_SYNC")) throw new Error("sync lag not surfaced: " + JSON.stringify(syncRun));
if (!syncAt.hasDirty()) throw new Error("sync lag must keep the path dirty for the retry");

// failure notice stays within the line budget
const many = Array.from({ length: 12 }, (_, i) => ({ path: "x.gd", line: i + 1, message: "Parse Error" }));
const text = at.noticeText(many);
if (text.split("\n").length > 9) throw new Error("notice is too long: " + text.split("\n").length);

const tool = at.tool();
const verdict = await tool.execute({ paths: [bad] });
if (verdict.verdict !== "pass") throw new Error("tool verdict wrong after heal");

// dedup: the same file content and the same diagnostics are injected once; a rewrite reopens
await writeFile(bad, "extends Node\nfunc broken(:\n", "utf8");
at.note("write", { file_path: bad });
const reply1 = await at.check();
const fresh1 = at.selectNotices(reply1.failures);
if (fresh1.length !== 1) throw new Error("first failure must be fresh, got " + JSON.stringify(fresh1));
at.recordNotice(fresh1);
if (at.readStats().notices !== 1) throw new Error("notice not counted");
// no rewrite: the same failure is re-checked but not injected again
at.note("write", { file_path: bad });
const reply2 = await at.check();
const fresh2 = at.selectNotices(reply2.failures);
if (reply2.failures.length !== 1) throw new Error("failing file should still be reported by check()");
if (fresh2.length !== 0) throw new Error("same failure injected twice: " + JSON.stringify(fresh2));
if (at.readStats().suppressed < 1) throw new Error("suppressed counter not raised");
// a rewrite (new content hash, even with the same parse error) speaks again
await writeFile(bad, "extends Node\n\nfunc broken(:\n", "utf8");
at.note("write", { file_path: bad });
const reply3 = await at.check();
const fresh3 = at.selectNotices(reply3.failures);
if (fresh3.length !== 1) throw new Error("rewritten file must notify again: " + JSON.stringify(fresh3));
at.recordNotice(fresh3);
// healing clears the dedup memory for that path
await writeFile(bad, "extends Node\n", "utf8");
at.note("write", { file_path: bad });
if ((await at.check()).failures.length !== 0) throw new Error("healed file still failing");
await writeFile(bad, "extends Node\nfunc broken(:\n", "utf8");
at.note("write", { file_path: bad });
if (at.readStats().notices !== 2) throw new Error("notice counter drifted");
// channel failures (editor in play mode, transport down) must not loop either: the path
// stays dirty so the check retries, but the identical message is injected only once
const infraProbe = {
    async snapshot() { return { editor: { sessions: [{ projectPath: root, isActive: true }] } }; },
    async callTool() { throw new Error("TRANSPORT_DOWN: editor bridge closed"); },
};
const infra = createAutotest({ probe: infraProbe });
infra.note("write", { file_path: bad });
const infraRun1 = await infra.check();
if (infraRun1.failures.length !== 1) throw new Error("channel failure not surfaced: " + JSON.stringify(infraRun1));
const infraFresh1 = infra.selectNotices(infraRun1.failures);
if (infraFresh1.length !== 1) throw new Error("first channel failure must be fresh");
infra.recordNotice(infraFresh1);
const infraRun2 = await infra.check();
const infraFresh2 = infra.selectNotices(infraRun2.failures);
if (infraRun2.failures.length !== 1) throw new Error("retry must still report the finding to check()");
if (infraFresh2.length !== 0) throw new Error("channel failure looped: " + JSON.stringify(infraFresh2));
if (!infra.hasDirty()) throw new Error("channel failure must keep the path dirty for the retry");
// a different channel message is new information and speaks again
infraProbe.callTool = async () => { throw new Error("EDITOR_NOT_READY: Editor is reloading the project"); };
const infraRun3 = await infra.check();
if (infra.selectNotices(infraRun3.failures).length !== 1) throw new Error("changed channel message must speak again");
// ownership: a finding belongs to the session that dirtied the file; another session sees a
// read-only state row and never consumes the owner's pending check.
await writeFile(bad, "extends Node\nfunc broken(:\n", "utf8");
at.note("write", { file_path: bad }, "worker-a");
const rowA = at.foreignDigest("worker-b").find((row) => row.owner === "worker-a");
if (!rowA) throw new Error("foreign digest missing worker-a");
if (!at.digestText([rowA]).includes("read-only")) throw new Error("digest must state its read-only nature");
if (!at.digestText([rowA]).includes("worker-a")) throw new Error("digest misses the owner label");
if (at.foreignDigest("worker-a").some((row) => row.owner === "worker-a")) throw new Error("own pending change must not be a digest");
const owned = await at.check(undefined, "worker-a");
if (owned.failures.length !== 1 || owned.failures[0].owner !== "worker-a") throw new Error("owner not attributed: " + JSON.stringify(owned.failures));
if (at.selectNotices(owned.failures).length !== 1) throw new Error("owner notice must be fresh");
at.recordNotice(at.selectNotices(owned.failures));
if (at.selectNotices(owned.failures).length !== 0) throw new Error("owner notice must dedup after delivery");
// the recent-change ledger still tells another session about it after the owner consumed it
if (!at.foreignDigest("worker-b").some((row) => row.owner === "worker-a")) throw new Error("recent change must outlive the owner's check");
// another session cannot pull the owner's files into its own check
at.note("write", { file_path: bad }, "worker-a");
const otherCheck = await at.check(undefined, "worker-b");
if (otherCheck.failures.length !== 0) throw new Error("another session's check consumed foreign work");
const d1 = at.foreignDigest("worker-b").find((row) => row.owner === "worker-a");
const d2 = at.foreignDigest("worker-c").find((row) => row.owner === "worker-a");
if (!d1 || !d2 || d1.key === d2.key) throw new Error("digest key must carry the requester");
at.noteCleared([bad]);

// runtime half: project_run arms the watch; the game log's error segment is injected once,
// a new error line speaks again, and a break adds its own finding.
let runtimeEntries = [];
let runtimeStatus = "live";
const runtimeProbe = {
    async snapshot() { return { editor: { sessions: [{ projectPath: root, isActive: true }] } }; },
    async callTool(name) {
        if (name === "editor_state") {
            return { value: { game_status: { status: runtimeStatus, break: { reason: "Parse Error: Expected parameter name.", pre_live: true } } } };
        }
        if (name === "logs_read") {
            return { value: { run_id: "run-1", current_run_id: "run-1", game_status: { status: runtimeStatus }, lines: runtimeEntries } };
        }
        throw new Error("unexpected tool " + name);
    },
};
const rt = createAutotest({ probe: runtimeProbe });
if ((await rt.checkRuntime()).failures.length !== 0) throw new Error("runtime watch must stay silent before a run");
rt.note("mcp__godot-ai__project_run", { mode: "main" });
runtimeEntries = [{ level: "info", text: "main scene loaded" }, { level: "error", text: "SCRIPT ERROR: Invalid call. Nonexistent function 'boom'." }];
const rtRun1 = await rt.checkRuntime();
if (rtRun1.failures.length !== 1) throw new Error("runtime error not surfaced: " + JSON.stringify(rtRun1));
const rtFresh1 = rt.selectNotices(rtRun1.failures);
if (rtFresh1.length !== 1) throw new Error("first runtime error must be fresh");
rt.recordNotice(rtFresh1);
const rtRun2 = await rt.checkRuntime();
if (rt.selectNotices(rtRun2.failures).length !== 0) throw new Error("runtime error injected twice");
runtimeEntries.push({ level: "error", text: 'ERROR: condition "body != null" is true.' });
if (rt.selectNotices((await rt.checkRuntime()).failures).length !== 1) throw new Error("a new runtime error must speak again");
runtimeStatus = "break";
const rtBreak = await rt.checkRuntime();
const rtFreshBreak = rt.selectNotices(rtBreak.failures);
if (!rtFreshBreak.some((f) => String(f.key ?? "").startsWith("break:"))) throw new Error("break finding missing: " + JSON.stringify(rtFreshBreak));
if (!rt.runtimeText(rtFreshBreak).includes("breakpoint:")) throw new Error("break reason not in notice");
rt.recordNotice(rtFreshBreak);
if (rt.selectNotices((await rt.checkRuntime()).failures).length !== 0) throw new Error("same break injected twice");
runtimeStatus = "stopped";
await rt.checkRuntime();
if ((await rt.checkRuntime()).failures.length !== 0) throw new Error("watch must close after the run stops");
// 回归：res:// 写法与 MCP 前缀工具名都必须进入待检队列（2026-12-03 修复）
{
    const resAt = createAutotest({ probe });
    resAt.note("mcp__godot-ai__filesystem_manage", { path: "res://core/good.gd" }, "s-res");
    if (!resAt.hasDirty()) throw new Error("res:// path or prefixed tool name was not recorded");
    const resCheck = await resAt.check(undefined, "s-res");
    if (resCheck.failures.length !== 0) throw new Error("res:// path check failed: " + JSON.stringify(resCheck.failures));
}

// 播放态：编辑器判据暂不可用 -> 静默延后（不算失败、不丢 dirty、不发提醒）
{
    const playingProbe = {
        async snapshot() { return { editor: { sessions: [{ projectPath: root, isActive: true }] } }; },
        async callTool(name, args) {
            if (args.op === "read_text") return { value: { content: "extends Node\n" } };
            throw new Error('EDITOR_NOT_READY: Editor is in play mode [sub_code=EDITOR_PLAYING, retryable=False]');
        },
    };
    const pl = createAutotest({ probe: playingProbe });
    pl.note("write", { file_path: good }, "s-play");
    const deferredRun = await pl.check(undefined, "s-play");
    if (deferredRun.failures.length !== 0) throw new Error("play mode must not surface a failure: " + JSON.stringify(deferredRun.failures));
    if (!Array.isArray(deferredRun.deferred) || deferredRun.deferred.length !== 1) throw new Error("deferral not reported: " + JSON.stringify(deferredRun.deferred));
    if (!pl.hasDirty()) throw new Error("a deferred path must stay dirty for the retry");
    if (pl.noticeText([]).includes("play")) throw new Error("no notice text expected for a deferral");
}

await rm(root, { recursive: true, force: true });
console.log("RESULT autotest: PASS files=2 writes=" + writes);
