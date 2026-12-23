// Read-only collector for @dinwlooc/dsh-open-source-sentinel cache & service.
// Synchronous, zero external dependencies, never throws.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SENTINEL_CACHE_SCHEMA = 'dsh-open-source-sentinel/cache@1';

const MAX_FINDINGS_PER_ENTRY = 50;

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function resolveCachePath(env) {
    const explicit = env && typeof env.OPEN_SOURCE_SENTINEL_HOME === 'string' && env.OPEN_SOURCE_SENTINEL_HOME.trim() !== ''
        ? env.OPEN_SOURCE_SENTINEL_HOME.trim()
        : '';
    if (explicit !== '') return path.join(path.resolve(explicit), 'cache.json');
    const dshHome = env && typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== ''
        ? env.DSH_HOME.trim()
        : path.join(os.homedir(), '.dsh');
    return path.join(path.resolve(dshHome), 'open-source-sentinel', 'cache.json');
}

function readCacheFile(filePath) {
    try {
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw);
        return isPlainObject(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

function isValidCache(cache) {
    return isPlainObject(cache)
        && cache.schema === SENTINEL_CACHE_SCHEMA
        && isPlainObject(cache.entries);
}

function normalizeFinding(raw, fallbackPackage) {
    if (!isPlainObject(raw)) return null;
    const item = {
        ruleId: typeof raw.ruleId === 'string' ? raw.ruleId : 'unknown',
        severity: raw.severity === 'error' ? 'error' : 'warn',
        message: typeof raw.message === 'string' ? raw.message : '',
    };
    if (typeof raw.file === 'string' && raw.file !== '') item.file = raw.file;
    const pkgName = typeof raw.package === 'string' && raw.package !== ''
        ? raw.package
        : (typeof fallbackPackage === 'string' && fallbackPackage !== '' ? fallbackPackage : null);
    if (pkgName) item.package = pkgName;
    if (typeof raw.line === 'number' && Number.isFinite(raw.line)) item.line = raw.line;
    if (raw.audience === 'developer' || raw.audience === 'user') item.audience = raw.audience;
    if (['blue', 'purple', 'yellow', 'red'].includes(raw.tone)) item.tone = raw.tone;
    return item;
}

function collectEntryFindings(report) {
    const collected = [];
    if (Array.isArray(report.findings)) {
        for (const f of report.findings) {
            const norm = normalizeFinding(f, null);
            if (norm) collected.push(norm);
        }
        return collected;
    }
    if (Array.isArray(report.plugins)) {
        for (const plugin of report.plugins) {
            if (!isPlainObject(plugin)) continue;
            const pkgLabel = typeof plugin.name === 'string' && plugin.name !== ''
                ? plugin.name
                : (typeof plugin.relDir === 'string' ? plugin.relDir : null);
            const list = Array.isArray(plugin.findings)
                ? plugin.findings
                : (Array.isArray(plugin.staticFindings) ? plugin.staticFindings : []);
            for (const f of list) {
                const norm = normalizeFinding(f, pkgLabel);
                if (norm) collected.push(norm);
            }
        }
    }
    return collected;
}

function toInt(value, fallback = 0) {
    return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback;
}

function unavailableResult(reason) {
    return {
        available: false,
        source: 'none',
        schema: SENTINEL_CACHE_SCHEMA,
        ts: null,
        entries: [],
        summary: {
            repositories: 0,
            plugins: 0,
            ready: 0,
            errors: 0,
            warnings: 0,
            findings: 0,
            suppressedTotal: 0,
            suppressedByGroup: {},
        },
        reason,
    };
}

/** Collect open-source-sentinel reports synchronously from live service or disk cache. */
export function collectSentinel({ env = process.env, service } = {}) {
    try {
        let cache = null;
        let source = 'none';

        if (service && typeof service.getCache === 'function') {
            try {
                const fromService = service.getCache();
                if (isValidCache(fromService)) {
                    cache = fromService;
                    source = 'service';
                }
            } catch {
                // Fall back to disk cache if service.getCache throws
            }
        }

        if (!cache) {
            const filePath = resolveCachePath(env);
            const fromDisk = readCacheFile(filePath);
            if (isValidCache(fromDisk)) {
                cache = fromDisk;
                source = 'cache';
            }
        }

        if (!cache) {
            return unavailableResult('sentinel cache unavailable or invalid');
        }

        const entries = [];
        const summary = {
            repositories: 0,
            plugins: 0,
            ready: 0,
            errors: 0,
            warnings: 0,
            findings: 0,
            suppressedTotal: 0,
            suppressedByGroup: {},
        };

        for (const [entryKey, rawEntry] of Object.entries(cache.entries)) {
            if (!isPlainObject(rawEntry) || !isPlainObject(rawEntry.report)) continue;
            const report = rawEntry.report;
            const repSummary = isPlainObject(report.summary) ? report.summary : {};

            const allFindings = collectEntryFindings(report);
            const truncated = allFindings.length > MAX_FINDINGS_PER_ENTRY || Boolean(repSummary.truncated);
            const suppressedSummary = isPlainObject(repSummary.suppressed) ? repSummary.suppressed : null;
            const findings = allFindings.slice(0, MAX_FINDINGS_PER_ENTRY);

            const plugins = toInt(repSummary.plugins, Array.isArray(report.plugins) ? report.plugins.length : 0);
            const ready = toInt(repSummary.ready, 0);
            const errors = toInt(repSummary.errors, 0);
            const warnings = toInt(repSummary.warnings, 0);

            const entry = {
                root: typeof report.root === 'string' && report.root !== '' ? report.root : entryKey,
                ts: typeof rawEntry.ts === 'string' ? rawEntry.ts : (typeof cache.ts === 'string' ? cache.ts : null),
                repositoryType: typeof report.repositoryType === 'string' ? report.repositoryType : 'unknown',
                ok: typeof report.ok === 'boolean' ? report.ok : errors === 0,
                plugins,
                ready,
                errors,
                warnings,
                findings,
                truncated,
                ...(suppressedSummary ? { suppressedSummary } : {}),
                ...(typeof rawEntry.configFingerprint === 'string' ? { configFingerprint: rawEntry.configFingerprint } : {}),
            };

            entries.push(entry);
            summary.repositories += 1;
            summary.plugins += plugins;
            summary.ready += ready;
            summary.errors += errors;
            summary.warnings += warnings;
            summary.findings += findings.length;
            if (suppressedSummary) {
                summary.suppressedTotal += suppressedSummary.total || 0;
                for (const [group, value] of Object.entries(suppressedSummary.byGroup || {})) summary.suppressedByGroup[group] = (summary.suppressedByGroup[group] || 0) + value;
                if (suppressedSummary.ignoredPackages) summary.ignoredPublishPackages = [...new Set([...(summary.ignoredPublishPackages || []), ...suppressedSummary.ignoredPackages])];
            }
        }

        let fullEcosystemScan = cache.fullEcosystemScan === true;
        if (service && typeof service.describeConfig === 'function') {
            try {
                const described = service.describeConfig();
                const key = described && Array.isArray(described.keys) ? described.keys.find((item) => item && item.key === 'fullEcosystemScan') : null;
                if (key && typeof key.value === 'boolean') fullEcosystemScan = key.value;
            } catch { /* keep cache flag */ }
        }
        return {
            available: true,
            source,
            schema: SENTINEL_CACHE_SCHEMA,
            ts: typeof cache.ts === 'string' ? cache.ts : null,
            fullEcosystemScan,
            entries,
            summary,
        };
    } catch (error) {
        return unavailableResult(error && error.message ? error.message : 'sentinel collection failed');
    }
}
