#!/usr/bin/env node
// Self-test for the CI gates: bad samples must fail, good sample must pass.
// Run: node tools/ci/test/run.mjs [--dsh-bin <path>]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { REPO_ROOT, minimumVersionOfRange, runSync } from "../lib.mjs";
import { checkRepository } from "../check-artifacts.mjs";
import { smokeInstall } from "../smoke-install.mjs";
import { computeMatrix, resolveCompatWindow } from "../host-matrix.mjs";

let pass = 0;
let fail = 0;
function assert(name, ok, detail = "") {
    if (ok) { pass += 1; console.log(`PASS  ${name}${detail ? " :: " + detail : ""}`); }
    else { fail += 1; console.log(`FAIL  ${name}${detail ? " :: " + detail : ""}`); }
}

const README_EN_HEAD = (name) => [
    `# ${name}`,
    "",
    `[![npm](https://img.shields.io/npm/v/${name}.svg)](https://www.npmjs.com/package/${name})`,
    `[![license](https://img.shields.io/npm/l/${name}.svg)](LICENSE)`,
    "[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)",
    "[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)",
    "",
    "**English** | [简体中文](README.zh-CN.md)",
    "",
    "## For users",
    "",
    "Fixture package.",
    "",
    "## For developers",
    "",
    "Fixture package."
].join("\n");
const README_ZH_HEAD = (name) => [
    `# ${name}`,
    "",
    `[![npm](https://img.shields.io/npm/v/${name}.svg)](https://www.npmjs.com/package/${name})`,
    `[![license](https://img.shields.io/npm/l/${name}.svg)](LICENSE)`,
    "[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)",
    "[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)",
    "",
    "[English](README.md) | **简体中文**",
    "",
    "## 面向用户",
    "",
    "夹具包。",
    "",
    "## 面向开发者",
    "",
    "夹具包。"
].join("\n");

function baseManifest(name, extra = {}) {
    return {
        name,
        version: "1.0.0",
        license: "MIT",
        author: "Fixture",
        type: "module",
        main: "./index.js",
        files: ["index.js", "cordis.patch.yml", "README.md", "README.zh-CN.md", "LICENSE"],
        keywords: ["dsh-plugin"],
        engines: { node: "^22.19.0 || >=24.0.0", dsh: ">=0.4.0-rc.2 <0.5.0-0" },
        dsh: { manifestVersion: 1, bundle: { patch: "./cordis.patch.yml" }, capabilities: { host: ["logger"] } },
        ...extra
    };
}

function writePackage(root, id, options = {}) {
    const dir = path.join(root, id);
    fs.mkdirSync(dir, { recursive: true });
    const name = options.name ?? "@dinwlooc/dsh-ci-fixture-" + id;
    const manifest = options.manifest ?? baseManifest(name);
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
    fs.writeFileSync(path.join(dir, "LICENSE"), fs.readFileSync(path.join(REPO_ROOT, "LICENSE"), "utf8"));
    const readme = options.readme ?? { en: README_EN_HEAD(name), zh: README_ZH_HEAD(name) };
    if (readme.en !== null) fs.writeFileSync(path.join(dir, "README.md"), readme.en);
    if (readme.zh !== null) fs.writeFileSync(path.join(dir, "README.zh-CN.md"), readme.zh);
    if (options.patch !== null) {
        fs.writeFileSync(path.join(dir, "cordis.patch.yml"), options.patch ?? `- insert:\n    - id: ${id}\n      name: '${name}'\n`);
    }
    if (options.index !== null) fs.writeFileSync(path.join(dir, "index.js"), options.index ?? "export const fixture = 1;\n");
    for (const [relative, text] of Object.entries(options.extraFiles ?? {})) {
        const target = path.join(dir, relative);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, text);
    }
    return { dir, name, manifest };
}

function makeFixtureRoot() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-ci-self-test-"));
    fs.writeFileSync(path.join(root, "LICENSE"), fs.readFileSync(path.join(REPO_ROOT, "LICENSE"), "utf8"));
    fs.writeFileSync(path.join(root, "README.md"), "# fixture\n\n## For users\n\n## For developers\n");
    fs.writeFileSync(path.join(root, "README.zh-CN.md"), "# fixture\n\n## 面向用户\n\n## 面向开发者\n");
    runSync("git", ["init", "--quiet", root], { timeout: 15000 });
    return root;
}

function failedIds(pkgReport) {
    return new Set((pkgReport?.checks ?? []).filter((check) => check.status === "fail").map((check) => check.id));
}

async function testStatic() {
    const root = makeFixtureRoot();
    try {
        const goodName = "@dinwlooc/dsh-ci-fixture-good";
        writePackage(root, "good", { name: goodName });
        writePackage(root, "bad-missing-file", {
            name: "@dinwlooc/dsh-ci-fixture-missing",
            manifest: (() => { const m = baseManifest("@dinwlooc/dsh-ci-fixture-missing"); m.files = ["index.js", "cordis.patch.yml", "README.md", "LICENSE"]; return m; })(),
            readme: { en: README_EN_HEAD("@dinwlooc/dsh-ci-fixture-missing"), zh: null }
        });
        writePackage(root, "bad-forbidden", {
            name: "@dinwlooc/dsh-ci-fixture-forbidden",
            manifest: (() => { const m = baseManifest("@dinwlooc/dsh-ci-fixture-forbidden"); m.files = [...m.files, "tools/ci/leak.txt"]; return m; })(),
            extraFiles: { "tools/ci/leak.txt": "leak\n" }
        });
        const badOmissionName = "@dinwlooc/dsh-ci-fixture-files-field";
        writePackage(root, "bad-files-omission", {
            name: badOmissionName,
            manifest: (() => { const m = baseManifest(badOmissionName); m.files = ["index.js", "cordis.patch.yml"]; return m; })()
        });
        writePackage(root, "bad-syntax", { index: "export const = ;\n" });
        writePackage(root, "bad-import", { index: "import './missing.js';\n" });
        writePackage(root, "bad-bare", { index: "import leftPad from 'left-pad';\nexport const x = leftPad;\n" });
        const badReadmeName = "@dinwlooc/dsh-ci-fixture-readme";
        writePackage(root, "bad-readme", {
            name: badReadmeName,
            readme: { en: README_EN_HEAD(badReadmeName).replace(`[![license](https://img.shields.io/npm/l/${badReadmeName}.svg)](LICENSE)\n`, ""), zh: README_ZH_HEAD(badReadmeName) }
        });
        const badPatchName = "@dinwlooc/dsh-ci-fixture-patch";
        writePackage(root, "bad-patch", { name: badPatchName, patch: "- insert:\n    - id: bad-patch\n      name: '@dinwlooc/wrong'\n" });
        const badLicName = "@dinwlooc/dsh-ci-fixture-license";
        const badLic = writePackage(root, "bad-license", { name: badLicName });
        fs.writeFileSync(path.join(badLic.dir, "LICENSE"), "not MIT\n");
        const badLeakName = "@dinwlooc/dsh-ci-fixture-leak";
        writePackage(root, "bad-leak", { name: badLeakName, index: "export const p = '/Users/alice/x';\n" });
        const report = await checkRepository(root);
        const byId = new Map(report.packages.map((pkg) => [pkg.id, pkg]));
        assert("static good sample passes", failedIds(byId.get("good")).size === 0, [...failedIds(byId.get("good"))].join(","));
        const cases = [
            ["bad-missing-file", "PACK-02"],
            ["bad-forbidden", "PACK-04"],
            ["bad-files-omission", "PACK-03b"],
            ["bad-syntax", "SYN-01"],
            ["bad-import", "IMP-01"],
            ["bad-bare", "IMP-02"],
            ["bad-readme", "README-01"],
            ["bad-patch", "PATCH-01"],
            ["bad-license", "LIC-01"],
            ["bad-leak", "LEAK-01"]
        ];
        for (const [id, rule] of cases) {
            const ids = failedIds(byId.get(id));
            assert(`${id} fails ${rule}`, ids.has(rule), [...ids].join(","));
        }
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
}

async function testInstallSmokeBadSample(dshBin) {
    const root = makeFixtureRoot();
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-ci-self-smoke-"));
    try {
        const name = "@dinwlooc/dsh-ci-fixture-activation";
        writePackage(root, "bad-activation", {
            name,
            index: "export function apply() { throw new Error('ci bad activation fixture'); }\n"
        });
        const result = await smokeInstall({ root, dshBin, dshSpec: "bad-sample", workRoot: work, packageFilter: ["bad-activation"] });
        const report = result.report;
        const pkg = report.packages[0];
        const ids = failedIds(pkg);
        assert("install-smoke bad activation fixture exits nonzero", result.exitCode !== 0, `exit=${result.exitCode}`);
        assert("install-smoke bad activation fixture fails boot/proof", ids.has("BOOT-01") || ids.has("PROOF-01"), [...ids].join(","));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
        fs.rmSync(work, { recursive: true, force: true });
    }
}

async function testHostMatrix() {
    const tags = { latest: "0.4.0-rc.2", next: "0.4.0-rc.2", alpha: "0.4.1-alpha.2", stage: "0.9.0-stage.1" };
    const window = resolveCompatWindow({ tagsOverride: tags });
    assert("host-matrix window picks latest official", window.latestOfficial === "0.4.0-rc.2", JSON.stringify(window));
    assert("host-matrix window ignores stage and picks highest test build", window.latestTest === "0.4.1-alpha.2", JSON.stringify(window));
    assert("host-matrix rejects branch without lower bound", minimumVersionOfRange(">=0.4.0-rc.2 || <0.5.0-0") === null, String(minimumVersionOfRange(">=0.4.0-rc.2 || <0.5.0-0")));
    assert("host-matrix rejects strict lower bound", minimumVersionOfRange(">0.4.0-rc.2") === null, String(minimumVersionOfRange(">0.4.0-rc.2")));
    assert("host-matrix parses bounded range minimum", minimumVersionOfRange(">=0.4.0-rc.2 <0.5.0-0") === "0.4.0-rc.2", String(minimumVersionOfRange(">=0.4.0-rc.2 <0.5.0-0")));
    const root = makeFixtureRoot();
    try {
        writePackage(root, "good", { name: "@dinwlooc/dsh-ci-fixture-matrix" });
        const matrix = computeMatrix({ root, latestOverride: "0.4.0-rc.2", latestTestOverride: "0.4.1-alpha.2" });
        const labels = matrix.include.map((entry) => entry.label);
        assert("host-matrix emits latest and latest test entries", labels.includes("latest") && labels.some((label) => label.startsWith("test-")), labels.join(","));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
    const rootBadMin = makeFixtureRoot();
    try {
        const name = "@dinwlooc/dsh-ci-fixture-matrix-old";
        writePackage(rootBadMin, "old-min", {
            name,
            manifest: (() => { const m = baseManifest(name); m.engines.dsh = ">=0.3.0-rc.4 <0.5.0-0"; return m; })()
        });
        let threw = false;
        try { computeMatrix({ root: rootBadMin, latestOverride: "0.4.0-rc.2", latestTestOverride: "0.4.1-alpha.2" }); } catch { threw = true; }
        assert("host-matrix rejects declared minimum below latest official", threw);
    } finally {
        fs.rmSync(rootBadMin, { recursive: true, force: true });
    }
    const rootBadTest = makeFixtureRoot();
    try {
        const name = "@dinwlooc/dsh-ci-fixture-matrix-cap";
        writePackage(rootBadTest, "old-cap", {
            name,
            manifest: (() => { const m = baseManifest(name); m.engines.dsh = ">=0.4.0-rc.2 <0.4.1-0"; return m; })()
        });
        let threw = false;
        try { computeMatrix({ root: rootBadTest, latestOverride: "0.4.0-rc.2", latestTestOverride: "0.4.1-alpha.2" }); } catch { threw = true; }
        assert("host-matrix rejects range that misses latest test build", threw);
    } finally {
        fs.rmSync(rootBadTest, { recursive: true, force: true });
    }
}

async function main() {
    const args = process.argv.slice(2);
    let dshBin = null;
    for (let index = 0; index < args.length; index += 1) {
        if (args[index] === "--dsh-bin") dshBin = path.resolve(args[++index]);
    }
    await testStatic();
    await testHostMatrix();
    if (dshBin !== null) await testInstallSmokeBadSample(dshBin);
    console.log(`RESULT ci-self-test: pass=${pass} fail=${fail}`);
    process.exitCode = fail === 0 ? 0 : 1;
}

await main();
