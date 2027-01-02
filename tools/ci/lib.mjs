// Shared helpers for the dsh-plugins release-artifact CI gates.
// This module lives under tools/ci at the repository root and must never be packed
// into a plugin tarball; check-artifacts.mjs asserts that boundary.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CI_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(CI_DIR, "..", "..");

/** Every tunable value used by the CI gates is declared once here and echoed into reports. */
export const DEFAULTS = Object.freeze({
    reportSchemaVersion: "dsh-plugins-ci-report/v1",
    skipTopDirs: [".git", ".tmp", "node_modules", "dist", "docs", "test", "tools", "skills"],
    nestedPackageDirs: ["plugin"],
    publicNamePrefixExempt: ["@dinwlooc/godot-creator-ui"],
    forbiddenPackedPaths: [
        /^\.github\//,
        /^tools\/ci\//,
        /(^|\/)node_modules\//,
        /^\.git\//,
        /^\.tmp\//,
        /\.tgz$/,
        /\.log$/,
        /^%SystemDrive%\//
    ],
    requiredPublicFiles: ["package.json", "README.md", "README.zh-CN.md", "LICENSE", "cordis.patch.yml"],
    requiredPrivateFiles: ["package.json", "README.md", "README.zh-CN.md", "cordis.patch.yml"],
    hostProvidedBareImports: ["react", "react-dom"],
    readme: {
        enSections: ["## For users", "## For developers"],
        zhSections: ["## 面向用户", "## 面向开发者"],
        enSwitch: "**English** | [简体中文](README.zh-CN.md)",
        zhSwitch: "[English](README.md) | **简体中文**",
        repositoryBadge: "[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)",
        topicBadge: "[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)"
    },
    npmTimeoutMs: 120000,
    nodeCheckConcurrency: 4,
    hostMatrix: {
        schemaVersion: "dsh-plugins-host-matrix/v2",
        stageTags: ["stage"]
    },
    hostProbe: {
        packageName: "@deepseek-ai/dsh",
        profile: "web",
        args: ["--no-open"],
        readyPattern: /^dsh web:\s+https?:\/\//m,
        activationWarningPattern: /did not activate/i,
        bootTimeoutMs: 90000,
        postReadyGraceMs: 1500,
        installTimeoutMs: 180000,
        killTimeoutMs: 5000
    }
});

export function runSync(command, args, options = {}) {
    const result = spawnSync(command, args, {
        cwd: options.cwd,
        env: { ...process.env, ...options.env },
        encoding: "utf8",
        shell: false,
        timeout: options.timeout ?? 0,
        maxBuffer: 64 * 1024 * 1024
    });
    return {
        status: result.status,
        signal: result.signal,
        stdout: result.stdout ?? "",
        stderr: result.stderr ?? "",
        error: result.error
    };
}

export function npmCommand() {
    return process.platform === "win32" ? "npm.cmd" : "npm";
}

/** Resolve npm to a direct node invocation (npm-cli.js) so no shell or .cmd shim is spawned. */
export function npmInvocation(args) {
    const candidates = [];
    if (process.env.npm_execpath) candidates.push(process.env.npm_execpath);
    const nodeDir = path.dirname(process.execPath);
    candidates.push(path.join(nodeDir, "node_modules", "npm", "bin", "npm-cli.js"));
    candidates.push(path.join(nodeDir, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"));
    for (const candidate of candidates) {
        if (candidate && fs.existsSync(candidate)) {
            return { command: process.execPath, args: [candidate, ...args] };
        }
    }
    return { command: npmCommand(), args };
}

export function gitSha() {
    const result = runSync("git", ["-C", REPO_ROOT, "rev-parse", "HEAD"], { timeout: 15000 });
    return result.status === 0 ? result.stdout.trim() : null;
}

export function discoverPackages(root = REPO_ROOT) {
    const found = [];
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        if (entry.name.startsWith(".")) continue;
        if (DEFAULTS.skipTopDirs.includes(entry.name)) continue;
        const candidates = [path.join(root, entry.name, "package.json")];
        for (const nested of DEFAULTS.nestedPackageDirs) {
            candidates.push(path.join(root, entry.name, nested, "package.json"));
        }
        for (const manifestPath of candidates) {
            if (!fs.existsSync(manifestPath)) continue;
            const dir = path.dirname(manifestPath);
            const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
            const relDir = path.relative(root, dir).split(path.sep).join("/");
            found.push({
                id: relDir,
                dir,
                relDir,
                manifestPath,
                manifest
            });
        }
    }
    found.sort((left, right) => left.id.localeCompare(right.id));
    return found;
}

export function isPublicPackage(manifest) {
    return manifest.private !== true;
}

export function sha256(bytes) {
    return createHash("sha256").update(bytes).digest("hex");
}

export function sha256File(file) {
    return sha256(fs.readFileSync(file));
}

export function normalizeLineEndings(text) {
    return text.replace(/\r\n?/g, "\n").trimEnd();
}

export function globToRegExp(pattern) {
    let source = "";
    for (let index = 0; index < pattern.length; index += 1) {
        const char = pattern[index];
        if (char === "*") {
            if (pattern[index + 1] === "*") {
                if (pattern[index + 2] === "/") {
                    source += "(?:.*/)?";
                    index += 2;
                } else {
                    source += ".*";
                    index += 1;
                }
            } else {
                source += "[^/]*";
            }
        } else if (char === "?") {
            source += "[^/]";
        } else {
            source += char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        }
    }
    return new RegExp("^" + source + "$");
}

export function filesEntryMatches(entry, packedPaths) {
    const normalized = entry.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, "");
    if (normalized === "" || normalized === ".") return true;
    if (normalized.includes("*") || normalized.includes("?")) {
        const regex = globToRegExp(normalized);
        return packedPaths.some((packed) => regex.test(packed));
    }
    return packedPaths.some((packed) => packed === normalized || packed.startsWith(normalized + "/"));
}

export function npmPackDryRun(packageDir) {
    const invocation = npmInvocation(["pack", "--dry-run", "--json", "--ignore-scripts"]);
    const result = runSync(invocation.command, invocation.args, {
        cwd: packageDir,
        timeout: DEFAULTS.npmTimeoutMs,
        env: { npm_config_update_notifier: "false" }
    });
    if (result.error) {
        return { ok: false, detail: `npm pack could not start: ${result.error.message}` };
    }
    if (result.status !== 0) {
        return { ok: false, detail: `npm pack exited ${result.status}: ${(result.stderr || result.stdout).trim().slice(0, 500)}` };
    }
    try {
        const start = result.stdout.indexOf("[");
        const parsed = JSON.parse(result.stdout.slice(start));
        const item = Array.isArray(parsed) ? parsed[0] : parsed;
        return {
            ok: true,
            filename: item.filename,
            shasum: item.shasum,
            integrity: item.integrity,
            size: item.size,
            unpackedSize: item.unpackedSize,
            files: (item.files ?? []).map((file) => file.path)
        };
    } catch (error) {
        return { ok: false, detail: `npm pack JSON parse failed: ${error.message}` };
    }
}

export function extractImportSpecifiers(source) {
    const found = new Set();
    const patterns = [
        /(?:^|[;\s])(?:import|export)\s+(?:type\s+)?(?:[^'";]*?\sfrom\s*)?['"]([^'"]+)['"]/gm,
        /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/gm,
        /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/gm
    ];
    for (const pattern of patterns) {
        for (const match of source.matchAll(pattern)) found.add(match[1]);
    }
    return [...found];
}

export function isRelativeSpecifier(specifier) {
    return specifier === "." || specifier === ".." || specifier.startsWith("./") || specifier.startsWith("../");
}

export function packageNameOf(specifier) {
    if (specifier.startsWith("@")) {
        const parts = specifier.split("/");
        return parts.slice(0, 2).join("/");
    }
    return specifier.split("/")[0];
}

export function resolveRelativeInPack(fromPath, specifier, packedSet) {
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromPath), specifier));
    const candidates = [
        base,
        base + ".js",
        base + ".mjs",
        base + ".cjs",
        base + ".json",
        base + ".node",
        base + "/index.js",
        base + "/index.mjs",
        base + "/index.cjs",
        base + "/index.json",
        base + "/package.json"
    ];
    return candidates.some((candidate) => packedSet.has(candidate));
}

export function compareVersions(left, right) {
    const parse = (value) => {
        const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(value);
        if (match === null) return null;
        return {
            major: Number(match[1]),
            minor: Number(match[2]),
            patch: Number(match[3]),
            pre: match[4] === undefined ? [] : match[4].split(".")
        };
    };
    const a = parse(left);
    const b = parse(right);
    if (a === null || b === null) throw new Error(`invalid semver: ${left} / ${right}`);
    for (const key of ["major", "minor", "patch"]) {
        if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1;
    }
    if (a.pre.length === 0 && b.pre.length === 0) return 0;
    if (a.pre.length === 0) return 1;
    if (b.pre.length === 0) return -1;
    const length = Math.max(a.pre.length, b.pre.length);
    for (let index = 0; index < length; index += 1) {
        const leftPart = a.pre[index];
        const rightPart = b.pre[index];
        if (leftPart === undefined) return -1;
        if (rightPart === undefined) return 1;
        const leftNumeric = /^\d+$/.test(leftPart);
        const rightNumeric = /^\d+$/.test(rightPart);
        if (leftNumeric && rightNumeric) {
            if (Number(leftPart) !== Number(rightPart)) return Number(leftPart) < Number(rightPart) ? -1 : 1;
        } else if (leftNumeric !== rightNumeric) {
            return leftNumeric ? -1 : 1;
        } else if (leftPart !== rightPart) {
            return leftPart < rightPart ? -1 : 1;
        }
    }
    return 0;
}

/** Minimum version admitted by a DSH range such as ">=0.2.0-rc.2 || >=0.2.1-rc.2". */
export function minimumVersionOfRange(range) {
    const branches = String(range).split("||").map((branch) => branch.trim()).filter(Boolean);
    if (branches.length === 0) return null;
    const branchMinimums = [];
    for (const branch of branches) {
        const clauses = branch.split(/\s+/).filter(Boolean);
        let minimum = null;
        for (const clause of clauses) {
            const match = /^(>=|<=|>|<|\^|~|=)?\s*(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(clause);
            if (match === null) return null;
            const operator = match[1] ?? "=";
            if (operator === ">") return null;
            if (operator === "<" || operator === "<=") continue;
            const version = match[2];
            if (minimum === null || compareVersions(version, minimum) > 0) minimum = version;
        }
        if (minimum === null) return null;
        branchMinimums.push(minimum);
    }
    if (branchMinimums.length === 0) return null;
    return branchMinimums.reduce((left, right) => (compareVersions(left, right) <= 0 ? left : right));
}

function parseSemver(value) {
    if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(value)) return null;
    return value;
}

function satisfiesClause(version, clause) {
    const match = /^(>=|<=|>|<|\^|~|=)?\s*(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(clause);
    if (match === null || parseSemver(version) === null) return false;
    const operator = match[1] ?? "=";
    const boundary = match[2];
    if (operator === ">=") return compareVersions(version, boundary) >= 0;
    if (operator === "<=") return compareVersions(version, boundary) <= 0;
    if (operator === ">") return compareVersions(version, boundary) > 0;
    if (operator === "<") return compareVersions(version, boundary) < 0;
    if (operator === "=") return compareVersions(version, boundary) === 0;
    if (operator === "^" || operator === "~") {
        if (compareVersions(version, boundary) < 0) return false;
        const [major, minor, patch] = boundary.split("-")[0].split(".").map(Number);
        const upper = operator === "^"
            ? (major > 0 ? `${major + 1}.0.0-0` : minor > 0 ? `0.${minor + 1}.0-0` : `0.0.${patch + 1}-0`)
            : `${major}.${minor + 1}.0-0`;
        return compareVersions(version, upper) < 0;
    }
    return false;
}

/** DSH compatibility semantics: prereleases participate; \"||\" branches and whitespace clauses. */
export function satisfiesRange(version, range) {
    if (typeof range !== "string" || range.trim() === "" || parseSemver(version) === null) return false;
    return range.split("||").some((branch) => branch.trim().split(/\s+/).filter(Boolean).every((clause) => satisfiesClause(version, clause)));
}

export function npmViewDistTags(spec = "@deepseek-ai/dsh") {
    const invocation = npmInvocation(["view", spec, "dist-tags", "--json"]);
    const result = runSync(invocation.command, invocation.args, {
        timeout: DEFAULTS.npmTimeoutMs,
        env: { npm_config_update_notifier: "false" }
    });
    if (result.status !== 0) return { ok: false, detail: (result.stderr || result.stdout).trim().slice(0, 300) };
    try {
        const tags = JSON.parse(result.stdout.trim());
        if (tags === null || typeof tags !== "object" || Array.isArray(tags)) return { ok: false, detail: "dist-tags is not an object" };
        return { ok: true, tags };
    } catch (error) {
        return { ok: false, detail: result.stdout.trim().slice(0, 300) };
    }
}

export async function runPool(items, worker, concurrency) {
    const results = new Array(items.length);
    let nextIndex = 0;
    async function runner() {
        while (true) {
            const current = nextIndex;
            nextIndex += 1;
            if (current >= items.length) return;
            results[current] = await worker(items[current], current);
        }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => runner()));
    return results;
}

export function reportEnvelope(kind, extra = {}) {
    return {
        schemaVersion: DEFAULTS.reportSchemaVersion,
        kind,
        generatedAt: new Date().toISOString(),
        gitSha: gitSha(),
        runId: process.env.GITHUB_RUN_ID ?? null,
        nodeVersion: process.version,
        platform: process.platform,
        defaults: DEFAULTS,
        ...extra
    };
}

export function writeJsonReport(report, filePath) {
    if (!filePath) return;
    const absolute = path.resolve(filePath);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, JSON.stringify(report, (_key, value) => (value instanceof RegExp ? value.toString() : value), 2) + "\n", "utf8");
}

export function appendStepSummary(lines) {
    const target = process.env.GITHUB_STEP_SUMMARY;
    if (!target) return;
    fs.appendFileSync(target, lines.join("\n") + "\n", "utf8");
}

export function npmViewVersion(spec) {
    const invocation = npmInvocation(["view", spec, "version", "--json"]);
    const result = runSync(invocation.command, invocation.args, {
        timeout: DEFAULTS.npmTimeoutMs,
        env: { npm_config_update_notifier: "false" }
    });
    if (result.status !== 0) return { ok: false, detail: (result.stderr || result.stdout).trim().slice(0, 300) };
    try {
        const value = JSON.parse(result.stdout.trim());
        return { ok: true, version: typeof value === "string" ? value : String(value) };
    } catch (error) {
        return { ok: false, detail: result.stdout.trim().slice(0, 300) };
    }
}

export function findFreePort() {
    return new Promise((resolve, reject) => {
        const server = requirePortServer();
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
            const address = server.address();
            const port = typeof address === "object" && address !== null ? address.port : null;
            server.close(() => resolve(port));
        });
    });
}

import net from "node:net";
function requirePortServer() {
    return net.createServer();
}
