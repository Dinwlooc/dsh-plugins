import { collectAdapters } from './adapters/index.js';
import { listSchemes, previewScheme, applyScheme } from './schemes.js';
import { homeDir } from './config.js';
import { loadPriceCatalog } from './pricing.js';

function sendJson(response, status, value) {
    const body = JSON.stringify(value);
    response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body) });
    response.end(body);
}
function readJsonBody(request, limit = 64 * 1024) {
    return new Promise((resolve, reject) => {
        const chunks = []; let size = 0;
        request.on('data', (chunk) => { size += chunk.length; if (size > limit) { reject(new Error('body too large')); request.destroy(); return; } chunks.push(chunk); });
        request.on('end', () => { const text = Buffer.concat(chunks).toString('utf8').trim(); if (text === '') return resolve({}); try { resolve(JSON.parse(text)); } catch { reject(new Error('invalid JSON body')); } });
        request.on('error', reject);
    });
}

async function attachSessionTitles(budgetWatch, sessionQuery) {
    const records = budgetWatch && Array.isArray(budgetWatch.records) ? budgetWatch.records : [];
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

export function createDashboardActions({ state, envProvider, serviceProbe } = {}) {
    const resolveEnv = () => ({ ...(typeof envProvider === 'function' ? envProvider() : process.env) });
    async function overview() {
        const env = resolveEnv();
        env._home = state.home;
        const priceCatalog = await loadPriceCatalog({ env, config: state.config, allowFetch: state.config.enableModelsDev === true });
        const collected = await collectAdapters({ env, config: state.config, serviceProbe, priceCatalog });
        const bw = collected.data['budget-watch'] || { summary: {} };
        const sessionQuery = typeof serviceProbe === 'function' ? serviceProbe('sessionQuery') : undefined;
        const sessionTitleDiag = await attachSessionTitles(bw, sessionQuery);
        const sessionTitleStats = { sourceAvailable: Boolean(sessionQuery && typeof sessionQuery.readTitleSnapshots === 'function'), withTitle: (bw.records || []).filter((r) => typeof r.title === 'string' && r.title).length };
        const cm = collected.data['dsh-cost-meter'] || {};
        const usage = cm.available ? cm : { usage: {}, balances: [], plans: [] };
        const schemes = listSchemes({ env, adapters: collected.adapters, config: { ...state.config, _home: state.home } });
        const anomalies = [];
        if (bw.summary && bw.summary.overBudget > 0) anomalies.push({ id: 'budget-over', level: 'warn', source: 'budget-watch', count: bw.summary.overBudget, message: bw.summary.overBudget + ' session(s) are over their granted token budget' });
        if (bw.summary && bw.summary.overThreshold > 0) anomalies.push({ id: 'budget-threshold', level: 'info', source: 'budget-watch', count: bw.summary.overThreshold, message: bw.summary.overThreshold + ' session(s) crossed the 60% threshold' });
        for (const plan of usage.plans || []) if (plan.planError) anomalies.push({ id: 'plan-error:' + plan.provider, level: 'info', source: 'dsh-usage', message: plan.provider + ': ' + plan.planError });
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
        return {
            ok: true,
            schema: 'dsh-budget-officer/overview@1',
            capturedAt: new Date().toISOString(),
            config: { displayCurrency: state.config.displayCurrency, cnyPerUsd: state.config.cnyPerUsd, conversionPolicy: state.config.conversionPolicy, weightedPriceCnyPerMillion: state.config.weightedPriceCnyPerMillion, weightedRatios: state.config.weightedRatios },
            summary, anomalies, adapters: collected.adapters, suggestions: collected.suggestions,
            schemes,
            budgetWatch: collected.data['budget-watch'],
            usage,
            cliChecklist: Array.isArray(collected.data['dsh-cost-meter'] && collected.data['dsh-cost-meter'].cliChecklist) ? collected.data['dsh-cost-meter'].cliChecklist : [],
            priceCatalog: { source: priceCatalog.source, fetchedAt: priceCatalog.fetchedAt, available: priceCatalog.available, entries: Array.isArray(priceCatalog.entries) ? priceCatalog.entries.length : 0 },
            costMeter: collected.data['dsh-cost-meter'],
            geminiQuota: collected.data['dsh-gemini-quota'],
            osQuota: collected.data['dsh-os-quota'],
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
    async function openCliTerminal(payload = {}) {
        const key = typeof payload.key === 'string' ? payload.key : '';
        const agents = typeof serviceProbe === 'function' ? serviceProbe('agents') : undefined;
        const tools = typeof serviceProbe === 'function' ? serviceProbe('tools') : undefined;
        if (!agents || typeof agents.list !== 'function') return { ok: false, error: 'agents service unavailable' };
        if (!tools || typeof tools.execute !== 'function') return { ok: false, error: 'tools service unavailable' };
        let agent = payload.sessionId && typeof agents.get === 'function' ? agents.get(payload.sessionId) : undefined;
        if (!agent) {
            const list = agents.list().filter((item) => item && item.session && !(item.session.header && item.session.header.origin === 'subagent'));
            agent = list[list.length - 1];
        }
        if (!agent) return { ok: false, error: 'no active session agent for terminal' };
        const title = ('预算官 CLI' + (key ? ' · ' + key : '')).slice(0, 120);
        const callId = 'budget-officer-cli-' + Date.now();
        const program = [
            'const opened = await tools.terminal_open(' + JSON.stringify({ type: 'shell', name: title }) + ');',
            'inspect(JSON.stringify(opened));',
        ].join('\n');
        const batch = await tools.execute({
            calls: [{ type: 'tool-call', id: callId, name: 'run_code', arguments: JSON.stringify({ code: program, description: '预算官：打开 CLI 持久化终端 ' + title }) }],
            signal: new AbortController().signal,
            agent,
        });
        const first = batch && Array.isArray(batch.results) ? batch.results[0] : undefined;
        if (!first || !first.result || first.result.isError) {
            const failure = first && first.result && first.result.error;
            return { ok: false, error: 'terminal_open failed: ' + (failure ? String(failure.message || JSON.stringify(failure)) : 'no result') };
        }
        const value = first.result.value && typeof first.result.value === 'object' ? first.result.value : {};
        let opened = {};
        for (const line of Array.isArray(value.logs) ? value.logs : []) {
            try {
                let parsed = JSON.parse(String(line));
                if (typeof parsed === 'string') parsed = JSON.parse(parsed);
                if (parsed && typeof parsed === 'object') { opened = parsed; break; }
            } catch { /* keep looking for the terminal_open JSON log */ }
        }
        return { ok: true, key, sessionId: agent.sessionId || (agent.session && agent.session.id) || '', terminalId: opened.sessionId || opened.id || '', terminalTitle: opened.name || title };
    }
    return { overview, preview, apply, configList, configSet, openCliTerminal };
}

export function mountRoutes(webServer, actions) {
    const disposers = [];
    const register = (path, handler) => disposers.push(webServer.register({ kind: 'exact', path, handler }));
    register('/budget-officer/api/overview', async (request, response) => {
        if (request.method !== 'GET') { response.writeHead(405, { allow: 'GET' }); response.end(); return; }
        try { sendJson(response, 200, await actions.overview()); } catch (error) { sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error) }); }
    });
    register('/budget-officer/api/scheme/preview', async (request, response) => {
        if (request.method !== 'POST') { response.writeHead(405, { allow: 'POST' }); response.end(); return; }
        let body; try { body = await readJsonBody(request); } catch (error) { sendJson(response, 400, { ok: false, error: String(error.message || error) }); return; }
        try { sendJson(response, 200, await actions.preview(body)); } catch (error) { sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error) }); }
    });
    register('/budget-officer/api/scheme/apply', async (request, response) => {
        if (request.method !== 'POST') { response.writeHead(405, { allow: 'POST' }); response.end(); return; }
        let body; try { body = await readJsonBody(request); } catch (error) { sendJson(response, 400, { ok: false, error: String(error.message || error) }); return; }
        try { sendJson(response, 200, await actions.apply(body)); } catch (error) { sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error) }); }
    });
    register('/budget-officer/api/cli/terminal', async (request, response) => {
        if (request.method !== 'POST') { response.writeHead(405, { allow: 'POST' }); response.end(); return; }
        let body; try { body = await readJsonBody(request); } catch (error) { sendJson(response, 400, { ok: false, error: String(error.message || error) }); return; }
        try { const result = await actions.openCliTerminal(body); sendJson(response, result && result.ok ? 200 : 503, result); } catch (error) { sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error) }); }
    });
    register('/budget-officer/api/config', async (request, response) => {
        if (request.method === 'GET') { sendJson(response, 200, actions.configList()); return; }
        if (request.method !== 'POST') { response.writeHead(405, { allow: 'GET, POST' }); response.end(); return; }
        let body; try { body = await readJsonBody(request); } catch (error) { sendJson(response, 400, { ok: false, error: String(error.message || error) }); return; }
        if (typeof body.key !== 'string') { sendJson(response, 400, { ok: false, error: 'key is required' }); return; }
        sendJson(response, 200, actions.configSet(body.key, body.value));
    });
    return disposers;
}
