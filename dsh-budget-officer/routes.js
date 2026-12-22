import fs from 'node:fs';
import path from 'node:path';
import { collectAdapters } from './adapters/index.js';
import { listSchemes, previewScheme, applyScheme } from './schemes.js';
import { homeDir, DEFAULTS } from './config.js';
import { loadPriceCatalog, matchModel, estimateCostFromMatch } from './pricing.js';
import { runProbe } from './probe.js';
import { resolveProviderAlias } from './funding.js';
import { listActionsForCliItem, executeIntegrationAction, checkBudgetWatchGrantCompatibility } from './compatibility.js';

function readLedgerCny(env, cnyPerUsd) {
    try {
        const home = env && typeof env.DSH_HOME === 'string' && env.DSH_HOME ? env.DSH_HOME : (env && typeof env._home === 'string' ? env._home : '');
        if (!home) return null;
        const parsed = JSON.parse(fs.readFileSync(path.join(home, 'storages', 'cost-meter', 'ledger.json'), 'utf8'));
        const d = new Date(); const p = (n) => String(n).padStart(2, '0');
        const today = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
        const row = parsed && parsed.days && parsed.days[today];
        if (!row) return 0;
        const cost = Number(row.cost);
        if (!Number.isFinite(cost)) return null;
        return cost * (Number(cnyPerUsd) || 7.2);
    } catch { return null; }
}
function localDateKey(value = new Date()) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return date.getFullYear() + '-' + p(date.getMonth() + 1) + '-' + p(date.getDate());
}
function probeHistoryFile(env) {
    const home = env && typeof env.DSH_HOME === 'string' && env.DSH_HOME ? env.DSH_HOME : (env && typeof env._home === 'string' ? env._home : '');
    return home ? path.join(home, 'budget-officer', 'probe-history.json') : '';
}
function readProbeHistoryFile(env) {
    try {
        const file = probeHistoryFile(env);
        if (!file) return [];
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item === 'object') : [];
    } catch { return []; }
}
function writeProbeHistoryFile(env, list) {
    try {
        const file = probeHistoryFile(env);
        if (!file) return;
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const temp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
        fs.writeFileSync(temp, JSON.stringify(list), 'utf8');
        fs.renameSync(temp, file);
    } catch { /* history persistence is best effort */ }
}

function sendJson(response, status, value) {
    const body = JSON.stringify(value);
    response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body) });
    response.end(body);
}
function assertTrustedRequest(request) {
    const origin = request && request.headers ? request.headers.origin : undefined;
    if (origin === undefined) return;
    if (typeof origin !== 'string' || origin === '' || origin === 'null') throw new Error('cross-origin requests are not allowed');
    const host = request.headers.host;
    if (typeof host !== 'string' || host === '') throw new Error('cross-origin requests are not allowed');
    let parsed;
    try { parsed = new URL(origin); } catch { throw new Error('cross-origin requests are not allowed'); }
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.host !== host) throw new Error('cross-origin requests are not allowed');
}
function rejectCrossOrigin(request, response) {
    try { assertTrustedRequest(request); return false; } catch (error) { sendJson(response, 403, { ok: false, error: String(error && error.message ? error.message : error) }); return true; }
}
function readJsonBody(request, limit = 64 * 1024) {
    return new Promise((resolve, reject) => {
        const chunks = []; let size = 0;
        request.on('data', (chunk) => { size += chunk.length; if (size > limit) { reject(new Error('body too large')); request.destroy(); return; } chunks.push(chunk); });
        request.on('end', () => { const text = Buffer.concat(chunks).toString('utf8').trim(); if (text === '') return resolve({}); try { resolve(JSON.parse(text)); } catch { reject(new Error('invalid JSON body')); } });
        request.on('error', reject);
    });
}

function flattenBudgetRecords(list, out = []) {
    for (const record of Array.isArray(list) ? list : []) {
        if (!record || typeof record !== 'object') continue;
        out.push(record);
        if (Array.isArray(record.children) && record.children.length > 0) flattenBudgetRecords(record.children, out);
    }
    return out;
}

async function attachSessionTitles(budgetWatch, sessionQuery) {
    const records = flattenBudgetRecords(budgetWatch && Array.isArray(budgetWatch.records) ? budgetWatch.records : []);
    const diag = { attempted: records.length, requested: 0, fulfilled: 0, rejected: 0, titles: 0, firstError: null, sample: [] };
    if (records.length === 0 || !sessionQuery || typeof sessionQuery.readTitleSnapshots !== 'function') return diag;
    const variants = new Map();
    for (const record of records) {
        const id = String(record.sessionId || '');
        if (!id) continue;
        variants.set(id, id.startsWith('session-') ? [id, id.slice(8)] : [id, 'session-' + id]);
    }
    const ids = [];
    for (const list of variants.values()) for (const id of list) if (!ids.includes(id)) ids.push(id);
    if (ids.length === 0) return diag;
    diag.requested = ids.length;
    let results;
    try { results = await sessionQuery.readTitleSnapshots(ids); }
    catch (error) { diag.firstError = String(error && error.message ? error.message : error); return diag; }
    if (!Array.isArray(results)) { diag.firstError = 'results not array'; return diag; }
    const titles = new Map();
    results.forEach((result, index) => {
        const id = result && typeof result.sessionId === 'string' ? result.sessionId : ids[index];
        if (result && result.status === 'fulfilled') diag.fulfilled += 1;
        else { diag.rejected += 1; if (!diag.firstError && result && result.reason) diag.firstError = String(result.reason.message || result.reason); }
        if (result && result.status === 'fulfilled' && result.value) {
            const rawTitle = result.value.title;
            const titleText = typeof rawTitle === 'string' ? rawTitle : (rawTitle && typeof rawTitle.title === 'string' ? rawTitle.title : '');
            if (titleText) titles.set(id, titleText);
        }
    });
    diag.titles = titles.size;
    diag.sample = [...titles.entries()].slice(0, 3);
    for (const record of records) {
        const list = variants.get(String(record.sessionId || '')) || [];
        for (const candidate of list) {
            if (titles.has(candidate)) { record.title = titles.get(candidate); break; }
        }
    }
    return diag;
}

export function createDashboardActions({ state, envProvider, serviceProbe, probeOptions } = {}) {
    const resolveEnv = () => ({ ...(typeof envProvider === 'function' ? envProvider() : process.env) });
    let probing = false;
    let probeHistory = [];
    const publicProbeHistory = (env) => (env ? readProbeHistoryFile(env) : probeHistory).map((item) => ({ ...item }));
    async function probe(payload = {}) {
        if (probing) return { ok: false, code: 'probe-busy', message: '已有一次探测正在进行，请等它结束再试。' };
        probing = true;
        let probeCfg = { ...DEFAULTS.probe, ...(state.config.probe || {}) };
        const record = { at: new Date().toISOString(), day: localDateKey(new Date()), ok: false, sent: false, code: '', planName: '', provider: '' };
        const viewHistory = () => [{ ...record }, ...probeHistory].slice(0, probeCfg.historyLimit);
        let historyEnv = null;
        try {
            const env = resolveEnv(); env._home = state.home;
            historyEnv = env;
            probeCfg = { ...DEFAULTS.probe, ...(state.config.probe || {}) };
            probeHistory = readProbeHistoryFile(env).slice(0, probeCfg.historyLimit);
            const plans = Array.isArray(state.config.fundingPlans) ? state.config.fundingPlans : [];
            const requestedName = typeof payload.planName === 'string' ? payload.planName : '';
            const requestedProvider = typeof payload.provider === 'string' ? payload.provider : '';
            let plan = requestedName ? plans.find((item) => item.name === requestedName) : null;
            if (!plan && requestedProvider) {
                const aliases = state.config.providerAliases || {};
                const requestedLower = requestedProvider.trim().toLowerCase();
                const resolvedRequested = resolveProviderAlias(requestedProvider, aliases);
                plan = plans.find((item) => (item.providerPrefixes || []).some((p) => {
                    const rawPrefix = String(p || '').trim().toLowerCase();
                    if (requestedLower && rawPrefix.startsWith(requestedLower)) return true;
                    return resolvedRequested !== '' && resolveProviderAlias(p, aliases).startsWith(resolvedRequested);
                }));
            }
            if (!plan && plans.length === 1) plan = plans[0];
            if (!plan) {
                record.code = 'no-plan'; record.message = plans.length === 0 ? '还没有可标定的套餐，请先添加套餐卡牌。' : '请指明要标定的套餐。';
                return { ok: false, code: 'no-plan', message: record.message, history: viewHistory() };
            }
            record.planName = plan.name; record.provider = requestedProvider || '';
            const today = localDateKey(new Date());
            const usedToday = probeHistory.filter((item) => (item.day || localDateKey(item.at)) === today && item.sent === true).length;
            if (usedToday >= probeCfg.dailyLimit) {
                record.code = 'daily-limit'; record.message = '今天已经探测 ' + usedToday + ' 次，达到每日上限（' + probeCfg.dailyLimit + ' 次），明天再试或手动填写标定。';
                return { ok: false, code: 'daily-limit', message: record.message, history: viewHistory() };
            }
            const overrides = probeOptions && typeof probeOptions === 'object' ? probeOptions : {};
            const result = await runProbe({
                config: state.config, env, plan, provider: requestedProvider || undefined,
                adapters: overrides.adapters, runCommand: overrides.runCommand, sleep: overrides.sleep, now: overrides.now,
                ledgerSnapshot: overrides.ledgerSnapshot || (async () => readLedgerCny(env, state.config.cnyPerUsd)),
                priceOf: overrides.priceOf || (async (usage, adapter) => {
                    try {
                        const catalog = await loadPriceCatalog({ env, config: state.config, allowFetch: state.config.enableModelsDev === true });
                        const providerHint = adapter && adapter.id === 'antigravity' ? 'google' : String((plan.providerPrefixes || [])[0] || (adapter && adapter.id) || '');
                        const match = matchModel(providerHint, usage.model || '', catalog.entries || []);
                        if (!match) return null;
                        const estimate = estimateCostFromMatch(usage.tokens || {}, match, state.config);
                        return estimate && Number.isFinite(Number(estimate.cny)) ? Number(estimate.cny) : null;
                    } catch { return null; }
                }),
            });
            record.sent = Boolean(result && result.sent === true);
            if (!result || !result.ok) {
                record.code = (result && result.code) || 'failed';
                record.message = (result && result.message) || '探测失败';
                return { ok: false, ...result, message: record.message, history: viewHistory() };
            }
            const nextPlans = plans.map((item) => item.name === plan.name ? { ...item, quotaTotal: result.quotaTotal, quotaValueCny: result.quotaValueCny } : item);
            const saved = state.set('fundingPlans', nextPlans);
            if (!saved || saved.ok === false) {
                record.code = 'save-failed'; record.message = '标定算出来了但保存失败：' + String((saved && saved.error) || '');
                return { ok: false, code: 'save-failed', message: record.message, history: viewHistory() };
            }
            record.ok = true; record.code = 'ok'; record.provider = result.provider; record.bucket = result.bucket;
            record.deltaUsed = result.deltaUsed; record.costCny = result.costCny; record.costSource = result.costSource; record.windowValueCny = result.windowValueCny;
            return { ...result, ok: true, message: result.message + ' 核销金额会按新的标定重新计算。', history: viewHistory() };
        } catch (error) {
            record.code = 'failed'; record.message = String(error && error.message ? error.message : error);
            return { ok: false, code: 'failed', message: '探测失败：' + record.message, history: viewHistory() };
        } finally {
            probing = false;
            if (!record.code) { record.code = 'failed'; record.message = record.message || '探测未完成'; }
            probeHistory.unshift(record);
            if (probeHistory.length > probeCfg.historyLimit) probeHistory.length = probeCfg.historyLimit;
            if (historyEnv) writeProbeHistoryFile(historyEnv, probeHistory);
        }
    }
    async function overview(payload = {}) {
        const env = resolveEnv();
        env._home = state.home;
        const priceCatalog = await loadPriceCatalog({ env, config: state.config, allowFetch: state.config.enableModelsDev === true });
        const workspaceRegistry = typeof serviceProbe === 'function' ? serviceProbe('workspaceRegistry') : undefined;
        const variantsOf = (id) => { const s = String(id || ''); return s.startsWith('session-') ? [s, s.slice(8)] : [s, 'session-' + s]; };
        const archivedSet = new Set(Array.isArray(workspaceRegistry && workspaceRegistry.archivedSessionIds) ? workspaceRegistry.archivedSessionIds : []);
        const activeSet = new Set();
        let hasActiveList = false;
        try {
            if (workspaceRegistry && typeof workspaceRegistry.list === 'function') {
                hasActiveList = true;
                for (const workspace of workspaceRegistry.list()) {
                    for (const id of (workspace && Array.isArray(workspace.sessionIds) ? workspace.sessionIds : [])) for (const v of variantsOf(id)) activeSet.add(v);
                }
            }
        } catch { hasActiveList = false; }
        const sessionFilter = (id) => {
            const variants = variantsOf(id);
            if (variants.some((v) => archivedSet.has(v))) return false;
            if (hasActiveList && activeSet.size > 0) return variants.some((v) => activeSet.has(v));
            return true;
        };
        const collected = await collectAdapters({ env, config: state.config, serviceProbe, priceCatalog, sessionFilter, quotaHint: payload && payload.quotaHint ? payload.quotaHint : null });
        const bw = collected.data['budget-watch'] || { summary: {} };
        const sessionQuery = typeof serviceProbe === 'function' ? serviceProbe('sessionQuery') : undefined;
        const sessionTitleDiag = await attachSessionTitles(bw, sessionQuery);
        const sessionTitleStats = { sourceAvailable: Boolean(sessionQuery && typeof sessionQuery.readTitleSnapshots === 'function'), withTitle: (bw.records || []).filter((r) => typeof r.title === 'string' && r.title).length };
        const cm = collected.data['dsh-cost-meter'] || {};
        const usage = cm.available ? cm : { ...cm, usage: cm.usage || {}, balances: cm.balances || [], plans: cm.plans || [] };
        const schemes = listSchemes({ env, adapters: collected.adapters, config: { ...state.config, _home: state.home } });
        const anomalies = [];
        if (bw.summary && bw.summary.overBudget > 0) anomalies.push({ id: 'budget-over', level: 'warn', source: 'budget-watch', count: bw.summary.overBudget, messageKey: 'anomalies.budgetOver', params: { count: bw.summary.overBudget } });
        if (bw.summary && bw.summary.overThreshold > 0) anomalies.push({ id: 'budget-threshold', level: 'info', source: 'budget-watch', count: bw.summary.overThreshold, messageKey: 'anomalies.budgetThreshold', params: { count: bw.summary.overThreshold } });
        for (const plan of usage.plans || []) if (plan.planError) anomalies.push({ id: 'plan-error:' + plan.provider, level: 'info', source: 'dsh-cost-meter', messageKey: 'anomalies.planError', params: { provider: plan.provider, error: plan.planError } });
        const summary = {
            budgetSessions: bw.summary ? bw.summary.sessions || 0 : 0,
            budgetUsedPct: bw.summary ? bw.summary.usedPct ?? null : null,
            totalGranted: bw.summary ? bw.summary.totalGranted || 0 : 0,
            totalUsedWeighted: bw.summary ? bw.summary.totalUsedWeighted || 0 : 0,
            todayCostCny: usage.usage && usage.usage.today ? usage.usage.today.cost || 0 : 0,
            totalCostCny: usage.usage ? usage.usage.totalCostCny || 0 : 0,
            balances: (usage.balances || []).length,
            installedAdapters: collected.adapters.filter((a) => a.installed).length,
            totalAdapters: collected.adapters.length,
            activeSchemeId: schemes.activeSchemeId,
            sessionTitles: sessionTitleStats,
        };
        const cliChecklist = (Array.isArray(collected.data['dsh-cost-meter'] && collected.data['dsh-cost-meter'].cliChecklist) ? collected.data['dsh-cost-meter'].cliChecklist : [])
            .map((item) => ({ ...item, actions: listActionsForCliItem(item, { serviceProbe }) }));
        return {
            ok: true,
            schema: 'dsh-budget-officer/overview@1',
            capturedAt: new Date().toISOString(),
            config: { enabled: state.config.enabled, displayCurrency: state.config.displayCurrency, cnyPerUsd: state.config.cnyPerUsd, refreshIntervalSec: state.config.refreshIntervalSec, conversionPolicy: state.config.conversionPolicy, weightedPriceCnyPerMillion: state.config.weightedPriceCnyPerMillion, weightedRatios: state.config.weightedRatios, watchedPlugins: state.config.watchedPlugins, enableModelsDev: state.config.enableModelsDev, pricingCacheTtlMs: state.config.pricingCacheTtlMs, pricingFetchTimeoutMs: state.config.pricingFetchTimeoutMs, crossCheckDeltaPct: state.config.crossCheckDeltaPct, fundingPlans: Array.isArray(state.config.fundingPlans) ? state.config.fundingPlans : [], providerAliases: { ...(state.config.providerAliases || {}) } },
            summary, anomalies, adapters: collected.adapters, suggestions: collected.suggestions,
            schemes,
            budgetWatch: collected.data['budget-watch'],
            usage,
            cliChecklist,
            priceCatalog: { source: priceCatalog.source, fetchedAt: priceCatalog.fetchedAt, available: priceCatalog.available, stale: Boolean(priceCatalog.stale), error: priceCatalog.error || null, entries: Array.isArray(priceCatalog.entries) ? priceCatalog.entries.length : 0 },
            costMeter: collected.data['dsh-cost-meter'],
            osQuota: collected.data['dsh-os-quota'],
            probeHistory: publicProbeHistory(env),
        };
    }
    async function preview(payload = {}) {
        const env = resolveEnv(); env._home = state.home;
        const collected = await collectAdapters({ env, config: state.config, serviceProbe });
        return previewScheme({ schemeId: payload.schemeId || 'soft-budget-watch', amount: payload.amount, unit: payload.unit, env, adapters: collected.adapters, config: state.config });
    }
    async function apply(payload = {}) {
        const env = resolveEnv(); env._home = state.home;
        const collected = await collectAdapters({ env, config: state.config, serviceProbe });
        return applyScheme({ schemeId: payload.schemeId || 'soft-budget-watch', env, home: state.home, adapters: collected.adapters, config: state.config });
    }
    function configList() { return { ok: true, ...state.describe() }; }
    function configSet(key, value) { return state.set(key, value); }
    async function runAction(payload = {}) {
        return executeIntegrationAction({ actionId: payload && payload.actionId, serviceProbe });
    }
    async function grantBudget(payload = {}, host = '') {
        const env = resolveEnv(); env._home = state.home;
        const collected = await collectAdapters({ env, config: state.config, serviceProbe });
        const gate = checkBudgetWatchGrantCompatibility(collected.adapters);
        if (!gate.ok) return { ok: false, error: gate.error };
        const targetHost = /^127\.0\.0\.1:\d{1,5}$/.test(String(host || '')) ? String(host) : '';
        if (!targetHost || typeof fetch !== 'function') return { ok: false, error: 'budget-watch grant route unavailable' };
        try {
            const response = await fetch('http://' + targetHost + '/api/budget-watch/grant', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(payload) });
            const body = await response.json().catch(() => null);
            if (!response.ok || !body) return { ok: false, error: (body && body.error) || ('HTTP ' + response.status) };
            return body;
        } catch (error) { return { ok: false, error: String(error && error.message ? error.message : error) }; }
    }
    return { overview, preview, apply, configList, configSet, runAction, probe, grantBudget };
}

export function mountRoutes(webServer, actions) {
    const disposers = [];
    const register = (path, handler) => disposers.push(webServer.register({ kind: 'exact', path, handler }));
    register('/budget-officer/api/overview', async (request, response) => {
        if (request.method !== 'GET') { response.writeHead(405, { allow: 'GET' }); response.end(); return; }
        let quotaHint = null;
        try {
            const url = new URL(request.url || '/', 'http://localhost');
            const raw = url.searchParams.get('quotaHint');
            if (raw) { const parsed = JSON.parse(raw); if (Array.isArray(parsed)) quotaHint = parsed; }
        } catch { quotaHint = null; }
        try { sendJson(response, 200, await actions.overview({ quotaHint })); } catch (error) { sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error) }); }
    });
    register('/budget-officer/api/scheme/preview', async (request, response) => {
        if (request.method !== 'POST') { response.writeHead(405, { allow: 'POST' }); response.end(); return; }
        if (rejectCrossOrigin(request, response)) return;
        let body; try { body = await readJsonBody(request); } catch (error) { sendJson(response, 400, { ok: false, error: String(error.message || error) }); return; }
        try { sendJson(response, 200, await actions.preview(body)); } catch (error) { sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error) }); }
    });
    register('/budget-officer/api/scheme/apply', async (request, response) => {
        if (request.method !== 'POST') { response.writeHead(405, { allow: 'POST' }); response.end(); return; }
        if (rejectCrossOrigin(request, response)) return;
        let body; try { body = await readJsonBody(request); } catch (error) { sendJson(response, 400, { ok: false, error: String(error.message || error) }); return; }
        try { sendJson(response, 200, await actions.apply(body)); } catch (error) { sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error) }); }
    });
    register('/budget-officer/api/action', async (request, response) => {
        if (request.method !== 'POST') { response.writeHead(405, { allow: 'POST' }); response.end(); return; }
        if (rejectCrossOrigin(request, response)) return;
        let body; try { body = await readJsonBody(request); } catch (error) { sendJson(response, 400, { ok: false, error: String(error.message || error) }); return; }
        try { const result = await actions.runAction(body); sendJson(response, result && result.ok ? 200 : 400, result); } catch (error) { sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error) }); }
    });
    register('/budget-officer/api/probe', async (request, response) => {
        if (request.method !== 'POST') { response.writeHead(405, { allow: 'POST' }); response.end(); return; }
        if (rejectCrossOrigin(request, response)) return;
        let body; try { body = await readJsonBody(request); } catch (error) { sendJson(response, 400, { ok: false, error: String(error.message || error) }); return; }
        try {
            const result = await actions.probe(body);
            const status = result && result.ok ? 200 : (result && result.code === 'probe-busy' ? 409 : 400);
            sendJson(response, status, result);
        } catch (error) { sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error) }); }
    });
    register('/budget-officer/api/config', async (request, response) => {
        if (request.method === 'GET') { sendJson(response, 200, actions.configList()); return; }
        if (request.method !== 'POST') { response.writeHead(405, { allow: 'GET, POST' }); response.end(); return; }
        if (rejectCrossOrigin(request, response)) return;
        let body; try { body = await readJsonBody(request); } catch (error) { sendJson(response, 400, { ok: false, error: String(error.message || error) }); return; }
        if (typeof body.key !== 'string') { sendJson(response, 400, { ok: false, error: 'key is required' }); return; }
        sendJson(response, 200, actions.configSet(body.key, body.value));
    });
    register('/budget-officer/api/grant', async (request, response) => {
        if (request.method !== 'POST') { response.writeHead(405, { allow: 'POST' }); response.end(); return; }
        if (rejectCrossOrigin(request, response)) return;
        let body; try { body = await readJsonBody(request); } catch (error) { sendJson(response, 400, { ok: false, error: String(error.message || error) }); return; }
        try {
            const localPort = request.socket && Number(request.socket.localPort);
            const loopback = Number.isInteger(localPort) && localPort > 0 && localPort <= 65535 ? '127.0.0.1:' + localPort : '';
            const result = await actions.grantBudget(body, loopback);
            sendJson(response, result && result.ok ? 200 : 400, result);
        } catch (error) { sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error) }); }
    });
    return disposers;
}
