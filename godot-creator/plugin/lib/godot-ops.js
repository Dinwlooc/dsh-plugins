/**
 * godot_launch / godot_troubleshoot — start the Godot editor and recover a broken
 * editor-MCP channel, or report missing dependencies.
 *
 * Both tools resolve the executable through godot-exe.js (env → plugin config →
 * workspace .dsh/godot/config.json → filesystem scan for the newest install).
 * godot_launch refuses to open the project with an older executable unless
 * force=true; it starts that older editor without a project path so it stays on
 * the editor start screen instead of touching a newer project.
 */
import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, readdir, realpath, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { resolveGodotExe, scanGodotExecutables, defaultScanRoots, parseGodotVersion, compareGodotVersions } from "./godot-exe.js";
import { resolveRoot } from "./godot-files.js";

export const GODOT_LAUNCH_TOOL_NAME = "godot_launch";
export const GODOT_TROUBLESHOOT_TOOL_NAME = "godot_troubleshoot";

const TROUBLESHOOT_DEFAULTS = Object.freeze({
    dshHome: process.env.DSH_HOME ?? join(homedir(), ".dsh"),
    serverName: "godot-ai",
});

export const LAUNCH_DEFAULTS = Object.freeze({
    launchVerifyMs: 1500,
});

export const EDITOR_DEFAULTS = Object.freeze({
    editorStartupGraceMs: 15000,
});

export const TOOL_SURFACE_DEFAULTS = Object.freeze({
    toolSurfaceConfigureTimeoutMs: 90000,
});

const execFileAsync = promisify(execFile);

/** Detect real Godot editor processes, independently of the MCP session list. */
async function defaultDetectEditorProcesses() {
    try {
        if (process.platform === "win32") {
            const script = "$ErrorActionPreference='SilentlyContinue'; Get-Process -Name 'Godot*' | Where-Object { $_.MainWindowTitle -like '*Godot Engine*' } | ForEach-Object { \"$($_.Id)|$($_.ProcessName)|$($_.MainWindowTitle)|$($_.StartTime.ToString('o'))\" }";
            const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { timeout: 8000, windowsHide: true });
            const processes = String(stdout)
                .split(/\r?\n/u)
                .map((line) => line.trim())
                .filter((line) => line !== "")
                .map((line) => {
                    const parts = line.split("|");
                    const startedRaw = parts.length >= 4 ? parts.pop() : undefined;
                    const [pid, name, ...title] = parts;
                    const startedAt = startedRaw === undefined ? undefined : Date.parse(startedRaw);
                    return {
                        pid: Number(pid),
                        name,
                        title: title.join("|"),
                        ...(Number.isFinite(startedAt) ? { startedAt } : {}),
                    };
                })
                .filter((entry) => Number.isInteger(entry.pid) && entry.pid > 0);
            return { supported: true, processes };
        }
        const { stdout } = await execFileAsync("ps", ["-ax", "-o", "pid=,etimes=,args="], { timeout: 8000 });
        const nowMs = Date.now();
        const processes = String(stdout)
            .split(/\r?\n/u)
            .map((line) => line.trim())
            .filter((line) => /godot/iu.test(line) && /--editor\b/u.test(line))
            .map((line) => {
                const match = /^(\d+)\s+(\d+)\s+(.*)$/u.exec(line);
                if (match === null) return undefined;
                const elapsedSeconds = Number(match[2]);
                return {
                    pid: Number(match[1]),
                    commandLine: match[3],
                    ...(Number.isFinite(elapsedSeconds) ? { startedAt: nowMs - elapsedSeconds * 1000 } : {}),
                };
            })
            .filter((entry) => entry !== undefined);
        return { supported: true, processes };
    } catch (error) {
        return { supported: false, processes: [], error: errorMessage(error) };
    }
}

/** Workspace root: explicit config first, then walk up from this linked module to .dsh, then cwd. */
function resolveWorkspaceRoot(cfg) {
    const configured = typeof cfg?.workspaceRoot === "string" ? cfg.workspaceRoot.trim() : "";
    if (configured !== "") return configured;
    let dir = dirname(fileURLToPath(import.meta.url));
    for (let depth = 0; depth < 6; depth += 1) {
        if (existsSync(join(dir, ".dsh"))) return dir;
        const parent = dirname(dir);
        if (parent === dir) break;
        dir = parent;
    }
    return process.cwd();
}

function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}

/**
 * Resolve the Godot project root for the launch/troubleshoot tools.
 * Tries the shared resolver first (active editor session, then project.godot above cwd);
 * when the editor is closed and the DSH process runs in a workspace root whose Godot
 * project lives in a direct child directory (e.g. <workspace>/project/project.godot),
 * falls back to the first ancestor or direct child that contains project.godot.
 */
export async function resolveGodotProjectRoot(probe, resolveRootImpl, workspaceRoot) {
    try {
        return await resolveRootImpl(probe);
    } catch {
        /* fall through to directory probes */
    }
    const hasProject = async (dir) => {
        try {
            await stat(join(dir, "project.godot"));
            return true;
        } catch {
            return false;
        }
    };
    const bases = [];
    let dir = process.cwd();
    for (;;) {
        bases.push(dir);
        const parent = dirname(dir);
        if (parent === dir) break;
        dir = parent;
    }
    const workspaceBases = [];
    if (typeof workspaceRoot === "string" && workspaceRoot !== "") {
        let candidate = workspaceRoot;
        for (let i = 0; i < 3; i += 1) {
            if (!workspaceBases.includes(candidate)) workspaceBases.push(candidate);
            const parent = dirname(candidate);
            if (parent === candidate) break;
            candidate = parent;
        }
    }
    const ordered = [...workspaceBases, ...bases];
    for (const base of ordered) {
        if (await hasProject(base)) return await realpath(base);
    }
    const childBases = [...new Set([...workspaceBases.slice(0, 1), ...bases.slice(0, 2)])];
    for (const base of childBases) {
        let entries = [];
        try {
            entries = await readdir(base, { withFileTypes: true });
        } catch {
            continue;
        }
        for (const entry of entries) {
            if (!entry.isDirectory()) continue;
            const candidate = join(base, entry.name);
            if (await hasProject(candidate)) return await realpath(candidate);
        }
    }
    throw new Error("cannot resolve the Godot project root (no editor session, no project.godot above cwd, workspace root, or in a direct child directory)");
}

function resolveForRoot(root, cfg, scanRootsArg, scanImpl) {
    const effectiveRoot = root === undefined ? resolveWorkspaceRoot(cfg) : root;
    const parentRoots = [effectiveRoot, dirname(effectiveRoot)];
    const scanRoots = defaultScanRoots(parentRoots, scanRootsArg ?? cfg.godotScanRoots);
    const scanned = scanImpl({ roots: scanRoots });
    const resolved = resolveGodotExe({
        roots: parentRoots,
        configured: { exe: cfg.godotExe, console: cfg.godotExeConsole },
        scanRoots,
        scanned,
    });
    return { scanRoots, scanned, resolved };
}

function versionInfo(resolved, scanned) {
    const selected = resolved.editor === undefined ? undefined : parseGodotVersion(resolved.editor);
    const latestCandidate = scanned[0];
    const latest = latestCandidate === undefined ? undefined : parseGodotVersion(latestCandidate.editor);
    const stale = selected !== undefined && latest !== undefined && compareGodotVersions(selected, latest) < 0;
    return { selected, latest, stale, latestCandidate };
}

/**
 * Core launch implementation shared by godot_launch and godot_troubleshoot.
 * @returns {Promise<object>}
 */
export async function launchGodotCore(args, ctx) {
    const { root, resolved, scanned, spawnImpl } = ctx;
    if (resolved.editor === undefined) {
        return {
            launched: false,
            error: "no Godot executable resolved: configure godotExe, set GODOT_EXE, write .dsh/godot/config.json, or point godotScanRoots at the Godot install folder",
            source: resolved.source,
        };
    }
    const { selected, latest, stale, latestCandidate } = versionInfo(resolved, scanned);
    const forced = args.force === true;
    const openProject = forced || !stale;
    const argv = openProject ? ["--editor", "--path", root] : [];
    const configuredVerify = Number(ctx.verifyMs);
    const verifyMs = Number.isFinite(configuredVerify) && configuredVerify >= 0 ? configuredVerify : LAUNCH_DEFAULTS.launchVerifyMs;
    let child;
    try {
        child = spawnImpl(resolved.editor, argv, { detached: true, stdio: "ignore", windowsHide: false });
        if (child !== null && typeof child === "object" && typeof child.unref === "function") child.unref();
    } catch (error) {
        return { launched: false, error: `failed to spawn Godot: ${errorMessage(error)}`, editor: resolved.editor, source: resolved.source };
    }
    const result = {
        launched: true,
        pid: typeof child?.pid === "number" ? child.pid : null,
        editor: resolved.editor,
        console: resolved.console ?? resolved.editor,
        source: resolved.source,
        version: selected?.label ?? null,
        latest: latest?.label ?? latestCandidate?.version ?? null,
        stale,
        openedProject: openProject,
        forced,
        projectRoot: root,
        args: argv,
        ...(stale && !forced
            ? { hint: `${selected?.label ?? "the configured Godot"} is older than the newest installed Godot (${latest?.label ?? latestCandidate?.version}); launched without a project so it stays at the editor start screen. Pass force=true to open the project with it.` }
            : {}),
    };
    if (typeof child?.once !== "function" || verifyMs <= 0) return { ...result, verified: false };
    const outcome = await new Promise((resolve) => {
        let settled = false;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(value);
        };
        const timer = setTimeout(() => finish({ exited: false }), verifyMs);
        child.once("exit", (code, signal) => finish({ exited: true, code, signal }));
        child.once("error", (error) => finish({ exited: true, error }));
    });
    if (outcome.exited) {
        const detail = outcome.error !== undefined
            ? `failed to start Godot: ${errorMessage(outcome.error)}`
            : `Godot exited immediately after launch (code=${outcome.code ?? "null"}, signal=${outcome.signal ?? "null"}); startup may be blocked by an environment process such as anti-cheat or security software`;
        return {
            launched: false,
            error: detail,
            pid: result.pid,
            editor: resolved.editor,
            source: resolved.source,
            verified: true,
            exitCode: outcome.code ?? null,
            signal: outcome.signal ?? null,
        };
    }
    return { ...result, verified: true };
}

function renderLaunch(value) {
    const lines = [];
    if (value.launched === true) {
        lines.push(`launched pid=${value.pid ?? "?"} editor=${value.editor} version=${value.version ?? "?"} source=${value.source}`);
        lines.push(`opened_project=${value.openedProject === true} stale=${value.stale === true} forced=${value.forced === true} args=${JSON.stringify(value.args ?? [])}`);
        if (value.hint !== undefined) lines.push(value.hint);
        lines.push(`RESULT ${GODOT_LAUNCH_TOOL_NAME}: launched=true opened_project=${value.openedProject === true} stale=${value.stale === true}`);
    } else {
        lines.push(value.error ?? "launch failed");
        lines.push(`RESULT ${GODOT_LAUNCH_TOOL_NAME}: launched=false source=${value.source ?? "unresolved"}`);
    }
    return [{ type: "text", text: lines.join("\n") }];
}

export function createGodotLaunchTool(probe, options = {}) {
    const cfg = options.config ?? {};
    const spawnImpl = options.spawn ?? spawn;
    const scanImpl = options.scan ?? scanGodotExecutables;
    const resolveRootImpl = options.resolveRoot ?? resolveRoot;
    return {
        name: GODOT_LAUNCH_TOOL_NAME,
        description:
            "Launch the Godot editor for the current project. Uses the configured executable (GODOT_EXE / plugin godotExe / .dsh/godot/config.json), and scans the filesystem for the newest Godot install when nothing is configured. If the chosen executable is older than the newest installed Godot, it is started without the project so it stays on the editor start screen; pass force=true to open the project anyway.",
        parameters: {
            type: "object",
            additionalProperties: false,
            properties: {
                force: { type: "boolean", description: "Open the project even when the resolved executable is older than the newest installed Godot" },
            },
        },
        output: { schema: { type: "object" }, render: (_args, value) => renderLaunch(value) },
        async execute(args) {
            const root = await resolveGodotProjectRoot(probe, resolveRootImpl, resolveWorkspaceRoot(cfg));
            const { scanned, resolved } = resolveForRoot(root, cfg, undefined, scanImpl);
            return launchGodotCore(args ?? {}, { root, resolved, scanned, spawnImpl, verifyMs: cfg.launchVerifyMs });
        },
    };
}

function isGodotAiPluginEntry(value) {
    return /addons\/[^"\n]*godot[^"\n]*ai[^"\n]*plugin\.cfg/iu.test(value);
}

function isGodotAiAddonName(name) {
    return /^godot[-_]?ai$/iu.test(name) || /godot[-_]?ai/iu.test(name);
}

function editorPluginEntries(text) {
    const lines = text.split(/\r?\n/u);
    const start = lines.findIndex((line) => line.trim() === "[editor_plugins]");
    if (start < 0) return [];
    let end = lines.length;
    for (let i = start + 1; i < lines.length; i += 1) {
        if (/^\s*\[[^\]]+\]\s*$/u.test(lines[i])) {
            end = i;
            break;
        }
    }
    const block = lines.slice(start + 1, end).join("\n");
    const enabled = /enabled\s*=\s*PackedStringArray\(([^)]*)\)/u.exec(block);
    if (enabled === null) return [];
    return [...enabled[1].matchAll(/"([^"]*)"/gu)].map((match) => match[1]);
}

async function findInstalledAddon(root, readFileImpl, readdirImpl) {
    let entries = [];
    try {
        entries = await readdirImpl(join(root, "addons"), { withFileTypes: true });
    } catch {
        return undefined;
    }
    for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const rel = `addons/${entry.name}/plugin.cfg`;
        let cfgText;
        try {
            cfgText = await readFileImpl(join(root, rel), "utf8");
        } catch {
            continue;
        }
        if (isGodotAiAddonName(entry.name) || /name\s*=\s*"Godot AI"/iu.test(cfgText)) return rel;
    }
    return undefined;
}

async function detectAddon(root, readFileImpl, readdirImpl = readdir) {
    if (root === undefined) return { present: false, enabled: false, detail: "project root unresolved" };
    let text;
    try {
        text = await readFileImpl(join(root, "project.godot"), "utf8");
    } catch {
        return { present: false, enabled: false, detail: "project.godot unreadable" };
    }
    const enabledEntry = editorPluginEntries(text).find(isGodotAiPluginEntry);
    let enabledPluginExists = false;
    if (enabledEntry !== undefined) {
        try {
            await readFileImpl(join(root, enabledEntry.replace(/^res:\/\//u, "")), "utf8");
            enabledPluginExists = true;
        } catch {
            enabledPluginExists = false;
        }
    }
    const installedRel = await findInstalledAddon(root, readFileImpl, readdirImpl);
    const present = installedRel !== undefined || enabledPluginExists;
    const enabled = enabledEntry !== undefined && enabledPluginExists;
    let detail;
    if (enabled) detail = `enabled in project.godot [editor_plugins]: ${enabledEntry}`;
    else if (enabledEntry !== undefined) detail = `project.godot enables ${enabledEntry} but plugin.cfg is missing on disk`;
    else if (installedRel !== undefined) detail = `Godot AI addon installed at res://${installedRel} but disabled (absent from project.godot [editor_plugins] enabled)`;
    else detail = "no Godot AI addon enabled in project.godot [editor_plugins] and none found under addons/";
    return { present, enabled, installedRel, enabledEntry, detail };
}

function enablePluginInProjectText(text, entry) {
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const lines = text.split(/\r?\n/u);
    const quoted = `"${entry}"`;
    const start = lines.findIndex((line) => line.trim() === "[editor_plugins]");
    if (start < 0) {
        const base = text.endsWith("\n") ? text : text + eol;
        return base + eol + "[editor_plugins]" + eol + eol + `enabled=PackedStringArray(${quoted})` + eol;
    }
    let end = lines.length;
    for (let i = start + 1; i < lines.length; i += 1) {
        if (/^\s*\[[^\]]+\]\s*$/u.test(lines[i])) {
            end = i;
            break;
        }
    }
    let enabledIndex = -1;
    for (let i = start + 1; i < end; i += 1) {
        if (/^\s*enabled\s*=\s*PackedStringArray\(/u.test(lines[i])) {
            enabledIndex = i;
            break;
        }
    }
    if (enabledIndex >= 0) {
        if (!lines[enabledIndex].includes(quoted)) {
            lines[enabledIndex] = lines[enabledIndex].replace(/PackedStringArray\(([^)]*)\)/u, (_all, inner) => {
                const trimmed = inner.trim();
                return `PackedStringArray(${trimmed === "" ? quoted : trimmed + ", " + quoted})`;
            });
        }
    } else {
        lines.splice(end, 0, `enabled=PackedStringArray(${quoted})`);
    }
    return lines.join(eol);
}

function ensureAutoloadInProjectText(text, name, value) {
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const lines = text.split(/\r?\n/u);
    const assignment = `${name}=${JSON.stringify(value)}`;
    const start = lines.findIndex((line) => line.trim() === "[autoload]");
    if (start < 0) {
        const base = text.endsWith("\n") ? text : text + eol;
        return base + eol + "[autoload]" + eol + eol + assignment + eol;
    }
    let end = lines.length;
    for (let i = start + 1; i < lines.length; i += 1) {
        if (/^\s*\[[^\]]+\]\s*$/u.test(lines[i])) {
            end = i;
            break;
        }
    }
    for (let i = start + 1; i < end; i += 1) {
        if (lines[i].startsWith(name + "=")) {
            lines[i] = assignment;
            return lines.join(eol);
        }
    }
    let insertAt = end;
    while (insertAt > start + 1 && lines[insertAt - 1].trim() === "") insertAt -= 1;
    lines.splice(insertAt, 0, assignment);
    return lines.join(eol);
}

async function addonAutoloadEntry(root, installedRel, readFileImpl) {
    if (installedRel === undefined) return undefined;
    let text;
    try {
        text = await readFileImpl(join(root, dirname(installedRel), "plugin.gd"), "utf8");
    } catch {
        return undefined;
    }
    const nameMatch = /GAME_HELPER_AUTOLOAD_NAME\s*:=\s*"([^"]+)"/u.exec(text);
    const pathMatch = /GAME_HELPER_AUTOLOAD_PATH\s*:=\s*"([^"]+)"/u.exec(text);
    if (nameMatch === null || pathMatch === null) return undefined;
    return { name: nameMatch[1], value: "*" + pathMatch[1] };
}

async function repairAddon(root, io) {
    const before = await detectAddon(root, io.readFile, io.readdir);
    if (before.enabled) return { ok: true, changed: false, detail: before.detail };
    if (!before.present) return { ok: false, changed: false, detail: "cannot enable Godot AI addon: no addon found under project/addons; install the addon first" };
    const entry = before.installedRel !== undefined ? `res://${before.installedRel}` : before.enabledEntry;
    if (entry === undefined) return { ok: false, changed: false, detail: "cannot enable Godot AI addon: plugin.cfg path unknown" };
    try {
        const projectPath = join(root, "project.godot");
        const text = await io.readFile(projectPath, "utf8");
        let updated = enablePluginInProjectText(text, entry);
        const autoload = await addonAutoloadEntry(root, before.installedRel, io.readFile);
        if (autoload !== undefined) updated = ensureAutoloadInProjectText(updated, autoload.name, autoload.value);
        await io.writeFile(projectPath, updated, "utf8");
    } catch (error) {
        return { ok: false, changed: false, detail: `failed to update project.godot: ${errorMessage(error)}` };
    }
    const after = await detectAddon(root, io.readFile, io.readdir);
    return { ok: after.enabled, changed: true, detail: after.detail };
}

function lineIndent(line) {
    const match = /^[ \t]*/u.exec(line);
    return match === null ? 0 : match[0].length;
}

function isBlankOrComment(line) {
    return /^\s*(?:#.*)?$/u.test(line);
}

function findPatchEntries(text, entryId) {
    const lines = text.split(/\r?\n/u);
    const found = [];
    for (let i = 0; i < lines.length; i += 1) {
        const match = /^(\s*)-\s+id:\s*["']?([^"'\s#]+)["']?\s*(?:#.*)?$/u.exec(lines[i]);
        if (match === null || match[2] !== entryId) continue;
        const indent = match[1].length;
        let end = i + 1;
        for (let j = i + 1; j < lines.length; j += 1) {
            if (isBlankOrComment(lines[j])) {
                end = j + 1;
                continue;
            }
            if (lineIndent(lines[j]) <= indent) break;
            end = j + 1;
        }
        let nested = false;
        if (indent > 0) {
            for (let j = i - 1; j >= 0; j -= 1) {
                if (isBlankOrComment(lines[j])) continue;
                if (lineIndent(lines[j]) === 0) {
                    nested = /^-\s+insert:\s*(?:#.*)?$/u.test(lines[j]);
                    break;
                }
            }
        }
        found.push({ start: i, end, nested, block: lines.slice(i, end), blockText: lines.slice(i, end).join("\n") });
        i = end - 1;
    }
    return found;
}

function entryHasConfig(blockText) {
    const lines = blockText.split(/\r?\n/u);
    const index = lines.findIndex((line) => /^\s*config:\s*(?:#.*)?$/u.test(line));
    if (index < 0) return false;
    const base = lineIndent(lines[index]);
    return lines.slice(index + 1).some((line) => !isBlankOrComment(line) && lineIndent(line) > base);
}

function entryPort(blockText) {
    const argMatch = /--port[^\d]{1,12}(\d{2,5})/u.exec(blockText);
    if (argMatch !== null) {
        const port = Number(argMatch[1]);
        if (Number.isInteger(port) && port > 0 && port < 65536) return port;
    }
    const urlMatch = /\burl:\s*["']?https?:\/\/[^"'\s]+:(\d{2,5})/u.exec(blockText);
    if (urlMatch !== null) {
        const port = Number(urlMatch[1]);
        if (Number.isInteger(port) && port > 0 && port < 65536) return port;
    }
    return undefined;
}

function injectionResult(state, path, entryId, blockText) {
    const hasConfig = blockText === undefined ? false : entryHasConfig(blockText);
    const port = blockText === undefined ? undefined : entryPort(blockText);
    let detail;
    if (state === "injected") detail = `${entryId} insert row injected in ${path} (port=${port})`;
    else if (state === "plain-row") detail = `${entryId} in ${path} is a plain top-level row (inert in DSH; must be nested under - insert:)`;
    else if (state === "incomplete") detail = `${entryId} in ${path} is nested under insert but has no complete config/port`;
    else detail = `${entryId} not injected: DSH MCP tool surface is not configured (no insert entry found in ${path}); use Godot AI's DeepSeek Harness configuration to write it`;
    return { state, path, entryId, port, hasConfig, ...(blockText === undefined ? {} : { blockText }), detail };
}

/** Directories where uv keeps its cache; config first, then UV_CACHE_DIR and platform default. */
function uvCacheRoots(cfg) {
    const roots = [];
    const configured = cfg?.uvCacheDirs;
    if (Array.isArray(configured)) {
        for (const item of configured) if (typeof item === "string" && item !== "") roots.push(item);
    } else if (typeof configured === "string" && configured.trim() !== "") {
        for (const part of configured.split(/[;\n]/u)) if (part.trim() !== "") roots.push(part.trim());
    }
    const env = process.env;
    if (typeof env.UV_CACHE_DIR === "string" && env.UV_CACHE_DIR !== "") roots.push(env.UV_CACHE_DIR);
    if (process.platform === "win32") {
        if (typeof env.LOCALAPPDATA === "string" && env.LOCALAPPDATA !== "") roots.push(join(env.LOCALAPPDATA, "uv", "cache"));
    } else if (process.platform === "darwin") {
        roots.push(join(homedir(), "Library", "Caches", "uv"));
    } else {
        const xdg = typeof env.XDG_CACHE_HOME === "string" && env.XDG_CACHE_HOME !== "" ? env.XDG_CACHE_HOME : join(homedir(), ".cache");
        roots.push(join(xdg, "uv"));
    }
    return [...new Set(roots)];
}

/** Static facts about a uvx-backed mcp-godot-ai launch configuration. */
function mcpUvLaunchInfo(blockText) {
    const text = String(blockText ?? "");
    const hasUvx = /\buvx(?:\.exe)?\b/iu.test(text) || /--from\s+["']?godot-ai==/u.test(text);
    const offline = /--offline(?:\s|"|'|,|\]|$)/u.test(text);
    const pinMatch = /godot-ai==([0-9A-Za-z][0-9A-Za-z._+-]*)/u.exec(text);
    const onlineResolution = /--(?:index|default-index|find-links)\b/u.test(text);
    return { hasUvx, offline, version: pinMatch === null ? undefined : pinMatch[1], onlineResolution };
}

/** True when the uv cache already contains the exact packaged godot-ai version. */
async function hasCachedGodotAi(version, cfg, io) {
    const target = `godot_ai-${version}.dist-info`;
    for (const root of uvCacheRoots(cfg)) {
        const archive = join(root, "archive-v0");
        let entries;
        try { entries = await io.readdir(archive, { withFileTypes: true }); } catch { continue; }
        for (const entry of entries) {
            if (!entry || entry.isDirectory?.() === false) continue;
            const base = join(archive, String(entry.name));
            for (const candidate of [base, join(base, "Lib", "site-packages")]) {
                try {
                    const names = await io.readdir(candidate);
                    if (Array.isArray(names) && names.includes(target)) return true;
                } catch { /* try next layout */ }
            }
        }
    }
    return false;
}

async function inspectMcpStartupPolicy(cfg, injection, io) {
    if (injection?.state !== "injected" || typeof injection.blockText !== "string") {
        return { applicable: false, ok: true, needsOffline: false, cached: false, detail: "MCP injection row is not available for startup policy inspection" };
    }
    const info = mcpUvLaunchInfo(injection.blockText);
    if (!info.hasUvx) return { applicable: false, ok: true, needsOffline: false, cached: false, detail: "mcp-godot-ai does not launch through uvx" };
    if (info.offline) return { applicable: true, ok: true, needsOffline: false, cached: true, version: info.version, detail: "mcp-godot-ai uvx args already include --offline" };
    if (!info.onlineResolution || info.version === undefined) {
        return { applicable: true, ok: true, needsOffline: false, cached: false, version: info.version, detail: "mcp-godot-ai uvx launch has no pinned online resolution" };
    }
    const cached = await hasCachedGodotAi(info.version, cfg, io);
    if (cached) {
        return { applicable: true, ok: false, needsOffline: true, cached: true, version: info.version, detail: `mcp-godot-ai launches uvx online without --offline (godot-ai==${info.version}); cached package is available — repair adds --offline so startup does not depend on PyPI` };
    }
    return { applicable: true, ok: false, needsOffline: true, cached: false, version: info.version, detail: `mcp-godot-ai launches uvx online without --offline (godot-ai==${info.version}); no cached godot-ai ${info.version} package found — check network/proxy access to PyPI or warm the uv cache` };
}

async function repairMcpOffline(cfg, io, injection) {
    try {
        const text = await io.readFile(injection.path, "utf8");
        const eol = text.includes("\r\n") ? "\r\n" : "\n";
        const lines = text.split(/\r?\n/u);
        const block = findPatchEntries(text, injection.entryId).find((entry) => entry.nested && entryHasConfig(entry.blockText));
        if (block === undefined) return { ok: false, changed: false, detail: "mcp-godot-ai injected block disappeared before offline repair" };
        let changed = false;
        for (let i = block.start; i < block.end; i += 1) {
            if (!/\buvx(?:\.exe)?\b/iu.test(lines[i]) || /--offline\b/u.test(lines[i])) continue;
            const token = /("(?:[^"\\]|\\.)*uvx(?:\.exe)?")(\s*,)/iu;
            if (!token.test(lines[i])) continue;
            lines[i] = lines[i].replace(token, '$1$2 "--offline",');
            changed = true;
            break;
        }
        if (!changed) return { ok: false, changed: false, detail: "could not locate the uvx executable token in mcp-godot-ai args" };
        await io.writeFile(injection.path, lines.join(eol), "utf8");
        return { ok: true, changed: true, detail: `added --offline to mcp-godot-ai uvx args for cached godot-ai==${mcpUvLaunchInfo(injection.blockText).version ?? "?"}; restart DSH to relaunch the MCP server from cache` };
    } catch (error) {
        return { ok: false, changed: false, detail: `failed to add --offline to ${injection.path}: ${errorMessage(error)}` };
    }
}

async function inspectMcpInjection(cfg, io) {
    const dshHome = typeof cfg.dshHome === "string" && cfg.dshHome !== "" ? cfg.dshHome : TROUBLESHOOT_DEFAULTS.dshHome;
    const serverName = typeof cfg.serverName === "string" && cfg.serverName !== "" ? cfg.serverName : TROUBLESHOOT_DEFAULTS.serverName;
    const entryId = `mcp-${serverName}`;
    const homePatch = join(dshHome, "cordis.patch.yml");
    const candidates = [homePatch];
    try {
        const profiles = await io.readdir(join(dshHome, "profiles"), { withFileTypes: true });
        for (const entry of profiles) {
            if (entry.isDirectory()) candidates.push(join(dshHome, "profiles", entry.name, "cordis.patch.yml"));
        }
    } catch {
        /* no profiles directory */
    }
    let fallback;
    for (const path of candidates) {
        let text;
        try {
            text = await io.readFile(path, "utf8");
        } catch {
            continue;
        }
        for (const entry of findPatchEntries(text, entryId)) {
            let state;
            const hasName = /^\s*name:\s*['"]?@deepseek-ai\/dsh-mcp-client['"]?\s*(?:#.*)?$/mu.test(entry.blockText);
            const hasServerName = new RegExp(`^\\s*serverName:\\s*['"]?${serverName.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}['"]?\\s*(?:#.*)?$`, "mu").test(entry.blockText);
            if (!entry.nested) state = "plain-row";
            else if (!entryHasConfig(entry.blockText) || entryPort(entry.blockText) === undefined || !hasName || !hasServerName) state = "incomplete";
            else state = "injected";
            const result = injectionResult(state, path, entryId, entry.blockText);
            if (state === "injected") return result;
            if (fallback === undefined) fallback = result;
        }
    }
    if (fallback !== undefined) return fallback;
    return injectionResult("missing", homePatch, entryId);
}

async function repairMcpInjection(cfg, io, probe) {
    const before = await inspectMcpInjection(cfg, io);
    if (before.state === "injected") return { ok: true, changed: false, detail: before.detail };
    if (before.state === "missing" && probe !== undefined && typeof probe.callTool === "function") {
        const configuredTimeout = Number(cfg.toolSurfaceConfigureTimeoutMs);
        const timeoutMs = Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : TOOL_SURFACE_DEFAULTS.toolSurfaceConfigureTimeoutMs;
        try {
            const result = await probe.callTool("client_manage", { op: "configure", params: { client: "deepseek_harness" } }, { timeoutMs });
            const after = await inspectMcpInjection(cfg, io);
            if (after.state === "injected") return { ok: true, changed: true, detail: `configured tool surface via Godot AI client_manage: ${after.detail}` };
            const summary = JSON.stringify(result?.value ?? result ?? null)?.slice(0, 240);
            return { ok: false, changed: false, detail: `Godot AI client_manage did not produce an injected entry: ${summary}` };
        } catch (error) {
            return { ok: false, changed: false, detail: `mcp-godot-ai is not injected; Godot AI client_manage failed: ${errorMessage(error)} — open the Godot AI dock and write the DeepSeek Harness MCP configuration, then re-run` };
        }
    }
    if (before.state !== "plain-row" || before.hasConfig !== true || before.port === undefined) {
        const detail = before.state === "missing"
            ? "mcp-godot-ai is not injected; open the Godot AI dock and write the DeepSeek Harness MCP configuration, then re-run"
            : `cannot repair injection automatically: ${before.detail}`;
        return { ok: false, changed: false, detail };
    }
    try {
        const text = await io.readFile(before.path, "utf8");
        const eol = text.includes("\r\n") ? "\r\n" : "\n";
        const lines = text.split(/\r?\n/u);
        const block = findPatchEntries(text, before.entryId).find((entry) => !entry.nested);
        if (block === undefined) return { ok: false, changed: false, detail: "plain-row injection block disappeared before repair" };
        const replacement = ["- insert:", ...block.block.map((line) => "    " + line)];
        lines.splice(block.start, block.end - block.start, ...replacement);
        await io.writeFile(before.path, lines.join(eol), "utf8");
    } catch (error) {
        return { ok: false, changed: false, detail: `failed to update ${before.path}: ${errorMessage(error)}` };
    }
    const after = await inspectMcpInjection(cfg, io);
    return { ok: after.state === "injected", changed: true, detail: after.detail };
}

function renderTroubleshoot(value) {
    const lines = [];
    lines.push(`[${GODOT_TROUBLESHOOT_TOOL_NAME}] status=${value.status}`);
    for (const check of value.checks ?? []) lines.push(`${check.ok ? "PASS" : "FAIL"} ${check.id}: ${check.detail}`);
    if (value.missing?.length > 0) lines.push(`missing: ${value.missing.join(", ")}`);
    if (value.scan?.latest !== undefined) lines.push(`scan: latest=${value.scan.latest}${value.scan.stale ? " (configured executable is older)" : ""}`);
    for (const step of value.recovery ?? []) lines.push(`recovery ${step.step}: ${step.ok ? "ok" : "failed"}${step.detail ? " — " + step.detail : ""}`);
    if (value.launch?.launched === true) lines.push(`launched editor pid=${value.launch.pid ?? "?"}; wait for the editor to open, then call godot_troubleshoot again`);
    if (value.launch?.launched === false && value.launch.error !== undefined) lines.push(`launch failed: ${value.launch.error}`);
    lines.push(`RESULT ${GODOT_TROUBLESHOOT_TOOL_NAME}: status=${value.status} editor=${value.editorRunning === true} process=${value.editorProcessRunning === true} starting=${value.editorStarting === true} session=${value.editorSessionActive === true} mcp=${value.mcpConnected === true} exe=${value.exeResolved === true} missing=${value.missing?.length ?? 0}`);
    return [{ type: "text", text: lines.join("\n") }];
}

export function createGodotTroubleshootTool(probe, options = {}) {
    const cfg = options.config ?? {};
    const spawnImpl = options.spawn ?? spawn;
    const scanImpl = options.scan ?? scanGodotExecutables;
    const readFileImpl = options.readFile ?? readFile;
    const readdirImpl = options.readdir ?? readdir;
    const writeFileImpl = options.writeFile ?? writeFile;
    const io = { readFile: readFileImpl, readdir: readdirImpl, writeFile: writeFileImpl };
    const resolveRootImpl = options.resolveRoot ?? resolveRoot;
    return {
        name: GODOT_TROUBLESHOOT_TOOL_NAME,
        description:
            "Diagnose and try to recover the Godot editor MCP channel: reset the held MCP session, refresh the transport capability, rediscover the port, re-probe, and (unless launch=false) start the configured or discovered Godot editor when the channel stays down. Also detects missing dependencies (no Godot executable, Godot AI addon not enabled, missing DSH mcp-godot-ai injection / tool surface), uvx-based mcp-godot-ai launches that resolve online without --offline when the cached package exists (repair adds --offline), distinguishes the real editor process from the MCP session (including editor_starting), repairs the addon configuration and an inserted mcp-godot-ai tool-surface entry (via Godot AI client_manage configure deepseek_harness when the entry is missing), and scans the filesystem for the newest Godot executable.",
        parameters: {
            type: "object",
            additionalProperties: false,
            properties: {
                repair: { type: "boolean", description: "Try recovery steps (default true); false performs diagnosis only" },
                launch: { type: "boolean", description: "Allow launching the Godot editor as a recovery step when the channel is down (default true)" },
                scan_roots: { type: "array", items: { type: "string" }, description: "optional directories to scan for Godot installs instead of the configured/default roots" },
            },
        },
        output: { schema: { type: "object" }, render: (_args, value) => renderTroubleshoot(value) },
        async execute(args) {
            const argv = args ?? {};
            let root;
            try {
                root = await resolveGodotProjectRoot(probe, resolveRootImpl, resolveWorkspaceRoot(cfg));
            } catch {
                root = undefined;
            }
            const { scanRoots, scanned, resolved } = resolveForRoot(root, cfg, Array.isArray(argv.scan_roots) ? argv.scan_roots : undefined, scanImpl);
            const { selected, latest, stale } = versionInfo(resolved, scanned);
            let snapshot;
            try {
                snapshot = await probe.snapshot(false);
            } catch (error) {
                snapshot = { reachable: false, service: { connected: false, mcpConnected: false, portOpen: false, foreign: false }, backend: { reachable: false, error: errorMessage(error) }, editor: { error: errorMessage(error) }, config: {} };
            }
            const recovery = [];
            let mcpConnected = snapshot?.service?.mcpConnected === true;
            let editorSessionActive = snapshot?.editor?.connected === true;
            const initiallyDown = editorSessionActive !== true;
            if (argv.repair !== false && initiallyDown && typeof probe.recover === "function") {
                try {
                    const rec = await probe.recover();
                    for (const step of rec?.steps ?? []) recovery.push(step);
                    if (rec?.snapshot !== undefined) snapshot = rec.snapshot;
                    mcpConnected = snapshot?.service?.mcpConnected === true;
                    editorSessionActive = snapshot?.editor?.connected === true;
                } catch (error) {
                    recovery.push({ step: "recover", ok: false, detail: errorMessage(error) });
                }
            }
            const detectProcesses = options.detectEditorProcess ?? defaultDetectEditorProcesses;
            let editorProcessInfo;
            try {
                const raw = await detectProcesses({ root, resolved, cfg });
                editorProcessInfo = {
                    supported: raw?.supported !== false,
                    processes: Array.isArray(raw?.processes) ? raw.processes : [],
                    ...(typeof raw?.error === "string" ? { error: raw.error } : {}),
                };
            } catch (error) {
                editorProcessInfo = { supported: false, processes: [], error: errorMessage(error) };
            }
            const editorProcessRunning = editorProcessInfo.processes.length > 0;
            const editorRunning = editorSessionActive || editorProcessRunning;
            const processPids = editorProcessInfo.processes.map((entry) => entry.pid).filter((pid) => pid !== undefined);
            const processSummary = editorProcessRunning ? `pids=${processPids.join(",")}` : "none";
            const nowMs = Date.now();
            const processAges = editorProcessInfo.processes
                .map((entry) => (typeof entry.startedAt === "number" && Number.isFinite(entry.startedAt) ? Math.max(0, nowMs - entry.startedAt) : undefined))
                .filter((age) => age !== undefined);
            const editorStartupAgeMs = processAges.length > 0 ? Math.min(...processAges) : undefined;
            const configuredGrace = Number(cfg.editorStartupGraceMs);
            const startupGraceMs = Number.isFinite(configuredGrace) && configuredGrace >= 0 ? configuredGrace : EDITOR_DEFAULTS.editorStartupGraceMs;
            const backendReachable = snapshot?.backend?.reachable === true;
            let addon = await detectAddon(root, readFileImpl, readdirImpl);
            let injection = await inspectMcpInjection(cfg, io);
            let startupPolicy = await inspectMcpStartupPolicy(cfg, injection, io);
            if (argv.repair !== false) {
                if (!addon.enabled && root !== undefined) {
                    if (editorProcessRunning && !editorSessionActive) {
                        recovery.push({
                            step: "repair_addon",
                            ok: false,
                            detail: "Godot editor process is already running without an active MCP session; enable Godot AI in the running editor (Project Settings > Plugins) or restart the editor",
                        });
                    } else {
                        const repaired = await repairAddon(root, io);
                        recovery.push({ step: "repair_addon", ok: repaired.ok, detail: repaired.detail });
                        if (repaired.changed) addon = await detectAddon(root, readFileImpl, readdirImpl);
                    }
                }
                if (injection.state !== "injected") {
                    const repaired = await repairMcpInjection(cfg, io, probe);
                    recovery.push({ step: "repair_mcp_injection", ok: repaired.ok, detail: repaired.detail });
                    if (repaired.changed) {
                        injection = await inspectMcpInjection(cfg, io);
                        startupPolicy = await inspectMcpStartupPolicy(cfg, injection, io);
                    }
                }
                if (!mcpConnected && startupPolicy.needsOffline && startupPolicy.cached && injection.state === "injected") {
                    const repaired = await repairMcpOffline(cfg, io, injection);
                    recovery.push({ step: "repair_mcp_offline", ok: repaired.ok, detail: repaired.detail });
                    if (repaired.changed) {
                        injection = await inspectMcpInjection(cfg, io);
                        startupPolicy = await inspectMcpStartupPolicy(cfg, injection, io);
                    }
                }
            }
            const editorStarting =
                editorProcessRunning &&
                !editorSessionActive &&
                addon.enabled &&
                editorStartupAgeMs !== undefined &&
                editorStartupAgeMs >= 0 &&
                editorStartupAgeMs < startupGraceMs;
            const portSource = snapshot?.config?.portSource;
            const injected = injection.state === "injected";
            const checks = [];
            checks.push({
                id: "godot_executable",
                ok: resolved.editor !== undefined,
                detail: resolved.editor === undefined
                    ? "no executable resolved; set godotExe, GODOT_EXE, .dsh/godot/config.json, or godotScanRoots"
                    : `${selected?.label ?? "unknown"} via ${resolved.source}${stale ? " (older than newest scan " + (latest?.label ?? scanned[0]?.version) + ")" : ""}`,
            });
            checks.push({
                id: "dsh_mcp_config",
                ok: injected,
                detail: injected ? injection.detail : `${injection.detail}${portSource === "config" ? " (plugin port pin does not replace host injection)" : ""}`,
            });
            if (startupPolicy.applicable) {
                checks.push({
                    id: "mcp_startup",
                    ok: startupPolicy.ok || mcpConnected,
                    detail: mcpConnected && startupPolicy.needsOffline ? `${startupPolicy.detail} (current MCP channel is up)` : startupPolicy.detail,
                });
            }
            checks.push({
                id: "godot_ai_addon",
                ok: addon.enabled,
                detail: addon.enabled ? addon.detail : `${addon.detail}${backendReachable || mcpConnected ? " (MCP service answered, which does not prove the addon is enabled)" : ""}`,
            });
            checks.push({
                id: "mcp_channel",
                ok: mcpConnected,
                detail: mcpConnected
                    ? editorSessionActive
                        ? "MCP session probe answered"
                        : editorStarting
                            ? `MCP service answered but editor process is still starting (age=${Math.round(editorStartupAgeMs)}ms < grace=${startupGraceMs}ms); waiting for the Godot AI addon and MCP session to initialize`
                            : editorProcessRunning
                                ? "MCP service answered but no editor session is active (editor process running without the Godot AI session)"
                                : "MCP service answered but no editor session is active"
                    : snapshot?.editor?.error ?? "MCP probe did not answer",
            });
            const sessionCount = Array.isArray(snapshot?.editor?.sessions) ? snapshot.editor.sessions.length : 0;
            let editorDetail;
            if (editorProcessRunning && editorSessionActive) editorDetail = `editor process running (${processSummary}) and MCP session active (count=${sessionCount})`;
            else if (editorStarting) editorDetail = `editor process is starting (${processSummary}, age=${Math.round(editorStartupAgeMs)}ms < grace=${startupGraceMs}ms); waiting for Godot AI addon and MCP session to initialize`;
            else if (editorProcessRunning) {
                editorDetail = addon.enabled
                    ? `editor process running (${processSummary}) but MCP session is not active (Godot AI addon enabled in project.godot; still loading or failed to initialize)`
                    : `editor process running (${processSummary}) but MCP session is not active (Godot AI addon disabled)`;
            }
            else if (editorSessionActive) editorDetail = `MCP session active (count=${sessionCount}); no editor process detected`;
            else if (!editorProcessInfo.supported) editorDetail = `Godot editor process state unknown (${editorProcessInfo.error ?? "process detection unsupported"}); no active MCP session`;
            else editorDetail = "Godot editor is not running (no editor process and no active MCP session)";
            checks.push({ id: "editor_running", ok: editorRunning, detail: editorDetail });
            if (snapshot?.service?.foreign === true) {
                checks.push({ id: "port_available", ok: false, detail: `port ${snapshot?.config?.port ?? "?"} is occupied by a foreign process` });
            }
            let launched;
            if (
                initiallyDown &&
                !editorSessionActive &&
                !editorProcessRunning &&
                editorProcessInfo.supported &&
                argv.launch !== false &&
                resolved.editor !== undefined &&
                root !== undefined &&
                snapshot?.service?.foreign !== true
            ) {
                launched = await launchGodotCore({ force: false }, { root, resolved, scanned, spawnImpl, verifyMs: cfg.launchVerifyMs });
                recovery.push({
                    step: "launch_editor",
                    ok: launched.launched === true,
                    detail: launched.launched === true ? `pid=${launched.pid ?? "?"}` : launched.error,
                });
            }
            const missing = checks.filter((check) => !check.ok && ["godot_executable", "dsh_mcp_config", "godot_ai_addon", "mcp_startup"].includes(check.id)).map((check) => check.id);
            let status;
            if (editorSessionActive) status = initiallyDown ? "recovered" : "healthy";
            else if (editorStarting) status = "editor_starting";
            else if (editorProcessRunning) status = "editor_running_mcp_down";
            else if (launched?.launched === true) status = "launched";
            else if (mcpConnected) status = "editor_not_running";
            else status = "unrecovered";
            if (root === undefined) {
                checks.push({ id: "project_root", ok: false, detail: "project root unresolved (no editor session and no project.godot above cwd)" });
                if (!missing.includes("project_root")) missing.push("project_root");
            }
            return {
                status,
                ok: editorSessionActive,
                mcpConnected,
                editorRunning,
                editorSessionActive,
                editorProcessRunning,
                editorStarting,
                editorStartupAgeMs: editorStartupAgeMs ?? null,
                editorProcess: editorProcessInfo,
                exeResolved: resolved.editor !== undefined,
                checks,
                missing,
                recovery,
                scan: {
                    latest: latest?.label ?? scanned[0]?.version ?? null,
                    stale,
                    selected: selected?.label ?? null,
                    candidates: scanned.slice(0, 10).map((c) => ({ editor: c.editor, console: c.console, version: c.version })),
                    roots: scanRoots,
                },
                ...(launched === undefined ? {} : { launch: launched }),
            };
        },
    };
}
