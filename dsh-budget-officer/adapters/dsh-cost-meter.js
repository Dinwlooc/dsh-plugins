import fs from 'node:fs';
import path from 'node:path';
import { homeDir } from '../config.js';
import { readJson, probePackage, buildDescriptor } from './shared.js';
import { crossCheckModels } from '../cross-check.js';
import { matchModel, estimateCostFromMatch } from '../pricing.js';
import { computeFundingAmortization, resolveProviderAlias } from '../funding.js';

export const id = 'dsh-cost-meter';
export const descriptor = buildDescriptor({
    id, name: 'dsh-cost-meter', role: 'data',
    capabilities: ['usage-ledger','price-catalog','plan-quotas','balances','budgets','history'],
    surface: ['storage:cost-meter/ledger.json','service:costMeter'],
    testedVersion: '1.9.120',
    summary: '核心用量与费用账本：从宿主上报会话用量计费，保留模型成本、API/Plan 等价、峰谷价格、预算与套餐额度。',
    install: 'dsh-cost-meter',
});

function splitProviderModel(key) {
    const text = String(key || '');
    const colon = text.indexOf(':');
    if (colon > 0) return { provider: text.slice(0, colon), model: text.slice(colon + 1) };
    const slash = text.indexOf('/');
    if (slash > 0) return { provider: text.slice(0, slash), model: text.slice(slash + 1) };
    return { provider: 'unknown', model: text };
}
function num(v) { return Number.isFinite(Number(v)) ? Number(v) : 0; }
function canonicalPlanWindow(id) {
    const key = String(id || '').toLowerCase();
    if (key === '5h' || key === 'five' || key === 'fivehour') return '5h';
    if (key === 'weekly' || key === 'week' || key === '7d') return 'weekly';
    if (key === 'monthly' || key === 'month') return 'monthly';
    if (/credits?/i.test(key)) return 'monthlyCredits';
    if (key === 'daily' || key === 'day') return 'daily';
    return String(id || 'window');
}
function normalizeQuotaBuckets(details) {
    const order = { '5h': 0, weekly: 1, daily: 2, monthly: 3, monthlyCredits: 4 };
    return (Array.isArray(details) ? details : []).map((win, index) => {
        let remainingPercent = null;
        if (win.percent !== null && win.percent !== undefined && Number.isFinite(Number(win.percent))) {
            remainingPercent = Math.max(0, Math.min(100, Math.round(100 - Number(win.percent))));
        }
        const text = typeof win.text === 'string' ? win.text : '';
        if (remainingPercent === null && text) {
            const match = text.match(/剩余[^\d]*(\d[\d,]*)\s*\/\s*(\d[\d,]*)/);
            if (match) {
                const left = Number(match[1].replace(/,/g, ''));
                const right = Number(match[2].replace(/,/g, ''));
                if (right > 0) remainingPercent = Math.max(0, Math.min(100, Math.round((left / right) * 100)));
            }
        }
        if (win.unlimited === true) remainingPercent = 100;
        const window = canonicalPlanWindow(win.id || win.window || win.name);
        return { id: String(win.id || index), window, remainingPercent, resetTime: typeof win.resetsAt === 'string' ? win.resetsAt : '', description: text };
    }).sort((a, b) => (order[a.window] ?? 9) - (order[b.window] ?? 9));
}
function mergeProviderModels(...sources) {
    const map = new Map();
    for (const source of sources) {
        if (!source || typeof source !== 'object') continue;
        for (const [key, bucket] of Object.entries(source)) {
            if (!bucket || typeof bucket !== 'object') continue;
            const prev = map.get(key) || { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 0, cost: 0, apiCost: 0 };
            for (const field of ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning', 'calls', 'cost']) prev[field] += num(bucket[field]);
            prev.apiCost += num(bucket.apiCost === undefined ? bucket.cost : bucket.apiCost);
            map.set(key, prev);
        }
    }
    return Object.fromEntries(map.entries());
}

const PLAN_LABELS = { qwen: '千问 Qwen Token Plan' };

function mapMeterState(meterState, balances, plans, cliChecklist) {
    if (!meterState || typeof meterState !== 'object') return false;
    const b = meterState.balance;
    if (b && typeof b === 'object' && (b.status === 'ok' || Number(b.totalBalance) > 0)) {
        balances.push({ provider: 'deepseek', displayName: 'DeepSeek', totalBalance: Number(b.totalBalance) || 0, currency: b.currency || 'CNY', status: b.status || 'ok', message: typeof b.message === 'string' ? b.message : '' });
    }
    const codingPlans = meterState.codingPlans && typeof meterState.codingPlans === 'object' ? meterState.codingPlans : {};
    const seen = new Set();
    for (const [id, entry] of Object.entries(codingPlans)) {
        if (!entry || typeof entry !== 'object') continue;
        if (id !== 'qwen' && entry.enabled !== true) continue;
        seen.add(id);
        const enabled = entry.enabled === true;
        const status = typeof entry.status === 'string' ? entry.status : 'off';
        const windows = entry.windows && typeof entry.windows === 'object' ? Object.keys(entry.windows).length : 0;
        const windowDetails = entry.windows && typeof entry.windows === 'object' && !Array.isArray(entry.windows)
            ? Object.entries(entry.windows).filter(([, win]) => win && typeof win === 'object').map(([id, win]) => ({
                id, name: id, window: id,
                percent: Number.isFinite(Number(win.percent)) ? Number(win.percent) : null,
                resetsAt: typeof win.resetsAt === 'string' ? win.resetsAt : '',
                text: typeof win.text === 'string' ? win.text : '',
                status: typeof win.status === 'string' ? win.status : '',
                unlimited: win.unlimited === true,
            }))
            : [];
        let planError = '';
        if (!enabled) planError = '未启用';
        else if (status === 'error') planError = typeof entry.message === 'string' && entry.message ? entry.message : '查询失败';
        else if (status === 'off') planError = typeof entry.message === 'string' && entry.message ? entry.message : '未开启查询';
        else if (status === 'ok' && windows === 0) planError = typeof entry.message === 'string' && entry.message ? entry.message : '无额度数据';
        plans.push({ provider: id, displayName: PLAN_LABELS[id] || id, status, enabled, windows, windowDetails, quotaBuckets: normalizeQuotaBuckets(windowDetails), planError, stale: entry.stale === true || status === 'error', message: typeof entry.message === 'string' ? entry.message : '' });
    }
    if (!seen.has('qwen')) plans.push({ provider: 'qwen', displayName: PLAN_LABELS.qwen, status: 'off', enabled: false, windows: 0, windowDetails: [], quotaBuckets: [], planError: '未启用', message: '' });
    const qwenEntry = codingPlans.qwen && typeof codingPlans.qwen === 'object' ? codingPlans.qwen : null;
    if (qwenEntry) {
        const qwenMessage = typeof qwenEntry.message === 'string' ? qwenEntry.message : '';
        const qwenEnabled = qwenEntry.enabled === true;
        let qwenState = 'unknown';
        if (!qwenEnabled && qwenEntry.status !== 'ok') qwenState = 'disabled';
        else if (qwenEntry.status === 'ok') qwenState = 'ready';
        else if (qwenEntry.loginRequired === true || /登录|login|auth/i.test(qwenMessage)) qwenState = 'login-required';
        else if (/未找到|not found|missing/i.test(qwenMessage)) qwenState = 'cli-missing';
        else if (qwenEntry.status === 'error' || qwenEntry.status === 'off') qwenState = qwenEntry.status === 'error' ? 'error' : 'unknown';
        cliChecklist.push({ key: 'qwen', name: '千问 Qwen CLI', state: qwenState, message: qwenMessage || (qwenState === 'disabled' ? '额度查询未启用' : ''), commands: ['npm install -g @qianwenai/qianwen-cli', 'qianwen auth login'] });
    }
    for (const [id, entry] of Object.entries(codingPlans)) {
        if (id === 'qwen' || !entry || entry.enabled !== true || entry.status === 'ok') continue;
        const message = typeof entry.message === 'string' ? entry.message : '';
        const state = entry.loginRequired === true || /登录|login|auth/i.test(message) ? 'login-required' : (/未找到|not found|missing/i.test(message) ? 'cli-missing' : 'error');
        cliChecklist.push({ key: id, name: id, state, message, commands: [] });
    }
    const gateways = Array.isArray(meterState.gatewayQuotas) ? meterState.gatewayQuotas : [];
    let hasAntigravity = false;
    for (const g of gateways) {
        if (!g || typeof g !== 'object') continue;
        const type = typeof g.type === 'string' ? g.type : 'gateway';
        if (type === 'antigravity-acp' || type === 'agy-link') {
            hasAntigravity = true;
            const gMessage = typeof g.message === 'string' ? g.message : '';
            const gState = g.status === 'ok' ? 'ready' : (/登录|login|auth|unavailable/i.test(gMessage) ? 'login-required' : (g.status === 'off' ? 'disabled' : 'error'));
            cliChecklist.push({ key: 'antigravity', name: '反重力 ACP (agy)', state: gState, message: gMessage, commands: [] });
        }
        const status = typeof g.status === 'string' ? g.status : 'error';
        const message = typeof g.message === 'string' ? g.message : '';
        const planError = status === 'ok' ? '' : (message || (status === 'off' ? '未开启' : '无额度数据'));
        plans.push({ provider: 'gateway:' + type, displayName: typeof g.label === 'string' && g.label ? g.label : type, status, enabled: status !== 'off', windows: Array.isArray(g.accounts) ? g.accounts.length : 0, windowDetails: [], quotaBuckets: [], planError, message });
    }
    if (!hasAntigravity) {
        plans.push({ provider: 'antigravity', displayName: '反重力 ACP', status: 'off', enabled: false, windows: 0, windowDetails: [], quotaBuckets: [], planError: '未配置网关来源', message: '' });
        cliChecklist.push({ key: 'antigravity', name: '反重力 ACP (agy)', state: 'unconfigured', message: '未检测到 agy 登录或未配置网关来源；需先在 DSH 外通过官方 agy 完成登录，并在 cost-meter 配置 antigravity-acp/agy-link 来源', commands: [] });
    }
    return true;
}

function quotaBucketDays(windowName) {
    const key = String(windowName || '').toLowerCase();
    if (key.includes('5h') || key.includes('five')) return 5 / 24;
    if (key.includes('week') || key.includes('7d')) return 7;
    if (key.includes('month') || key.includes('30d') || key.includes('credit')) return 30;
    if (key.includes('day') || key.includes('daily')) return 1;
    return null;
}
function resolvePlanConsumedPct(plan, windowPlans, quotaHint, providerAliases = {}) {
    const aliases = providerAliases && typeof providerAliases === 'object' && !Array.isArray(providerAliases) ? providerAliases : {};
    const prefixes = (Array.isArray(plan.providerPrefixes) ? plan.providerPrefixes : []).map((value) => resolveProviderAlias(value, aliases));
    const candidates = [];
    for (const item of Array.isArray(windowPlans) ? windowPlans : []) {
        if (!item || item.stale === true) continue;
        const provider = resolveProviderAlias(item && item.provider || '', aliases);
        const matches = prefixes.length === 0 || prefixes.some((prefix) => provider === prefix || provider.includes(prefix) || prefix.includes(provider) || (prefix.includes('qianwen') && provider.includes('qwen')));
        if (!matches) continue;
        for (const bucket of Array.isArray(item.quotaBuckets) ? item.quotaBuckets : []) {
            if (!bucket || typeof bucket.remainingPercent !== 'number' || !Number.isFinite(bucket.remainingPercent)) continue;
            const days = quotaBucketDays(bucket.window || bucket.id);
            if (days !== null) candidates.push({ days, remainingPct: bucket.remainingPercent });
        }
    }
    if (Array.isArray(quotaHint) && prefixes.some((prefix) => prefix.includes('antigravity'))) {
        for (const bucket of quotaHint) {
            if (!bucket || typeof bucket !== 'object') continue;
            const rawRemaining = bucket.remainingFraction !== undefined ? bucket.remainingFraction : (bucket.remainingPercent !== undefined ? Number(bucket.remainingPercent) / 100 : NaN);
            const remaining = Number(rawRemaining);
            const days = quotaBucketDays(bucket.window || bucket.name || bucket.id);
            if (Number.isFinite(remaining) && days !== null) candidates.push({ days, remainingPct: Math.max(0, Math.min(1, remaining)) * 100 });
        }
    }
    if (candidates.length === 0) return null;
    const wanted = Number(plan.refreshDays) > 0 ? Number(plan.refreshDays) : 7;
    let best = null; let bestDiff = Infinity;
    for (const candidate of candidates) {
        const diff = Math.abs(candidate.days - wanted);
        if (diff < bestDiff) { best = candidate; bestDiff = diff; }
    }
    if (!best || bestDiff > 1) return null;
    return Math.max(0, Math.min(100, 100 - best.remainingPct));
}
function normalizeProjectionTokens(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const fields = [
        ['input', ['uncachedInputTokens', 'inputTokens', 'input']],
        ['output', ['outputTokens', 'output']],
        ['cacheRead', ['cacheReadTokens', 'cacheRead']],
        ['cacheWrite', ['cacheWriteTokens', 'cacheWrite']],
    ];
    const out = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    for (const [field, keys] of fields) {
        for (const key of keys) {
            if (raw[key] === undefined || raw[key] === null || raw[key] === '') continue;
            const value = Number(raw[key]);
            if (!Number.isFinite(value) || value < 0) return null;
            out[field] = value;
            break;
        }
    }
    return out;
}
function projectionTokenTotal(tokens) {
    if (!tokens) return 0;
    return (Number(tokens.input) || 0) + (Number(tokens.output) || 0) + (Number(tokens.cacheRead) || 0) + (Number(tokens.cacheWrite) || 0);
}
function catalogEntriesOf(priceCatalog) {
    return Array.isArray(priceCatalog) ? priceCatalog : (priceCatalog && Array.isArray(priceCatalog.entries) ? priceCatalog.entries : []);
}
function projectedCostCny(tokens, provider, model, catalogEntries, config) {
    if (!Array.isArray(catalogEntries) || catalogEntries.length === 0) return null;
    const hint = /antigravity|agy/i.test(String(provider || '')) ? 'google' : String(provider || '');
    const match = matchModel(hint, model, catalogEntries);
    if (!match) return null;
    const priced = estimateCostFromMatch({ inputTokens: tokens.input, outputTokens: tokens.output, cacheReadTokens: tokens.cacheRead, cacheWriteTokens: tokens.cacheWrite }, match, config);
    if (!priced || !Number.isFinite(Number(priced.cny)) || Number(priced.cny) <= 0) return null;
    return Number(priced.cny);
}
function loadProjection(env, sessionId, cache) {
    if (!sessionId) return { status: 'missing', models: new Map(), totals: null };
    if (cache.has(sessionId)) return cache.get(sessionId);
    const file = path.join(homeDir(env), 'storages', 'session_projcache', 'sessions', sessionId + '.json');
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch { const res = { status: 'missing', models: new Map(), totals: null }; cache.set(sessionId, res); return res; }
    let json;
    try { json = JSON.parse(text); } catch { const res = { status: 'corrupt', models: new Map(), totals: null }; cache.set(sessionId, res); return res; }
    const rows = json && json.record && json.record.rows && typeof json.record.rows === 'object' ? json.record.rows : null;
    if (!rows) { const res = { status: 'corrupt', models: new Map(), totals: null }; cache.set(sessionId, res); return res; }
    const models = new Map();
    const turnEntries = rows.antigravityNativeTurnUsage && rows.antigravityNativeTurnUsage.val && rows.antigravityNativeTurnUsage.val.entries;
    if (turnEntries && typeof turnEntries === 'object') {
        for (const entry of Object.values(turnEntries)) {
            if (!entry || typeof entry !== 'object') continue;
            const tokens = normalizeProjectionTokens(entry);
            if (!tokens || projectionTokenTotal(tokens) <= 0) continue;
            const route = entry.route && typeof entry.route === 'object' ? entry.route : {};
            const provider = typeof route.provider === 'string' && route.provider ? route.provider : 'unknown';
            const model = typeof route.model === 'string' && route.model ? route.model : 'unknown';
            const key = provider + '|' + model;
            const prev = models.get(key) || { provider, model, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
            for (const field of ['input', 'output', 'cacheRead', 'cacheWrite']) prev.tokens[field] += tokens[field];
            models.set(key, prev);
        }
    }
    const totals = normalizeProjectionTokens(rows.antigravityNativeUsage && rows.antigravityNativeUsage.val && rows.antigravityNativeUsage.val.totals);
    let result;
    if (models.size > 0) result = { status: 'ok', mode: 'turn-entries', models, totals };
    else if (totals && projectionTokenTotal(totals) > 0) result = { status: 'ok', mode: 'totals', models, totals };
    else result = { status: 'empty', mode: 'none', models, totals: null };
    cache.set(sessionId, result);
    return result;
}
export async function collect({ env = process.env, config = {}, priceCatalog = null, serviceProbe = null, quotaHint = null } = {}) {
    const profile = probePackage(env, 'dsh-cost-meter');
    const ledgerPath = path.join(homeDir(env), 'storages', 'cost-meter', 'ledger.json');
    const ledger = readJson(ledgerPath);
    const cnyPerUsd = Number.isFinite(Number(config.cnyPerUsd)) ? Number(config.cnyPerUsd) : 7.2;
    const ledgerConfig = ledger && ledger.config && typeof ledger.config === 'object' ? ledger.config : {};
    const peakEnabled = ledgerConfig.peakEnabled === true;
    const priceModels = ledgerConfig.prices && ledgerConfig.prices.models && typeof ledgerConfig.prices.models === 'object' ? ledgerConfig.prices.models : {};
    const peakRatioFor = (modelName) => {
        const key = Object.keys(priceModels).find((k) => modelName === k || modelName.startsWith(k + '-'));
        const entry = key ? priceModels[key] : null;
        if (!entry || !entry.peak || !entry.offPeak) return 1;
        const ratios = ['cacheMiss', 'cacheHit', 'output'].map((field) => Number(entry.offPeak[field]) > 0 ? Number(entry.peak[field]) / Number(entry.offPeak[field]) : 1).filter((n) => Number.isFinite(n) && n > 1);
        return ratios.length ? Math.max(...ratios) : 1;
    };
    const balances = [];
    const plans = [];
    const cliChecklist = [];
    const quotaDiagnostics = { source: 'none', available: false, reason: 'costMeter service unavailable' };
    if (typeof serviceProbe === 'function') {
        try {
            const service = serviceProbe('costMeter');
            if (service && typeof service.getState === 'function') {
                const meterState = await service.getState();
                if (mapMeterState(meterState, balances, plans, cliChecklist)) {
                    quotaDiagnostics.source = 'costMeter.getState';
                    quotaDiagnostics.available = true;
                    quotaDiagnostics.reason = '';
                } else quotaDiagnostics.reason = 'costMeter.getState returned no state';
            } else if (service) quotaDiagnostics.reason = 'costMeter.getState missing';
        } catch (error) {
            quotaDiagnostics.reason = 'costMeter.getState failed: ' + String(error && error.message ? error.message : error);
        }
    }
    const empty = { available: false, source: 'dsh-cost-meter', ledgerPath, balances, plans, cliChecklist, quota: quotaDiagnostics, usage: {}, crossCheck: { total: 0, ledger: 0, verified: 0, divergent: 0, supplemented: 0, insufficient: 0, ledgerOnly: 0 } };
    if (!ledger || ledger.version !== 1 || !ledger.days || typeof ledger.days !== 'object') {
        return { descriptor: { ...descriptor, installed: profile.installed, enabled: profile.enabled, version: profile.version, source: profile.source }, data: empty };
    }
    const orderedDayKeys = Object.keys(ledger.days).sort();
    const sessionDayWeights = new Map();
    const sessionAgKeyWeights = new Map();
    for (const dayKey of orderedDayKeys) {
        const day = ledger.days[dayKey]; if (!day || typeof day !== 'object' || !Array.isArray(day.sessions)) continue;
        for (const session of day.sessions) {
            if (!session || typeof session !== 'object' || !session.id || !session.byProviderModel || typeof session.byProviderModel !== 'object') continue;
            let dayWeight = 0; let hasAg = false;
            for (const [key, bucket] of Object.entries(session.byProviderModel)) {
                if (!bucket || typeof bucket !== 'object') continue;
                const parsed = splitProviderModel(key);
                if (!parsed.provider.startsWith('antigravity')) continue;
                hasAg = true;
                const weight = num(bucket.input) + num(bucket.output) + num(bucket.cacheRead) + num(bucket.cacheWrite);
                dayWeight += weight;
                if (!sessionAgKeyWeights.has(session.id)) sessionAgKeyWeights.set(session.id, new Map());
                const keyMap = sessionAgKeyWeights.get(session.id);
                const prev = keyMap.get(parsed.provider + '|' + parsed.model) || { provider: parsed.provider, model: parsed.model, weight: 0 };
                prev.weight += weight; keyMap.set(parsed.provider + '|' + parsed.model, prev);
            }
            if (!hasAg) continue;
            if (!sessionDayWeights.has(session.id)) sessionDayWeights.set(session.id, new Map());
            const weightMap = sessionDayWeights.get(session.id);
            weightMap.set(dayKey, (weightMap.get(dayKey) || 0) + dayWeight);
        }
    }
    const catalogEntries = catalogEntriesOf(priceCatalog);
    const projectionCache = new Map();
    const projectionStats = { turn: new Set(), totals: new Set(), missing: new Set(), corrupt: new Set(), empty: new Set(), multi: new Set(), degraded: new Set() };
    function resolveSessionProjection(sessionId, dayKey, fallbackKeys) {
        const proj = loadProjection(env, sessionId, projectionCache);
        if (proj.status !== 'ok') return { status: proj.status, models: [] };
        let base = [];
        if (proj.mode === 'turn-entries') {
            const merged = new Map();
            for (const item of proj.models.values()) {
                let provider = item.provider; let model = item.model;
                if ((provider === 'unknown' || model === 'unknown') && fallbackKeys.length === 1) { provider = fallbackKeys[0].provider; model = fallbackKeys[0].model; }
                const key = provider + '|' + model;
                const prev = merged.get(key) || { provider, model, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
                for (const field of ['input', 'output', 'cacheRead', 'cacheWrite']) prev.tokens[field] += item.tokens[field] || 0;
                merged.set(key, prev);
            }
            base = [...merged.values()];
        } else {
            const keys = Array.isArray(fallbackKeys) ? fallbackKeys : [];
            if (keys.length === 0) return { status: 'unmapped', models: [] };
            const keyWeights = sessionAgKeyWeights.get(sessionId) || new Map();
            const weighted = keys.map((item) => ({ ...item, weight: (keyWeights.get(item.provider + '|' + item.model) || {}).weight || 0 }));
            const totalWeight = weighted.reduce((n, item) => n + item.weight, 0);
            base = weighted.map((item, index) => {
                const share = totalWeight > 0 ? item.weight / totalWeight : 1 / weighted.length;
                const tokens = {};
                for (const field of ['input', 'output', 'cacheRead', 'cacheWrite']) tokens[field] = (proj.totals[field] || 0) * share;
                return { provider: item.provider, model: item.model, tokens };
            });
        }
        const dayWeights = sessionDayWeights.get(sessionId) || new Map([[dayKey, 0]]);
        const totalDayWeight = [...dayWeights.values()].reduce((n, value) => n + value, 0);
        const currentWeight = dayWeights.get(dayKey) || 0;
        const share = totalDayWeight > 0 ? currentWeight / totalDayWeight : 1 / dayWeights.size;
        const models = base.map((item) => {
            const tokens = {};
            for (const field of ['input', 'output', 'cacheRead', 'cacheWrite']) tokens[field] = (item.tokens[field] || 0) * share;
            return { provider: item.provider, model: item.model, tokens };
        });
        return { status: 'ok', mode: proj.mode, models, degraded: proj.mode === 'totals' && fallbackKeys.length > 1 ? 'totals-split-by-ledger-weights' : '' };
    }
    const modelMap = new Map(); const daily = []; const fundingEvents = []; let eventSeq = 0;
    let totalCostUsd = 0, totalApiCostUsd = 0, totalTokens = 0, totalCalls = 0;
    for (const dayKey of orderedDayKeys) {
        const day = ledger.days[dayKey]; if (!day || typeof day !== 'object') continue;
        const dayCostUsdLedger = num(day.cost), dayApiUsdLedger = num(day.apiCost === undefined ? day.cost : day.apiCost);
        const dayTokensLedger = num(day.input) + num(day.output) + num(day.cacheRead) + num(day.cacheWrite);
        const dayCalls = num(day.calls);
        const merged = day.byProviderModel && typeof day.byProviderModel === 'object' && Object.keys(day.byProviderModel).length > 0
            ? mergeProviderModels(day.byProviderModel)
            : (Array.isArray(day.sessions) ? mergeProviderModels(...day.sessions.map((session) => session && session.byProviderModel)) : {});
        const ledgerBuckets = {};
        for (const [key, bucket] of Object.entries(merged)) {
            if (!bucket || typeof bucket !== 'object') continue;
            ledgerBuckets[key] = { input: num(bucket.input), output: num(bucket.output), cacheRead: num(bucket.cacheRead), cacheWrite: num(bucket.cacheWrite), reasoning: num(bucket.reasoning), calls: num(bucket.calls), cost: num(bucket.cost), apiCost: bucket.apiCost === undefined ? num(bucket.cost) : num(bucket.apiCost) };
        }
        const projectedModels = new Map();
        let coveredCostUsd = 0, coveredApiUsd = 0, coveredTokens = 0, emittedEvents = 0;
        if (Array.isArray(day.sessions)) {
            for (const session of day.sessions) {
                if (!session || typeof session !== 'object' || !session.byProviderModel || typeof session.byProviderModel !== 'object') continue;
                const ts = Number(session.at);
                const agEntries = Object.entries(session.byProviderModel).filter(([key, bucket]) => bucket && typeof bucket === 'object' && splitProviderModel(key).provider.startsWith('antigravity'));
                let coveredAg = false;
                if (agEntries.length > 0) {
                    const fallbackKeys = agEntries.map(([key]) => splitProviderModel(key));
                    const projRes = typeof session.id === 'string' && session.id ? resolveSessionProjection(session.id, dayKey, fallbackKeys) : { status: 'missing', models: [] };
                    if (projRes.status === 'ok' && projRes.models.length > 0) {
                        if (projRes.mode === 'turn-entries') projectionStats.turn.add(session.id); else projectionStats.totals.add(session.id);
                        if (projRes.models.length > 1) projectionStats.multi.add(session.id);
                        if (projRes.degraded) projectionStats.degraded.add(session.id);
                        const sessionAgCostUsd = agEntries.reduce((n, [, bucket]) => n + num(bucket.cost), 0);
                        const sessionAgApiUsd = agEntries.reduce((n, [, bucket]) => n + (bucket.apiCost === undefined ? num(bucket.cost) : num(bucket.apiCost)), 0);
                        const sessionAgTokens = agEntries.reduce((n, [, bucket]) => n + num(bucket.input) + num(bucket.output) + num(bucket.cacheRead) + num(bucket.cacheWrite), 0);
                        const sessionAgCalls = agEntries.reduce((n, [, bucket]) => n + num(bucket.calls), 0);
                        for (const [key, bucket] of agEntries) {
                            const target = ledgerBuckets[key]; if (!target) continue;
                            const subtract = (value, amount) => { const diff = value - amount; return Math.abs(diff) < 1e-9 ? 0 : Math.max(0, diff); };
                            target.input = subtract(target.input, num(bucket.input));
                            target.output = subtract(target.output, num(bucket.output));
                            target.cacheRead = subtract(target.cacheRead, num(bucket.cacheRead));
                            target.cacheWrite = subtract(target.cacheWrite, num(bucket.cacheWrite));
                            target.reasoning = subtract(target.reasoning, num(bucket.reasoning));
                            target.calls = subtract(target.calls, num(bucket.calls));
                            target.cost = subtract(target.cost, num(bucket.cost));
                            target.apiCost = subtract(target.apiCost, bucket.apiCost === undefined ? num(bucket.cost) : num(bucket.apiCost));
                        }
                        coveredCostUsd += sessionAgCostUsd; coveredApiUsd += sessionAgApiUsd; coveredTokens += sessionAgTokens;
                        const totalProjectedTokens = projRes.models.reduce((n, item) => n + projectionTokenTotal(item.tokens), 0);
                        for (const item of projRes.models) {
                            const totalTokens = projectionTokenTotal(item.tokens);
                            if (totalTokens <= 0) continue;
                            const pricedCny = projectedCostCny(item.tokens, item.provider, item.model, catalogEntries, config);
                            const fallbackCny = sessionAgCostUsd > 0 && totalProjectedTokens > 0 ? sessionAgCostUsd * cnyPerUsd * (totalTokens / totalProjectedTokens) : 0;
                            const costCny = pricedCny !== null ? pricedCny : fallbackCny;
                            const costUsd = costCny / cnyPerUsd;
                            const key = item.provider + '|' + item.model;
                            const prev = projectedModels.get(key) || { key: item.provider + ':' + item.model, provider: item.provider, model: item.model, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, apiCostUsd: 0, calls: 0, reasoningTokens: 0, tokensTotal: 0 };
                            for (const field of ['input', 'output', 'cacheRead', 'cacheWrite']) prev.tokens[field] += item.tokens[field] || 0;
                            prev.tokensTotal += totalTokens;
                            prev.costUsd += costUsd; prev.apiCostUsd += costUsd;
                            projectedModels.set(key, prev);
                            if (costUsd > 0) {
                                fundingEvents.push({ id: dayKey + '|' + (eventSeq++), day: dayKey, timestamp: Number.isFinite(ts) && ts > 0 ? ts : null, provider: item.provider, model: item.model, costCny: costCny, tokens: { ...item.tokens } });
                                emittedEvents += 1;
                            }
                        }
                        const projectedTotal = projRes.models.reduce((n, item) => n + projectionTokenTotal(item.tokens), 0);
                        for (const item of projRes.models) {
                            const totalTokens = projectionTokenTotal(item.tokens);
                            if (totalTokens <= 0) continue;
                            const prev = projectedModels.get(item.provider + '|' + item.model);
                            if (prev) prev.calls += projectedTotal > 0 ? sessionAgCalls * (totalTokens / projectedTotal) : 0;
                        }
                        coveredAg = true;
                    } else if (projRes.status === 'missing') projectionStats.missing.add(session.id || 'unknown-session');
                    else if (projRes.status === 'corrupt') projectionStats.corrupt.add(session.id || 'unknown-session');
                    else if (projRes.status === 'empty') projectionStats.empty.add(session.id || 'unknown-session');
                }
                for (const [key, bucket] of Object.entries(session.byProviderModel)) {
                    if (!bucket || typeof bucket !== 'object') continue;
                    const parsed = splitProviderModel(key);
                    if (coveredAg && parsed.provider.startsWith('antigravity')) continue;
                    const cost = num(bucket.cost) * cnyPerUsd;
                    if (!(cost > 0)) continue;
                    const tokens = { input: num(bucket.input), output: num(bucket.output), cacheRead: num(bucket.cacheRead), cacheWrite: num(bucket.cacheWrite) };
                    fundingEvents.push({ id: dayKey + '|' + (eventSeq++), day: dayKey, timestamp: Number.isFinite(ts) && ts > 0 ? ts : null, provider: parsed.provider, model: parsed.model, costCny: cost, tokens });
                    emittedEvents += 1;
                }
            }
        }
        const normalizedModels = [];
        for (const [key, bucket] of Object.entries(ledgerBuckets)) {
            const tokens = { input: bucket.input, output: bucket.output, cacheRead: bucket.cacheRead, cacheWrite: bucket.cacheWrite };
            if (projectionTokenTotal(tokens) <= 1e-6 && bucket.cost <= 1e-9) continue;
            const parsed = splitProviderModel(key);
            normalizedModels.push({ key, provider: parsed.provider, model: parsed.model, tokens, costUsd: bucket.cost, apiCostUsd: bucket.apiCost, calls: bucket.calls, reasoningTokens: bucket.reasoning });
        }
        for (const item of projectedModels.values()) {
            normalizedModels.push({ key: item.key, provider: item.provider, model: item.model, tokens: item.tokens, costUsd: item.costUsd, apiCostUsd: item.apiCostUsd, calls: item.calls, reasoningTokens: item.reasoningTokens });
        }
        const dayModelRows = normalizedModels.map((item) => ({
            provider: item.provider, model: item.model,
            costCny: item.costUsd * cnyPerUsd, apiCostCny: item.apiCostUsd * cnyPerUsd,
            planEquivalentCny: Math.max(0, item.costUsd - item.apiCostUsd) * cnyPerUsd,
            tokens: { ...item.tokens },
        }));
        if (emittedEvents === 0) {
            for (const item of normalizedModels) if (item.costUsd > 0) fundingEvents.push({ id: dayKey + '|' + (eventSeq++), day: dayKey, timestamp: null, provider: item.provider, model: item.model, costCny: item.costUsd * cnyPerUsd, tokens: { ...item.tokens } });
        }
        const projectedCostUsd = [...projectedModels.values()].reduce((n, item) => n + item.costUsd, 0);
        const projectedTokens = [...projectedModels.values()].reduce((n, item) => n + projectionTokenTotal(item.tokens), 0);
        const dayCostUsd = Math.max(0, dayCostUsdLedger - coveredCostUsd + projectedCostUsd);
        const dayApiUsd = Math.max(0, dayApiUsdLedger - coveredApiUsd + projectedCostUsd);
        const dayTokens = Math.max(0, dayTokensLedger - coveredTokens + projectedTokens);
        daily.push({ day: dayKey, cost: dayCostUsd * cnyPerUsd, costUsd: dayCostUsd, apiCostCny: dayApiUsd * cnyPerUsd, planEquivalentCny: Math.max(0, dayCostUsd - dayApiUsd) * cnyPerUsd, models: dayModelRows, tokens: dayTokens, calls: dayCalls });
        totalCostUsd += dayCostUsd; totalApiCostUsd += dayApiUsd; totalTokens += dayTokens; totalCalls += dayCalls;
        for (const item of normalizedModels) {
            const prev = modelMap.get(item.key) || { key: item.key, provider: item.provider, model: item.model, tokens: 0, costUsd: 0, apiCostUsd: 0, calls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 };
            prev.inputTokens += item.tokens.input; prev.outputTokens += item.tokens.output; prev.cacheReadTokens += item.tokens.cacheRead; prev.cacheWriteTokens += item.tokens.cacheWrite; prev.reasoningTokens += item.reasoningTokens;
            prev.costUsd += item.costUsd; prev.apiCostUsd += item.apiCostUsd; prev.calls += item.calls;
            prev.tokens = prev.inputTokens + prev.outputTokens + prev.cacheReadTokens + prev.cacheWriteTokens;
            modelMap.set(item.key, prev);
        }
    }
    const projectedSessions = new Set([...projectionStats.turn, ...projectionStats.totals]);
    const antigravityProjection = {
        sessions: sessionDayWeights.size,
        projectedSessions: projectedSessions.size,
        turnEntrySessions: projectionStats.turn.size,
        totalsSessions: projectionStats.totals.size,
        missingProjections: projectionStats.missing.size,
        corruptProjections: projectionStats.corrupt.size,
        emptyProjections: projectionStats.empty.size,
        multiModelSessions: projectionStats.multi.size,
        crossDaySessions: [...sessionDayWeights.values()].filter((weights) => weights.size > 1).length,
        degradedSessions: projectionStats.degraded.size,
        degraded: projectionStats.missing.size > 0 || projectionStats.corrupt.size > 0 || projectionStats.empty.size > 0 || projectionStats.degraded.size > 0,
    };
    const rawModels = [...modelMap.values()].sort((a, b) => (b.tokens - a.tokens) || (b.costUsd - a.costUsd)).slice(0, 12).map((m) => {
        const peakRatio = peakRatioFor(m.model);
        return { ...m, cost: m.costUsd * cnyPerUsd, peakTiered: peakRatio > 1, peakRatio };
    });
    const checked = crossCheckModels(rawModels, priceCatalog, { ...config, peakEnabled });
    const topModels = checked.models.map((m) => ({ ...m, cost: m.costFinalCny !== null && m.costFinalCny !== undefined ? m.costFinalCny : m.cost }));
    const today = (() => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })();
    const quotaUsedPctByPlan = {};
    for (const plan of Array.isArray(config.fundingPlans) ? config.fundingPlans : []) {
        const pct = resolvePlanConsumedPct(plan, plans, quotaHint, config.providerAliases || {});
        if (pct !== null) quotaUsedPctByPlan[plan.name] = pct;
    }
    const funding = computeFundingAmortization({ plans: config.fundingPlans || [], days: daily, cnyPerUsd, today, currentUsedPctByPlan: quotaUsedPctByPlan, events: fundingEvents, priceCatalog, providerAliases: config.providerAliases || {} });
    for (const row of daily) {
        const contribution = funding.days[row.day];
        if (contribution) {
            row.fundingCny = contribution.fundingCny;
            row.fundingUsedCny = contribution.fundingUsedCny;
            row.amortizedSelfCny = contribution.amortizedSelfCny;
            row.amortizedScheduledCny = contribution.amortizedScheduledCny;
            row.amortizedTotalCny = contribution.amortizedTotalCny;
            row.amortizedModels = contribution.amortizedModels;
            row.scheduledBlocks = contribution.scheduledBlocks;
            row.assumedModels = contribution.assumedModels;
            row.assumedSelfCny = contribution.assumedSelfCny;
        }
    }
    const dayMap = new Map(daily.map((row) => [row.day, row]));
    const cutoff = new Date(Date.parse(today + 'T00:00:00Z') - 29 * 86400000).toISOString().slice(0, 10);
    for (const [dayKey, contribution] of Object.entries(funding.days)) {
        if (dayKey > today || dayKey < cutoff || dayMap.has(dayKey)) continue;
        if (!contribution) continue;
        const hasFunding = (Array.isArray(contribution.scheduledBlocks) && contribution.scheduledBlocks.length > 0) || (Array.isArray(contribution.amortizedModels) && contribution.amortizedModels.length > 0) || (Array.isArray(contribution.assumedModels) && contribution.assumedModels.length > 0) || (Number(contribution.amortizedSelfCny) || 0) > 0 || (Number(contribution.amortizedScheduledCny) || 0) > 0 || (Number(contribution.assumedSelfCny) || 0) > 0;
        if (!hasFunding) continue;
        const zeroRow = {
            day: dayKey, cost: 0, costUsd: 0, apiCostCny: 0, planEquivalentCny: 0, models: [], tokens: 0, calls: 0,
            fundingCny: contribution.fundingCny, fundingUsedCny: contribution.fundingUsedCny,
            amortizedSelfCny: contribution.amortizedSelfCny, amortizedScheduledCny: contribution.amortizedScheduledCny,
            amortizedTotalCny: contribution.amortizedTotalCny, amortizedModels: contribution.amortizedModels, assumedModels: contribution.assumedModels, assumedSelfCny: contribution.assumedSelfCny, scheduledBlocks: contribution.scheduledBlocks,
        };
        daily.push(zeroRow);
        dayMap.set(dayKey, zeroRow);
    }
    daily.sort((a, b) => a.day.localeCompare(b.day));
    const todayRow = daily.find((d) => d.day === today) || { day: today, cost: 0, tokens: 0, calls: 0 };
    const last7 = daily.slice(-7);
    return {
        descriptor: { ...descriptor, installed: profile.installed, enabled: profile.enabled, version: profile.version, source: profile.source },
        data: {
            available: true, source: 'dsh-cost-meter', ledgerPath, balances, plans, cliChecklist, quota: quotaDiagnostics, crossCheck: checked.summary,
            usage: {
                days: daily.length, totalCostCny: totalCostUsd * cnyPerUsd, totalApiCostCny: totalApiCostUsd * cnyPerUsd, totalTokens, totalCalls,
                today: todayRow,
                last7: { cost: last7.reduce((n, d) => n + d.cost, 0), tokens: last7.reduce((n, d) => n + d.tokens, 0), calls: last7.reduce((n, d) => n + d.calls, 0) },
                daily: daily.slice(-30), topModels, crossCheck: checked.summary,
                pricingCaliber: { source: 'dsh-cost-meter ledger cost (tier at call time)', peakEnabled, peakWindows: Array.isArray(ledgerConfig.peakWindows) ? ledgerConfig.peakWindows : [], peakHolidays: Array.isArray(ledgerConfig.peakHolidays) ? ledgerConfig.peakHolidays : [], peakEffectiveAt: typeof ledgerConfig.peakEffectiveAt === 'string' ? ledgerConfig.peakEffectiveAt : '', peakTimeZone: typeof ledgerConfig.peakTimeZone === 'string' ? ledgerConfig.peakTimeZone : '', blended: true },
                funding: { configured: funding.configured, totalAllocationCny: funding.totalAllocationCny, totalCashVarianceCny: funding.totalCashVarianceCny, totalSelfAmortizedCny: funding.totalSelfAmortizedCny, totalScheduledCny: funding.totalScheduledCny, totalAssumedCny: funding.totalAssumedCny, quotaUsedPctByPlan, plans: funding.plans },
                antigravityProjection,
                costNote: 'ledger costs are stored in USD and displayed in CNY via configured fx; Plan equivalents remain separate in cost-meter',
            },
        },
    };
}
