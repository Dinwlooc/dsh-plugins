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
import { spawn } from "node:child_process";
import { readFile, readdir, realpath, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { resolveGodotExe, scanGodotExecutables, defaultScanRoots, parseGodotVersion, compareGodotVersions } from "./godot-exe.js";
import { resolveRoot } from "./godot-files.js";

export const GODOT_LAUNCH_TOOL_NAME = "godot_launch";
export const GODOT_TROUBLESHOOT_TOOL_NAME = "godot_troubleshoot";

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
export async function resolveGodotProjectRoot(probe, resolveRootImpl) {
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
    const cwd = process.cwd();
    const bases = [];
    let dir = cwd;
    for (;;) {
        bases.push(dir);
        const parent = dirname(dir);
        if (parent === dir) break;
        dir = parent;
    }
    for (const base of bases) {
        if (await hasProject(base)) return await realpath(base);
    }
    for (const base of bases.slice(0, 2)) {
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
    throw new Error("cannot resolve the Godot project root (no editor session, no project.godot above cwd or in a direct child directory)");
}

function resolveForRoot(root, cfg, scanRootsArg, scanImpl) {
    const parentRoots = root === undefined ? [] : [root, dirname(root)];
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
    let child;
    try {
        child = spawnImpl(resolved.editor, argv, { detached: true, stdio: "ignore", windowsHide: false });
        if (child !== null && typeof child === "object" && typeof child.unref === "function") child.unref();
    } catch (error) {
        return { launched: false, error: `failed to spawn Godot: ${errorMessage(error)}`, editor: resolved.editor, source: resolved.source };
    }
    return {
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
            const root = await resolveGodotProjectRoot(probe, resolveRootImpl);
            const { scanned, resolved } = resolveForRoot(root, cfg, undefined, scanImpl);
            return launchGodotCore(args ?? {}, { root, resolved, scanned, spawnImpl });
        },
    };
}

async function detectAddon(root, readFileImpl) {
    if (root === undefined) return { present: false, detail: "project root unresolved" };
    try {
        const text = await readFileImpl(join(root, "project.godot"), "utf8");
        const enabled = /\[editor_plugins\][\s\S]*?enabled\s*=\s*PackedStringArray\(([^)]*)\)/u.exec(text);
        const scope = enabled === null ? text : enabled[1];
        const match = /res:\/\/addons\/[^"\n]*godot[^"\n]*ai[^"\n]*/iu.exec(scope) ?? /addons\/[^"\n]*godot[^"\n]*ai[^"\n]*/iu.exec(text);
        if (match !== null) return { present: true, detail: `addon referenced in project.godot: ${match[0]}` };
        return { present: false, detail: "no Godot AI addon entry found in project.godot [editor_plugins]" };
    } catch {
        return { present: false, detail: "project.godot unreadable" };
    }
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
    lines.push(`RESULT ${GODOT_TROUBLESHOOT_TOOL_NAME}: status=${value.status} editor=${value.editorRunning === true} mcp=${value.mcpConnected === true} exe=${value.exeResolved === true} missing=${value.missing?.length ?? 0}`);
    return [{ type: "text", text: lines.join("\n") }];
}

export function createGodotTroubleshootTool(probe, options = {}) {
    const cfg = options.config ?? {};
    const spawnImpl = options.spawn ?? spawn;
    const scanImpl = options.scan ?? scanGodotExecutables;
    const readFileImpl = options.readFile ?? readFile;
    const resolveRootImpl = options.resolveRoot ?? resolveRoot;
    return {
        name: GODOT_TROUBLESHOOT_TOOL_NAME,
        description:
            "Diagnose and try to recover the Godot editor MCP channel: reset the held MCP session, refresh the transport capability, rediscover the port, re-probe, and (unless launch=false) start the configured or discovered Godot editor when the channel stays down. Also detects missing dependencies (no Godot executable, Godot AI addon not enabled, missing DSH mcp-godot-ai configuration) and scans the filesystem for the newest Godot executable.",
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
                root = await resolveGodotProjectRoot(probe, resolveRootImpl);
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
            let editorRunning = snapshot?.editor?.connected === true;
            const initiallyDown = editorRunning !== true;
            if (argv.repair !== false && initiallyDown && typeof probe.recover === "function") {
                try {
                    const rec = await probe.recover();
                    for (const step of rec?.steps ?? []) recovery.push(step);
                    if (rec?.snapshot !== undefined) snapshot = rec.snapshot;
                    mcpConnected = snapshot?.service?.mcpConnected === true;
                    editorRunning = snapshot?.editor?.connected === true;
                } catch (error) {
                    recovery.push({ step: "recover", ok: false, detail: errorMessage(error) });
                }
            }
            const backendReachable = snapshot?.backend?.reachable === true;
            const addon = await detectAddon(root, readFileImpl);
            const portSource = snapshot?.config?.portSource;
            const portConfigured = portSource !== undefined && portSource !== "fallback";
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
                ok: portConfigured,
                detail: portConfigured ? `mcp-godot-ai port source: ${portSource}` : "no mcp-godot-ai port discovered in DSH configuration; using fallback port — configure Godot AI DSH integration",
            });
            checks.push({ id: "godot_ai_addon", ok: mcpConnected || backendReachable || addon.present, detail: mcpConnected || backendReachable ? "Godot AI service answered" : addon.detail });
            checks.push({ id: "mcp_channel", ok: mcpConnected, detail: mcpConnected ? (editorRunning ? "MCP session probe answered" : "MCP service answered but no editor session is active") : snapshot?.editor?.error ?? "MCP probe did not answer" });
            const sessionCount = Array.isArray(snapshot?.editor?.sessions) ? snapshot.editor.sessions.length : 0;
            checks.push({ id: "editor_running", ok: editorRunning, detail: editorRunning ? `editor session active (count=${sessionCount})` : "Godot editor is not running (no active editor session)" });
            if (snapshot?.service?.foreign === true) {
                checks.push({ id: "port_available", ok: false, detail: `port ${snapshot?.config?.port ?? "?"} is occupied by a foreign process` });
            }
            let launched;
            if (initiallyDown && editorRunning !== true && argv.launch !== false && resolved.editor !== undefined && snapshot?.service?.foreign !== true) {
                launched = await launchGodotCore({ force: false }, { root, resolved, scanned, spawnImpl });
                recovery.push({
                    step: "launch_editor",
                    ok: launched.launched === true,
                    detail: launched.launched === true ? `pid=${launched.pid ?? "?"}` : launched.error,
                });
            }
            const missing = checks.filter((check) => !check.ok && ["godot_executable", "dsh_mcp_config", "godot_ai_addon"].includes(check.id)).map((check) => check.id);
            let status;
            if (editorRunning) status = initiallyDown ? "recovered" : "healthy";
            else if (launched?.launched === true) status = "launched";
            else if (mcpConnected) status = "editor_not_running";
            else status = "unrecovered";
            if (root === undefined) {
                checks.push({ id: "project_root", ok: false, detail: "project root unresolved (no editor session and no project.godot above cwd)" });
                if (!missing.includes("project_root")) missing.push("project_root");
            }
            return {
                status,
                ok: editorRunning,
                mcpConnected,
                editorRunning,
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
