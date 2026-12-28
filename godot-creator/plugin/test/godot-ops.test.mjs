import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { scanGodotExecutables, resolveGodotExe, parseGodotVersion, defaultScanRoots } from "../lib/godot-exe.js";
import { createGodotLaunchTool, createGodotTroubleshootTool, resolveGodotProjectRoot } from "../lib/godot-ops.js";
import { analyzeGodotAiChains, releaseOrphanGodotAiProcesses } from "../lib/process-release.js";

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) { pass += 1; console.log("PASS  " + name + (detail ? " :: " + detail : "")); }
    else { fail += 1; console.log("FAIL  " + name + (detail ? " :: " + detail : "")); }
}

const tmp = mkdtempSync(join(tmpdir(), "godot-ops-"));
const scanRoot = join(tmp, "installs");
const oldDir = join(scanRoot, "Godot_v4.7.2-stable_mono_win64");
const newDir = join(scanRoot, "Godot_v4.8-stable_mono_win64");
mkdirSync(oldDir, { recursive: true });
mkdirSync(newDir, { recursive: true });
const oldEditor = join(oldDir, "Godot_v4.7.2-stable_mono_win64.exe");
const oldConsole = join(oldDir, "Godot_v4.7.2-stable_mono_win64_console.exe");
const newEditor = join(newDir, "Godot_v4.8-stable_mono_win64.exe");
const newConsole = join(newDir, "Godot_v4.8-stable_mono_win64_console.exe");
for (const file of [oldEditor, oldConsole, newEditor, newConsole]) writeFileSync(file, "", "utf8");
writeFileSync(join(newDir, "Godot_v4.8-stable_mono_win64.exe - 快捷方式.lnk"), "", "utf8");
const projectRoot = join(tmp, "proj");
mkdirSync(projectRoot, { recursive: true });
writeFileSync(join(projectRoot, "project.godot"), "[application]\nconfig/name=\"Probe\"\n[editor_plugins]\nenabled=PackedStringArray(\"res://addons/godot-ai/plugin.cfg\")\n", "utf8");
mkdirSync(join(projectRoot, "addons", "godot-ai"), { recursive: true });
writeFileSync(join(projectRoot, "addons", "godot-ai", "plugin.cfg"), "[plugin]\nname=\"Godot AI\"\n", "utf8");
const noAddonRoot = join(tmp, "plain");
mkdirSync(noAddonRoot, { recursive: true });
writeFileSync(join(noAddonRoot, "project.godot"), "[application]\nconfig/name=\"Plain\"\n", "utf8");

const dshHome = join(tmp, "dsh-home");
mkdirSync(dshHome, { recursive: true });
const injectedPatch = "- insert:\n    - id: mcp-godot-ai\n      name: '@deepseek-ai/dsh-mcp-client'\n      config:\n        serverName: godot-ai\n        transport: stdio\n        command: \"uvx\"\n        args: [\"godot-ai\", \"attach\", \"--port\", \"8001\", \"--ws-port\", \"8002\"]\n";
writeFileSync(join(dshHome, "cordis.patch.yml"), injectedPatch, "utf8");
const emptyDshHome = join(tmp, "empty-dsh");
mkdirSync(emptyDshHome, { recursive: true });

try {
    // --- scanner / resolver ---
    const candidates = scanGodotExecutables({ roots: [scanRoot] });
    check("scanner sorts newest first", candidates.length === 2 && candidates[0].version === "4.8.0" && candidates[1].version === "4.7.2", candidates.map((c) => c.version).join(","));
    check("scanner ignores .lnk shortcuts", candidates.every((c) => /\.exe$/iu.test(c.editor)));
    check("scanner pairs the console executable", candidates[0].console === newConsole, candidates[0].console);
    check("version parser rejects non-exe", parseGodotVersion("Godot_v4.8-stable.exe.lnk") === undefined);
    check("version parser accepts mono console", parseGodotVersion(newConsole)?.label === "4.8.0");

    const scanResolved = resolveGodotExe({ roots: [projectRoot], configured: {}, env: {}, scanRoots: [scanRoot] });
    check("resolver falls back to scan newest", scanResolved.source === "scan" && scanResolved.editor === newEditor, scanResolved.source + " " + scanResolved.editor);
    const envResolved = resolveGodotExe({ roots: [projectRoot], configured: {}, env: { GODOT_EXE: oldEditor }, scanRoots: [scanRoot] });
    check("resolver env wins over scan", envResolved.source === "env" && envResolved.editor === oldEditor);
    const cfgResolved = resolveGodotExe({ roots: [projectRoot], configured: { exe: oldEditor }, env: {}, scanRoots: [scanRoot] });
    check("resolver plugin config wins over scan", cfgResolved.source === "plugin-config" && cfgResolved.editor === oldEditor);
    mkdirSync(join(projectRoot, ".dsh", "godot"), { recursive: true });
    writeFileSync(join(projectRoot, ".dsh", "godot", "config.json"), JSON.stringify({ exe: oldEditor, console: oldConsole }), "utf8");
    const fileResolved = resolveGodotExe({ roots: [projectRoot], configured: {}, env: {}, scanRoots: [scanRoot] });
    check("resolver workspace config wins over scan", fileResolved.source === "config" && fileResolved.editor === oldEditor);
    rmSync(join(projectRoot, ".dsh"), { recursive: true, force: true });
    const noScan = resolveGodotExe({ roots: [projectRoot], configured: {}, env: {}, scan: false });
    check("resolver unresolved when scan disabled", noScan.source === "unresolved" && noScan.editor === undefined);
    const roots = defaultScanRoots([projectRoot], [scanRoot]);
    check("explicit scan root is used", roots.length === 1 && roots[0] === scanRoot);

    {
        const workspace = join(tmp, "workspace");
        mkdirSync(join(workspace, "project"), { recursive: true });
        writeFileSync(join(workspace, "project", "project.godot"), "[application]\n", "utf8");
        const prev = process.cwd();
        process.chdir(workspace);
        try {
            const found = await resolveGodotProjectRoot({}, async () => { throw new Error("no session"); });
            check("project root falls back to a direct child project.godot", found === join(workspace, "project"), found);
        } finally {
            process.chdir(prev);
        }
    }

    {
        const workspace = join(tmp, "workspace-root");
        mkdirSync(join(workspace, "project"), { recursive: true });
        writeFileSync(join(workspace, "project", "project.godot"), "[application]\n", "utf8");
        const elsewhere = join(tmp, "elsewhere");
        mkdirSync(elsewhere, { recursive: true });
        const prev = process.cwd();
        process.chdir(elsewhere);
        try {
            const found = await resolveGodotProjectRoot({}, async () => { throw new Error("no session"); }, workspace);
            check("project root falls back to the workspace root child project.godot", found === join(workspace, "project"), found);
        } finally {
            process.chdir(prev);
        }
    }

    // --- launch tool ---
    function fakeSpawn() {
        const calls = [];
        const fn = (cmd, args, opts) => {
            calls.push({ cmd, args, opts });
            return { pid: 4242, unref() {} };
        };
        fn.calls = calls;
        return fn;
    }
    const spawnOld = fakeSpawn();
    const launchOld = createGodotLaunchTool({}, { config: { godotExe: oldEditor, godotScanRoots: [scanRoot] }, spawn: spawnOld, resolveRoot: async () => projectRoot });
    const oldResult = await launchOld.execute({});
    check("old executable launches without project args", oldResult.launched === true && oldResult.stale === true && oldResult.openedProject === false && spawnOld.calls[0].args.length === 0, JSON.stringify(oldResult.args));
    check("old executable reports selected and latest versions", oldResult.version === "4.7.2" && oldResult.latest === "4.8.0");
    const spawnForce = fakeSpawn();
    const launchForce = createGodotLaunchTool({}, { config: { godotExe: oldEditor, godotScanRoots: [scanRoot] }, spawn: spawnForce, resolveRoot: async () => projectRoot });
    const forceResult = await launchForce.execute({ force: true });
    check("force opens the project with the old executable", forceResult.openedProject === true && JSON.stringify(spawnForce.calls[0].args) === JSON.stringify(["--editor", "--path", projectRoot]));
    const spawnScan = fakeSpawn();
    const launchScan = createGodotLaunchTool({}, { config: { godotScanRoots: [scanRoot] }, spawn: spawnScan, resolveRoot: async () => projectRoot });
    const scanResult = await launchScan.execute({});
    check("unconfigured launch scans and opens project with newest", scanResult.launched === true && scanResult.editor === newEditor && scanResult.openedProject === true && scanResult.source === "scan");
    const emptyRoot = join(tmp, "empty");
    mkdirSync(emptyRoot, { recursive: true });
    const spawnNone = fakeSpawn();
    const launchNone = createGodotLaunchTool({}, { config: { godotScanRoots: [emptyRoot] }, spawn: spawnNone, resolveRoot: async () => projectRoot });
    const noneResult = await launchNone.execute({});
    check("missing executable reports failure without spawning", noneResult.launched === false && spawnNone.calls.length === 0 && /no Godot executable/u.test(noneResult.error));
    check("launch render carries RESULT", /RESULT godot_launch/u.test(launchOld.output.render({}, oldResult)[0].text));


    function fakeProcessSpawn(mode) {
        const calls = [];
        const fn = (cmd, args, opts) => {
            calls.push({ cmd, args, opts });
            const child = new EventEmitter();
            child.pid = 9001;
            child.unref = () => {};
            if (mode === "exit") setTimeout(() => child.emit("exit", 3, null), 5);
            else if (mode === "error") setTimeout(() => child.emit("error", new Error("EPERM: operation not permitted")), 5);
            return child;
        };
        fn.calls = calls;
        return fn;
    }
    const exitSpawn = fakeProcessSpawn("exit");
    const exitLaunch = createGodotLaunchTool({}, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], launchVerifyMs: 40 }, spawn: exitSpawn, resolveRoot: async () => projectRoot });
    const exitResult = await exitLaunch.execute({});
    check("editor exiting immediately is reported as a launch failure", exitResult.launched === false && exitResult.exitCode === 3 && exitResult.verified === true && /exited immediately after launch/u.test(exitResult.error) && /launched=false/u.test(exitLaunch.output.render({}, exitResult)[0].text), exitResult.error);
    const errorSpawn = fakeProcessSpawn("error");
    const errorLaunch = createGodotLaunchTool({}, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], launchVerifyMs: 40 }, spawn: errorSpawn, resolveRoot: async () => projectRoot });
    const errorResult = await errorLaunch.execute({});
    check("asynchronous spawn error is reported as a launch failure", errorResult.launched === false && /failed to start Godot: EPERM/u.test(errorResult.error), errorResult.error);
    const surviveSpawn = fakeProcessSpawn("survive");
    const surviveLaunch = createGodotLaunchTool({}, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], launchVerifyMs: 40 }, spawn: surviveSpawn, resolveRoot: async () => projectRoot });
    const surviveResult = await surviveLaunch.execute({});
    check("process surviving the verification window reports launched", surviveResult.launched === true && surviveResult.verified === true && surviveResult.pid === 9001);

    // --- troubleshoot tool ---
    const noProcess = async () => ({ supported: true, processes: [] });
    function snapshot(overrides = {}) {
        return {
            reachable: overrides.reachable ?? true,
            service: { connected: overrides.mcp ?? false, mcpConnected: overrides.mcp ?? false, portOpen: overrides.portOpen ?? true, foreign: overrides.foreign ?? false, ...(overrides.service ?? {}) },
            backend: { reachable: overrides.backend ?? false, error: overrides.backendError },
            editor: { error: overrides.mcp ? undefined : overrides.editorError ?? "connect ECONNREFUSED", connected: overrides.editorConnected ?? (overrides.mcp ?? false), sessions: (overrides.editorConnected ?? (overrides.mcp ?? false)) ? [{ sessionId: "s1" }] : [] },
            config: { port: 8001, portSource: overrides.portSource ?? "cordis.patch.yml" },
        };
    }
    const healthyProbe = { snapshot: async () => snapshot({ mcp: true, backend: true }), recover: async () => { throw new Error("recover should not run"); } };
    const healthyTool = createGodotTroubleshootTool(healthyProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome }, spawn: fakeSpawn(), detectEditorProcess: noProcess, resolveRoot: async () => projectRoot });
    const healthy = await healthyTool.execute({});
    check("healthy channel reports healthy without recovery", healthy.status === "healthy" && healthy.ok === true && healthy.missing.length === 0 && healthy.recovery.length === 0);
    check("healthy channel detects addon and exe", healthy.checks.find((c) => c.id === "godot_ai_addon")?.ok === true && healthy.checks.find((c) => c.id === "godot_executable")?.ok === true);

    const closedProbe = {
        snapshot: async () => snapshot({ mcp: true, backend: true, editorConnected: false }),
        recover: async () => ({ snapshot: snapshot({ mcp: true, backend: true, editorConnected: false }), steps: [{ step: "reprobe", ok: false }] }),
    };
    const closedTool = createGodotTroubleshootTool(closedProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome }, spawn: fakeSpawn(), detectEditorProcess: noProcess, resolveRoot: async () => projectRoot });
    const closed = await closedTool.execute({ launch: false });
    check("MCP service up but editor closed reports editor_not_running", closed.status === "editor_not_running" && closed.editorRunning === false && closed.ok === false && closed.checks.find((c) => c.id === "editor_running")?.ok === false);

    let snapCall = 0;
    const recoveringProbe = {
        snapshot: async () => { snapCall += 1; return snapCall === 1 ? snapshot({ mcp: false, backend: false }) : snapshot({ mcp: true, backend: true }); },
        recover: async () => ({ snapshot: snapshot({ mcp: true, backend: true }), steps: [{ step: "reset_mcp_session", ok: true }, { step: "reprobe", ok: true }] }),
    };
    const recoveringTool = createGodotTroubleshootTool(recoveringProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome }, spawn: fakeSpawn(), detectEditorProcess: noProcess, resolveRoot: async () => projectRoot });
    const recovered = await recoveringTool.execute({});
    check("broken channel recovers through probe.recover", recovered.status === "recovered" && recovered.ok === true && recovered.recovery.length === 2);

    const downSpawn = fakeSpawn();
    const downProbe = {
        snapshot: async () => snapshot({ mcp: false, backend: false }),
        recover: async () => ({ snapshot: snapshot({ mcp: false, backend: false }), steps: [{ step: "reprobe", ok: false }] }),
    };
    const downTool = createGodotTroubleshootTool(downProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome }, spawn: downSpawn, detectEditorProcess: noProcess, resolveRoot: async () => projectRoot });
    const launched = await downTool.execute({});
    check("unrecovered channel launches the editor", launched.status === "launched" && launched.launch?.launched === true && downSpawn.calls.length === 1);

    const missingProbe = {
        snapshot: async () => snapshot({ mcp: false, backend: false, backendError: "HTTP 404", editorError: "HTTP 404", portSource: "fallback", portOpen: false }),
        recover: async () => ({ snapshot: snapshot({ mcp: false, backend: false, backendError: "HTTP 404", editorError: "HTTP 404", portSource: "fallback", portOpen: false }), steps: [] }),
    };
    const missingTool = createGodotTroubleshootTool(missingProbe, { config: { godotScanRoots: [emptyRoot], dshHome: emptyDshHome }, spawn: fakeSpawn(), detectEditorProcess: noProcess, resolveRoot: async () => noAddonRoot });
    const missing = await missingTool.execute({ launch: false, repair: false });
    check("missing dependencies are reported", missing.status === "unrecovered" && missing.missing.includes("godot_executable") && missing.missing.includes("dsh_mcp_config") && missing.missing.includes("godot_ai_addon"), JSON.stringify(missing.missing));
    check("diagnose-only skips recovery and launch", missing.recovery.length === 0 && missing.launch === undefined);
    check("troubleshoot render carries RESULT", /RESULT godot_troubleshoot/u.test(missingTool.output.render({}, missing)[0].text));
    const roundTrip = JSON.parse(JSON.stringify(missing));
    check("troubleshoot output has no undefined properties (strict JSON)", JSON.stringify(roundTrip) === JSON.stringify(missing) && !("launch" in missing));

    // --- addon disabled detection and repair ---
    const disabledRoot = join(tmp, "disabled-proj");
    mkdirSync(join(disabledRoot, "addons", "godot_ai"), { recursive: true });
    writeFileSync(join(disabledRoot, "project.godot"), "[application]\nconfig/name=\"Disabled\"\n[autoload]\nGlobal=\"*res://g.gd\"\n", "utf8");
    writeFileSync(join(disabledRoot, "addons", "godot_ai", "plugin.cfg"), "[plugin]\nname=\"Godot AI\"\nscript=\"plugin.gd\"\n", "utf8");
    writeFileSync(join(disabledRoot, "addons", "godot_ai", "plugin.gd"), "const GAME_HELPER_AUTOLOAD_NAME := \"_mcp_game_helper\"\nconst GAME_HELPER_AUTOLOAD_PATH := \"res://addons/godot_ai/runtime/game_helper.gd\"\n", "utf8");
    const disabledTool = createGodotTroubleshootTool(closedProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome }, spawn: fakeSpawn(), detectEditorProcess: noProcess, resolveRoot: async () => disabledRoot });
    const disabled = await disabledTool.execute({ launch: false, repair: false });
    const addonCheck = disabled.checks.find((c) => c.id === "godot_ai_addon");
    check("disabled addon is detected even when the MCP service answers", addonCheck?.ok === false && disabled.missing.includes("godot_ai_addon") && /disabled/u.test(addonCheck.detail), addonCheck?.detail);
    check("disabled addon check does not rely on backend reachability", disabled.mcpConnected === true && addonCheck?.ok === false);
    const repairProbe = { snapshot: async () => snapshot({ mcp: true, backend: true, editorConnected: false }), recover: async () => ({ snapshot: snapshot({ mcp: true, backend: true, editorConnected: false }), steps: [] }) };
    const repairTool = createGodotTroubleshootTool(repairProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome }, spawn: fakeSpawn(), detectEditorProcess: noProcess, resolveRoot: async () => disabledRoot });
    const repaired = await repairTool.execute({ launch: false });
    const repairedAddon = repaired.checks.find((c) => c.id === "godot_ai_addon");
    const repairedStep = repaired.recovery.find((s) => s.step === "repair_addon");
    const rewritten = readFileSync(join(disabledRoot, "project.godot"), "utf8");
    check("repair enables the disabled addon in project.godot", repairedAddon?.ok === true && repairedStep?.ok === true && /\[editor_plugins\][\s\S]*enabled=PackedStringArray\("res:\/\/addons\/godot_ai\/plugin\.cfg"\)/u.test(rewritten), rewritten);
    check("repair restores the addon helper autoload", /\[autoload\][\s\S]*Global="\*res:\/\/g\.gd"[\s\S]*_mcp_game_helper="\*res:\/\/addons\/godot_ai\/runtime\/game_helper\.gd"/u.test(rewritten) && (rewritten.match(/_mcp_game_helper=/gu) ?? []).length === 1, rewritten);
    check("repaired addon drops godot_ai_addon from missing", !repaired.missing.includes("godot_ai_addon"), JSON.stringify(repaired.missing));

    const danglingRoot = join(tmp, "dangling-proj");
    mkdirSync(danglingRoot, { recursive: true });
    writeFileSync(join(danglingRoot, "project.godot"), "[application]\n[editor_plugins]\nenabled=PackedStringArray(\"res://addons/godot_ai/plugin.cfg\")\n", "utf8");
    const danglingTool = createGodotTroubleshootTool(closedProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome }, spawn: fakeSpawn(), detectEditorProcess: noProcess, resolveRoot: async () => danglingRoot });
    const dangling = await danglingTool.execute({ launch: false, repair: false });
    const danglingCheck = dangling.checks.find((c) => c.id === "godot_ai_addon");
    check("enabled addon without plugin.cfg fails", danglingCheck?.ok === false && /missing on disk/u.test(danglingCheck.detail), danglingCheck?.detail);

    // --- MCP injection detection and repair ---
    const emptyTool = createGodotTroubleshootTool(healthyProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome: emptyDshHome }, spawn: fakeSpawn(), detectEditorProcess: noProcess, resolveRoot: async () => projectRoot });
    const notInjected = await emptyTool.execute({ launch: false, repair: false });
    const injectionFail = notInjected.checks.find((c) => c.id === "dsh_mcp_config");
    check("missing mcp-godot-ai injection is detected", injectionFail?.ok === false && /not injected/u.test(injectionFail.detail), injectionFail?.detail);

    const plainHome = join(tmp, "plain-dsh");
    mkdirSync(plainHome, { recursive: true });
    writeFileSync(join(plainHome, "cordis.patch.yml"), "- id: mcp-godot-ai\n  name: '@deepseek-ai/dsh-mcp-client'\n  config:\n    serverName: godot-ai\n    transport: stdio\n    command: \"uvx\"\n    args: [\"godot-ai\", \"attach\", \"--port\", \"8001\"]\n", "utf8");
    const plainProbe = { snapshot: async () => snapshot({ mcp: true, backend: true, editorConnected: false, portSource: join(plainHome, "cordis.patch.yml") }), recover: async () => ({ snapshot: snapshot({ mcp: true, backend: true, editorConnected: false }), steps: [] }) };
    const plainTool = createGodotTroubleshootTool(plainProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome: plainHome }, spawn: fakeSpawn(), detectEditorProcess: noProcess, resolveRoot: async () => projectRoot });
    const plainDiagnosis = await plainTool.execute({ launch: false, repair: false });
    const plainCheck = plainDiagnosis.checks.find((c) => c.id === "dsh_mcp_config");
    check("plain top-level mcp row is reported inert, not injected", plainCheck?.ok === false && /plain top-level row/u.test(plainCheck.detail), plainCheck?.detail);
    const plainRepaired = await plainTool.execute({ launch: false });
    const migrated = readFileSync(join(plainHome, "cordis.patch.yml"), "utf8");
    const migrateStep = plainRepaired.recovery.find((s) => s.step === "repair_mcp_injection");
    check("repair migrates a plain row into an insert row", plainRepaired.checks.find((c) => c.id === "dsh_mcp_config")?.ok === true && migrateStep?.ok === true && /^- insert:\n    - id: mcp-godot-ai/mu.test(migrated), migrated);

    const incompleteHome = join(tmp, "incomplete-dsh");
    mkdirSync(incompleteHome, { recursive: true });
    writeFileSync(join(incompleteHome, "cordis.patch.yml"), "- insert:\n    - id: mcp-godot-ai\n      name: '@deepseek-ai/dsh-mcp-client'\n      config:\n        transport: stdio\n        command: \"uvx\"\n        args: [\"--port\", \"8001\"]\n", "utf8");
    const incompleteTool = createGodotTroubleshootTool(healthyProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome: incompleteHome }, spawn: fakeSpawn(), detectEditorProcess: noProcess, resolveRoot: async () => projectRoot });
    const incomplete = await incompleteTool.execute({ launch: false, repair: false });
    const incompleteCheck = incomplete.checks.find((c) => c.id === "dsh_mcp_config");
    check("nested injection without config is detected incomplete", incompleteCheck?.ok === false && /no complete config/u.test(incompleteCheck.detail), incompleteCheck?.detail);

    // --- uvx offline/startup policy detection and repair ---
    const offlineArgs = '        args: ["C:\\\\uvx.exe", "--isolated", "--index", "https://pypi.org/simple", "--from", "godot-ai==4.6.2", "godot-ai", "attach", "--port", "8001", "--ws-port", "8002"]';
    const makeOfflineHome = (name, argsLine) => {
        const dir = join(tmp, name);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "cordis.patch.yml"), ["- insert:", "    - id: mcp-godot-ai", "      name: '@deepseek-ai/dsh-mcp-client'", "      config:", "        serverName: godot-ai", "        transport: stdio", "        command: \"uvx.exe\"", argsLine].join("\n") + "\n", "utf8");
        return dir;
    };
    const offlineHome = makeOfflineHome("offline-dsh", offlineArgs);
    const offlineCache = join(tmp, "uv-cache");
    mkdirSync(join(offlineCache, "archive-v0", "hash1", "Lib", "site-packages", "godot_ai-4.6.2.dist-info"), { recursive: true });
    const offlineConfig = { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome: offlineHome, uvCacheDirs: [offlineCache] };
    const offlineDiagTool = createGodotTroubleshootTool(downProbe, { config: offlineConfig, spawn: fakeSpawn(), detectEditorProcess: noProcess, resolveRoot: async () => projectRoot });
    const offlineDiag = await offlineDiagTool.execute({ launch: false, repair: false });
    const offlineCheck = offlineDiag.checks.find((c) => c.id === "mcp_startup");
    check("uvx online args without --offline are detected when a cached package exists", offlineCheck?.ok === false && /cached package is available/u.test(offlineCheck.detail) && offlineDiag.missing.includes("mcp_startup"), offlineCheck?.detail);
    check("diagnose-only leaves the MCP config unchanged", !readFileSync(join(offlineHome, "cordis.patch.yml"), "utf8").includes("--offline"));
    const offlineRepairTool = createGodotTroubleshootTool(downProbe, { config: offlineConfig, spawn: fakeSpawn(), detectEditorProcess: noProcess, resolveRoot: async () => projectRoot });
    const offlineRepaired = await offlineRepairTool.execute({ launch: false });
    const offlineStep = offlineRepaired.recovery.find((s) => s.step === "repair_mcp_offline");
    const offlineRewritten = readFileSync(join(offlineHome, "cordis.patch.yml"), "utf8");
    check("repair adds --offline after the uvx executable and clears the check", offlineStep?.ok === true && /"--offline", "--isolated"/u.test(offlineRewritten) && offlineRepaired.checks.find((c) => c.id === "mcp_startup")?.ok === true, offlineRewritten);
    const noCacheHome = makeOfflineHome("nocache-dsh", offlineArgs);
    const noCacheTool = createGodotTroubleshootTool(downProbe, { config: { ...offlineConfig, dshHome: noCacheHome, uvCacheDirs: [join(tmp, "empty-uv-cache")] }, spawn: fakeSpawn(), detectEditorProcess: noProcess, resolveRoot: async () => projectRoot });
    const noCacheRes = await noCacheTool.execute({ launch: false });
    const noCacheCheck = noCacheRes.checks.find((c) => c.id === "mcp_startup");
    check("uncached offline repair is refused with a clear network/cache hint", noCacheCheck?.ok === false && /no cached godot-ai 4\.6\.2 package found/u.test(noCacheCheck.detail) && !noCacheRes.recovery.some((s) => s.step === "repair_mcp_offline") && !readFileSync(join(noCacheHome, "cordis.patch.yml"), "utf8").includes("--offline"), noCacheCheck?.detail);
    const alreadyOfflineHome = makeOfflineHome("already-offline-dsh", offlineArgs.replace('"--isolated"', '"--offline", "--isolated"'));
    const alreadyOfflineTool = createGodotTroubleshootTool(downProbe, { config: { ...offlineConfig, dshHome: alreadyOfflineHome }, spawn: fakeSpawn(), detectEditorProcess: noProcess, resolveRoot: async () => projectRoot });
    const alreadyOffline = await alreadyOfflineTool.execute({ launch: false, repair: false });
    check("uvx args already carrying --offline are reported healthy", alreadyOffline.checks.find((c) => c.id === "mcp_startup")?.ok === true);

    // --- editor process vs MCP session distinction ---
    function makeDisabledRoot(name) {
        const dir = join(tmp, name);
        mkdirSync(join(dir, "addons", "godot_ai"), { recursive: true });
        writeFileSync(join(dir, "project.godot"), "[application]\nconfig/name=\"Proc\"\n", "utf8");
        writeFileSync(join(dir, "addons", "godot_ai", "plugin.cfg"), "[plugin]\nname=\"Godot AI\"\n", "utf8");
        return dir;
    }
    const runningProcess = async () => ({ supported: true, processes: [{ pid: 7777, name: "Godot_v4.8-stable_mono_win64", title: "NFN Game - Godot Engine" }] });
    const processDownSpawn = fakeSpawn();
    const procRoot = makeDisabledRoot("proc-proj");
    const procTool = createGodotTroubleshootTool(closedProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome }, spawn: processDownSpawn, detectEditorProcess: runningProcess, resolveRoot: async () => procRoot });
    const procRes = await procTool.execute({ launch: true });
    const procChecks = procRes.checks.find((c) => c.id === "editor_running");
    check("running editor process is detected even without an MCP session", procRes.status === "editor_running_mcp_down" && procRes.editorProcessRunning === true && procRes.editorSessionActive === false && procChecks?.ok === true && /but MCP session is not active/u.test(procChecks.detail), procChecks?.detail);
    check("running editor process suppresses duplicate launch", processDownSpawn.calls.length === 0 && procRes.launch === undefined);
    check("repair does not claim addon fix while editor process is running", procRes.recovery.find((s) => s.step === "repair_addon")?.ok === false && !readFileSync(join(procRoot, "project.godot"), "utf8").includes("[editor_plugins]"), JSON.stringify(procRes.recovery));
    const procHealthyRoot = join(tmp, "proc-enabled");
    mkdirSync(join(procHealthyRoot, "addons", "godot_ai"), { recursive: true });
    writeFileSync(join(procHealthyRoot, "project.godot"), "[application]\n[editor_plugins]\nenabled=PackedStringArray(\"res://addons/godot_ai/plugin.cfg\")\n", "utf8");
    writeFileSync(join(procHealthyRoot, "addons", "godot_ai", "plugin.cfg"), "[plugin]\nname=\"Godot AI\"\n", "utf8");
    const procHealthySpawn = fakeSpawn();
    const procHealthy = createGodotTroubleshootTool(closedProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome }, spawn: procHealthySpawn, detectEditorProcess: runningProcess, resolveRoot: async () => procHealthyRoot });
    const procHealthyRes = await procHealthy.execute({ launch: true });
    check("enabled addon with running process but no session stays mcp_down without relaunch", procHealthyRes.status === "editor_running_mcp_down" && procHealthyRes.editorProcessRunning === true && procHealthyRes.editorSessionActive === false && procHealthySpawn.calls.length === 0);
    const unknownSpawn = fakeSpawn();
    const unknownTool = createGodotTroubleshootTool(downProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome }, spawn: unknownSpawn, detectEditorProcess: async () => ({ supported: false, processes: [], error: "tasklist denied" }), resolveRoot: async () => projectRoot });
    const unknownRes = await unknownTool.execute({ launch: true });
    check("unsupported process detection refuses blind launch", unknownSpawn.calls.length === 0 && /process state unknown/u.test(unknownRes.checks.find((c) => c.id === "editor_running")?.detail ?? ""), JSON.stringify(unknownRes.recovery));

    // --- starting editor process detection ---
    const recentProcess = async () => ({ supported: true, processes: [{ pid: 7778, name: "Godot_v4.8-stable_mono_win64", title: "NFN Game - Godot Engine", startedAt: Date.now() - 2000 }] });
    const oldProcess = async () => ({ supported: true, processes: [{ pid: 7779, name: "Godot_v4.8-stable_mono_win64", title: "NFN Game - Godot Engine", startedAt: Date.now() - 60000 }] });
    const startingSpawn = fakeSpawn();
    const startingTool = createGodotTroubleshootTool(closedProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome, editorStartupGraceMs: 15000 }, spawn: startingSpawn, detectEditorProcess: recentProcess, resolveRoot: async () => procHealthyRoot });
    const startingRes = await startingTool.execute({ launch: true });
    const startingCheck = startingRes.checks.find((c) => c.id === "editor_running");
    const startingMcp = startingRes.checks.find((c) => c.id === "mcp_channel");
    check("fresh editor process without MCP session is reported as editor_starting", startingRes.status === "editor_starting" && startingRes.editorStarting === true && startingRes.editorSessionActive === false && startingRes.editorRunning === true && /is starting/u.test(startingCheck?.detail ?? "") && /waiting for Godot AI addon/u.test(startingCheck?.detail ?? ""), startingCheck?.detail);
    check("starting state is explained on mcp_channel too", /still starting/u.test(startingMcp?.detail ?? "") && startingSpawn.calls.length === 0, startingMcp?.detail);
    const oldTool = createGodotTroubleshootTool(closedProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome, editorStartupGraceMs: 15000 }, spawn: fakeSpawn(), detectEditorProcess: oldProcess, resolveRoot: async () => procHealthyRoot });
    const oldRes = await oldTool.execute({ launch: true });
    const oldCheck = oldRes.checks.find((c) => c.id === "editor_running");
    check("old editor process without MCP session stays editor_running_mcp_down", oldRes.status === "editor_running_mcp_down" && oldRes.editorStarting === false && /addon enabled in project.godot/u.test(oldCheck?.detail ?? ""), oldCheck?.detail);
    const shortGraceTool = createGodotTroubleshootTool(closedProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome, editorStartupGraceMs: 1000 }, spawn: fakeSpawn(), detectEditorProcess: recentProcess, resolveRoot: async () => procHealthyRoot });
    const shortGraceRes = await shortGraceTool.execute({ launch: true });
    check("editorStartupGraceMs changes the starting classification", shortGraceRes.status === "editor_running_mcp_down" && shortGraceRes.editorStarting === false);
    const disabledRecentTool = createGodotTroubleshootTool(closedProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome, editorStartupGraceMs: 15000 }, spawn: fakeSpawn(), detectEditorProcess: recentProcess, resolveRoot: async () => procRoot });
    const disabledRecentRes = await disabledRecentTool.execute({ launch: true });
    check("fresh process with addon disabled is not mislabeled as starting", disabledRecentRes.status === "editor_running_mcp_down" && disabledRecentRes.editorStarting === false && disabledRecentRes.missing.includes("godot_ai_addon"), JSON.stringify(disabledRecentRes.missing));

    // --- tool surface (MCP injection) missing repair via client_manage ---
    const repairHome = join(tmp, "repair-dsh");
    mkdirSync(repairHome, { recursive: true });
    const configureCalls = [];
    const configureProbe = {
        snapshot: async () => snapshot({ mcp: true, backend: true, editorConnected: false }),
        recover: async () => ({ snapshot: snapshot({ mcp: true, backend: true, editorConnected: false }), steps: [] }),
        callTool: async (name, args, callOptions) => {
            configureCalls.push({ name, args, callOptions });
            writeFileSync(join(repairHome, "cordis.patch.yml"), injectedPatch, "utf8");
            return { value: { status: "ok" } };
        },
    };
    const repairHomeTool = createGodotTroubleshootTool(configureProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome: repairHome, toolSurfaceConfigureTimeoutMs: 123456 }, spawn: fakeSpawn(), detectEditorProcess: noProcess, resolveRoot: async () => projectRoot });
    const repairHomeRes = await repairHomeTool.execute({ launch: false });
    const repairHomeStep = repairHomeRes.recovery.find((s) => s.step === "repair_mcp_injection");
    check("missing tool surface is repaired through Godot AI client_manage", repairHomeStep?.ok === true && /configured tool surface via Godot AI client_manage/u.test(repairHomeStep.detail) && repairHomeRes.checks.find((c) => c.id === "dsh_mcp_config")?.ok === true && !repairHomeRes.missing.includes("dsh_mcp_config"), repairHomeStep?.detail);
    check("tool surface repair calls client_manage configure deepseek_harness with configure timeout", configureCalls.length === 1 && configureCalls[0].name === "client_manage" && configureCalls[0].args?.op === "configure" && configureCalls[0].args?.params?.client === "deepseek_harness" && configureCalls[0].callOptions?.timeoutMs === 123456, JSON.stringify(configureCalls));
    const failHome = join(tmp, "fail-dsh");
    mkdirSync(failHome, { recursive: true });
    const failingConfigureProbe = {
        snapshot: async () => snapshot({ mcp: false, backend: false, editorConnected: false, portSource: "fallback" }),
        recover: async () => ({ snapshot: snapshot({ mcp: false, backend: false, editorConnected: false }), steps: [] }),
        callTool: async () => { throw new Error("no active editor session"); },
    };
    const failHomeTool = createGodotTroubleshootTool(failingConfigureProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot], dshHome: failHome }, spawn: fakeSpawn(), detectEditorProcess: noProcess, resolveRoot: async () => projectRoot });
    const failHomeRes = await failHomeTool.execute({ launch: false });
    const failHomeStep = failHomeRes.recovery.find((s) => s.step === "repair_mcp_injection");
    // --- orphaned godot-ai MCP process chain release ---
    const proc = (pid, ppid, commandLine, name = "pythonw.exe") => ({ pid, ppid, name, commandLine });
    const procList = [
        proc(50, 1, "node dsh", "node.exe"),
        proc(400, 50, "node test", "node.exe"),
        proc(100, 50, "pythonw.exe -c uvx.exe --from godot-ai==4.6.2 godot-ai attach --port 8001"),
        proc(101, 100, "uvx.exe --from godot-ai==4.6.2 godot-ai attach --port 8001", "uvx.exe"),
        proc(102, 101, "uv.exe tool uvx --from godot-ai==4.6.2 godot-ai attach --port 8001", "uv.exe"),
        proc(103, 102, "pythonw.exe -m godot_ai --transport streamable-http --port 8001 --ws-port 8002"),
        proc(200, 999, "pythonw.exe -c uvx.exe --from godot-ai==4.6.2 godot-ai attach --port 8001"),
        proc(201, 200, "uvx.exe --from godot-ai==4.6.2 godot-ai attach --port 8001", "uvx.exe"),
        proc(202, 201, "uv.exe tool uvx --from godot-ai==4.6.2 godot-ai attach --port 8001", "uv.exe"),
        proc(203, 202, "pythonw.exe -m godot_ai --transport streamable-http --port 8001 --ws-port 8002"),
        proc(500, 1, "Godot_v4.8-stable_mono_win64.exe --editor --path D:/proj", "Godot_v4.8-stable_mono_win64.exe"),
    ];
    const analyzed = analyzeGodotAiChains(procList, { selfPid: 400 });
    check("orphan chain is separated from the active MCP chain", analyzed.orphanedPids.slice().sort((a, b) => a - b).join(",") === "200,201,202,203" && analyzed.activePids.slice().sort((a, b) => a - b).join(",") === "100,101,102,103" && analyzed.chains.length === 2, JSON.stringify(analyzed.chains));
    const closedEditor = analyzeGodotAiChains(procList.filter((entry) => entry.pid !== 500), { selfPid: 400 });
    check("editor-closed chain with live parent is released instead of treated active", closedEditor.editorAlive === false && closedEditor.orphanedPids.slice().sort((a, b) => a - b).join(",") === "100,101,102,103,200,201,202,203" && closedEditor.activePids.length === 0 && closedEditor.chains.find((chain) => chain.rootPid === 100)?.reason === "editor-closed" && closedEditor.chains.find((chain) => chain.rootPid === 200)?.reason === "parent-exited", JSON.stringify(closedEditor.chains));
    let alive = procList.map((entry) => ({ ...entry }));
    const killed = [];
    const releasedRes = await releaseOrphanGodotAiProcesses({
        selfPid: 400,
        listProcesses: async () => ({ supported: true, processes: alive.map((entry) => ({ ...entry })) }),
        killProcess: async (pid) => { killed.push(pid); alive = alive.filter((entry) => entry.pid !== pid); },
        wait: async () => {},
    });
    check("release kills only orphaned chain processes in child-first order", releasedRes.ok === true && killed.join(",") === "203,202,201,200" && releasedRes.released.length === 4 && releasedRes.active.slice().sort((a, b) => a - b).join(",") === "100,101,102,103", JSON.stringify(killed));
    check("release re-lists and proves no orphan remains", releasedRes.verified === true && releasedRes.remaining.length === 0 && alive.some((entry) => entry.pid === 103), JSON.stringify(releasedRes));
    let unsupportedKills = 0;
    const unsupportedRes = await releaseOrphanGodotAiProcesses({ listProcesses: async () => ({ supported: false, processes: [], error: "unsupported platform: plan9" }), killProcess: async () => { unsupportedKills += 1; } });
    check("unsupported process listing refuses to kill", unsupportedRes.ok === false && unsupportedRes.supported === false && /unsupported platform/u.test(unsupportedRes.error) && unsupportedKills === 0, JSON.stringify(unsupportedRes));
    const failReleaseRes = await releaseOrphanGodotAiProcesses({
        selfPid: 400,
        listProcesses: async () => ({ supported: true, processes: procList }),
        killProcess: async (pid) => { if (pid === 203) { const err = new Error("access denied"); err.code = "EPERM"; throw err; } },
        wait: async () => {},
    });
    check("a failed kill is reported instead of claiming all released", failReleaseRes.ok === false && failReleaseRes.failed.length === 1 && failReleaseRes.failed[0].pid === 203 && /could not be released/u.test(failReleaseRes.error), JSON.stringify(failReleaseRes.failed));
    check("unrepairable missing tool surface stays missing with actionable detail", failHomeStep?.ok === false && /client_manage failed: no active editor session/u.test(failHomeStep.detail) && failHomeRes.missing.includes("dsh_mcp_config"), failHomeStep?.detail);
} finally {
    rmSync(tmp, { recursive: true, force: true });
}

console.log(`RESULT godot-ops: pass=${pass} fail=${fail}`);
process.exit(fail === 0 ? 0 : 1);
