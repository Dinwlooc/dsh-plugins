import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { scanGodotExecutables, resolveGodotExe, parseGodotVersion, defaultScanRoots } from "../lib/godot-exe.js";
import { createGodotLaunchTool, createGodotTroubleshootTool, resolveGodotProjectRoot } from "../lib/godot-ops.js";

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
const noAddonRoot = join(tmp, "plain");
mkdirSync(noAddonRoot, { recursive: true });
writeFileSync(join(noAddonRoot, "project.godot"), "[application]\nconfig/name=\"Plain\"\n", "utf8");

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

    // --- troubleshoot tool ---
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
    const healthyTool = createGodotTroubleshootTool(healthyProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot] }, spawn: fakeSpawn(), resolveRoot: async () => projectRoot });
    const healthy = await healthyTool.execute({});
    check("healthy channel reports healthy without recovery", healthy.status === "healthy" && healthy.ok === true && healthy.missing.length === 0 && healthy.recovery.length === 0);
    check("healthy channel detects addon and exe", healthy.checks.find((c) => c.id === "godot_ai_addon")?.ok === true && healthy.checks.find((c) => c.id === "godot_executable")?.ok === true);

    const closedProbe = {
        snapshot: async () => snapshot({ mcp: true, backend: true, editorConnected: false }),
        recover: async () => ({ snapshot: snapshot({ mcp: true, backend: true, editorConnected: false }), steps: [{ step: "reprobe", ok: false }] }),
    };
    const closedTool = createGodotTroubleshootTool(closedProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot] }, spawn: fakeSpawn(), resolveRoot: async () => projectRoot });
    const closed = await closedTool.execute({ launch: false });
    check("MCP service up but editor closed reports editor_not_running", closed.status === "editor_not_running" && closed.editorRunning === false && closed.ok === false && closed.checks.find((c) => c.id === "editor_running")?.ok === false);

    let snapCall = 0;
    const recoveringProbe = {
        snapshot: async () => { snapCall += 1; return snapCall === 1 ? snapshot({ mcp: false, backend: false }) : snapshot({ mcp: true, backend: true }); },
        recover: async () => ({ snapshot: snapshot({ mcp: true, backend: true }), steps: [{ step: "reset_mcp_session", ok: true }, { step: "reprobe", ok: true }] }),
    };
    const recoveringTool = createGodotTroubleshootTool(recoveringProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot] }, spawn: fakeSpawn(), resolveRoot: async () => projectRoot });
    const recovered = await recoveringTool.execute({});
    check("broken channel recovers through probe.recover", recovered.status === "recovered" && recovered.ok === true && recovered.recovery.length === 2);

    const downSpawn = fakeSpawn();
    const downProbe = {
        snapshot: async () => snapshot({ mcp: false, backend: false }),
        recover: async () => ({ snapshot: snapshot({ mcp: false, backend: false }), steps: [{ step: "reprobe", ok: false }] }),
    };
    const downTool = createGodotTroubleshootTool(downProbe, { config: { godotExe: newEditor, godotScanRoots: [scanRoot] }, spawn: downSpawn, resolveRoot: async () => projectRoot });
    const launched = await downTool.execute({});
    check("unrecovered channel launches the editor", launched.status === "launched" && launched.launch?.launched === true && downSpawn.calls.length === 1);

    const missingProbe = {
        snapshot: async () => snapshot({ mcp: false, backend: false, backendError: "HTTP 404", editorError: "HTTP 404", portSource: "fallback", portOpen: false }),
        recover: async () => ({ snapshot: snapshot({ mcp: false, backend: false, backendError: "HTTP 404", editorError: "HTTP 404", portSource: "fallback", portOpen: false }), steps: [] }),
    };
    const missingTool = createGodotTroubleshootTool(missingProbe, { config: { godotScanRoots: [emptyRoot] }, spawn: fakeSpawn(), resolveRoot: async () => noAddonRoot });
    const missing = await missingTool.execute({ launch: false });
    check("missing dependencies are reported", missing.status === "unrecovered" && missing.missing.includes("godot_executable") && missing.missing.includes("dsh_mcp_config") && missing.missing.includes("godot_ai_addon"), JSON.stringify(missing.missing));
    check("diagnose-only skips recovery and launch", missing.recovery.length === 0 && missing.launch === undefined);
    check("troubleshoot render carries RESULT", /RESULT godot_troubleshoot/u.test(missingTool.output.render({}, missing)[0].text));
    const roundTrip = JSON.parse(JSON.stringify(missing));
    check("troubleshoot output has no undefined properties (strict JSON)", JSON.stringify(roundTrip) === JSON.stringify(missing) && !("launch" in missing));
} finally {
    rmSync(tmp, { recursive: true, force: true });
}

console.log(`RESULT godot-ops: pass=${pass} fail=${fail}`);
process.exit(fail === 0 ? 0 : 1);
