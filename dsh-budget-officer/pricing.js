import fs from 'node:fs';
import path from 'node:path';
import { homeDir } from './config.js';

const CACHE_VERSION = 1;
const TTL_MS = 24 * 60 * 60 * 1000;

export function cachePath(env = process.env) {
    return path.join(homeDir(env), 'budget-officer', 'models-dev-cache.json');
}

function normalize(value) {
    return String(value || '').toLowerCase().replace(/^[^/]+\//, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
function tokensOf(value) {
    return new Set(normalize(value).split('-').filter((t) => t.length > 1));
}
function jaccard(a, b) {
    if (a.size === 0 || b.size === 0) return 0;
    let inter = 0;
    for (const t of a) if (b.has(t)) inter += 1;
    return inter / (a.size + b.size - inter);
}

export function buildCatalog(api) {
    const entries = [];
    if (!api || typeof api !== 'object') return entries;
    for (const [providerId, provider] of Object.entries(api)) {
        if (!provider || typeof provider !== 'object' || !provider.models || typeof provider.models !== 'object') continue;
        for (const [modelKey, model] of Object.entries(provider.models)) {
            if (!model || typeof model !== 'object') continue;
            const cost = model.cost && typeof model.cost === 'object' ? model.cost : null;
            if (!cost || !(Number(cost.input) > 0 || Number(cost.output) > 0 || Number(cost.cache_read) > 0)) continue;
            entries.push({
                providerId,
                providerName: typeof provider.name === 'string' ? provider.name : providerId,
                modelId: typeof model.id === 'string' ? model.id : modelKey,
                modelKey,
                canonicalId: typeof model.canonical_model_id === 'string' ? model.canonical_model_id : null,
                name: typeof model.name === 'string' ? model.name : modelKey,
                cost: {
                    input: Number(cost.input) || 0,
                    output: Number(cost.output) || 0,
                    cacheRead: Number(cost.cache_read) || 0,
                    cacheWrite: Number(cost.cache_write) || 0,
                },
            });
        }
    }
    return entries;
}

export function readCachedCatalog(env = process.env) {
    try {
        const parsed = JSON.parse(fs.readFileSync(cachePath(env), 'utf8'));
        if (!parsed || parsed.version !== CACHE_VERSION || !Array.isArray(parsed.entries)) return null;
        return parsed;
    } catch { return null; }
}

export function writeCachedCatalog(env, entries) {
    const file = cachePath(env);
    try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const temp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
        fs.writeFileSync(temp, JSON.stringify({ version: CACHE_VERSION, fetchedAt: Date.now(), source: 'https://models.dev/api.json', entries }), 'utf8');
        fs.renameSync(temp, file);
    } catch { /* cache is best effort */ }
}

export async function loadPriceCatalog({ env = process.env, config = {}, allowFetch = true } = {}) {
    const cached = readCachedCatalog(env);
    if (cached && Date.now() - Number(cached.fetchedAt || 0) <= TTL_MS) return { entries: cached.entries, fetchedAt: cached.fetchedAt, source: 'cache', available: true };
    if (!allowFetch || config.enableModelsDev === false || env.DSH_BUDGET_OFFICER_OFFLINE === '1') {
        return cached ? { entries: cached.entries, fetchedAt: cached.fetchedAt, source: 'cache-stale', available: true } : { entries: [], fetchedAt: null, source: 'unavailable', available: false };
    }
    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        const response = await fetch('https://models.dev/api.json', { signal: controller.signal, headers: { accept: 'application/json' } });
        clearTimeout(timer);
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const api = await response.json();
        const entries = buildCatalog(api);
        writeCachedCatalog(env, entries);
        return { entries, fetchedAt: Date.now(), source: 'network', available: true };
    } catch {
        return cached ? { entries: cached.entries, fetchedAt: cached.fetchedAt, source: 'cache-fallback', available: true } : { entries: [], fetchedAt: null, source: 'unavailable', available: false };
    }
}

const PROVIDER_NOISE = new Set([
    'token', 'tokens', 'plan', 'plans', 'coding', 'code', 'account', 'accounts',
    'web', 'api', 'gateway', 'proxy', 'go', 'cn', 'global', 'official',
    'vertex', 'ai', 'cloud', 'platform', 'console', 'service', 'services',
]);
function providerBrands(value) {
    return tokensOf(value) ? new Set([...tokensOf(value)].filter((token) => !PROVIDER_NOISE.has(token))) : new Set();
}
function providerAffinity(hintNorm, entry) {
    const provIdNorm = normalize(entry.providerId || '');
    const provNameNorm = normalize(entry.providerName || '');
    if (!hintNorm) return null;
    if ((provIdNorm && hintNorm === provIdNorm) || (provNameNorm && hintNorm === provNameNorm)) return 'exact';
    const hintBrands = providerBrands(hintNorm);
    const entryBrands = new Set([...providerBrands(entry.providerId || ''), ...providerBrands(entry.providerName || '')]);
    if (hintBrands.size > 0 && entryBrands.size > 0) {
        for (const token of hintBrands) if (entryBrands.has(token)) return 'brand';
    }
    return null;
}

export function matchModel(providerHint, modelId, entries = []) {
    if (!Array.isArray(entries) || entries.length === 0 || !modelId) return null;
    const wanted = normalize(modelId);
    if (!wanted) return null;
    const hintNorm = normalize(providerHint || '');
    if (!hintNorm) return null;
    let best = null;
    for (const entry of entries) {
        const affinity = providerAffinity(hintNorm, entry);
        if (!affinity) continue;
        const idNorm = normalize(entry.modelId);
        const nameNorm = normalize(entry.name);
        const canonicalNorm = normalize(entry.canonicalId || '');
        let score = 0;
        if (idNorm === wanted) score = 100;
        else if (canonicalNorm && (canonicalNorm === wanted || canonicalNorm.endsWith('-' + wanted) || canonicalNorm.endsWith('/' + wanted))) score = 90;
        else if (nameNorm === wanted) score = 78;
        else if (idNorm && (idNorm.includes(wanted) || wanted.includes(idNorm))) score = 62;
        else {
            const sim = Math.max(jaccard(tokensOf(modelId), tokensOf(entry.modelId)), jaccard(tokensOf(modelId), tokensOf(entry.name)));
            if (sim >= 0.6) score = Math.round(sim * 70);
        }
        if (score <= 0) continue;
        score += affinity === 'exact' ? 40 : 28;
        if (!best || score > best.score) best = { entry, score, affinity, tie: false };
        else if (score === best.score && (entry.providerId !== best.entry.providerId || entry.modelId !== best.entry.modelId)) best.tie = true;
    }
    if (!best || best.score < 55 || best.tie) return null;
    return {
        providerId: best.entry.providerId,
        providerName: best.entry.providerName,
        modelId: best.entry.modelId,
        name: best.entry.name,
        canonicalId: best.entry.canonicalId,
        cost: best.entry.cost,
        score: best.score,
        confidence: best.score >= 95 ? 'high' : best.score >= 75 ? 'medium' : 'low',
        providerMatch: best.affinity,
        guessed: true,
    };
}

export function estimateCostFromMatch(buckets, match, config = {}) {
    if (!match || !buckets) return null;
    const price = match.cost;
    const input = Number(buckets.inputTokens ?? buckets.uncachedInputTokens ?? 0) || 0;
    const output = Number(buckets.outputTokens ?? 0) || 0;
    const cacheRead = Number(buckets.cacheReadTokens ?? 0) || 0;
    const cacheWrite = Number(buckets.cacheWriteTokens ?? 0) || 0;
    const usd = (input * price.input + output * price.output + cacheRead * (price.cacheRead || price.input) + cacheWrite * (price.cacheWrite || price.input)) / 1e6;
    const cnyPerUsd = Number.isFinite(Number(config.cnyPerUsd)) ? Number(config.cnyPerUsd) : 7.2;
    return {
        usd,
        cny: usd * cnyPerUsd,
        currency: 'CNY',
        priceSource: 'models.dev',
        priceUsdPerMillion: price,
        fxRate: cnyPerUsd,
        confidence: match.confidence,
    };
}
