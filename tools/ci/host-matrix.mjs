#!/usr/bin/env node
// Resolve the DSH compatibility window and host matrix for CI.
//
// Policy while DSH has no full release: public packages support only the span
// from the newest published release (dist-tag latest) through the newest test
// build (highest version among dist-tags, excluding the stage placeholder).
// This job fails loudly when a package's engines.dsh no longer matches that
// window, so a scheduled run reminds maintainers even without a new commit.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    DEFAULTS,
    REPO_ROOT,
    compareVersions,
    discoverPackages,
    isPublicPackage,
    minimumVersionOfRange,
    npmViewDistTags,
    satisfiesRange
} from "./lib.mjs";

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export function resolveCompatWindow({ tagsOverride = null } = {}) {
    let tags = tagsOverride;
    if (tags === null) {
        const viewed = npmViewDistTags("@deepseek-ai/dsh");
        if (!viewed.ok) throw new Error(`cannot resolve @deepseek-ai/dsh dist-tags: ${viewed.detail}`);
        tags = viewed.tags;
    }
    const latestOfficial = tags.latest;
    if (typeof latestOfficial !== "string" || !SEMVER.test(latestOfficial)) {
        throw new Error(`@deepseek-ai/dsh dist-tags.latest is not a semver version: ${JSON.stringify(latestOfficial)}`);
    }
    const testCandidates = Object.entries(tags)
        .filter(([tag, value]) => !DEFAULTS.hostMatrix.stageTags.includes(tag) && typeof value === "string" && SEMVER.test(value))
        .map(([, value]) => value);
    const latestTest = testCandidates.sort(compareVersions).at(-1) ?? latestOfficial;
    return { latestOfficial, latestTest };
}

export function computeMatrix({ root = REPO_ROOT, latestOverride = null, latestTestOverride = null, tagsOverride = null } = {}) {
    const publicPackages = discoverPackages(root).filter((pkg) => isPublicPackage(pkg.manifest));
    if (publicPackages.length === 0) throw new Error("no public packages discovered");
    let window;
    if (latestOverride !== null) {
        window = { latestOfficial: latestOverride, latestTest: latestTestOverride ?? latestOverride };
    } else {
        window = resolveCompatWindow({ tagsOverride });
        if (latestTestOverride !== null) window.latestTest = latestTestOverride;
    }
    const issues = [];
    const declared = [];
    for (const pkg of publicPackages) {
        const range = pkg.manifest.engines?.dsh;
        if (typeof range !== "string" || range.trim() === "") {
            issues.push(`${pkg.id}: engines.dsh is missing`);
            continue;
        }
        const minimum = minimumVersionOfRange(range);
        if (minimum === null) {
            issues.push(`${pkg.id}: cannot parse engines.dsh range ${JSON.stringify(range)}`);
            continue;
        }
        declared.push({ id: pkg.id, range, minimum });
        if (compareVersions(minimum, window.latestOfficial) !== 0) {
            issues.push(`${pkg.id}: declared minimum ${minimum} must equal latest official ${window.latestOfficial} (engines.dsh=${JSON.stringify(range)})`);
        }
        if (!satisfiesRange(window.latestOfficial, range)) {
            issues.push(`${pkg.id}: engines.dsh ${JSON.stringify(range)} does not admit latest official ${window.latestOfficial}`);
        }
        if (!satisfiesRange(window.latestTest, range)) {
            issues.push(`${pkg.id}: engines.dsh ${JSON.stringify(range)} does not admit latest test build ${window.latestTest}; update declarations or add compatibility`);
        }
    }
    if (issues.length > 0) throw new Error(issues.join("\n"));
    const allIds = publicPackages.map((pkg) => pkg.id);
    const include = [{ label: "latest", dsh: "latest", resolved: window.latestOfficial, packages: allIds }];
    if (window.latestTest !== window.latestOfficial) {
        include.push({
            label: `test-${window.latestTest.replace(/[^A-Za-z0-9._-]+/g, "_")}`,
            dsh: window.latestTest,
            resolved: window.latestTest,
            packages: allIds
        });
    }
    return {
        schemaVersion: DEFAULTS.hostMatrix.schemaVersion,
        window,
        declared,
        include
    };
}

async function main() {
    const args = process.argv.slice(2);
    let root = REPO_ROOT;
    let latestOverride = process.env.DSH_LATEST_VERSION ?? null;
    let latestTestOverride = process.env.DSH_LATEST_TEST_VERSION ?? null;
    let output = null;
    for (let index = 0; index < args.length; index += 1) {
        if (args[index] === "--root") root = path.resolve(args[++index]);
        else if (args[index] === "--latest") latestOverride = args[++index];
        else if (args[index] === "--latest-test") latestTestOverride = args[++index];
        else if (args[index] === "--json-out") output = args[++index];
    }
    try {
        const matrix = computeMatrix({ root, latestOverride, latestTestOverride });
        const text = JSON.stringify(matrix, null, 2) + "\n";
        if (output) {
            const absolute = path.resolve(output);
            fs.mkdirSync(path.dirname(absolute), { recursive: true });
            fs.writeFileSync(absolute, text, "utf8");
        }
        if (process.env.GITHUB_OUTPUT) {
            fs.appendFileSync(process.env.GITHUB_OUTPUT, "matrix=" + JSON.stringify({ include: matrix.include }) + "\n", "utf8");
        }
        console.log(text);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        for (const line of message.split(/\r?\n/)) console.error("::error::" + line);
        if (process.env.GITHUB_STEP_SUMMARY) {
            fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, "## DSH compatibility window check failed\n\n" + message.split(/\r?\n/).map((line) => "- " + line).join("\n") + "\n", "utf8");
        }
        process.exitCode = 1;
    }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) await main();
