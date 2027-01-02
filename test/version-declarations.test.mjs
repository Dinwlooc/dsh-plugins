/**
 * Version declaration fixture for published DSH plugins in this repository.
 *
 * Run from dsh-plugins/: node test/version-declarations.test.mjs
 *
 * Mirrors DSH's compatibility check: a package's own engines.dsh decides
 * (prereleases included); dsh-* peerDependencies are only consulted when
 * engines.dsh is absent. Bad samples prove an outdated declaration fails.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TARGET_DSH_VERSIONS = ["0.4.0-rc.2", "0.4.1-alpha.2"];
const SKIP_DIRS = new Set([".git", ".tmp", "node_modules", "dist", "docs", "test", "tools", "skills"]);

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) { pass += 1; console.log("PASS  " + name + (detail ? " :: " + detail : "")); }
    else { fail += 1; console.log("FAIL  " + name + (detail ? " :: " + detail : "")); }
}

function parseVersion(value) {
    const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/u.exec(String(value).trim());
    if (match === null) return undefined;
    return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), pre: match[4] === undefined ? [] : match[4].split(".") };
}

function compareVersions(a, b) {
    for (const key of ["major", "minor", "patch"]) {
        if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1;
    }
    if (a.pre.length === 0 && b.pre.length === 0) return 0;
    if (a.pre.length === 0) return 1;
    if (b.pre.length === 0) return -1;
    const length = Math.max(a.pre.length, b.pre.length);
    for (let index = 0; index < length; index += 1) {
        const left = a.pre[index];
        const right = b.pre[index];
        if (left === undefined) return -1;
        if (right === undefined) return 1;
        const leftNumeric = /^\d+$/u.test(left);
        const rightNumeric = /^\d+$/u.test(right);
        if (leftNumeric && rightNumeric) {
            if (Number(left) !== Number(right)) return Number(left) < Number(right) ? -1 : 1;
        } else if (leftNumeric !== rightNumeric) {
            return leftNumeric ? -1 : 1;
        } else if (left !== right) {
            return left < right ? -1 : 1;
        }
    }
    return 0;
}

function satisfiesClause(version, clause) {
    const raw = clause.trim();
    const parsed = /^(>=|<=|>|<|\^)?\s*(.+)$/u.exec(raw);
    if (parsed === null) return false;
    const operator = parsed[1] ?? "=";
    const boundary = parseVersion(parsed[2]);
    if (boundary === undefined) return false;
    if (operator === ">=") return compareVersions(version, boundary) >= 0;
    if (operator === "<=") return compareVersions(version, boundary) <= 0;
    if (operator === "<") return compareVersions(version, boundary) < 0;
    if (operator === ">") return compareVersions(version, boundary) > 0;
    if (operator === "=") return compareVersions(version, boundary) === 0;
    if (compareVersions(version, boundary) < 0) return false;
    const upper = boundary.major > 0
        ? { major: boundary.major + 1, minor: 0, patch: 0, pre: ["0"] }
        : boundary.minor > 0
          ? { major: 0, minor: boundary.minor + 1, patch: 0, pre: ["0"] }
          : { major: 0, minor: 0, patch: boundary.patch + 1, pre: ["0"] };
    return compareVersions(version, upper) < 0;
}

/** DSH compatibility semantics: prereleases participate; engines.dsh wins over peers. */
function satisfiesRange(versionText, range) {
    const version = parseVersion(versionText);
    if (version === undefined || typeof range !== "string" || range.trim() === "") return false;
    return range.split("||").some((branch) => branch.trim().split(/\s+/u).filter(Boolean).every((clause) => satisfiesClause(version, clause)));
}

function unmetRequirements(manifest, runtimeVersion) {
    const engines = manifest.engines !== null && typeof manifest.engines === "object" ? manifest.engines : {};
    if (typeof engines.dsh === "string") return satisfiesRange(runtimeVersion, engines.dsh) ? {} : { "engines.dsh": engines.dsh };
    const peers = manifest.peerDependencies !== null && typeof manifest.peerDependencies === "object" ? manifest.peerDependencies : {};
    const unmet = {};
    for (const [name, range] of Object.entries(peers)) {
        if (name !== "@deepseek-ai/dsh" && !name.startsWith("@deepseek-ai/dsh-")) continue;
        if (!satisfiesRange(runtimeVersion, range)) unmet[name] = range;
    }
    return unmet;
}

function discoverManifests() {
    const found = [];
    for (const entry of readdirSync(ROOT)) {
        if (SKIP_DIRS.has(entry)) continue;
        const dir = join(ROOT, entry);
        if (!statSync(dir).isDirectory()) continue;
        for (const file of [join(dir, "package.json"), join(dir, "plugin", "package.json")]) {
            try {
                if (!statSync(file).isFile()) continue;
                const manifest = JSON.parse(readFileSync(file, "utf8"));
                if (manifest.private !== true && typeof manifest.name === "string" && manifest.name.startsWith("@dinwlooc/")) found.push({ file, manifest });
            } catch {
                /* no manifest at this path */
            }
        }
    }
    return found;
}

const manifests = discoverManifests();
check("published scope packages discovered", manifests.length >= 6, manifests.map((entry) => entry.manifest.name).join(","));
for (const { manifest } of manifests) {
    const engines = manifest.engines ?? {};
    check(`${manifest.name} declares engines.dsh`, typeof engines.dsh === "string" && engines.dsh.trim() !== "", String(engines.dsh));
    for (const version of TARGET_DSH_VERSIONS) {
        const unmet = unmetRequirements(manifest, version);
        check(`${manifest.name}@${manifest.version} satisfies DSH ${version}`, Object.keys(unmet).length === 0, JSON.stringify(unmet));
    }
    check(`${manifest.name} engines.node satisfies ${process.versions.node}`, satisfiesRange(process.versions.node, engines.node), String(engines.node));
}

const badOutdated = { name: "bad-outdated", version: "1.0.0", engines: { dsh: "^0.2.2-rc.1" } };
check("bad sample: narrow 0.2 range rejects DSH 0.3.0-rc.4", Object.hasOwn(unmetRequirements(badOutdated, "0.3.0-rc.4"), "engines.dsh"));
const badPeer = { name: "bad-peer", version: "1.0.0", peerDependencies: { "@deepseek-ai/dsh-tools": "^0.2.2-rc.1" } };
check("bad sample: dsh peer range is used when engines.dsh is absent", Object.hasOwn(unmetRequirements(badPeer, "0.3.0-rc.4"), "@deepseek-ai/dsh-tools"));
const enginesWin = { name: "engines-win", version: "1.0.0", engines: { dsh: ">=0.2.2-rc.1" }, peerDependencies: { "@deepseek-ai/dsh-tools": "^0.2.2-rc.1" } };
check("engines.dsh decides alone when both are declared", Object.keys(unmetRequirements(enginesWin, "0.3.0-rc.4")).length === 0);
const badNode = { name: "bad-node", version: "1.0.0", engines: { dsh: ">=0.2.2-rc.1", node: "^20.0.0" } };
check("bad sample: node engine range rejects the current Node", !satisfiesRange(process.versions.node, badNode.engines.node));

console.log(`RESULT version-declarations: pass=${pass} fail=${fail}`);
process.exit(fail === 0 ? 0 : 1);
