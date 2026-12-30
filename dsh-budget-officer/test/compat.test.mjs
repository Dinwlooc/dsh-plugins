// Compatibility-layer fixtures: adapter linkage, routes/read model, tools, patch channel and guard write channel.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createConfigState, DEFAULTS } from '../config.js';
import { collectAdapters } from '../adapters/index.js';
import { createDashboardActions, mountRoutes, describeControllers } from '../routes.js';
import { apply as applyOfficerPlugin } from '../index.js';
import * as guardAdapter from '../adapters/dsh-budget-guard.js';
import { createHarness, printResult } from './harness.mjs';

export async function runCompatFixtures() {
    const { check, summary } = createHarness('compat');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bo-compat-'));
    const savedEnv = { DSH_HOME: process.env.DSH_HOME, DSH_PROFILE_DIR: process.env.DSH_PROFILE_DIR };
    try {
        const home = path.join(root, 'home');
        const profile = path.join(home, 'profiles', 'desktop');
        const pkgs = [['@dinwlooc/dsh-budget-watch', '0.8.0'], ['dsh-cost-meter', '1.9.120'], ['dsh-budget-guard-plugin', '0.5.1'], ['dsh-context', '0.97.0']];
        for (const [name, version] of pkgs) {
            const dir = path.join(profile, 'node_modules', ...name.split('/'));
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version }));
        }
        fs.writeFileSync(path.join(profile, 'package.json'), JSON.stringify({ name: 'compat-profile', dependencies: Object.fromEntries(pkgs.map(([n, v]) => [n, v])), dsh: { profile: { bundles: pkgs.map(([n]) => n) } } }));
        const bwDir = path.join(home, 'budget-watch');
        fs.mkdirSync(bwDir, { recursive: true });
        fs.writeFileSync(path.join(bwDir, 'session-good.json'), JSON.stringify({ sessionId: 'session-good', sessionTotal: 500, cost: { billed: 100, quota: 0, weighted: 150 }, models: { m: { hit: 10, miss: 5, out: 1, write: 0 } }, task: { granted: 100, baselineWeighted: 0, grants: [{ id: 'g1', tokens: 100, at: '2026-12-20T10:00:00.000Z', origin: 'manual-ui' }] }, updatedAt: '2026-12-20T10:00:00.000Z' }));
        fs.writeFileSync(path.join(bwDir, 'bad.json'), '{ broken');
        const guardDir = path.join(home, 'budget-guard');
        fs.mkdirSync(guardDir, { recursive: true });
        fs.writeFileSync(path.join(guardDir, 'snapshots.1.json'), JSON.stringify({ version: 2, savedAt: 1000, sessions: { 'session-guard': { sessionId: 'session-guard', cost: 0, shadowCost: 7.98, totalTokens: 14659202, override: { amount: 12, tokens: 0 }, guardDisabled: false } } }));
        const env = { DSH_HOME: home, DSH_PROFILE_DIR: profile, DSH_BUDGET_OFFICER_OFFLINE: '1' };
        process.env.DSH_HOME = home; process.env.DSH_PROFILE_DIR = profile;
        // 1) linkage matrix and adapter data
        const collected = await collectAdapters({ env, config: DEFAULTS });
        const bw = collected.data['budget-watch'];
        const guardData = collected.data['dsh-budget-guard'];
        check('suggested installs include dsh-context (linked via cost-meter, not directly)', collected.suggestions.some((s) => s.id === 'dsh-context' && s.package === 'dsh-context' && s.installed === true && s.version === '0.97.0'));
        check('linkage matrix exposes three adapters and drops incompatible os-quota', collected.adapters.length === 3 && collected.adapters.map((a) => a.id).join(',') === 'dsh-cost-meter,budget-watch,dsh-budget-guard' && !collected.adapters.some((a) => a.id === 'dsh-os-quota') && collected.adapters.every((a) => a.maturity === 'stable' && a.origin === 'builtin'));
        check('budget-watch and guard adapters read data and sync contract', bw.records.length === 1 && bw.records[0].pct === 150 && bw.records[0].lastGrant.origin === 'manual-ui' && guardData.available === true && guardData.sessions[0].overrideAmount === 12 && guardData.writable === true && guardData.contract.writeMode === 'budget-sync' && guardData.contract.budgetSync.routes.includes('/dsh-budget/workbench/action'));
        const controllers = describeControllers(collected.adapters, { budgetGuard: guardData });
        check('controller layering reports overlap and single-master recommendation', controllers.overlap === true && /one auto-blocker/.test(controllers.singleMaster) && controllers.controllers['dsh-budget-guard'].role === 'hard-cap' && /pass-through/.test(controllers.controllers['budget-watch'].role));
        // 2) routes: same-origin gate, read-model and sync trigger
        const fakeWeb = { handlers: {}, register(def) { this.handlers[def.path] = def.handler; return () => {}; } };
        const actions = createDashboardActions({ state: createConfigState({}, env), envProvider: () => env });
        mountRoutes(fakeWeb, actions);
        const callRoute = async (routePath, { method = 'POST', headers = {}, body = '{}', port = 4321 } = {}) => {
            const request = new EventEmitter(); request.method = method; request.headers = headers; request.url = routePath; request.destroy = () => {}; request.socket = { localPort: port };
            const response = { status: 0, body: '', writeHead(status) { this.status = status; }, end(chunk) { this.body = String(chunk || ''); } };
            const pending = fakeWeb.handlers[routePath](request, response);
            request.emit('data', Buffer.from(body)); request.emit('end');
            await pending;
            return { status: response.status, body: response.body };
        };
        const cross = await callRoute('/budget-officer/api/config', { headers: { origin: 'http://evil.example', host: '127.0.0.1:4321' }, body: JSON.stringify({ key: 'enabled', value: true }) });
        const same = await callRoute('/budget-officer/api/config', { headers: { origin: 'http://127.0.0.1:4321', host: '127.0.0.1:4321' }, body: JSON.stringify({ key: 'enabled', value: true }) });
        check('POST routes reject cross-origin and accept same-origin', cross.status === 403 && same.status === 200);
        const overview = await actions.overview();
        const model = await actions.getReadModel();
        const syncSection = await actions.getSection('budget.sync');
        const readModelRoute = await callRoute('/budget-officer/api/read-model', { method: 'GET', headers: { host: '127.0.0.1:4321' } });
        const syncRoute = await callRoute('/budget-officer/api/sync', { headers: { origin: 'http://127.0.0.1:4321', host: '127.0.0.1:4321' } });
        check('overview and read model expose budget.sync without degraded core sections', overview.ok === true && overview.schema === 'dsh-budget-officer/overview@1' && Boolean(overview.sync) && typeof overview.sync.enabled === 'boolean' && model.sections['budget.sync'] && model.sections['budget.sync'].schema === 'dsh-budget-officer/budget.sync@1' && syncSection && syncSection.schema === 'dsh-budget-officer/budget.sync@1' && readModelRoute.status === 200 && JSON.parse(readModelRoute.body).sections['budget.sync'].schema === 'dsh-budget-officer/budget.sync@1' && syncRoute.status === 200);
        const priceAssistSection = await actions.getSection('budget.priceAssist');
        const priceRoute = await callRoute('/budget-officer/api/price-assist', { headers: { origin: 'http://127.0.0.1:4321', host: '127.0.0.1:4321' } });
        check('overview and read model expose budget.priceAssist and trigger route works', Boolean(overview.priceAssist) && overview.priceAssist.enabled === true && model.sections['budget.priceAssist'] && model.sections['budget.priceAssist'].schema === 'dsh-budget-officer/budget.price-assist@1' && priceAssistSection && priceAssistSection.schema === 'dsh-budget-officer/budget.price-assist@1' && priceRoute.status === 200);
        check('read model keeps sessions/changelog/patches sections', model.sections['budget.sessions'].schema === 'dsh-budget-officer/budget.sessions@1' && model.sections['officer.changelog'].schema === 'dsh-officer-kit/officer.changelog@1' && model.sections['officer.patches'].schema === 'dsh-officer-kit/officer.patches@1');
        // 3) grant forwarding: service preferred, loopback HTTP fallback
        let captured = null;
        const svcActions = createDashboardActions({ state: createConfigState({}, env), envProvider: () => env, serviceProbe: (name) => name === 'budgetWatch' ? { grant: async (payload) => { captured = payload; return { ok: true, granted: payload.tokens || payload.amount }; } } : undefined });
        const svcGrant = await svcActions.grantBudget({ sessionId: 'session-good', tokens: 500 }, '127.0.0.1:4321');
        const origFetch = globalThis.fetch;
        let fetchUrl = '';
        globalThis.fetch = async (url) => { fetchUrl = String(url); return { ok: true, status: 200, json: async () => ({ ok: true, via: 'http' }) }; };
        const fbActions = createDashboardActions({ state: createConfigState({}, env), envProvider: () => env, serviceProbe: () => undefined });
        const fbGrant = await fbActions.grantBudget({ sessionId: 'session-good', tokens: 500 }, '127.0.0.1:4321');
        globalThis.fetch = origFetch;
        check('grant prefers budgetWatch service and falls back to loopback HTTP only when missing', svcGrant.ok === true && svcGrant.transport === 'service' && captured && captured.tokens === 500 && fbGrant.ok === true && fbGrant.transport === 'http-fallback' && fbGrant.degraded === true && fetchUrl === 'http://127.0.0.1:4321/api/budget-watch/grant');
        // 4) guard write channel: command first, HTTP workbench fallback, bad host refused
        let commandLine = '';
        const cmdRes = await guardAdapter.writeSessionBudget({ sessionId: 'session-guard', amount: 12.5, tokens: 0, agents: { get: () => ({ id: 'session-guard' }) }, commands: { execute: async (_agent, line) => { commandLine = line; } } });
        let httpBody = null; let httpUrl = '';
        const httpRes = await guardAdapter.writeSessionBudget({ sessionId: 'session-guard', amount: 12.5, tokens: 0, host: '127.0.0.1:4321', fetchImpl: async (url, init) => { httpUrl = String(url); httpBody = JSON.parse(init.body); return { ok: true, status: 200, json: async () => ({ ok: true, results: [{ ok: true }] }) }; } });
        const noHostRes = await guardAdapter.writeSessionBudget({ sessionId: 'session-guard', amount: 12.5, tokens: 0 });
        const httpRejected = await guardAdapter.writeSessionBudget({ sessionId: 'session-guard', amount: 12.5, tokens: 0, host: '127.0.0.1:4321', fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ ok: true, results: [{ ok: false, error: 'unknown-session' }] }) }) });
        check('guard write channel prefers /budget command and falls back to workbench action', cmdRes.ok === true && cmdRes.channel === 'command' && commandLine === '/budget both 12.5 0' && httpRes.ok === true && httpRes.channel === 'http' && httpUrl === 'http://127.0.0.1:4321/dsh-budget/workbench/action' && httpBody && httpBody.sessionId === 'session-guard' && httpBody.action === 'set-budget' && httpBody.amount === 12.5 && httpBody.tokens === 0 && noHostRes.ok === false && httpRejected.ok === false && httpRejected.error === 'unknown-session');
        let priceBody = null; let priceUrl = '';
        const priceModels = { 'gemini-4-neon': { peak: { input_miss: 21.6, input_hit: 1.08, output: 108 }, offpeak: { input_miss: 21.6, input_hit: 1.08, output: 108 } } };
        const priceOk = await guardAdapter.writeLocalPrices({ models: priceModels, host: '127.0.0.1:4321', fetchImpl: async (url, init) => { priceUrl = String(url); priceBody = JSON.parse(init.body); return { ok: true, status: 200, json: async () => ({ ok: true, applied: true, written: 1, localPath: 'local-prices.json' }) }; } });
        const priceFail = await guardAdapter.writeLocalPrices({ models: { m: { peak: { input_miss: 1 } } }, host: '127.0.0.1:4321', allowFileFallback: false, fetchImpl: async () => ({ ok: false, status: 400, json: async () => ({ ok: false, error: 'invalid' }) }) });
        const priceNoHost = await guardAdapter.writeLocalPrices({ models: { m: {} }, allowFileFallback: false });
        const fbHome = path.join(root, 'price-fallback-home');
        fs.mkdirSync(path.join(fbHome, 'budget-guard'), { recursive: true });
        fs.writeFileSync(path.join(fbHome, 'budget-guard', 'local-prices.json'), JSON.stringify({ models: { 'gemini-4-neon': { peak: { input_miss: 1 }, offpeak: { input_miss: 1 } }, 'user-model': { peak: { input_miss: 9 } } } }));
        const priceFallback = await guardAdapter.writeLocalPrices({ models: priceModels, env: { DSH_HOME: fbHome }, fetchImpl: async () => { throw new Error('no http'); }, allowFileFallback: true });
        const fbFile = JSON.parse(fs.readFileSync(path.join(fbHome, 'budget-guard', 'local-prices.json'), 'utf8'));
        check('guard price save channel posts to official route, falls back to local-prices.json and preserves existing entries', priceOk.ok === true && priceOk.channel === 'http' && priceOk.hot === true && priceOk.written === 1 && priceUrl === 'http://127.0.0.1:4321/dsh-budget/prices/save' && priceBody && priceBody.models['gemini-4-neon'].peak.input_miss === 21.6 && priceFail.ok === false && priceFail.error === 'invalid' && priceNoHost.ok === false && priceNoHost.error === 'guard route host unavailable' && priceFallback.ok === true && priceFallback.channel === 'file' && priceFallback.hot === false && fbFile.models['gemini-4-neon'].peak.input_miss === 1 && fbFile.models['user-model'].peak.input_miss === 9 && fbFile.models['gemini-4-neon'].offpeak.input_miss === 1, JSON.stringify({ priceOk, priceFail, priceNoHost, priceFallback, fbFile }));
        // 5) model tools and patch channel through the plugin entry
        const tools = {};
        applyOfficerPlugin({ tools: { register(tool) { tools[tool.name] = tool; return () => {}; } }, effect(fn) { fn(); } }, {});
        const statusOut = await tools.budget_officer_status.execute();
        const configList = await tools.budget_officer_config.execute({ action: 'list' });
        const configBad = await tools.budget_officer_config.execute({ action: 'set', key: 'syncConflictPriority', value: 'nope' });
        const convertOut = await tools.budget_officer_convert.execute({ amount: 2, unit: 'CNY', schemeId: 'hard-budget-guard' });
        check('model tools expose overview, config list/set with bad-value issue, and convert', statusOut.ok === true && configList.ok === true && Array.isArray(configList.keys) && configBad.ok === false && Array.isArray(configBad.issues) && configBad.issues.some((i) => i.code === 'E_CONFIG_INVALID') && convertOut.ok !== false && convertOut.native && convertOut.native.unit === 'CNY');
        const patchTool = tools.budget_officer_patch;
        const patchDef = { schema: 'dsh-officer-kit/patch@1', id: 'demo-patch', officer: 'budget-officer', targetPlugin: 'demo-tool', version: '1.0.0', display: { capabilityLabel: { zh: '演示能力', en: 'Demo' }, role: { zh: '演示角色', en: 'Role' }, linkage: { zh: '演示联动', en: 'Link' } }, source: { kind: 'json-file', root: 'dsh-home', relativePath: 'budget-officer-demo/report.json', maxBytes: 4096 }, projection: { metrics: [{ label: { zh: '分数', en: 'Score' }, path: 'score' }] } };
        const validated = await patchTool.execute({ action: 'validate', patch: patchDef });
        const escaped = await patchTool.execute({ action: 'validate', patch: { ...patchDef, id: 'escape', source: { kind: 'json-file', root: 'dsh-home', relativePath: '../x.json', maxBytes: 4096 } } });
        const patchedBuiltin = await patchTool.execute({ action: 'save', patch: { ...patchDef, id: 'override-guard', targetPlugin: 'dsh-budget-guard' } });
        check('patch channel validates, rejects path escape and refuses built-in override', validated.ok === true && validated.enabled === false && /^[0-9a-f]{64}$/.test(validated.sha256) && escaped.ok === false && escaped.issues.some((i) => i.code === 'E_PATCH_SOURCE_PATH') && patchedBuiltin.ok === false && patchedBuiltin.issues.some((i) => i.code === 'E_PATCH_OVERRIDE_BUILTIN'));
    } finally {
        if (savedEnv.DSH_HOME === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = savedEnv.DSH_HOME;
        if (savedEnv.DSH_PROFILE_DIR === undefined) delete process.env.DSH_PROFILE_DIR; else process.env.DSH_PROFILE_DIR = savedEnv.DSH_PROFILE_DIR;
        fs.rmSync(root, { recursive: true, force: true });
    }
    const s = summary();
    printResult(s);
    return s;
}
