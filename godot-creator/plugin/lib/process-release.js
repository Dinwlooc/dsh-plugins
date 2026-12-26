/**
 * Release orphaned godot-ai MCP process chains (Windows/POSIX).
 *
 * DSH's stdio MCP client kills only its direct child on Windows, so the
 * `pythonw wrapper -> uvx -> uv -> pythonw -m godot_ai` chain can outlive it.
 * This helper identifies godot-ai processes that are no longer backed by an
 * editor: chains whose root parent has exited, or whose parent is alive while
 * the Godot editor has closed. Those are released; chains with a live parent and
 * a running editor (the active MCP connection) are left untouched. Listing/killing
 * are injectable for fixtures.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const GODOT_AI_COMMAND = /(?:^|\s)-m\s+godot_ai\b|(?:^|\s)godot-ai\s+attach\b|godot-ai==/iu;
const GODOT_EDITOR_NAME = /^godot(?:[_.\s-]|$)/iu;

/** Whether a listed process is a running Godot editor (not the MCP server or game). */
function isGodotEditorProcess(entry) {
    const name = String(entry?.name ?? "");
    if (!GODOT_EDITOR_NAME.test(name)) return false;
    const commandLine = String(entry?.commandLine ?? "");
    if (GODOT_AI_COMMAND.test(commandLine)) return false;
    // The editor process runs --editor; a game run (no editor) is not an editor session.
    return /(?:^|\s)--editor\b/iu.test(commandLine);
}

/** True when any listed process is a live Godot editor. */
export function detectGodotEditorAlive(processes) {
    return Array.isArray(processes) && processes.some(isGodotEditorProcess);
}

function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}

function parseProcessJson(stdout) {
    const text = String(stdout ?? "").trim();
    if (text === "") return [];
    const parsed = JSON.parse(text);
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    return rows
        .map((row) => ({
            pid: Number(row?.ProcessId),
            ppid: Number(row?.ParentProcessId),
            name: String(row?.Name ?? ""),
            commandLine: String(row?.CommandLine ?? ""),
        }))
        .filter((entry) => Number.isInteger(entry.pid) && entry.pid > 0);
}

/** Enumerate processes with pid, ppid, name and command line. */
export async function defaultListProcesses() {
    try {
        if (process.platform === "win32") {
            const script = "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $ErrorActionPreference='SilentlyContinue'; Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress -Depth 3";
            const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { timeout: 12000, windowsHide: true });
            return { supported: true, processes: parseProcessJson(stdout) };
        }
        if (process.platform === "linux" || process.platform === "darwin") {
            const { stdout } = await execFileAsync("ps", ["-ax", "-o", "pid=,ppid=,args="], { timeout: 8000 });
            const processes = String(stdout)
                .split(/\r?\n/u)
                .map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/u.exec(line))
                .filter((match) => match !== null)
                .map((match) => ({ pid: Number(match[1]), ppid: Number(match[2]), name: "", commandLine: match[3] }))
                .filter((entry) => Number.isInteger(entry.pid) && entry.pid > 0);
            return { supported: true, processes };
        }
        return { supported: false, processes: [], error: `unsupported platform: ${process.platform}` };
    } catch (error) {
        return { supported: false, processes: [], error: errorMessage(error) };
    }
}

/** Group godot-ai processes into chains and decide whether each chain is orphaned. */
export function analyzeGodotAiChains(processes, options = {}) {
    const selfPid = Number.isInteger(options.selfPid) ? options.selfPid : process.pid;
    const list = Array.isArray(processes) ? processes.filter((entry) => Number.isInteger(entry?.pid) && entry.pid > 0) : [];
    const byPid = new Map(list.map((entry) => [entry.pid, entry]));
    const protectedPids = new Set([selfPid]);
    let cursor = byPid.get(selfPid);
    for (let depth = 0; cursor !== undefined && depth < 64; depth += 1) {
        const ppid = Number(cursor.ppid);
        if (!Number.isInteger(ppid) || ppid <= 0 || protectedPids.has(ppid)) break;
        protectedPids.add(ppid);
        cursor = byPid.get(ppid);
    }
    const editorAlive = typeof options.editorAlive === "boolean" ? options.editorAlive : detectGodotEditorAlive(list);
    const candidates = list.filter((entry) => !protectedPids.has(entry.pid) && GODOT_AI_COMMAND.test(String(entry.commandLine ?? "")));
    const candidateByPid = new Map(candidates.map((entry) => [entry.pid, entry]));
    const chains = [];
    const seen = new Set();
    for (const entry of candidates) {
        if (seen.has(entry.pid)) continue;
        let root = entry;
        const walked = new Set([entry.pid]);
        let cyclic = false;
        for (let depth = 0; depth < 64 && candidateByPid.has(Number(root.ppid)); depth += 1) {
            const ppid = Number(root.ppid);
            if (walked.has(ppid)) { cyclic = true; break; }
            walked.add(ppid);
            root = candidateByPid.get(ppid);
        }
        const pids = [];
        const queue = [root.pid];
        const visited = new Set();
        while (queue.length > 0) {
            const pid = queue.shift();
            if (visited.has(pid)) continue;
            visited.add(pid);
            pids.push(pid);
            for (const child of candidates) {
                if (Number(child.ppid) === pid && !visited.has(child.pid)) queue.push(child.pid);
            }
        }
        for (const pid of pids) seen.add(pid);
        const parentPid = Number(root.ppid);
        const parentAlive = Number.isInteger(parentPid) && parentPid > 0 && byPid.has(parentPid);
        chains.push({
            rootPid: root.pid,
            pids,
            orphaned: !cyclic && (!parentAlive || !editorAlive),
            reason: cyclic ? "cycle" : !parentAlive ? "parent-exited" : !editorAlive ? "editor-closed" : "parent-alive",
        });
    }
    const orphanedPids = chains.filter((chain) => chain.orphaned).flatMap((chain) => chain.pids);
    const activePids = chains.filter((chain) => !chain.orphaned).flatMap((chain) => chain.pids);
    return {
        candidates: candidates.map((entry) => ({ pid: entry.pid, ppid: Number(entry.ppid), name: entry.name, commandLine: entry.commandLine })),
        editorAlive,
        chains,
        orphanedPids,
        activePids,
    };
}

/** Terminate orphaned godot-ai chains and re-list to verify what remains. */
export async function releaseOrphanGodotAiProcesses(options = {}) {
    const listProcesses = options.listProcesses ?? defaultListProcesses;
    const killProcess = options.killProcess ?? ((pid) => process.kill(pid, "SIGTERM"));
    const wait = options.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    const selfPid = options.selfPid ?? process.pid;
    const analyzeOptions = { selfPid, ...(typeof options.editorAlive === "boolean" ? { editorAlive: options.editorAlive } : {}) };
    let listed;
    try {
        listed = await listProcesses();
    } catch (error) {
        return { ok: false, supported: false, error: errorMessage(error), released: [], failed: [], active: [], remaining: [], chains: [] };
    }
    if (listed === null || typeof listed !== "object" || listed.supported !== true) {
        return { ok: false, supported: false, error: listed?.error ?? "process listing unsupported", released: [], failed: [], active: [], remaining: [], chains: [] };
    }
    const analysis = analyzeGodotAiChains(listed.processes ?? [], analyzeOptions);
    const released = [];
    const failed = [];
    for (const chain of analysis.chains.filter((entry) => entry.orphaned)) {
        for (const pid of [...chain.pids].reverse()) {
            try {
                await killProcess(pid);
                released.push(pid);
            } catch (error) {
                if (error?.code !== "ESRCH") failed.push({ pid, error: errorMessage(error) });
            }
        }
    }
    if (released.length > 0) await wait(150);
    let after = null;
    try {
        after = await listProcesses();
    } catch {
        after = null;
    }
    const remaining = after?.supported === true ? analyzeGodotAiChains(after.processes ?? [], analyzeOptions).orphanedPids : [];
    return {
        ok: failed.length === 0,
        supported: true,
        released,
        failed,
        active: analysis.activePids,
        chains: analysis.chains,
        remaining,
        verified: after?.supported === true,
        ...(failed.length > 0 ? { error: `${failed.length} process(es) could not be released` } : {}),
    };
}
