#!/usr/bin/env node
// Static release-artifact gate for dsh-plugins.
//
// Scope: the artifacts users receive (each package's packed file list, manifest,
// bundle patch, entry graph, README pair, licence) plus repository hygiene.
// Business fixtures are not run here. Repo-level consistency fixtures
// (version-declarations, officer-kit-consistency, route-auth) stay in test/
// and are invoked separately by CI; this gate does not restate their rules.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { builtinModules } from "node:module";
import {
    DEFAULTS,
    REPO_ROOT,
    appendStepSummary,
    discoverPackages,
    extractImportSpecifiers,
    filesEntryMatches,
    isPublicPackage,
    isRelativeSpecifier,
    minimumVersionOfRange,
    normalizeLineEndings,
    npmPackDryRun,
    packageNameOf,
    reportEnvelope,
    resolveRelativeInPack,
    runPool,
    runSync,
    writeJsonReport
} from "./lib.mjs";

const BUILTINS = new Set([...builtinModules, ...builtinModules.map((name) => "node:" + name)]);

function makeRecorder() {
    const checks = [];
    const record = (id, ok, detail) => {
        checks.push({ id, status: ok ? "pass" : "fail", detail: String(detail ?? "") });
        return ok;
    };
    return { checks, record };
}

function normaliseTarget(target) {
    return target.replace(/\\/g, "/").replace(/^\.\//, "");
}

function collectExportTargets(value, out = []) {
    if (typeof value === "string") {
        if (value.startsWith("./") && !value.includes("*")) out.push(normaliseTarget(value));
    } else if (value && typeof value === "object") {
        for (const nested of Object.values(value)) collectExportTargets(nested, out);
    }
    return out;
}

function checkReadmeLanguage(lines, language, manifest, packageDir) {
    const failures = [];
    const fail = (name, detail) => failures.push(`${name}: ${detail}`);
    const title = (lines[0] ?? "").trim();
    const allowedTitles = new Set([manifest.name, path.basename(packageDir)]);
    if (!/^# \S/.test(title)) fail("title", "first line is not a level-1 title");
    else if (!allowedTitles.has(title.slice(2).trim())) fail("title", `"${title}" is neither package name nor directory name`);
    const expectedSwitch = language === "zh" ? DEFAULTS.readme.zhSwitch : DEFAULTS.readme.enSwitch;
    const switchIndex = lines.findIndex((line) => line === expectedSwitch);
    if (switchIndex < 0) fail("lang-switch", "language switch line missing or not exact");
    if (switchIndex >= 0) {
        const badgeRegion = lines.slice(1, switchIndex);
        const badgeLines = badgeRegion.filter((line) => line.trim() !== "");
        if (badgeLines.length === 0) fail("badges", "no badge lines before the language switch");
        else {
            const firstBadge = badgeRegion.findIndex((line) => line.trim() !== "");
            const lastBadge = badgeRegion.length - 1 - [...badgeRegion].reverse().findIndex((line) => line.trim() !== "");
            if (badgeRegion.slice(firstBadge, lastBadge + 1).some((line) => line.trim() === "")) fail("badges", "blank line inside the badge block");
            if (badgeLines.some((line) => !line.includes("[!["))) fail("badges", "non-badge line in the badge block");
            if (badgeLines.some((line) => (line.match(/\[!\[/g) ?? []).length !== 1)) fail("badges", "put each badge on its own line");
            const indexOf = (pattern) => badgeLines.findIndex((line) => pattern.test(line));
            const npmIndex = indexOf(/img\.shields\.io\/npm\/v\//);
            const licenseIndex = indexOf(/img\.shields\.io\/(npm\/l|github\/license)\//);
            const repoIndex = badgeLines.indexOf(DEFAULTS.readme.repositoryBadge);
            const topicIndex = badgeLines.indexOf(DEFAULTS.readme.topicBadge);
            if (repoIndex < 0) fail("badges", "repository badge missing or not exact");
            if (topicIndex < 0) fail("badges", "dsh-plugin topic badge missing or not exact");
            if (licenseIndex < 0) fail("badges", "license badge missing");
            const isPublic = isPublicPackage(manifest);
            if (isPublic) {
                const expectedNpm = `[![npm](https://img.shields.io/npm/v/${manifest.name}.svg)](https://www.npmjs.com/package/${manifest.name})`;
                if (!badgeLines.includes(expectedNpm)) fail("badges", "npm version badge missing or not in the standard form");
                const expectedPrefix = `[![license](https://img.shields.io/npm/l/${manifest.name}.svg)](`;
                if (licenseIndex >= 0 && !badgeLines[licenseIndex].startsWith(expectedPrefix)) fail("badges", "published package must use the npm licence badge");
            } else if (licenseIndex >= 0) {
                if (!badgeLines[licenseIndex].startsWith("[![license](https://img.shields.io/github/license/Dinwlooc/dsh-plugins.svg)](")) fail("badges", "internal package must use the repository licence badge");
            }
            const licenseLine = badgeLines[licenseIndex] ?? "";
            const linkMatches = [...licenseLine.matchAll(/\]\(([^)]+)\)/g)];
            const target = linkMatches.length > 0 ? linkMatches[linkMatches.length - 1][1] : null;
            if (target !== null && !/^https?:/.test(target) && !fs.existsSync(path.resolve(packageDir, target))) fail("licence-link", `badge link target ${target} does not exist`);
            const order = [npmIndex, licenseIndex, repoIndex, topicIndex].filter((index) => index >= 0);
            for (let i = 1; i < order.length; i += 1) {
                if (order[i] < order[i - 1]) fail("badge-order", "expected npm, licence, repository, dsh-plugin order");
            }
        }
        if (lines[switchIndex - 1] !== "") fail("spacing", "expected a blank line before the language switch");
        if (switchIndex + 1 < lines.length && lines[switchIndex + 1] !== "") fail("spacing", "expected a blank line after the language switch");
    }
    const sections = language === "zh" ? DEFAULTS.readme.zhSections : DEFAULTS.readme.enSections;
    const firstIndex = lines.indexOf(sections[0]);
    const secondIndex = lines.indexOf(sections[1]);
    if (firstIndex < 0) fail("sections", `missing "${sections[0]}"`);
    if (secondIndex < 0) fail("sections", `missing "${sections[1]}"`);
    if (firstIndex >= 0 && secondIndex >= 0 && firstIndex > secondIndex) fail("sections", "audience sections are out of order");
    if (lines.some((line) => /^## (中文|English)\s*$/.test(line))) fail("sections", "wrapper heading is forbidden");
    return failures;
}

async function checkPackage(pkg, root) {
    const { manifest } = pkg;
    const { checks, record } = makeRecorder();
    const publicPkg = isPublicPackage(manifest);
    const isSemver = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(String(manifest.version ?? ""));
    const nameOk = typeof manifest.name === "string" && /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/.test(manifest.name);
    record("MAN-01", nameOk, `name=${manifest.name}`);
    record("MAN-02", isSemver, `version=${manifest.version}`);
    record("MAN-03", manifest.dsh?.bundle?.patch === "./cordis.patch.yml", `dsh.bundle.patch=${manifest.dsh?.bundle?.patch}`);
    record("MAN-04", manifest.dsh?.capabilities !== undefined && typeof manifest.dsh.capabilities === "object", "dsh.capabilities declared");
    if (publicPkg) {
        const hygiene = [];
        if (!manifest.license) hygiene.push("license");
        if (!manifest.author) hygiene.push("author");
        if (!Array.isArray(manifest.keywords) || !manifest.keywords.includes("dsh-plugin")) hygiene.push("keywords dsh-plugin");
        if (!manifest.engines?.dsh) hygiene.push("engines.dsh");
        record("PUB-01", hygiene.length === 0, hygiene.length === 0 ? "publish metadata complete" : "missing " + hygiene.join(", "));
        const prefixed = manifest.name.includes("dsh-") || DEFAULTS.publicNamePrefixExempt.includes(manifest.name);
        record("PUB-02", prefixed, `name=${manifest.name}`);
        if (manifest.version === "0.0.0-stage" || manifest.version === "0.0.0-stage.1") record("PUB-03", false, "placeholder 0.0.0-stage version is not publishable");
    }
    const clientTargets = new Set(collectExportTargets(manifest.exports?.["./client"]));
    const clientDeclared = manifest.dsh?.client !== undefined || manifest.exports?.["./client"] !== undefined || fs.existsSync(path.join(pkg.dir, "client.js"));
    if (clientDeclared) {
        const hasClientExport = manifest.exports?.["./client"] !== undefined;
        const hasClientConfig = manifest.dsh?.client !== undefined;
        record("UI-01", hasClientExport && hasClientConfig, `exports["./client"]=${hasClientExport} dsh.client=${hasClientConfig}`);
    }
    const pack = npmPackDryRun(pkg.dir);
    if (!pack.ok) {
        record("PACK-01", false, pack.detail);
        return { id: pkg.id, name: manifest.name, version: manifest.version, private: !publicPkg, packFiles: [], checks };
    }
    record("PACK-01", true, `${pack.filename} ${pack.files.length} files`);
    const packedSet = new Set(pack.files);
    const mainTarget = typeof manifest.main === "string" ? normaliseTarget(manifest.main) : undefined;
    const exportTargets = collectExportTargets(manifest.exports);
    const binTargets = [];
    if (manifest.bin) {
        const bins = typeof manifest.bin === "string" ? [manifest.bin] : Object.values(manifest.bin);
        for (const bin of bins) if (typeof bin === "string") binTargets.push(normaliseTarget(bin));
    }
    const required = [...(publicPkg ? DEFAULTS.requiredPublicFiles : DEFAULTS.requiredPrivateFiles)];
    if (mainTarget) required.push(mainTarget);
    required.push(...exportTargets);
    if (manifest.dsh?.bundle?.patch) required.push(normaliseTarget(manifest.dsh.bundle.patch));
    required.push(...binTargets);
    const missingRequired = [...new Set(required)].filter((file) => !packedSet.has(file));
    record("PACK-02", missingRequired.length === 0, missingRequired.length === 0 ? "required release files present" : "missing from tarball: " + missingRequired.join(", "));
    const filesField = Array.isArray(manifest.files) ? manifest.files : [];
    const unmatchedFiles = filesField.filter((entry) => !filesEntryMatches(entry, pack.files));
    record("PACK-03", filesField.length > 0 && unmatchedFiles.length === 0, unmatchedFiles.length === 0 ? "files entries resolve in tarball" : "files entries match nothing: " + unmatchedFiles.join(", "));
    const filesNeeded = ["README.md", "README.zh-CN.md", "cordis.patch.yml"];
    if (publicPkg) filesNeeded.push("LICENSE");
    if (fs.existsSync(path.join(pkg.dir, "THIRD_PARTY_NOTICES.md"))) filesNeeded.push("THIRD_PARTY_NOTICES.md");
    const filesMissing = [];
    for (const needed of filesNeeded) {
        if (!filesField.some((entry) => filesEntryMatches(entry, [needed]))) filesMissing.push(needed);
    }
    const fieldTargets = [...(mainTarget ? [mainTarget] : []), ...exportTargets.filter((target) => target !== "package.json"), ...binTargets];
    for (const target of fieldTargets) {
        if (!filesField.some((entry) => filesEntryMatches(entry, [target]))) filesMissing.push(target);
    }
    record("PACK-03b", filesMissing.length === 0, filesMissing.length === 0 ? "files field covers required files and entries" : "files field misses " + [...new Set(filesMissing)].join(", "));
    const forbiddenPresent = pack.files.filter((file) => DEFAULTS.forbiddenPackedPaths.some((pattern) => pattern.test(file)));
    record("PACK-04", forbiddenPresent.length === 0, forbiddenPresent.length === 0 ? "no repository-management files in tarball" : "forbidden paths packed: " + forbiddenPresent.slice(0, 10).join(", "));
    const scriptFiles = pack.files.filter((file) => /\.(js|mjs|cjs)$/.test(file));
    const syntaxErrors = [];
    await runPool(scriptFiles, async (file) => {
        const result = runSync(process.execPath, ["--check", path.join(pkg.dir, file)], { timeout: 15000 });
        if (result.status !== 0) syntaxErrors.push(`${file}: ${(result.stderr || result.stdout).trim().split(/\r?\n/).slice(0, 3).join(" | ")}`);
    }, DEFAULTS.nodeCheckConcurrency);
    record("SYN-01", syntaxErrors.length === 0, syntaxErrors.length === 0 ? `node --check passed for ${scriptFiles.length} files` : syntaxErrors.slice(0, 5).join(" ;; "));
    const missingRelative = [];
    const undeclaredBare = [];
    const declared = new Set([...(Object.keys(manifest.dependencies ?? {})), ...(Object.keys(manifest.peerDependencies ?? {}))]);
    const hostProvided = new Set(DEFAULTS.hostProvidedBareImports);
    for (const file of scriptFiles) {
        const source = fs.readFileSync(path.join(pkg.dir, file), "utf8");
        for (const specifier of extractImportSpecifiers(source)) {
            if (!/^[A-Za-z0-9@._~:/-]+$/.test(specifier)) continue;
            if (isRelativeSpecifier(specifier)) {
                if (!resolveRelativeInPack(file, specifier, packedSet)) missingRelative.push(`${file} -> ${specifier}`);
                continue;
            }
            if (specifier.startsWith("node:")) continue;
            const pkgName = packageNameOf(specifier);
            if (BUILTINS.has(pkgName) || pkgName === manifest.name) continue;
            if (clientTargets.has(file)) continue;
            if (hostProvided.has(pkgName)) continue;
            if (!declared.has(pkgName)) undeclaredBare.push(`${file} -> ${pkgName}`);
        }
    }
    record("IMP-01", missingRelative.length === 0, missingRelative.length === 0 ? "relative imports resolve inside tarball" : missingRelative.slice(0, 8).join(", "));
    record("IMP-02", undeclaredBare.length === 0, undeclaredBare.length === 0 ? "bare imports are declared" : "undeclared: " + [...new Set(undeclaredBare)].slice(0, 8).join(", "));
    const patchPath = path.join(pkg.dir, "cordis.patch.yml");
    if (fs.existsSync(patchPath)) {
        const text = fs.readFileSync(patchPath, "utf8");
        const lines = text.split(/\r?\n/);
        const raw = lines.filter((line) => line.trim() !== "" && !line.trim().startsWith("#"));
        const hasTab = lines.some((line) => line.startsWith("\t"));
        const insertIndex = raw.findIndex((line) => /^-\s+insert:\s*$/.test(line));
        const idLines = raw.map((line) => ({ line, match: /^(\s*)-\s+id:\s*(\S+)/.exec(line) })).filter((entry) => entry.match !== null);
        const minIndent = idLines.length > 0 ? Math.min(...idLines.map((entry) => entry.match[1].length)) : -1;
        const topIds = idLines.filter((entry) => entry.match[1].length === minIndent);
        const topNames = [];
        for (let index = 0; index < raw.length; index += 1) {
            const idMatch = /^(\s*)-\s+id:\s*\S/.exec(raw[index]);
            if (idMatch === null || idMatch[1].length !== minIndent) continue;
            for (let next = index + 1; next < raw.length; next += 1) {
                const line = raw[next];
                const nextId = /^(\s*)-\s+id:/.exec(line);
                if (nextId !== null && nextId[1].length <= minIndent) break;
                if (/^\s+config:/.test(line)) break;
                const nameMatch = /^(\s*)name:\s*(.+?)\s*$/.exec(line);
                if (nameMatch !== null && nameMatch[1].length === minIndent + 2) {
                    topNames.push(nameMatch[2].replace(/^['"]|['"]$/g, ""));
                    break;
                }
            }
        }
        const nameMatches = topNames.some((name) => name === manifest.name || name.startsWith(manifest.name + "/"));
        const ok = !hasTab && insertIndex === 0 && topIds.length > 0 && nameMatches;
        record("PATCH-01", ok, `insert=${insertIndex === 0} ids=${topIds.length} names=${JSON.stringify(topNames)}`);
    } else {
        record("PATCH-01", false, "cordis.patch.yml missing");
    }
    const readmeFailures = [];
    for (const [language, file] of [["en", "README.md"], ["zh", "README.zh-CN.md"]]) {
        const absolute = path.join(pkg.dir, file);
        if (!fs.existsSync(absolute)) { readmeFailures.push(`${file}: missing`); continue; }
        const text = fs.readFileSync(absolute, "utf8");
        const lines = text.split(/\r?\n/);
        for (const failure of checkReadmeLanguage(lines, language, manifest, pkg.dir)) readmeFailures.push(`${file} ${failure}`);
    }
    record("README-01", readmeFailures.length === 0, readmeFailures.length === 0 ? "README pair follows the repository format standard" : readmeFailures.slice(0, 10).join(" ;; "));
    if (publicPkg) {
        const rootLicense = path.join(root, "LICENSE");
        const packageLicense = path.join(pkg.dir, "LICENSE");
        let licenceOk = fs.existsSync(packageLicense);
        if (licenceOk && fs.existsSync(rootLicense)) {
            licenceOk = normalizeLineEndings(fs.readFileSync(packageLicense, "utf8")) === normalizeLineEndings(fs.readFileSync(rootLicense, "utf8"));
        }
        record("LIC-01", licenceOk, licenceOk ? "LICENSE present and matches root MIT text" : "LICENSE missing or differs from root MIT text");
    }
    const textFiles = pack.files.filter((file) => /\.(js|mjs|cjs|json|md|yml|yaml|txt)$/.test(file));
    const leaks = [];
    for (const file of textFiles) {
        const text = fs.readFileSync(path.join(pkg.dir, file), "utf8");
        for (const match of text.matchAll(/(?:[A-Za-z]:\\Users\\|\/Users\/[A-Za-z0-9._-]+\/|\/home\/[A-Za-z0-9._-]+\/)/g)) {
            leaks.push(`${file}: ${match[0]}`);
        }
    }
    record("LEAK-01", leaks.length === 0, leaks.length === 0 ? "no local user paths in packed text files" : leaks.slice(0, 5).join(", "));
    return {
        id: pkg.id,
        name: manifest.name,
        version: manifest.version,
        private: !publicPkg,
        enginesResolved: publicPkg && manifest.engines?.dsh ? { dshRange: manifest.engines.dsh, dshMin: minimumVersionOfRange(manifest.engines.dsh), nodeRange: manifest.engines?.node ?? null } : null,
        tarball: { filename: pack.filename, shasum: pack.shasum, integrity: pack.integrity, size: pack.size, unpackedSize: pack.unpackedSize },
        packFiles: pack.files,
        checks
    };
}

function checkRepositoryHygiene(root, record) {
    if (!fs.existsSync(path.join(root, ".git"))) {
        record("REPO-01", false, "not a git checkout; cannot inspect tracked files");
        return;
    }
    const listed = runSync("git", ["-C", root, "ls-files"], { timeout: 30000 });
    if (listed.status !== 0) {
        record("REPO-01", false, `git ls-files failed: ${(listed.stderr || "").trim().slice(0, 200)}`);
        return;
    }
    const tracked = listed.stdout.split(/\r?\n/).filter(Boolean);
    const forbidden = tracked.filter((file) => /(^|\/)node_modules\//.test(file) || /(^|\/)dist\//.test(file) || /\.tgz$/.test(file) || /\.log$/.test(file) || /^\.tmp\//.test(file) || file.startsWith("%SystemDrive%/"));
    record("REPO-01", forbidden.length === 0, forbidden.length === 0 ? `${tracked.length} tracked files carry no ignored build artifacts` : "tracked artifacts: " + forbidden.slice(0, 8).join(", "));
    const conflicts = [];
    for (const file of tracked) {
        if (!/\.(js|mjs|cjs|json|md|yml|yaml|txt|ts)$/.test(file)) continue;
        const absolute = path.join(root, file);
        if (!fs.existsSync(absolute)) continue;
        const text = fs.readFileSync(absolute, "utf8");
        if (/^<<<<<<< /m.test(text) || /^>>>>>>> /m.test(text)) conflicts.push(file);
    }
    record("REPO-02", conflicts.length === 0, conflicts.length === 0 ? "no merge-conflict markers in tracked text files" : conflicts.slice(0, 8).join(", "));
}

function checkRootReadme(root, record) {
    const enPath = path.join(root, "README.md");
    const zhPath = path.join(root, "README.zh-CN.md");
    if (!fs.existsSync(enPath) || !fs.existsSync(zhPath)) {
        record("ROOT-01", false, "root README.md / README.zh-CN.md missing");
        return;
    }
    const en = fs.readFileSync(enPath, "utf8").split(/\r?\n/);
    const zh = fs.readFileSync(zhPath, "utf8").split(/\r?\n/);
    const enOk = en.indexOf("## For users") >= 0 && en.indexOf("## For developers") > en.indexOf("## For users");
    const zhOk = zh.indexOf("## 面向用户") >= 0 && zh.indexOf("## 面向开发者") > zh.indexOf("## 面向用户");
    record("ROOT-01", enOk && zhOk, "root README audience sections in order");
}

export async function checkRepository(root = REPO_ROOT) {
    const packages = discoverPackages(root);
    const report = reportEnvelope("static", { packages: [], rootChecks: [] });
    const rootRecorder = makeRecorder();
    for (const pkg of packages) report.packages.push(await checkPackage(pkg, root));
    checkRepositoryHygiene(root, rootRecorder.record);
    checkRootReadme(root, rootRecorder.record);
    report.rootChecks = rootRecorder.checks;
    const allChecks = [
        ...report.packages.flatMap((pkg) => pkg.checks.map((check) => ({ ...check, package: pkg.id }))),
        ...rootRecorder.checks.map((check) => ({ ...check, package: "(repository)" }))
    ];
    const failed = allChecks.filter((check) => check.status === "fail");
    report.summary = { packages: report.packages.length, checks: allChecks.length, failed: failed.length, passed: allChecks.length - failed.length };
    return report;
}

function printReport(report) {
    for (const pkg of report.packages) {
        for (const check of pkg.checks) {
            console.log(`${check.status === "pass" ? "PASS" : "FAIL"}  [${pkg.id}] ${check.id} ${check.detail}`);
        }
    }
    for (const check of report.rootChecks) {
        console.log(`${check.status === "pass" ? "PASS" : "FAIL"}  [repository] ${check.id} ${check.detail}`);
    }
    console.log(`RESULT static-gate: packages=${report.summary.packages} checks=${report.summary.checks} pass=${report.summary.passed} fail=${report.summary.failed}`);
}

async function main() {
    const args = process.argv.slice(2);
    let reportPath = null;
    let root = REPO_ROOT;
    for (let index = 0; index < args.length; index += 1) {
        if (args[index] === "--report") { reportPath = args[index + 1]; index += 1; }
        else if (args[index] === "--root") { root = path.resolve(args[index + 1]); index += 1; }
    }
    const report = await checkRepository(root);
    printReport(report);
    writeJsonReport(report, reportPath);
    appendStepSummary([
        "## Static release-artifact gate",
        "",
        `packages: ${report.summary.packages}, checks: ${report.summary.checks}, pass: ${report.summary.passed}, fail: ${report.summary.failed}`,
        "",
        ...report.packages.flatMap((pkg) => pkg.checks.filter((check) => check.status === "fail").map((check) => `- FAIL [${pkg.id}] ${check.id}: ${check.detail}`)),
        ...report.rootChecks.filter((check) => check.status === "fail").map((check) => `- FAIL [repository] ${check.id}: ${check.detail}`)
    ]);
    process.exitCode = report.summary.failed === 0 ? 0 : 1;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) await main();
