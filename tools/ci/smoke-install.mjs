#!/usr/bin/env node
// L1 release-artifact gate: install each public package's real tarball into a
// clean scratch DSH_HOME and boot the web profile, proving the bundle mounts and
// activates in the real host. One package per scratch profile; no business fixtures.
//
// Positive activation proof: the web profile prints its ready line only after
// dsh-app-boot's auditStartupEntries ran over every loader entry, and any
// non-ready entry is reported through the "did not activate" warning. A ready
// line with no activation warning therefore proves the target row's fiber is
// ready. The dump-config step additionally proves the target row is composed.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    DEFAULTS,
    REPO_ROOT,
    appendStepSummary,
    discoverPackages,
    findFreePort,
    isPublicPackage,
    npmInvocation,
    reportEnvelope,
    runSync,
    sha256File,
    writeJsonReport
} from "./lib.mjs";

function redact(text) {
    return String(text).replace(/([?&]token=)[^&\s]+/gi, "$1***").replace(/(token["']?\s*[:=]\s*["']?)[A-Za-z0-9._~-]+/gi, "$1***");
}

function tail(text, length = 1200) {
    const clean = redact(text).trim();
    return clean.length <= length ? clean : "..." + clean.slice(-length);
}

function makeRecorder() {
    const checks = [];
    const record = (id, ok, detail) => {
        checks.push({ id, status: ok ? "pass" : "fail", detail: String(detail ?? "") });
        return ok;
    };
    return { checks, record };
}

function killChild(child) {
    if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
    return new Promise((resolve) => {
        let settled = false;
        const done = () => { if (!settled) { settled = true; resolve(); } };
        child.once("exit", done);
        try { child.kill(); } catch { /* already gone */ }
        const timer = setTimeout(() => {
            try { child.kill("SIGKILL"); } catch { /* already gone */ }
            if (process.platform === "win32" && child.pid) {
                try {
                    runSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { timeout: 5000 });
                } catch { /* best effort */ }
            }
            setTimeout(done, 500);
        }, DEFAULTS.hostProbe.killTimeoutMs);
        child.once("exit", () => clearTimeout(timer));
    });
}

function runWebBoot({ dshBin, home, port, cwd }) {
    return new Promise((resolve) => {
        const child = spawn(process.execPath, [dshBin, "--profile", DEFAULTS.hostProbe.profile, ...DEFAULTS.hostProbe.args, "--port", String(port)], {
            cwd,
            env: { ...process.env, DSH_HOME: home, PATH: process.env.PATH },
            stdio: ["ignore", "pipe", "pipe"]
        });
        let output = "";
        let readyLine = null;
        let settled = false;
        let readyTimer = null;
        const bootTimer = setTimeout(() => finish("timeout"), DEFAULTS.hostProbe.bootTimeoutMs);
        function finish(kind, extra = {}) {
            if (settled) return;
            settled = true;
            clearTimeout(bootTimer);
            if (readyTimer) clearTimeout(readyTimer);
            resolve({ kind, child, output, readyLine, ...extra });
        }
        function onData(chunk) {
            output += chunk.toString();
            if (output.length > 400000) output = output.slice(-400000);
            if (readyLine === null) {
                const match = DEFAULTS.hostProbe.readyPattern.exec(output);
                if (match !== null) {
                    readyLine = match[0].trim();
                    readyTimer = setTimeout(() => finish("ready"), DEFAULTS.hostProbe.postReadyGraceMs);
                }
            }
        }
        child.stdout.on("data", onData);
        child.stderr.on("data", onData);
        child.on("error", (error) => finish("error", { error: error.message }));
        child.on("exit", (code, signal) => finish("exit", { code, signal }));
    });
}

async function checkPackage({ pkg, root, dshBin, workRoot, record, checks }) {
    const { manifest } = pkg;
    const tarballDir = path.join(workRoot, "tarballs");
    fs.mkdirSync(tarballDir, { recursive: true });
    const inv = npmInvocation(["pack", "--json", "--ignore-scripts", "--pack-destination", tarballDir]);
    const packed = runSync(inv.command, inv.args, { cwd: pkg.dir, timeout: DEFAULTS.npmTimeoutMs, env: { npm_config_update_notifier: "false" } });
    if (packed.status !== 0) {
        record("PACK-01", false, `npm pack failed: ${(packed.stderr || packed.stdout).trim().slice(0, 300)}`);
        return null;
    }
    const firstBracket = packed.stdout.indexOf("[");
    const item = JSON.parse(packed.stdout.slice(firstBracket))[0];
    const tarballPath = path.join(tarballDir, item.filename);
    const tarballSha256 = sha256File(tarballPath);
    const packFiles = (item.files ?? []).map((file) => file.path);
    record("PACK-01", true, `${item.filename} sha256=${tarballSha256}`);
    const safeId = pkg.id.replace(/[^A-Za-z0-9._-]+/g, "-");
    const home = path.join(workRoot, "homes", safeId);
    fs.rmSync(home, { recursive: true, force: true });
    fs.mkdirSync(home, { recursive: true });
    const env = { DSH_HOME: home, PATH: process.env.PATH };
    const install = runSync(process.execPath, [dshBin, "plugin", "--profile", DEFAULTS.hostProbe.profile, "add", tarballPath], {
        cwd: root,
        env,
        timeout: DEFAULTS.hostProbe.installTimeoutMs
    });
    const installed = install.status === 0;
    record("INSTALL-01", installed, installed ? "dsh plugin add exited 0" : `dsh plugin add exited ${install.status}: ${tail(install.stderr || install.stdout)}`);
    if (!installed) return { id: pkg.id, name: manifest.name, version: manifest.version, tarball: { path: item.filename, sha256: tarballSha256, packFiles }, checks };
    const profileDir = path.join(home, "profiles", DEFAULTS.hostProbe.profile);
    let bundles = [];
    let bundleDetail = "";
    let bundleOk = false;
    try {
        const profileManifest = JSON.parse(fs.readFileSync(path.join(profileDir, "package.json"), "utf8"));
        bundles = profileManifest.dsh?.profile?.bundles ?? [];
        bundleOk = bundles.includes(manifest.name);
        bundleDetail = `bundles include ${manifest.name}: ${bundleOk}`;
    } catch (error) {
        bundleDetail = `profile manifest unreadable: ${error.message}`;
    }
    record("BUNDLE-01", bundleOk, bundleDetail);
    const dump = runSync(process.execPath, [dshBin, "--profile", DEFAULTS.hostProbe.profile, "--dump-config"], {
        cwd: root,
        env,
        timeout: 60000
    });
    const dumpText = dump.stdout ?? "";
    const mounted = dump.status === 0 && dumpText.includes(manifest.name);
    record("MOUNT-01", mounted, mounted ? "dump-config contains the package row" : `dump-config did not contain ${manifest.name} (exit ${dump.status})`);
    if (!mounted) return { id: pkg.id, name: manifest.name, version: manifest.version, tarball: { path: item.filename, sha256: tarballSha256, packFiles }, checks };
    let port;
    try { port = await findFreePort(); } catch (error) { record("BOOT-01", false, `no free port: ${error.message}`); return { id: pkg.id, name: manifest.name, version: manifest.version, tarball: { path: item.filename, sha256: tarballSha256, packFiles }, checks }; }
    const boot = await runWebBoot({ dshBin, home, port, cwd: root });
    await killChild(boot.child);
    if (boot.kind === "ready") {
        const warning = DEFAULTS.hostProbe.activationWarningPattern.test(boot.output);
        const ok = !warning;
        record("BOOT-01", ok, ok ? "web profile ready line observed; no activation warning" : "activation warning during boot: " + tail(boot.output, 800));
        record("PROOF-01", ok, ok ? "positive activation: boot completed auditStartupEntries with zero inactive entries; target row composed" : "activation proof not established");
    } else if (boot.kind === "exit") {
        record("BOOT-01", false, `web profile exited before ready (code=${boot.code}, signal=${boot.signal}): ${tail(boot.output, 800)}`);
    } else if (boot.kind === "error") {
        record("BOOT-01", false, `spawn failed: ${boot.error}`);
    } else {
        record("BOOT-01", false, `boot timed out after ${DEFAULTS.hostProbe.bootTimeoutMs}ms: ${tail(boot.output, 800)}`);
    }
    return {
        id: pkg.id,
        name: manifest.name,
        version: manifest.version,
        tarball: { path: item.filename, sha256: tarballSha256, packFiles },
        checks,
        bootLogExcerpt: boot.kind === "ready" ? undefined : tail(boot.output, 1000)
    };
}

export async function smokeInstall({ root = REPO_ROOT, dshBin, dshSpec = "unknown", reportPath = null, packageFilter = null, workRoot = null }) {
    if (!dshBin) throw new Error("--dsh-bin is required");
    const cleanupRoot = workRoot === null;
    const work = workRoot ?? fs.mkdtempSync(path.join(os.tmpdir(), "dsh-ci-smoke-"));
    fs.mkdirSync(work, { recursive: true });
    const versionRun = runSync(process.execPath, [dshBin, "--version"], { timeout: 30000 });
    const resolvedVersion = versionRun.status === 0 ? versionRun.stdout.trim() : null;
    const wanted = packageFilter === null ? null : new Set(Array.isArray(packageFilter) ? packageFilter : String(packageFilter).split(",").map((value) => value.trim()).filter(Boolean));
    const packages = discoverPackages(root).filter((pkg) => isPublicPackage(pkg.manifest)).filter((pkg) => wanted === null || wanted.has(pkg.id));
    const report = reportEnvelope("install-smoke", {
        dshSpec,
        dshResolvedVersion: resolvedVersion,
        packages: []
    });
    if (packages.length === 0) {
        report.packages.push({
            id: "(selection)",
            name: null,
            version: null,
            checks: [{ id: "SELECT-01", status: "fail", detail: "no public packages matched the requested selection" }]
        });
    }
    for (const pkg of packages) {
        const recorder = makeRecorder();
        const homeToClean = path.join(work, "homes", pkg.id.replace(/[^A-Za-z0-9._-]+/g, "-"));
        try {
            const result = await checkPackage({ pkg, root, dshBin, workRoot: work, record: recorder.record, checks: recorder.checks });
            report.packages.push(result ?? { id: pkg.id, name: pkg.manifest.name, version: pkg.manifest.version, checks: recorder.checks });
        } finally {
            try { fs.rmSync(homeToClean, { recursive: true, force: true }); } catch { /* best effort */ }
        }
    }
    const allChecks = report.packages.flatMap((pkg) => pkg.checks.map((check) => ({ ...check, package: pkg.id })));
    const failed = allChecks.filter((check) => check.status === "fail");
    report.summary = { dshSpec, dshResolvedVersion: resolvedVersion, packages: report.packages.length, checks: allChecks.length, passed: allChecks.length - failed.length, failed: failed.length };
    printSmoke(report);
    writeJsonReport(report, reportPath);
    appendStepSummary([
        `## Install + boot smoke (DSH ${dshSpec} -> ${resolvedVersion ?? "unknown"})`,
        "",
        `packages: ${report.summary.packages}, checks: ${report.summary.checks}, pass: ${report.summary.passed}, fail: ${report.summary.failed}`,
        "",
        ...report.packages.flatMap((pkg) => pkg.checks.filter((check) => check.status === "fail").map((check) => `- FAIL [${pkg.id}] ${check.id}: ${check.detail}`))
    ]);
    if (cleanupRoot) {
        try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* best effort */ }
    }
    return { report, exitCode: failed.length === 0 ? 0 : 1 };
}

function printSmoke(report) {
    for (const pkg of report.packages) {
        for (const check of pkg.checks) {
            console.log(`${check.status === "pass" ? "PASS" : "FAIL"}  [${pkg.id}] ${check.id} ${check.detail}`);
        }
    }
    console.log(`RESULT install-smoke(${report.dshSpec}): packages=${report.summary.packages} checks=${report.summary.checks} pass=${report.summary.passed} fail=${report.summary.failed}`);
}

async function main() {
    const args = process.argv.slice(2);
    let root = REPO_ROOT;
    let dshBin = process.env.DSH_BIN ?? null;
    let dshSpec = process.env.DSH_SPEC ?? "unknown";
    let reportPath = null;
    let packageFilter = null;
    let workRoot = null;
    for (let index = 0; index < args.length; index += 1) {
        const arg = args[index];
        if (arg === "--root") { root = path.resolve(args[++index]); }
        else if (arg === "--dsh-bin") { dshBin = path.resolve(args[++index]); }
        else if (arg === "--dsh-spec") { dshSpec = args[++index]; }
        else if (arg === "--report") { reportPath = args[++index]; }
        else if (arg === "--package") { (packageFilter ??= []).push(args[++index]); }
        else if (arg === "--packages") { packageFilter = [...(packageFilter ?? []), ...args[++index].split(",").map((value) => value.trim()).filter(Boolean)]; }
        else if (arg === "--work-root") { workRoot = path.resolve(args[++index]); }
    }
    const result = await smokeInstall({ root, dshBin, dshSpec, reportPath, packageFilter, workRoot });
    process.exitCode = result.exitCode;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) await main();
