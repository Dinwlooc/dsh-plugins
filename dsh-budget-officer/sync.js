// Budget sync: manual grants are broadcast from the budget officer to linked controllers;
// automatic grants are governed by the active master scheme; short-window conflicts resolve
// by priority. One-hop propagation (origin 'officer-sync' / recorded guard fingerprints)
// prevents feedback loops.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { convertBudget } from './convert.js';
import { DEFAULTS } from './config.js';
import { readSchemeState } from './schemes.js';
import { readSessionStates as readWatchStates, isInstalled as isWatchInstalled } from './adapters/budget-watch.js';
import { readSessionStates as readGuardStates, writeSessionBudget, isInstalled as isGuardInstalled, isEnabled as isGuardEnabled, runGuardCommand } from './adapters/dsh-budget-guard.js';
import { readPriceAssistLedger } from './price_assist.mjs';
import { createSection, createDiagnosticIssue } from './lib/officer-kit/index.js';

export const SYNC_SCHEMA = 'dsh-budget-officer/sync-ledger@1';
export const SYNC_SECTION_SCHEMA = 'dsh-budget-officer/budget.sync@1';
export const WATCH_ID = 'budget-watch';
export const GUARD_ID = 'dsh-budget-guard';

export function syncLedgerFile(home) { return path.join(home, 'budget-officer', 'sync-ledger.json'); }
function emptyLedger(now) { return { schema: SYNC_SCHEMA, createdAt: Number(now) || Date.now(), updatedAt: null, lastRunAt: null, lastDecision: null, sessions: {} }; }
export function readSyncLedger(home) {
    try {
        const parsed = JSON.parse(fs.readFileSync(syncLedgerFile(home), 'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return { ...emptyLedger(parsed.createdAt), ...parsed, sessions: parsed.sessions && typeof parsed.sessions === 'object' && !Array.isArray(parsed.sessions) ? parsed.sessions : {} };
        }
    } catch { /* default below */ }
    return emptyLedger(Date.now());
}
export function writeSyncLedger(home, ledger) {
    const file = syncLedgerFile(home);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
    try { fs.writeFileSync(temp, JSON.stringify(ledger, null, 2) + '\n', 'utf8'); fs.renameSync(temp, file); }
    catch (error) { try { fs.unlinkSync(temp); } catch {} throw error; }
}
export function ensureSyncLedger(home, now = Date.now()) {
    if (!home) return emptyLedger(now);
    const file = syncLedgerFile(home);
    if (fs.existsSync(file)) return readSyncLedger(home);
    const ledger = emptyLedger(now);
    try { writeSyncLedger(home, ledger); } catch { /* best effort */ }
    return ledger;
}
export function resolveMaster({ config = {}, activeSchemeId } = {}) {
    const configured = config && typeof config.syncConflictPriority === 'string' ? config.syncConflictPriority : '';
    if (configured === WATCH_ID || configured === GUARD_ID) return configured;
    return activeSchemeId === 'hard-budget-guard' ? GUARD_ID : WATCH_ID;
}
function round2(value) { return Math.round(value * 100) / 100; }
function convertNative(amount, unit, config, targetUnit) {
    const result = convertBudget({ amount, unit, config, targetUnit, policy: config && config.conversionPolicy === 'conservative' ? 'conservative' : 'estimate' });
    if (!result || result.ok !== true || !result.native) return NaN;
    return Number(result.native.value);
}
export function watchGrantId(grant) {
    if (!grant || typeof grant !== 'object') return '';
    if (typeof grant.id === 'string' && grant.id) return grant.id;
    return [grant.tokens, grant.at || '', grant.note || ''].join('|');
}
export function classifyWatchGrant(grant) {
    if (!grant || typeof grant !== 'object') return 'none';
    const origin = typeof grant.origin === 'string' ? grant.origin : '';
    if (origin === 'officer-sync') return 'officer-sync';
    if (origin === 'auto') return 'auto';
    if (origin === 'manual-tool' || origin === 'manual-ui' || origin === 'manual') return 'manual';
    const note = typeof grant.note === 'string' ? grant.note : '';
    if (note.startsWith('auto:')) return 'auto';
    if (note.startsWith('officer-sync')) return 'officer-sync';
    return 'manual';
}
export function guardFingerprint(state) {
    if (!state || typeof state !== 'object') return '';
    const override = state.override && typeof state.override === 'object' ? state.override : {};
    return String(Number(override.amount) || 0) + '|' + String(Number(override.tokens) || 0);
}
function syncIssue(code, title, summary, observed, facts) {
    return createDiagnosticIssue({
        code, severity: 'warn', layer: 'officer', source: 'budget-officer',
        user: { title: { zh: title, en: title }, summary: { zh: summary, en: summary }, nextSteps: [] },
        developer: { observed: String(observed || '') },
        llm: { summary: code + ': ' + String(observed || ''), facts: facts || {} },
    });
}
async function defaultWriteWatch({ payload, serviceProbe, host, fetchImpl }) {
    let service;
    try { service = typeof serviceProbe === 'function' ? serviceProbe('budgetWatch') : undefined; } catch { service = undefined; }
    if (service && typeof service.grant === 'function') {
        try {
            const result = await service.grant(payload);
            if (result && typeof result === 'object' && result.ok === false) return { ok: false, channel: 'service', error: String(result.error || 'watch grant failed') };
            return { ok: true, channel: 'service', result };
        } catch (error) { return { ok: false, channel: 'service', error: String(error && error.message ? error.message : error) }; }
    }
    const target = /^(?:127\.0\.0\.1|localhost):\d{1,5}$/.test(String(host || '')) ? String(host) : '';
    const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
    if (!target || !doFetch) return { ok: false, channel: 'http', error: target ? 'fetch unavailable' : 'loopback host unavailable' };
    try {
        const response = await doFetch('http://' + target + '/api/budget-watch/grant', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(payload) });
        const body = await response.json().catch(() => null);
        if (!response.ok || !body || body.ok === false) return { ok: false, channel: 'http', error: (body && body.error) || ('HTTP ' + response.status) };
        return { ok: true, channel: 'http', result: body };
    } catch (error) { return { ok: false, channel: 'http', error: String(error && error.message ? error.message : error) }; }
}
async function applyWatchToGuard({ sessionId, event, guardState, config, host, serviceProbe, commands, agents, fetchImpl, writeGuard }) {
    if (guardState && guardState.guardDisabled === true) return { ok: false, skip: true, code: 'guard-unlocked', error: 'dsh-budget-guard session is unlocked; sync skipped' };
    const remaining = Math.max(0, Number(event.state.granted) - Number(event.state.usedWeighted));
    if (!(remaining > 0)) return { ok: false, skip: true, code: 'zero-remaining', error: 'watch grant has no remaining budget to sync' };
    const amountCny = convertNative(remaining, 'weightedTokens', config, 'CNY');
    if (!Number.isFinite(amountCny)) return { ok: false, error: 'unit conversion failed' };
    const spentCost = guardState ? (Number(guardState.cost) || 0) + (Number(guardState.shadowCost) || 0) : 0;
    const amount = Math.max(0.01, round2(spentCost + amountCny));
    // Sync the amount line only: weighted tokens are a money-equivalent unit, not raw tokens.
    // Guard's token dimension counts raw tokens (cache reads included); clear it (0 = not budgeted).
    const tokens = 0;
    const writer = typeof writeGuard === 'function' ? writeGuard : writeSessionBudget;
    const result = await writer({ sessionId, amount, tokens, host, commands, agents, fetchImpl, config });
    if (!result || result.ok !== true) return { ok: false, error: (result && result.error) || 'guard write failed', channel: result && result.channel };
    return { ok: true, to: GUARD_ID, amount, tokens, channel: result.channel, writtenFingerprint: amount + '|0' };
}
async function applyGuardToWatch({ sessionId, event, config, host, serviceProbe, fetchImpl, writeWatch }) {
    const state = event.state || {};
    const override = state.override && typeof state.override === 'object' ? state.override : {};
    const amountLimit = Number(override.amount) || 0;
    const spentCost = (Number(state.cost) || 0) + (Number(state.shadowCost) || 0);
    if (!(amountLimit > 0)) return { ok: false, skip: true, code: 'no-amount-budget', error: 'guard has no amount budget to sync; token-only budgets are not convertible' };
    const remainingCny = amountLimit - spentCost;
    if (!(remainingCny > 0)) return { ok: false, skip: true, code: 'no-remaining', error: 'guard amount budget has no remaining allowance to sync' };
    const weighted = convertNative(remainingCny, 'CNY', config, 'weightedTokens');
    if (!Number.isFinite(weighted) || !(weighted > 0)) return { ok: false, skip: true, code: 'no-remaining', error: 'guard amount budget has no remaining allowance to sync' };
    const tokens = Math.max(1, Math.ceil(weighted));
    const syncId = crypto.randomUUID();
    const payload = { sessionId, tokens, note: 'officer-sync: dsh-budget-guard manual grant', origin: 'officer-sync', syncId };
    const result = typeof writeWatch === 'function' ? await writeWatch({ payload, serviceProbe, host, fetchImpl }) : await defaultWriteWatch({ payload, serviceProbe, host, fetchImpl });
    if (!result || result.ok !== true) return { ok: false, error: (result && result.error) || 'watch grant failed', channel: result && result.channel };
    return { ok: true, to: WATCH_ID, tokens, syncId, channel: result.channel };
}
export async function syncOnce({ env = process.env, home, config = {}, activeSchemeId, host = '', serviceProbe, commands, agents, fetchImpl, writeGuard, writeWatch, now = Date.now(), reason = 'tick' } = {}) {
    const h = home || (env && env._home) || (env && env.DSH_HOME) || '';
    if (!h) return { ok: false, enabled: false, error: 'missing-home', applied: [], skipped: [], conflicts: [], issues: [] };
    const cfg = { ...DEFAULTS, ...(config || {}) };
    if (cfg.syncEnabled !== true) return { ok: true, enabled: false, reason, applied: [], skipped: [{ reason: 'disabled' }], conflicts: [], issues: [] };
    const schemeId = activeSchemeId !== undefined ? activeSchemeId : readSchemeState(env || {}, h).activeSchemeId;
    const master = resolveMaster({ config: cfg, activeSchemeId: schemeId });
    const ledger = readSyncLedger(h);
    if (!Number.isFinite(Number(ledger.createdAt))) ledger.createdAt = now;
    const guardInstalled = isGuardInstalled({ env: { ...(env || {}), DSH_HOME: h } });
    const guardActive = isGuardEnabled({ env: { ...(env || {}), DSH_HOME: h } });
    const watchInstalled = isWatchInstalled({ env: { ...(env || {}), DSH_HOME: h } });
    const watchStates = readWatchStates({ env: { ...(env || {}), DSH_HOME: h } });
    const rawGuardStates = readGuardStates({ env: { ...(env || {}), DSH_HOME: h } });
    const guardStates = guardActive ? rawGuardStates : {};
    if (!guardActive) {
        for (const [sessionId, gs] of Object.entries(rawGuardStates)) {
            if (!gs) continue;
            const entry = ledger.sessions[sessionId] || (ledger.sessions[sessionId] = {});
            const fp = guardFingerprint(gs);
            if (entry.lastSync && entry.lastSync.repairedAt && entry.legacyGuardOverride === undefined && fp !== entry.writtenGuardOverride) entry.legacyGuardOverride = fp;
        }
    }
    const report = { ok: true, enabled: true, reason, master, at: new Date(now).toISOString(), applied: [], skipped: [], conflicts: [], issues: [], repaired: [] };
    const assistLedger = readPriceAssistLedger(h);
    // Repair legacy overrides written by the earlier raw-token sync: clear the token dimension,
    // preserve an unlocked state, and reprice historical unknown-model shadow once prices exist.
    for (const [sessionId, gs] of Object.entries(guardStates)) {
        if (!gs) continue;
        const entry = ledger.sessions[sessionId] || (ledger.sessions[sessionId] = {});
        const override = gs.override && typeof gs.override === 'object' ? gs.override : {};
        const amount = Number(override.amount) || 0;
        const tokens = Number(override.tokens) || 0;
        if (!(tokens > 0) || !(amount > 0)) continue;
        const fromOfficer = entry.writtenGuardOverride === guardFingerprint(gs) || Number(entry.lastSync && entry.lastSync.tokens) > 0 || entry.legacyGuardOverride === guardFingerprint(gs);
        if (!fromOfficer) continue;
        const wasUnlocked = gs.guardDisabled === true;
        let repairedChannel = '';
        if (wasUnlocked) {
            const cmd = await runGuardCommand({ sessionId, line: '/budget both ' + amount + ' 0', commands, agents });
            if (!cmd || cmd.ok !== true) { report.skipped.push({ sessionId, reason: 'legacy-repair-skipped', code: 'no-live-agent' }); continue; }
            await runGuardCommand({ sessionId, line: '/budget unlock', commands, agents });
            repairedChannel = 'command';
        } else {
            const writer = typeof writeGuard === 'function' ? writeGuard : writeSessionBudget;
            const res = await writer({ sessionId, amount, tokens: 0, host, commands, agents, fetchImpl, config: cfg });
            if (!res || res.ok !== true) { report.skipped.push({ sessionId, reason: 'legacy-repair-failed', error: res && res.error }); continue; }
            repairedChannel = res.channel || '';
        }
        entry.legacyGuardOverride = guardFingerprint(gs);
        entry.writtenGuardOverride = amount + '|0';
        entry.lastSync = { ...(entry.lastSync || {}), repairedAt: new Date(now).toISOString(), amount, tokens: 0 };
        report.repaired.push({ sessionId, action: 'amount-only', amount, tokens: 0, channel: repairedChannel, preservedUnlock: wasUnlocked });
        const unknownKeys = Object.keys(gs.unknownModels || {});
        const assisted = unknownKeys.some((model) => assistLedger.models && assistLedger.models[model]);
        if (assisted && Number(gs.shadowCost) > 0) {
            const reset = await runGuardCommand({ sessionId, line: '/budget reset-snapshot', commands, agents });
            if (reset && reset.ok === true) report.repaired.push({ sessionId, action: 'reset-snapshot' });
            else report.skipped.push({ sessionId, reason: 'shadow-reprice-skipped', code: 'no-live-agent' });
        }
        guardStates[sessionId] = { ...gs, override: { amount, tokens: 0 }, guardDisabled: wasUnlocked };
    }
    const ids = [...new Set([...Object.keys(watchStates), ...Object.keys(guardStates), ...Object.keys(ledger.sessions || {})])].sort();
    const windowMs = Number(cfg.syncConflictWindowMs) || 0;
    for (const sessionId of ids) {
        const entry = ledger.sessions[sessionId] && typeof ledger.sessions[sessionId] === 'object' ? ledger.sessions[sessionId] : (ledger.sessions[sessionId] = {});
        const ws = watchStates[sessionId];
        const gs = guardStates[sessionId];
        let watchEvent = null;
        if (ws && ws.lastGrant) {
            const gid = watchGrantId(ws.lastGrant);
            const kind = classifyWatchGrant(ws.lastGrant);
            const atMs = Date.parse(ws.lastGrant.at || '');
            const stamp = Number.isFinite(atMs) ? atMs : now;
            if (entry.watchSeenGrantId === undefined) {
                const fresh = Number.isFinite(atMs) && atMs >= Number(ledger.createdAt || 0);
                if (kind === 'officer-sync' || (kind === 'auto' && master !== WATCH_ID)) {
                    entry.watchSeenGrantId = gid;
                    if (kind === 'auto' && master !== WATCH_ID) report.skipped.push({ sessionId, source: WATCH_ID, reason: 'auto-not-master' });
                } else if (fresh) {
                    watchEvent = { source: WATCH_ID, kind, at: stamp, id: gid, grant: ws.lastGrant, state: ws };
                } else {
                    entry.watchSeenGrantId = gid;
                }
            } else if (entry.watchSeenGrantId !== gid) {
                if (kind === 'officer-sync') entry.watchSeenGrantId = gid;
                else if (kind === 'auto' && master !== WATCH_ID) { entry.watchSeenGrantId = gid; report.skipped.push({ sessionId, source: WATCH_ID, reason: 'auto-not-master' }); }
                else watchEvent = { source: WATCH_ID, kind, at: stamp, id: gid, grant: ws.lastGrant, state: ws };
            }
        }
        let guardEvent = null;
        if (gs) {
            const fp = guardFingerprint(gs);
            if (entry.guardSeenOverride === undefined) entry.guardSeenOverride = fp;
            else if (entry.guardSeenOverride !== fp) {
                if (entry.writtenGuardOverride && entry.writtenGuardOverride === fp) entry.guardSeenOverride = fp;
                else {
                    const override = gs.override && typeof gs.override === 'object' ? gs.override : {};
                    if ((Number(override.amount) || 0) > 0 || (Number(override.tokens) || 0) > 0) guardEvent = { source: GUARD_ID, kind: 'manual', at: now, fp, state: gs };
                    else entry.guardSeenOverride = fp;
                }
            }
        }
        const events = [watchEvent, guardEvent].filter(Boolean);
        if (events.length === 0) continue;
        let winners = [];
        if (events.length === 2) {
            const winner = events.find((item) => item.source === master) || events[0];
            const loser = events.find((item) => item !== winner);
            if (winner.source === WATCH_ID) entry.watchSeenGrantId = winner.id; else entry.guardSeenOverride = winner.fp;
            if (loser.source === WATCH_ID) entry.watchSeenGrantId = loser.id; else entry.guardSeenOverride = loser.fp;
            report.conflicts.push({ sessionId, sources: events.map((item) => item.source), winner: winner.source, loser: loser.source, windowMs, reason: 'same-tick' });
            winners = [winner];
        } else {
            const ev = events[0];
            const lastSource = entry.lastManualSource;
            const lastAt = Number(entry.lastManualAt) || 0;
            const contested = ev.kind === 'manual' && Boolean(lastSource) && lastSource !== ev.source && (now - lastAt) >= 0 && (now - lastAt) <= windowMs;
            if (contested) {
                if (master === ev.source) winners = [ev];
                else {
                    if (ev.source === WATCH_ID) entry.watchSeenGrantId = ev.id; else entry.guardSeenOverride = ev.fp;
                    entry.lastManualAt = now;
                    report.conflicts.push({ sessionId, sources: [lastSource, ev.source], winner: master, loser: ev.source, windowMs, reason: 'short-window' });
                    report.skipped.push({ sessionId, source: ev.source, reason: 'conflict-suppressed', winner: master });
                    continue;
                }
            } else winners = [ev];
        }
        for (const ev of winners) {
            if (ev.source === WATCH_ID && (cfg.syncToBudgetGuard !== true || !guardActive)) { entry.watchSeenGrantId = ev.id; report.skipped.push({ sessionId, source: ev.source, reason: cfg.syncToBudgetGuard !== true ? 'direction-disabled' : 'target-unavailable', to: GUARD_ID }); continue; }
            if (ev.source === GUARD_ID && (cfg.syncToBudgetWatch !== true || !watchInstalled)) { entry.guardSeenOverride = ev.fp; report.skipped.push({ sessionId, source: ev.source, reason: cfg.syncToBudgetWatch !== true ? 'direction-disabled' : 'target-unavailable', to: WATCH_ID }); continue; }
            const outcome = ev.source === WATCH_ID
                ? await applyWatchToGuard({ sessionId, event: ev, guardState: gs, config: cfg, host, serviceProbe, commands, agents, fetchImpl, writeGuard })
                : await applyGuardToWatch({ sessionId, event: ev, config: cfg, host, serviceProbe, fetchImpl, writeWatch });
            if (outcome && outcome.ok === true) {
                if (ev.source === WATCH_ID) {
                    entry.watchSeenGrantId = ev.id;
                    if (outcome.writtenFingerprint) entry.writtenGuardOverride = outcome.writtenFingerprint;
                } else entry.guardSeenOverride = ev.fp;
                if (ev.kind === 'manual') { entry.lastManualAt = Math.max(now, Number(ev.at) || 0); entry.lastManualSource = ev.source; }
                entry.lastSync = { at: new Date(now).toISOString(), from: ev.source, to: outcome.to, kind: ev.kind, ...(outcome.amount !== undefined ? { amount: outcome.amount } : {}), ...(outcome.tokens !== undefined ? { tokens: outcome.tokens } : {}), ...(outcome.channel ? { channel: outcome.channel } : {}) };
                report.applied.push({ sessionId, from: ev.source, to: outcome.to, kind: ev.kind, ...(outcome.amount !== undefined ? { amount: outcome.amount } : {}), ...(outcome.tokens !== undefined ? { tokens: outcome.tokens } : {}) });
            } else {
                const skip = Boolean(outcome && outcome.skip === true);
                if (skip) { if (ev.source === WATCH_ID) entry.watchSeenGrantId = ev.id; else entry.guardSeenOverride = ev.fp; }
                const rec = { sessionId, source: ev.source, reason: 'sync-failed', code: (outcome && outcome.code) || 'error', error: (outcome && outcome.error) || 'unknown error' };
                report.skipped.push(rec);
                if (!skip) report.issues.push(syncIssue('E_SYNC_WRITE_FAILED', '预算同步写入失败', '预算官未能把手动拨款同步到另一控制器：' + rec.error, sessionId + ': ' + rec.error, { sessionId, source: ev.source, to: ev.source === WATCH_ID ? GUARD_ID : WATCH_ID, error: rec.error }));
            }
        }
    }
    ledger.updatedAt = new Date(now).toISOString();
    ledger.lastRunAt = ledger.updatedAt;
    ledger.lastDecision = { reason, master, applied: report.applied.length, skipped: report.skipped.length, conflicts: report.conflicts.length, issues: report.issues.length, repaired: report.repaired.length };
    try { writeSyncLedger(h, ledger); } catch (error) { report.ok = false; report.error = String(error && error.message ? error.message : error); }
    return report;
}
export function syncSnapshot({ env = process.env, home, config = {}, activeSchemeId } = {}) {
    const h = home || (env && env._home) || (env && env.DSH_HOME) || '';
    const cfg = { ...DEFAULTS, ...(config || {}) };
    const ledger = h ? readSyncLedger(h) : emptyLedger(Date.now());
    const schemeId = activeSchemeId !== undefined ? activeSchemeId : (h ? readSchemeState(env || {}, h).activeSchemeId : 'soft-budget-watch');
    const master = resolveMaster({ config: cfg, activeSchemeId: schemeId });
    const sessions = Object.entries(ledger.sessions || {}).map(([sessionId, entry]) => ({ sessionId, ...entry })).sort((a, b) => String((b.lastSync && b.lastSync.at) || '').localeCompare(String((a.lastSync && a.lastSync.at) || '')));
    return { enabled: cfg.syncEnabled === true, master, conflictWindowMs: cfg.syncConflictWindowMs, intervalSec: cfg.syncIntervalSec, lastRunAt: ledger.lastRunAt || null, lastDecision: ledger.lastDecision || null, sessions };
}
export function buildSyncSection({ env = process.env, home, config = {}, activeSchemeId, observedAt } = {}) {
    const snapshot = syncSnapshot({ env, home, config, activeSchemeId });
    return createSection({
        schema: SYNC_SECTION_SCHEMA, status: 'ok', observedAt: observedAt || new Date().toISOString(), stale: false, source: 'budget-officer',
        data: { enabled: snapshot.enabled, master: snapshot.master, conflictWindowMs: snapshot.conflictWindowMs, intervalSec: snapshot.intervalSec, lastRunAt: snapshot.lastRunAt, lastDecision: snapshot.lastDecision, sessions: snapshot.sessions.slice(0, 50) },
        summary: { enabled: snapshot.enabled, master: snapshot.master, sessions: snapshot.sessions.length, applied: snapshot.lastDecision ? snapshot.lastDecision.applied : 0, conflicts: snapshot.lastDecision ? snapshot.lastDecision.conflicts : 0 },
        issues: [],
    });
}

