import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createConfigState, DEFAULTS, validateField } from '../config.js';
import { collectAdapters } from '../adapters/index.js';
import { convertBudget } from '../convert.js';
import { previewScheme, applyScheme, listSchemes } from '../schemes.js';
import { createDashboardActions, mountRoutes, describeControllers } from '../routes.js';
import { buildCatalog, matchModel, estimateCostFromMatch, loadPriceCatalog, writeCachedCatalog, readCachedCatalog } from '../pricing.js';
import { crossCheckModels } from '../cross-check.js';
import { listActionsForCliItem, probeIntegrationContract, executeIntegrationAction, checkBudgetWatchGrantCompatibility } from '../compatibility.js';
import { collectSuggestions } from '../suggestions.js';
import * as dshBudgetGuardAdapter from '../adapters/dsh-budget-guard.js';
import { registerOfficerPlatform, getOfficerPlatformService, DIAGNOSTIC_SCHEMA, normalizeAdapterDescriptor } from '../lib/officer-kit/index.js';
import { buildDescriptor } from '../adapters/shared.js';
import { apply as applyOfficerPlugin } from '../index.js';

let pass = 0; let fail = 0;
function check(name, condition, detail) {
  if (condition) { pass += 1; console.log('PASS', name); }
  else { fail += 1; console.log('FAIL', name, detail === undefined ? '' : detail); }
}
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bo-test-'));
const home = path.join(root, 'home');
const profile = path.join(home, 'profiles', 'desktop');
fs.mkdirSync(profile, { recursive: true });
fs.writeFileSync(path.join(profile, 'package.json'), JSON.stringify({
  name: 'test-profile',
  dependencies: { '@dinwlooc/dsh-budget-watch': 'link:local', 'dsh-context': '0.97.0', 'dsh-cost-meter': '1.9.120' },
  dsh: { profile: { bundles: ['@dinwlooc/dsh-budget-watch', 'dsh-context', 'dsh-cost-meter'] } },
}, null, 2));
for (const [name, version] of [['@dinwlooc/dsh-budget-watch','0.8.0'],['dsh-context','0.97.0'],['dsh-cost-meter','1.9.120']]) {
  const dir = path.join(profile, 'node_modules', ...name.split('/'));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version }));
}
const bwDir = path.join(home, 'budget-watch');
fs.mkdirSync(bwDir, { recursive: true });
fs.writeFileSync(path.join(bwDir, 'session-good.json'), JSON.stringify({
  sessionId: 'session-good', sessionTotal: 500, cost: { billed: 100, quota: 0, weighted: 150, hitWeighted: 10 },
  models: { 'deepseek-flash': { hit: 100, miss: 50, out: 25, write: 0 } },
  task: { baselineWeighted: 0, granted: 100, grants: [{ tokens: 100 }] }, updatedAt: '2026-12-20T10:00:00.000Z',
}));
fs.writeFileSync(path.join(bwDir, 'session-over.json'), JSON.stringify({
  sessionId: 'session-over', cost: { weighted: 120, billed: 0, quota: 0 }, task: { baselineWeighted: 0, granted: 100, grants: [] }, updatedAt: '2026-12-20T11:00:00.000Z',
}));
fs.writeFileSync(path.join(bwDir, 'bad.json'), '{ broken');
const cmDir = path.join(home, 'storages', 'cost-meter');
fs.mkdirSync(cmDir, { recursive: true });
const today = (() => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })();
const bucket = { input: 1000, output: 200, cacheRead: 300, cacheWrite: 0, reasoning: 0, calls: 3, cost: 0.0003724, apiCost: 0.0003724 };
fs.writeFileSync(path.join(cmDir, 'ledger.json'), JSON.stringify({
  version: 1, config: {},
  days: { [today]: { date: today, ...bucket, byProviderModel: { 'deepseek:deepseek-flash': bucket } } },
}));
const env = { DSH_HOME: home, DSH_PROFILE_DIR: profile, DSH_BUDGET_OFFICER_OFFLINE: '1' };
const config = DEFAULTS;
const cfg = createConfigState({}, env);
check('config defaults', cfg.config.displayCurrency === 'CNY' && cfg.config.conversionPolicy === 'estimate');
check('config set valid', cfg.set('cnyPerUsd', 7.5).ok === true && cfg.config.cnyPerUsd === 7.5);
check('config set invalid rejected', cfg.set('displayCurrency', 'EUR').ok === false);
check('config describe exposes range and effect metadata', cfg.describe().keys.every((item) => typeof item.range === 'string' && item.range.length > 0 && typeof item.effect === 'string' && item.effect.length > 0));
check('config validates pricing cache, timeout and cross-check threshold keys', cfg.set('pricingCacheTtlMs', 3600000).ok === true && cfg.set('pricingCacheTtlMs', 1).ok === false && cfg.set('pricingFetchTimeoutMs', 5000).ok === true && cfg.set('crossCheckDeltaPct', 25).ok === true && cfg.set('crossCheckDeltaPct', 0).ok === false && cfg.describe().keys.find((item) => item.key === 'crossCheckDeltaPct').value === 25);
const fakeWeb = { handlers: {}, register(def) { this.handlers[def.path] = def.handler; return () => {}; } };
let configSetCalled = 0;
const fakeActions = { overview: async () => ({ ok: true }), preview: async () => ({ ok: true }), apply: async () => ({ ok: true }), runAction: async () => ({ ok: true }), probe: async () => ({ ok: true }), configList: () => ({ ok: true }), configSet: () => { configSetCalled += 1; return { ok: true }; }, grantBudget: async () => ({ ok: true }) };
mountRoutes(fakeWeb, fakeActions);
const callRoute = async (routePath, { method = 'POST', headers = {}, body = '{}' } = {}) => {
  const request = new EventEmitter();
  request.method = method; request.headers = headers; request.url = routePath; request.destroy = () => {};
  const response = { status: 0, body: '', writeHead(status) { this.status = status; }, end(chunk) { this.body = String(chunk || ''); } };
  const pending = fakeWeb.handlers[routePath](request, response);
  request.emit('data', Buffer.from(body)); request.emit('end');
  await pending;
  return { status: response.status, body: response.body };
};
const crossOriginConfig = await callRoute('/budget-officer/api/config', { headers: { origin: 'http://evil.example', host: '127.0.0.1:1234' }, body: JSON.stringify({ key: 'enabled', value: true }) });
const nullOriginConfig = await callRoute('/budget-officer/api/config', { headers: { origin: 'null', host: '127.0.0.1:1234' }, body: JSON.stringify({ key: 'enabled', value: true }) });
const sameOriginConfig = await callRoute('/budget-officer/api/config', { headers: { origin: 'http://127.0.0.1:1234', host: '127.0.0.1:1234' }, body: JSON.stringify({ key: 'enabled', value: true }) });
check('POST routes reject cross-origin requests and accept same-origin', crossOriginConfig.status === 403 && nullOriginConfig.status === 403 && sameOriginConfig.status === 200 && configSetCalled === 1, JSON.stringify({ crossOriginConfig, nullOriginConfig, sameOriginConfig, configSetCalled }));

const catalog = buildCatalog({ deepseek: { name: 'DeepSeek', models: { 'deepseek-flash': { id: 'deepseek-flash', name: 'DeepSeek Flash', cost: { input: 0.28, output: 0.42, cache_read: 0.028, cache_write: 0.28 } } } } });
check('pricing catalog builds', catalog.length === 1);
const matched = matchModel('deepseek-account', 'deepseek-flash', catalog);
check('pricing model match', matched && matched.providerId === 'deepseek' && matched.confidence === 'high');
const estimated = estimateCostFromMatch({ inputTokens: 1000, outputTokens: 200, cacheReadTokens: 300 }, matched, { cnyPerUsd: 7.2 });
check('pricing estimate positive', estimated && estimated.cny > 0);
const zeroCacheMatch = { cost: { input: 3, output: 15, cacheRead: 0, cacheWrite: 0 }, confidence: 'high' };
const zeroCacheEstimate = estimateCostFromMatch({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 1000000, cacheWriteTokens: 1000000 }, zeroCacheMatch, { cnyPerUsd: 7.2 });
check('explicit zero cache prices stay zero instead of falling back to input price', zeroCacheEstimate && Math.abs(zeroCacheEstimate.usd) < 1e-12);
const missingCacheMatch = { cost: { input: 3, output: 15 }, confidence: 'high' };
const missingCacheEstimate = estimateCostFromMatch({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 1000000, cacheWriteTokens: 1000000 }, missingCacheMatch, { cnyPerUsd: 7.2 });
check('missing cache prices fall back to input price', missingCacheEstimate && Math.abs(missingCacheEstimate.usd - 6) < 1e-12);
const builtMissingCache = buildCatalog({ google: { name: 'Google', models: { 'm-missing': { id: 'm-missing', name: 'M Missing', cost: { input: 3, output: 15 } } } } });
const builtZeroCache = buildCatalog({ google: { name: 'Google', models: { 'm-zero': { id: 'm-zero', name: 'M Zero', cost: { input: 3, output: 15, cache_read: 0, cache_write: 0 } } } } });
check('buildCatalog preserves missing cache prices as null and explicit zero as zero', builtMissingCache[0].cost.cacheRead === null && builtMissingCache[0].cost.cacheWrite === null && builtZeroCache[0].cost.cacheRead === 0 && builtZeroCache[0].cost.cacheWrite === 0 && estimateCostFromMatch({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 1000000 }, builtMissingCache[0], { cnyPerUsd: 7.2 }).usd === 3 && estimateCostFromMatch({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 1000000 }, builtZeroCache[0], { cnyPerUsd: 7.2 }).usd === 0);
const homePrice = path.join(root, 'home-price');
const priceEnv = { DSH_HOME: homePrice };
writeCachedCatalog(priceEnv, catalog);
const priceCacheFile = path.join(homePrice, 'budget-officer', 'models-dev-cache.json');
fs.writeFileSync(priceCacheFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(priceCacheFile, 'utf8')), fetchedAt: 1 }));
const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = async () => ({ ok: true, json: async () => ({}) });
  const emptyCatalogResult = await loadPriceCatalog({ env: priceEnv, config: { enableModelsDev: true }, allowFetch: true });
  check('empty price catalog preserves cached entries and reports error', emptyCatalogResult.available === true && emptyCatalogResult.source === 'cache-fallback' && emptyCatalogResult.entries.length === 1 && emptyCatalogResult.error === 'empty price catalog' && readCachedCatalog(priceEnv).entries.length === 1);
  globalThis.fetch = async () => { throw new Error('offline boom'); };
  const failedCatalogResult = await loadPriceCatalog({ env: priceEnv, config: { enableModelsDev: true }, allowFetch: true });
  check('price catalog fetch failure falls back to stale cache with error', failedCatalogResult.available === true && failedCatalogResult.source === 'cache-fallback' && failedCatalogResult.stale === true && failedCatalogResult.error === 'offline boom' && failedCatalogResult.entries.length === 1);
} finally { globalThis.fetch = originalFetch; }
const homePriceTtl = path.join(root, 'home-price-ttl');
const priceTtlEnv = { DSH_HOME: homePriceTtl };
writeCachedCatalog(priceTtlEnv, catalog);
try {
  let ttlFetchCalls = 0;
  globalThis.fetch = async () => { ttlFetchCalls += 1; return { ok: true, json: async () => ({ google: { name: 'Google', models: { 'gemini-4-neon': { id: 'gemini-4-neon', name: 'Gemini 4 Neon', cost: { input: 3, output: 15, cache_read: 0.15 } } } } }) }; };
  const cachedByDefault = await loadPriceCatalog({ env: priceTtlEnv, config: { enableModelsDev: true }, allowFetch: true });
  const refreshedByTtl = await loadPriceCatalog({ env: priceTtlEnv, config: { enableModelsDev: true, pricingCacheTtlMs: 1 }, allowFetch: true });
  check('pricingCacheTtlMs config changes cache freshness behavior', cachedByDefault.source === 'cache' && refreshedByTtl.source === 'network' && ttlFetchCalls === 1 && refreshedByTtl.entries.length === 1, JSON.stringify({ cachedByDefault, refreshedByTtl, ttlFetchCalls }));
} finally { globalThis.fetch = originalFetch; }
const unmatched = crossCheckModels([{ provider: 'unknown', model: 'mystery-model', tokens: 100, cost: 0, inputTokens: 100 }], catalog, { cnyPerUsd: 7.2 });
check('unmatched marked insufficient', unmatched.models[0].crossCheck === 'insufficient');
const missing = crossCheckModels([{ provider: 'deepseek', model: 'deepseek-flash', tokens: 1500, cost: 0, inputTokens: 1000, outputTokens: 200, cacheReadTokens: 300 }], catalog, { cnyPerUsd: 7.2 });
check('zero ledger cost supplemented by models.dev', missing.models[0].crossCheck === 'supplemented' && missing.models[0].costFinalCny > 0 && Math.abs(missing.models[0].cacheHitRate - 300/1300) < 1e-6);
check('supplemented summary', missing.summary.supplemented === 1 && missing.summary.insufficient === 0);
const flatEstimate = estimateCostFromMatch({ inputTokens: 1000, outputTokens: 200, cacheReadTokens: 300 }, matched, { cnyPerUsd: 7.2 }).cny;
const peakRow = crossCheckModels([{ provider: 'deepseek', model: 'deepseek-flash', inputTokens: 1000, outputTokens: 200, cacheReadTokens: 300, cost: flatEstimate * 2.2, peakTiered: true, peakRatio: 2.5 }], catalog, { cnyPerUsd: 7.2, peakEnabled: true });
check('peak range absorbs surcharge above flat estimate', peakRow.models[0].crossCheck === 'verified' && peakRow.models[0].peakAdjusted === true && peakRow.models[0].peakTiered === true);

const planCatalog = buildCatalog({
  'tencent-token-plan': { name: 'Tencent Token Plan', models: { 'deepseek-v4.1-flash-1017': { id: 'deepseek-v4.1-flash-1017', name: 'DeepSeek V4.1 Flash 1017', cost: { input: 0.2, output: 0.4, cache_read: 0.02 } } } },
  deepseek: { name: 'DeepSeek', models: { 'deepseek-flash': { id: 'deepseek-flash', name: 'DeepSeek Flash', cost: { input: 0.28, output: 0.42, cache_read: 0.028 } } } },
});
check('provider brand mismatch rejected', matchModel('qianwen-token-plan', 'deepseek-v4.1-flash-1017', planCatalog) === null);
check('provider brand mismatch rejected on exact model', matchModel('qianwen-token-plan', 'deepseek-flash', planCatalog) === null);
const brandMatch = matchModel('deepseek-account', 'deepseek-flash', planCatalog);
check('provider brand match keeps true provider', brandMatch && brandMatch.providerId === 'deepseek' && brandMatch.modelId === 'deepseek-flash' && brandMatch.providerMatch === 'brand');
const planRow = crossCheckModels([{ provider: 'qianwen-token-plan', model: 'deepseek-v4.1-flash-1017', tokens: 1500, cost: 1.5, inputTokens: 1000, outputTokens: 500 }], planCatalog, { cnyPerUsd: 7.2 });
check('mismatched provider stays ledger-only', planRow.models[0].pricingMatch === null && planRow.models[0].crossCheck === 'ledger-only' && planRow.models[0].costFinalCny === 1.5);
const ambiguousCatalog = buildCatalog({
  'tencent-token-plan': { name: 'Tencent Token Plan', models: { hy4: { id: 'hy4', name: 'HY4', cost: { input: 0.898, output: 2.69 } } } },
  'tencent-tokenhub': { name: 'Tencent TokenHub', models: { hy4: { id: 'hy4', name: 'HY4', cost: { input: 0.834, output: 2.5 } } } },
});
check('ambiguous provider brand rejected', matchModel('tencent-hy4', 'Hy4', ambiguousCatalog) === null);
const deltaStrict = crossCheckModels([{ provider: 'deepseek', model: 'deepseek-flash', tokens: 1500, cost: 0, inputTokens: 1000, outputTokens: 200, cacheReadTokens: 300 }], catalog, { cnyPerUsd: 7.2 });
const looseEstimate = estimateCostFromMatch({ inputTokens: 1000, outputTokens: 200, cacheReadTokens: 300 }, matched, { cnyPerUsd: 7.2 }).cny;
const strictRow = crossCheckModels([{ provider: 'deepseek', model: 'deepseek-flash', tokens: 1500, cost: looseEstimate * 1.2, inputTokens: 1000, outputTokens: 200, cacheReadTokens: 300 }], catalog, { cnyPerUsd: 7.2, crossCheckDeltaPct: 5 });
check('crossCheckDeltaPct config changes divergence threshold behavior', deltaStrict.models[0].crossCheck === 'supplemented' && strictRow.models[0].crossCheck === 'divergent');

const collected = await collectAdapters({ env, config, priceCatalog: catalog });
const bw = collected.data['budget-watch'];
check('budget-watch skips bad JSON', bw.records.length === 2, bw.records.length);
check('budget-watch computes used pct', bw.records[0].sessionId === 'session-over' && bw.records[0].pct === 120 && bw.records[0].overBudget === true);
check('budget-watch summary', bw.summary.sessions === 2 && bw.summary.totalGranted === 200 && bw.summary.totalUsedWeighted === 270);
const cm = collected.data['dsh-cost-meter'];
check('cost-meter ledger parsed', cm.available === true && cm.usage.totalTokens === 1500 && Math.abs(cm.usage.totalCostCny - 0.00268128) < 1e-6, JSON.stringify(cm.usage));
check('cost-meter model cross-check', cm.usage.topModels.length === 1 && cm.usage.topModels[0].crossCheck === 'verified', JSON.stringify(cm.usage.topModels[0]));
check('adapter supported set is slim and excludes the incompatible os-quota', collected.adapters.length === 3 && compiledIds(collected).join(',') === 'dsh-cost-meter,budget-watch,dsh-budget-guard' && !collected.adapters.some((a) => a.id === 'dsh-os-quota'));
check('dsh-context not claimed as standalone linkage', !collected.adapters.some((a) => a.id === 'dsh-context') && collected.data['dsh-context'] === undefined);
check('adapter probe installed flags', collected.adapters.find((a) => a.id === 'dsh-cost-meter').installed === true && collected.adapters.find((a) => a.id === 'dsh-budget-guard').installed === false && collected.adapters.find((a) => a.id === 'dsh-budget-guard').compatibility === 'compatible');
check('linked budget-guard is not duplicated as a standalone suggestion', collected.suggestions.length === 0 && collected.adapters.some((a) => a.id === 'dsh-budget-guard') && !collected.suggestions.some((s) => s.id === 'dsh-cost-gate' || s.id === 'dsh-budget-guard' || s.id === 'tokenlid' || s.id === 'budget-governor'));
const stubState = { balance: { status: 'ok', totalBalance: 12.5, currency: 'CNY' }, codingPlans: { qwen: { enabled: false, status: 'off', message: '' }, zai: { enabled: true, status: 'ok', windows: { five: { text: '90%' } }, message: '' } }, gatewayQuotas: [] };
const withMeter = await collectAdapters({ env, config, priceCatalog: catalog, serviceProbe: (name) => name === 'costMeter' ? { getState: async () => stubState } : undefined });
const cm2 = withMeter.data['dsh-cost-meter'];
check('cost-meter quota mapping balances', cm2.balances.length === 1 && cm2.balances[0].totalBalance === 12.5 && cm2.balances[0].currency === 'CNY');
check('qwen disabled shows reason', cm2.plans.some((p) => p.provider === 'qwen' && p.planError === '未启用'));
check('enabled plan ok', cm2.plans.some((p) => p.provider === 'zai' && p.planError === '' && p.windows === 1));
check('antigravity missing source reason', cm2.plans.some((p) => p.provider === 'antigravity' && p.planError === '未配置网关来源'));
check('quota diagnostics', cm2.quota.source === 'costMeter.getState' && cm2.quota.available === true);
check('cli checklist marks qwen disabled', cm2.cliChecklist.some((i) => i.key === 'qwen' && i.state === 'disabled' && i.commands.includes('qianwen auth login')));
check('cli checklist marks antigravity unconfigured', cm2.cliChecklist.some((i) => i.key === 'antigravity' && i.state === 'unconfigured'));
const qwenReadyState = { balance: { status: 'ok', totalBalance: 0, currency: 'CNY' }, codingPlans: { qwen: { enabled: true, status: 'ok', message: '', windows: { five: { percent: 10, resetsAt: '2026-12-22T00:00:00.000Z', text: '已用 10%' }, weekly: { percent: 60, resetsAt: '2026-12-28T00:00:00.000Z', text: '已用 60%' }, monthlyCredits: { text: '本月剩余 40,596 / 45,000 Credits（估算）' } } } }, gatewayQuotas: [] };
const withQwenReady = await collectAdapters({ env, config, priceCatalog: catalog, serviceProbe: (name) => name === 'costMeter' ? { getState: async () => qwenReadyState } : undefined });
const qwenPlan = withQwenReady.data['dsh-cost-meter'].plans.find((p) => p.provider === 'qwen');
check('enabled coding plan normalizes quota windows into unified buckets', qwenPlan && qwenPlan.enabled === true && qwenPlan.status === 'ok' && qwenPlan.windows === 3 && qwenPlan.windowDetails.length === 3 && qwenPlan.quotaBuckets.length === 3 && qwenPlan.quotaBuckets[0].window === '5h' && qwenPlan.quotaBuckets[0].remainingPercent === 90 && qwenPlan.quotaBuckets[0].resetTime === '2026-12-22T00:00:00.000Z' && qwenPlan.quotaBuckets[1].window === 'weekly' && qwenPlan.quotaBuckets[1].remainingPercent === 40 && qwenPlan.quotaBuckets[2].window === 'monthlyCredits' && qwenPlan.quotaBuckets[2].remainingPercent === 90 && qwenPlan.quotaBuckets[2].description.includes('40,596'));
let lastCostPatch = null;
const stubCostService = { getState: async () => stubState, updateConfig: async (patch) => { lastCostPatch = patch; return {}; } };
const compatActions = createDashboardActions({ state: createConfigState({}, env), envProvider: () => env, serviceProbe: (name) => name === 'costMeter' ? stubCostService : undefined });
const compatOverview = await compatActions.overview();
const qwenItem = compatOverview.cliChecklist.find((item) => item.key === 'qwen');
check('compat layer attaches available one-click action to qwen CLI item', qwenItem && Array.isArray(qwenItem.actions) && qwenItem.actions.length === 1 && qwenItem.actions[0].id === 'qwen-enable-cli' && qwenItem.actions[0].available === true && qwenItem.actions[0].rpc === '/budget-officer/api/action');
const compatResult = await compatActions.runAction({ actionId: 'qwen-enable-cli' });
check('compat action deploys qwen CLI config through costMeter.updateConfig', compatResult.ok === true && lastCostPatch && lastCostPatch.codingPlans && lastCostPatch.codingPlans.qwen && lastCostPatch.codingPlans.qwen.enabled === true && lastCostPatch.codingPlans.qwen.quotaSource === 'cli');
const incompatibleActions = createDashboardActions({ state: createConfigState({}, env), envProvider: () => env, serviceProbe: (name) => name === 'costMeter' ? { getState: async () => stubState } : undefined });
const incompatibleOverview = await incompatibleActions.overview();
const qwenIncompatible = incompatibleOverview.cliChecklist.find((item) => item.key === 'qwen');
check('compat layer marks incompatible linked plugin and refuses dispatch', qwenIncompatible && qwenIncompatible.actions[0].available === false && /missing method/.test(qwenIncompatible.actions[0].reason) && (await incompatibleActions.runAction({ actionId: 'qwen-enable-cli' })).ok === false);
check('compat action rejects unknown actions and hides action when state ready', (await incompatibleActions.runAction({ actionId: 'no-such-action' })).ok === false && listActionsForCliItem({ key: 'qwen', state: 'ready' }, { serviceProbe: () => stubCostService }).length === 0 && probeIntegrationContract({ service: 'costMeter', requiredMethods: ['updateConfig'] }, () => stubCostService).compatible === true);
check('budget-watch grant compatibility gate reflects installation and compatibility', checkBudgetWatchGrantCompatibility([{ id: 'budget-watch', installed: true, compatibility: 'compatible' }]).ok === true && checkBudgetWatchGrantCompatibility([{ id: 'budget-watch', installed: false }]).ok === false && checkBudgetWatchGrantCompatibility([{ id: 'budget-watch', installed: true, compatibility: 'incompatible' }]).ok === false);
check('budget-watch grant compatibility gate rejects disabled adapter', checkBudgetWatchGrantCompatibility([{ id: 'budget-watch', installed: true, compatibility: 'compatible', enabled: false }]).ok === false);
function compiledIds(c) { return c.adapters.map((a) => a.id); }

const conv = convertBudget({ amount: 10, unit: 'CNY', targetUnit: 'weightedTokens', config });
check('CNY to weightedTokens', conv.ok && conv.native.value === 5000000);
const convUsd = convertBudget({ amount: 10, unit: 'USD', targetUnit: 'weightedTokens', config });
check('USD to weightedTokens', convUsd.ok && convUsd.native.value === 36000000);
const convBad = convertBudget({ amount: -1, unit: 'CNY', config });
check('bad amount rejected', convBad.ok === false);
const preview = previewScheme({ schemeId: 'hard-budget-guard', amount: 10, unit: 'CNY', env, adapters: collected.adapters, config });
check('scheme preview native unit', preview.ok && preview.native.unit === 'CNY' && preview.canApply === false);
const guardSchemePreview = previewScheme({ schemeId: 'hard-budget-guard', amount: 10, unit: 'CNY', env, adapters: collected.adapters, config });
check('hard-budget-guard scheme previews CNY and stays advisory', guardSchemePreview.ok === true && guardSchemePreview.native.unit === 'CNY' && guardSchemePreview.canApply === false && guardSchemePreview.advisoryOnly === true);
const applied = applyScheme({ schemeId: 'hard-budget-guard', env, home, adapters: collected.adapters, config });
check('scheme apply records state', applied.ok && applied.activeSchemeId === 'hard-budget-guard' && fs.existsSync(path.join(home, 'budget-officer', 'schemes.json')));
const list = listSchemes({ env, adapters: collected.adapters, config: { ...config, _home: home } });
check('scheme active read back and os-quota scheme removed', list.activeSchemeId === 'hard-budget-guard' && !list.schemes.some((s) => s.id === 'hard-os-quota'));

const state = createConfigState({}, env);
const actions = createDashboardActions({ state, envProvider: () => env });
const overview = await actions.overview();
check('overview schema', overview.ok && overview.schema === 'dsh-budget-officer/overview@1');
check('overview summary', overview.summary.budgetSessions === 2 && Math.abs(overview.summary.todayCostCny - 0.002793) < 1e-6, JSON.stringify(overview.summary));
check('overview adapters count excludes incompatible os-quota', overview.adapters.length === 3 && overview.summary.installedAdapters === 2 && !overview.adapters.some((a) => a.id === 'dsh-os-quota'));
check('overview drops duplicated context linkage', overview.context === undefined && overview.summary.contextAvailable === undefined);
check('overview anomalies', overview.anomalies.some((a) => a.id === 'budget-over' && a.source === 'budget-watch' && a.messageKey === 'anomalies.budgetOver' && a.params && a.params.count === 2));
const archivedActions = createDashboardActions({ state, envProvider: () => env, serviceProbe: (name) => name === 'workspaceRegistry' ? { archivedSessionIds: ['session-over'], list: () => [] } : undefined });
const archivedOverview = await archivedActions.overview();
check('archived sessions hidden from budget records', archivedOverview.budgetWatch.records.length === 1 && archivedOverview.budgetWatch.records[0].sessionId === 'session-good' && archivedOverview.budgetWatch.filteredOut === 1 && archivedOverview.summary.budgetSessions === 1 && (archivedOverview.anomalies.find((a) => a.id === 'budget-over') || {}).count === 1);

// Folded budget records: compatibility layer picks pass-through vs independent mode.
import { detectFoldMode, foldBudgetRecords, FOLD_MODES } from '../folding.js';
function writeLedger(homeDir, name, value) {
  const dir = path.join(homeDir, 'budget-watch');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
}
const homePt = path.join(root, 'home-pt');
const ledgerBase = (sessionId, parentSession, weighted, granted, updatedAt) => ({
  sessionId, parentSession, cost: { weighted, billed: 0, quota: 0 },
  task: { baselineWeighted: 0, granted, grants: [] }, updatedAt,
});
writeLedger(homePt, 'session-p1.json', { ...ledgerBase('session-p1', null, 300, 1000, '2026-12-20T12:00:00.000Z'), subagents: { 'c1': { used: 200, tokens: 10, calls: 2 } } });
writeLedger(homePt, 'c1.json', { ...ledgerBase('c1', 'session-p1', 200, 500, '2026-12-20T13:00:00.000Z'), subagents: { 'g': { used: 50, tokens: 2, calls: 1 } } });
writeLedger(homePt, 'g.json', { ...ledgerBase('g', 'c1', 50, 500, '2026-12-20T14:00:00.000Z'), subagents: {} });
writeLedger(homePt, 'session-orphan.json', { ...ledgerBase('session-orphan', 'session-missing', 70, 100, '2026-12-20T15:00:00.000Z'), subagents: {} });
writeLedger(homePt, 'bare-root.json', { ...ledgerBase('bare-root', null, 30, 100, '2026-12-20T16:00:00.000Z'), subagents: {} });
const envPt = { ...env, DSH_HOME: homePt };
const actionsPt = createDashboardActions({
  state: createConfigState({}, envPt), envProvider: () => envPt,
  serviceProbe: (name) => name === 'sessionQuery' ? { readTitleSnapshots: async (ids) => ids.map((id) => ({ sessionId: id, status: 'fulfilled', value: { title: 'T:' + id } })) } : undefined,
});
const overviewPt = await actionsPt.overview();
const ptRoot = overviewPt.budgetWatch.records[0];
check('fold mode detects pass-through ledger schema', overviewPt.budgetWatch.fold.mode === FOLD_MODES.PASS_THROUGH && detectFoldMode([{ sessionId: 'x', subagents: {} }]).mode === FOLD_MODES.PASS_THROUGH);
check('pass-through folds multi-level children without double counting', overviewPt.budgetWatch.records.length === 1 && ptRoot.sessionId === 'session-p1' && ptRoot.usedWeighted === 300 && ptRoot.subagentUsedWeighted === 200 && ptRoot.ownUsedWeighted === 100 && ptRoot.hasSubagents === true && ptRoot.children.length === 1 && ptRoot.children[0].sessionId === 'c1' && ptRoot.children[0].children.length === 1 && ptRoot.children[0].children[0].sessionId === 'g' && ptRoot.children[0].children[0].usedWeighted === 50, JSON.stringify(ptRoot));
check('invisible parent and non-session ids hide child budget records', overviewPt.budgetWatch.records.every((r) => r.sessionId !== 'session-orphan' && r.sessionId !== 'bare-root') && overviewPt.budgetWatch.hiddenOrphans === 2 && overviewPt.budgetWatch.summary.sessions === 1 && overviewPt.budgetWatch.summary.totalUsedWeighted === 300 && overviewPt.summary.budgetSessions === 1 && overviewPt.summary.totalUsedWeighted === 300);
check('session titles attach recursively to folded children', ptRoot.title === 'T:session-p1' && ptRoot.children[0].title === 'T:c1' && ptRoot.children[0].children[0].title === 'T:g');
check('folded summary avoids duplicate pass-through counting', overviewPt.budgetWatch.summary.totalGranted === 1000 && overviewPt.budgetWatch.summary.usedPct === 30);
const homeWs = path.join(root, 'home-ws');
writeLedger(homeWs, 'session-p3.json', { ...ledgerBase('session-p3', null, 100, 1000, '2026-12-20T12:00:00.000Z'), subagents: {} });
writeLedger(homeWs, 'c3.json', { ...ledgerBase('c3', 'session-p3', 200, 500, '2026-12-20T13:00:00.000Z'), subagents: {} });
writeLedger(homeWs, 'g3.json', { ...ledgerBase('g3', 'c3', 50, 500, '2026-12-20T14:00:00.000Z'), subagents: {} });
writeLedger(homeWs, 'session-foreign.json', { ...ledgerBase('session-foreign', null, 10, 100, '2026-12-20T15:00:00.000Z'), subagents: {} });
const envWs = { ...env, DSH_HOME: homeWs };
const overviewWs = await createDashboardActions({
  state: createConfigState({}, envWs), envProvider: () => envWs,
  serviceProbe: (name) => name === 'workspaceRegistry' ? { archivedSessionIds: [], list: () => [{ id: 'w1', sessionIds: ['session-p3'] }] } : undefined,
}).overview();
const wsRoot = overviewWs.budgetWatch.records[0];
check('workspace-filtered overview keeps child ledgers under their active parent', overviewWs.budgetWatch.records.length === 1 && wsRoot.sessionId === 'session-p3' && wsRoot.children.length === 1 && wsRoot.children[0].sessionId === 'c3' && wsRoot.children[0].children.length === 1 && wsRoot.children[0].children[0].sessionId === 'g3' && wsRoot.subagentUsedWeighted === 200 && overviewWs.budgetWatch.filteredOut === 1, JSON.stringify({ records: overviewWs.budgetWatch.records, filteredOut: overviewWs.budgetWatch.filteredOut }));
const cycle = foldBudgetRecords([
  { sessionId: 'session-a', parentSession: 'session-b', usedWeighted: 10, granted: 100 },
  { sessionId: 'session-b', parentSession: 'session-a', usedWeighted: 20, granted: 100 },
  { sessionId: 'session-self', parentSession: 'session-self', usedWeighted: 30, granted: 100 },
  { sessionId: 'child-x', parentSession: null, usedWeighted: 5, granted: 10 },
], { mode: FOLD_MODES.PASS_THROUGH });
check('fold drops parent cycles, self-parent stays root, non-session root hidden', cycle.records.length === 1 && cycle.records[0].sessionId === 'session-self' && cycle.hiddenOrphans === 3);
const homeInd = path.join(root, 'home-ind');
writeLedger(homeInd, 'session-p2.json', ledgerBase('session-p2', null, 100, 1000, '2026-12-20T12:00:00.000Z'));
writeLedger(homeInd, 'c2.json', ledgerBase('c2', 'session-p2', 200, 500, '2026-12-20T13:00:00.000Z'));
writeLedger(homeInd, 'g2.json', ledgerBase('g2', 'c2', 50, 500, '2026-12-20T14:00:00.000Z'));
writeLedger(homeInd, 'session-orphan2.json', ledgerBase('session-orphan2', 'session-missing', 70, 100, '2026-12-20T15:00:00.000Z'));
const envInd = { ...env, DSH_HOME: homeInd };
const overviewInd = await createDashboardActions({ state: createConfigState({}, envInd), envProvider: () => envInd }).overview();
const indRoot = overviewInd.budgetWatch.records[0];
check('independent mode detected when ledger has no pass-through fields', overviewInd.budgetWatch.fold.mode === FOLD_MODES.INDEPENDENT && detectFoldMode([{ sessionId: 'y', parentSession: 'p' }]).mode === FOLD_MODES.INDEPENDENT);
check('independent fold aggregates child spend into parent total', overviewInd.budgetWatch.records.length === 1 && indRoot.usedWeighted === 350 && indRoot.ownUsedWeighted === 100 && indRoot.subagentUsedWeighted === 250 && indRoot.children[0].usedWeighted === 250 && indRoot.children[0].children[0].usedWeighted === 50 && overviewInd.budgetWatch.summary.totalUsedWeighted === 350 && overviewInd.budgetWatch.hiddenOrphans === 1);
const homeQuota = path.join(root, 'home-quota');
writeLedger(homeQuota, 'session-q1.json', {
  sessionId: 'session-q1', parentSession: null, subagents: {},
  cost: { billed: 0, quota: 289869, weighted: 0 },
  task: { baselineWeighted: 0, baselineCost: { billed: 0, quota: 7269, weighted: 0 }, granted: 1000000, grants: [] },
  updatedAt: '2026-12-21T09:00:00.000Z',
});
writeLedger(homeQuota, 'config.json', { thresholds: [0.2, 0.5, 1.0] });
const envQuota = { ...env, DSH_HOME: homeQuota };
const overviewQuota = await createDashboardActions({ state: createConfigState({}, envQuota), envProvider: () => envQuota }).overview();
const qRoot = overviewQuota.budgetWatch.records[0];
check('used counts quota delta like budget-watch panel state', qRoot.usedWeighted === 282600 && qRoot.pct === 28.26 && qRoot.remaining === 717400 && qRoot.overage === 0, JSON.stringify(qRoot));
check('budget-watch thresholds and remaining semantics exposed', overviewQuota.budgetWatch.caliber.budgetModel === 'per-session-overwrite' && overviewQuota.budgetWatch.caliber.thresholdsSource === 'settings' && qRoot.thresholds.length === 3 && qRoot.thresholds[0].ratio === 0.2 && qRoot.thresholds[0].atWeighted === 200000 && qRoot.thresholds[0].reached === true && qRoot.thresholds[1].reached === false && qRoot.thresholds[2].reached === false && qRoot.overThreshold === true && qRoot.overBudget === false);
const overQuota = foldBudgetRecords([{ sessionId: 'session-x', usedWeighted: 1200, granted: 1000, updatedAt: '2026-12-21T00:00:00.000Z' }], { mode: FOLD_MODES.PASS_THROUGH, thresholds: [0.6, 1.0] });
check('fold reports zero remaining and overage when over budget', overQuota.records[0].remaining === 0 && overQuota.records[0].overage === 200 && overQuota.records[0].thresholds.every((t) => t.reached) && overQuota.records[0].overBudget === true);
// Funding amortization (资金核销) unit and adapter assertions.
import { normalizeFundingPlans, computeFundingAmortization } from '../funding.js';
import { runProbe, parseProbeBuckets, parseProbeUsage, pickProbeBucket, resolveProbeProvider, buildWindowsCommandLine, createDefaultCommandRunner } from '../probe.js';
const fundingSpanDays = (start, end) => Math.round((Date.parse(end + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / 86400000) + 1;
const scheduledBlockSum = (fund, planName) => Object.values(fund.days || {}).reduce((sum, bucket) => sum + (bucket.scheduledBlocks || []).filter((block) => planName === undefined || block.planName === planName).reduce((subtotal, block) => subtotal + (block.costCny || 0), 0), 0);
const scheduledSpreadOk = (fund, planName, wStart, wEnd, windowScheduled, tolerance = 1e-9) => {
  if (!(windowScheduled > 0)) return false;
  const span = fundingSpanDays(wStart, wEnd);
  if (span <= 0) return false;
  const base = windowScheduled / span;
  const startMs = Date.parse(wStart + 'T00:00:00Z');
  for (let index = 0; index < span; index += 1) {
    const day = new Date(startMs + index * 86400000).toISOString().slice(0, 10);
    const bucket = (fund.days || {})[day];
    if (!bucket) return false;
    const blocks = (bucket.scheduledBlocks || []).filter((block) => block.planName === planName);
    if (blocks.length !== 1) return false;
    const block = blocks[0];
    const expectedShare = index === span - 1 ? Math.max(0, windowScheduled - base * (span - 1)) : base;
    if (Math.abs((block.costCny || 0) - expectedShare) > tolerance) return false;
    if (block.kind !== 'scheduled' || block.windowStart !== wStart || block.windowEnd !== wEnd || block.windowSpan !== span || Math.abs((block.windowScheduledCny || 0) - windowScheduled) > tolerance) return false;
    const dayScheduled = (bucket.scheduledBlocks || []).reduce((sum, item) => sum + (item.costCny || 0), 0);
    if (Math.abs((bucket.amortizedScheduledCny || 0) - dayScheduled) > tolerance) return false;
    if (Math.abs((bucket.amortizedTotalCny || 0) - ((bucket.amortizedSelfCny || 0) + (bucket.amortizedScheduledCny || 0))) > tolerance) return false;
  }
  return true;
};
check('probe windows command quoting keeps spaced prompt as one argument', buildWindowsCommandLine('qianwen', ['chat', 'create', 'Reply with OK only. Do not use any tools.', '--max-tokens', '16']) === 'qianwen chat create "Reply with OK only. Do not use any tools." --max-tokens 16');
if (process.platform === 'win32') {
  const shim = path.join(root, 'fake-cli.cmd');
  fs.writeFileSync(shim, '@echo off\r\necho %~1^|%*\r\n');
  const shimResult = await createDefaultCommandRunner({ config: {} })(shim, ['hello world', '--max-tokens', '16'], { timeoutMs: 10000 });
  check('probe default runner executes windows cmd shim with spaced args unsplit', shimResult.ok === true && shimResult.stdout.trim() === 'hello world|"hello world" --max-tokens 16', JSON.stringify(shimResult));
}
const geminiPlan = [{ name: 'Gemini 套餐', price: 20, currency: 'USD', startAt: '2026-12-01', endAt: '2026-12-30', refreshDays: 7, providerPrefixes: ['antigravity'], modelPrefixes: ['gemini'] }];
const normalizedGemini = normalizeFundingPlans(geminiPlan);
check('funding plan normalization defaults and cycle days', normalizedGemini.length === 1 && normalizedGemini[0].cycleDays === 30 && normalizedGemini[0].endAt === '2026-12-30' && normalizedGemini[0].shared === false && !('defaultUsedPct' in normalizedGemini[0]) && normalizeFundingPlans([{ name: 'x', price: 0, startAt: '2026-12-01' }]).length === 0);
const fundDays = [{ day: '2026-12-03', planEquivalentCny: 18, models: [{ provider: 'antigravity', model: 'gemini-2.5-pro', costCny: 18, planEquivalentCny: 18 }, { provider: 'deepseek', model: 'deepseek-flash', costCny: 999, planEquivalentCny: 999 }] }, { day: '2026-12-04', planEquivalentCny: 999, models: [{ provider: 'deepseek', model: 'deepseek-flash', costCny: 999, planEquivalentCny: 999 }] }];
const fundNoPct = computeFundingAmortization({ plans: geminiPlan, days: fundDays, cnyPerUsd: 7.2, today: '2026-12-31' });
check('uncalibrated closed windows book scheduled only without assumed self-use', fundNoPct.totalAllocationCny === 144 && fundNoPct.totalSelfAmortizedCny === 0 && Math.abs(fundNoPct.totalScheduledCny - 144) < 1e-9 && fundNoPct.totalAssumedCny === 0 && !fundNoPct.days['2026-12-03'].assumedModels.some((m) => m.model === 'gemini-2.5-pro') && fundNoPct.days['2026-12-03'].assumedSelfCny === 0 && !fundNoPct.days['2026-12-03'].amortizedModels.some((m) => m.model === 'gemini-2.5-pro') && Math.abs(fundNoPct.days['2026-12-03'].amortizedSelfCny - 999) < 1e-9 && scheduledSpreadOk(fundNoPct, 'Gemini 套餐', '2026-12-01', '2026-12-07', 33.6) && scheduledSpreadOk(fundNoPct, 'Gemini 套餐', '2026-12-08', '2026-12-14', 33.6) && scheduledSpreadOk(fundNoPct, 'Gemini 套餐', '2026-12-15', '2026-12-21', 33.6) && scheduledSpreadOk(fundNoPct, 'Gemini 套餐', '2026-12-22', '2026-12-28', 33.6) && scheduledSpreadOk(fundNoPct, 'Gemini 套餐', '2026-12-29', '2026-12-30', 9.6) && Math.abs((fundNoPct.days['2026-12-07'].scheduledBlocks[0] || {}).costCny - 33.6 / 7) < 1e-9 && fundNoPct.plans[0].usedPctSources.includes('uncalibrated') && !fundNoPct.plans[0].usedPctSources.includes('cash-cap') && fundNoPct.plans[0].effectiveDiscount === null);
const fundCurrent = computeFundingAmortization({ plans: geminiPlan, days: fundDays, cnyPerUsd: 7.2, today: '2026-12-03', currentUsedPctByPlan: { 'Gemini 套餐': 40 } });
check('uncalibrated open current window assumes allocation times consumed ratio', Math.abs(fundCurrent.totalAssumedCny - 13.44) < 1e-9 && Math.abs((fundCurrent.days['2026-12-03'].assumedModels[0] || {}).costCny - 13.44) < 1e-9 && fundCurrent.totalSelfAmortizedCny === 0 && fundCurrent.totalScheduledCny === 0 && Math.abs(fundCurrent.plans[0].assumedUsedPct - 40) < 1e-9);
const capHighDays = [{ day: '2026-12-03', models: [{ provider: 'antigravity', model: 'gemini-2.5-pro', costCny: 100 }] }];
const capHigh = computeFundingAmortization({ plans: geminiPlan, days: capHighDays, cnyPerUsd: 7.2, today: '2026-12-03', currentUsedPctByPlan: { 'Gemini 套餐': 100 } });
check('uncalibrated high-usage open window assumes window allocation only', Math.abs(capHigh.totalSelfAmortizedCny) < 1e-9 && Math.abs(capHigh.totalAssumedCny - 33.6) < 1e-9 && Math.abs((capHigh.days['2026-12-03'].assumedModels[0] || {}).costCny - 33.6) < 1e-9 && capHigh.days['2026-12-03'].amortizedModels.length === 0 && capHigh.totalScheduledCny === 0);
const rotationHighDays = [{ day: '2026-12-21', models: [{ provider: 'antigravity', model: 'gemini-2.5-pro', costCny: 100 }] }];
const rotationHigh = computeFundingAmortization({ plans: geminiPlan, days: rotationHighDays, cnyPerUsd: 7.2, today: '2026-12-21' });
check('uncalibrated rotation-day high usage books the whole window scheduled amount spread daily (12-21 regression)', rotationHigh.days['2026-12-21'] && scheduledSpreadOk(rotationHigh, 'Gemini 套餐', '2026-12-15', '2026-12-21', 33.6) && Math.abs((rotationHigh.days['2026-12-21'].scheduledBlocks[0] || {}).costCny - 33.6 / 7) < 1e-9 && Math.abs(rotationHigh.days['2026-12-21'].amortizedScheduledCny - 33.6 / 7) < 1e-9 && rotationHigh.days['2026-12-21'].assumedSelfCny === 0 && rotationHigh.totalAssumedCny === 0 && Math.abs(rotationHigh.days['2026-12-21'].amortizedTotalCny - 33.6 / 7) < 1e-9 && rotationHigh.totalSelfAmortizedCny === 0 && Math.abs(rotationHigh.totalScheduledCny - 100.8) < 1e-9);
const tzPlan = [{ ...geminiPlan[0], refreshHour: 21 }];
const tzEvents = [
  { id: 'before-rotation', day: '2026-12-21', timestamp: new Date(2026, 11, 21, 14, 0).getTime(), provider: 'antigravity', model: 'gemini-2.5-pro', costCny: 10 },
  { id: 'after-rotation', day: '2026-12-21', timestamp: new Date(2026, 11, 21, 22, 57).getTime(), provider: 'antigravity', model: 'gemini-2.5-pro', costCny: 50 },
];
const tzFund = computeFundingAmortization({ plans: tzPlan, days: [], cnyPerUsd: 7.2, today: '2026-12-22', events: tzEvents, currentUsedPctByPlan: { 'Gemini 套餐': 100 } });
check('local rotation hour moves post-rotation usage into the new window while rendering on its calendar day', Math.abs(tzFund.days['2026-12-21'].assumedSelfCny - 33.6) < 1e-9 && Math.abs((tzFund.days['2026-12-21'].assumedModels[0] || {}).costCny - 33.6) < 1e-9 && scheduledSpreadOk(tzFund, 'Gemini 套餐', '2026-12-15', '2026-12-21', 33.6) && Math.abs((tzFund.days['2026-12-21'].scheduledBlocks[0] || {}).costCny - 33.6 / 7) < 1e-9 && Math.abs(tzFund.totalScheduledCny - 100.8) < 1e-9 && Math.abs((tzFund.days['2026-12-22'] || {}).assumedSelfCny || 0) < 1e-9 && tzFund.plans[0].refreshHour === 21 && !('timezoneOffsetMinutes' in tzFund.plans[0]), JSON.stringify({ d21: tzFund.days['2026-12-21'], d22: tzFund.days['2026-12-22'] }));
const lateTodayEvents = [{ id: 'late-today', day: '2026-12-22', timestamp: new Date(2026, 11, 22, 23, 0).getTime(), provider: 'antigravity', model: 'gemini-2.5-pro', costCny: 10 }];
const lateTodayFund = computeFundingAmortization({ plans: [{ ...geminiPlan[0], refreshHour: 22 }], days: [], cnyPerUsd: 7.2, today: '2026-12-22', events: lateTodayEvents, currentUsedPctByPlan: { 'Gemini 套餐': 100 } });
check('post-rotation usage on today still enters current window', Math.abs(lateTodayFund.days['2026-12-22'].assumedSelfCny - 33.6) < 1e-9 && Math.abs((lateTodayFund.days['2026-12-22'].assumedModels[0] || {}).costCny - 33.6) < 1e-9, JSON.stringify(lateTodayFund.days));
const legacyDefault = computeFundingAmortization({ plans: [{ ...geminiPlan[0], defaultUsedPct: 50 }], days: fundDays, cnyPerUsd: 7.2, today: '2026-12-31' });
check('legacy defaultUsedPct is ignored and treated as uncalibrated', legacyDefault.plans[0].usedPctSources.includes('uncalibrated') && legacyDefault.totalSelfAmortizedCny === 0 && legacyDefault.totalAssumedCny === 0 && Math.abs(legacyDefault.totalScheduledCny - 144) < 1e-9);
const geminiPlanPct = [{ ...geminiPlan[0], shared: true, windowUsedPct: { '2026-12-01': 50 } }];
const fundClosed = computeFundingAmortization({ plans: geminiPlanPct, days: fundDays, cnyPerUsd: 7.2, today: '2026-12-31' });
check('funding scales panel cost by discount, keeps pass-through models and books rotation block', Math.abs(fundClosed.totalAllocationCny - 144) < 1e-9 && Math.abs(fundClosed.totalSelfAmortizedCny - 16.8) < 1e-9 && Math.abs(fundClosed.totalScheduledCny - 127.2) < 1e-9 && Math.abs((fundClosed.days['2026-12-03'].amortizedModels.find((m) => m.model === 'gemini-2.5-pro') || {}).costCny - 16.8) < 1e-9 && Math.abs((fundClosed.days['2026-12-03'].amortizedModels.find((m) => m.model === 'deepseek-flash') || {}).costCny - 999) < 1e-9 && scheduledSpreadOk(fundClosed, 'Gemini 套餐', '2026-12-01', '2026-12-07', 16.8) && scheduledSpreadOk(fundClosed, 'Gemini 套餐', '2026-12-08', '2026-12-14', 33.6) && scheduledSpreadOk(fundClosed, 'Gemini 套餐', '2026-12-15', '2026-12-21', 33.6) && scheduledSpreadOk(fundClosed, 'Gemini 套餐', '2026-12-22', '2026-12-28', 33.6) && scheduledSpreadOk(fundClosed, 'Gemini 套餐', '2026-12-29', '2026-12-30', 9.6) && Math.abs((fundClosed.days['2026-12-07'].scheduledBlocks[0] || {}).costCny - 16.8 / 7) < 1e-9 && Math.abs(fundClosed.plans[0].effectiveDiscount - (18 - 16.8) / 18) < 1e-9);
const geminiPlanWindow = [{ ...geminiPlan[0], shared: true, windowUsedPct: { '2026-12-01': 40 } }];
const fundWindow = computeFundingAmortization({ plans: geminiPlanWindow, days: fundDays, cnyPerUsd: 7.2, today: '2026-12-31' });
check('funding window overrides take priority over default percentage', Math.abs(fundWindow.totalSelfAmortizedCny - 13.44) < 1e-9 && Math.abs((fundWindow.days['2026-12-03'].amortizedModels.find((m) => m.model === 'gemini-2.5-pro') || {}).costCny - 13.44) < 1e-9 && fundWindow.plans[0].usedPctSources.includes('window'));
const fundOpen = computeFundingAmortization({ plans: geminiPlanPct, days: fundDays, cnyPerUsd: 7.2, today: '2026-12-05' });
check('funding real-time scaling keeps open window without scheduled block', Math.abs(fundOpen.totalSelfAmortizedCny - 16.8) < 1e-9 && fundOpen.totalScheduledCny === 0 && !fundOpen.days['2026-12-07']);
const calPlan = [{ name: 'Token Plan', price: 120, currency: 'CNY', startAt: '2026-12-01', endAt: '2026-12-30', refreshDays: 30, quotaTotal: 3000, quotaValueCny: 0.1, providerPrefixes: ['example-plan-provider'], modelPrefixes: ['example-plan-model'] }];
const calDays = [{ day: '2026-12-03', models: [{ provider: 'example-plan-provider', model: 'example-plan-model', costCny: 30 }] }];
const calClosed = computeFundingAmortization({ plans: calPlan, days: calDays, cnyPerUsd: 7.2, today: '2026-12-31' });
const calExpectedSelf = 120 * 0.1;
check('quota calibration derives self-use percentage and discount rate', Math.abs(calExpectedSelf - 12) < 1e-9 && Math.abs(calClosed.totalSelfAmortizedCny - calExpectedSelf) < 1e-9 && Math.abs((calClosed.days['2026-12-03'].amortizedModels[0] || {}).costCny - calExpectedSelf) < 1e-9 && Math.abs(calClosed.plans[0].effectiveDiscount - (1 - 120 / 300)) < 1e-9 && calClosed.plans[0].usedPctSources.includes('quota-calibration'));
const calOpen = computeFundingAmortization({ plans: calPlan, days: calDays, cnyPerUsd: 7.2, today: '2026-12-03' });
check('quota calibration scales real-time in open window without scheduled block', Math.abs(calOpen.totalSelfAmortizedCny - calExpectedSelf) < 1e-9 && calOpen.totalScheduledCny === 0);
const badCalPlan = [{ ...calPlan[0], quotaTotal: 100, quotaValueCny: 0.09 }];
const badCal = computeFundingAmortization({ plans: badCalPlan, days: calDays, cnyPerUsd: 7.2, today: '2026-12-31' });
check('calibration below window allocation is ignored and cannot swallow scheduled write-off', badCal.plans[0].usedPctSources.includes('uncalibrated') && badCal.totalSelfAmortizedCny === 0 && Math.abs(badCal.totalScheduledCny - 120) < 1e-9);
const listedCatalog = buildCatalog({ google: { name: 'Google', models: { 'gemini-4-neon': { id: 'gemini-4-neon', name: 'Gemini 4 Neon', cost: { input: 3, output: 15, cache_read: 0.15, cache_write: 0 } } } } });
const qpPlan = [{ ...geminiPlan[0], quotaTotal: 100, quotaValueCny: 1.2 }];
const qpEvents = [{ id: 'qp1', day: '2026-12-03', timestamp: null, provider: 'antigravity', model: 'gemini-4-neon', costCny: 18, tokens: { input: 100000, output: 10000, cacheRead: 50000, cacheWrite: 0 } }];
const qpFund = computeFundingAmortization({ plans: qpPlan, days: [], cnyPerUsd: 7.2, today: '2026-12-03', events: qpEvents, priceCatalog: listedCatalog });
check('listed pricing catalog derives quota fraction and self amortization from tokens', qpFund.plans[0].usedPctSources.includes('quota-pricing') && Math.abs(qpFund.totalSelfAmortizedCny - 0.92232) < 1e-9 && Math.abs((qpFund.days['2026-12-03'].amortizedModels[0] || {}).costCny - 0.92232) < 1e-9, JSON.stringify(qpFund));
const partialPricedCatalog = buildCatalog({ google: { name: 'Google', models: { 'other-model': { id: 'other-model', name: 'Other Model', cost: { input: 1, output: 1, cache_read: 0.1 } } } } });
const partialPricedFund = computeFundingAmortization({ plans: qpPlan, days: [], cnyPerUsd: 7.2, today: '2026-12-03', events: qpEvents, priceCatalog: partialPricedCatalog });
check('incomplete listed pricing falls back instead of undercounting quota fraction', partialPricedFund.plans[0].usedPctSources.includes('quota-calibration') && Math.abs(partialPricedFund.totalSelfAmortizedCny - 5.04) < 1e-9, JSON.stringify(partialPricedFund));
const mixedTokenEvents = [...qpEvents, { id: 'qp2', day: '2026-12-03', timestamp: null, provider: 'antigravity', model: 'gemini-4-neon', costCny: 5 }];
const mixedTokenFund = computeFundingAmortization({ plans: qpPlan, days: [], cnyPerUsd: 7.2, today: '2026-12-03', events: mixedTokenEvents, priceCatalog: listedCatalog });
check('listed pricing requires every window event to carry priced tokens', mixedTokenFund.plans[0].usedPctSources.includes('quota-calibration') && !mixedTokenFund.plans[0].usedPctSources.includes('quota-pricing') && Math.abs(mixedTokenFund.totalSelfAmortizedCny - 6.44) < 1e-9, JSON.stringify(mixedTokenFund));
const endDayLateEvents = [{ id: 'end-late', day: '2026-12-21', timestamp: new Date(2026, 11, 21, 23, 0).getTime(), provider: 'antigravity', model: 'gemini-2.5-pro', costCny: 10 }];
const endDayLateFund = computeFundingAmortization({ plans: [{ ...geminiPlan[0], refreshHour: 22 }], days: [], cnyPerUsd: 7.2, today: '2026-12-21', events: endDayLateEvents, currentUsedPctByPlan: { 'Gemini 套餐': 100 } });
check('uncalibrated rotation-day post-hour usage is not swallowed from the next open window', Math.abs(((endDayLateFund.days['2026-12-21'] || {}).assumedSelfCny || 0) - 33.6) < 1e-9 && ((endDayLateFund.days['2026-12-21'].assumedModels || [])[0] || {}).model === 'gemini-2.5-pro', JSON.stringify(endDayLateFund));
const noPlan = computeFundingAmortization({ plans: [], days: calDays, cnyPerUsd: 7.2, today: '2026-12-31' });
check('no funding plans produces no amortized rows', noPlan.configured === false && Object.keys(noPlan.days).length === 0);
const cfgFund = createConfigState({}, { ...env, DSH_HOME: path.join(root, 'home-fundcfg') });
check('fundingPlans config accepts valid plans and rejects invalid', cfgFund.set('fundingPlans', geminiPlanPct).ok === true && cfgFund.config.fundingPlans.length === 1 && cfgFund.config.fundingPlans[0].cycleDays === 30 && cfgFund.config.fundingPlans[0].shared === true && cfgFund.config.fundingPlans[0].windowUsedPct['2026-12-01'] === 50 && cfgFund.set('fundingPlans', [{ name: 'bad', price: -1, startAt: '2026-12-01' }]).ok === false && cfgFund.set('fundingPlans', 'nope').ok === false);
check('fundingPlans config rejects invalid rotation hour', cfgFund.set('fundingPlans', [{ ...geminiPlan[0], refreshHour: 24 }]).ok === false && cfgFund.set('fundingPlans', [{ ...geminiPlan[0], refreshHour: -1 }]).ok === false && cfgFund.set('fundingPlans', [{ ...geminiPlan[0], refreshHour: 21 }]).ok === true);
const homeFund = path.join(root, 'home-fund');
const fundCmDir = path.join(homeFund, 'storages', 'cost-meter');
fs.mkdirSync(fundCmDir, { recursive: true });
fs.writeFileSync(path.join(fundCmDir, 'ledger.json'), JSON.stringify({
  version: 1, config: {},
  days: { [today]: { date: today, input: 100, output: 10, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 1, apiCost: 0, sessions: [{ id: 'session-fund', title: 'fund', input: 100, output: 10, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 1, apiCost: 0, byProviderModel: { 'antigravity:gemini-2.5-pro': { input: 100, output: 10, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 1, apiCost: 0 } } }] } },
}));
const envFund = { ...env, DSH_HOME: homeFund, DSH_BUDGET_OFFICER_OFFLINE: '1' };
const fundState = createConfigState({ fundingPlans: [{ name: 'Gemini', price: 20, currency: 'USD', startAt: today, endAt: today, refreshDays: 1, shared: true, windowUsedPct: { [today]: 50 }, providerPrefixes: ['antigravity'], modelPrefixes: ['gemini'] }] }, envFund);
const overviewFund = await createDashboardActions({ state: fundState, envProvider: () => envFund }).overview();
const fundUsage = overviewFund.usage && overviewFund.usage.usage ? overviewFund.usage.usage : {};
const fundDayRow = (fundUsage.daily || []).find((row) => row.day === today) || {};
check('cost-meter adapter exposes daily funding amortization fields', fundUsage.funding && fundUsage.funding.configured === true && Math.abs(fundUsage.funding.totalAllocationCny - 144) < 1e-9 && Math.abs(fundUsage.funding.totalSelfAmortizedCny - 72) < 1e-9 && Math.abs(fundUsage.funding.totalScheduledCny - 72) < 1e-9 && Math.abs((fundDayRow.amortizedSelfCny || 0) - 72) < 1e-9 && Math.abs((fundDayRow.amortizedScheduledCny || 0) - 72) < 1e-9 && Math.abs((fundDayRow.amortizedModels[0] || {}).costCny - 72) < 1e-9 && Math.abs((fundDayRow.scheduledBlocks[0] || {}).costCny - 72) < 1e-9, JSON.stringify({ funding: fundUsage.funding }));
const shiftDay = (n) => new Date(Date.parse(today + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const homeRot = path.join(root, 'home-rot');
const rotDir = path.join(homeRot, 'storages', 'cost-meter');
fs.mkdirSync(rotDir, { recursive: true });
fs.writeFileSync(path.join(rotDir, 'ledger.json'), JSON.stringify({ version: 1, config: {}, days: { [today]: { date: today, input: 100, output: 10, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 1, apiCost: 0, byProviderModel: { 'antigravity:gemini-2.5-pro': { input: 100, output: 10, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 1, apiCost: 0 } } } } }));
const envRot = { ...env, DSH_HOME: homeRot, DSH_BUDGET_OFFICER_OFFLINE: '1' };
const rotState = createConfigState({ fundingPlans: [{ name: 'Rot', price: 30, currency: 'CNY', startAt: shiftDay(-2), endAt: today, refreshDays: 1, providerPrefixes: ['antigravity'], modelPrefixes: ['gemini'] }] }, envRot);
const overviewRot = await createDashboardActions({ state: rotState, envProvider: () => envRot }).overview();
const rotRows = (overviewRot.usage && overviewRot.usage.usage && overviewRot.usage.usage.daily) || [];
const rotPrev = rotRows.find((row) => row.day === shiftDay(-1)) || {};
check('zero-call rotation day keeps scheduled recognition block in daily series', rotRows.some((row) => row.day === shiftDay(-1)) && (rotPrev.cost || 0) === 0 && Array.isArray(rotPrev.scheduledBlocks) && rotPrev.scheduledBlocks.length === 1 && Math.abs((rotPrev.scheduledBlocks[0] || {}).costCny - 10) < 1e-9 && Math.abs((rotPrev.amortizedScheduledCny || 0) - 10) < 1e-9);
check('daily rows carry per-model cost for DNA bars', Array.isArray(fundDayRow.models) && fundDayRow.models.length === 1 && fundDayRow.models[0].model === 'gemini-2.5-pro' && Math.abs((fundDayRow.models[0].costCny || 0) - 7.2) < 1e-9 && Math.abs((fundDayRow.models[0].apiCostCny || 0) - 0) < 1e-9);
// Manual probe (探测标定) fixtures: offline fake command outputs only.
const agPayload = (weekly, fiveHour = 0.9) => ({ status: 'SUCCESS', command: { data: { groups: [{ name: 'Gemini', buckets: [{ id: '5h', window: '5h', remaining_fraction: fiveHour, reset_time: '2026-12-22T05:00:00Z' }, { id: 'weekly', window: 'weekly', remaining_fraction: weekly, reset_time: '2026-12-29T00:00:00Z' }] }] } } });
const agBefore = agPayload(0.8);
const agAfter = agPayload(0.76);
const qwPayload = (usedPct) => ({ individual: { status: 'active', monthlyCredits: { usedPct, remainingPct: 100 - usedPct, resetTime: '2026-12-31T00:00:00Z' } } });
function makeFakeCli(opts = {}) {
  const log = []; let snap = 0; let sent = 0;
  const run = async (command, args) => {
    log.push({ command, args: args.slice() });
    if (opts.missing) return { ok: false, missing: true, timedOut: false, code: null, stdout: '', stderr: 'not found' };
    if (opts.auth) return { ok: false, missing: false, timedOut: false, code: 1, stdout: '', stderr: '401 unauthorized' };
    if (args[0] === '--version') return { ok: true, missing: false, timedOut: false, code: 0, stdout: command + ' 1.2.3\n', stderr: '' };
    if (args[0] === 'usage' || args[0] === 'subscription') {
      if (opts.snapFail) return { ok: false, missing: false, timedOut: false, code: 1, stdout: '', stderr: 'usage failed' };
      snap += 1;
      const fallback = command === 'qianwen' ? (snap === 1 ? qwPayload(50) : qwPayload(55)) : (snap === 1 ? agBefore : agAfter);
      return { ok: true, missing: false, timedOut: false, code: 0, stdout: JSON.stringify(opts.snapshots ? opts.snapshots[Math.min(snap - 1, opts.snapshots.length - 1)] : fallback), stderr: '' };
    }
    sent += 1;
    if (opts.sendTimeout) return { ok: false, missing: false, timedOut: true, code: null, stdout: '', stderr: '' };
    if (opts.sendFail) return { ok: false, missing: false, timedOut: false, code: 1, stdout: '', stderr: 'boom' };
    return { ok: true, missing: false, timedOut: false, code: 0, stdout: JSON.stringify(opts.usage || { model: 'gemini-2.5-pro', usage: { input_tokens: 1000, output_tokens: 20 } }), stderr: '' };
  };
  return { run, log, sent: () => sent };
}
const agPlan = { name: 'Antigravity 7d', price: 20, currency: 'USD', startAt: '2026-12-01', refreshDays: 7, providerPrefixes: ['antigravity'], modelPrefixes: ['gemini'] };
const qwPlan = { name: 'Qianwen 30d', price: 50, currency: 'CNY', startAt: '2026-12-01', refreshDays: 30, providerPrefixes: ['qianwen-token-plan'], modelPrefixes: ['deepseek'] };
const fastSleep = async () => {};
const agCli = makeFakeCli();
const agResult = await runProbe({ config: {}, plan: agPlan, runCommand: agCli.run, sleep: fastSleep, priceOf: async () => 2 });
check('probe agy 7d bucket calibrates window value from usage cost', agResult.ok === true && agResult.provider === 'antigravity' && agResult.bucket === '7d' && Math.abs(agResult.deltaUsed - 0.04) < 1e-9 && agResult.costSource === 'usage' && Math.abs(agResult.windowValueCny - 50) < 1e-9 && agResult.quotaTotal === 100 && Math.abs(agResult.quotaValueCny - 0.5) < 1e-9 && agCli.sent() === 1 && agCli.log.some((c) => c.args[0] === 'usage' && c.args[1] === '--json') && agCli.log.some((c) => c.args[0] === '--print' && c.args.includes('--output-format') && c.args.includes('--model') && c.args.includes('gemini-4-neon-low') && !c.args.includes('--max-output-tokens')), JSON.stringify(agResult));
const qwCli = makeFakeCli({ usage: { model: 'qwen-max', usage: { input_tokens: 500, output_tokens: 10 } } });
const qwResult = await runProbe({ config: {}, plan: qwPlan, runCommand: qwCli.run, sleep: fastSleep, priceOf: async () => 4 });
check('probe qianwen 30d bucket uses subscription status and chat create', qwResult.ok === true && qwResult.provider === 'qianwen' && qwResult.bucket === '30d' && Math.abs(qwResult.deltaUsed - 0.05) < 1e-9 && Math.abs(qwResult.windowValueCny - 80) < 1e-9 && Math.abs(qwResult.quotaValueCny - 0.8) < 1e-9 && qwCli.log.some((c) => c.args.join(' ') === 'subscription status --format json') && qwCli.log.some((c) => c.args[0] === 'chat' && c.args[1] === 'create' && c.args.includes('--format') && !c.args.includes('--message')), JSON.stringify(qwResult));
const promptDetailUsage = parseProbeUsage(JSON.stringify({ usage: { prompt_tokens: 1500, completion_tokens: 200, prompt_tokens_details: { cached_tokens: 1000 } } }));
check('probe usage parses nested cached tokens and avoids prompt_tokens double count', promptDetailUsage && promptDetailUsage.tokens.inputTokens === 500 && promptDetailUsage.tokens.cacheReadTokens === 1000 && promptDetailUsage.tokens.outputTokens === 200, JSON.stringify(promptDetailUsage));
const anthropicUsage = parseProbeUsage(JSON.stringify({ usage: { input_tokens: 1500, output_tokens: 200, cache_read_input_tokens: 1000 } }));
check('probe usage keeps explicit input_tokens uncached alongside cache_read_input_tokens', anthropicUsage && anthropicUsage.tokens.inputTokens === 1500 && anthropicUsage.tokens.cacheReadTokens === 1000 && anthropicUsage.tokens.outputTokens === 200, JSON.stringify(anthropicUsage));
const responsesDetailUsage = parseProbeUsage(JSON.stringify({ usage: { input_tokens: 1500, output_tokens: 200, input_tokens_details: { cached_tokens: 1000 } } }));
check('probe usage de-duplicates nested input_tokens_details cached tokens', responsesDetailUsage && responsesDetailUsage.tokens.inputTokens === 500 && responsesDetailUsage.tokens.cacheReadTokens === 1000 && responsesDetailUsage.tokens.outputTokens === 200, JSON.stringify(responsesDetailUsage));
check('probe qianwen bucket without resetTime is rejected', parseProbeBuckets(JSON.stringify({ individual: { monthlyCredits: { usedPct: 10 } } })).length === 0);
check('probe parsers accept real agy nested groups and legacy normalized buckets', parseProbeBuckets(JSON.stringify(agBefore)).some((b) => b.name === '7d' && Math.abs(b.remainingFraction - 0.8) < 1e-9) && parseProbeBuckets(JSON.stringify({ buckets: [{ name: '30d', remainingFraction: 0.5, resetTime: 'R' }] }))[0].name === '30d');
const missingResult = await runProbe({ config: {}, plan: agPlan, runCommand: makeFakeCli({ missing: true }).run, sleep: fastSleep, priceOf: async () => 2 });
check('probe rejects missing CLI with readable hint', missingResult.ok === false && missingResult.code === 'cli-missing' && /agy/.test(missingResult.message));
const timeoutCli = makeFakeCli({ sendTimeout: true });
const timeoutResult = await runProbe({ config: {}, plan: agPlan, runCommand: timeoutCli.run, sleep: fastSleep, priceOf: async () => 2 });
check('probe timeout is rejected and never retried', timeoutResult.ok === false && timeoutResult.code === 'timeout' && timeoutCli.sent() === 1);
const authResult = await runProbe({ config: {}, plan: agPlan, runCommand: makeFakeCli({ auth: true }).run, sleep: fastSleep, priceOf: async () => 2 });
check('probe rejects auth failure', authResult.ok === false && authResult.code === 'auth-required');
const noChangeBefore = { buckets: [{ name: '7d', remainingFraction: 0.8, resetTime: 'R' }] };
const noChangeResult = await runProbe({ config: {}, plan: agPlan, runCommand: makeFakeCli({ snapshots: [noChangeBefore, { buckets: [{ name: '7d', remainingFraction: 0.8 - 1e-12, resetTime: 'R' }] }] }).run, sleep: fastSleep, priceOf: async () => 2 });
check('probe rejects delta at or below noise floor', noChangeResult.ok === false && noChangeResult.code === 'no-change');
const implausibleResult = await runProbe({ config: {}, plan: agPlan, runCommand: makeFakeCli({ snapshots: [noChangeBefore, { buckets: [{ name: '7d', remainingFraction: 0.7, resetTime: 'R' }] }] }).run, sleep: fastSleep, priceOf: async () => 2 });
check('probe rejects window value below current window allocation', implausibleResult.ok === false && implausibleResult.code === 'implausible-calibration');
const outlierPlan = { ...agPlan, quotaTotal: 100, quotaValueCny: 0.5 };
const outlierResult = await runProbe({ config: {}, plan: outlierPlan, runCommand: makeFakeCli().run, sleep: fastSleep, priceOf: async () => 20 });
check('probe rejects calibration outlier against existing valid calibration', outlierResult.ok === false && outlierResult.code === 'calibration-outlier');
const tinyDeltaResult = await runProbe({ config: {}, plan: agPlan, runCommand: makeFakeCli({ snapshots: [noChangeBefore, { buckets: [{ name: '7d', remainingFraction: 0.7999998, resetTime: 'R' }] }] }).run, sleep: fastSleep, priceOf: async () => 2 });
check('probe accepts tiny high-precision quota delta above lowered noise floor', tinyDeltaResult.ok === true && Math.abs(tinyDeltaResult.deltaUsed - 2e-7) < 1e-12 && Math.abs(tinyDeltaResult.windowValueCny - 1e7) < 1e-3);
const resetResult = await runProbe({ config: {}, plan: agPlan, runCommand: makeFakeCli({ snapshots: [noChangeBefore, { buckets: [{ name: '7d', remainingFraction: 0.7, resetTime: 'R2' }] }] }).run, sleep: fastSleep, priceOf: async () => 2 });
check('probe rejects a changed resetTime (bucket rolled over)', resetResult.ok === false && resetResult.code === 'reset-changed');
const wrongBucketResult = await runProbe({ config: {}, plan: agPlan, runCommand: makeFakeCli({ snapshots: [{ buckets: [{ name: '5h', remainingFraction: 0.8, resetTime: 'R' }] }, { buckets: [{ name: '5h', remainingFraction: 0.7, resetTime: 'R' }] }] }).run, sleep: fastSleep, priceOf: async () => 2 });
check('probe rejects when no bucket matches refresh days', wrongBucketResult.ok === false && wrongBucketResult.code === 'no-matching-bucket');
const noCostResult = await runProbe({ config: {}, plan: agPlan, runCommand: makeFakeCli().run, sleep: fastSleep });
check('probe rejects when cost cannot be computed', noCostResult.ok === false && noCostResult.code === 'cost-unavailable');
let ledgerSeq = 0; const ledgers = [10, 40];
const unconfirmedResult = await runProbe({ config: {}, plan: agPlan, runCommand: makeFakeCli().run, sleep: fastSleep, priceOf: async () => 2, ledgerSnapshot: async () => ledgers[ledgerSeq++] });
check('probe rejects conflicting usage cost and ledger delta', unconfirmedResult.ok === false && unconfirmedResult.code === 'cost-unconfirmed');
let zeroLedgerSeq = 0; const zeroLedgers = [10, 10];
const zeroLedgerResult = await runProbe({ config: {}, plan: agPlan, runCommand: makeFakeCli().run, sleep: fastSleep, priceOf: async () => 2, ledgerSnapshot: async () => zeroLedgers[zeroLedgerSeq++] });
check('probe ignores zero ledger delta instead of rejecting usage cost', zeroLedgerResult.ok === true && zeroLedgerResult.costSource === 'usage' && Math.abs(zeroLedgerResult.windowValueCny - 50) < 1e-9);
const cfgProbe = createConfigState({}, { ...env, DSH_HOME: path.join(root, 'home-probecfg') });
const probeSetBad = cfgProbe.set('probe', { noiseFloor: 2 });
const probeSetUnknown = cfgProbe.set('probe', { nope: 1 });
const probeSetGood = cfgProbe.set('probe', { noiseFloor: 0.02, dailyLimit: 5, antigravityCli: 'fake-agy' });
check('probe config rejects invalid values and merges valid overrides', probeSetBad.ok === false && probeSetUnknown.ok === false && probeSetGood.ok === true && cfgProbe.config.probe.noiseFloor === 0.02 && cfgProbe.config.probe.dailyLimit === 5 && cfgProbe.config.probe.antigravityCli === 'fake-agy' && cfgProbe.config.probe.timeoutMs === DEFAULTS.probe.timeoutMs);
const cfgCli = makeFakeCli();
const cfgProbeRun = await runProbe({ config: cfgProbe.config, plan: agPlan, runCommand: cfgCli.run, sleep: fastSleep, priceOf: async () => 2 });
check('changing probe config changes CLI command used by runner', cfgProbeRun.ok === true && cfgCli.log[0].command === 'fake-agy');
const cfgHalf = createConfigState({ fundingPlans: [{ name: 'Half', price: 10, currency: 'CNY', startAt: '2026-12-01', quotaTotal: 100 }] }, { DSH_HOME: path.join(root, 'home-halfcfg') });
const halfSet = cfgHalf.set('fundingPlans', [{ name: 'Half', price: 10, currency: 'CNY', startAt: '2026-12-01', quotaValueCny: 0.5 }]);
check('half-filled calibration is rejected by config validation', cfgHalf.config.fundingPlans.length === 0 && halfSet.ok === false && /quotaTotal and quotaValueCny/.test(halfSet.error));
const homeProbe = path.join(root, 'home-probe');
const envProbe = { ...env, DSH_HOME: homeProbe, DSH_BUDGET_OFFICER_OFFLINE: '1' };
const basePlan = { name: 'Antigravity 7d', price: 20, currency: 'USD', startAt: '2026-12-01', endAt: '2026-12-30', refreshDays: 7, providerPrefixes: ['antigravity'], modelPrefixes: ['gemini'] };
const probeState = createConfigState({ fundingPlans: [basePlan], probe: { refreshWaitMs: 0, dailyLimit: 10 } }, envProbe);
const probeDays = [{ day: '2026-12-16', models: [{ provider: 'antigravity', model: 'gemini-2.5-pro', costCny: 50 }] }];
const beforeProbeFunding = computeFundingAmortization({ plans: probeState.config.fundingPlans, days: probeDays, cnyPerUsd: 7.2, today: '2026-12-20' });
const probeCli = makeFakeCli();
const probeActions = createDashboardActions({ state: probeState, envProvider: () => envProbe, probeOptions: { runCommand: probeCli.run, sleep: fastSleep, priceOf: async () => 6.72, ledgerSnapshot: async () => null } });
const firstProbe = await probeActions.probe({ planName: 'Antigravity 7d' });
const afterPlans = probeState.config.fundingPlans;
const afterProbeFunding = computeFundingAmortization({ plans: afterPlans, days: probeDays, cnyPerUsd: 7.2, today: '2026-12-20' });
check('route probe success persists calibration and changes amortization output', firstProbe.ok === true && afterPlans.length === 1 && afterPlans[0].quotaTotal === 100 && Math.abs(afterPlans[0].quotaValueCny - 1.68) < 1e-9 && beforeProbeFunding.totalAssumedCny === 0 && beforeProbeFunding.totalSelfAmortizedCny === 0 && afterProbeFunding.totalAssumedCny === 0 && Math.abs(afterProbeFunding.totalSelfAmortizedCny - 10) < 1e-9 && afterProbeFunding.days['2026-12-16'].assumedModels.length === 0, JSON.stringify({ firstProbe, afterPlans, before: beforeProbeFunding.totalSelfAmortizedCny, after: afterProbeFunding.totalSelfAmortizedCny }));
const persistedProbe = JSON.parse(fs.readFileSync(path.join(homeProbe, 'budget-officer', 'config.json'), 'utf8'));
check('probe writes calibration through fundingPlans persistence', persistedProbe.fundingPlans && persistedProbe.fundingPlans[0].quotaTotal === 100 && Math.abs(persistedProbe.fundingPlans[0].quotaValueCny - 1.68) < 1e-9);
check('probe history records attempts without prompt or credentials', Array.isArray(firstProbe.history) && firstProbe.history.length === 1 && firstProbe.history[0].ok === true && firstProbe.history[0].planName === 'Antigravity 7d' && !JSON.stringify(firstProbe.history).includes('minimalPrompt') && !JSON.stringify(firstProbe.history).includes('Reply with OK'));
const slowCli = makeFakeCli();
const slowActions = createDashboardActions({ state: probeState, envProvider: () => envProbe, probeOptions: { runCommand: async (c, a, o) => { await new Promise((r) => setTimeout(r, 5)); return slowCli.run(c, a, o); }, sleep: fastSleep, priceOf: async () => 6.72, ledgerSnapshot: async () => null } });
const pendingProbe = slowActions.probe({ planName: 'Antigravity 7d' });
const busyProbe = await slowActions.probe({ planName: 'Antigravity 7d' });
const pendingProbeResult = await pendingProbe;
check('probe is single-flight and rejects concurrent calls', busyProbe.ok === false && busyProbe.code === 'probe-busy' && pendingProbeResult.ok === true);
const homeProbe2 = path.join(root, 'home-probe2');
const envProbe2 = { ...env, DSH_HOME: homeProbe2, DSH_BUDGET_OFFICER_OFFLINE: '1' };
const probeState2 = createConfigState({ fundingPlans: [basePlan] }, envProbe2);
const missingActions = createDashboardActions({ state: probeState2, envProvider: () => envProbe2, probeOptions: { runCommand: makeFakeCli({ missing: true }).run, sleep: fastSleep, priceOf: async () => 6.72 } });
const missingOutcome = await missingActions.probe({ planName: 'Antigravity 7d' });
const overviewAfterMissing = await missingActions.overview();
check('missing third-party CLI fails safely without corrupting plans or overview', missingOutcome.ok === false && missingOutcome.code === 'cli-missing' && probeState2.config.fundingPlans.length === 1 && probeState2.config.fundingPlans[0].quotaTotal === null && overviewAfterMissing.ok === true && Array.isArray(overviewAfterMissing.probeHistory) && overviewAfterMissing.probeHistory.length === 1);
const homeProbe3 = path.join(root, 'home-probe3');
const envProbe3 = { ...env, DSH_HOME: homeProbe3, DSH_BUDGET_OFFICER_OFFLINE: '1' };
const probeState3 = createConfigState({ fundingPlans: [basePlan], probe: { refreshWaitMs: 0, dailyLimit: 1 } }, envProbe3);
const missingActions3 = createDashboardActions({ state: probeState3, envProvider: () => envProbe3, probeOptions: { runCommand: makeFakeCli({ missing: true }).run, sleep: fastSleep, priceOf: async () => 6.72 } });
const missingAgain1 = await missingActions3.probe({ planName: 'Antigravity 7d' });
const missingAgain2 = await missingActions3.probe({ planName: 'Antigravity 7d' });
const persistedProbeHistory = JSON.parse(fs.readFileSync(path.join(homeProbe3, 'budget-officer', 'probe-history.json'), 'utf8'));
check('unsent probe failures persist without consuming daily limit', missingAgain1.code === 'cli-missing' && missingAgain2.code === 'cli-missing' && Array.isArray(persistedProbeHistory) && persistedProbeHistory.length === 2 && persistedProbeHistory.every((item) => item.sent === false && typeof item.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.day)), JSON.stringify(persistedProbeHistory));
const agParsed = parseProbeBuckets(JSON.stringify(agBefore));
check('probe helpers match buckets and providers', resolveProbeProvider(agPlan) === 'antigravity' && resolveProbeProvider(qwPlan) === 'qianwen' && agParsed.length === 2 && (pickProbeBucket(agParsed, 7, 1) || {}).name === '7d' && pickProbeBucket(agParsed, 30, 1) === null);
// Family color allocation and DNA legend consistency.
let clientExports = null;
const fakeReact = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
  useState: (initial) => [initial, () => {}],
};
globalThis.window = { __ModuleLoader__: { load: (spec) => { clientExports = spec.factory((name) => (name === 'react' ? fakeReact : {})); } } };
await import(new URL('../client.js', import.meta.url).href);
const internals = clientExports && clientExports.__internals;
check('client exports color internals', Boolean(internals && typeof internals.buildModelColorMap === 'function' && typeof internals.DailyCostChart === 'function'));
internals.setDisplayConfig({ displayCurrency: 'USD', cnyPerUsd: 7.2 });
const usdText = internals.money(72, 'CNY');
internals.setDisplayConfig({ displayCurrency: 'CNY', cnyPerUsd: 7.2 });
check('displayCurrency config changes rendered money currency', usdText === '$10.00' && internals.money(72, 'CNY') === '¥72.00', JSON.stringify({ usdText, cnyText: internals.money(72, 'CNY') }));
internals.setDisplayConfig({ displayCurrency: 'USD', cnyPerUsd: 7.2 });
const usdChartJson = JSON.stringify(internals.DailyCostChart({ daily: [{ day: '2026-12-20', cost: 10, models: [{ model: 'deepseek-flash', costCny: 10 }] }], t: (key) => internals.zh[key] || key }));
internals.setDisplayConfig({ displayCurrency: 'CNY', cnyPerUsd: 7.2 });
check('chart header follows displayCurrency instead of hardcoding CNY', usdChartJson.includes('费用 (USD)'));
const familyLabels = ['deepseek-v4.1-flash-1214', 'deepseek-flash', 'deepseek-v4-pro', 'gemini-2.5-pro', 'claude-sonnet-4'];
const familyColors = internals.buildModelColorMap(familyLabels);
const hueOf = (color) => { const m = /^hsl\(([^ ]+)/.exec(String(color || '')); return m ? Number(m[1]) : NaN; };
const satOf = (color) => { const m = /^hsl\([^ ]+ ([0-9.]+)%/.exec(String(color || '')); return m ? Number(m[1]) : NaN; };
const lightOf = (color) => { const m = /^hsl\([^ ]+ [0-9.]+% ([0-9.]+)%/.exec(String(color || '')); return m ? Number(m[1]) : NaN; };
const deepseekHues = ['deepseek-v4.1-flash-1214', 'deepseek-flash', 'deepseek-v4-pro'].map((label) => hueOf(familyColors.get(label)));
const deepseekKeys = ['deepseek-v4.1-flash-1214', 'deepseek-flash', 'deepseek-v4-pro'];
check('same-family variants share hue and saturation, differ only by lightness ladder', new Set(deepseekHues).size === 1 && Number.isFinite(deepseekHues[0]) && new Set(deepseekKeys.map((label) => satOf(familyColors.get(label)))).size === 1 && new Set(deepseekKeys.map((label) => lightOf(familyColors.get(label)))).size === 3 && new Set(deepseekKeys.map((label) => familyColors.get(label))).size === 3, JSON.stringify([...familyColors]));
check('different families get distinct hues', hueOf(familyColors.get('gemini-2.5-pro')) !== deepseekHues[0] && hueOf(familyColors.get('claude-sonnet-4')) !== deepseekHues[0] && hueOf(familyColors.get('gemini-2.5-pro')) !== hueOf(familyColors.get('claude-sonnet-4')));
const reversedColors = internals.buildModelColorMap([...familyLabels].reverse());
check('model colors stay stable regardless of input order', familyLabels.every((label) => familyColors.get(label) === reversedColors.get(label)));
const chartDaily = [
  { day: '2026-12-20', cost: 10, models: [{ model: 'deepseek-v4.1-flash-1214', costCny: 4 }, { model: 'deepseek-flash', costCny: 3 }, { model: 'gemini-2.5-pro', costCny: 3 }] },
  { day: '2026-12-21', cost: 8, models: [{ model: 'deepseek-v4-pro', costCny: 2 }, { model: 'deepseek-v4.1-flash-1214', costCny: 6 }] },
];
const chartTree = internals.DailyCostChart({ daily: chartDaily, t: (key) => key });
const nodes = [];
const walkTree = (node) => {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach(walkTree); return; }
  if (node.props) nodes.push(node);
  (node.children || []).forEach(walkTree);
};
walkTree(chartTree);
const legendItems = nodes.filter((n) => String((n.props || {}).className || '').includes('bo-dna-legend-item'));
const legendColors = new Map(legendItems.map((item) => {
  const swatch = (item.children || []).find((child) => child && child.props && String(child.props.className || '').includes('bo-dna-swatch'));
  const label = (item.children || []).find((child) => typeof child === 'string');
  return [label, swatch && swatch.props.style && swatch.props.style.background];
}));
const segments = nodes.filter((n) => String((n.props || {}).className || '').includes('bo-dna-seg'));
const segmentMatchesLegend = segments.length > 0 && segments.every((seg) => {
  const title = String((seg.props || {}).title || '');
  const label = [...legendColors.keys()].find((candidate) => title.includes(' · ' + candidate + ' '));
  return Boolean(label) && seg.props.style.background === legendColors.get(label);
});
const dayOrder = new Map();
for (const seg of segments) {
  const title = String((seg.props || {}).title || '');
  const day = title.split(' · ')[0];
  const label = [...legendColors.keys()].find((candidate) => title.includes(' · ' + candidate + ' '));
  if (!dayOrder.has(day)) dayOrder.set(day, []);
  dayOrder.get(day).push(label);
}
const expectedOrder = (present) => [...legendColors.keys()].filter((label) => present.includes(label));
const day1 = dayOrder.get('2026-12-20') || [];
const day2 = dayOrder.get('2026-12-21') || [];
check('DNA segment vertical order follows legend order top-down', JSON.stringify(day1) === JSON.stringify(expectedOrder(['deepseek-v4.1-flash-1214', 'deepseek-flash', 'gemini-2.5-pro'])) && JSON.stringify(day2) === JSON.stringify(expectedOrder(['deepseek-v4-pro', 'deepseek-v4.1-flash-1214'])), JSON.stringify({ day1, day2, legend: [...legendColors.keys()] }));
check('DNA segments and legend share the same model colors across days', segmentMatchesLegend && legendColors.size === 4 && legendColors.get('deepseek-v4.1-flash-1214') === internals.buildModelColorMap(['deepseek-v4.1-flash-1214', 'deepseek-flash', 'deepseek-v4-pro', 'gemini-2.5-pro']).get('deepseek-v4.1-flash-1214'));
const legendLabels = [...legendColors.keys()];
const legendFamilies = legendLabels.map((label) => internals.modelFamilyOf({ model: label }));
const familyRuns = legendFamilies.filter((family, index) => index === 0 || family !== legendFamilies[index - 1]);
const amortDaily = [{ day: '2026-12-07', cost: 150, models: [{ model: 'gemini-2.5-pro', costCny: 100 }, { model: 'deepseek-flash', costCny: 50 }], amortizedModels: [{ provider: 'antigravity', model: 'gemini-2.5-pro', costCny: 10, panelCostCny: 100, assumed: true }, { provider: 'deepseek', model: 'deepseek-flash', costCny: 50, panelCostCny: 50 }], scheduledBlocks: [{ planName: 'Google AI Pro', costCny: 5, kind: 'scheduled' }], amortizedSelfCny: 60, amortizedScheduledCny: 5, amortizedTotalCny: 65, assumedModels: [{ provider: 'antigravity', model: 'gemini-2.5-pro', costCny: 12, assumed: true }], assumedSelfCny: 12 }];
const originalUseState = fakeReact.useState;
fakeReact.useState = (initial) => initial === 'ledger' ? ['amortized', () => {}] : [initial, () => {}];
const amortTree = internals.DailyCostChart({ daily: amortDaily, t: (key) => internals.zh[key] || key });
const amortJson = JSON.stringify(amortTree);
check('DNA amortization caliber renders discounted, pass-through, assumed self-use and scheduled blocks', amortJson.includes('bo-dna-seg virtual') && amortJson.includes('repeating-linear-gradient') && amortJson.includes('已按期核销 · Google AI Pro') && amortJson.includes('假设自用 · gemini-2.5-pro') && amortJson.includes('核销口径') && !amortJson.includes('现金封顶') && !amortJson.includes('cash-cap') && amortJson.includes('flexGrow":"10"') && amortJson.includes('flexGrow":"50"') && amortJson.includes('flexGrow":"5"') && amortJson.includes('flexGrow":"12"'));
check('DNA amortization legend and tooltip expose scheduled and assumed blocks', amortJson.includes('已按期核销（含他人使用与未用完额度）') && amortJson.includes('假设自用（未标定） ¥12.00'));
const shortChartDaily = [
  { day: '2026-12-21', amortizedModels: [], scheduledBlocks: [{ planName: 'P', costCny: 29.76 }], amortizedSelfCny: 0, amortizedScheduledCny: 29.76, amortizedTotalCny: 29.76 },
  { day: '2026-12-22', amortizedModels: [{ model: 'deepseek-flash', costCny: 0.05 }, { model: 'deepseek-v4.1-flash-1214', costCny: 1.32 }, { model: 'gemini-4-neon', costCny: 0.26 }], amortizedSelfCny: 1.64, amortizedScheduledCny: 0, amortizedTotalCny: 1.64 },
];
const shortTree = internals.DailyCostChart({ daily: shortChartDaily, t: (key) => internals.zh[key] || key });
const shortNodes = [];
const walkShort = (node) => { if (!node || typeof node !== 'object') return; if (Array.isArray(node)) { node.forEach(walkShort); return; } if (node.props) shortNodes.push(node); (node.children || []).forEach(walkShort); };
walkShort(shortTree);
const shortSegs = shortNodes.filter((n) => String((n.props || {}).className || '').includes('bo-dna-seg') && String((n.props || {}).title || '').startsWith('2026-12-22'));
check('short DNA bars shrink segment min-height instead of clipping the last model', shortSegs.length === 3 && shortSegs.every((n) => n.props.style && n.props.style.minHeight === '3px'), JSON.stringify(shortSegs.map((n) => n.props.style)));
fakeReact.useState = (initial) => initial === 'ledger' ? ['amortized', () => {}] : (initial === true ? [false, () => {}] : [initial, () => {}]);
const hiddenAmortTree = internals.DailyCostChart({ daily: amortDaily, t: (key) => internals.zh[key] || key });
const hiddenAmortJson = JSON.stringify(hiddenAmortTree);
check('hiding recognition blocks hides assumed and scheduled blocks but keeps real self-use', !hiddenAmortJson.includes('bo-dna-seg virtual') && !hiddenAmortJson.includes('假设自用 · gemini-2.5-pro') && hiddenAmortJson.includes('显示核销块') && hiddenAmortJson.includes('gemini-2.5-pro') && hiddenAmortJson.includes('flexGrow":"10"') && hiddenAmortJson.includes('flexGrow":"50"') && !hiddenAmortJson.includes('flexGrow":"5"') && !hiddenAmortJson.includes('flexGrow":"12"'));
fakeReact.useState = originalUseState;
// Synthetic DNA legend click-to-toggle fixtures (all data uses example-* names).
const dnaCollect = (tree) => { const out = []; const walk = (node) => { if (!node || typeof node !== 'object') return; if (Array.isArray(node)) { node.forEach(walk); return; } if (node.props) out.push(node); (node.children || []).forEach(walk); }; walk(tree); return out; };
const dnaLegendText = (item) => { const label = (item.children || []).find((child) => typeof child === 'string'); return label === undefined ? '' : label; };
const dnaChartState = { view: 'dna', caliber: 'ledger', hidden: [] };
const renderDnaChart = (daily) => {
  fakeReact.useState = (initial) => {
    if (initial === 'dna') return [dnaChartState.view, (updater) => { dnaChartState.view = typeof updater === 'function' ? updater(dnaChartState.view) : updater; }];
    if (initial === 'ledger') return [dnaChartState.caliber, (updater) => { dnaChartState.caliber = typeof updater === 'function' ? updater(dnaChartState.caliber) : updater; }];
    if (Array.isArray(initial)) return [dnaChartState.hidden, (updater) => { dnaChartState.hidden = typeof updater === 'function' ? updater(dnaChartState.hidden) : updater; }];
    return [initial, () => {}];
  };
  return internals.DailyCostChart({ daily, t: (key) => internals.zh[key] || key });
};
const dnaLegendItems = (nodes) => nodes.filter((n) => String((n.props || {}).className || '').includes('bo-dna-legend-item'));
const dnaSegNodes = (nodes) => nodes.filter((n) => String((n.props || {}).className || '').includes('bo-dna-seg'));
const dnaCols = (nodes) => nodes.filter((n) => String((n.props || {}).className || '').includes('bo-dna-col'));
const dnaYAxisTop = (nodes) => { const axis = nodes.find((n) => String((n.props || {}).className || '') === 'bo-cost-yaxis'); const first = axis && (axis.children || [])[0]; return first && (first.children || [])[0]; };
const dnaFindButton = (nodes, key) => nodes.find((n) => n.type === 'button' && (n.children || []).some((child) => child === (internals.zh[key] || key)));
const dnaClickLegend = (nodes, label) => { const item = dnaLegendItems(nodes).find((entry) => dnaLegendText(entry) === label); if (item && typeof (item.props || {}).onClick === 'function') item.props.onClick(); return item; };
const dnaDaily = [
  { day: '2026-12-20', cost: 30, models: [{ model: 'example-model-a', costCny: 10 }, { model: 'example-model-b', costCny: 20 }] },
  { day: '2026-12-21', cost: 25, models: [{ model: 'example-model-a', costCny: 5 }, { model: 'example-model-c', costCny: 20 }] },
];
dnaChartState.view = 'dna'; dnaChartState.caliber = 'ledger'; dnaChartState.hidden = [];
const dnaInitialNodes = dnaCollect(renderDnaChart(dnaDaily));
const dnaInitialLegend = dnaLegendItems(dnaInitialNodes);
const dnaInitialSegs = dnaSegNodes(dnaInitialNodes);
const dnaInitialClickable = dnaInitialLegend.length === 3 && dnaInitialLegend.every((item) => typeof (item.props || {}).onClick === 'function' && !String((item.props || {}).className || '').includes('is-hidden'));
check('DNA legend items are clickable and default to all models visible', dnaInitialClickable && dnaInitialLegend.every((item) => item.props['aria-pressed'] === 'true') && dnaInitialSegs.length === 4 && ['example-model-a', 'example-model-b', 'example-model-c'].every((label) => dnaInitialSegs.some((seg) => String((seg.props || {}).title || '').includes(' · ' + label + ' '))), JSON.stringify({ legend: dnaInitialLegend.map((item) => ({ text: dnaLegendText(item), props: item.props })), segs: dnaInitialSegs.map((seg) => seg.props.title) }));
dnaClickLegend(dnaInitialNodes, 'example-model-b');
const dnaHiddenNodes = dnaCollect(renderDnaChart(dnaDaily));
const dnaHiddenSegs = dnaSegNodes(dnaHiddenNodes);
const dnaHiddenTitles = dnaHiddenSegs.map((seg) => String(seg.props.title || ''));
const dnaHiddenLegendB = dnaLegendItems(dnaHiddenNodes).find((item) => dnaLegendText(item) === 'example-model-b');
const dnaHiddenCols = dnaCols(dnaHiddenNodes);
const dnaHiddenCol1 = dnaHiddenCols.find((col) => String(col.props.title || '').startsWith('2026-12-20')) || { props: {} };
const dnaHiddenCol2 = dnaHiddenCols.find((col) => String(col.props.title || '').startsWith('2026-12-21')) || { props: {} };
check('clicking a DNA legend item hides that model segment and keeps other models', JSON.stringify(dnaChartState.hidden) === JSON.stringify(['example-model-b']) && dnaHiddenSegs.length === 3 && dnaHiddenTitles.every((title) => !title.includes(' · example-model-b ')) && dnaHiddenTitles.some((title) => title.includes(' · example-model-a ')) && dnaHiddenTitles.some((title) => title.includes(' · example-model-c ')), JSON.stringify({ hidden: dnaChartState.hidden, titles: dnaHiddenTitles }));
check('hidden DNA legend item stays visible with is-hidden and aria-pressed=false', Boolean(dnaHiddenLegendB) && String(dnaHiddenLegendB.props.className || '').includes('is-hidden') && dnaHiddenLegendB.props['aria-pressed'] === 'false', JSON.stringify(dnaHiddenLegendB && dnaHiddenLegendB.props));
check('hiding a DNA model recomputes day column height, tooltip amount and y-axis max', !String(dnaHiddenCol1.props.title || '').includes('example-model-b') && String(dnaHiddenCol1.props.title || '').includes('2026-12-20 · ¥10.00') && !String(dnaHiddenCol1.props.title || '').includes('¥30.00') && String(dnaHiddenCol1.props.title || '').includes('example-model-a ¥10.00') && String(dnaHiddenCol1.props.style && dnaHiddenCol1.props.style.height) === '80px' && String(dnaHiddenCol2.props.style && dnaHiddenCol2.props.style.height) === '200px' && dnaYAxisTop(dnaHiddenNodes) === '¥25.00', JSON.stringify({ col1: dnaHiddenCol1.props, col2: dnaHiddenCol2.props, yMax: dnaYAxisTop(dnaHiddenNodes) }));
dnaClickLegend(dnaHiddenNodes, 'example-model-b');
const dnaRestoredNodes = dnaCollect(renderDnaChart(dnaDaily));
const dnaRestoredSegs = dnaSegNodes(dnaRestoredNodes);
const dnaRestoredLegend = dnaLegendItems(dnaRestoredNodes);
check('clicking a hidden DNA legend item again restores the model segment', dnaChartState.hidden.length === 0 && dnaRestoredSegs.length === 4 && dnaRestoredSegs.some((seg) => String(seg.props.title || '').includes(' · example-model-b ')) && dnaRestoredLegend.length === 3 && dnaRestoredLegend.every((item) => !String((item.props || {}).className || '').includes('is-hidden') && item.props['aria-pressed'] === 'true'), JSON.stringify({ hidden: dnaChartState.hidden, segs: dnaRestoredSegs.length }));
// dna -> bars -> dna keeps hiddenModels state intact.
dnaClickLegend(dnaRestoredNodes, 'example-model-b');
const dnaBeforeBarsNodes = dnaCollect(renderDnaChart(dnaDaily));
const dnaToBarsButton = dnaFindButton(dnaBeforeBarsNodes, 'chart.viewBars');
if (dnaToBarsButton && typeof dnaToBarsButton.props.onClick === 'function') dnaToBarsButton.props.onClick();
const dnaBarsNodes = dnaCollect(renderDnaChart(dnaDaily));
const dnaBars = dnaBarsNodes.filter((n) => String((n.props || {}).className || '').includes('bo-chart-bar cost') && !String((n.props || {}).className || '').includes('bo-dna-col'));
const dnaBarsHiddenBeforeBarClick = JSON.stringify(dnaChartState.hidden);
if (dnaBars[0] && typeof (dnaBars[0].props || {}).onClick === 'function') dnaBars[0].props.onClick();
const dnaToDnaButton = dnaFindButton(dnaBarsNodes, 'chart.viewDna');
if (dnaToDnaButton && typeof dnaToDnaButton.props.onClick === 'function') dnaToDnaButton.props.onClick();
const dnaAfterBarsNodes = dnaCollect(renderDnaChart(dnaDaily));
const dnaAfterBarsSegs = dnaSegNodes(dnaAfterBarsNodes);
check('dna to bars and back keeps hiddenModels without showing the hidden model', dnaBars.length === 2 && dnaChartState.view === 'dna' && JSON.stringify(dnaChartState.hidden) === JSON.stringify(['example-model-b']) && dnaBarsHiddenBeforeBarClick === JSON.stringify(['example-model-b']) && dnaAfterBarsSegs.length === 3 && dnaAfterBarsSegs.every((seg) => !String(seg.props.title || '').includes(' · example-model-b ')) && Boolean(dnaAfterBarsNodes.find((n) => String((n.props || {}).className || '').includes('bo-dna-legend-item is-hidden'))), JSON.stringify({ view: dnaChartState.view, hidden: dnaChartState.hidden, bars: dnaBars.map((bar) => bar.props.title) }));
// ledger -> amortized keeps hiddenModels without touching state manually.
const dnaCaliberDaily = [{ day: '2026-12-20', cost: 30, models: [{ model: 'example-model-a', costCny: 10 }, { model: 'example-model-b', costCny: 20 }], amortizedModels: [{ provider: 'example-provider', model: 'example-model-a', costCny: 10 }, { provider: 'example-provider', model: 'example-model-b', costCny: 20 }], scheduledBlocks: [{ planName: 'example-plan', costCny: 5, kind: 'scheduled' }], amortizedSelfCny: 30, amortizedScheduledCny: 5, amortizedTotalCny: 35 }];
dnaChartState.view = 'dna'; dnaChartState.caliber = 'ledger'; dnaChartState.hidden = [];
const dnaCaliberLedgerNodes = dnaCollect(renderDnaChart(dnaCaliberDaily));
dnaClickLegend(dnaCaliberLedgerNodes, 'example-model-a');
const dnaCaliberHiddenNodes = dnaCollect(renderDnaChart(dnaCaliberDaily));
const dnaToAmortizedButton = dnaFindButton(dnaCaliberHiddenNodes, 'chart.caliberAmortized');
if (dnaToAmortizedButton && typeof dnaToAmortizedButton.props.onClick === 'function') dnaToAmortizedButton.props.onClick();
const dnaAmortSwitchNodes = dnaCollect(renderDnaChart(dnaCaliberDaily));
const dnaAmortSwitchSegs = dnaSegNodes(dnaAmortSwitchNodes);
const dnaAmortSwitchLegend = dnaLegendItems(dnaAmortSwitchNodes);
const dnaAmortSwitchLegendA = dnaAmortSwitchLegend.find((item) => dnaLegendText(item) === 'example-model-a');
check('ledger to amortized switch preserves hiddenModels and keeps the hidden model hidden', dnaChartState.caliber === 'amortized' && JSON.stringify(dnaChartState.hidden) === JSON.stringify(['example-model-a']) && dnaAmortSwitchSegs.length === 2 && !dnaAmortSwitchSegs.some((seg) => String(seg.props.title || '').includes(' · example-model-a ')) && dnaAmortSwitchSegs.some((seg) => String(seg.props.title || '').includes(' · example-model-b ')) && dnaAmortSwitchSegs.some((seg) => String(seg.props.className || '').includes('virtual')) && Boolean(dnaAmortSwitchLegendA) && String(dnaAmortSwitchLegendA.props.className || '').includes('is-hidden') && dnaAmortSwitchLegendA.props['aria-pressed'] === 'false', JSON.stringify({ caliber: dnaChartState.caliber, hidden: dnaChartState.hidden, segs: dnaAmortSwitchSegs.map((seg) => seg.props.title) }));
// Hiding every model keeps the chart finite and allows restoring by clicking again.
dnaChartState.view = 'dna'; dnaChartState.caliber = 'ledger'; dnaChartState.hidden = [];
let dnaAllHiddenNodes = dnaCollect(renderDnaChart(dnaDaily));
for (const label of ['example-model-a', 'example-model-b', 'example-model-c']) { dnaClickLegend(dnaAllHiddenNodes, label); dnaAllHiddenNodes = dnaCollect(renderDnaChart(dnaDaily)); }
const dnaAllHiddenJson = JSON.stringify(dnaAllHiddenNodes.map((n) => n.props));
const dnaAllHiddenCols = dnaCols(dnaAllHiddenNodes);
const dnaAllHiddenLegend = dnaLegendItems(dnaAllHiddenNodes);
check('hiding every model renders zero-height columns without NaN and keeps all legend items hidden', JSON.stringify(dnaChartState.hidden) === JSON.stringify(['example-model-a', 'example-model-b', 'example-model-c']) && dnaSegNodes(dnaAllHiddenNodes).length === 0 && dnaAllHiddenCols.length === 2 && dnaAllHiddenCols.every((col) => String(col.props.style && col.props.style.height) === '0px' && String(col.props.title || '').includes('¥0.00') && !String(col.props.title || '').includes('NaN')) && dnaAllHiddenLegend.length === 3 && dnaAllHiddenLegend.every((item) => String((item.props || {}).className || '').includes('is-hidden') && item.props['aria-pressed'] === 'false' && typeof item.props.onClick === 'function') && !dnaAllHiddenJson.includes('NaN') && !String(dnaYAxisTop(dnaAllHiddenNodes) || '').includes('NaN'), JSON.stringify({ hidden: dnaChartState.hidden, cols: dnaAllHiddenCols.map((col) => col.props), legend: dnaAllHiddenLegend.map((item) => item.props) }));
dnaClickLegend(dnaAllHiddenNodes, 'example-model-b');
const dnaPartialNodes = dnaCollect(renderDnaChart(dnaDaily));
const dnaPartialSegs = dnaSegNodes(dnaPartialNodes);
const dnaPartialLegendB = dnaLegendItems(dnaPartialNodes).find((item) => dnaLegendText(item) === 'example-model-b');
const dnaPartialCol1 = dnaCols(dnaPartialNodes).find((col) => String(col.props.title || '').startsWith('2026-12-20')) || { props: {} };
check('clicking one hidden model again restores only that model while others stay hidden', JSON.stringify(dnaChartState.hidden) === JSON.stringify(['example-model-a', 'example-model-c']) && dnaPartialSegs.length === 1 && String(dnaPartialSegs[0].props.title || '').includes(' · example-model-b ') && Boolean(dnaPartialLegendB) && !String(dnaPartialLegendB.props.className || '').includes('is-hidden') && dnaPartialLegendB.props['aria-pressed'] === 'true' && String(dnaPartialCol1.props.style && dnaPartialCol1.props.style.height) === '200px' && String(dnaPartialCol1.props.title || '').includes('2026-12-20 · ¥20.00'), JSON.stringify({ hidden: dnaChartState.hidden, segs: dnaPartialSegs.map((seg) => seg.props.title), col1: dnaPartialCol1.props }));
// Virtual DNA legend items (assumed self-use / scheduled write-off) are non-interactive spans.
const dnaAmortDaily = [{ day: '2026-12-20', amortizedModels: [{ provider: 'example-provider', model: 'example-model-a', costCny: 10 }, { provider: 'example-provider', model: 'example-model-b', costCny: 20 }], scheduledBlocks: [{ planName: 'example-plan', costCny: 5, kind: 'scheduled' }], assumedModels: [{ provider: 'example-provider', model: 'example-model-c', costCny: 4, assumed: true }], amortizedSelfCny: 30, amortizedScheduledCny: 5, assumedSelfCny: 4, amortizedTotalCny: 39 }];
dnaChartState.view = 'dna'; dnaChartState.caliber = 'amortized'; dnaChartState.hidden = [];
const dnaAmortNodes = dnaCollect(renderDnaChart(dnaAmortDaily));
const dnaAmortSegs = dnaSegNodes(dnaAmortNodes);
const dnaVirtualSegs = () => dnaAmortSegs.filter((seg) => String(seg.props.className || '').includes('virtual'));
const dnaAmortLegend = dnaLegendItems(dnaAmortNodes);
const dnaVirtualLegend = dnaAmortLegend.filter((item) => ['__assumed', '__scheduled'].includes((item.props || {}).key));
check('virtual DNA legend items filter to assumed self-use and scheduled write-off', dnaVirtualLegend.length === 2 && dnaVirtualSegs().length === 2, JSON.stringify({ virtualLegend: dnaVirtualLegend.map(dnaLegendText), virtualSegs: dnaVirtualSegs().length }));
check('virtual DNA legend items are non-interactive spans without hidden state', dnaVirtualLegend.length === 2 && dnaVirtualLegend.every((item) => item.type === 'span' && (item.props || {}).onClick === undefined && !String((item.props || {}).className || '').includes('is-hidden')), JSON.stringify(dnaVirtualLegend.map((item) => ({ type: item.type, props: item.props }))));
const dnaAmortClickA = dnaAmortLegend.find((item) => dnaLegendText(item) === 'example-model-a');
if (dnaAmortClickA && typeof (dnaAmortClickA.props || {}).onClick === 'function') dnaAmortClickA.props.onClick();
const dnaAmortHiddenNodes = dnaCollect(renderDnaChart(dnaAmortDaily));
const dnaAmortHiddenSegs = dnaSegNodes(dnaAmortHiddenNodes);
const dnaAmortHiddenLegend = dnaLegendItems(dnaAmortHiddenNodes);
const dnaAmortHiddenVirtualLegend = dnaAmortHiddenLegend.filter((item) => ['__assumed', '__scheduled'].includes((item.props || {}).key));
check('hiding an amortized model leaves virtual assumed/scheduled segments and legend items untouched', JSON.stringify(dnaChartState.hidden) === JSON.stringify(['example-model-a']) && dnaAmortHiddenSegs.filter((seg) => String(seg.props.className || '').includes('virtual')).length === 2 && !dnaAmortHiddenSegs.some((seg) => String(seg.props.title || '').includes(' · example-model-a ')) && dnaAmortHiddenVirtualLegend.length === 2 && dnaAmortHiddenVirtualLegend.every((item) => item.type === 'span' && item.props.onClick === undefined && !String(item.props.className || '').includes('is-hidden')), JSON.stringify({ hidden: dnaChartState.hidden, legend: dnaAmortHiddenLegend.map(dnaLegendText) }));// DNA segment flex-grow normalization when visible segment cost total is below 1.
const dnaSegGrow = (nodes) => dnaSegNodes(nodes).map((seg) => Number(seg.props.style && seg.props.style.flexGrow));
const dnaSegLabels = (nodes, labels) => dnaSegNodes(nodes).map((seg) => { const title = String((seg.props || {}).title || ''); return labels.find((label) => title.includes(' · ' + label + ' ')) || ''; });
const dnaSubUnitOneDay = [{ day: '2026-12-22', cost: 0.4, models: [{ model: 'example-model-a', costCny: 0.4 }] }];
dnaChartState.view = 'dna'; dnaChartState.caliber = 'ledger'; dnaChartState.hidden = [];
const dnaSubUnitOneNodes = dnaCollect(renderDnaChart(dnaSubUnitOneDay));
const dnaSubUnitOneGrows = dnaSegGrow(dnaSubUnitOneNodes);
check('DNA single segment with sub-1 day total normalizes flexGrow to at least 1', dnaSubUnitOneGrows.length === 1 && dnaSubUnitOneGrows.every((value) => Number.isFinite(value) && value >= 1) && dnaSubUnitOneGrows.reduce((n, value) => n + value, 0) >= 1, JSON.stringify({ grows: dnaSubUnitOneGrows, segs: dnaSegNodes(dnaSubUnitOneNodes).map((seg) => seg.props) }));
const dnaSubUnitTwoDay = [{ day: '2026-12-22', cost: 0.5, models: [{ model: 'example-model-a', costCny: 0.2 }, { model: 'example-model-b', costCny: 0.3 }] }];
dnaChartState.view = 'dna'; dnaChartState.caliber = 'ledger'; dnaChartState.hidden = [];
const dnaSubUnitTwoNodes = dnaCollect(renderDnaChart(dnaSubUnitTwoDay));
const dnaSubUnitTwoGrows = dnaSegGrow(dnaSubUnitTwoNodes);
const dnaSubUnitTwoSum = dnaSubUnitTwoGrows.reduce((n, value) => n + value, 0);
const dnaSubUnitTwoLegendLabels = dnaLegendItems(dnaSubUnitTwoNodes).map(dnaLegendText).filter((label) => ['example-model-a', 'example-model-b'].includes(label));
const dnaSubUnitTwoSegLabels = dnaSegLabels(dnaSubUnitTwoNodes, ['example-model-a', 'example-model-b']);
check('DNA two sub-1 segments normalize flexGrow sum to 1, keep 0.4/0.6 ratio and legend order', dnaSubUnitTwoGrows.length === 2 && Math.abs(dnaSubUnitTwoSum - 1) < 1e-9 && Math.abs(dnaSubUnitTwoGrows[0] / dnaSubUnitTwoGrows[1] - 0.2 / 0.3) < 1e-9 && JSON.stringify(dnaSubUnitTwoSegLabels) === JSON.stringify(dnaSubUnitTwoLegendLabels), JSON.stringify({ grows: dnaSubUnitTwoGrows, sum: dnaSubUnitTwoSum, segLabels: dnaSubUnitTwoSegLabels, legendLabels: dnaSubUnitTwoLegendLabels }));
const dnaAtLeastOneDay = [{ day: '2026-12-22', cost: 40, models: [{ model: 'example-model-a', costCny: 10 }, { model: 'example-model-b', costCny: 30 }] }];
dnaChartState.view = 'dna'; dnaChartState.caliber = 'ledger'; dnaChartState.hidden = [];
const dnaAtLeastOneNodes = dnaCollect(renderDnaChart(dnaAtLeastOneDay));
const dnaAtLeastOneSegs = dnaSegNodes(dnaAtLeastOneNodes);
const dnaAtLeastOneByLabel = new Map(dnaAtLeastOneSegs.map((seg) => { const title = String((seg.props || {}).title || ''); const label = ['example-model-a', 'example-model-b'].find((candidate) => title.includes(' · ' + candidate + ' ')) || ''; return [label, String((seg.props || {}).style.flexGrow)]; }));
check('DNA segments keep raw flexGrow values when visible total is at least 1', dnaAtLeastOneByLabel.get('example-model-a') === '10' && dnaAtLeastOneByLabel.get('example-model-b') === '30', JSON.stringify([...dnaAtLeastOneByLabel.entries()]));
// Hiding a model so the remaining visible total drops below 1 still normalizes flexGrow.
const dnaSubUnitHideDay = [{ day: '2026-12-22', cost: 1.1, models: [{ model: 'example-model-a', costCny: 0.4 }, { model: 'example-model-b', costCny: 0.7 }] }];
dnaChartState.view = 'dna'; dnaChartState.caliber = 'ledger'; dnaChartState.hidden = [];
const dnaSubUnitHideInitialNodes = dnaCollect(renderDnaChart(dnaSubUnitHideDay));
dnaClickLegend(dnaSubUnitHideInitialNodes, 'example-model-b');
const dnaSubUnitHideNodes = dnaCollect(renderDnaChart(dnaSubUnitHideDay));
const dnaSubUnitHideGrows = dnaSegGrow(dnaSubUnitHideNodes);
const dnaSubUnitHideLabels = dnaSegLabels(dnaSubUnitHideNodes, ['example-model-a', 'example-model-b']);
check('DNA segments normalize flexGrow after hiding a model leaves visible total below 1', JSON.stringify(dnaChartState.hidden) === JSON.stringify(['example-model-b']) && dnaSubUnitHideGrows.length === 1 && JSON.stringify(dnaSubUnitHideLabels) === JSON.stringify(['example-model-a']) && dnaSubUnitHideGrows.every((value) => Number.isFinite(value) && value >= 1) && dnaSubUnitHideGrows.reduce((n, value) => n + value, 0) >= 1, JSON.stringify({ hidden: dnaChartState.hidden, grows: dnaSubUnitHideGrows, labels: dnaSubUnitHideLabels }));
fakeReact.useState = originalUseState;
check('legend groups same-family models together', legendLabels.length === 4 && familyRuns.length === new Set(legendFamilies).size && legendLabels.indexOf('deepseek-v4.1-flash-1214') >= 0 && Math.max(...['deepseek-v4.1-flash-1214', 'deepseek-flash', 'deepseek-v4-pro'].map((label) => legendLabels.indexOf(label))) - Math.min(...['deepseek-v4.1-flash-1214', 'deepseek-flash', 'deepseek-v4-pro'].map((label) => legendLabels.indexOf(label))) === 2, JSON.stringify(legendLabels));
const fundingCards = internals.fundingPlansToCards([{ name: 'Gemini', price: 20, currency: 'USD', startAt: '2026-12-01', endAt: '2026-12-30', refreshDays: 7, ratio: 1, providerPrefixes: ['antigravity'], modelPrefixes: ['gemini'] }]);
const fundingBack = internals.fundingCardsToPlans(fundingCards);
check('funding card editor converts plans to cards and back', fundingCards.length === 1 && fundingBack.length === 1 && fundingBack[0].name === 'Gemini' && fundingBack[0].price === 20 && fundingBack[0].currency === 'USD' && fundingBack[0].startAt === '2026-12-01' && fundingBack[0].endAt === '2026-12-30' && fundingBack[0].providerPrefixes[0] === 'antigravity' && fundingBack[0].modelPrefixes[0] === 'gemini');
const fundingCustomCard = { ...internals.emptyFundingCard(), name: ' X ', price: '10', startAt: '2026-01-01', cycleDays: '15', refreshDays: '5', refreshHour: '21', shared: true, windowUsedPct: '{"2026-01-01":40}', quotaTotal: '3000', quotaValueCny: '0.1', providerPrefixes: 'OpenAI, gemini ', modelPrefixes: 'gpt-4, o1' };
let invalidWindowRejected = false;
try { internals.fundingCardsToPlans([{ ...internals.emptyFundingCard(), name: 'X', price: '1', startAt: '2026-01-01', windowUsedPct: '{bad' }], (key) => internals.zh[key] || key); } catch (error) { invalidWindowRejected = /JSON/.test(String(error.message)); }
check('invalid windowUsedPct JSON is rejected instead of silently cleared', invalidWindowRejected);
const fundingConverted = internals.fundingCardsToPlans([fundingCustomCard])[0];
const parseM = internals.parseBudgetInput('1M');
const parseK = internals.parseBudgetInput('500k');
const parseCurrency = internals.parseBudgetInput('100 CNY');
const parseMixed = internals.parseBudgetInput('1.5m weightedTokens');
const parseBad = internals.parseBudgetInput('abc');
check('budget amount input parses M/k suffix and explicit units', parseM.ok && parseM.amount === 1000000 && parseM.unit === null && parseK.ok && parseK.amount === 500000 && parseCurrency.ok && parseCurrency.amount === 100 && parseCurrency.unit === 'CNY' && parseMixed.ok && parseMixed.amount === 1500000 && parseMixed.unit === 'weightedTokens' && parseBad.ok === false);
check('funding card conversion trims fields and splits prefix lists', fundingConverted.name === 'X' && fundingConverted.price === 10 && fundingConverted.cycleDays === 15 && fundingConverted.refreshDays === 5 && fundingConverted.refreshHour === 21 && !('timezoneOffsetMinutes' in fundingConverted) && fundingConverted.shared === true && !('defaultUsedPct' in fundingConverted) && fundingConverted.windowUsedPct['2026-01-01'] === 40 && fundingConverted.quotaTotal === 3000 && fundingConverted.quotaValueCny === 0.1 && fundingConverted.providerPrefixes.join(',') === 'openai,gemini' && fundingConverted.modelPrefixes.join(',') === 'gpt-4,o1' && !('endAt' in fundingConverted));
const narrowSuggestions = await collectAdapters({ env, config: { ...config, watchedPlugins: ['dsh-budget-guard-plugin'] }, priceCatalog: catalog });
check('linked budget-guard adapter replaces the former standalone suggestion', narrowSuggestions.suggestions.length === 0 && narrowSuggestions.adapters.some((a) => a.id === 'dsh-budget-guard'));
const homeSugg = path.join(root, 'home-sugg');
const profileSugg = path.join(homeSugg, 'profiles', 'desktop');
const guardSuggDir = path.join(profileSugg, 'node_modules', 'dsh-budget-guard-plugin');
fs.mkdirSync(guardSuggDir, { recursive: true });
fs.writeFileSync(path.join(guardSuggDir, 'package.json'), JSON.stringify({ name: 'dsh-budget-guard-plugin', version: '0.5.1' }));
fs.writeFileSync(path.join(profileSugg, 'package.json'), JSON.stringify({ name: 'test', dependencies: { 'dsh-budget-guard-plugin': '0.5.1' }, dsh: { profile: { bundles: ['dsh-budget-guard-plugin'] } } }));
const guardSnapDir = path.join(homeSugg, 'budget-guard');
fs.mkdirSync(guardSnapDir, { recursive: true });
fs.writeFileSync(path.join(guardSnapDir, 'snapshots.1.json'), JSON.stringify({ version: 2, savedAt: 1000, sessions: { 'session-guard': { sessionId: 'session-guard', lastModel: 'deepseek-v4.1-flash-1214', lastTier: 'offpeak', totalTokens: 14659202, inputTokens: 166302, outputTokens: 72804, cost: 0, shadowCost: 7.984706, unknownTokens: 14659202, unknownModels: { 'deepseek-v4.1-flash-1214': 119 }, steps: 119, toolCalls: 122, turnsCompleted: 3, currentTurn: 4, priceWarnings: ['未知模型 deepseek-v4.1-flash-1214'] } } }));
const guardProbe = await collectAdapters({ env: { DSH_HOME: homeSugg, DSH_PROFILE_DIR: profileSugg }, config, priceCatalog: catalog });
const guardAdapter = guardProbe.adapters.find((a) => a.id === 'dsh-budget-guard');
const guardData = guardProbe.data['dsh-budget-guard'];
check('budget-guard compatibility adapter probes installed package and reads snapshot v2', guardAdapter && guardAdapter.installed === true && guardAdapter.enabled === true && guardAdapter.version === '0.5.1' && guardAdapter.compatibility === 'compatible' && guardData.available === true && guardData.summary.sessionCount === 1 && guardData.summary.totalShadowCost === 7.984706 && guardData.sessions[0].effectiveCost === 7.984706 && guardData.sessions[0].estimated === true && guardData.writable === false && guardData.contract.writeMode === 'read-only');
const guardBadHome = path.join(root, 'guard-bad');
const guardBadDir = path.join(guardBadHome, 'budget-guard');
fs.mkdirSync(guardBadDir, { recursive: true });
fs.writeFileSync(path.join(guardBadDir, 'snapshots.bad.json'), JSON.stringify({ version: 99, sessions: {} }));
const guardBadProfile = path.join(guardBadHome, 'profiles', 'desktop');
fs.mkdirSync(path.join(guardBadProfile, 'node_modules', 'dsh-budget-guard-plugin'), { recursive: true });
fs.writeFileSync(path.join(guardBadProfile, 'node_modules', 'dsh-budget-guard-plugin', 'package.json'), JSON.stringify({ name: 'dsh-budget-guard-plugin', version: '0.5.1' }));
fs.writeFileSync(path.join(guardBadProfile, 'package.json'), JSON.stringify({ name: 'test', dependencies: { 'dsh-budget-guard-plugin': '0.5.1' }, dsh: { profile: { bundles: ['dsh-budget-guard-plugin'] } } }));
const guardBad = dshBudgetGuardAdapter.collect({ env: { DSH_HOME: guardBadHome, DSH_PROFILE_DIR: guardBadProfile } });
check('budget-guard adapter reports degraded snapshot schema', guardBad.descriptor.compatibility === 'degraded' && guardBad.data.available === false && /schema/.test(guardBad.descriptor.error || ''));
const guardMismatchProfile = path.join(root, 'guard-mismatch-profile');
fs.mkdirSync(path.join(guardMismatchProfile, 'node_modules', 'dsh-budget-guard-plugin'), { recursive: true });
fs.writeFileSync(path.join(guardMismatchProfile, 'node_modules', 'dsh-budget-guard-plugin', 'package.json'), JSON.stringify({ name: 'dsh-budget-guard-plugin', version: '0.9.0' }));
fs.writeFileSync(path.join(guardMismatchProfile, 'package.json'), JSON.stringify({ name: 'test', dependencies: { 'dsh-budget-guard-plugin': '0.9.0' }, dsh: { profile: { bundles: ['dsh-budget-guard-plugin'] } } }));
const guardMismatch = await collectAdapters({ env: { DSH_HOME: root, DSH_PROFILE_DIR: guardMismatchProfile }, config, priceCatalog: catalog });
check('budget-guard adapter reports version mismatch outside tested 0.5.x line', guardMismatch.adapters.find((a) => a.id === 'dsh-budget-guard').compatibility === 'mismatch');
const osQuotaProfile = path.join(root, 'os-quota-mismatch-profile');
fs.mkdirSync(path.join(osQuotaProfile, 'node_modules', 'dsh-os-quota'), { recursive: true });
fs.writeFileSync(path.join(osQuotaProfile, 'node_modules', 'dsh-os-quota', 'package.json'), JSON.stringify({ name: 'dsh-os-quota', version: '0.2.6' }));
fs.writeFileSync(path.join(osQuotaProfile, 'package.json'), JSON.stringify({ name: 'test', dependencies: { 'dsh-os-quota': '0.2.6' }, dsh: { profile: { bundles: ['dsh-os-quota'] } } }));
const osQuotaProbe = await collectAdapters({ env: { DSH_HOME: root, DSH_PROFILE_DIR: osQuotaProfile }, config, priceCatalog: catalog });
check('incompatible os-quota is not present in the linkage matrix even when installed', !osQuotaProbe.adapters.some((a) => a.id === 'dsh-os-quota') && osQuotaProbe.adapters.length === 3);
const overlapControllers = describeControllers([{ id: 'dsh-budget-guard', installed: true, enabled: true, compatibility: 'compatible' }, { id: 'budget-watch', installed: true, enabled: true, compatibility: 'compatible' }], { budgetGuard: { summary: { totalShadowCost: 7.98 } } });
check('controllers overlap recommends one auto-blocker and layered roles', overlapControllers.overlap === true && /one auto-blocker/.test(overlapControllers.singleMaster) && overlapControllers.controllers['dsh-budget-guard'].role === 'hard-cap' && overlapControllers.controllers['dsh-budget-guard'].shadowCost === 7.98 && /pass-through/.test(overlapControllers.controllers['budget-watch'].role) && !('dsh-os-quota' in overlapControllers.controllers));
check('frontend footer and terminology align with security officer twin', internals.zh['panel.title'] === '预算监测官' && internals.en['panel.title'] === 'Budget Officer' && internals.zh['footer.updated'] === '数据时间 {time}' && internals.en['footer.updated'] === 'Data time {time}' && /dsh-context/.test(internals.zh['footer.ack']) && internals.zh['footer.mode'] === '额度 · 费用 · 预算控制' && internals.en['footer.mode'] === 'Quota · cost · budget control');
check('built-in adapter descriptors carry normalized maturity and origin defaults', collected.adapters.length > 0 && collected.adapters.every((adapter) => adapter && adapter.maturity === 'stable' && adapter.origin === 'builtin'), JSON.stringify(collected.adapters.map((adapter) => ({ id: adapter.id, maturity: adapter.maturity, origin: adapter.origin }))));
const simulatedExperimentalDescriptor = buildDescriptor({ id: 'mock-linkage', name: 'Mock linkage', role: 'data', maturity: 'experimental', origin: 'patch', maturityNote: { zh: '模拟实验性联动', en: 'Simulated experimental linkage' } });
const plainDescriptor = buildDescriptor({ id: 'plain-linkage', name: 'Plain linkage' });
const invalidNormalized = normalizeAdapterDescriptor({ id: 'invalid', maturity: 'unknown', origin: 'unknown' });
check('adapter descriptor builder preserves normalized maturity, origin and maturityNote', simulatedExperimentalDescriptor.maturity === 'experimental' && simulatedExperimentalDescriptor.origin === 'patch' && simulatedExperimentalDescriptor.maturityNote && simulatedExperimentalDescriptor.maturityNote.zh === '模拟实验性联动' && simulatedExperimentalDescriptor.maturityNote.en === 'Simulated experimental linkage' && plainDescriptor.maturity === 'stable' && plainDescriptor.origin === 'builtin' && invalidNormalized.maturity === 'stable' && invalidNormalized.origin === 'builtin', JSON.stringify({ simulatedExperimentalDescriptor, plainDescriptor, invalidNormalized }));
const capTree = internals.IntegrationCapsule({ item: { id: 'dsh-os-quota', name: 'dsh-os-quota', installed: false, enabled: false, role: 'control', capabilities: ['admission'], surface: [], compatibility: 'unverified' }, t: (key) => internals.zh[key] || key });
const capNodes = [];
const collectNodes = (node) => {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach(collectNodes); return; }
  capNodes.push(node);
  (node.children || []).forEach(collectNodes);
};
collectNodes(capTree);
const capText = capNodes.flatMap((node) => (node.children || []).filter((child) => typeof child === 'string')).join('|');
const bwCapsule = internals.IntegrationCapsule({ item: collected.adapters.find((a) => a.id === 'budget-watch'), t: (key) => internals.zh[key] || key });
const bwNodes = [];
const collectBw = (node) => { if (!node || typeof node !== 'object') return; if (Array.isArray(node)) { node.forEach(collectBw); return; } bwNodes.push(node); (node.children || []).forEach(collectBw); };
collectBw(bwCapsule);
check('budget-watch capsule keeps compatible badge', collected.adapters.find((a) => a.id === 'budget-watch').compatibility === 'compatible' && bwNodes.some((n) => n.props && String(n.props.className || '').includes('bo-int-state') && (n.children || []).includes('兼容')));
check('integration capsule localizes role, state, compatibility and description', capNodes.some((n) => n.props && n.props.className === 'bo-int-state' && (n.children || []).includes('未安装')) && capNodes.some((n) => n.props && n.props.className === 'bo-int-state find' && (n.children || []).includes('待核验')) && capNodes.some((n) => n.props && n.props.className === 'bo-int-cap' && (n.children || []).includes('控制')) && capNodes.some((n) => n.props && n.props.className === 'bo-int-cap' && (n.children || []).includes('准入')) && capText.includes('功能：探测 dsh-os-quota') && capText.includes('联动：仅安装探测与方案预览'));
const collectInto = (list, node) => {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach((item) => collectInto(list, item)); return; }
  list.push(node);
  (node.children || []).forEach((child) => collectInto(list, child));
};
const experimentalCapsule = internals.IntegrationCapsule({ item: simulatedExperimentalDescriptor, t: (key) => internals.zh[key] || key });
const experimentalNodes = [];
collectInto(experimentalNodes, experimentalCapsule);
const experimentalText = experimentalNodes.flatMap((node) => (node.children || []).filter((child) => typeof child === 'string')).join('|');
const stableCapsule = internals.IntegrationCapsule({ item: { ...plainDescriptor, installed: true, enabled: true, compatibility: 'compatible' }, t: (key) => internals.zh[key] || key });
const stableNodes = [];
collectInto(stableNodes, stableCapsule);
const stableText = stableNodes.flatMap((node) => (node.children || []).filter((child) => typeof child === 'string')).join('|');
const experimentalCapsuleEn = internals.IntegrationCapsule({ item: simulatedExperimentalDescriptor, t: (key) => internals.en[key] || key });
const experimentalNodesEn = [];
collectInto(experimentalNodesEn, experimentalCapsuleEn);
const experimentalTextEn = experimentalNodesEn.flatMap((node) => (node.children || []).filter((child) => typeof child === 'string')).join('|');
check('linkage capsule renders experimental and local patch badges from descriptor fields', experimentalText.includes('实验性联动') && experimentalText.includes('本地补丁') && experimentalText.includes('模拟实验性联动') && !stableText.includes('实验性联动') && !stableText.includes('本地补丁'), JSON.stringify({ experimentalText, stableText }));
check('linkage capsule localizes experimental and local patch badges in English', experimentalTextEn.includes('Experimental linkage') && experimentalTextEn.includes('Local patch'), experimentalTextEn);
const anomalyTree = internals.CollapsibleCard({ title: '异常工况', subtitle: '已触发阈值或方案告警的项。', count: 1, defaultOpen: true, children: { type: 'div', props: { className: 'anomaly-child' }, children: [] } });
const anomalyNodes = [];
collectNodes(anomalyTree);
const agAnomalies = [{ id: 'plan-error:antigravity', level: 'info' }, { id: 'budget-over', level: 'warn' }];
check('linked antigravity quota suppresses stale plan-error anomaly', internals.filterAnomalies(agAnomalies, true).length === 1 && internals.filterAnomalies(agAnomalies, true)[0].id === 'budget-over' && internals.filterAnomalies(agAnomalies, false).length === 2);
check('anomalies render as an open collapsible card by default', anomalyNodesLength(anomalyTree) > 0 && JSON.stringify(anomalyTree).includes('bo-collapsible is-open') && JSON.stringify(anomalyTree).includes('异常工况'));
function anomalyNodesLength(node) {
  let n = 0;
  const walk = (value) => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) { value.forEach(walk); return; }
    n += 1;
    (value.children || []).forEach(walk);
  };
  walk(node);
  return n;
}
const homeNative = path.join(root, 'home-native-usage');
const nativeDay = '2026-12-22';
fs.mkdirSync(path.join(homeNative, 'storages', 'cost-meter'), { recursive: true });
fs.mkdirSync(path.join(homeNative, 'storages', 'session_projcache', 'sessions'), { recursive: true });
fs.mkdirSync(path.join(homeNative, 'budget-officer'), { recursive: true });
fs.writeFileSync(path.join(homeNative, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({ version: 1, config: {}, days: { [nativeDay]: { date: nativeDay, input: 999999, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 1, apiCost: 1, byProviderModel: { 'antigravity-native:gemini-4-neon': { input: 999999, output: 1, cacheRead: 0, cacheWrite: 0, calls: 1, cost: 1, apiCost: 1 } }, sessions: [{ id: 'sess-native', at: Date.parse(nativeDay + 'T04:00:00Z'), byProviderModel: { 'antigravity-native:gemini-4-neon': { input: 999999, output: 1, cacheRead: 0, cacheWrite: 0, calls: 1, cost: 1, apiCost: 1 } } }] } } }));
fs.writeFileSync(path.join(homeNative, 'storages', 'session_projcache', 'sessions', 'sess-native.json'), JSON.stringify({ version: 7, record: { rows: { antigravityNativeUsage: { val: { totals: { uncachedInputTokens: 100000, outputTokens: 10000, cacheReadTokens: 50000, cacheWriteTokens: 0 }, hasUsage: true } } } } }));
fs.writeFileSync(path.join(homeNative, 'budget-officer', 'quota-pricing.json'), JSON.stringify({ version: 1, models: { 'gemini-4-neon': { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 } } }));
const envNative = { ...env, DSH_HOME: homeNative, DSH_BUDGET_OFFICER_OFFLINE: '1' };
const nativeCollected = await collectAdapters({ env: envNative, config: { fundingPlans: [{ name: 'Native', price: 100, currency: 'CNY', startAt: nativeDay, endAt: nativeDay, refreshDays: 1, quotaTotal: 100, quotaValueCny: 1.2, providerPrefixes: ['antigravity'], modelPrefixes: ['gemini'] }] }, priceCatalog: listedCatalog });
const nativeDaily = (nativeCollected.data['dsh-cost-meter'] && nativeCollected.data['dsh-cost-meter'].usage && nativeCollected.data['dsh-cost-meter'].usage.daily) || [];
const nativeRow = nativeDaily.find((row) => row.day === nativeDay) || {};
check('antigravity ledger events prefer projection tokens and listed pricing over stale quota-pricing file', Math.abs((nativeRow.amortizedSelfCny || 0) - 2.745) < 1e-9 && Math.abs(((nativeRow.amortizedModels || [])[0] || {}).costCny - 2.745) < 1e-9, JSON.stringify(nativeRow));
const multiCatalog = buildCatalog({ google: { name: 'Google', models: {
  'gemini-4-neon': { id: 'gemini-4-neon', name: 'Gemini 4 Neon', cost: { input: 3, output: 15, cache_read: 0.15, cache_write: 0 } },
  'gemini-4-pro': { id: 'gemini-4-pro', name: 'Gemini 4 Pro', cost: { input: 5, output: 20, cache_read: 0.25, cache_write: 0 } },
} } });
const homeMulti = path.join(root, 'home-multi-projection');
fs.mkdirSync(path.join(homeMulti, 'storages', 'cost-meter'), { recursive: true });
fs.mkdirSync(path.join(homeMulti, 'storages', 'session_projcache', 'sessions'), { recursive: true });
const multiDay = '2026-12-22';
const multiBucket = (input, output, cacheRead, cost) => ({ input, output, cacheRead, cacheWrite: 0, reasoning: 0, calls: 1, cost, apiCost: cost });
fs.writeFileSync(path.join(homeMulti, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({ version: 1, config: {}, days: { [multiDay]: { date: multiDay, input: 999999, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 2, cost: 2, apiCost: 2, byProviderModel: { 'antigravity-native:gemini-4-neon': multiBucket(500, 5, 0, 1), 'antigravity-native:gemini-4-pro': multiBucket(400, 4, 0, 1) }, sessions: [{ id: 'sess-multi', at: Date.parse(multiDay + 'T04:00:00Z'), byProviderModel: { 'antigravity-native:gemini-4-neon': multiBucket(500, 5, 0, 1), 'antigravity-native:gemini-4-pro': multiBucket(400, 4, 0, 1) } }] } } }));
fs.writeFileSync(path.join(homeMulti, 'storages', 'session_projcache', 'sessions', 'sess-multi.json'), JSON.stringify({ version: 7, record: { rows: {
  antigravityNativeUsage: { val: { totals: { uncachedInputTokens: 3000, outputTokens: 300, cacheReadTokens: 1500, cacheWriteTokens: 0 }, hasUsage: true } },
  antigravityNativeTurnUsage: { val: { entries: {
    t1: { uncachedInputTokens: 1000, outputTokens: 100, cacheReadTokens: 500, cacheWriteTokens: 0, route: { provider: 'antigravity-native', model: 'gemini-4-neon' } },
    t2: { uncachedInputTokens: 2000, outputTokens: 200, cacheReadTokens: 1000, cacheWriteTokens: 0, route: { provider: 'antigravity-native', model: 'gemini-4-pro' } },
  } } },
} } }));
const multiCollected = await collectAdapters({ env: { ...env, DSH_HOME: homeMulti, DSH_BUDGET_OFFICER_OFFLINE: '1' }, config: {}, priceCatalog: multiCatalog });
const multiUsage = multiCollected.data['dsh-cost-meter'].usage;
const multiRow = (multiUsage.daily || []).find((row) => row.day === multiDay) || {};
const neonRow = (multiRow.models || []).find((row) => row.model === 'gemini-4-neon') || {};
const proRow = (multiRow.models || []).find((row) => row.model === 'gemini-4-pro') || {};
const neonTop = (multiUsage.topModels || []).find((row) => row.model === 'gemini-4-neon') || {};
const proTop = (multiUsage.topModels || []).find((row) => row.model === 'gemini-4-pro') || {};
check('multi-model antigravity turn entries correct daily models, tokens, costs and topModels', multiUsage.antigravityProjection.turnEntrySessions === 1 && multiUsage.antigravityProjection.multiModelSessions === 1 && multiUsage.antigravityProjection.degraded === false && neonRow.tokens && Math.abs(neonRow.tokens.input - 1000) < 1e-9 && Math.abs(neonRow.tokens.cacheRead - 500) < 1e-9 && Math.abs(proRow.tokens.input - 2000) < 1e-9 && Math.abs(neonRow.costCny - 0.03294) < 1e-9 && Math.abs(proRow.costCny - 0.1026) < 1e-9 && Math.abs(multiRow.cost - 0.13554) < 1e-9 && neonTop.cacheReadTokens === 500 && proTop.inputTokens === 2000, JSON.stringify({ multiRow, ultra: multiUsage.antigravityProjection }));
check('antigravity projected daily models do not leave duplicate zero ledger rows', (multiRow.models || []).filter((row) => row.model === 'gemini-4-neon').length === 1 && neonTop.crossCheck === 'verified', JSON.stringify(multiRow.models));
const homeCross = path.join(root, 'home-cross-day');
fs.mkdirSync(path.join(homeCross, 'storages', 'cost-meter'), { recursive: true });
fs.mkdirSync(path.join(homeCross, 'storages', 'session_projcache', 'sessions'), { recursive: true });
const crossSession = (at, input) => ({ id: 'sess-cross', at, byProviderModel: { 'antigravity-native:gemini-4-neon': multiBucket(input, 0, 0, 1) } });
fs.writeFileSync(path.join(homeCross, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({ version: 1, config: {}, days: {
  '2026-12-21': { date: '2026-12-21', input: 100, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 1, apiCost: 1, byProviderModel: { 'antigravity-native:gemini-4-neon': multiBucket(100, 0, 0, 1) }, sessions: [crossSession(Date.parse('2026-12-21T04:00:00Z'), 100)] },
  '2026-12-22': { date: '2026-12-22', input: 300, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 1, apiCost: 1, byProviderModel: { 'antigravity-native:gemini-4-neon': multiBucket(300, 0, 0, 1) }, sessions: [crossSession(Date.parse('2026-12-22T04:00:00Z'), 300)] },
} }));
fs.writeFileSync(path.join(homeCross, 'storages', 'session_projcache', 'sessions', 'sess-cross.json'), JSON.stringify({ version: 7, record: { rows: { antigravityNativeUsage: { val: { totals: { uncachedInputTokens: 1000, outputTokens: 500, cacheReadTokens: 200, cacheWriteTokens: 0 }, hasUsage: true } } } } }));
const crossCollected = await collectAdapters({ env: { ...env, DSH_HOME: homeCross, DSH_BUDGET_OFFICER_OFFLINE: '1' }, config: {}, priceCatalog: listedCatalog });
const crossUsage = crossCollected.data['dsh-cost-meter'].usage;
const crossDay1 = (crossUsage.daily || []).find((row) => row.day === '2026-12-21') || {};
const crossDay2 = (crossUsage.daily || []).find((row) => row.day === '2026-12-22') || {};
const crossNeon1 = (crossDay1.models || []).find((row) => row.model === 'gemini-4-neon') || {};
const crossNeon2 = (crossDay2.models || []).find((row) => row.model === 'gemini-4-neon') || {};
const crossTop = (crossUsage.topModels || []).find((row) => row.model === 'gemini-4-neon') || {};
check('cross-day projection totals allocate by ledger day weight without double counting', Math.abs(crossNeon1.tokens.input - 250) < 1e-9 && Math.abs(crossNeon1.tokens.output - 125) < 1e-9 && Math.abs(crossNeon2.tokens.input - 750) < 1e-9 && Math.abs(crossNeon2.tokens.cacheRead - 150) < 1e-9 && crossTop.inputTokens === 1000 && crossTop.outputTokens === 500 && crossTop.cacheReadTokens === 200 && crossUsage.totalTokens === 1700 && crossUsage.antigravityProjection.crossDaySessions === 1 && crossUsage.antigravityProjection.totalsSessions === 1, JSON.stringify({ crossDay1, crossDay2, crossUsage }));
const homeFallback = path.join(root, 'home-projection-fallback');
fs.mkdirSync(path.join(homeFallback, 'storages', 'cost-meter'), { recursive: true });
fs.mkdirSync(path.join(homeFallback, 'storages', 'session_projcache', 'sessions'), { recursive: true });
const makeFallbackDay = (day, sessionId) => ({ date: day, input: 777, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0, apiCost: 0, byProviderModel: { 'antigravity-native:gemini-4-neon': multiBucket(777, 0, 0, 0) }, sessions: [{ id: sessionId, at: Date.parse(day + 'T04:00:00Z'), byProviderModel: { 'antigravity-native:gemini-4-neon': multiBucket(777, 0, 0, 0) } }] });
fs.writeFileSync(path.join(homeFallback, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({ version: 1, config: {}, days: {
  '2026-12-20': makeFallbackDay('2026-12-20', 'sess-missing'),
  '2026-12-21': makeFallbackDay('2026-12-21', 'sess-corrupt'),
  '2026-12-22': makeFallbackDay('2026-12-22', 'sess-zero-cost'),
} }));
fs.writeFileSync(path.join(homeFallback, 'storages', 'session_projcache', 'sessions', 'sess-corrupt.json'), '{ broken');
fs.writeFileSync(path.join(homeFallback, 'storages', 'session_projcache', 'sessions', 'sess-zero-cost.json'), JSON.stringify({ version: 7, record: { rows: { antigravityNativeUsage: { val: { totals: { uncachedInputTokens: 1000, outputTokens: 100, cacheReadTokens: 500, cacheWriteTokens: 0 }, hasUsage: true } } } } }));
const fallbackCollected = await collectAdapters({ env: { ...env, DSH_HOME: homeFallback, DSH_BUDGET_OFFICER_OFFLINE: '1' }, config: {}, priceCatalog: listedCatalog });
const fallbackUsage = fallbackCollected.data['dsh-cost-meter'].usage;
const fallbackDay20 = (fallbackUsage.daily || []).find((row) => row.day === '2026-12-20') || {};
const fallbackDay22 = (fallbackUsage.daily || []).find((row) => row.day === '2026-12-22') || {};
const zeroCostModel = (fallbackDay22.models || []).find((row) => row.model === 'gemini-4-neon') || {};
check('missing and corrupt projections degrade explicitly while zero-cost projection still corrects cost', fallbackUsage.antigravityProjection.missingProjections === 1 && fallbackUsage.antigravityProjection.corruptProjections === 1 && fallbackUsage.antigravityProjection.projectedSessions === 1 && fallbackUsage.antigravityProjection.degraded === true && Math.abs(((fallbackDay20.models || [])[0] || {}).tokens.input - 777) < 1e-9 && Math.abs(zeroCostModel.tokens.input - 1000) < 1e-9 && Math.abs(zeroCostModel.tokens.cacheRead - 500) < 1e-9 && Math.abs(zeroCostModel.costCny - 0.03294) < 1e-9 && Math.abs(fallbackDay22.cost - 0.03294) < 1e-9, JSON.stringify({ fallbackUsage, fallbackDay20, fallbackDay22 }));
// Discount-rate segments, providerAliases and cross-segment write-off fixtures (synthetic demo data only).
const demoR1 = 0.2; const demoR2 = 0.35;
const p1Plan = [{ name: 'Demo Token Plan', price: 200, currency: 'CNY', startAt: '2026-12-01', endAt: '2026-12-30', refreshDays: 30, quotaTotal: 50000, quotaValueCny: 0.01, providerPrefixes: ['example-canonical-provider'], modelPrefixes: ['example-model'] }];
const p1Days = [{ day: '2026-12-03', models: [{ provider: 'example-canonical-provider', model: 'example-model', costCny: 50 }, { provider: 'example-old-provider', model: 'example-model', costCny: 100 }] }];
const p1Fund = computeFundingAmortization({ plans: p1Plan, days: p1Days, cnyPerUsd: 7.2, today: '2026-12-31' });
const p1OldRow = (p1Fund.days['2026-12-03'].amortizedModels.find((m) => m.provider === 'example-old-provider' && m.model === 'example-model') || {});
const p1ExpectedSelf = 200 * 0.1;
check('legacy config without new fields keeps quota-calibration totals and does not attribute the old provider', Math.abs(p1Fund.totalSelfAmortizedCny - p1ExpectedSelf) < 1e-9 && Math.abs(p1Fund.totalAllocationCny - 200) < 1e-9 && Math.abs(p1Fund.plans[0].effectiveDiscount - (50 - p1ExpectedSelf) / 50) < 1e-9 && Math.abs(p1Fund.totalScheduledCny - 180) < 1e-9 && p1Fund.plans[0].usedPctSources.includes('quota-calibration') && !p1Fund.plans[0].usedPctSources.includes('discount-rate') && Math.abs((p1OldRow.costCny || 0) - 100) < 1e-9, JSON.stringify({ p1Fund, p1OldRow }));
const p2Alias = { 'example-old-provider': 'example-canonical-provider' };
const p2Plan = [{ name: 'Demo Token Plan', price: 600, currency: 'CNY', startAt: '2026-12-01', endAt: '2026-12-30', refreshDays: 30, providerPrefixes: ['example-canonical-provider'], modelPrefixes: [], discountFactor: demoR1 }];
const p2Events = [
  { id: 'p2-a', day: '2026-12-03', timestamp: null, provider: 'example-old-provider', model: 'example-model-a', costCny: 10 },
  { id: 'p2-b', day: '2026-12-03', timestamp: null, provider: 'example-old-provider', model: 'example-model-b', costCny: 20 },
  { id: 'p2-c', day: '2026-12-03', timestamp: null, provider: 'example-old-provider', model: 'example-model-c', costCny: 30 },
  { id: 'p2-d', day: '2026-12-03', timestamp: null, provider: 'example-old-provider', model: 'example-model-d', costCny: 40 },
  { id: 'p2-e', day: '2026-12-03', timestamp: null, provider: 'example-canonical-provider', model: 'example-model-e', costCny: 50 },
  { id: 'p2-f', day: '2026-12-03', timestamp: null, provider: 'example-api-a', model: 'example-model-d', costCny: 100 },
  { id: 'p2-g', day: '2026-12-03', timestamp: null, provider: 'example-api-b', model: 'example-model-a', costCny: 200 },
  { id: 'p2-h', day: '2026-12-03', timestamp: null, provider: 'example-api-c', model: 'example-model-d', costCny: 300 },
  { id: 'p2-i', day: '2026-12-03', timestamp: null, provider: 'example-old-provider-extra', model: 'example-model-a', costCny: 400 },
];
const p2Fund = computeFundingAmortization({ plans: p2Plan, days: [], events: p2Events, cnyPerUsd: 7.2, today: '2026-12-31', providerAliases: p2Alias });
const p2FundNoAlias = computeFundingAmortization({ plans: p2Plan, days: [], events: p2Events, cnyPerUsd: 7.2, today: '2026-12-31' });
const p2Day = p2Fund.days['2026-12-03'] || {};
const p2Row = (provider, model) => (p2Day.amortizedModels || []).find((m) => m.provider === provider && m.model === model) || {};
const p2ExpectedSelf = 150 * demoR1;
check('providerAliases exact-matches the old provider into the canonical plan without swallowing API providers', Math.abs(p2Fund.totalSelfAmortizedCny - p2ExpectedSelf) < 1e-9 && Math.abs((p2Row('example-old-provider', 'example-model-a').costCny || 0) - 10 * demoR1) < 1e-9 && Math.abs((p2Row('example-old-provider', 'example-model-b').costCny || 0) - 20 * demoR1) < 1e-9 && Math.abs((p2Row('example-old-provider', 'example-model-c').costCny || 0) - 30 * demoR1) < 1e-9 && Math.abs((p2Row('example-old-provider', 'example-model-d').costCny || 0) - 40 * demoR1) < 1e-9 && Math.abs((p2Row('example-canonical-provider', 'example-model-e').costCny || 0) - 50 * demoR1) < 1e-9 && Math.abs((p2Row('example-api-a', 'example-model-d').costCny || 0) - 100) < 1e-9 && Math.abs((p2Row('example-api-b', 'example-model-a').costCny || 0) - 200) < 1e-9 && Math.abs((p2Row('example-api-c', 'example-model-d').costCny || 0) - 300) < 1e-9 && Math.abs((p2Row('example-old-provider-extra', 'example-model-a').costCny || 0) - 400) < 1e-9 && p2Fund.plans[0].usedPctSources.includes('discount-rate') && Math.abs(p2FundNoAlias.totalSelfAmortizedCny - 50 * demoR1) < 1e-9 && Math.abs(p2FundNoAlias.days['2026-12-03'].amortizedModels.filter((m) => m.provider === 'example-old-provider').reduce((n, m) => n + m.costCny, 0) - 100) < 1e-9, JSON.stringify({ p2Day, p2Self: p2Fund.totalSelfAmortizedCny, p2NoAlias: p2FundNoAlias.totalSelfAmortizedCny }));
const p3T = '2026-12-16T18:52:55+08:00';
const p3Plan = [{ name: 'Demo Token Plan', price: 100, currency: 'CNY', startAt: '2026-12-16', endAt: '2026-12-16', refreshDays: 1, providerPrefixes: ['example-canonical-provider'], modelPrefixes: [], segments: [{ startAt: '2026-12-16T00:00:00+08:00', endAt: p3T, discountFactor: demoR1 }, { startAt: p3T, endAt: '2026-12-17T00:00:00+08:00', discountFactor: demoR2 }] }];
const p3Events = [
  { id: 'p3-before', day: '2026-12-16', timestamp: Date.parse('2026-12-16T18:52:54+08:00'), provider: 'example-canonical-provider', model: 'example-model-a', costCny: 10 },
  { id: 'p3-at', day: '2026-12-16', timestamp: Date.parse(p3T), provider: 'example-canonical-provider', model: 'example-model-a', costCny: 20 },
  { id: 'p3-after', day: '2026-12-16', timestamp: Date.parse('2026-12-16T19:02:55+08:00'), provider: 'example-canonical-provider', model: 'example-model-a', costCny: 30 },
];
const p3Fund = computeFundingAmortization({ plans: p3Plan, days: [], events: p3Events, cnyPerUsd: 7.2, today: '2026-12-16' });
const p3ExpectedSelf = 10 * demoR1 + 20 * demoR2 + 30 * demoR2;
const p3Day = p3Fund.days['2026-12-16'] || {};
check('segment boundary at T splits events half-open into r1 and r2 and books matching day total and A_w-based scheduled block', Math.abs(p3Fund.totalAllocationCny - 100) < 1e-9 && Math.abs(p3Fund.totalSelfAmortizedCny - p3ExpectedSelf) < 1e-9 && Math.abs((p3Day.amortizedSelfCny || 0) - p3ExpectedSelf) < 1e-9 && Math.abs(((p3Day.amortizedModels || [])[0] || {}).costCny - p3ExpectedSelf) < 1e-9 && Math.abs(((p3Day.amortizedModels || [])[0] || {}).panelCostCny - 60) < 1e-9 && Math.abs(((((p3Day.scheduledBlocks || [])[0] || {}).costCny) || 0) - (100 - p3ExpectedSelf)) < 1e-9 && Math.abs((p3Day.amortizedScheduledCny || 0) - (100 - p3ExpectedSelf)) < 1e-9 && Math.abs(p3Fund.totalScheduledCny - (100 - p3ExpectedSelf)) < 1e-9 && Math.abs(p3Fund.plans[0].allocationCny - 100) < 1e-9 && p3Fund.plans[0].usedPctSources.includes('discount-rate') && Math.abs(p3Fund.plans[0].effectiveDiscount - (60 - p3ExpectedSelf) / 60) < 1e-9, JSON.stringify({ p3Day, p3PlanSummary: p3Fund.plans[0] }));
const p4Plan = [{ name: 'Demo Token Plan', price: 600, currency: 'CNY', startAt: '2026-12-15', endAt: '2026-12-22', refreshDays: 30, providerPrefixes: ['example-canonical-provider'], modelPrefixes: [], segments: [{ startAt: '2026-12-15T00:00:00+08:00', endAt: p3T, discountFactor: demoR1 }, { startAt: p3T, endAt: '2026-12-23T00:00:00+08:00', discountFactor: demoR2 }] }];
const p4Events = [
  { id: 'p4-a', day: '2026-12-15', timestamp: Date.parse('2026-12-15T18:56:06+08:00'), provider: 'example-canonical-provider', model: 'example-model-a', costCny: 1 },
  { id: 'p4-b', day: '2026-12-16', timestamp: Date.parse('2026-12-16T19:02:55+08:00'), provider: 'example-canonical-provider', model: 'example-model-a', costCny: 2 },
  { id: 'p4-c', day: '2026-12-16', timestamp: Date.parse('2026-12-16T21:07:42+08:00'), provider: 'example-canonical-provider', model: 'example-model-a', costCny: 3 },
];
const p4Panel = 50;
const p4Shares = [0.1, 0.2, 0.15, 0.25, 0.1, 0.2];
const p4SplitDays = [];
for (let i = 0; i < 6; i += 1) {
  const day = '2026-12-' + String(17 + i);
  const costCny = p4Panel * p4Shares[i];
  p4Events.push({ id: 'p4-s' + i, day, timestamp: Date.parse(day + 'T12:00:00+08:00'), provider: 'example-canonical-provider', model: 'example-model-a', costCny });
  p4SplitDays.push({ day, costCny });
}
const p4Fund = computeFundingAmortization({ plans: p4Plan, days: [], events: p4Events, cnyPerUsd: 7.2, today: '2026-12-31' });
const p4SelfA = 1 * demoR1;
const p4SelfBC = 5 * demoR2;
const p4ExpectedTotal = p4SelfA + p4SelfBC + p4Panel * demoR2;
const p4Day15 = ((p4Fund.days['2026-12-15'] || {}).amortizedModels || [])[0] || {};
const p4Day16 = ((p4Fund.days['2026-12-16'] || {}).amortizedModels || [])[0] || {};
const p4SplitOk = p4SplitDays.every((item) => { const row = (((p4Fund.days[item.day] || {}).amortizedModels || [])[0] || {}); return Math.abs((row.costCny || 0) - item.costCny * demoR2) < 1e-9; });
check('example-model-a cross-segment write-off matches per-event and total expectations', Math.abs((p4Day15.costCny || 0) - p4SelfA) < 1e-9 && Math.abs((p4Day16.costCny || 0) - p4SelfBC) < 1e-9 && p4SplitOk && Math.abs(p4Fund.totalSelfAmortizedCny - p4ExpectedTotal) < 1e-6 && Math.abs(p4Fund.totalAllocationCny - 600) < 1e-9 && p4Fund.plans[0].usedPctSources.includes('discount-rate'), JSON.stringify({ p4Day15, p4Day16, total: p4Fund.totalSelfAmortizedCny, days: p4Fund.days }));
const p6Plan = [{ name: 'Demo Token Plan', price: 200, currency: 'CNY', startAt: '2026-12-01', endAt: '2026-12-30', refreshDays: 30, providerPrefixes: ['example-canonical-provider'], modelPrefixes: [], discountFactor: 0.2 }];
const p6Days = [{ day: '2026-12-03', models: [{ provider: 'example-canonical-provider', model: 'example-model-a', costCny: 50 }] }, { day: '2026-12-20', models: [{ provider: 'example-canonical-provider', model: 'example-model-b', costCny: 30 }] }, { day: '2026-12-30', models: [{ provider: 'example-canonical-provider', model: 'example-model-c', costCny: 20 }] }];
const p6Fund = computeFundingAmortization({ plans: p6Plan, days: p6Days, cnyPerUsd: 7.2, today: '2026-12-31' });
check('top-level discountFactor=0.2 writes off the whole cycle at cost x 0.2 with A_w-based scheduled block', Math.abs(p6Fund.totalSelfAmortizedCny - 20) < 1e-9 && Math.abs((((p6Fund.days['2026-12-03'] || {}).amortizedModels || [])[0] || {}).costCny - 10) < 1e-9 && Math.abs((((p6Fund.days['2026-12-20'] || {}).amortizedModels || [])[0] || {}).costCny - 6) < 1e-9 && Math.abs((((p6Fund.days['2026-12-30'] || {}).amortizedModels || [])[0] || {}).costCny - 4) < 1e-9 && Math.abs(p6Fund.totalAllocationCny - 200) < 1e-9 && Math.abs(((((p6Fund.days['2026-12-30'] || {}).scheduledBlocks || [])[0] || {}).costCny || 0) - 6) < 1e-9 && Math.abs(((p6Fund.days['2026-12-30'] || {}).amortizedScheduledCny || 0) - 6) < 1e-9 && scheduledSpreadOk(p6Fund, 'Demo Token Plan', '2026-12-01', '2026-12-30', 180) && Math.abs(p6Fund.totalScheduledCny - 180) < 1e-9 && Math.abs(p6Fund.plans[0].cashVarianceCny) < 1e-9 && p6Fund.plans[0].usedPctSources.includes('discount-rate') && Math.abs(p6Fund.plans[0].effectiveDiscount - 0.8) < 1e-9, JSON.stringify({ p6Fund }));
const p5Day = today;
const p5NextDay = shiftDay(1);
const p5Boundary = p5Day + 'T12:00:00+08:00';
const p5LocalAt = (hour) => new Date(Number(p5Day.slice(0, 4)), Number(p5Day.slice(5, 7)) - 1, Number(p5Day.slice(8, 10)), hour, 0, 0).getTime();
const p5Plan = { name: 'Demo Token Plan', price: 200, currency: 'CNY', startAt: p5Day, endAt: p5Day, refreshDays: 1, providerPrefixes: ['example-canonical-provider'], modelPrefixes: [], segments: [{ startAt: p5Day + 'T00:00:00+08:00', endAt: p5Boundary, discountFactor: demoR1 }, { startAt: p5Boundary, endAt: p5NextDay + 'T00:00:00+08:00', discountFactor: demoR2 }] };
const p5Bucket = (usd) => ({ input: 100, output: 10, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: usd, apiCost: usd });
const homeP5 = path.join(root, 'home-alias-e2e');
fs.mkdirSync(path.join(homeP5, 'storages', 'cost-meter'), { recursive: true });
fs.writeFileSync(path.join(homeP5, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({ version: 1, config: {}, days: { [p5Day]: { date: p5Day, input: 200, output: 20, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.3, apiCost: 0.3, byProviderModel: { 'example-old-provider:example-model-a': p5Bucket(0.1), 'example-old-provider:example-model-b': p5Bucket(0.2) }, sessions: [{ id: 'p5-s1', at: p5LocalAt(10), byProviderModel: { 'example-old-provider:example-model-a': p5Bucket(0.1) } }, { id: 'p5-s2', at: p5LocalAt(13), byProviderModel: { 'example-old-provider:example-model-b': p5Bucket(0.2) } }] } } }));
const envP5 = { ...env, DSH_HOME: homeP5, DSH_BUDGET_OFFICER_OFFLINE: '1' };
const p5ExpectedSelf = 0.1 * 7.2 * demoR1 + 0.2 * 7.2 * demoR2;
const p5Collected = await collectAdapters({ env: envP5, config: { providerAliases: { 'example-old-provider': 'example-canonical-provider' }, fundingPlans: [p5Plan], cnyPerUsd: 7.2 } });
const p5Usage = (p5Collected.data['dsh-cost-meter'] && p5Collected.data['dsh-cost-meter'].usage) || {};
const p5Row = (p5Usage.daily || []).find((row) => row.day === p5Day) || {};
const p5Models = p5Row.amortizedModels || [];
const p5RowModel = (model) => p5Models.find((m) => m.model === model) || {};
check('cost-meter adapter applies segments to session.at ledger events and exposes amortizedModels', Math.abs(((p5Usage.funding || {}).totalSelfAmortizedCny || 0) - p5ExpectedSelf) < 1e-9 && Math.abs((p5RowModel('example-model-a').costCny || 0) - 0.1 * 7.2 * demoR1) < 1e-9 && Math.abs((p5RowModel('example-model-b').costCny || 0) - 0.2 * 7.2 * demoR2) < 1e-9 && ((p5Usage.funding || {}).plans || []).some((plan) => plan.usedPctSources && plan.usedPctSources.includes('discount-rate')), JSON.stringify({ funding: p5Usage.funding, p5Row }));
const p5State = createConfigState({ providerAliases: { 'example-old-provider': 'example-canonical-provider' }, fundingPlans: [p5Plan] }, envP5);
const p5Overview = await createDashboardActions({ state: p5State, envProvider: () => envP5 }).overview();
const p5OverviewUsage = (p5Overview.usage && p5Overview.usage.usage) || {};
const p5OverviewRow = (p5OverviewUsage.daily || []).find((row) => row.day === p5Day) || {};
check('overview exposes discounted funding totalSelfAmortizedCny and daily amortizedModels', Math.abs(((p5OverviewUsage.funding || {}).totalSelfAmortizedCny || 0) - p5ExpectedSelf) < 1e-9 && Math.abs((((p5OverviewUsage.funding || {}).plans || [])[0] || {}).allocationCny - 200) < 1e-9 && (p5OverviewRow.amortizedModels || []).some((m) => m.model === 'example-model-a' && Math.abs((m.costCny || 0) - 0.1 * 7.2 * demoR1) < 1e-9), JSON.stringify({ funding: p5OverviewUsage.funding, p5OverviewRow }));
const p5OldPlan = { ...p5Plan }; delete p5OldPlan.segments;
const p5ClearAlias = p5State.set('providerAliases', {});
const p5ClearSegments = p5State.set('fundingPlans', [p5OldPlan]);
const p5Fallback = await createDashboardActions({ state: p5State, envProvider: () => envP5 }).overview();
const p5FallbackUsage = (p5Fallback.usage && p5Fallback.usage.usage) || {};
const p5FallbackRow = (p5FallbackUsage.daily || []).find((row) => row.day === p5Day) || {};
const p5FallbackModel = (p5FallbackRow.amortizedModels || []).find((m) => m.model === 'example-model-a') || {};
check('removing providerAliases and segments falls back to legacy uncalibrated model with original-price pass-through', p5ClearAlias.ok === true && p5ClearSegments.ok === true && Math.abs(((p5FallbackUsage.funding || {}).totalSelfAmortizedCny || 0)) < 1e-9 && Math.abs((p5FallbackModel.costCny || 0) - 0.72) < 1e-9 && ((p5FallbackUsage.funding || {}).plans || []).some((plan) => plan.usedPctSources && plan.usedPctSources.includes('uncalibrated') && !plan.usedPctSources.includes('discount-rate')), JSON.stringify({ funding: p5FallbackUsage.funding, p5FallbackRow }));
check('probe provider alias helper accepts providerAliases and keeps unknown synthetic providers unresolved', resolveProbeProvider({ providerPrefixes: ['example-old-provider'] }, { 'example-old-provider': 'example-canonical-provider' }) === '' && resolveProbeProvider({ providerPrefixes: ['example-old-provider'] }) === '' && resolveProbeProvider({ providerPrefixes: ['example-old-provider'] }, {}) === '');
// Config validation and isolation fixtures for providerAliases, discountFactor and segments.
const baseGoodPlan = { name: 'Demo Token Plan', price: 100, currency: 'CNY', startAt: '2026-12-01', endAt: '2026-12-30', refreshDays: 30, providerPrefixes: ['example-canonical-provider'], modelPrefixes: [] };
const segGood = [{ startAt: '2026-12-01T00:00:00+08:00', endAt: p3T, discountFactor: demoR1 }, { startAt: p3T, endAt: '2026-12-31T00:00:00+08:00', discountFactor: demoR2 }];
const cfgAlias = createConfigState({}, { ...env, DSH_HOME: path.join(root, 'home-alias-cfg') });
check('providerAliases defaults to empty object and config normalizes keys and values to lowercase', Boolean(DEFAULTS.providerAliases) && typeof DEFAULTS.providerAliases === 'object' && !Array.isArray(DEFAULTS.providerAliases) && Object.keys(DEFAULTS.providerAliases).length === 0 && cfgAlias.config.providerAliases && Object.keys(cfgAlias.config.providerAliases).length === 0 && cfgAlias.set('providerAliases', { 'Example-Old-Provider': 'Example-Canonical-Provider' }).ok === true && cfgAlias.config.providerAliases['example-old-provider'] === 'example-canonical-provider' && Object.keys(cfgAlias.config.providerAliases).length === 1, JSON.stringify(cfgAlias.config.providerAliases));
const badAliases = [
  ['non-object array', []], ['non-object string', 'example-old-provider=example-canonical-provider'], ['non-object null', null],
  ['empty key', { '': 'example-canonical-provider' }], ['blank key', { '   ': 'example-canonical-provider' }], ['empty value', { 'example-old-provider': '' }], ['blank value', { 'example-old-provider': '   ' }],
  ['non-string value', { 'example-old-provider': 1 }], ['wildcard key', { 'example*': 'example-canonical-provider' }], ['wildcard question key', { 'example?': 'example-canonical-provider' }], ['whitespace key', { 'example old': 'example-canonical-provider' }],
  ['self loop', { 'example-old-provider': 'example-old-provider' }], ['alias chain', { 'example-old-provider': 'example-mid-provider', 'example-mid-provider': 'example-canonical-provider' }], ['alias cycle', { 'example-old-provider': 'example-mid-provider', 'example-mid-provider': 'example-old-provider' }],
];
for (const [label, value] of badAliases) check('providerAliases rejects ' + label, validateField('providerAliases', value).ok === false && cfgAlias.set('providerAliases', value).ok === false && JSON.stringify(cfgAlias.config.providerAliases) === JSON.stringify({ 'example-old-provider': 'example-canonical-provider' }));
check('providerAliases empty object removes mapping', cfgAlias.set('providerAliases', {}).ok === true && Object.keys(cfgAlias.config.providerAliases).length === 0);
const cfgDiscount = createConfigState({}, { ...env, DSH_HOME: path.join(root, 'home-discount-cfg') });
check('fundingPlans accepts top-level discountFactor in (0,1]', cfgDiscount.set('fundingPlans', [{ ...baseGoodPlan, discountFactor: 0.2 }]).ok === true && cfgDiscount.config.fundingPlans[0].discountFactor === 0.2 && cfgDiscount.set('fundingPlans', [{ ...baseGoodPlan, discountFactor: 1 }]).ok === true && cfgDiscount.config.fundingPlans[0].discountFactor === 1);
const badFactors = [['zero', 0], ['negative', -0.1], ['above one', 1.01], ['NaN', Number.NaN], ['Infinity', Number.POSITIVE_INFINITY], ['numeric string', '0.5'], ['non-numeric string', 'abc'], ['boolean', true]];
for (const [label, value] of badFactors) check('fundingPlans rejects discountFactor ' + label, validateField('fundingPlans', [{ ...baseGoodPlan, discountFactor: value }]).ok === false && cfgDiscount.set('fundingPlans', [{ ...baseGoodPlan, discountFactor: value }]).ok === false && cfgDiscount.config.fundingPlans[0].discountFactor === 1);
check('fundingPlans treats null/undefined/empty discountFactor as omitted', validateField('fundingPlans', [{ ...baseGoodPlan, discountFactor: null }]).ok === true && !('discountFactor' in validateField('fundingPlans', [{ ...baseGoodPlan, discountFactor: null }]).value[0]) && validateField('fundingPlans', [{ ...baseGoodPlan, discountFactor: '' }]).ok === true && !('discountFactor' in validateField('fundingPlans', [{ ...baseGoodPlan, discountFactor: '' }]).value[0]));
check('fundingPlans accepts contiguous explicit-timezone segments', cfgDiscount.set('fundingPlans', [{ ...baseGoodPlan, segments: segGood }]).ok === true && cfgDiscount.config.fundingPlans[0].segments.length === 2 && Math.abs(cfgDiscount.config.fundingPlans[0].segments[0].discountFactor - demoR1) < 1e-12 && Math.abs(cfgDiscount.config.fundingPlans[0].segments[1].discountFactor - demoR2) < 1e-12);
check('fundingPlans rejects discountFactor combined with non-empty segments', validateField('fundingPlans', [{ ...baseGoodPlan, discountFactor: 0.2, segments: segGood }]).ok === false && cfgDiscount.set('fundingPlans', [{ ...baseGoodPlan, discountFactor: 0.2, segments: segGood }]).ok === false && cfgDiscount.config.fundingPlans[0].segments.length === 2);
check('fundingPlans accepts discountFactor with empty segments array', validateField('fundingPlans', [{ ...baseGoodPlan, discountFactor: 0.2, segments: [] }]).ok === true);
const segSnapshot = JSON.stringify(cfgDiscount.config.fundingPlans);
const badSegments = [
  ['non-array string', '2026-12-01T00:00:00+08:00'], ['non-array object', {}],
  ['missing start timezone offset', [{ startAt: '2026-12-01T00:00:00', endAt: '2026-12-31T00:00:00+08:00', discountFactor: 0.2 }]],
  ['missing end timezone offset', [{ startAt: '2026-12-01T00:00:00+08:00', endAt: '2026-12-31T00:00:00', discountFactor: 0.2 }]],
  ['pure date start', [{ startAt: '2026-12-01', endAt: '2026-12-31T00:00:00+08:00', discountFactor: 0.2 }]],
  ['invalid start date', [{ startAt: '2026-13-01T00:00:00+08:00', endAt: '2026-12-31T00:00:00+08:00', discountFactor: 0.2 }]],
  ['invalid end date', [{ startAt: '2026-12-01T00:00:00+08:00', endAt: 'not-a-date', discountFactor: 0.2 }]],
  ['equal boundaries', [{ startAt: '2026-12-01T00:00:00+08:00', endAt: '2026-12-01T00:00:00+08:00', discountFactor: 0.2 }]],
  ['start after end', [{ startAt: '2026-12-02T00:00:00+08:00', endAt: '2026-12-01T00:00:00+08:00', discountFactor: 0.2 }]],
  ['overlapping segments', [{ startAt: '2026-12-01T00:00:00+08:00', endAt: '2026-12-16T00:00:00+08:00', discountFactor: 0.2 }, { startAt: '2026-12-15T00:00:00+08:00', endAt: '2026-12-31T00:00:00+08:00', discountFactor: 0.3 }]],
  ['gapped segments', [{ startAt: '2026-12-01T00:00:00+08:00', endAt: '2026-12-15T00:00:00+08:00', discountFactor: 0.2 }, { startAt: '2026-12-16T00:00:00+08:00', endAt: '2026-12-31T00:00:00+08:00', discountFactor: 0.3 }]],
  ['unordered segments', [{ startAt: '2026-12-16T00:00:00+08:00', endAt: '2026-12-31T00:00:00+08:00', discountFactor: 0.3 }, { startAt: '2026-12-01T00:00:00+08:00', endAt: '2026-12-16T00:00:00+08:00', discountFactor: 0.2 }]],
  ['missing segment discountFactor', [{ startAt: '2026-12-01T00:00:00+08:00', endAt: '2026-12-31T00:00:00+08:00' }]],
  ['second segment missing discountFactor', [{ startAt: '2026-12-01T00:00:00+08:00', endAt: '2026-12-16T00:00:00+08:00', discountFactor: 0.2 }, { startAt: '2026-12-16T00:00:00+08:00', endAt: '2026-12-31T00:00:00+08:00' }]],
  ['segment discountFactor zero', [{ startAt: '2026-12-01T00:00:00+08:00', endAt: '2026-12-31T00:00:00+08:00', discountFactor: 0 }]],
  ['segment discountFactor above one', [{ startAt: '2026-12-01T00:00:00+08:00', endAt: '2026-12-31T00:00:00+08:00', discountFactor: 1.5 }]],
  ['segment discountFactor negative', [{ startAt: '2026-12-01T00:00:00+08:00', endAt: '2026-12-31T00:00:00+08:00', discountFactor: -0.2 }]],
  ['segment discountFactor string', [{ startAt: '2026-12-01T00:00:00+08:00', endAt: '2026-12-31T00:00:00+08:00', discountFactor: '0.2' }]],
  ['segment discountFactor NaN', [{ startAt: '2026-12-01T00:00:00+08:00', endAt: '2026-12-31T00:00:00+08:00', discountFactor: Number.NaN }]],
  ['segment non-object', ['bad']],
];
for (const [label, segments] of badSegments) check('fundingPlans rejects bad segments: ' + label, validateField('fundingPlans', [{ ...baseGoodPlan, segments }]).ok === false && cfgDiscount.set('fundingPlans', [{ ...baseGoodPlan, segments }]).ok === false && JSON.stringify(cfgDiscount.config.fundingPlans) === segSnapshot);
const homeIso = path.join(root, 'home-config-isolation');
const isoEnv = { ...env, DSH_HOME: homeIso };
const cfgIso = createConfigState({}, isoEnv);
const isoAliasSet = cfgIso.set('providerAliases', { 'example-old-provider': 'example-canonical-provider' });
const isoPlanSet = cfgIso.set('fundingPlans', [{ ...baseGoodPlan, segments: segGood }]);
const isoDiskFile = path.join(homeIso, 'budget-officer', 'config.json');
const isoMemBefore = JSON.stringify({ providerAliases: cfgIso.config.providerAliases, fundingPlans: cfgIso.config.fundingPlans });
const isoDiskBefore = fs.readFileSync(isoDiskFile, 'utf8');
const isoBadAlias = cfgIso.set('providerAliases', { 'example-old-provider': 'example-old-provider' });
const isoBadFactor = cfgIso.set('fundingPlans', [{ ...baseGoodPlan, discountFactor: 0 }]);
const isoBadSegments = cfgIso.set('fundingPlans', [{ ...baseGoodPlan, segments: [{ startAt: '2026-12-01T00:00:00+08:00', endAt: '2026-12-01T00:00:00+08:00', discountFactor: 0.2 }] }]);
const isoBadMix = cfgIso.set('fundingPlans', [{ ...baseGoodPlan, discountFactor: 0.2, segments: segGood }]);
check('rejected config updates leave memory and persisted config.json at last valid values', isoAliasSet.ok === true && isoPlanSet.ok === true && isoBadAlias.ok === false && isoBadFactor.ok === false && isoBadSegments.ok === false && isoBadMix.ok === false && JSON.stringify({ providerAliases: cfgIso.config.providerAliases, fundingPlans: cfgIso.config.fundingPlans }) === isoMemBefore && fs.readFileSync(isoDiskFile, 'utf8') === isoDiskBefore);
const isoDeleteAlias = cfgIso.set('providerAliases', {});
const isoDeleteSegments = cfgIso.set('fundingPlans', [baseGoodPlan]);
const isoReloadAfter = createConfigState({}, isoEnv);
check('deleting providerAliases and segments persists fallback values to disk and reload', isoDeleteAlias.ok === true && isoDeleteSegments.ok === true && Object.keys(isoReloadAfter.config.providerAliases).length === 0 && isoReloadAfter.config.fundingPlans.length === 1 && !('segments' in isoReloadAfter.config.fundingPlans[0]) && !('discountFactor' in isoReloadAfter.config.fundingPlans[0]) && JSON.parse(fs.readFileSync(isoDiskFile, 'utf8')).providerAliases && Object.keys(JSON.parse(fs.readFileSync(isoDiskFile, 'utf8')).providerAliases).length === 0);
// refreshAnchorDay monthly-calendar window fixtures (synthetic example-* data only).
const anchorPlanBase = { name: 'Example Anchored', price: 100, currency: 'CNY', startAt: '2026-01-10', endAt: '2026-03-31', refreshDays: 30, refreshAnchorDay: 19, providerPrefixes: ['example-anchored-provider'], modelPrefixes: ['example-anchored-model'] };
const anchorNoEvents = computeFundingAmortization({ plans: [anchorPlanBase], days: [], cnyPerUsd: 7.2, today: '2026-04-01' });
const anchorExpectedDays = ['2026-02-18', '2026-03-18', '2026-03-31'];
const anchorExpectedAlloc = [100 * 40 / 81, 100 * 28 / 81, 100 * 13 / 81];
const anchorScheduledSum = scheduledBlockSum(anchorNoEvents, 'Example Anchored');
const anchorSpreadOk = scheduledSpreadOk(anchorNoEvents, 'Example Anchored', '2026-01-10', '2026-02-18', anchorExpectedAlloc[0]) && scheduledSpreadOk(anchorNoEvents, 'Example Anchored', '2026-02-19', '2026-03-18', anchorExpectedAlloc[1]) && scheduledSpreadOk(anchorNoEvents, 'Example Anchored', '2026-03-19', '2026-03-31', anchorExpectedAlloc[2]);
check('refreshAnchorDay splits windows at anchor day 19 and spreads scheduled blocks across window days', anchorNoEvents.plans[0].windows === 3 && anchorNoEvents.plans[0].refreshAnchorDay === 19 && anchorSpreadOk && anchorNoEvents.days['2026-02-17'].scheduledBlocks.length === 1 && anchorNoEvents.days['2026-02-17'].scheduledBlocks[0].windowEnd === '2026-02-18' && Math.abs(anchorNoEvents.days['2026-02-18'].scheduledBlocks[0].costCny - anchorExpectedAlloc[0] / 40) < 1e-9 && anchorNoEvents.days['2026-02-19'].scheduledBlocks[0].windowStart === '2026-02-19' && Math.abs(anchorNoEvents.days['2026-03-18'].scheduledBlocks[0].costCny - anchorExpectedAlloc[1] / 28) < 1e-9 && Math.abs(anchorNoEvents.days['2026-03-31'].scheduledBlocks[0].costCny - anchorExpectedAlloc[2] / 13) < 1e-9 && Math.abs(anchorNoEvents.totalAllocationCny - 100) < 1e-9 && Math.abs(anchorScheduledSum - 100) < 1e-9, JSON.stringify({ windows: anchorNoEvents.plans[0].windows, ends: anchorExpectedDays, sum: anchorScheduledSum }));
const anchorEvents = [
  { id: 'example-anchor-ev1', day: '2026-01-15', timestamp: new Date('2026-01-15T12:00:00+08:00').getTime(), provider: 'example-anchored-provider', model: 'example-anchored-model', costCny: 10 },
  { id: 'example-anchor-ev2', day: '2026-02-25', timestamp: new Date('2026-02-25T12:00:00+08:00').getTime(), provider: 'example-anchored-provider', model: 'example-anchored-model', costCny: 20 },
  { id: 'example-anchor-ev3', day: '2026-03-20', timestamp: new Date('2026-03-20T12:00:00+08:00').getTime(), provider: 'example-anchored-provider', model: 'example-anchored-model', costCny: 30 },
];
const anchorDiscount = computeFundingAmortization({ plans: [{ ...anchorPlanBase, discountFactor: 0.5 }], days: [], cnyPerUsd: 7.2, today: '2026-04-01', events: anchorEvents });
const anchorDiscountWindowScheduled = [100 * 40 / 81 - 5, 100 * 28 / 81 - 10, 100 * 13 / 81 - 15];
const anchorDiscountSpreadOk = scheduledSpreadOk(anchorDiscount, 'Example Anchored', '2026-01-10', '2026-02-18', anchorDiscountWindowScheduled[0]) && scheduledSpreadOk(anchorDiscount, 'Example Anchored', '2026-02-19', '2026-03-18', anchorDiscountWindowScheduled[1]) && scheduledSpreadOk(anchorDiscount, 'Example Anchored', '2026-03-19', '2026-03-31', anchorDiscountWindowScheduled[2]);
check('refreshAnchorDay keeps event discount-rate recognition and spreads A_w-based scheduled blocks per anchored window', anchorDiscount.plans[0].usedPctSources.includes('discount-rate') && anchorDiscount.plans[0].windows === 3 && Math.abs(anchorDiscount.totalSelfAmortizedCny - 30) < 1e-9 && Math.abs(anchorDiscount.totalScheduledCny - 70) < 1e-9 && Math.abs(anchorDiscount.totalAllocationCny - 100) < 1e-9 && anchorDiscountSpreadOk && Math.abs(scheduledBlockSum(anchorDiscount, 'Example Anchored') - 70) < 1e-9 && Math.abs((anchorDiscount.days['2026-01-15'].amortizedModels[0] || {}).costCny - 5) < 1e-9 && Math.abs((anchorDiscount.days['2026-02-25'].amortizedModels[0] || {}).costCny - 10) < 1e-9 && Math.abs((anchorDiscount.days['2026-03-20'].amortizedModels[0] || {}).costCny - 15) < 1e-9, JSON.stringify({ summary: anchorDiscount.plans[0], days: anchorDiscount.days }));
const anchorSegments = [
  { startAt: '2026-01-01T00:00:00+08:00', endAt: '2026-03-01T00:00:00+08:00', discountFactor: 0.5 },
  { startAt: '2026-03-01T00:00:00+08:00', endAt: '2026-04-01T00:00:00+08:00', discountFactor: 0.25 },
];
const anchorSegmentFund = computeFundingAmortization({ plans: [{ ...anchorPlanBase, segments: anchorSegments }], days: [], cnyPerUsd: 7.2, today: '2026-04-01', events: anchorEvents });
const anchorSegmentWindowScheduled = [100 * 40 / 81 - 5, 100 * 28 / 81 - 10, 100 * 13 / 81 - 7.5];
const anchorSegmentSpreadOk = scheduledSpreadOk(anchorSegmentFund, 'Example Anchored', '2026-01-10', '2026-02-18', anchorSegmentWindowScheduled[0]) && scheduledSpreadOk(anchorSegmentFund, 'Example Anchored', '2026-02-19', '2026-03-18', anchorSegmentWindowScheduled[1]) && scheduledSpreadOk(anchorSegmentFund, 'Example Anchored', '2026-03-19', '2026-03-31', anchorSegmentWindowScheduled[2]);
check('refreshAnchorDay keeps event segment recognition and spreads A_w-based scheduled blocks per anchored window', anchorSegmentFund.plans[0].usedPctSources.includes('discount-rate') && Array.isArray(anchorSegmentFund.plans[0].segments) && anchorSegmentFund.plans[0].segments.length === 2 && anchorSegmentFund.plans[0].windows === 3 && Math.abs(anchorSegmentFund.totalSelfAmortizedCny - 22.5) < 1e-9 && Math.abs(anchorSegmentFund.totalScheduledCny - 77.5) < 1e-9 && Math.abs(anchorSegmentFund.totalAllocationCny - 100) < 1e-9 && anchorSegmentSpreadOk && Math.abs(scheduledBlockSum(anchorSegmentFund, 'Example Anchored') - 77.5) < 1e-9 && Math.abs((anchorSegmentFund.days['2026-01-15'].amortizedModels[0] || {}).costCny - 5) < 1e-9 && Math.abs((anchorSegmentFund.days['2026-02-25'].amortizedModels[0] || {}).costCny - 10) < 1e-9 && Math.abs((anchorSegmentFund.days['2026-03-20'].amortizedModels[0] || {}).costCny - 7.5) < 1e-9, JSON.stringify({ summary: anchorSegmentFund.plans[0], days: anchorSegmentFund.days }));
const tokenPlanSegments = [
  { startAt: '2026-11-18T00:00:00+08:00', endAt: '2026-12-19T00:00:00+08:00', discountFactor: 0.2 },
  { startAt: '2026-12-19T00:00:00+08:00', endAt: '2027-02-20T00:00:00+08:00', discountFactor: 0.35 },
];
const tokenPlanShape = { name: 'Example Token Plan', price: 194.54, currency: 'CNY', startAt: '2026-11-18', endAt: '2027-02-19', refreshDays: 30, refreshAnchorDay: 19, providerPrefixes: ['example-token-provider'], modelPrefixes: ['example-token-model'], segments: tokenPlanSegments };
const tokenPlanEvents = [
  { id: 'example-token-ev1', day: '2026-12-10', timestamp: Date.parse('2026-12-10T12:00:00+08:00'), provider: 'example-token-provider', model: 'example-token-model', costCny: 40 },
  { id: 'example-token-ev2', day: '2026-12-19', timestamp: Date.parse('2026-12-19T12:00:00+08:00'), provider: 'example-token-provider', model: 'example-token-model', costCny: 20 },
];
const tokenPlanFund = computeFundingAmortization({ plans: [tokenPlanShape], days: [], cnyPerUsd: 7.2, today: '2026-12-22', events: tokenPlanEvents });
const tokenPlanA1 = 194.54 * 31 / 94;
const tokenPlanWindowScheduled = tokenPlanA1 - 8;
const tokenPlanDec18Blocks = ((tokenPlanFund.days['2026-12-18'] || {}).scheduledBlocks || []).filter((block) => block.planName === 'Example Token Plan');
const tokenPlanDec18Cost = tokenPlanDec18Blocks.reduce((sum, block) => sum + (block.costCny || 0), 0);
const tokenPlanSpreadOk = scheduledSpreadOk(tokenPlanFund, 'Example Token Plan', '2026-11-18', '2026-12-18', tokenPlanWindowScheduled);
check('anchored token plan with segments spreads A_w-based scheduled amount across 11-18..12-18 and keeps real amortization', tokenPlanFund.plans[0].refreshAnchorDay === 19 && tokenPlanFund.plans[0].windows === 4 && Array.isArray(tokenPlanFund.plans[0].segments) && tokenPlanFund.plans[0].segments.length === 2 && tokenPlanFund.plans[0].usedPctSources.includes('discount-rate') && tokenPlanSpreadOk && tokenPlanDec18Blocks.length === 1 && Math.abs(tokenPlanDec18Cost - (tokenPlanWindowScheduled - (tokenPlanWindowScheduled / 31) * 30)) < 1e-9 && Math.abs(tokenPlanFund.totalScheduledCny - tokenPlanWindowScheduled) < 1e-9 && Math.abs(scheduledBlockSum(tokenPlanFund, 'Example Token Plan') - tokenPlanWindowScheduled) < 1e-9 && Math.abs(tokenPlanFund.totalSelfAmortizedCny - 15) < 1e-9 && Math.abs((tokenPlanFund.days['2026-12-10'].amortizedSelfCny || 0) - 8) < 1e-9 && Math.abs((tokenPlanFund.days['2026-12-19'].amortizedSelfCny || 0) - 7) < 1e-9, JSON.stringify({ summary: tokenPlanFund.plans[0], dec18: tokenPlanFund.days['2026-12-18'] || null, days: tokenPlanFund.days }));
const ownerShapePlan = { name: 'Example Owner Shape', price: 100, currency: 'CNY', startAt: '2026-11-18', endAt: '2027-02-19', refreshDays: 30, refreshAnchorDay: 19, providerPrefixes: ['example-owner-provider'], modelPrefixes: ['example-owner-model'] };
const ownerAnchored = computeFundingAmortization({ plans: [ownerShapePlan], days: [], cnyPerUsd: 7.2, today: '2027-02-20' });
const ownerAnchorWindows = [['2026-11-18', '2026-12-18', 100 * 31 / 94], ['2026-12-19', '2027-01-18', 100 * 31 / 94], ['2027-01-19', '2027-02-18', 100 * 31 / 94], ['2027-02-19', '2027-02-19', 100 * 1 / 94]];
const ownerAnchorSpreadOk = ownerAnchorWindows.every(([start, end, amount]) => scheduledSpreadOk(ownerAnchored, 'Example Owner Shape', start, end, amount));
const ownerAnchorSum = scheduledBlockSum(ownerAnchored, 'Example Owner Shape');
const ownerAnchorDec17 = ownerAnchored.days['2026-12-17'].scheduledBlocks[0] || {};
check('refreshAnchorDay Owner-shape 94-day plan splits at 19th and spreads scheduled blocks across every window day', ownerAnchored.plans[0].cycleDays === 94 && ownerAnchored.plans[0].refreshAnchorDay === 19 && ownerAnchored.plans[0].windows === 4 && ownerAnchorSpreadOk && ownerAnchorDec17.windowStart === '2026-11-18' && ownerAnchorDec17.windowEnd === '2026-12-18' && ownerAnchorDec17.windowSpan === 31 && Math.abs((ownerAnchorDec17.costCny || 0) - (100 * 31 / 94) / 31) < 1e-9 && Math.abs((ownerAnchored.days['2026-11-18'].scheduledBlocks[0] || {}).costCny - (100 * 31 / 94) / 31) < 1e-9 && Math.abs((ownerAnchored.days['2027-02-19'].scheduledBlocks[0] || {}).costCny - 100 / 94) < 1e-9 && (ownerAnchored.days['2027-02-19'].scheduledBlocks[0] || {}).windowSpan === 1 && Math.abs(ownerAnchored.totalAllocationCny - 100) < 1e-9 && Math.abs(ownerAnchorSum - 100) < 1e-9, JSON.stringify({ windows: ownerAnchored.plans[0].windows, sum: ownerAnchorSum, dec17: ownerAnchorDec17 }));
const ownerFixedPlan = { ...ownerShapePlan }; delete ownerFixedPlan.refreshAnchorDay;
const ownerFixed = computeFundingAmortization({ plans: [ownerFixedPlan], days: [], cnyPerUsd: 7.2, today: '2027-02-20' });
const ownerFixedWindows = [['2026-11-18', '2026-12-17', 100 * 30 / 94], ['2026-12-18', '2027-01-16', 100 * 30 / 94], ['2027-01-17', '2027-02-15', 100 * 30 / 94], ['2027-02-16', '2027-02-19', 100 * 4 / 94]];
const ownerFixedSpreadOk = ownerFixedWindows.every(([start, end, amount]) => scheduledSpreadOk(ownerFixed, 'Example Owner Shape', start, end, amount));
const ownerFixedSum = scheduledBlockSum(ownerFixed, 'Example Owner Shape');
const ownerFixedDec17 = ownerFixed.days['2026-12-17'].scheduledBlocks[0] || {};
check('fixed refreshDays windows unchanged when refreshAnchorDay is omitted', ownerFixed.plans[0].windows === 4 && !('refreshAnchorDay' in ownerFixed.plans[0]) && !('refreshAnchorDay' in normalizeFundingPlans([ownerFixedPlan])[0]) && ownerFixedSpreadOk && ownerFixedDec17.windowStart === '2026-11-18' && ownerFixedDec17.windowEnd === '2026-12-17' && ownerFixedDec17.windowSpan === 30 && Math.abs((ownerFixedDec17.costCny || 0) - (100 * 30 / 94) / 30) < 1e-9 && Math.abs((ownerFixed.days['2026-11-18'].scheduledBlocks[0] || {}).costCny - (100 * 30 / 94) / 30) < 1e-9 && Math.abs((ownerFixed.days['2026-12-18'].scheduledBlocks[0] || {}).costCny - (100 * 30 / 94) / 30) < 1e-9 && Math.abs(ownerFixed.totalAllocationCny - 100) < 1e-9 && Math.abs(ownerFixedSum - 100) < 1e-9, JSON.stringify({ windows: ownerFixed.plans[0].windows, sum: ownerFixedSum, dec17: ownerFixedDec17 }));
const cfgAnchor = createConfigState({}, { ...env, DSH_HOME: path.join(root, 'home-anchor-cfg') });
const anchorOmittedCheck = validateField('fundingPlans', [ownerFixedPlan]);
check('fundingPlans omits refreshAnchorDay when absent', anchorOmittedCheck.ok === true && !('refreshAnchorDay' in anchorOmittedCheck.value[0]));
const badAnchorValues = [['zero', 0], ['above 31', 32], ['negative', -1], ['fraction', 1.5], ['NaN', Number.NaN], ['Infinity', Number.POSITIVE_INFINITY], ['string abc', 'abc'], ['boolean true', true], ['object', {}]];
for (const [label, value] of badAnchorValues) {
  cfgAnchor.set('fundingPlans', [anchorPlanBase]);
  const anchorSnapshot = JSON.stringify(cfgAnchor.config.fundingPlans);
  check('fundingPlans rejects refreshAnchorDay ' + label, validateField('fundingPlans', [{ ...anchorPlanBase, refreshAnchorDay: value }]).ok === false && cfgAnchor.set('fundingPlans', [{ ...anchorPlanBase, refreshAnchorDay: value }]).ok === false && JSON.stringify(cfgAnchor.config.fundingPlans) === anchorSnapshot);
}
for (const value of [1, 19, 31]) {
  const anchorChecked = validateField('fundingPlans', [{ ...anchorPlanBase, refreshAnchorDay: value }]);
  const anchorSet = cfgAnchor.set('fundingPlans', [{ ...anchorPlanBase, refreshAnchorDay: value }]);
  check('fundingPlans accepts and normalizes refreshAnchorDay ' + value, anchorChecked.ok === true && anchorChecked.value[0].refreshAnchorDay === value && anchorSet.ok === true && cfgAnchor.config.fundingPlans[0].refreshAnchorDay === value);
}
// New accounting model fixtures: window cash base A_w, branch-A scaling, mixed segments and cash variance (synthetic example-* only).
const blockCostOn = (fund, day) => (((fund.days || {})[day] || {}).scheduledBlocks || []).reduce((sum, block) => sum + (block.costCny || 0), 0);
const accountingNear = (a, b, tolerance = 1e-9) => Math.abs(a - b) < tolerance;
const singleSegmentPlan = { name: 'Example Single Segment', price: 100, currency: 'CNY', startAt: '2026-12-01', endAt: '2026-12-30', refreshDays: 30, providerPrefixes: ['example-single-provider'], modelPrefixes: ['example-single-model'], segments: [{ startAt: '2026-12-01T00:00:00+08:00', endAt: '2026-12-31T00:00:00+08:00', discountFactor: 220 / 1350, windowQuotaCny: 450 }] };
const singleSegmentA = 450 * 220 / 1350;
const singleSegmentEvents = (costCny, id) => [{ id, day: '2026-12-10', timestamp: Date.parse('2026-12-10T12:00:00+08:00'), provider: 'example-single-provider', model: 'example-single-model', costCny }];
const singleFull = computeFundingAmortization({ plans: [singleSegmentPlan], days: [], cnyPerUsd: 7.2, today: '2026-12-31', events: singleSegmentEvents(450, 'example-single-full') });
const singlePartial = computeFundingAmortization({ plans: [singleSegmentPlan], days: [], cnyPerUsd: 7.2, today: '2026-12-31', events: singleSegmentEvents(180, 'example-single-partial') });
const singleUnused = computeFundingAmortization({ plans: [singleSegmentPlan], days: [], cnyPerUsd: 7.2, today: '2026-12-31' });
const singleBeforeEnd = computeFundingAmortization({ plans: [singleSegmentPlan], days: [], cnyPerUsd: 7.2, today: '2026-12-15', events: singleSegmentEvents(450, 'example-single-open') });
check('single-segment A=Q*r is fully written off when panel usage fills the quota', accountingNear(singleFull.totalAllocationCny, singleSegmentA) && accountingNear(singleFull.plans[0].allocationCny, singleSegmentA) && accountingNear(singleFull.totalSelfAmortizedCny, singleSegmentA) && singleFull.totalScheduledCny === 0 && blockCostOn(singleFull, '2026-12-30') === 0 && accountingNear(singleFull.plans[0].cashVarianceCny, 100 - singleSegmentA), JSON.stringify({ summary: singleFull.plans[0], days: singleFull.days }));
check('single-segment partial usage 180 scales self to 29.333333 and schedules 44', accountingNear(singlePartial.totalAllocationCny, singleSegmentA) && accountingNear(singlePartial.totalSelfAmortizedCny, 180 * 220 / 1350) && accountingNear(singlePartial.totalScheduledCny, singleSegmentA - 180 * 220 / 1350) && scheduledSpreadOk(singlePartial, 'Example Single Segment', '2026-12-01', '2026-12-30', singleSegmentA - 180 * 220 / 1350) && accountingNear(blockCostOn(singlePartial, '2026-12-30'), 44 / 30) && accountingNear(singlePartial.plans[0].cashVarianceCny, 100 - singleSegmentA), JSON.stringify({ summary: singlePartial.plans[0], days: singlePartial.days }));
check('single-segment unused quota schedules the full A=73.333333', accountingNear(singleUnused.totalAllocationCny, singleSegmentA) && singleUnused.totalSelfAmortizedCny === 0 && accountingNear(singleUnused.totalScheduledCny, singleSegmentA) && scheduledSpreadOk(singleUnused, 'Example Single Segment', '2026-12-01', '2026-12-30', singleSegmentA) && accountingNear(blockCostOn(singleUnused, '2026-12-30'), singleSegmentA / 30), JSON.stringify({ summary: singleUnused.plans[0], days: singleUnused.days }));
check('single-segment window before wEnd schedules nothing', accountingNear(singleBeforeEnd.totalAllocationCny, singleSegmentA) && accountingNear(singleBeforeEnd.totalSelfAmortizedCny, singleSegmentA) && singleBeforeEnd.totalScheduledCny === 0 && blockCostOn(singleBeforeEnd, '2026-12-30') === 0 && Object.values(singleBeforeEnd.days).every((day) => (day.scheduledBlocks || []).length === 0), JSON.stringify({ summary: singleBeforeEnd.plans[0], days: singleBeforeEnd.days }));
const w1R1 = 110 / 600; const w1R2 = 220 / 1350;
const w1Segments = [
  { startAt: '2026-11-18T00:00:00+08:00', endAt: '2026-12-16T18:52:55+08:00', discountFactor: w1R1, windowQuotaCny: 200 },
  { startAt: '2026-12-16T18:52:55+08:00', endAt: '2027-02-20T00:00:00+08:00', discountFactor: w1R2, windowQuotaCny: 450 },
];
const w1Plan = { name: 'Example W1 Token Plan', price: 194.54, currency: 'CNY', startAt: '2026-11-18', endAt: '2027-02-19', refreshDays: 30, refreshAnchorDay: 19, providerPrefixes: ['example-w1-provider'], modelPrefixes: ['example-w1-model'], segments: w1Segments };
const w1StartMs = Date.parse('2026-11-18T00:00:00+08:00'); const w1EndExclMs = Date.parse('2026-12-19T00:00:00+08:00'); const w1BoundaryMs = Date.parse('2026-12-16T18:52:55+08:00');
const w1A = 200 * w1R1 + Math.max(0, 450 - 200) * ((w1EndExclMs - w1BoundaryMs) / (w1EndExclMs - w1StartMs)) * w1R2;
const w1ExpectedAllocation = w1A + 450 * w1R2 + 450 * w1R2;
const w1Event = (id, day, costCny) => ({ id, day, timestamp: Date.parse(day + 'T12:00:00+08:00'), provider: 'example-w1-provider', model: 'example-w1-model', costCny });
const w1NoEvents = computeFundingAmortization({ plans: [w1Plan], days: [], cnyPerUsd: 7.2, today: '2027-02-20' });
const w1Full = computeFundingAmortization({ plans: [w1Plan], days: [], cnyPerUsd: 7.2, today: '2027-02-20', events: [w1Event('example-w1-full-a', '2026-12-01', 200), w1Event('example-w1-full-b', '2026-12-17', 450)] });
const w1OldSegFull = computeFundingAmortization({ plans: [w1Plan], days: [], cnyPerUsd: 7.2, today: '2027-02-20', events: [w1Event('example-w1-old-full', '2026-12-01', 200)] });
check('W1 mixed window A_w is 39.575361 and both segments unused schedules 39.575361 on 12-18', accountingNear(w1A, 39.575361, 1e-6) && accountingNear(w1NoEvents.plans[0].allocationCny, w1ExpectedAllocation) && accountingNear(w1NoEvents.totalAllocationCny, w1ExpectedAllocation) && accountingNear(w1NoEvents.plans[0].cashVarianceCny, 194.54 - w1ExpectedAllocation) && accountingNear(w1NoEvents.totalCashVarianceCny, 194.54 - w1ExpectedAllocation) && accountingNear(w1NoEvents.plans[0].cashVarianceCny, 8.297972, 1e-6) && accountingNear(w1NoEvents.plans[0].allocationCny, 186.242028, 1e-6) && w1NoEvents.plans[0].windows === 4 && scheduledSpreadOk(w1NoEvents, 'Example W1 Token Plan', '2026-11-18', '2026-12-18', w1A) && scheduledSpreadOk(w1NoEvents, 'Example W1 Token Plan', '2026-12-19', '2027-01-18', 450 * w1R2) && scheduledSpreadOk(w1NoEvents, 'Example W1 Token Plan', '2027-01-19', '2027-02-18', 450 * w1R2) && accountingNear(blockCostOn(w1NoEvents, '2026-12-18'), w1A / 31) && accountingNear(blockCostOn(w1NoEvents, '2026-12-19'), 450 * w1R2 / 31) && blockCostOn(w1NoEvents, '2027-02-19') === 0 && accountingNear(w1NoEvents.totalScheduledCny, w1ExpectedAllocation), JSON.stringify({ summary: w1NoEvents.plans[0], days: w1NoEvents.days }));
check('W1 both segments fully used leaves no scheduled block', blockCostOn(w1Full, '2026-12-18') === 0 && accountingNear(w1Full.totalSelfAmortizedCny, 200 * w1R1 + 450 * w1R2) && accountingNear(w1Full.plans[0].allocationCny, w1ExpectedAllocation), JSON.stringify({ summary: w1Full.plans[0], days: w1Full.days }));
check('W1 old segment full with unused supplemental quota schedules 2.908695 on 12-18', scheduledSpreadOk(w1OldSegFull, 'Example W1 Token Plan', '2026-11-18', '2026-12-18', w1A - 200 * w1R1) && accountingNear(blockCostOn(w1OldSegFull, '2026-12-18'), (w1A - 200 * w1R1) / 31) && accountingNear(w1A - 200 * w1R1, 2.908695, 1e-6) && accountingNear(w1OldSegFull.totalSelfAmortizedCny, 200 * w1R1) && accountingNear(w1OldSegFull.totalScheduledCny, w1ExpectedAllocation - 200 * w1R1) && blockCostOn(w1OldSegFull, '2027-02-19') === 0, JSON.stringify({ summary: w1OldSegFull.plans[0], days: w1OldSegFull.days }));
const w1BranchEvents = [w1Event('example-w1-branch-a', '2026-12-01', 30), w1Event('example-w1-branch-b', '2026-12-17', 60)];
const w1RawA = 30 * w1R1; const w1RawB = 60 * w1R2; const w1RawSum = w1RawA + w1RawB;
const w1P100 = computeFundingAmortization({ plans: [{ ...w1Plan, windowUsedPct: { '2026-11-18': 100 } }], days: [], cnyPerUsd: 7.2, today: '2027-02-20', events: w1BranchEvents });
const w1P40 = computeFundingAmortization({ plans: [{ ...w1Plan, windowUsedPct: { '2026-11-18': 40 } }], days: [], cnyPerUsd: 7.2, today: '2027-02-20', events: w1BranchEvents });
const w1P0 = computeFundingAmortization({ plans: [{ ...w1Plan, windowUsedPct: { '2026-11-18': 0 } }], days: [], cnyPerUsd: 7.2, today: '2027-02-20', events: w1BranchEvents });
const w1BranchCost = (fund, day) => (((fund.days[day] || {}).amortizedModels || [])[0] || {}).costCny || 0;
check('branch A p=100 sets self=A_w, schedules zero and preserves rawSelf r1:r2 ratio', w1P100.plans[0].usedPctSources.includes('discount-rate') && w1P100.plans[0].usedPctSources.includes('window') && accountingNear(w1P100.totalSelfAmortizedCny, w1A) && blockCostOn(w1P100, '2026-12-18') === 0 && accountingNear(w1BranchCost(w1P100, '2026-12-01'), w1RawA * (w1A / w1RawSum)) && accountingNear(w1BranchCost(w1P100, '2026-12-17'), w1RawB * (w1A / w1RawSum)) && accountingNear(w1BranchCost(w1P100, '2026-12-01') / w1BranchCost(w1P100, '2026-12-17'), w1RawA / w1RawB), JSON.stringify({ summary: w1P100.plans[0], days: w1P100.days }));
check('branch A p=40 sets self=A_w*0.4 and schedules A_w*0.6', w1P40.plans[0].usedPctSources.includes('discount-rate') && w1P40.plans[0].usedPctSources.includes('window') && accountingNear(w1P40.totalSelfAmortizedCny, w1A * 0.4) && scheduledSpreadOk(w1P40, 'Example W1 Token Plan', '2026-11-18', '2026-12-18', w1A * 0.6) && accountingNear(blockCostOn(w1P40, '2026-12-18'), w1A * 0.6 / 31) && accountingNear(w1BranchCost(w1P40, '2026-12-01'), w1RawA * (w1A * 0.4 / w1RawSum)) && accountingNear(w1BranchCost(w1P40, '2026-12-17'), w1RawB * (w1A * 0.4 / w1RawSum)), JSON.stringify({ summary: w1P40.plans[0], days: w1P40.days }));
check('branch A p=0 sets self=0 and schedules A_w', w1P0.plans[0].usedPctSources.includes('discount-rate') && w1P0.plans[0].usedPctSources.includes('window') && w1P0.totalSelfAmortizedCny === 0 && scheduledSpreadOk(w1P0, 'Example W1 Token Plan', '2026-11-18', '2026-12-18', w1A) && scheduledSpreadOk(w1P0, 'Example W1 Token Plan', '2026-12-19', '2027-01-18', 450 * w1R2) && scheduledSpreadOk(w1P0, 'Example W1 Token Plan', '2027-01-19', '2027-02-18', 450 * w1R2) && accountingNear(blockCostOn(w1P0, '2026-12-18'), w1A / 31) && accountingNear(w1P0.totalScheduledCny, w1A + 450 * w1R2 + 450 * w1R2), JSON.stringify({ summary: w1P0.plans[0], days: w1P0.days }));
const tailPlan = { name: 'Example Tail Plan', price: 300, currency: 'CNY', startAt: '2026-01-10', endAt: '2026-03-09', refreshDays: 30, refreshAnchorDay: 19, providerPrefixes: ['example-tail-provider'], modelPrefixes: ['example-tail-model'], segments: [{ startAt: '2026-01-10T00:00:00+08:00', endAt: '2026-03-10T00:00:00+08:00', discountFactor: 0.5, windowQuotaCny: 280 }] };
const tailFund = computeFundingAmortization({ plans: [tailPlan], days: [], cnyPerUsd: 7.2, today: '2026-04-01' });
check('anchored non-single-day truncated tail window prorates A by span/naturalSpan', tailFund.plans[0].windows === 2 && accountingNear(tailFund.plans[0].allocationCny, 235) && scheduledSpreadOk(tailFund, 'Example Tail Plan', '2026-01-10', '2026-02-18', 140) && scheduledSpreadOk(tailFund, 'Example Tail Plan', '2026-02-19', '2026-03-09', 95) && accountingNear(blockCostOn(tailFund, '2026-02-18'), 140 / 40) && accountingNear(blockCostOn(tailFund, '2026-03-09'), 95 / 19) && blockCostOn(tailFund, '2026-03-18') === 0 && accountingNear(tailFund.totalScheduledCny, 235) && accountingNear(tailFund.plans[0].cashVarianceCny, 65) && accountingNear(tailFund.totalCashVarianceCny, 65), JSON.stringify({ summary: tailFund.plans[0], days: tailFund.days }));
const secondLevelPlan = { name: 'Example Second Level', price: 150, currency: 'CNY', startAt: '2026-12-01', endAt: '2026-12-30', refreshDays: 30, providerPrefixes: ['example-level-provider'], modelPrefixes: ['example-level-model'], quotaTotal: 500, quotaValueCny: 0.4, discountFactor: 0.5 };
const secondLevelFund = computeFundingAmortization({ plans: [secondLevelPlan], days: [], cnyPerUsd: 7.2, today: '2026-12-31' });
check('discountFactor A falls back to quotaTotal*quotaValueCny*discountFactor before price', accountingNear(secondLevelFund.totalAllocationCny, 100) && accountingNear(secondLevelFund.plans[0].allocationCny, 100) && accountingNear(secondLevelFund.totalScheduledCny, 100) && scheduledSpreadOk(secondLevelFund, 'Example Second Level', '2026-12-01', '2026-12-30', 100) && accountingNear(blockCostOn(secondLevelFund, '2026-12-30'), 100 / 30) && accountingNear(secondLevelFund.plans[0].cashVarianceCny, 50) && accountingNear(secondLevelFund.totalCashVarianceCny, 50), JSON.stringify({ summary: secondLevelFund.plans[0], days: secondLevelFund.days }));
const thirdLevelPlan = { name: 'Example Third Level', price: 120, currency: 'CNY', startAt: '2026-12-01', endAt: '2026-12-10', refreshDays: 4, providerPrefixes: ['example-level-provider'], modelPrefixes: ['example-level-model'], discountFactor: 0.5 };
const thirdLevelFund = computeFundingAmortization({ plans: [thirdLevelPlan], days: [], cnyPerUsd: 7.2, today: '2026-12-31' });
check('discountFactor A falls back to price*span/dayCount per window', accountingNear(thirdLevelFund.plans[0].allocationCny, 120) && scheduledSpreadOk(thirdLevelFund, 'Example Third Level', '2026-12-01', '2026-12-04', 48) && scheduledSpreadOk(thirdLevelFund, 'Example Third Level', '2026-12-05', '2026-12-08', 48) && scheduledSpreadOk(thirdLevelFund, 'Example Third Level', '2026-12-09', '2026-12-10', 24) && accountingNear(blockCostOn(thirdLevelFund, '2026-12-04'), 12) && accountingNear(blockCostOn(thirdLevelFund, '2026-12-08'), 12) && accountingNear(blockCostOn(thirdLevelFund, '2026-12-10'), 12) && accountingNear(thirdLevelFund.totalScheduledCny, 120) && accountingNear(thirdLevelFund.plans[0].cashVarianceCny, 0) && accountingNear(thirdLevelFund.totalCashVarianceCny, 0), JSON.stringify({ summary: thirdLevelFund.plans[0], days: thirdLevelFund.days }));
const windowQuotaValidPlan = { name: 'Example Quota Plan', price: 100, currency: 'CNY', startAt: '2026-12-01', endAt: '2026-12-30', refreshDays: 30, providerPrefixes: ['example-quota-provider'], modelPrefixes: ['example-quota-model'], segments: [{ startAt: '2026-12-01T00:00:00+08:00', endAt: '2026-12-31T00:00:00+08:00', discountFactor: 0.5, windowQuotaCny: 200 }] };
const cfgWindowQuota = createConfigState({}, { ...env, DSH_HOME: path.join(root, 'home-window-quota-cfg') });
const quotaSetValid = cfgWindowQuota.set('fundingPlans', [windowQuotaValidPlan]);
const quotaOmittedCheck = validateField('fundingPlans', [{ ...windowQuotaValidPlan, segments: [{ startAt: '2026-12-01T00:00:00+08:00', endAt: '2026-12-31T00:00:00+08:00', discountFactor: 0.5 }] }]);
check('fundingPlans accepts positive segment windowQuotaCny and optional omission', quotaSetValid.ok === true && cfgWindowQuota.config.fundingPlans[0].segments[0].windowQuotaCny === 200 && quotaOmittedCheck.ok === true && !('windowQuotaCny' in quotaOmittedCheck.value[0].segments[0]), JSON.stringify({ config: cfgWindowQuota.config.fundingPlans[0], omitted: quotaOmittedCheck }));
const quotaSnapshot = JSON.stringify(cfgWindowQuota.config.fundingPlans);
const badWindowQuotaValues = [['null', null], ['zero', 0], ['negative', -10], ['NaN', Number.NaN], ['Infinity', Number.POSITIVE_INFINITY], ['numeric string', '200'], ['boolean true', true]];
for (const [label, value] of badWindowQuotaValues) {
  const badQuotaPlan = { ...windowQuotaValidPlan, segments: [{ ...windowQuotaValidPlan.segments[0], windowQuotaCny: value }] };
  check('fundingPlans rejects segment windowQuotaCny ' + label, validateField('fundingPlans', [badQuotaPlan]).ok === false && cfgWindowQuota.set('fundingPlans', [badQuotaPlan]).ok === false && JSON.stringify(cfgWindowQuota.config.fundingPlans) === quotaSnapshot);
}
const spreadPlan7 = { name: 'Example Spread 7d', price: 27.54, currency: 'CNY', startAt: '2026-12-01', endAt: '2026-12-07', refreshDays: 7, providerPrefixes: ['example-spread-provider'], modelPrefixes: ['example-spread-model'] };
const spread7 = computeFundingAmortization({ plans: [spreadPlan7], days: [], cnyPerUsd: 7.2, today: '2026-12-31' });
check('7-day window spreads scheduled across all zero-call days with remainder on window end', scheduledSpreadOk(spread7, 'Example Spread 7d', '2026-12-01', '2026-12-07', 27.54) && (spread7.days['2026-12-07'].scheduledBlocks || []).length === 1 && (spread7.days['2026-12-01'].scheduledBlocks || []).length === 1 && accountingNear(scheduledBlockSum(spread7, 'Example Spread 7d'), 27.54) && accountingNear(spread7.totalScheduledCny, 27.54), JSON.stringify({ days: spread7.days }));
const spreadOpen = computeFundingAmortization({ plans: [spreadPlan7], days: [], cnyPerUsd: 7.2, today: '2026-12-03' });
check('open window produces no scheduled blocks before rotation', spreadOpen.totalScheduledCny === 0 && Object.values(spreadOpen.days || {}).every((bucket) => (bucket.scheduledBlocks || []).length === 0));
const multiPlanA = { ...spreadPlan7, name: 'Example Multi A', price: 7, endAt: '2026-12-03' };
const multiPlanB = { ...spreadPlan7, name: 'Example Multi B', price: 14, endAt: '2026-12-03' };
const multiSpread = computeFundingAmortization({ plans: [multiPlanA, multiPlanB], days: [], cnyPerUsd: 7.2, today: '2026-12-31' });
const spreadMultiDay = multiSpread.days['2026-12-03'] || {};
check('multiple closed plans on same day each add one scheduled block and sum daily recognition', (spreadMultiDay.scheduledBlocks || []).length === 2 && accountingNear(spreadMultiDay.amortizedScheduledCny, (spreadMultiDay.scheduledBlocks || []).reduce((n, b) => n + (b.costCny || 0), 0)) && accountingNear(multiSpread.totalScheduledCny, 21), JSON.stringify(spreadMultiDay));
const singleSpanPlan = { ...spreadPlan7, name: 'Example Single Span', price: 5, endAt: '2026-12-01', refreshDays: 1 };
const singleSpan = computeFundingAmortization({ plans: [singleSpanPlan], days: [], cnyPerUsd: 7.2, today: '2026-12-02' });
const singleBlock = ((singleSpan.days['2026-12-01'] || {}).scheduledBlocks || [])[0] || {};
check('single-day window keeps full scheduled block with window metadata', accountingNear(singleBlock.costCny, 5) && singleBlock.windowStart === '2026-12-01' && singleBlock.windowEnd === '2026-12-01' && singleBlock.windowSpan === 1 && accountingNear(singleBlock.windowScheduledCny, 5) && accountingNear(singleSpan.totalScheduledCny, 5), JSON.stringify(singleBlock));
// === Unified platform integration fixtures: read model, issues, platform service, grant channel, config persistence ===
const readState = createConfigState({}, env);
const readActions = createDashboardActions({ state: readState, envProvider: () => env });
const readModel = await readActions.getReadModel();
const sectionSchemas = {
  'budget.sessions': 'dsh-budget-officer/budget.sessions@1',
  'budget.usage': 'dsh-budget-officer/budget.usage@1',
  'budget.pricing': 'dsh-budget-officer/budget.pricing@1',
  'budget.funding': 'dsh-budget-officer/budget.funding@1',
  'budget.adapters': 'dsh-budget-officer/budget.adapters@1',
  'budget.issues': 'dsh-budget-officer/budget.issues@1',
};
check('read model exposes every versioned section through kit createSection', readModel && readModel.schema === 'dsh-officer-platform/read-model@1' && readModel.officerId === 'budget-officer' && Object.entries(sectionSchemas).every(([id, schema]) => readModel.sections[id] && readModel.sections[id].schema === schema && typeof readModel.sections[id].observedAt === 'string' && typeof readModel.sections[id].stale === 'boolean' && typeof readModel.sections[id].status === 'string' && typeof readModel.sections[id].source === 'string' && Array.isArray(readModel.sections[id].issues)), JSON.stringify(Object.keys(readModel ? readModel.sections : {})));
const sessionsSection = readModel.sections['budget.sessions'];
const goodSession = sessionsSection.data.sessions.find((item) => item.sessionId === 'session-good');
const overSession = sessionsSection.data.sessions.find((item) => item.sessionId === 'session-over');
const sessionShapeOk = Boolean(goodSession)
  && typeof goodSession.sessionId === 'string' && typeof goodSession.title === 'string'
  && typeof goodSession.usedWeighted === 'number' && typeof goodSession.granted === 'number'
  && typeof goodSession.remaining === 'number' && (goodSession.pct === null || typeof goodSession.pct === 'number')
  && typeof goodSession.overBudget === 'boolean' && typeof goodSession.overThreshold === 'boolean'
  && Object.prototype.hasOwnProperty.call(goodSession, 'updatedAt') && typeof goodSession.active === 'boolean'
  && goodSession.unit === 'weightedTokens' && goodSession.source === 'budget-watch';
check('budget.sessions normalizes budget-watch records and summary', sessionsSection.status === 'ok' && sessionsSection.stale === false && sessionsSection.source === 'budget-watch' && sessionShapeOk && overSession && overSession.overBudget === true && overSession.remaining === 0 && sessionsSection.data.summary && typeof sessionsSection.data.summary === 'object', JSON.stringify({ goodSession, overSession }));
check('read model sections carry usage, pricing, funding, adapters and issues data', Array.isArray(readModel.sections['budget.usage'].data.balances) && readModel.sections['budget.usage'].data.usage && typeof readModel.sections['budget.usage'].data.usage === 'object' && Array.isArray(readModel.sections['budget.usage'].data.plans) && readModel.sections['budget.pricing'].data && readModel.sections['budget.funding'].data.schemes && typeof readModel.sections['budget.funding'].data.schemes.activeSchemeId === 'string' && Array.isArray(readModel.sections['budget.funding'].data.fundingPlans) && Array.isArray(readModel.sections['budget.adapters'].data.adapters) && Array.isArray(readModel.sections['budget.adapters'].data.suggestions) && Array.isArray(readModel.sections['budget.issues'].data.anomalies) && Array.isArray(readModel.sections['budget.issues'].data.issues));
const emptyReadHome = path.join(root, 'home-read-empty');
fs.mkdirSync(emptyReadHome, { recursive: true });
const staleReadEnv = { ...env, DSH_HOME: emptyReadHome };
const staleActions = createDashboardActions({ state: createConfigState({}, staleReadEnv), envProvider: () => staleReadEnv });
const staleModel = await staleActions.getReadModel();
const staleSessions = staleModel.sections['budget.sessions'];
check('read model marks unavailable adapter data stale and degraded without adapter issues', staleSessions.stale === true && staleSessions.status === 'unavailable' && staleModel.status === 'degraded' && !staleModel.issues.some((issue) => issue.code === 'E_ADAPTER_UNAVAILABLE'), JSON.stringify({ status: staleSessions.status, stale: staleSessions.stale }));
const issueShapeOk = (issue) => Boolean(issue) && issue.schema === DIAGNOSTIC_SCHEMA && issue.redacted === true && typeof issue.code === 'string' && issue.user && typeof issue.user === 'object' && issue.user.title && issue.user.summary && Array.isArray(issue.user.nextSteps) && issue.developer && typeof issue.developer === 'object' && issue.llm && typeof issue.llm.summary === 'string' && issue.llm.facts && typeof issue.llm.facts === 'object';
const overviewRead = await readActions.overview();
check('overview carries changelog section inline to avoid a second request', Boolean(overviewRead.changelog) && overviewRead.changelog.schema === 'dsh-officer-kit/officer.changelog@1' && overviewRead.changelog.status === 'ok' && Array.isArray(overviewRead.changelog.data && overviewRead.changelog.data.entries) && overviewRead.changelog.data.entries.length > 0);
check('overview issues exclude budget-over/adapter/controller issues', Array.isArray(overviewRead.issues) && overviewRead.issues.every(issueShapeOk) && !overviewRead.issues.some((issue) => issue.code === 'E_BUDGET_OVER' || issue.code === 'E_BUDGET_THRESHOLD' || issue.code === 'E_ADAPTER_UNAVAILABLE' || issue.code === 'E_ADAPTER_DISABLED' || issue.code === 'E_CONTROLLER_OVERLAP') && overviewRead.issues.every((issue) => ['E_PLAN_ERROR', 'E_PRICE_CATALOG', 'E_PROBE_FAILED', 'E_CHANGELOG_READ'].includes(issue.code)), JSON.stringify(overviewRead.issues.map((issue) => ({ code: issue.code, source: issue.source }))));
const grantAction = overviewRead.actions.find((item) => item.id === 'grant');
const probeAction = overviewRead.actions.find((item) => item.id === 'probe');
const applyAction = overviewRead.actions.find((item) => item.id === 'scheme-apply');
check('overview exposes kit action descriptors with availability and degradation notes', ['grant', 'probe', 'scheme-apply'].every((id) => overviewRead.actions.some((item) => item.id === id)) && [grantAction, probeAction, applyAction].every((item) => item && item.schema === 'dsh-officer-kit/action-descriptor@1' && ['ready', 'disabled', 'hidden'].includes(item.availability) && item.label && item.description) && grantAction.availability === 'ready' && /budgetWatch service|loopback HTTP/.test(JSON.stringify(grantAction.description)), JSON.stringify(overviewRead.actions.map((item) => ({ id: item.id, availability: item.availability }))));
const registeredTools = {};
const fakePluginCtx = {
  effect(fn) { const disposer = fn(); return typeof disposer === 'function' ? disposer : () => {}; },
  tools: { register(tool) { registeredTools[tool.name] = tool; return () => {}; } },
  get() { return undefined; },
  provide() {},
  plugin() {},
};
const savedEnvForTools = { DSH_HOME: process.env.DSH_HOME, DSH_PROFILE_DIR: process.env.DSH_PROFILE_DIR, DSH_BUDGET_OFFICER_OFFLINE: process.env.DSH_BUDGET_OFFICER_OFFLINE };
process.env.DSH_HOME = home;
process.env.DSH_PROFILE_DIR = profile;
process.env.DSH_BUDGET_OFFICER_OFFLINE = '1';
let statusToolOut; let convertToolOut; let configToolOut;
try {
  applyOfficerPlugin(fakePluginCtx, {});
  statusToolOut = await registeredTools['budget_officer_status'].execute();
  convertToolOut = await registeredTools['budget_officer_convert'].execute({ amount: 10, unit: 'CNY' });
  configToolOut = await registeredTools['budget_officer_config'].execute({ action: 'list' });
} finally {
  for (const [key, value] of Object.entries(savedEnvForTools)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
}
check('status, convert and config model tools carry tri-party issues arrays', [statusToolOut, convertToolOut, configToolOut].every((out) => out && Array.isArray(out.issues) && out.issues.every(issueShapeOk)) && statusToolOut.issues.length > 0 && convertToolOut.issues.length > 0 && configToolOut.issues.length > 0, JSON.stringify({ status: statusToolOut && statusToolOut.issues && statusToolOut.issues.length, convert: convertToolOut && convertToolOut.issues && convertToolOut.issues.length, config: configToolOut && configToolOut.issues && configToolOut.issues.length }));
const platformCtx = { provide() {}, effect(fn) { fn(); } };
let platformSnapshotCalls = 0;
const platformRegistration = registerOfficerPlatform(platformCtx, {
  officerId: 'budget-officer', version: '0.1.0', displayName: 'Budget Officer', capabilities: ['budget.sessions'],
  getSnapshot: () => { platformSnapshotCalls += 1; return readActions.getReadModel(); },
  getSection: (sectionId) => readActions.getSection(sectionId),
});
const platformService = getOfficerPlatformService(platformCtx);
const platformSection = await platformService.getSection('budget-officer', 'budget.sessions', { expectedSchema: 'dsh-budget-officer/budget.sessions@1' });
const sectionWithoutSnapshot = platformSnapshotCalls === 0;
const unknownSection = await readActions.getSection('budget.nope');
const platformSnapshot = await platformService.getSnapshot('budget-officer');
check('platform service registers budget-officer and serves read model sections on demand', Boolean(platformService) && typeof platformService.getSection === 'function' && platformSnapshot && platformSnapshot.officerId === 'budget-officer' && platformSection.ok === true && platformSection.schema === 'dsh-budget-officer/budget.sessions@1' && platformSection.data.sessions.length > 0 && platformService.describe().officers.some((item) => item.officerId === 'budget-officer') && Boolean(platformRegistration && typeof platformRegistration.publish === 'function'), JSON.stringify({ officers: platformService ? platformService.describe().officers : [] }));
check('budget.sessions getSection is lightweight and does not trigger full getSnapshot overview', sectionWithoutSnapshot && platformSnapshotCalls === 1 && unknownSection === undefined && platformSection.data && Array.isArray(platformSection.data.sessions), JSON.stringify({ sectionWithoutSnapshot, platformSnapshotCalls }));
const fakeWeb2 = { handlers: {}, register(def) { this.handlers[def.path] = def.handler; return () => {}; } };
mountRoutes(fakeWeb2, readActions);
const callReadModelRoute = async (routePath, method = 'GET') => {
  const request = new EventEmitter();
  request.method = method; request.headers = {}; request.url = routePath; request.destroy = () => {};
  const response = { status: 0, body: '', writeHead(status) { this.status = status; }, end(chunk) { this.body = String(chunk || ''); } };
  const pending = fakeWeb2.handlers[routePath](request, response);
  request.emit('end');
  await pending;
  return { status: response.status, body: response.body };
};
const readModelRoute = await callReadModelRoute('/budget-officer/api/read-model');
const readModelBody = JSON.parse(readModelRoute.body || '{}');
check('GET /budget-officer/api/read-model returns the same read model contract', readModelRoute.status === 200 && readModelBody.schema === 'dsh-officer-platform/read-model@1' && readModelBody.officerId === 'budget-officer' && readModelBody.sections && readModelBody.sections['budget.sessions'] && readModelBody.sections['budget.sessions'].schema === 'dsh-budget-officer/budget.sessions@1' && Array.isArray(readModelBody.issues), readModelRoute.body.slice(0, 300));
const changelogSection = readModelBody.sections && readModelBody.sections['officer.changelog'];
check('read model exposes officer.changelog section from package changelog.json', Boolean(changelogSection) && changelogSection.schema === 'dsh-officer-kit/officer.changelog@1' && changelogSection.status === 'ok' && changelogSection.data && changelogSection.data.plugin === '@dinwlooc/dsh-budget-officer' && changelogSection.data.currentVersion === '0.1.0' && Array.isArray(changelogSection.data.entries) && changelogSection.data.entries.some((entry) => entry.version === '0.1.0') && changelogSection.data.entries.some((entry) => entry.version === '0.1.0') && !readModelBody.issues.some((issue) => String(issue.code || '').startsWith('E_CHANGELOG')), JSON.stringify({ status: changelogSection && changelogSection.status, currentVersion: changelogSection && changelogSection.data && changelogSection.data.currentVersion, issues: readModelBody.issues.map((issue) => issue.code) }));
const changelogRoute = await callReadModelRoute('/budget-officer/api/changelog');
const changelogBody = JSON.parse(changelogRoute.body || '{}');
check('GET /budget-officer/api/changelog returns ok with officer.changelog section', changelogRoute.status === 200 && changelogBody.ok === true && changelogBody.section && changelogBody.section.schema === 'dsh-officer-kit/officer.changelog@1' && changelogBody.section.status === 'ok' && changelogBody.section.data && changelogBody.section.data.plugin === '@dinwlooc/dsh-budget-officer' && Array.isArray(changelogBody.section.data.entries) && changelogBody.section.data.entries.length > 0, changelogRoute.body.slice(0, 300));
const badChangelogFile = path.join(root, 'bad-changelog.json');
fs.writeFileSync(badChangelogFile, '{"schema":"dsh-officer-kit/changelog@1","entries":[{');
const badChangelogActions = createDashboardActions({ state: readState, envProvider: () => env, changelogFile: badChangelogFile });
const badChangelogOverview = await badChangelogActions.overview();
const badChangelogModel = await badChangelogActions.getReadModel();
const badChangelogSection = badChangelogModel.sections['officer.changelog'];
const badChangelogResult = await badChangelogActions.getChangelog();
check('invalid changelog degrades to DiagnosticIssue without blocking overview', badChangelogOverview.ok === true && Array.isArray(badChangelogOverview.issues) && badChangelogOverview.issues.some((issue) => issue.code === 'E_CHANGELOG_READ' && issueShapeOk(issue)) && badChangelogModel.issues.some((issue) => issue.code === 'E_CHANGELOG_READ') && badChangelogSection && badChangelogSection.schema === 'dsh-officer-kit/officer.changelog@1' && badChangelogSection.status === 'unavailable' && Array.isArray(badChangelogSection.issues) && badChangelogSection.issues.some((issue) => issue.code === 'E_CHANGELOG_READ'), JSON.stringify({ ok: badChangelogOverview.ok, issues: badChangelogOverview.issues.map((issue) => issue.code), sectionStatus: badChangelogSection && badChangelogSection.status }));
check('changelog endpoint still returns ok:true with degraded section on invalid file', badChangelogResult.ok === true && badChangelogResult.section && badChangelogResult.section.status === 'unavailable' && badChangelogResult.section.issues.some((issue) => issue.code === 'E_CHANGELOG_READ'), JSON.stringify({ ok: badChangelogResult.ok, status: badChangelogResult.section && badChangelogResult.section.status }));
const changelogCardTree = internals.ChangelogCard({ section: changelogBody.section, t: (key) => internals.zh[key] || key });
const changelogCardNodes = [];
collectInto(changelogCardNodes, changelogCardTree);
const changelogCardText = changelogCardNodes.flatMap((node) => (node.children || []).filter((child) => typeof child === 'string')).join('|');
check('plugin changelog card renders section entries', changelogCardText.includes('插件更新日志') && changelogCardText.includes('0.1.0') && changelogCardText.includes('预算官集成与联动选型'), changelogCardText.slice(0, 300));
let serviceGrantPayload = null;
const serviceGrantActions = createDashboardActions({
  state: createConfigState({}, env), envProvider: () => env,
  serviceProbe: (serviceName) => (serviceName === 'budgetWatch' ? { grant: async (payload) => { serviceGrantPayload = payload; return { ok: true, granted: payload.amount }; } } : undefined),
});
const serviceGrant = await serviceGrantActions.grantBudget({ sessionId: 'session-good', amount: 25, unit: 'weightedTokens' }, '127.0.0.1:4321');
check('grantBudget prefers budgetWatch service.grant when available', serviceGrant.ok === true && serviceGrant.transport === 'service' && serviceGrant.granted === 25 && serviceGrantPayload && serviceGrantPayload.amount === 25, JSON.stringify(serviceGrant));
let fallbackFetchUrl = null;
const originalGrantFetch = globalThis.fetch;
try {
  globalThis.fetch = async (url) => { fallbackFetchUrl = String(url); return { ok: true, status: 200, json: async () => ({ ok: true, via: 'http' }) }; };
  const fallbackGrantActions = createDashboardActions({ state: createConfigState({}, env), envProvider: () => env, serviceProbe: () => undefined });
  const fallbackGrant = await fallbackGrantActions.grantBudget({ sessionId: 'session-good', amount: 10, unit: 'weightedTokens' }, '127.0.0.1:4321');
  const missingMethodActions = createDashboardActions({ state: createConfigState({}, env), envProvider: () => env, serviceProbe: (serviceName) => (serviceName === 'budgetWatch' ? {} : undefined) });
  const missingMethodGrant = await missingMethodActions.grantBudget({ sessionId: 'session-good', amount: 10, unit: 'weightedTokens' }, '127.0.0.1:4321');
  check('grantBudget falls back to loopback HTTP only when service is unavailable and reports degraded reason', fallbackGrant.ok === true && fallbackGrant.transport === 'http-fallback' && fallbackGrant.degraded === true && /service unavailable/.test(fallbackGrant.fallbackReason) && fallbackGrant.via === 'http' && fallbackFetchUrl === 'http://127.0.0.1:4321/api/budget-watch/grant' && Array.isArray(fallbackGrant.issues) && fallbackGrant.issues.every(issueShapeOk) && fallbackGrant.issues.some((issue) => issue.code === 'E_GRANT_HTTP_FALLBACK') && missingMethodGrant.transport === 'http-fallback' && /missing grant method/.test(missingMethodGrant.fallbackReason), JSON.stringify({ fallbackGrant, missingMethodGrant, fallbackFetchUrl }));
} finally { globalThis.fetch = originalGrantFetch; }
const homePersist = path.join(root, 'home-config-persist');
const persistEnv = { DSH_HOME: homePersist };
const persistState = createConfigState({ displayCurrency: 'USD' }, persistEnv);
const persistSet = persistState.set('cnyPerUsd', 8.4);
const persistProbe = persistState.set('probe', { noiseFloor: 0.03, dailyLimit: 4 });
const configDisk = JSON.parse(fs.readFileSync(path.join(homePersist, 'budget-officer', 'config.json'), 'utf8'));
const reloadState = createConfigState({ displayCurrency: 'CNY' }, persistEnv);
check('config persists through kit store and reads back with persisted source', persistSet.ok === true && persistProbe.ok === true && configDisk.cnyPerUsd === 8.4 && configDisk.probe && configDisk.probe.noiseFloor === 0.03 && reloadState.config.cnyPerUsd === 8.4 && reloadState.sources.cnyPerUsd === 'persisted' && reloadState.config.displayCurrency === 'CNY' && reloadState.config.probe.dailyLimit === 4 && reloadState.describe().keys.every((key) => typeof key.range === 'string' && key.range.length > 0 && typeof key.effect === 'string' && typeof key.source === 'string'), JSON.stringify(reloadState.describe().keys.slice(0, 3)));
// ---- local declarative patch channel (Officer Kit Phase 1) ----
const patchHome = path.join(root, 'budget-patch-home');
const patchSourceDir = path.join(patchHome, 'budget-officer-demo');
fs.mkdirSync(patchSourceDir, { recursive: true });
fs.writeFileSync(path.join(patchSourceDir, 'report.json'), JSON.stringify({ score: 42, healthy: false }));
const patchDef = {
  schema: 'dsh-officer-kit/patch@1', id: 'demo-patch', officer: 'budget-officer', targetPlugin: 'demo-tool', version: '1.0.0',
  display: { capabilityLabel: { zh: '演示能力', en: 'Demo capability' }, role: { zh: '演示角色', en: 'Demo role' }, linkage: { zh: '演示联动', en: 'Demo linkage' } },
  source: { kind: 'json-file', root: 'dsh-home', relativePath: 'budget-officer-demo/report.json', maxBytes: 4096 },
  projection: { metrics: [{ label: { zh: '分数', en: 'Score' }, path: 'score', tone: 'warn' }], summaryTemplate: { zh: '分数 {score}', en: 'Score {score}' } },
};
const savedEnv = { DSH_HOME: process.env.DSH_HOME, DSH_PROFILE: process.env.DSH_PROFILE, DSH_PROFILE_DIR: process.env.DSH_PROFILE_DIR };
process.env.DSH_HOME = patchHome; delete process.env.DSH_PROFILE; delete process.env.DSH_PROFILE_DIR;
try {
  check('patchesEnabled is a default-on boolean config key', DEFAULTS.patchesEnabled === true && validateField('patchesEnabled', true).ok === true && validateField('patchesEnabled', 'yes').ok === false);
  const patchTools = {};
  applyOfficerPlugin({ tools: { register(tool) { patchTools[tool.name] = tool; return () => {}; } }, effect(fn) { fn(); } }, {});
  const patchTool = patchTools['budget_officer_patch'];
  check('budget_officer_patch tool is registered', Boolean(patchTool));
  const validatedPatch = await patchTool.execute({ action: 'validate', patch: patchDef });
  check('patch validate returns sha256 and disabled state', validatedPatch.ok === true && validatedPatch.enabled === false && /^[0-9a-f]{64}$/.test(validatedPatch.sha256));
  const escapedPatch = await patchTool.execute({ action: 'validate', patch: { ...patchDef, id: 'escape-patch', source: { kind: 'json-file', root: 'dsh-home', relativePath: '../outside.json', maxBytes: 4096 } } });
  check('patch rejects path escape', escapedPatch.ok === false && escapedPatch.issues.some((issue) => issue.code === 'E_PATCH_SOURCE_PATH'));
  const overrideBuiltinPatch = await patchTool.execute({ action: 'save', patch: { ...patchDef, id: 'override-guard', targetPlugin: 'dsh-budget-guard' } });
  check('patch rejects overriding active built-in adapter', overrideBuiltinPatch.ok === false && overrideBuiltinPatch.issues.some((issue) => issue.code === 'E_PATCH_OVERRIDE_BUILTIN'));
  const savedPatch = await patchTool.execute({ action: 'save', patch: patchDef });
  check('patch save writes disabled with matching sha256', savedPatch.ok === true && savedPatch.enabled === false && savedPatch.sha256 === validatedPatch.sha256);
  const listedDisabled = await patchTool.execute({ action: 'list' });
  check('patch list shows saved patch disabled', listedDisabled.ok === true && listedDisabled.patches.length === 1 && listedDisabled.patches[0].status === 'disabled');
  const enabledPatch = await patchTool.execute({ action: 'enable', id: 'demo-patch', sha256: savedPatch.sha256 });
  check('patch enable succeeds with matching sha256', enabledPatch.ok === true);
  const patchActions = createDashboardActions({ state: createConfigState({ enableModelsDev: false }, { DSH_HOME: patchHome }), envProvider: () => ({ DSH_HOME: patchHome }) });
  const patchSection = await patchActions.getSection('officer.patches');
  const patchCollection = await patchActions.getPatches();
  check('enabled patch becomes experimental patch adapter and officer.patches section', patchSection && patchSection.schema === 'dsh-officer-kit/officer.patches@1' && patchSection.summary.active === 1 && patchCollection.collection.adapters.length === 1 && patchCollection.collection.adapters[0].origin === 'patch' && patchCollection.collection.adapters[0].maturity === 'experimental' && patchCollection.collection.patches[0].controls.some((control) => control.id === 'patch-disable'));
  const disabledPatch = await patchActions.patchAction('patch-disable', { id: 'demo-patch' });
  check('patch disable action succeeds through dashboard action channel', disabledPatch.ok === true);
  const offActions = createDashboardActions({ state: createConfigState({ patchesEnabled: false }, { DSH_HOME: patchHome }), envProvider: () => ({ DSH_HOME: patchHome }) });
  const deniedEnable = await offActions.patchAction('patch-enable', { id: 'demo-patch', sha256: savedPatch.sha256 });
  check('patch channel disabled refuses enable', deniedEnable.ok === false && deniedEnable.issues.some((issue) => issue.code === 'E_PATCH_DISABLED'));
  const badAction = await patchTool.execute({ action: 'nope' });
  check('invalid patch action returns diagnostic issue', badAction.ok === false && Array.isArray(badAction.issues) && badAction.issues.length > 0);
} finally {
  if (savedEnv.DSH_HOME === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = savedEnv.DSH_HOME;
  if (savedEnv.DSH_PROFILE === undefined) delete process.env.DSH_PROFILE; else process.env.DSH_PROFILE = savedEnv.DSH_PROFILE;
  if (savedEnv.DSH_PROFILE_DIR === undefined) delete process.env.DSH_PROFILE_DIR; else process.env.DSH_PROFILE_DIR = savedEnv.DSH_PROFILE_DIR;
}
fs.rmSync(root, { recursive: true, force: true });
console.log('RESULT budget-officer test: pass=' + pass + ' fail=' + fail);
if (fail > 0) process.exit(1);
