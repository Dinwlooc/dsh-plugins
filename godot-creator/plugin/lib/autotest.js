/**
 * godot_check — disk-truth GDScript diagnostics for the live editor.
 *
 * Why this exists: while the editor window is unfocused it does not reconcile external
 * file writes, so its class cache and open buffers go stale; a delivery can pass in the
 * running game while a manual review, or the next run, sees the old script. The editor's
 * own parser is still the cheapest oracle — writing a script through the editor file
 * system returns that file's diagnostics in the same call (filesystem_manage.write_text).
 *
 * Contract:
 *   - The check reads the file from disk, then writes the same bytes back through the
 *     editor. That single call both syncs the editor's file system (class registration
 *     included) and yields parse diagnostics. Nothing is launched; no game window needed.
 *   - A path whose content hash already passed is skipped, so a clean tree costs zero
 *     model-visible tokens and one cache lookup.
 *   - Only .gd is covered (v1). Scenes (.tscn) would need scene_open(force_reload) and
 *     are deliberately left out until the diagnostics channel covers them.
 *
 * The tool is model-facing (works in both direct and PTC mode: registered tools are
 * bridged into run_code automatically). The automatic half lives in index.js: a tools
 * guard records .gd paths touched by any tool call, and agent/request runs the check
 * before the next request, injecting one compact notice only on failure and only once per
 * unchanged failure signature (user-message or developer-context channel, see noticeChannel).
 */
import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { resolveRoot } from "./godot-files.js";

export const AUTOTEST_TOOL_NAME = "godot_check";

/** Tool-call arguments are scanned for this extension; no per-tool schema table. */
const SCRIPT_EXT = ".gd";
/** Upper bound of failure lines injected in one notice. */
const MAX_NOTICE_LINES = 6;
/** Upper bound of filtered runtime error lines injected in one notice. */
const MAX_RUNTIME_LINES = 4;
/** Tools that open a run window: their argument tree is not the payload, the log is. */
const RUN_TOOL = "project_run";
const STOP_TOOL = "project_manage";
/** A runtime error line, before any per-run dedup: level or Godot's own prefix. */
const ERROR_LINE = /(^|\b)(SCRIPT |USER |SHADER |RESOURCE )?ERROR[: ]/;

/** Tools whose arguments represent a disk mutation of the listed files. */
const MUTATING_TOOLS = new Set([
    "write", "edit", "insert_line", "delete_lines", "replace_lines", "replace_in_files",
    "copy_block", "move_block", "filesystem_manage", "script_create", "script_patch",
    "godot-files", "batch_lines",
]);

function bareName(toolName) {
    if (typeof toolName !== "string" || toolName === "") return "";
    const marker = toolName.lastIndexOf("__");
    return marker === -1 ? toolName : toolName.slice(marker + 2);
}

/** Host prefixes MCP tools (mcp__godot-ai__filesystem_manage); match the bare name. */
function isMutating(toolName) {
    if (typeof toolName !== "string" || toolName === "" || toolName === AUTOTEST_TOOL_NAME) return false;
    return MUTATING_TOOLS.has(bareName(toolName));
}

function sha1(text) {
    return createHash("sha1").update(text, "utf8").digest("hex");
}

/** Collect .gd path candidates from a tool-call argument tree (bounded depth). */
export function collectScriptPaths(value, out = [], depth = 0) {
    if (depth > 4 || value === null || value === undefined) return out;
    if (typeof value === "string") {
        if (value.toLowerCase().endsWith(SCRIPT_EXT)) out.push(value);
        return out;
    }
    if (Array.isArray(value)) {
        for (const item of value) collectScriptPaths(item, out, depth + 1);
        return out;
    }
    if (typeof value === "object") {
        for (const item of Object.values(value)) collectScriptPaths(item, out, depth + 1);
    }
    return out;
}

/** res:// path for a file inside the project root, or undefined when outside. */
export function toResPath(projectRoot, absolutePath) {
    const rel = relative(projectRoot, absolutePath);
    if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return undefined;
    return "res://" + rel.split(sep).join("/");
}

export function createAutotest(options) {
    const probe = options.probe;
    const cache = new Map();
    // path -> owning session: the same check serves every session, so a finding must carry
    // the session that made the file dirty rather than the one that happens to ask next.
    const dirty = new Map();
    const pending = [];
    // Bounded telemetry: every note/check outcome, readable from the status endpoint.
    const events = [];
    const MAX_EVENTS = 24;
    // Recent changes by any session. The dirty map is consumed by its owner's next request, so
    // it cannot answer "what changed in the workspace while I was away"; this ledger can.
    const recent = new Map();
    const RECENT_TTL_MS = 10 * 60 * 1000;
    const RECENT_MAX = 60;
    // Dedup across requests: a failure set already delivered for the same file content is
    // not injected again; only a rewrite (new content hash -> new signature) reopens it.
    const delivered = new Map();
    // Runtime watch state: armed by project_run, cleared by project_manage(op="stop").
    let runtimeWatch = false;
    let runtimeRunId;
    let runtimeOwner;
    let rootPromise;
    let running;
    const stats = { checks: 0, failures: 0, notices: 0, suppressed: 0, runtimePolls: 0, runtimeFailures: 0, lastNoticeAt: null };

    function root() {
        if (rootPromise === undefined) rootPromise = resolveRoot(probe);
        return rootPromise;
    }

    function normalizeOwner(owner) {
        return typeof owner === "string" && owner !== "" ? owner : "unknown";
    }

    /** Telemetry must never throw into a tool call or a request hook. */
    function record(event) {
        try {
            events.push({ at: new Date().toISOString(), ...event });
            if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
        } catch {
            /* ignore */
        }
    }

    /** Tool names arrive bare or host-prefixed (mcp__godot-ai__project_run). */
    function bareToolName(toolName) {
        if (typeof toolName !== "string" || toolName === "") return "";
        const marker = toolName.lastIndexOf("__");
        return marker === -1 ? toolName : toolName.slice(marker + 2);
    }

    /**
     * Runtime half: project_run opens a watch window, project_manage(op="stop") closes it.
     * The watch is a flag only; nothing is fetched until the next request, so a run costs
     * nothing while the model is still working.
     */
    function noteRun(toolName, args, owner) {
        const bare = bareToolName(toolName);
        if (bare === RUN_TOOL) {
            runtimeWatch = true;
            runtimeRunId = undefined;
            runtimeOwner = normalizeOwner(owner);
            record({ kind: "run", owner: runtimeOwner });
            return;
        }
        if (bare === STOP_TOOL && args?.op === "stop") runtimeWatch = false;
    }

    /** Record .gd paths from a tool call, tagged with the session that made the call. */
    function note(toolName, args, owner) {
        noteRun(toolName, args, owner);
        try {
            if (!isMutating(toolName)) return;
            const candidates = collectScriptPaths(args);
            if (candidates.length === 0) return;
            const who = normalizeOwner(owner);
            for (const candidate of candidates) {
                dirty.set(candidate, who);
                recent.delete(candidate);
                recent.set(candidate, { owner: who, at: Date.now() });
                if (recent.size > RECENT_MAX) {
                    const oldest = recent.keys().next().value;
                    if (oldest !== undefined) recent.delete(oldest);
                }
                record({ kind: "note", path: candidate, owner: who });
            }
        } catch {
            /* note failures must not affect the tool call */
        }
    }

    /** Resolve a tool-call path against the project root (the host cwd is not the workspace). */
    async function absolutize(raw) {
        // res:// 是 Godot 侧写法；换到工作区路径再走后面的 stat/resolve 逻辑。
        if (typeof raw === "string" && raw.startsWith("res://")) {
            const projectRoot = await root();
            return resolve(projectRoot, raw.slice("res://".length));
        }
        if (isAbsolute(raw)) return raw;
        const projectRoot = await root();
        for (const base of [projectRoot, dirname(projectRoot)]) {
            const candidate = resolve(base, raw);
            const rel = relative(projectRoot, candidate);
            if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) continue;
            try {
                await stat(candidate);
                return candidate;
            } catch {
                /* try the next base */
            }
        }
        return resolve(dirname(projectRoot), raw);
    }

    async function checkOne(absolute) {
        if (!absolute.toLowerCase().endsWith(SCRIPT_EXT)) return undefined;
        const projectRoot = await root();
        const resPath = toResPath(projectRoot, absolute);
        if (resPath === undefined) return undefined;
        if (cache.get(absolute) === "deleted") return undefined;
        // Disk truth first: the editor may still serve a deleted file from its cache, and
        // writing that read back would resurrect it. A missing file is not a parse failure.
        try {
            await stat(absolute);
        } catch {
            cache.set(absolute, "deleted");
            return { path: resPath, ok: true, missing: true };
        }
        let read;
        try {
            read = await probe.callTool("filesystem_manage", { op: "read_text", path: resPath });
        } catch (error) {
            // stat above already proved the file exists, so the editor not finding it is a sync
            // lag, not a deletion. Surface it and keep the path dirty for the retry: swallowing
            // it would silently drop a freshly written script from the check.
            const message = error instanceof Error ? error.message : String(error);
            if (message.includes("RESOURCE_NOT_FOUND")) {
                throw new Error("EDITOR_SYNC: file exists on disk but the editor cannot read it yet");
            }
            throw error;
        }
        const text = read.value?.content;
        if (typeof text !== "string") return undefined;
        const hash = sha1(text);
        if (cache.get(absolute) === hash) return { path: resPath, ok: true, cached: true };
        const write = await probe.callTool("filesystem_manage", { op: "write_text", path: resPath, content: text });
        const diagnostics = Array.isArray(write.value?.diagnostics) ? write.value.diagnostics : [];
        const errors = diagnostics
            .filter((entry) => entry?.error_type_name === "script" || entry?.level === "error")
            .map((entry) => ({
                path: resPath,
                line: Number(entry?.line ?? 0),
                message: String(entry?.text ?? entry?.message ?? "parse error"),
            }));
        // Same file content + same diagnostics = same signature: the notice layer uses it to
        // stay silent on repeat requests and speak again only after the file is rewritten.
        const signature = errors.length === 0
            ? undefined
            : sha1(hash + "\n" + errors.map((entry) => entry.line + ":" + entry.message).join("\n"));
        if (errors.length === 0) {
            cache.set(absolute, hash);
            // Both dedup scopes for this path are stale once the file parses again.
            clearDelivered(resPath);
        } else {
            cache.delete(absolute);
        }
        return { path: resPath, ok: errors.length === 0, errors, signature };
    }

    /** Check every dirty path (or the provided ones). Returns the failure list. */
    async function check(paths, requester) {
        if (running !== undefined) return running;
        running = (async () => {
            const who = normalizeOwner(requester);
            // Only this session's own paths are checked: a request must never consume another
            // session's pending work. Manual path lists stay attributed to the call itself.
            const deferred = [];
            const targets = Array.isArray(paths) && paths.length > 0
                ? paths.map((p) => [p, "manual"])
                : [...dirty.entries()].filter(([, owner]) => normalizeOwner(owner) === who);
            const failures = [];
            let checked = 0;
            for (const [raw, owner] of targets) {
                const absolute = await absolutize(raw).catch(() => raw);
                try {
                    const result = await checkOne(absolute);
                    if (result === undefined) {
                        dirty.delete(raw);
                        dirty.delete(absolute);
                        continue;
                    }
                    if (result.missing === true) {
                        dirty.delete(raw);
                        continue;
                    }
                    checked += 1;
                    if (!result.ok) failures.push(...result.errors.map((error) => ({ ...error, signature: result.signature, owner: normalizeOwner(owner) })));
                    // note() stores the raw tool-call path; delete both forms or the entry survives
                    // and the next request re-checks the same file forever.
                    dirty.delete(raw);
                    dirty.delete(absolute);
                    record({ kind: "check", path: result.path, owner: normalizeOwner(owner), outcome: result.ok ? (result.cached === true ? "cached" : "pass") : "fail" });
                } catch (error) {
                    const detail = error instanceof Error ? error.message : String(error);
                    // 播放态下编辑器拒绝写回，判据暂时不可用（MCP 标 retryable=false）。
                    // 这既不是脚本错误也不是渠道故障：保留 dirty、静默延后，停机后的下一次请求再检。
                    if (/EDITOR_PLAYING|Editor is in play mode/i.test(detail)) {
                        deferred.push(String(absolute));
                        record({ kind: "check", path: String(absolute), owner: normalizeOwner(owner), outcome: "deferred" });
                        continue;
                    }
                    // A failed check is itself a finding: surfacing it beats a silent pass. The path
                    // stays dirty so the next request retries, and the message-derived signature keeps
                    // the retry from re-injecting the same channel failure on every request.
                    const message = "check failed: " + (detail.length > 160 ? detail.slice(0, 160) + "…" : detail);
                    failures.push({
                        path: toResPath(await root().catch(() => ""), absolute) ?? absolute,
                        line: 0,
                        message,
                        signature: sha1("check-failed:" + message),
                        owner: normalizeOwner(owner),
                    });
                    record({ kind: "check", path: String(absolute), owner: normalizeOwner(owner), outcome: "channel-fail" });
                }
            }
            pending.length = 0;
            pending.push(...failures);
            stats.checks += 1;
            stats.failures += failures.length;
            return { checked, failures, deferred };
        })().finally(() => {
            running = undefined;
        });
        return running;
    }

    function noteCleared(paths) {
        if (!Array.isArray(paths)) return;
        for (const path of paths) {
            const absolute = isAbsolute(path) ? path : resolve(path);
            cache.delete(absolute);
            dirty.delete(absolute);
        }
        // Dedup memory is per-content; a cleared path must not leave a stale signature.
        delivered.clear();
    }

    function hasDirty() {
        return dirty.size > 0;
    }

    /**
     * Dedup key per finding. Parse failures are content-scoped (a rewrite reopens them);
     * channel failures have no content of their own, so they are message-scoped: the same
     * "editor unavailable" reply stays silent while it repeats, and a different reply speaks.
     */
    function noticeKey(failure) {
        // Runtime findings carry their own per-line key so two different errors in one run
        // dedup independently; parse/channel findings keep the path-scoped default. The owner
        // prefix keeps one session's suppression from silencing another session's identical finding.
        const scope = typeof failure?.key === "string"
            ? failure.key
            : (failure.line > 0 ? "parse:" : "channel:") + failure.path;
        return normalizeOwner(failure?.owner) + "|" + scope;
    }

    /** Drop every owner's dedup mark for one path (the file parses again). */
    function clearDelivered(resPath) {
        for (const key of [...delivered.keys()]) {
            if (key.endsWith("|parse:" + resPath) || key.endsWith("|channel:" + resPath)) delivered.delete(key);
        }
    }

    /** Failures not yet injected for their current scope (same content/message stays quiet). */
    function selectNotices(failures) {
        const fresh = [];
        for (const failure of failures) {
            if (failure.signature !== undefined && delivered.get(noticeKey(failure)) === failure.signature) {
                stats.suppressed += 1;
                continue;
            }
            fresh.push(failure);
        }
        return fresh;
    }

    /** Mark these failures as delivered (called by the host hook after a successful append). */
    function recordNotice(failures) {
        for (const failure of failures ?? []) {
            if (failure.signature !== undefined) delivered.set(noticeKey(failure), failure.signature);
        }
        stats.notices += 1;
        stats.lastNoticeAt = new Date().toISOString();
    }

    /**
     * Poll the current run's GAME log and keep only the error segment. The editor log is
     * import/reload traffic and never proves how a run behaved, so it is not read here.
     * A break parks the process before the helper can log, so the break reason is taken
     * from editor_state's game_status.break and injected as its own finding.
     */
    async function checkRuntime(requester) {
        if (!runtimeWatch) return { failures: [] };
        // Only the session that launched the run reads its log; others get a state row.
        if (normalizeOwner(runtimeOwner) !== normalizeOwner(requester)) return { failures: [] };
        let status;
        let breakInfo;
        try {
            const state = await probe.callTool("editor_state", {});
            status = state.value?.game_status?.status;
            breakInfo = state.value?.game_status?.break;
        } catch {
            return { failures: [] };
        }
        const logs = await probe.callTool("logs_read", { source: "game", count: 200 });
        const value = logs.value ?? {};
        // Wire truth: the server names the array "lines"; "entries" is kept as a fallback for
        // a shape change, but an array under the wrong key would silently inject nothing.
        const rows = Array.isArray(value.lines) ? value.lines : (Array.isArray(value.entries) ? value.entries : []);
        const runId = String(value.run_id ?? value.current_run_id ?? "");
        if (runId !== "") runtimeRunId = runId;
        const scope = runtimeRunId === undefined || runtimeRunId === "" ? "game" : "run:" + runtimeRunId;
        const atBreak = status === "break";
        const failures = [];
        const owner = normalizeOwner(runtimeOwner);
        for (const entry of rows) {
            const text = String(entry?.text ?? "");
            if (text === "") continue;
            if (entry?.level !== "error" && !ERROR_LINE.test(text)) continue;
            // Pause chatter around a break belongs to the break finding, not the error list.
            if (atBreak && /breakpoint/i.test(text)) continue;
            failures.push({
                key: "runtime:" + sha1(scope + "\n" + text),
                path: scope,
                line: 1,
                message: text.length > 200 ? text.slice(0, 200) + "…" : text,
                signature: sha1(scope + "\n" + text),
                owner,
            });
            if (failures.length >= MAX_RUNTIME_LINES * 5) break;
        }
        if (atBreak) {
            const reason = String(breakInfo?.reason ?? "game parked in a remote-debugger break");
            failures.push({
                key: "break:" + sha1(scope + "\n" + reason),
                path: scope,
                line: 1,
                message: "breakpoint: " + (reason.length > 200 ? reason.slice(0, 200) + "…" : reason),
                signature: sha1(scope + "\n" + reason),
                owner,
            });
        }
        stats.runtimePolls += 1;
        stats.runtimeFailures = failures.length;
        if (status === "stopped") runtimeWatch = false;
        return { failures, status };
    }


    /** One compact notice for the runtime half; the break case reads first when present. */
    function runtimeText(failures) {
        const list = Array.isArray(failures) ? failures : [];
        const breaks = list.filter((f) => String(f?.key ?? "").startsWith("break:"));
        const errors = list.filter((f) => !String(f?.key ?? "").startsWith("break:"));
        const out = [];
        if (breaks.length > 0) {
            out.push("[godot_check] the game is parked in a debugger break and will not resume on its own:");
            out.push(...breaks.slice(0, 2).map((f) => f.message));
        }
        if (errors.length > 0) {
            out.push("[godot_check] " + errors.length + " runtime error line(s) in this run's game log (non-breakpoint):");
            out.push(...errors.slice(0, MAX_RUNTIME_LINES).map((f) => f.path + ": " + f.message));
            if (errors.length > MAX_RUNTIME_LINES) out.push("(+ " + (errors.length - MAX_RUNTIME_LINES) + " more)");
            out.push("Fix the earliest root cause first; read logs_read(source=\"game\", since_run_id=...) only if this is not enough.");
        }
        if (breaks.length > 0) out.push("Stop with project_manage(op=\"stop\"), fix the error, then relaunch.");
        return out.join("\n");
    }

    /**
     * Failures owned by another session, as read-only state rows. Derived from the dirty map
     * without checking those files, so one session's request never consumes another's work.
     * The key carries the requester, so the same state reaches two sessions independently.
     */
    function foreignDigest(requester) {
        const me = normalizeOwner(requester);
        const groups = new Map();
        const cutoff = Date.now() - RECENT_TTL_MS;
        for (const [path, entry] of recent.entries()) {
            const who = normalizeOwner(entry?.owner);
            if (who === me || who === "manual") continue;
            if (!(entry?.at >= cutoff)) {
                recent.delete(path);
                continue;
            }
            if (!groups.has(who)) groups.set(who, []);
            groups.get(who).push(path);
        }
        const rows = [];
        for (const [owner, paths] of groups) {
            const signature = sha1(owner + "\n" + [...paths].sort().join("\n"));
            rows.push({
                key: "digest@" + me + ":" + owner + ":" + signature,
                path: paths[0],
                paths,
                line: 0,
                owner,
                signature,
                digest: true,
            });
        }
        return rows;
    }

    /** One read-only row for a game run another session owns and this session is not watching. */
    function foreignRuntime(requester) {
        if (!runtimeWatch) return [];
        const me = normalizeOwner(requester);
        const who = normalizeOwner(runtimeOwner);
        if (who === me) return [];
        return [{
            key: "digest@" + me + ":run:" + sha1(who + (runtimeRunId ?? "")),
            path: "run:" + (runtimeRunId ?? ""),
            paths: ["a game run"],
            line: 0,
            owner: who,
            signature: sha1("run:" + who + (runtimeRunId ?? "")),
            digest: true,
            running: true,
        }];
    }

    /**
     * Read-only digest: names the owning session and the affected paths so a worker can
     * re-orient after a parallel change, with no error text and no fix instruction. Fixing
     * outside the assignment is the owner's job; a full notice here would invite it.
     */
    function digestText(failures) {
        const out = ["[godot_check] workspace state outside your assignment (read-only; the owner fixes it):"];
        for (const failure of failures ?? []) {
            const paths = Array.isArray(failure?.paths) ? failure.paths : [failure?.path];
            const shown = paths.slice(0, 3).map(String).join(", ");
            const more = paths.length > 3 ? " (+" + (paths.length - 3) + ")" : "";
            const state = failure?.running === true ? " is running" : " changed since your last request";
            out.push("- " + normalizeOwner(failure?.owner) + ": " + shown + more + state);
        }
        out.push("Re-read your own scope before your next write; do not edit files you were not given.");
        return out.join("\n");
    }

    function readStats() {
        return { ...stats, dirty: dirty.size, dirtyPaths: [...dirty.keys()], events: events.slice(-MAX_EVENTS) };
    }

    function takePending() {
        if (pending.length === 0) return [];
        return pending.splice(0, pending.length);
    }

    function noticeText(failures) {
        // Injected text is English by rule: it is a runtime note read next to the system
        // prompt and tool descriptions, and mixing languages breaks that register.
        // Two different findings share this channel: parse errors (fix the code) and
        // infrastructure failures (the editor cannot answer right now). Never call the
        // latter a parse error — the label changes what the model does next.
        const parse = failures.filter((f) => f.line > 0);
        const infra = failures.filter((f) => f.line <= 0);
        const out = [];
        if (parse.length > 0) {
            out.push("[godot_check] " + parse.length + " script parse error(s) (disk truth, editor parser):");
            out.push(...parse.slice(0, MAX_NOTICE_LINES).map((f) => f.path + ":" + f.line + ": " + f.message));
            if (parse.length > MAX_NOTICE_LINES) out.push("(+ " + (parse.length - MAX_NOTICE_LINES) + " more)");
            out.push("Fix these before continuing; the check turns green after the fix and will not repeat.");
        }
        if (infra.length > 0) {
            out.push("[godot_check] " + infra.length + " check(s) could not run (editor unavailable):");
            out.push(...infra.slice(0, 2).map((f) => f.path + ": " + f.message));
            out.push("This is a check-channel problem, not a script error; it retries automatically.");
        }
        return out.join("\n");
    }

    function renderCheck(value) {
        const lines = [];
        if (value?.verdict === "pass") lines.push("RESULT godot_check: pass checked=" + (value.checked ?? 0));
        else {
            lines.push("RESULT godot_check: fail checked=" + (value.checked ?? 0) + " errors=" + (value.failures?.length ?? 0));
            for (const failure of value?.failures ?? []) lines.push(failure.path + ":" + failure.line + ": " + failure.message);
        }
        return [{ type: "text", text: lines.join("\n") }];
    }

    function tool() {
        return {
            name: AUTOTEST_TOOL_NAME,
            description:
                "Check GDScript parse diagnostics against disk truth through the live Godot editor. Changed files are re-read and written back through the editor file system, which registers new classes and returns that file's parse diagnostics; unchanged passing files are skipped by content hash. Use after editing scripts when you need an explicit verdict; the automatic path already runs before each request and only speaks when something fails.",
            parameters: {
                type: "object",
                additionalProperties: false,
                properties: {
                    paths: { type: "array", items: { type: "string" }, description: "project-relative or absolute .gd paths; omit to check everything touched since the last check" },
                },
            },
            output: { schema: { type: "object" }, render: (_args, value) => renderCheck(value) },
            async execute(args) {
                const requested = Array.isArray(args?.paths) ? args.paths : [];
                const result = await check(requested);
                if (result.failures.length === 0) return { checked: result.checked, failures: [], verdict: "pass" };
                return { checked: result.checked, failures: result.failures, verdict: "fail" };
            },
        };
    }

    return { note, check, checkRuntime, runtimeText, digestText, foreignDigest, foreignRuntime, hasDirty, takePending, noticeText, tool, noteCleared, selectNotices, recordNotice, readStats };
}
