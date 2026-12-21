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

const collected = await collectAdapters({ env, config, priceCatalog: catalog });
const bw = collected.data['budget-watch'];
check('budget-watch skips bad JSON', bw.records.length === 2, bw.records.length);
check('budget-watch computes used pct', bw.records[0].sessionId === 'session-over' && bw.records[0].pct === 120 && bw.records[0].overBudget === true);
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
let legacyToolsCalled = false;
const stubAgent = { sessionId: 's1', session: { header: { origin: 'main', cwd: '/work' } } };
const stubTerminals = { async spawn(owner, request, signal) { opened = { owner, request, signal }; return { sessionId: 'term-1', name: request.name, type: request.type }; } };
const actions2 = createDashboardActions({ state: createConfigState({}, env), envProvider: () => env, serviceProbe: (name) => name === 'agents' ? { list: () => [stubAgent], get: () => undefined } : name === 'terminals' ? stubTerminals : name === 'workingDirectory' ? { ensure: async () => '/work' } : name === 'tools' ? { execute: async () => { legacyToolsCalled = true; throw new Error('unsafe path used'); } } : undefined });
const openedRes = await actions2.openCliTerminal({ key: 'qwen' });
check('openCliTerminal spawns through terminals service, never tools.execute', openedRes.ok === true && opened && opened.owner === stubAgent && opened.request.type === 'shell' && opened.request.name === '预算官 CLI · qwen' && opened.request.cwd === '/work' && legacyToolsCalled === false && openedRes.terminalId === 'term-1' && openedRes.sessionId === 's1');
let unsafeFallbackCalled = false;
const actionsNoTerminals = createDashboardActions({ state: createConfigState({}, env), envProvider: () => env, serviceProbe: (name) => name === 'agents' ? { list: () => [stubAgent], get: () => undefined } : name === 'tools' ? { execute: async () => { unsafeFallbackCalled = true; return { results: [] }; } } : undefined });
const refusedRes = await actionsNoTerminals.openCliTerminal({ key: 'qwen' });
check('openCliTerminal refuses unsafe tools.execute fallback when terminals service is absent', refusedRes.ok === false && unsafeFallbackCalled === false && /terminals service unavailable/.test(refusedRes.error));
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
fs.rmSync(root, { recursive: true, force: true });
console.log('RESULT budget-officer test: pass=' + pass + ' fail=' + fail);
if (fail > 0) process.exit(1);
