// Event-driven linkage between dsh-security-officer and @dinwlooc/dsh-open-source-sentinel.
// ESM, zero external dependencies, never throws.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SENTINEL_SERVICE_NAME = 'openSourceSentinel';

const DEFAULT_TTL_SECONDS = 1800;
const DEFAULT_BUDGET_MS = 5000;

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readJsonSafe(filePath) {
    try {
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw);
        return isPlainObject(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

function isFile(filePath) {
    try {
        return fs.statSync(filePath).isFile();
    } catch {
        return false;
    }
}

function resolveDshHome(env) {
    const raw = env && typeof env.DSH_HOME === 'string' ? env.DSH_HOME.trim() : '';
    return raw !== '' ? path.resolve(raw) : path.join(os.homedir(), '.dsh');
}

function resolveProfileDir(env, dshHome, configuredProfile = '') {
    try {
        const envDir = env && typeof env.DSH_PROFILE_DIR === 'string' ? env.DSH_PROFILE_DIR.trim() : '';
        if (envDir !== '') {
            const candidate = path.resolve(envDir);
            if (isFile(path.join(candidate, 'package.json'))) return candidate;
        }
        const envProfile = env && typeof env.DSH_PROFILE === 'string' ? env.DSH_PROFILE.trim() : '';
        if (envProfile !== '') {
            const candidate = path.join(dshHome, 'profiles', envProfile);
            if (isFile(path.join(candidate, 'package.json'))) return candidate;
        }
        const cfgProfile = typeof configuredProfile === 'string' ? configuredProfile.trim() : '';
        if (cfgProfile !== '') {
            const candidate = path.join(dshHome, 'profiles', cfgProfile);
            if (isFile(path.join(candidate, 'package.json'))) return candidate;
        }
        const profilesDir = path.join(dshHome, 'profiles');
        const entries = fs.readdirSync(profilesDir, { withFileTypes: true });
        const candidates = entries
            .filter((entry) => entry.isDirectory() && isFile(path.join(profilesDir, entry.name, 'package.json')))
            .map((entry) => path.join(profilesDir, entry.name));
        if (candidates.length === 1) return candidates[0];
    } catch {
        // Profile discovery failure degrades to empty list
    }
    return null;
}

/**
 * Synchronously discover installed DSH plugin directories (containing a `dsh` field
 * in package.json) for the active DSH profile. Never throws.
 */
export function discoverInstalledPluginDirs(env = process.env, options = {}) {
    try {
        const safeEnv = isPlainObject(env) ? env : {};
        const opts = typeof options === 'string' ? { profile: options } : (isPlainObject(options) ? options : {});
        const dshHome = resolveDshHome(safeEnv);
        const profileDir = resolveProfileDir(safeEnv, dshHome, opts.profile);
        if (!profileDir) return [];

        const manifest = readJsonSafe(path.join(profileDir, 'package.json'));
        if (!manifest) return [];

        const depNames = new Set();
        for (const section of [manifest.dependencies, manifest.devDependencies]) {
            if (!isPlainObject(section)) continue;
            for (const name of Object.keys(section)) {
                if (typeof name === 'string' && name.trim() !== '') {
                    depNames.add(name.trim());
                }
            }
        }

        const discovered = new Set();
        for (const depName of depNames) {
            const parts = depName.split('/');
            const candidates = [
                path.join(profileDir, 'node_modules', ...parts),
                path.join(dshHome, 'node_modules', ...parts),
            ];
            for (const candidate of candidates) {
                const pkg = readJsonSafe(path.join(candidate, 'package.json'));
                if (!pkg || !isPlainObject(pkg.dsh)) continue;
                try {
                    discovered.add(fs.realpathSync(candidate));
                } catch {
                    discovered.add(path.resolve(candidate));
                }
                break;
            }
        }

        return [...discovered].sort();
    } catch {
        return [];
    }
}

function cloneJsonSafe(value) {
    if (value === null || value === undefined) return null;
    try {
        return JSON.parse(JSON.stringify(value));
    } catch {
        return null;
    }
}

function normalizeRefreshResponse(raw) {
    if (!isPlainObject(raw)) {
        return { ok: false, error: 'invalid sentinel refresh response' };
    }
    const out = { ok: Boolean(raw.ok) };
    if (typeof raw.skipped === 'boolean') out.skipped = raw.skipped;
    if (typeof raw.reason === 'string') out.reason = raw.reason;
    if (typeof raw.scanned === 'number') out.scanned = raw.scanned;
    if (typeof raw.changed === 'number') out.changed = raw.changed;
    if (Array.isArray(raw.errors)) out.errors = cloneJsonSafe(raw.errors) || [];
    if (typeof raw.ts === 'string') out.ts = raw.ts;
    if (typeof raw.error === 'string') out.error = raw.error;
    return out;
}

/** Create an event-driven linkage controller for openSourceSentinel. */
export function createSentinelLink({
    serviceProbe,
    envProvider = () => process.env,
    getConfig = () => ({}),
    now = () => Date.now(),
} = {}) {
    let inflight = null;
    let lastResultValue = null;
    let lastSuccessAt = null;
    let attempts = 0;
    let successes = 0;
    let failures = 0;
    let lastAt = null;
    let lastMode = null;
    let lastFingerprint = null;

    const safeNow = () => {
        try {
            const val = typeof now === 'function' ? now() : Date.now();
            return typeof val === 'number' && Number.isFinite(val) ? val : Date.now();
        } catch {
            return Date.now();
        }
    };

    const safeConfig = () => {
        try {
            const cfg = typeof getConfig === 'function' ? getConfig() : {};
            return isPlainObject(cfg) ? cfg : {};
        } catch {
            return {};
        }
    };

    const safeEnv = () => {
        try {
            const env = typeof envProvider === 'function' ? envProvider() : process.env;
            return isPlainObject(env) ? env : {};
        } catch {
            return {};
        }
    };

    const getService = () => {
        if (typeof serviceProbe !== 'function') return undefined;
        try {
            return serviceProbe(SENTINEL_SERVICE_NAME);
        } catch {
            return undefined;
        }
    };

    const ttlMsFromConfig = (cfg) => {
        const raw = cfg.sentinelRefreshTtlSeconds;
        if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
            return raw * 1000;
        }
        return DEFAULT_TTL_SECONDS * 1000;
    };

    function refresh({ reason = 'manual', paths, force = false, budgetMs } = {}) {
        if (inflight) return inflight;

        const cfg = safeConfig();
        if (reason === 'idle' && cfg.sentinelRefreshOnIdle === false) {
            return Promise.resolve({ ok: true, skipped: true, reason: 'disabled' });
        }

        const ttlMs = ttlMsFromConfig(cfg);
        const service = getService();
        let currentMode = null;
        let currentFingerprint = null;
        try {
            if (service && typeof service.describeConfig === 'function') {
                const described = service.describeConfig();
                currentFingerprint = described ? [described.configFingerprint, described.scannerFingerprint].filter((v) => typeof v === 'string' && v !== '').join(':') || null : null;
                const key = described && Array.isArray(described.keys) ? described.keys.find((item) => item && item.key === 'fullEcosystemScan') : null;
                if (key && typeof key.value === 'boolean') currentMode = key.value;
            }
        } catch { currentMode = null; }
        const modeChanged = currentMode !== null && lastMode !== null && currentMode !== lastMode;
        let cacheFingerprint = null;
        try {
            const cached = service && typeof service.getCache === 'function' ? service.getCache() : null;
            if (cached) cacheFingerprint = [cached.configFingerprint, cached.scannerFingerprint].filter((v) => typeof v === 'string' && v !== '').join(':') || null;
        } catch { cacheFingerprint = null; }
        const fingerprintChanged = currentFingerprint !== null && (lastFingerprint !== null ? currentFingerprint !== lastFingerprint : (cacheFingerprint !== null && cacheFingerprint !== currentFingerprint));
        const cooldownRef = reason === 'idle' ? (lastAt !== null ? lastAt : lastSuccessAt) : lastSuccessAt;
        if (!force && !modeChanged && !fingerprintChanged && ttlMs > 0 && cooldownRef !== null && (safeNow() - cooldownRef) < ttlMs) {
            return Promise.resolve({ ok: true, skipped: true, reason: 'ttl' });
        }

        if (!service || typeof service.refresh !== 'function') {
            attempts += 1;
            failures += 1;
            lastAt = safeNow();
            const unavailable = { ok: false, error: 'sentinel service unavailable' };
            lastResultValue = unavailable;
            return Promise.resolve(unavailable);
        }

        let targetPaths;
        if (Array.isArray(paths)) {
            targetPaths = paths.filter((item) => typeof item === 'string' && item.trim() !== '');
        } else {
            targetPaths = discoverInstalledPluginDirs(safeEnv(), { profile: cfg.profile });
        }
        if (!Array.isArray(targetPaths) || targetPaths.length === 0) {
            const skipped = { ok: true, skipped: true, reason: 'no-plugins' };
            lastResultValue = skipped;
            return Promise.resolve(cloneJsonSafe(skipped) || skipped);
        }

        const effectiveBudget = typeof budgetMs === 'number' && Number.isFinite(budgetMs) && budgetMs > 0
            ? budgetMs
            : DEFAULT_BUDGET_MS;

        attempts += 1;
        inflight = (async () => {
            try {
                const raw = await service.refresh({
                    paths: targetPaths,
                    force: Boolean(force),
                    budgetMs: effectiveBudget,
                });
                const normalized = normalizeRefreshResponse(raw);
                const finishedAt = safeNow();
                lastAt = finishedAt;
                if (normalized.ok) {
                    successes += 1;
                    lastSuccessAt = finishedAt;
                    if (currentMode !== null) lastMode = currentMode;
                    if (currentFingerprint !== null) lastFingerprint = currentFingerprint;
                } else {
                    failures += 1;
                }
                lastResultValue = normalized;
                return cloneJsonSafe(normalized) || normalized;
            } catch (error) {
                const finishedAt = safeNow();
                lastAt = finishedAt;
                failures += 1;
                const failed = {
                    ok: false,
                    error: error && error.message ? error.message : String(error),
                };
                lastResultValue = failed;
                return cloneJsonSafe(failed) || failed;
            } finally {
                inflight = null;
            }
        })();

        return inflight;
    }

    function schedule(reason = 'idle') {
        if (inflight) {
            return { scheduled: false, reason: 'inflight' };
        }
        const cfg = safeConfig();
        if (reason === 'idle' && cfg.sentinelRefreshOnIdle === false) {
            return { scheduled: false, reason: 'disabled' };
        }
        try {
            Promise.resolve(refresh({ reason })).catch(() => {});
        } catch {
            // Best-effort fire-and-forget; never throw
        }
        return { scheduled: true };
    }

    function lastResult() {
        return cloneJsonSafe(lastResultValue);
    }

    function stats() {
        return {
            attempts,
            successes,
            failures,
            lastAt,
        };
    }

    return {
        refresh,
        schedule,
        lastResult,
        stats,
    };
}
