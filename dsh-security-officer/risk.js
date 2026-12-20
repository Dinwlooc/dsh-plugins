// Weighted ecosystem risk scores. Capability findings are weighted by category;
// network findings are weighted by the purpose inferred from URL literals in
// their evidence files. Host bundle errors carry a separate weight. The total
// is split into two risk gauges: low risk (filesystem, environment, local or
// update-source network) and high risk (shell, dynamic evaluation, remote or
// unknown network, host errors). Scores are weighted points and are not capped.
import fs from 'node:fs';
import path from 'node:path';

export const NETWORK_PURPOSES = Object.freeze(['local', 'intranet', 'common', 'update', 'remote', 'unknown']);
export const DEFAULT_RISK_WEIGHTS = Object.freeze({
    fs: 1,
    env: 1,
    shell: 6,
    eval: 8,
    network: Object.freeze({ local: 1, intranet: 1, common: 2, update: 2, remote: 4, unknown: 3 }),
    hostError: 8,
});
const TOP_LEVEL_KEYS = Object.freeze(['fs', 'env', 'shell', 'eval', 'network', 'hostError']);
const MAX_WEIGHT = 100;

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cloneWeights(source) {
    return {
        fs: source.fs,
        env: source.env,
        shell: source.shell,
        eval: source.eval,
        network: { ...source.network },
        hostError: source.hostError,
    };
}

function checkWeight(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_WEIGHT;
}

/** Strictly validate a riskWeights value and merge it over the defaults. */
export function validateRiskWeights(value) {
    if (!isPlainObject(value)) return { ok: false, error: 'expected object with numeric weights' };
    const merged = cloneWeights(DEFAULT_RISK_WEIGHTS);
    for (const key of Object.keys(value)) {
        if (!TOP_LEVEL_KEYS.includes(key)) return { ok: false, error: 'unknown weight key: ' + key };
        if (key === 'network') {
            if (!isPlainObject(value.network)) return { ok: false, error: 'expected object with network purpose weights' };
            for (const purpose of Object.keys(value.network)) {
                if (!NETWORK_PURPOSES.includes(purpose)) return { ok: false, error: 'unknown network purpose: ' + purpose };
                if (!checkWeight(value.network[purpose])) return { ok: false, error: 'expected number between 0 and ' + MAX_WEIGHT + ' for network.' + purpose };
                merged.network[purpose] = value.network[purpose];
            }
        } else {
            if (!checkWeight(value[key])) return { ok: false, error: 'expected number between 0 and ' + MAX_WEIGHT + ' for ' + key };
            merged[key] = value[key];
        }
    }
    return { ok: true, value: merged };
}

/** Tolerant normalization for values already accepted or partially supplied. */
export function normalizeRiskWeights(value) {
    const checked = validateRiskWeights(value);
    return checked.ok ? checked.value : cloneWeights(DEFAULT_RISK_WEIGHTS);
}

const COMMON_HOSTS = Object.freeze([
    'api.openai.com', 'api.anthropic.com', 'api.deepseek.com', 'platform.deepseek.com',
    'generativelanguage.googleapis.com', 'huggingface.co', 'api.github.com',
    'cdn.jsdelivr.net', 'unpkg.com', 'dshopen.org', 'pypi.org', 'files.pythonhosted.org',
    'example.com', 'example.org', 'example.net',
]);
const PURPOSE_RANK = Object.freeze({ local: 1, intranet: 2, update: 3, common: 4, remote: 6 });

function classifyNetworkHost(host) {
    if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1' || host === '0.0.0.0') return 'local';
    if (/^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^169\.254\./.test(host)) return 'intranet';
    if (/\.local$|\.lan$|\.internal$/.test(host) || (host !== '' && !host.includes('.') && !host.includes(':'))) return 'intranet';
    if (/(?:^|\.)npmjs\.org$|(?:^|\.)npmmirror\.com$|(?:^|\.)github\.com$|(?:^|\.)githubusercontent\.com$/.test(host)) return 'update';
    if (COMMON_HOSTS.some((domain) => host === domain || host.endsWith('.' + domain))) return 'common';
    return 'remote';
}

const NETWORK_CALL_HINT = /\bfetch\s*\(|\bWebSocket\b|\baxios\b|\bnode-fetch\b|require\(['"](?:node:)?https?['"]\)|from\s+['"](?:node:)?https?['"]/;
const RELATIVE_FETCH = /\bfetch\s*\(\s*(['"`])(?:\.{1,2}\/|\/(?!\/)|\?)[^'"`\n]*\1/;
const SAME_ORIGIN_LITERAL = /(['"`])\/(?!\/)[^'"`\s]+\1|(['"`])\?[^'"`\s]*\1/;

function classifyNetworkText(text) {
    const source = String(text);
    const urls = source.match(/(?:https?|wss?):\/\/[^\s'"`)]+/g) || [];
    let best = 'unknown';
    let bestRank = 0;
    const consider = (purpose) => {
        const rank = PURPOSE_RANK[purpose] || 0;
        if (rank > bestRank) { best = purpose; bestRank = rank; }
    };
    for (const raw of urls) {
        let host = '';
        try { host = new URL(raw).hostname.toLowerCase(); } catch { host = raw.toLowerCase(); }
        consider(classifyNetworkHost(host));
    }
    if (NETWORK_CALL_HINT.test(source) && (RELATIVE_FETCH.test(source) || SAME_ORIGIN_LITERAL.test(source))) consider('local');
    return best;
}

function readEvidenceText(dir, file) {
    if (typeof dir !== 'string' || dir === '' || typeof file !== 'string') return '';
    try { return fs.readFileSync(path.join(dir, file), 'utf8'); } catch { return ''; }
}

/** Classify one network finding's evidence files by the highest-weight purpose present. */
export function classifyNetworkFiles(dir, files, weights = DEFAULT_RISK_WEIGHTS) {
    let best = 'unknown';
    let bestWeight = -1;
    for (const file of Array.isArray(files) ? files : []) {
        const purpose = classifyNetworkText(readEvidenceText(dir, file));
        const weight = weights && weights.network && typeof weights.network[purpose] === 'number' ? weights.network[purpose] : 0;
        if (weight > bestWeight) { best = purpose; bestWeight = weight; }
    }
    return bestWeight < 0 ? 'unknown' : best;
}

function roundPoints(value) {
    return Math.round(value * 100) / 100;
}

/** Risk band for one capability category, used to colour audit findings. */
export function riskLevelForCategory(category, dir, weights) {
    if (!category || typeof category.id !== 'string') return 'low';
    if (category.id === 'fs' || category.id === 'env') return 'low';
    if (category.id === 'shell' || category.id === 'eval') return 'high';
    if (category.id === 'network') {
        const effective = normalizeRiskWeights(weights);
        const purpose = classifyNetworkFiles(dir, category.files, effective);
        return purpose === 'remote' || purpose === 'unknown' ? 'high' : 'low';
    }
    return 'low';
}

export function computeRisk({ findings = [], errors = [], weights } = {}) {
    const effective = normalizeRiskWeights(weights);
    const counts = {
        fs: 0,
        env: 0,
        shell: 0,
        eval: 0,
        network: { local: 0, intranet: 0, common: 0, update: 0, remote: 0, unknown: 0 },
    };
    for (const finding of Array.isArray(findings) ? findings : []) {
        if (!finding || !Array.isArray(finding.categories)) continue;
        for (const category of finding.categories) {
            if (!category || typeof category.id !== 'string') continue;
            if (category.id === 'network') {
                const purpose = classifyNetworkFiles(finding.dir, category.files, effective);
                counts.network[purpose] += 1;
            } else if (Object.prototype.hasOwnProperty.call(counts, category.id) && category.id !== 'network') {
                counts[category.id] += 1;
            }
        }
    }
    const hostErrors = Array.isArray(errors) ? errors.length : 0;
    const lowScore = counts.fs * effective.fs
        + counts.env * effective.env
        + counts.network.local * effective.network.local
        + counts.network.intranet * effective.network.intranet
        + counts.network.common * effective.network.common
        + counts.network.update * effective.network.update;
    const highScore = counts.shell * effective.shell
        + counts.eval * effective.eval
        + counts.network.remote * effective.network.remote
        + counts.network.unknown * effective.network.unknown
        + hostErrors * effective.hostError;
    return {
        schema: 'dsh-security-officer/risk@1',
        low: {
            score: roundPoints(lowScore),
            counts: { fs: counts.fs, env: counts.env, network: { local: counts.network.local, intranet: counts.network.intranet, common: counts.network.common, update: counts.network.update } },
        },
        high: {
            score: roundPoints(highScore),
            counts: { shell: counts.shell, eval: counts.eval, network: { remote: counts.network.remote, unknown: counts.network.unknown }, hostErrors },
        },
        total: roundPoints(lowScore + highScore),
        counts,
        hostErrors,
        weights: effective,
    };
}
