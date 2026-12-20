import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createConfigState, DEFAULTS } from '../config.js';
import { collectAdapters } from '../adapters/index.js';
import { convertBudget } from '../convert.js';
import { previewScheme, applyScheme, listSchemes } from '../schemes.js';
import { createDashboardActions } from '../routes.js';
import { buildCatalog, matchModel, estimateCostFromMatch } from '../pricing.js';
import { crossCheckModels } from '../cross-check.js';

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
fs.writeFileSync(path.join(bwDir, 'sess-good.json'), JSON.stringify({
  sessionId: 'sess-good', sessionTotal: 500, cost: { billed: 100, quota: 0, weighted: 150, hitWeighted: 10 },
  models: { 'deepseek-flash': { hit: 100, miss: 50, out: 25, write: 0 } },
  task: { baselineWeighted: 0, granted: 100, grants: [{ tokens: 100 }] }, updatedAt: '2026-12-20T10:00:00.000Z',
}));
fs.writeFileSync(path.join(bwDir, 'sess-over.json'), JSON.stringify({
  sessionId: 'sess-over', cost: { weighted: 120, billed: 0, quota: 0 }, task: { baselineWeighted: 0, granted: 100, grants: [] }, updatedAt: '2026-12-20T11:00:00.000Z',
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

const catalog = buildCatalog({ deepseek: { name: 'DeepSeek', models: { 'deepseek-flash': { id: 'deepseek-flash', name: 'DeepSeek Flash', cost: { input: 0.28, output: 0.42, cache_read: 0.028, cache_write: 0.28 } } } } });
check('pricing catalog builds', catalog.length === 1);
const matched = matchModel('deepseek-account', 'deepseek-flash', catalog);
check('pricing model match', matched && matched.providerId === 'deepseek' && matched.confidence === 'high');
const estimated = estimateCostFromMatch({ inputTokens: 1000, outputTokens: 200, cacheReadTokens: 300 }, matched, { cnyPerUsd: 7.2 });
check('pricing estimate positive', estimated && estimated.cny > 0);
const unmatched = crossCheckModels([{ provider: 'unknown', model: 'mystery-model', tokens: 100, cost: 0, inputTokens: 100 }], catalog, { cnyPerUsd: 7.2 });
check('unmatched marked insufficient', unmatched.models[0].crossCheck === 'insufficient');
const missing = crossCheckModels([{ provider: 'deepseek', model: 'deepseek-flash', tokens: 1500, cost: 0, inputTokens: 1000, outputTokens: 200, cacheReadTokens: 300 }], catalog, { cnyPerUsd: 7.2 });
check('zero ledger cost supplemented by models.dev', missing.models[0].crossCheck === 'supplemented' && missing.models[0].costFinalCny > 0 && Math.abs(missing.models[0].cacheHitRate - 300/1300) < 1e-6);
check('supplemented summary', missing.summary.supplemented === 1 && missing.summary.insufficient === 0);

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

const collected = await collectAdapters({ env, config, priceCatalog: catalog });
const bw = collected.data['budget-watch'];
check('budget-watch skips bad JSON', bw.records.length === 2, bw.records.length);
check('budget-watch computes used pct', bw.records[0].sessionId === 'sess-over' && bw.records[0].pct === 120 && bw.records[0].overBudget === true);
check('budget-watch summary', bw.summary.sessions === 2 && bw.summary.totalGranted === 200 && bw.summary.totalUsedWeighted === 270);
const cm = collected.data['dsh-cost-meter'];
check('cost-meter ledger parsed', cm.available === true && cm.usage.totalTokens === 1500 && Math.abs(cm.usage.totalCostCny - 0.00268128) < 1e-6, JSON.stringify(cm.usage));
check('cost-meter model cross-check', cm.usage.topModels.length === 1 && cm.usage.topModels[0].crossCheck === 'verified', JSON.stringify(cm.usage.topModels[0]));
check('adapter supported set is slim', collected.adapters.length === 4 && compiledIds(collected).join(',') === 'dsh-cost-meter,budget-watch,dsh-gemini-quota,dsh-os-quota');
check('dsh-context not claimed as standalone linkage', !collected.adapters.some((a) => a.id === 'dsh-context') && collected.data['dsh-context'] === undefined);
check('adapter probe installed flags', collected.adapters.find((a) => a.id === 'dsh-cost-meter').installed === true && collected.adapters.find((a) => a.id === 'dsh-gemini-quota').installed === false);
check('suggestions are standalone only', collected.suggestions.every((s) => !collected.adapters.some((a) => a.id === s.id)) && collected.suggestions.some((s) => s.id === 'dsh-cost-gate'));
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
let opened = null;
const stubAgent = { sessionId: 's1', session: { header: { origin: 'main' } } };
const actions2 = createDashboardActions({ state: createConfigState({}, env), envProvider: () => env, serviceProbe: (name) => name === 'agents' ? { list: () => [stubAgent], get: () => undefined } : name === 'tools' ? { execute: async (input) => { opened = input; return { results: [{ callId: input.calls[0].id, result: { isError: false, value: { logs: [JSON.stringify({ sessionId: 'term-1', name: '预算官 CLI · qwen' })] } } }] }; } } : undefined });
const openedRes = await actions2.openCliTerminal({ key: 'qwen' });
const openedArgs = opened ? JSON.parse(opened.calls[0].arguments) : {};
check('openCliTerminal routes through PTC run_code to terminal_open', openedRes.ok === true && opened && opened.agent === stubAgent && opened.calls[0].name === 'run_code' && String(openedArgs.code).includes('tools.terminal_open') && String(openedArgs.code).includes('qwen') && openedRes.terminalId === 'term-1' && openedRes.sessionId === 's1');
function compiledIds(c) { return c.adapters.map((a) => a.id); }

const conv = convertBudget({ amount: 10, unit: 'CNY', targetUnit: 'weightedTokens', config });
check('CNY to weightedTokens', conv.ok && conv.native.value === 5000000);
const convUsd = convertBudget({ amount: 10, unit: 'USD', targetUnit: 'weightedTokens', config });
check('USD to weightedTokens', convUsd.ok && convUsd.native.value === 36000000);
const convBad = convertBudget({ amount: -1, unit: 'CNY', config });
check('bad amount rejected', convBad.ok === false);
const preview = previewScheme({ schemeId: 'hard-os-quota', amount: 10, unit: 'CNY', env, adapters: collected.adapters, config });
check('scheme preview native unit', preview.ok && preview.native.unit === 'rawTokens' && preview.native.value === 5000000 && preview.canApply === false);
const applied = applyScheme({ schemeId: 'hard-os-quota', env, home, adapters: collected.adapters, config });
check('scheme apply records state', applied.ok && applied.activeSchemeId === 'hard-os-quota' && fs.existsSync(path.join(home, 'budget-officer', 'schemes.json')));
const list = listSchemes({ env, adapters: collected.adapters, config: { ...config, _home: home } });
check('scheme active read back', list.activeSchemeId === 'hard-os-quota');

const state = createConfigState({}, env);
const actions = createDashboardActions({ state, envProvider: () => env });
const overview = await actions.overview();
check('overview schema', overview.ok && overview.schema === 'dsh-budget-officer/overview@1');
check('overview summary', overview.summary.budgetSessions === 2 && Math.abs(overview.summary.todayCostCny - 0.002793) < 1e-6, JSON.stringify(overview.summary));
check('overview adapters count', overview.adapters.length === 4 && overview.summary.installedAdapters === 2);
check('overview drops duplicated context linkage', overview.context === undefined && overview.summary.contextAvailable === undefined);
check('overview anomalies', overview.anomalies.some((a) => a.id === 'budget-over'));

fs.rmSync(root, { recursive: true, force: true });
console.log('RESULT budget-officer test: pass=' + pass + ' fail=' + fail);
if (fail > 0) process.exit(1);
