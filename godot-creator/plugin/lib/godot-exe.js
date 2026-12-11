/**
 * Godot executable resolution — one place that knows where the editor binary lives.
 *
 * Why: the path used to be hard-coded in several harness scripts (godot_judge,
 * shader_lab_check, run_static_check) and in the plugin docs. Every engine upgrade
 * meant hunting those copies. Resolution is now parameterised, in this order:
 *
 *   1. environment  GODOT_EXE / GODOT_EXE_CONSOLE          (per-shell override)
 *   2. plugin config  {godotExe, godotExeConsole}         (patch config or Web Settings)
 *   3. workspace config  .dsh/godot/config.json {exe, console}   (per-machine, VCS-local)
 *   4. KNOWN_DEFAULT  the mono 4.7.2 pair below, only if it still exists
 *
 * The model-facing op=exe hands the resolved pair (and the exact PowerShell line
 * that exports it) to any caller that shells out to Godot.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const ENV_EDITOR = "GODOT_EXE";
export const ENV_CONSOLE = "GODOT_EXE_CONSOLE";
/** Workspace-relative config path; also probed one directory above the project root. */
export const CONFIG_REL = join(".dsh", "godot", "config.json");
/** Last-resort pair for this machine (mono build); existence is verified before use. */
export const KNOWN_DEFAULT = {
    exe: "D:/游戏开发/Godot_v4.7.2-stable_mono_win64/Godot_v4.7.2-stable_mono_win64.exe",
    console: "D:/游戏开发/Godot_v4.7.2-stable_mono_win64/Godot_v4.7.2-stable_mono_win64_console.exe",
};

function firstExisting(...candidates) {
    for (const c of candidates) {
        if (typeof c === "string" && c !== "" && existsSync(c)) return c;
    }
    return undefined;
}

/**
 * Resolve the editor (and console) executable.
 * @param {{roots?: string[], env?: Record<string, string|undefined>, known?: {exe?: string, console?: string}, readConfig?: (path: string) => any}} [options]
 * @returns {{editor: string|undefined, console: string|undefined, source: string, configPath: string|undefined}}
 */
export function resolveGodotExe(options = {}) {
    const env = options.env ?? process.env;
    const known = options.known ?? KNOWN_DEFAULT;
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
        return { editor: fromEnvEditor, console: fromEnvConsole ?? fromEnvEditor, source: "env", configPath };
    }

    // Plugin config (patch config or the Web Settings overlay) sits between the env
    // override and the workspace file: one knob per install, no file needed.
    const configured = options.configured ?? {};
    const fromPluginEditor = firstExisting(configured.exe);
    const fromPluginConsole = firstExisting(configured.console);
    if (fromPluginEditor !== undefined || fromPluginConsole !== undefined) {
        return { editor: fromPluginEditor ?? fromPluginConsole, console: fromPluginConsole ?? fromPluginEditor, source: "plugin-config", configPath };
    }

    const fromConfigEditor = firstExisting(config?.exe);
    const fromConfigConsole = firstExisting(config?.console);
    if (fromConfigEditor !== undefined || fromConfigConsole !== undefined) {
        return { editor: fromConfigEditor ?? fromConfigConsole, console: fromConfigConsole ?? fromConfigEditor, source: "config", configPath };
    }

    const fallbackEditor = firstExisting(known.exe);
    const fallbackConsole = firstExisting(known.console);
    if (fallbackEditor !== undefined || fallbackConsole !== undefined) {
        return { editor: fallbackEditor ?? fallbackConsole, console: fallbackConsole ?? fallbackEditor, source: "known-default", configPath };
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
