// Bottom-layer fixtures: pure config/convert/scheme logic, adapter file readers and the sync core.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createConfigState, DEFAULTS, validateField } from '../config.js';
import { convertBudget } from '../convert.js';
import { listSchemes, previewScheme, applyScheme } from '../schemes.js';
import * as budgetWatchAdapter from '../adapters/budget-watch.js';
import * as guardAdapter from '../adapters/dsh-budget-guard.js';
import { syncOnce, resolveMaster, classifyWatchGrant, guardFingerprint } from '../sync.js';
import { writeCachedCatalog } from '../pricing.js';
import { resolveGuardModelPrice, runPriceAssist, readPriceAssistLedger } from '../price_assist.mjs';
import { createHarness, printResult } from './harness.mjs';
import { computeFundingAmortization, fundingPlanScheduleError, normalizeFundingPlans } from '../funding.js';
import { runProbe } from '../probe.js';

export async function runCoreFixtures() {
    const { check, summary } = createHarness('core');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bo-core-'));
    try {
        const env = { DSH_HOME: path.join(root, 'home'), DSH_PROFILE_DIR: path.join(root, 'profile') };
        // 1) config: defaults, validation (good/bad), metadata and persistence
        const state = createConfigState({}, env);
        check('config defaults and metadata', state.config.syncEnabled === true && state.config.syncIntervalSec === 10 && state.config.syncConflictPriority === 'auto' && state.describe().keys.every((k) => typeof k.range === 'string' && typeof k.effect === 'string'));
        check('config validates new keys and rejects bad values', validateField('syncIntervalSec', 4).ok === false && validateField('syncIntervalSec', 5).ok === true && validateField('syncConflictWindowMs', 300001).ok === false && validateField('syncConflictPriority', 'nope').ok === false && validateField('syncLocalHost', 'http://evil').ok === false && validateField('syncLocalHost', '127.0.0.1:4321').ok === true && validateField('displayCurrency', 'EUR').ok === false);
        const persisted = state.set('syncIntervalSec', 30);
        const reloaded = createConfigState({}, env);
        check('config persists and reloads with persisted source', persisted.ok === true && reloaded.config.syncIntervalSec === 30 && reloaded.sources.syncIntervalSec === 'persisted');
        // 2) convert: units, equivalence and bad input
        const cny = convertBudget({ amount: 2, unit: 'CNY', config: DEFAULTS, targetUnit: 'weightedTokens' });
        const back = convertBudget({ amount: 1000000, unit: 'weightedTokens', config: DEFAULTS, targetUnit: 'CNY' });
        check('convert CNY/weighted round-trip and rejects bad amount', cny.ok && cny.native.value === 1000000 && back.ok && back.native.value === 2 && convertBudget({ amount: 0, unit: 'CNY' }).ok === false);
        // 3) schemes: preview native unit, apply records state, active read back
        const schemeEnv = { DSH_HOME: path.join(root, 'scheme-home') };
        const adapters = [{ id: 'dsh-budget-guard', installed: true, switchable: false }];
        const preview = previewScheme({ schemeId: 'hard-budget-guard', amount: 2, unit: 'CNY', env: schemeEnv, adapters, config: DEFAULTS });
        const applied = applyScheme({ schemeId: 'hard-budget-guard', env: schemeEnv, home: schemeEnv.DSH_HOME, adapters, config: DEFAULTS });
        const listed = listSchemes({ env: schemeEnv, adapters, config: { ...DEFAULTS, _home: schemeEnv.DSH_HOME } });
        check('schemes preview/advisory apply/read back', preview.ok && preview.native.unit === 'CNY' && applied.ok && applied.advisoryOnly === true && listed.activeSchemeId === 'hard-budget-guard' && listed.schemes.find((s) => s.id === 'hard-budget-guard').active === true);
        // 4) budget-watch adapter reads ledgers, skips bad JSON and exposes grant origin
        const bwHome = path.join(root, 'bw-home');
        fs.mkdirSync(path.join(bwHome, 'budget-watch'), { recursive: true });
        fs.writeFileSync(path.join(bwHome, 'budget-watch', 'session-s1.json'), JSON.stringify({ sessionId: 'session-s1', cost: { weighted: 150, quota: 0, billed: 0 }, models: {}, task: { granted: 100, baselineWeighted: 0, grants: [{ id: 'g1', tokens: 100, at: '2026-12-20T10:00:00.000Z', origin: 'manual-ui', note: 'owner' }] }, updatedAt: '2026-12-20T10:00:00.000Z' }));
        fs.writeFileSync(path.join(bwHome, 'budget-watch', 'bad.json'), '{ broken');
        const bwData = budgetWatchAdapter.collect({ env: { DSH_HOME: bwHome } }).data;
        const bwStates = budgetWatchAdapter.readSessionStates({ env: { DSH_HOME: bwHome } });
        check('budget-watch adapter skips bad JSON and keeps pct/origin/lastGrant', bwData.records.length === 1 && bwData.records[0].pct === 150 && bwData.records[0].overBudget === true && bwData.records[0].lastGrant.origin === 'manual-ui' && bwStates['session-s1'].lastGrant.id === 'g1' && bwStates['session-s1'].usedWeighted === 150, JSON.stringify({ rec: bwData.records[0], state: bwStates['session-s1'] }));
        // 5) guard adapter reads snapshot v2, version gate and degraded/bad schema
        const guardHome = path.join(root, 'guard-home');
        const guardProfile = path.join(guardHome, 'profile');
        fs.mkdirSync(path.join(guardHome, 'budget-guard'), { recursive: true });
        fs.mkdirSync(path.join(guardProfile, 'node_modules', 'dsh-budget-guard-plugin'), { recursive: true });
        fs.writeFileSync(path.join(guardProfile, 'node_modules', 'dsh-budget-guard-plugin', 'package.json'), JSON.stringify({ name: 'dsh-budget-guard-plugin', version: '0.5.1' }));
        fs.writeFileSync(path.join(guardHome, 'budget-guard', 'snapshots.1.json'), JSON.stringify({ version: 2, savedAt: 1000, sessions: { sg: { sessionId: 'sg', cost: 1, shadowCost: 2, totalTokens: 50, override: { amount: 6, tokens: 0 }, guardDisabled: false } } }));
        const guardCollected = guardAdapter.collect({ env: { DSH_HOME: guardHome, DSH_PROFILE_DIR: guardProfile } });
        const guardStates = guardAdapter.readSessionStates({ env: { DSH_HOME: guardHome } });
        check('guard adapter reads snapshot v2 with override/guardDisabled and sync write contract', guardCollected.descriptor.compatibility === 'compatible' && guardCollected.data.sessions[0].effectiveCost === 2 && guardCollected.data.sessions[0].overrideAmount === 6 && guardCollected.data.writable === true && guardCollected.data.contract.writeMode === 'budget-sync' && guardAdapter.checkBudgetGuardVersion('0.9.0').ok === false && guardAdapter.checkBudgetGuardVersion('0.5.1').ok === true && guardStates.sg.override.amount === 6 && guardStates.sg.guardDisabled === false, JSON.stringify({ d: guardCollected.descriptor, s: guardCollected.data.sessions[0], gs: guardStates.sg }));
        const badGuardHome = path.join(root, 'guard-bad');
        fs.mkdirSync(path.join(badGuardHome, 'budget-guard'), { recursive: true });
        fs.writeFileSync(path.join(badGuardHome, 'budget-guard', 'snapshots.bad.json'), JSON.stringify({ version: 99, sessions: {} }));
        const badGuard = guardAdapter.collect({ env: { DSH_HOME: badGuardHome, DSH_PROFILE_DIR: guardProfile } });
        check('guard adapter degrades on unknown snapshot schema', badGuard.descriptor.compatibility === 'degraded' && badGuard.data.available === false && /schema/.test(badGuard.descriptor.error || ''));
        // 6) sync core: manual watch grant -> guard cumulative conversion, own echo ignored
        const syncProfile = path.join(root, 'sync-profile');
        fs.mkdirSync(path.join(syncProfile, 'node_modules', '@dinwlooc', 'dsh-budget-watch'), { recursive: true });
        fs.mkdirSync(path.join(syncProfile, 'node_modules', 'dsh-budget-guard-plugin'), { recursive: true });
        fs.writeFileSync(path.join(syncProfile, 'node_modules', '@dinwlooc', 'dsh-budget-watch', 'package.json'), JSON.stringify({ name: '@dinwlooc/dsh-budget-watch', version: '0.8.0' }));
        fs.writeFileSync(path.join(syncProfile, 'node_modules', 'dsh-budget-guard-plugin', 'package.json'), JSON.stringify({ name: 'dsh-budget-guard-plugin', version: '0.5.1' }));
        fs.writeFileSync(path.join(syncProfile, 'package.json'), JSON.stringify({ name: 'sync-profile', dependencies: { '@dinwlooc/dsh-budget-watch': '0.8.0', 'dsh-budget-guard-plugin': '0.5.1' }, dsh: { profile: { bundles: ['@dinwlooc/dsh-budget-watch', 'dsh-budget-guard-plugin'] } } }));
        const mkHome = (name) => { const h = path.join(root, name); fs.mkdirSync(path.join(h, 'budget-watch'), { recursive: true }); fs.mkdirSync(path.join(h, 'budget-guard'), { recursive: true }); return h; };
        const writeWatch = (h, sessionId, grant) => fs.writeFileSync(path.join(h, 'budget-watch', sessionId + '.json'), JSON.stringify({ sessionId, cost: { weighted: 0, quota: 0, billed: 0 }, task: { granted: grant.tokens, baselineWeighted: 0, baselineCost: { quota: 0 }, grants: [grant] }, updatedAt: new Date().toISOString() }));
        const writeGuard = (h, sessions, savedAt = 2000) => fs.writeFileSync(path.join(h, 'budget-guard', 'snapshots.1.json'), JSON.stringify({ version: 2, savedAt, sessions }));
        const syncCfg = { ...DEFAULTS, syncEnabled: true, syncConflictWindowMs: 20000, syncIntervalSec: 10 };
        const t0 = Date.now();
        const at = (off) => new Date(t0 + off).toISOString();
        const freshAt = at(60000);
        const syncEnvOf = (h) => ({ DSH_HOME: h, DSH_PROFILE_DIR: syncProfile });
        const h1 = mkHome('sync-1');
        writeWatch(h1, 'ssync1', { id: 'g1', tokens: 1000000, at: freshAt, note: 'owner', origin: 'manual-ui' });
        writeGuard(h1, { ssync1: { sessionId: 'ssync1', cost: 1, shadowCost: 0, totalTokens: 100, override: {} } });
        const gWrites = [];
        const r1 = await syncOnce({ env: syncEnvOf(h1), home: h1, config: syncCfg, activeSchemeId: 'soft-budget-watch', now: t0 + 2000, writeGuard: async (args) => { gWrites.push(args); return { ok: true, channel: 'test' }; } });
        check('sync: manual watch grant writes guard cumulative converted budget', r1.applied.length === 1 && gWrites.length === 1 && gWrites[0].amount === 3 && gWrites[0].tokens === 0, JSON.stringify({ r1, gWrites }));
        writeGuard(h1, { ssync1: { sessionId: 'ssync1', cost: 1, shadowCost: 0, totalTokens: 100, override: { amount: 3, tokens: 0 } } });
        const r2 = await syncOnce({ env: syncEnvOf(h1), home: h1, config: syncCfg, activeSchemeId: 'soft-budget-watch', now: t0 + 3000, writeGuard: async () => ({ ok: true }) });
        check('sync: own guard echo is not re-broadcast', r2.applied.length === 0 && r2.skipped.length === 0, JSON.stringify(r2));
        // 7) guard manual override -> watch officer-sync grant (one hop), unlocked guard skipped
        writeGuard(h1, { ssync1: { sessionId: 'ssync1', cost: 1, shadowCost: 0, totalTokens: 100, override: { amount: 5, tokens: 0 } } });
        const wWrites = [];
        const r3 = await syncOnce({ env: syncEnvOf(h1), home: h1, config: syncCfg, activeSchemeId: 'soft-budget-watch', now: t0 + 30000, writeWatch: async ({ payload }) => { wWrites.push(payload); return { ok: true, channel: 'test' }; } });
        check('sync: guard manual override writes watch with officer-sync origin and remaining conversion', r3.applied.length === 1 && wWrites.length === 1 && wWrites[0].origin === 'officer-sync' && wWrites[0].tokens === 2000000 && typeof wWrites[0].syncId === 'string' && wWrites[0].syncId.length > 0, JSON.stringify({ r3, wWrites }));
        writeWatch(h1, 'ssync1', { id: 'g-officer', tokens: 2000000, at: freshAt, note: 'officer-sync', origin: 'officer-sync', syncId: wWrites[0].syncId });
        const r4 = await syncOnce({ env: syncEnvOf(h1), home: h1, config: syncCfg, activeSchemeId: 'soft-budget-watch', now: t0 + 31000, writeGuard: async () => ({ ok: true }) });
        check('sync: officer-sync watch grant is never re-broadcast', r4.applied.length === 0, JSON.stringify(r4));
        writeGuard(h1, { ssync1: { sessionId: 'ssync1', cost: 1, shadowCost: 0, totalTokens: 100, override: { amount: 5, tokens: 0 } }, ssync2: { sessionId: 'ssync2', cost: 0, shadowCost: 0, totalTokens: 0, override: {}, guardDisabled: true } });
        writeWatch(h1, 'ssync2', { id: 'g2', tokens: 500000, at: freshAt, note: 'owner', origin: 'manual-ui' });
        const gWrites2 = [];
        const r5 = await syncOnce({ env: syncEnvOf(h1), home: h1, config: syncCfg, activeSchemeId: 'soft-budget-watch', now: t0 + 32000, writeGuard: async (args) => { gWrites2.push(args); return { ok: true }; } });
        check('sync: unlocked guard session is skipped and never re-locked', r5.applied.length === 0 && gWrites2.length === 0 && r5.skipped.some((item) => item.sessionId === 'ssync2' && item.code === 'guard-unlocked'), JSON.stringify(r5));
        // 8) auto grants follow the master; conflicts resolve by priority; disabled writes nothing
        const hMaster = mkHome('sync-master');
        writeWatch(hMaster, 'sauto1', { id: 'ga1', tokens: 1000000, at: freshAt, note: 'auto: session start', origin: 'auto' });
        const autoWrites = [];
        const rMaster = await syncOnce({ env: syncEnvOf(hMaster), home: hMaster, config: syncCfg, activeSchemeId: 'soft-budget-watch', now: t0 + 2000, writeGuard: async (args) => { autoWrites.push(args); return { ok: true }; } });
        check('sync: master watch auto grant propagates to guard', rMaster.applied.length === 1 && autoWrites.length === 1 && autoWrites[0].amount === 2, JSON.stringify({ rMaster, autoWrites }));
        const hNo = mkHome('sync-nomaster');
        writeWatch(hNo, 'sauto2', { id: 'ga2', tokens: 1000000, at: freshAt, note: 'auto: session start', origin: 'auto' });
        const autoWrites2 = [];
        const rNo = await syncOnce({ env: syncEnvOf(hNo), home: hNo, config: syncCfg, activeSchemeId: 'hard-budget-guard', now: t0 + 2000, writeGuard: async (args) => { autoWrites2.push(args); return { ok: true }; } });
        check('sync: non-master watch auto grant is suppressed', rNo.applied.length === 0 && autoWrites2.length === 0 && rNo.skipped.some((item) => item.reason === 'auto-not-master'), JSON.stringify(rNo));
        const seedConflict = async (home, sessionId) => {
            writeWatch(home, sessionId, { id: sessionId + '-old', tokens: 100, at: at(-100000), note: 'auto: old', origin: 'auto' });
            writeGuard(home, { [sessionId]: { sessionId, cost: 0, shadowCost: 0, totalTokens: 0, override: {} } });
            await syncOnce({ env: syncEnvOf(home), home, config: syncCfg, activeSchemeId: 'soft-budget-watch', now: t0, writeGuard: async () => ({ ok: true }), writeWatch: async () => ({ ok: true }) });
            writeWatch(home, sessionId, { id: sessionId + '-new', tokens: 1000000, at: freshAt, note: 'owner manual', origin: 'manual-tool' });
            writeGuard(home, { [sessionId]: { sessionId, cost: 0, shadowCost: 0, totalTokens: 0, override: { amount: 10, tokens: 0 } } });
        };
        const hG = mkHome('sync-conflict-g');
        await seedConflict(hG, 'sconf1');
        const cg = []; const cw = [];
        const rCG = await syncOnce({ env: syncEnvOf(hG), home: hG, config: { ...syncCfg, syncConflictPriority: 'dsh-budget-guard' }, activeSchemeId: 'soft-budget-watch', now: t0 + 2000, writeGuard: async (args) => { cg.push(args); return { ok: true }; }, writeWatch: async ({ payload }) => { cw.push(payload); return { ok: true }; } });
        check('sync: same-tick conflict resolves by guard priority', rCG.conflicts.length === 1 && rCG.conflicts[0].winner === 'dsh-budget-guard' && cg.length === 0 && cw.length === 1 && cw[0].tokens === 5000000, JSON.stringify({ rCG, cg, cw }));
        const hW = mkHome('sync-conflict-w');
        await seedConflict(hW, 'sconf2');
        const cg2 = []; const cw2 = [];
        const rCW = await syncOnce({ env: syncEnvOf(hW), home: hW, config: { ...syncCfg, syncConflictPriority: 'budget-watch' }, activeSchemeId: 'hard-budget-guard', now: t0 + 2000, writeGuard: async (args) => { cg2.push(args); return { ok: true }; }, writeWatch: async (args) => { cw2.push(args); return { ok: true }; } });
        check('sync: conflict priority override changes the winner', rCW.conflicts.length === 1 && rCW.conflicts[0].winner === 'budget-watch' && cg2.length === 1 && cw2.length === 0, JSON.stringify({ rCW, cg2, cw2 }));
        const hOff = mkHome('sync-off');
        writeWatch(hOff, 'soff', { id: 'goff', tokens: 1000000, at: freshAt, note: 'owner', origin: 'manual-ui' });
        const offWrites = [];
        const rOff = await syncOnce({ env: syncEnvOf(hOff), home: hOff, config: { ...syncCfg, syncEnabled: false }, activeSchemeId: 'soft-budget-watch', now: t0 + 2000, writeGuard: async (args) => { offWrites.push(args); return { ok: true }; } });
        const hTok = mkHome('sync-token-only');
        writeGuard(hTok, { stok: { sessionId: 'stok', cost: 0, shadowCost: 0, totalTokens: 0, override: {} } });
        await syncOnce({ env: syncEnvOf(hTok), home: hTok, config: syncCfg, activeSchemeId: 'soft-budget-watch', now: t0, writeGuard: async () => ({ ok: true }), writeWatch: async () => ({ ok: true }) });
        writeGuard(hTok, { stok: { sessionId: 'stok', cost: 0, shadowCost: 0, totalTokens: 0, override: { amount: 0, tokens: 1000 } } });
        const tokWatchWrites = [];
        const rTok = await syncOnce({ env: syncEnvOf(hTok), home: hTok, config: syncCfg, activeSchemeId: 'soft-budget-watch', now: t0 + 2000, writeGuard: async () => ({ ok: true }), writeWatch: async (args) => { tokWatchWrites.push(args); return { ok: true }; } });
        check('sync: guard pure-token budget is not converted back to weighted amount', rTok.applied.length === 0 && tokWatchWrites.length === 0 && rTok.skipped.some((item) => item.sessionId === 'stok' && item.code === 'no-amount-budget'), JSON.stringify(rTok));
        // 10) legacy raw-token override repair + shadow reprice
        const hRep = mkHome('sync-repair');
        writeGuard(hRep, { srep: { sessionId: 'srep', cost: 1, shadowCost: 5, totalTokens: 100, override: { amount: 10, tokens: 5000000 }, guardDisabled: false, unknownModels: { 'deepseek-v4.1-flash-1214': 2 } } });
        fs.mkdirSync(path.join(hRep, 'budget-officer'), { recursive: true });
        fs.writeFileSync(path.join(hRep, 'budget-officer', 'sync-ledger.json'), JSON.stringify({ schema: 'dsh-budget-officer/sync-ledger@1', createdAt: t0, sessions: { srep: { guardSeenOverride: '10|5000000', writtenGuardOverride: '10|5000000', lastSync: { kind: 'manual', amount: 10, tokens: 5000000, at: new Date(t0).toISOString() } } } }));
        fs.writeFileSync(path.join(hRep, 'budget-officer', 'price-assist.json'), JSON.stringify({ models: { 'deepseek-v4.1-flash-1214': { providerId: 'deepseek', modelId: 'deepseek-flash' } } }));
        const repWrites = []; const repCmds = [];
        const rRep = await syncOnce({ env: syncEnvOf(hRep), home: hRep, config: syncCfg, activeSchemeId: 'soft-budget-watch', now: t0 + 2000, writeGuard: async (args) => { repWrites.push(args); return { ok: true, channel: 'test' }; }, agents: { get: (id) => ({ id }) }, commands: { execute: async (_agent, line) => { repCmds.push(line); } } });
        check('sync: legacy raw-token override is repaired to amount-only and shadow repriced', rRep.repaired.some((x) => x.sessionId === 'srep' && x.action === 'amount-only') && rRep.repaired.some((x) => x.sessionId === 'srep' && x.action === 'reset-snapshot') && repWrites.length === 1 && repWrites[0].amount === 10 && repWrites[0].tokens === 0 && repCmds.includes('/budget reset-snapshot'), JSON.stringify({ rRep, repWrites, repCmds }));
        const hUnlock = mkHome('sync-repair-unlock');
        writeGuard(hUnlock, { sun: { sessionId: 'sun', cost: 0, shadowCost: 0, totalTokens: 0, override: { amount: 12, tokens: 9000000 }, guardDisabled: true, unknownModels: {} } });
        fs.mkdirSync(path.join(hUnlock, 'budget-officer'), { recursive: true });
        fs.writeFileSync(path.join(hUnlock, 'budget-officer', 'sync-ledger.json'), JSON.stringify({ schema: 'dsh-budget-officer/sync-ledger@1', createdAt: t0, sessions: { sun: { guardSeenOverride: '12|9000000', writtenGuardOverride: '12|9000000', lastSync: { kind: 'manual', amount: 12, tokens: 9000000, at: new Date(t0).toISOString() } } } }));
        const unCmds = [];
        const rUn = await syncOnce({ env: syncEnvOf(hUnlock), home: hUnlock, config: syncCfg, activeSchemeId: 'soft-budget-watch', now: t0 + 2000, agents: { get: (id) => ({ id }) }, commands: { execute: async (_agent, line) => { unCmds.push(line); } } });
        check('sync: unlocked legacy override is repaired without re-locking', rUn.repaired.some((x) => x.sessionId === 'sun' && x.preservedUnlock === true) && unCmds[0] === '/budget both 12 0' && unCmds[1] === '/budget unlock', JSON.stringify({ rUn, unCmds }));
        const noGuardProfile = path.join(root, 'sync-profile-noguard');
        fs.mkdirSync(path.join(noGuardProfile, 'node_modules', '@dinwlooc', 'dsh-budget-watch'), { recursive: true });
        fs.mkdirSync(path.join(noGuardProfile, 'node_modules', 'dsh-budget-guard-plugin'), { recursive: true });
        fs.writeFileSync(path.join(noGuardProfile, 'node_modules', '@dinwlooc', 'dsh-budget-watch', 'package.json'), JSON.stringify({ name: '@dinwlooc/dsh-budget-watch', version: '0.8.0' }));
        fs.writeFileSync(path.join(noGuardProfile, 'node_modules', 'dsh-budget-guard-plugin', 'package.json'), JSON.stringify({ name: 'dsh-budget-guard-plugin', version: '0.5.1' }));
        fs.writeFileSync(path.join(noGuardProfile, 'package.json'), JSON.stringify({ name: 'no-guard-profile', dependencies: { '@dinwlooc/dsh-budget-watch': '0.8.0', 'dsh-budget-guard-plugin': '0.5.1' }, dsh: { profile: { bundles: ['@dinwlooc/dsh-budget-watch'] } } }));
        const hOffGuard = mkHome('sync-guard-disabled');
        writeGuard(hOffGuard, { sgd: { sessionId: 'sgd', cost: 0, shadowCost: 0, totalTokens: 0, override: { amount: 26.01, tokens: 45734166 }, guardDisabled: true } });
        fs.mkdirSync(path.join(hOffGuard, 'budget-officer'), { recursive: true });
        fs.writeFileSync(path.join(hOffGuard, 'budget-officer', 'sync-ledger.json'), JSON.stringify({ schema: 'dsh-budget-officer/sync-ledger@1', createdAt: t0, sessions: { sgd: { guardSeenOverride: '26.01|45734166', writtenGuardOverride: '26.01|0', lastSync: { kind: 'manual', amount: 26.01, tokens: 0, repairedAt: new Date(t0).toISOString() } } } }));
        const offGuardWrites = [];
        const rOffGuard = await syncOnce({ env: { DSH_HOME: hOffGuard, DSH_PROFILE_DIR: noGuardProfile }, home: hOffGuard, config: syncCfg, activeSchemeId: 'soft-budget-watch', now: t0 + 2000, writeWatch: async (args) => { offGuardWrites.push(args); return { ok: true }; }, writeGuard: async () => ({ ok: true }) });
        check('sync: disabled guard snapshots are ignored as a sync source', rOffGuard.applied.length === 0 && offGuardWrites.length === 0 && rOffGuard.repaired.length === 0, JSON.stringify({ rOffGuard, offGuardWrites }));
        check('sync: syncEnabled=false disables writes; classification and master helpers agree', rOff.enabled === false && offWrites.length === 0 && resolveMaster({ config: { syncConflictPriority: 'auto' }, activeSchemeId: 'hard-budget-guard' }) === 'dsh-budget-guard' && classifyWatchGrant({ note: 'auto: dry' }) === 'auto' && classifyWatchGrant({ origin: 'manual-tool' }) === 'manual' && classifyWatchGrant({ origin: 'officer-sync' }) === 'officer-sync' && guardFingerprint({ override: { amount: 3, tokens: 0 } }) === '3|0');
        // 9) guard price assist: officer catalog resolves unknown guard models and writes once
        const rateEntries = [
            { providerId: 'deepseek', providerName: 'DeepSeek', modelId: 'deepseek-flash', name: 'DeepSeek V4.1 Flash 1214', canonicalId: 'deepseek/deepseek-v4.1-flash-1214', cost: { input: 0.15, output: 0.6, cacheRead: 0.003, cacheWrite: null } },
            { providerId: 'google', providerName: 'Google', modelId: 'gemini-4-neon', name: 'Gemini 4 Neon', canonicalId: 'google/gemini-4-neon', cost: { input: 3, output: 15, cacheRead: 0.15, cacheWrite: null } },
            { providerId: 'p1', providerName: 'P1', modelId: 'ambiguous-x', name: 'Ambiguous X', canonicalId: '', cost: { input: 1, output: 2, cacheRead: null, cacheWrite: null } },
            { providerId: 'p2', providerName: 'P2', modelId: 'ambiguous-x', name: 'Ambiguous X', canonicalId: '', cost: { input: 3, output: 6, cacheRead: null, cacheWrite: null } },
        ];
        const dsPrice = resolveGuardModelPrice('deepseek-v4.1-flash-1214', { entries: rateEntries, config: DEFAULTS });
        const gmPrice = resolveGuardModelPrice('gemini-4-neon', { entries: rateEntries, config: DEFAULTS });
        check('price assist resolves officer catalog prices into guard CNY tiers', dsPrice.ok === true && dsPrice.providerId === 'deepseek' && dsPrice.price.peak.input_miss === 1.08 && dsPrice.price.peak.input_hit === 0.0216 && dsPrice.price.peak.output === 4.32 && dsPrice.price.offpeak.input_miss === 1.08 && gmPrice.ok === true && gmPrice.providerId === 'google' && gmPrice.price.peak.input_miss === 21.6 && gmPrice.price.peak.output === 108 && resolveGuardModelPrice('mystery-model', { entries: rateEntries, config: DEFAULTS }).reason === 'no-catalog-match' && resolveGuardModelPrice('ambiguous-x', { entries: rateEntries, config: DEFAULTS }).reason === 'ambiguous-provider-price');
        const paHome = path.join(root, 'price-assist-home');
        fs.mkdirSync(path.join(paHome, 'budget-guard'), { recursive: true });
        fs.writeFileSync(path.join(paHome, 'budget-guard', 'snapshots.1.json'), JSON.stringify({ version: 2, savedAt: 1000, sessions: { sp: { sessionId: 'sp', unknownModels: { 'deepseek-v4.1-flash-1214': 2, 'mystery-model': 1 }, cost: 0, shadowCost: 0, totalTokens: 0 } } }));
        writeCachedCatalog({ DSH_HOME: paHome }, rateEntries);
        const paCfg = { ...DEFAULTS, guardPriceAssist: true, enableModelsDev: false };
        const paEnv = { DSH_HOME: paHome, DSH_PROFILE_DIR: syncProfile, DSH_BUDGET_OFFICER_OFFLINE: '1' };
        const paWrites = [];
        const pa1 = await runPriceAssist({ env: paEnv, home: paHome, config: paCfg, writePrices: async (args) => { paWrites.push(args); return { ok: true, localPath: 'local-prices.json', written: Object.keys(args.models).length }; }, now: 5000 });
        const paLedger = readPriceAssistLedger(paHome);
        check('price assist configures unknown guard models once and skips unmatched', pa1.ok === true && pa1.configured.length === 1 && paWrites.length === 1 && paWrites[0].models['deepseek-v4.1-flash-1214'].peak.input_miss === 1.08 && pa1.skipped.some((s) => s.model === 'mystery-model' && s.reason === 'no-catalog-match') && paLedger.models['deepseek-v4.1-flash-1214'] && paLedger.lastDecision.configured === 1);
        const pa2 = await runPriceAssist({ env: paEnv, home: paHome, config: paCfg, writePrices: async () => { throw new Error('should not write'); }, now: 6000 });
        check('price assist ledger avoids rewriting already configured models', pa2.configured.length === 0 && pa2.skipped.length === 1 && pa2.skipped[0].model === 'mystery-model' && pa2.skipped[0].reason === 'no-catalog-match', JSON.stringify(pa2));
        fs.writeFileSync(path.join(paHome, 'budget-guard', 'snapshots.1.json'), JSON.stringify({ version: 2, savedAt: 2000, sessions: { sp: { sessionId: 'sp', unknownModels: { 'gemini-4-neon': 1 }, cost: 0, shadowCost: 0, totalTokens: 0 } } }));
        const offPa = await runPriceAssist({ env: paEnv, home: paHome, config: { ...paCfg, guardPriceAssist: false }, writePrices: async () => { throw new Error('disabled'); }, now: 7000 });
        check('price assist config switch disables writes and validation covers new keys', offPa.enabled === false && validateField('guardPriceAssist', true).ok === true && validateField('guardPriceAssistIntervalSec', 9).ok === false && validateField('guardPriceAssistIntervalSec', 10).ok === true && validateField('guardPriceAssistMaxModels', 0).ok === false && validateField('guardPriceAssistProviderHints', { deepseek: 'deepseek' }).ok === true && validateField('guardPriceAssistProviderHints', { '': 'x' }).ok === false && validateField('guardPriceAssistProviderHints', ['deepseek']).ok === false);
        // funding: per-model discountFactor overrides scale one model differently from the default factor
        const modelRatePlan = {
            name: 'fixture-plan', price: 100, currency: 'USD', startAt: '2026-01-01', endAt: '2026-12-31', cycleDays: 365, refreshDays: 7,
            discountFactor: 0.04, modelDiscountFactors: { 'model-b': 0.12 },
            providerPrefixes: ['fixture-provider'], modelPrefixes: [], shared: true,
        };
        const modelRateEvents = [
            { id: 'ev-a', day: '2026-01-10', provider: 'fixture-provider', model: 'model-a', costCny: 10 },
            { id: 'ev-b', day: '2026-01-10', provider: 'fixture-provider', model: 'model-b', costCny: 10 },
        ];
        const fundingModelRates = computeFundingAmortization({ plans: [modelRatePlan], cnyPerUsd: 7.2, today: '2026-01-10', events: modelRateEvents, horizonDays: 365 });
        const carbonExpected = 10 * 0.12;
        const otherExpected = 10 * 0.04;
        const fr = fundingModelRates.plans[0];
        const carbonBucket = fundingModelRates.days['2026-01-10'];
        const carbonModel = carbonBucket && carbonBucket.amortizedModels.find((m) => m.model === 'model-b');
        const neonModel = carbonBucket && carbonBucket.amortizedModels.find((m) => m.model === 'model-a');
        check('funding modelDiscountFactors scales matched models by override and others by default', fr && fr.usedPctSources.includes('discount-rate') && Math.abs(fr.selfAmortizedCny - (carbonExpected + otherExpected)) < 1e-6 && carbonModel && Math.abs(carbonModel.costCny - carbonExpected) < 1e-6 && neonModel && Math.abs(neonModel.costCny - otherExpected) < 1e-6 && fr.modelDiscountFactors && fr.modelDiscountFactors['model-b'] === 0.12, JSON.stringify({ summary: fr && { self: fr.selfAmortizedCny, sources: fr.usedPctSources, mdf: fr.modelDiscountFactors }, carbonModel, neonModel }));
        check('funding modelDiscountFactors validates shape, factor range and default factor', fundingPlanScheduleError({ discountFactor: 0.1, modelDiscountFactors: { X: 1.5 } }).length > 0 && fundingPlanScheduleError({ discountFactor: 0.1, modelDiscountFactors: [] }).length > 0 && fundingPlanScheduleError({ modelDiscountFactors: { x: 0.1 } }).length > 0 && fundingPlanScheduleError({ discountFactor: 0.1, modelDiscountFactors: { 'Model-B': 0.2 } }) === '' && normalizeFundingPlans([{ ...modelRatePlan, modelDiscountFactors: { 'Model-B': 0.2 } }])[0].modelDiscountFactors['model-b'] === 0.2 && validateField('fundingPlans', [modelRatePlan]).ok === true && validateField('fundingPlans', [{ ...modelRatePlan, modelDiscountFactors: { 'model-b': 2 } }]).ok === false);
        // funding: relative quota multiplier scales the default factor; absolute override wins
        const modelMultPlan = { ...modelRatePlan, modelMultipliers: { 'model-b': 3 } };
        delete modelMultPlan.modelDiscountFactors;
        const fundingModelMults = computeFundingAmortization({ plans: [modelMultPlan], cnyPerUsd: 7.2, today: '2026-01-10', events: modelRateEvents, horizonDays: 365 });
        const fmr = fundingModelMults.plans[0];
        const fmrBucket = fundingModelMults.days['2026-01-10'];
        const fmrCarbon = fmrBucket && fmrBucket.amortizedModels.find((m) => m.model === 'model-b');
        const fmrNeon = fmrBucket && fmrBucket.amortizedModels.find((m) => m.model === 'model-a');
        const expectedCarbonMult = 10 * 0.04 * 3;
        check('funding modelMultipliers scale default factor for matched models', fmr && fmr.usedPctSources.includes('discount-rate') && Math.abs(fmr.selfAmortizedCny - (expectedCarbonMult + otherExpected)) < 1e-6 && fmrCarbon && Math.abs(fmrCarbon.costCny - expectedCarbonMult) < 1e-6 && fmrNeon && Math.abs(fmrNeon.costCny - otherExpected) < 1e-6 && fmr.modelMultipliers && fmr.modelMultipliers['model-b'] === 3, JSON.stringify({ summary: fmr && { self: fmr.selfAmortizedCny, mm: fmr.modelMultipliers }, fmrCarbon, fmrNeon }));
        const bothPlan = { ...modelRatePlan, modelMultipliers: { 'model-b': 3 } };
        const bothFunding = computeFundingAmortization({ plans: [bothPlan], cnyPerUsd: 7.2, today: '2026-01-10', events: modelRateEvents, horizonDays: 365 });
        const bothCarbon = bothFunding.days['2026-01-10'].amortizedModels.find((m) => m.model === 'model-b');
        check('funding modelMultipliers validate values and default requirement, absolute factor wins', fundingPlanScheduleError({ discountFactor: 0.1, modelMultipliers: { X: 0 } }).length > 0 && fundingPlanScheduleError({ discountFactor: 0.1, modelMultipliers: { x: -2 } }).length > 0 && fundingPlanScheduleError({ discountFactor: 0.1, modelMultipliers: [] }).length > 0 && fundingPlanScheduleError({ modelMultipliers: { x: 3 } }).length > 0 && fundingPlanScheduleError({ discountFactor: 0.1, modelMultipliers: { 'Model-B': 3 } }) === '' && normalizeFundingPlans([{ ...modelMultPlan, modelMultipliers: { 'Model-B': 3 } }])[0].modelMultipliers['model-b'] === 3 && validateField('fundingPlans', [modelMultPlan]).ok === true && bothCarbon && Math.abs(bothCarbon.costCny - carbonExpected) < 1e-6);
        // probe: per-model discount-factor calibration (generic adapter model override)
        const probeCfg = { ...DEFAULTS, probe: { ...DEFAULTS.probe, refreshWaitMs: 0, minimalPrompt: 'Reply OK only.' } };
        const probePlan = { ...modelRatePlan, providerPrefixes: ['mock-provider'], modelPrefixes: [], windowUsedPct: {} };
        delete probePlan.discountFactor;
        delete probePlan.modelDiscountFactors;
        const probeDeltas = [0.001, 0.002];
        let probeRemaining = 0.5; let probeDeltaIndex = 0; const probeSeenModels = [];
        const mockProbeAdapter = {
            id: 'mock-provider', cli: 'mock', model: 'model-a-low', supportsModel: true,
            detect: async () => ({ ok: true }),
            snapshot: async () => ({ ok: true, buckets: [{ name: '7d', remainingFraction: probeRemaining, resetTime: 'r1' }] }),
            sendMinimal: async (ctx) => { probeSeenModels.push(ctx.model); probeRemaining -= probeDeltas[probeDeltaIndex++]; return { ok: true, stdout: '', usage: { model: ctx.model, tokens: { inputTokens: 10, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }, costCny: null } }; },
        };
        const runMockProbe = (model, adapters = [mockProbeAdapter]) => runProbe({ config: probeCfg, plan: probePlan, provider: 'mock-provider', adapters, model, sleep: async () => {}, now: () => new Date('2026-01-10T00:00:00Z'), priceOf: async () => 1 });
        const pp1 = await runMockProbe('model-a-low');
        const pp2 = await runMockProbe('model-b-low');
        const pp3 = await runMockProbe('model-b-low', [{ ...mockProbeAdapter, supportsModel: false }]);
        const probeAlloc = 100 * 7.2 * 7 / 365;
        check('probe derives per-model discountFactor and honors model override', pp1.ok === true && pp2.ok === true && probeSeenModels.join(',') === 'model-a-low,model-b-low' && Math.abs(pp1.windowValueCny - 1000) < 1e-6 && Math.abs(pp1.discountFactor - probeAlloc / 1000) < 1e-9 && Math.abs(pp2.windowValueCny - 500) < 1e-6 && Math.abs(pp2.discountFactor - probeAlloc / 500) < 1e-9 && pp1.model === 'model-a-low' && pp2.model === 'model-b-low' && pp3.ok === false && pp3.code === 'model-override-unsupported', JSON.stringify({ pp1: { ok: pp1.ok, w: pp1.windowValueCny, f: pp1.discountFactor, m: pp1.model }, pp2: { ok: pp2.ok, w: pp2.windowValueCny, f: pp2.discountFactor, m: pp2.model }, pp3: { ok: pp3.ok, code: pp3.code }, probeSeenModels }));
        check('funding probeModels normalization and validation are generic', validateField('fundingPlans', [{ ...modelRatePlan, probeModels: { '*': 'model-a-low', 'Model-B': 'model-b-low' } }]).ok === true && validateField('fundingPlans', [{ ...modelRatePlan, probeModels: { '*': 1 } }]).ok === false && validateField('fundingPlans', [{ ...modelRatePlan, probeModels: [] }]).ok === false && normalizeFundingPlans([{ ...modelRatePlan, probeModels: { '*': 'model-a-low', 'Model-B': 'model-b-low' } }])[0].probeModels['model-b'] === 'model-b-low');
        // client: structured funding card rows roundtrip without JSON from the user
        const clientCode = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8');
        let clientFactory = null;
        const clientSandbox = { window: { __ModuleLoader__: { load: (def) => { clientFactory = def.factory; } }, addEventListener() {}, removeEventListener() {}, location: { href: 'http://localhost/' }, setTimeout, clearTimeout, setInterval, clearInterval }, document: { createElement: () => ({ style: {} }), head: { appendChild() {} }, getElementById: () => null, addEventListener() {} }, console, setTimeout, clearTimeout, setInterval, clearInterval, Promise, URL, URLSearchParams };
        clientSandbox.globalThis = clientSandbox;
        vm.createContext(clientSandbox);
        vm.runInContext(clientCode, clientSandbox);
        const clientExports = clientFactory((name) => { if (name === 'react') return { createElement: () => null, useState: (value) => [value, () => {}], useEffect: () => {}, useCallback: (fn) => fn, useMemo: (fn) => fn(), useRef: (value) => ({ current: value }) }; throw new Error('unexpected require ' + name); });
        const clientInternals = clientExports.__internals;
        const clientPlan = { ...modelRatePlan, modelMultipliers: { 'model-b': 3 }, probeModels: { '*': 'model-a-low', 'model-b': 'model-b-low' } };
        const clientCards = clientInternals.fundingPlansToCards([clientPlan]);
        const clientBack = clientInternals.fundingCardsToPlans(clientCards, (key) => key)[0];
        let clientBadThrown = false;
        try { clientInternals.fundingCardsToPlans([{ ...clientInternals.emptyFundingCard(), name: 'x', price: '1', startAt: '2026-01-01', modelFactorRows: [{ prefix: '*', factor: '0.5' }] }], (key) => key); } catch { clientBadThrown = true; }
        let clientBadMultiplierThrown = false;
        try { clientInternals.fundingCardsToPlans([{ ...clientInternals.emptyFundingCard(), name: 'x', price: '1', startAt: '2026-01-01', modelMultiplierRows: [{ prefix: 'model-b', multiplier: '-3' }] }], (key) => key); } catch { clientBadMultiplierThrown = true; }
        check('client funding cards roundtrip model rows without raw JSON', clientCards[0].probeModelRows.length === 2 && clientCards[0].modelFactorRows.length === 1 && clientCards[0].modelMultiplierRows.length === 1 && clientBack.discountFactor === 0.04 && clientBack.modelDiscountFactors['model-b'] === 0.12 && clientBack.modelMultipliers['model-b'] === 3 && clientBack.probeModels['*'] === 'model-a-low' && clientBack.probeModels['model-b'] === 'model-b-low' && clientBadThrown === true && clientBadMultiplierThrown === true, JSON.stringify({ rows: clientCards[0].probeModelRows, multipliers: clientCards[0].modelMultiplierRows, back: { factor: clientBack.discountFactor, mdf: clientBack.modelDiscountFactors, mm: clientBack.modelMultipliers, pm: clientBack.probeModels }, clientBadThrown, clientBadMultiplierThrown }));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
    const s = summary();
    printResult(s);
    return s;
}
