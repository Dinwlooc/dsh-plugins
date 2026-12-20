// Absorbed release-notes capability: tracks DSH releases, keeps the latest
// release entry even when the running build is already up to date, and flags
// risk-related update bullets. Results cache under the security-officer home.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REPO = 'deepseek-ai/deepseek-harness';
export const RELEASE_LIMITS = Object.freeze({ ttlMs: 30 * 60 * 1000, maxEntries: 8, maxBullets: 4 });
const CHANNEL_RANK = { alpha: 0, next: 1, rc: 2, stable: 3 };
const RISK_PATTERNS = Object.freeze([
    /breaking/i, /security/i, /vulnerab/i, /\bCVE-\d+/i, /regress/i, /data loss/i,
    /deprecat/i, /\bremov/i, /incompat/i, /\bcrash/i,
    /安全/, /漏洞/, /破坏性/, /不兼容/, /移除/, /回退/,
]);

function homeDir(env = process.env) {
    const value = env && env.DSH_HOME;
    if (typeof value === 'string' && value.length > 0) return value;
    return path.join(os.homedir(), '.dsh');
}

export function defaultReleaseCacheFile(env = process.env) {
    return path.join(homeDir(env), 'security-officer', 'release-notes-cache.json');
}

function readCache(file) {
    try {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (raw && typeof raw === 'object' && Array.isArray(raw.releases)) return raw;
    } catch { /* no cache yet */ }
    return null;
}

function writeCache(file, releases, now) {
    try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify({ at: now, releases }, null, 0), 'utf8');
    } catch { /* cache is best-effort */ }
}

export function runningVersion(env = process.env) {
    try {
        const base = process.resourcesPath || '';
        if (base !== '') {
            const pkg = JSON.parse(fs.readFileSync(path.join(base, 'app.asar', 'dsh', 'package.json'), 'utf8'));
            if (typeof pkg.version === 'string') return pkg.version;
        }
    } catch { /* not a desktop install */ }
    try {
        const dir = env && env.DSH_INSTALL_DIR;
        if (typeof dir === 'string' && dir.length > 0) {
            const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
            if (typeof pkg.version === 'string') return pkg.version;
        }
    } catch { /* no install-dir manifest */ }
    return null;
}

function parseVersion(value) {
    const m = /^(\d+)\.(\d+)\.(\d+)(?:-([a-z]+)\.(\d+))?$/.exec(String(value || '').trim());
    if (m === null) return null;
    return { major: +m[1], minor: +m[2], patch: +m[3], channel: m[4] ? m[4] : 'stable', serial: m[5] ? +m[5] : 0 };
}

export function compareVersions(a, b) {
    const A = parseVersion(a);
    const B = parseVersion(b);
    if (A === null || B === null) return String(a).localeCompare(String(b));
    if (A.major !== B.major) return A.major - B.major;
    if (A.minor !== B.minor) return A.minor - B.minor;
    if (A.patch !== B.patch) return A.patch - B.patch;
    if (A.channel !== B.channel) return CHANNEL_RANK[A.channel] - CHANNEL_RANK[B.channel];
    return A.serial - B.serial;
}

export function releaseBullets(body, maxBullets = RELEASE_LIMITS.maxBullets) {
    const out = [];
    for (const line of String(body || '').split('\n')) {
        const m = /^\s*[-*]\s+(.+)$/.exec(line);
        if (m !== null && m[1].trim().length > 0) out.push(m[1].trim().slice(0, 160));
        if (out.length >= maxBullets) break;
    }
    return out;
}

export function releaseRisk(bullets) {
    const matches = [];
    for (const bullet of Array.isArray(bullets) ? bullets : []) {
        if (RISK_PATTERNS.some((pattern) => pattern.test(bullet))) matches.push(bullet);
    }
    return { level: matches.length > 0 ? 'high' : 'none', matches };
}

async function fetchReleases({ force, cacheFile, env, fetchImpl, now, ttlMs }) {
    const cached = readCache(cacheFile);
    if (!force && cached !== null && now - cached.at < ttlMs) return { releases: cached.releases, cached: true };
    const response = await fetchImpl('https://api.github.com/repos/' + REPO + '/releases?per_page=30', {
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'dsh-security-officer' },
        signal: AbortSignal.timeout(20000),
    });
    if (!response || !response.ok) throw new Error('GitHub releases request failed: HTTP ' + (response ? response.status : 'unknown'));
    const list = await response.json();
    const releases = (Array.isArray(list) ? list : [])
        .map((release) => ({
            tag: String(release && release.tag_name || '').replace(/^dsh-v/, ''),
            at: String(release && release.published_at || '').slice(0, 10),
            body: String(release && release.body || ''),
        }))
        .filter((release) => /^\d+\.\d+\.\d+/.test(release.tag))
        .sort((a, b) => compareVersions(a.tag, b.tag));
    writeCache(cacheFile, releases, now);
    return { releases, cached: false };
}

function toEntry(release, maxBullets) {
    const bullets = releaseBullets(release.body, maxBullets);
    return { tag: release.tag, at: release.at, bullets, risk: releaseRisk(bullets) };
}

/** Build the integrated release-notes report. Always retains the latest release entry. */
export async function buildReleaseNotes(options = {}) {
    const env = options.env || process.env;
    const now = options.now instanceof Date ? options.now.getTime() : (typeof options.now === 'number' ? options.now : Date.now());
    const ttlMs = Number.isFinite(options.ttlMs) ? options.ttlMs : RELEASE_LIMITS.ttlMs;
    const maxEntries = Number.isInteger(options.maxEntries) && options.maxEntries > 0 ? options.maxEntries : RELEASE_LIMITS.maxEntries;
    const maxBullets = Number.isInteger(options.maxBullets) && options.maxBullets > 0 ? options.maxBullets : RELEASE_LIMITS.maxBullets;
    const cacheFile = options.cacheFile || defaultReleaseCacheFile(env);
    const fetchImpl = options.fetchImpl || fetch;
    const { releases, cached } = await fetchReleases({ force: options.force === true, cacheFile, env, fetchImpl, now, ttlMs });
    const current = typeof options.current === 'string' && options.current.length > 0 ? options.current : runningVersion(env);
    if (releases.length === 0) {
        return { schema: 'dsh-security-officer/release-notes@1', current, newest: null, behind: current === null ? null : 0, upToDate: current !== null, entries: [], latest: null, riskUpdates: { count: 0, releases: [], items: [] }, cached, at: now };
    }
    const sorted = [...releases].sort((a, b) => compareVersions(a.tag, b.tag));
    const latest = sorted[sorted.length - 1];
    const newer = current === null ? [] : sorted.filter((release) => compareVersions(release.tag, current) > 0);
    let selected;
    if (current === null) selected = sorted.slice(-maxEntries);
    else if (newer.length > 0) selected = newer.slice(-maxEntries);
    else selected = [latest];
    if (selected.length === 0) selected = [latest];
    const entries = selected.slice().reverse().map((release) => toEntry(release, maxBullets));
    const latestEntry = toEntry(latest, maxBullets);
    const riskItems = [];
    const riskReleases = [];
    for (const entry of entries) {
        if (entry.risk.matches.length === 0) continue;
        riskReleases.push(entry.tag);
        for (const match of entry.risk.matches) riskItems.push({ tag: entry.tag, text: match });
    }
    return {
        schema: 'dsh-security-officer/release-notes@1',
        current,
        newest: latest.tag,
        behind: current === null ? null : newer.length,
        upToDate: current !== null && newer.length === 0,
        entries,
        latest: latestEntry,
        riskUpdates: { count: riskItems.length, releases: riskReleases, items: riskItems },
        cached,
        at: now,
    };
}
