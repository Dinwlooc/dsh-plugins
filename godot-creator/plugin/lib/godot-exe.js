/**
 * Godot executable resolution and discovery.
 *
 * Resolution order:
 *   1. environment  GODOT_EXE / GODOT_EXE_CONSOLE          (per-shell override)
 *   2. plugin config  {godotExe, godotExeConsole}          (patch config or Web Settings)
 *   3. workspace config  .dsh/godot/config.json {exe, console}
 *   4. filesystem scan for the newest Godot install
 *   5. unresolved
 *
 * No machine-specific path is embedded: when nothing is configured, the scanner
 * looks for Godot_v* directories under the project root and its ancestors (plus
 * optional configured scan roots) and selects the highest version.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { homedir } from "node:os";

export const ENV_EDITOR = "GODOT_EXE";
export const ENV_CONSOLE = "GODOT_EXE_CONSOLE";
export const ENV_SCAN_ROOTS = "GODOT_SCAN_ROOTS";
/** Workspace-relative config path; also probed one directory above the project root. */
export const CONFIG_REL = join(".dsh", "godot", "config.json");

/** Parse "Godot_v4.8-stable_mono_win64.exe" / "..._console.exe" style names. */
export function parseGodotVersion(name) {
    if (typeof name !== "string") return undefined;
    const file = basename(name);
    if (!/\.exe$/iu.test(file)) return undefined;
    const match = /^Godot_v(\d+)\.(\d+)(?:\.(\d+))?(?:-([A-Za-z]+\d*))?/u.exec(file);
    if (match === null) return undefined;
    const parts = [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
    const channel = (match[4] ?? "stable").toLowerCase();
    const channelRank = channel === "stable" ? 4 : channel.startsWith("rc") ? 3 : channel.startsWith("beta") ? 2 : channel.startsWith("alpha") ? 1 : 0;
    return {
        parts,
        channel,
        channelRank,
        label: parts.join(".") + (channel === "stable" ? "" : "-" + channel),
        isConsole: /_console\.exe$/iu.test(file),
        isMono: /_mono/iu.test(file),
    };
}

export function compareGodotVersions(a, b) {
    const pa = a?.parts ?? [0, 0, 0];
    const pb = b?.parts ?? [0, 0, 0];
    for (let i = 0; i < 3; i += 1) {
        if (pa[i] !== pb[i]) return pa[i] - pb[i];
    }
    if ((a?.channelRank ?? 0) !== (b?.channelRank ?? 0)) return (a?.channelRank ?? 0) - (b?.channelRank ?? 0);
    return 0;
}

function listDirSafe(dir) {
    try {
        return readdirSync(dir, { withFileTypes: true });
    } catch {
        return [];
    }
}

/**
 * Scan directories for Godot installations and return candidate pairs, newest first.
 * Only directories whose name starts with "Godot" are descended (cheap and bounded),
 * and the total entry budget prevents runaway scans of large trees.
 *
 * @param {{roots?: string[], maxDepth?: number, maxEntries?: number}} [options]
 * @returns {Array<{editor: string, console: string, version: string, parts: number[], channel: string, dir: string, mtimeMs: number}>}
 */
export function scanGodotExecutables(options = {}) {
    const roots = (Array.isArray(options.roots) ? options.roots : []).filter((r) => typeof r === "string" && r !== "");
    const maxDepth = Number.isInteger(options.maxDepth) && options.maxDepth >= 0 ? options.maxDepth : 2;
    const maxEntries = Number.isInteger(options.maxEntries) && options.maxEntries > 0 ? options.maxEntries : 4000;
    let seenEntries = 0;
    const found = new Map();

    function addCandidate(dir, entries, name) {
        const version = parseGodotVersion(name);
        if (version === undefined || version.isConsole) return;
        const lower = name.toLowerCase();
        const ext = lower.endsWith(".exe") ? name.slice(0, -4) : name;
        const consoleName = entries.find((e) => e.isFile() && e.name.toLowerCase() === (ext + "_console.exe").toLowerCase())
            ?? entries.find((e) => e.isFile() && e.name.toLowerCase() === (ext + "_console").toLowerCase());
        const editor = join(dir, name);
        const consoleExe = consoleName === undefined ? editor : join(dir, consoleName.name);
        let mtimeMs = 0;
        try {
            mtimeMs = statSync(editor).mtimeMs;
        } catch { /* ignore */ }
        const key = editor.toLowerCase();
        if (!found.has(key)) {
            found.set(key, {
                editor,
                console: consoleExe,
                version: version.label,
                parts: version.parts,
                channel: version.channel,
                channelRank: version.channelRank,
                dir,
                mtimeMs,
            });
        }
    }

    function scanDir(dir, depth) {
        if (depth > maxDepth || seenEntries >= maxEntries) return;
        const entries = listDirSafe(dir);
        seenEntries += entries.length;
        for (const entry of entries) {
            if (seenEntries >= maxEntries) return;
            if (entry.isFile()) addCandidate(dir, entries, entry.name);
        }
        if (depth === maxDepth) return;
        for (const entry of entries) {
            if (!entry.isDirectory()) continue;
            if (!/^godot/iu.test(entry.name) && !/^godot/iu.test(basename(dir))) continue;
            scanDir(join(dir, entry.name), depth + 1);
        }
    }

    for (const root of roots) scanDir(root, 0);
    return [...found.values()].sort((a, b) => compareGodotVersions(b, a) || b.mtimeMs - a.mtimeMs);
}

/** Build scan roots: explicit config/env, else project ancestors plus home. */
export function defaultScanRoots(projectRoots, configured) {
    const list = [];
    const push = (value) => {
        if (typeof value !== "string" || value.trim() === "") return;
        if (!list.includes(value) && existsSync(value)) list.push(value);
    };
    if (Array.isArray(configured)) configured.forEach(push);
    else if (typeof configured === "string" && configured !== "") configured.split(/[;\n]/u).forEach((p) => push(p.trim()));
    const envRoots = process.env[ENV_SCAN_ROOTS];
    if (typeof envRoots === "string" && envRoots !== "") envRoots.split(/[;\n]/u).forEach((p) => push(p.trim()));
    if (list.length === 0) {
        for (const root of projectRoots ?? []) {
            if (typeof root !== "string" || root === "") continue;
            let dir = root;
            for (let i = 0; i <= 2; i += 1) {
                push(dir);
                const parent = dirname(dir);
                if (parent === dir) break;
                dir = parent;
            }
        }
        const home = homedir();
        push(join(home, "Desktop"));
        push(join(home, "Downloads"));
    }
    return list;
}

function firstExisting(...candidates) {
    for (const c of candidates) {
        if (typeof c === "string" && c !== "" && existsSync(c)) return c;
    }
    return undefined;
}

/**
 * Resolve the editor (and console) executable.
 * @param {{roots?: string[], env?: Record<string, string|undefined>, configured?: {exe?: string, console?: string}, scanRoots?: string|string[], scanned?: any[], scan?: boolean, readConfig?: (path: string) => any}} [options]
 */
export function resolveGodotExe(options = {}) {
    const env = options.env ?? process.env;
    const roots = Array.isArray(options.roots) ? options.roots : [];
    const readConfig = options.readConfig ?? ((path) => {
        try {
            return JSON.parse(readFileSync(path, "utf8"));
        } catch {
            return undefined;
        }
    });

    const configPaths = roots.filter((r) => typeof r === "string" && r !== "").map((r) => join(r, CONFIG_REL));
    let config;
    let configPath;
    for (const path of configPaths) {
        const parsed = readConfig(path);
        if (parsed !== undefined && parsed !== null) {
            config = parsed;
            configPath = path;
            break;
        }
    }

    const fromEnvEditor = firstExisting(env[ENV_EDITOR]);
    const fromEnvConsole = firstExisting(env[ENV_CONSOLE]);
    if (fromEnvEditor !== undefined || fromEnvConsole !== undefined) {
        return { editor: fromEnvEditor, console: fromEnvConsole ?? fromEnvEditor, source: "env", configPath, version: fromEnvEditor === undefined ? undefined : parseGodotVersion(fromEnvEditor)?.label };
    }

    const configured = options.configured ?? {};
    const fromPluginEditor = firstExisting(configured.exe);
    const fromPluginConsole = firstExisting(configured.console);
    if (fromPluginEditor !== undefined || fromPluginConsole !== undefined) {
        return { editor: fromPluginEditor ?? fromPluginConsole, console: fromPluginConsole ?? fromPluginEditor, source: "plugin-config", configPath, version: parseGodotVersion(fromPluginEditor ?? fromPluginConsole)?.label };
    }

    const fromConfigEditor = firstExisting(config?.exe);
    const fromConfigConsole = firstExisting(config?.console);
    if (fromConfigEditor !== undefined || fromConfigConsole !== undefined) {
        return { editor: fromConfigEditor ?? fromConfigConsole, console: fromConfigConsole ?? fromConfigEditor, source: "config", configPath, version: parseGodotVersion(fromConfigEditor ?? fromConfigConsole)?.label };
    }

    if (options.scan !== false) {
        const scanRoots = Array.isArray(options.scanRoots) && options.scanRoots.length > 0 ? options.scanRoots : defaultScanRoots(roots, options.configuredScanRoots);
        const candidates = Array.isArray(options.scanned) ? options.scanned : scanGodotExecutables({ roots: scanRoots });
        if (candidates.length > 0) {
            const top = candidates[0];
            const version = parseGodotVersion(top.editor);
            return {
                editor: top.editor,
                console: top.console ?? top.editor,
                source: "scan",
                configPath,
                version: version?.label,
                scanned: candidates.slice(0, 10).map((c) => ({ editor: c.editor, console: c.console, version: c.version })),
            };
        }
    }
    return { editor: undefined, console: undefined, source: "unresolved", configPath };
}

/** The PowerShell snippet that pins the resolved pair for this shell. */
export function exportLines(resolved) {
    const lines = [];
    if (resolved.editor !== undefined) lines.push(`$env:${ENV_EDITOR} = "${resolved.editor}"`);
    if (resolved.console !== undefined) lines.push(`$env:${ENV_CONSOLE} = "${resolved.console}"`);
    return lines;
}
