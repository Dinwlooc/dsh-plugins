// One-time notice queue for host-frontend toasts: new security decisions,
// anomalies and update candidates discovered by the officer stay pending until
// the operator acknowledges them. Seen ids persist under the security-officer data dir.
import fs from 'node:fs';
import path from 'node:path';
import { resolveHomeDir, readJsonFile, writeAtomicJson } from './lib/officer-kit/index.js';
import { readRecoveryRecords, findRecoveryDecisions } from './recovery.js';
import { collectAupdateSnapshot } from './update-agents/aupdate.js';

export const NOTICES_SCHEMA = 'dsh-security-officer/notices@1';
const SEEN_MAX = 800;
const PENDING_MAX = 5;

function stateFile(env) {
    return path.join(resolveHomeDir(env), 'security-officer', 'notices.json');
}

function readState(env) {
    const raw = readJsonFile(stateFile(env), {});
    const seen = raw && Array.isArray(raw.seen) ? raw.seen.filter((id) => typeof id === 'string') : [];
    const snoozed = {};
    if (raw && raw.snoozed && typeof raw.snoozed === 'object') {
        for (const [key, value] of Object.entries(raw.snoozed)) {
            if (typeof key === 'string' && Number.isFinite(Number(value))) snoozed[key] = Number(value);
        }
    }
    return { seen, snoozed };
}

function writeState(env, state) {
    writeAtomicJson(stateFile(env), { schema: NOTICES_SCHEMA, seen: state.seen.slice(-SEEN_MAX), snoozed: state.snoozed });
}

/** Recovery-decision notices stay pending until the decision is handled; they repeat after a snooze. */
export function isDecisionNoticeId(id) {
    return typeof id === 'string' && id.startsWith('recovery-decision|');
}

function decisionText(decision) {
    const name = decision.packageName || decision.target || 'plugin';
    const version = decision.version ? '@' + decision.version : '';
    const level = decision.level ? ' (' + String(decision.level) + ')' : '';
    return {
        zh: '新的安全决策待处理：' + name + version + level,
        en: 'New security decision pending: ' + name + version + level,
    };
}

function anomalyText(anomaly) {
    const name = anomaly.packageName || anomaly.target || 'plugin';
    const version = anomaly.version ? '@' + anomaly.version : '';
    const reasons = Array.isArray(anomaly.reasons) && anomaly.reasons.length > 0 ? '：' + anomaly.reasons.join(' / ') : '';
    return {
        zh: '新的异常工况：' + name + version + reasons,
        en: 'New anomaly: ' + name + version + (reasons ? ' — ' + anomaly.reasons.join(' / ') : ''),
    };
}

/** Derive stable notice ids from the current check and scan results. */
export function collectNoticeCandidates({ checks, scan, recovery = [], recoveryDecisions = [] } = {}) {
    const items = [];
    const decisions = checks && Array.isArray(checks.decisions) ? checks.decisions : [];
    for (const decision of decisions) {
        if (!decision || typeof decision !== 'object') continue;
        const name = String(decision.packageName || decision.target || '');
        if (name === '') continue;
        items.push({ id: ['decision', decision.provider || '', name, decision.version || ''].join('|'), kind: 'decision', text: decisionText(decision) });
    }
    const anomalies = checks && Array.isArray(checks.anomalies) ? checks.anomalies : [];
    for (const anomaly of anomalies) {
        if (!anomaly || typeof anomaly !== 'object') continue;
        const name = String(anomaly.packageName || anomaly.target || '');
        if (name === '') continue;
        items.push({ id: ['anomaly', anomaly.provider || '', name, anomaly.version || ''].join('|'), kind: 'anomaly', text: anomalyText(anomaly) });
    }
    const bundles = scan && Array.isArray(scan.bundles) ? scan.bundles : [];
    for (const bundle of bundles) {
        if (!bundle || bundle.status !== 'update-available' || !bundle.latest || typeof bundle.latest.version !== 'string') continue;
        const from = bundle.installedVersion ? String(bundle.installedVersion) : '—';
        items.push({
            id: ['update', bundle.name, bundle.latest.version].join('|'),
            kind: 'update',
            text: { zh: '插件可更新：' + String(bundle.name) + ' ' + from + ' → ' + bundle.latest.version, en: 'Update available: ' + String(bundle.name) + ' ' + from + ' → ' + bundle.latest.version },
        });
    }
    for (const decision of Array.isArray(recoveryDecisions) ? recoveryDecisions : []) {
        if (!decision || typeof decision.name !== 'string' || decision.name === '') continue;
        items.push({
            id: ['recovery-decision', decision.name, decision.to || '', decision.at || ''].join('|'),
            kind: 'recovery',
            text: { zh: '更新引入未激活：' + decision.name + ' ' + String(decision.to || '') + '，可在安全官一键回退到 ' + String(decision.from || ''), en: 'Update left ' + decision.name + ' ' + String(decision.to || '') + ' inactive; one-click rollback to ' + String(decision.from || '') + ' is available in the officer' },
        });
    }
    const installed = new Map();
    for (const bundle of checks && Array.isArray(checks.inventory) ? checks.inventory : []) {
        if (bundle && typeof bundle.name === 'string' && bundle.name !== '') installed.set(bundle.name, typeof bundle.version === 'string' ? bundle.version : null);
    }
    const latestRecovery = new Map();
    for (const record of Array.isArray(recovery) ? recovery : []) {
        if (!record || typeof record.name !== 'string' || record.name === '') continue;
        if (record.action === 'dismissed' || record.dismissed === true) continue;
        const bucket = String(record.name) + '@' + String(record.to || '');
        const previous = latestRecovery.get(bucket);
        if (!previous || String(record.attemptedAt || '') >= String(previous.attemptedAt || '')) latestRecovery.set(bucket, record);
    }
    for (const record of latestRecovery.values()) {
        const ok = record.ok === true;
        const current = installed.has(record.name) ? installed.get(record.name) : undefined;
        if (ok && current !== record.from) continue;
        if (!ok && current !== record.to) continue;
        items.push({
            id: ['recovery', record.name, record.to || '', ok ? 'ok' : 'failed'].join('|'),
            kind: 'recovery',
            text: ok
                ? { zh: '已自动回退 ' + record.name + ' ' + String(record.to || '') + ' → ' + String(record.from || ''), en: 'Automatically rolled back ' + record.name + ' ' + String(record.to || '') + ' → ' + String(record.from || '') }
                : { zh: '自动回退未完成：' + record.name + ' ' + String(record.to || '') + '，请在安全官面板重试或手动处理', en: 'Automatic rollback did not complete for ' + record.name + ' ' + String(record.to || '') + '; retry in the officer panel or handle manually' },
        });
    }
    const seen = new Set();
    return items.filter((item) => { if (seen.has(item.id)) return false; seen.add(item.id); return true; });
}

/** Pending notices; the first ever evaluation records a silent baseline. */
export function evaluateNotices({ checks, scan, env = process.env, recovery, recoveryDecisions, remindMinutes = 30, now = Date.now() } = {}) {
    const recoveryRecords = recovery !== undefined ? recovery : readRecoveryRecords(env);
    let decisions = recoveryDecisions;
    if (decisions === undefined) {
        try {
            const bundles = checks && Array.isArray(checks.inventory) ? checks.inventory : [];
            const snapshot = collectAupdateSnapshot({ env, home: resolveHomeDir(env), bundles, capturedAt: new Date().toISOString() });
            decisions = findRecoveryDecisions({ records: Array.isArray(snapshot.records) ? snapshot.records : [], runtime: checks ? checks.runtime || null : null, bundles, env });
        } catch { decisions = []; }
    }
    const candidates = collectNoticeCandidates({ checks, scan, recovery: recoveryRecords, recoveryDecisions: decisions });
    const file = stateFile(env);
    const existed = fs.existsSync(file);
    if (!existed) {
        const baseline = { seen: [], snoozed: {} };
        for (const item of candidates) {
            if (isDecisionNoticeId(item.id)) baseline.snoozed[item.id] = Number.MAX_SAFE_INTEGER;
            else if (!baseline.seen.includes(item.id)) baseline.seen.push(item.id);
        }
        try { writeState(env, baseline); } catch { /* baseline write failure is non-fatal */ }
        return { schema: NOTICES_SCHEMA, pending: [], seq: 0, baseline: true };
    }
    const state = readState(env);
    const seen = new Set(state.seen);
    const pending = candidates.filter((item) => {
        if (isDecisionNoticeId(item.id)) {
            const until = Number(state.snoozed[item.id] || 0);
            return !(until > now);
        }
        return !seen.has(item.id);
    }).slice(0, PENDING_MAX);
    return { schema: NOTICES_SCHEMA, pending, seq: pending.length, baseline: false };
}

/** Mark one notice as seen so it never pops again. */
export function ackNotice(id, env = process.env, options = {}) {
    const trimmed = typeof id === 'string' ? id.trim() : '';
    if (trimmed === '') return { ok: false, error: 'notice id is required' };
    const state = readState(env);
    if (isDecisionNoticeId(trimmed)) {
        const remind = Number(options.remindMinutes);
        const minutes = Number.isFinite(remind) && remind >= 0 ? remind : 30;
        state.snoozed[trimmed] = minutes > 0 ? Date.now() + minutes * 60000 : Number.MAX_SAFE_INTEGER;
    } else if (!state.seen.includes(trimmed)) {
        state.seen.push(trimmed);
    }
    try { writeState(env, state); } catch (error) { return { ok: false, error: String(error && error.message ? error.message : error) }; }
    return { ok: true, id: trimmed };
}
