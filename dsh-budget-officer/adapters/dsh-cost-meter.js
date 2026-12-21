import path from 'node:path';
import { homeDir } from '../config.js';
import { readJson, probePackage, buildDescriptor } from './shared.js';
import { crossCheckModels } from '../cross-check.js';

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
        let planError = '';
        if (!enabled) planError = '未启用';
        else if (status === 'error') planError = typeof entry.message === 'string' && entry.message ? entry.message : '查询失败';
        else if (status === 'off') planError = typeof entry.message === 'string' && entry.message ? entry.message : '未开启查询';
        else if (status === 'ok' && windows === 0) planError = typeof entry.message === 'string' && entry.message ? entry.message : '无额度数据';
        plans.push({ provider: id, displayName: PLAN_LABELS[id] || id, status, enabled, windows, planError, message: typeof entry.message === 'string' ? entry.message : '' });
    }
    if (!seen.has('qwen')) plans.push({ provider: 'qwen', displayName: PLAN_LABELS.qwen, status: 'off', enabled: false, windows: 0, planError: '未启用', message: '' });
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
        plans.push({ provider: 'gateway:' + type, displayName: typeof g.label === 'string' && g.label ? g.label : type, status, enabled: status !== 'off', windows: Array.isArray(g.accounts) ? g.accounts.length : 0, planError, message });
    }
    if (!hasAntigravity) {
        plans.push({ provider: 'antigravity', displayName: '反重力 ACP', status: 'off', enabled: false, windows: 0, planError: '未配置网关来源', message: '' });
        cliChecklist.push({ key: 'antigravity', name: '反重力 ACP (agy)', state: 'unconfigured', message: '未检测到 agy 登录或未配置网关来源；需先在 DSH 外通过官方 agy 完成登录，并在 cost-meter 配置 antigravity-acp/agy-link 来源', commands: [] });
    }
    return true;
}

export async function collect({ env = process.env, config = {}, priceCatalog = null, serviceProbe = null } = {}) {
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
    const modelMap = new Map(); const daily = [];
    let totalCostUsd = 0, totalApiCostUsd = 0, totalTokens = 0, totalCalls = 0;
    for (const dayKey of Object.keys(ledger.days).sort()) {
        const day = ledger.days[dayKey]; if (!day || typeof day !== 'object') continue;
        const dayCostUsd = num(day.cost), dayApiUsd = num(day.apiCost);
        const dayTokens = num(day.input) + num(day.output) + num(day.cacheRead) + num(day.cacheWrite);
        const dayCalls = num(day.calls);
        daily.push({ day: dayKey, cost: dayCostUsd * cnyPerUsd, costUsd: dayCostUsd, apiCostCny: dayApiUsd * cnyPerUsd, tokens: dayTokens, calls: dayCalls });
        totalCostUsd += dayCostUsd; totalApiCostUsd += dayApiUsd; totalTokens += dayTokens; totalCalls += dayCalls;
        const models = day.byProviderModel && typeof day.byProviderModel === 'object' ? day.byProviderModel : {};
        for (const [key, bucket] of Object.entries(models)) {
            if (!bucket || typeof bucket !== 'object') continue;
            const parsed = splitProviderModel(key);
            const prev = modelMap.get(key) || { key, provider: parsed.provider, model: parsed.model, tokens: 0, costUsd: 0, apiCostUsd: 0, calls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 };
            prev.inputTokens += num(bucket.input); prev.outputTokens += num(bucket.output); prev.cacheReadTokens += num(bucket.cacheRead); prev.cacheWriteTokens += num(bucket.cacheWrite); prev.reasoningTokens += num(bucket.reasoning);
            prev.costUsd += num(bucket.cost); prev.apiCostUsd += num(bucket.apiCost); prev.calls += num(bucket.calls);
            prev.tokens = prev.inputTokens + prev.outputTokens + prev.cacheReadTokens + prev.cacheWriteTokens;
            modelMap.set(key, prev);
        }
    }
    const rawModels = [...modelMap.values()].sort((a, b) => (b.tokens - a.tokens) || (b.costUsd - a.costUsd)).slice(0, 12).map((m) => {
        const peakRatio = peakRatioFor(m.model);
        return { ...m, cost: m.costUsd * cnyPerUsd, peakTiered: peakRatio > 1, peakRatio };
    });
    const checked = crossCheckModels(rawModels, priceCatalog, { ...config, peakEnabled });
    const topModels = checked.models.map((m) => ({ ...m, cost: m.costFinalCny !== null && m.costFinalCny !== undefined ? m.costFinalCny : m.cost }));
    const today = (() => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })();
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
                costNote: 'ledger costs are stored in USD and displayed in CNY via configured fx; Plan equivalents remain separate in cost-meter',
            },
        },
    };
}
