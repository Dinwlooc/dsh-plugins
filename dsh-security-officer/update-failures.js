// Persistent record of plugin update failures. Failures are written after every
// failed update (including ones that were rolled back) and stay visible as
// anomalies until the operator explicitly acknowledges them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export const UPDATE_FAILURES_SCHEMA = 'dsh-security-officer/update-failures@1';
export const UPDATE_FAILURES_DEFAULTS = Object.freeze({
    dirName: 'security-officer',
    fileName: 'update-failures.json',
    maxEntries: 50,
});

function homeDir(env) {
    const source = env && typeof env === 'object' ? env : process.env;
    const raw = typeof source.DSH_HOME === 'string' && source.DSH_HOME.trim() !== '' ? source.DSH_HOME.trim() : path.join(os.homedir(), '.dsh');
    return raw;
}

export function updateFailuresFile(env = process.env) {
    return path.join(homeDir(env), UPDATE_FAILURES_DEFAULTS.dirName, UPDATE_FAILURES_DEFAULTS.fileName);
}

function emptyStore() {
    return { schema: UPDATE_FAILURES_SCHEMA, failures: [] };
}

function normalizeFailure(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || raw.id === '') return null;
    return {
        id: raw.id,
        name: typeof raw.name === 'string' ? raw.name : String(raw.name ?? ''),
        from: raw.from == null ? null : String(raw.from),
        to: raw.to == null ? null : String(raw.to),
        attemptedAt: typeof raw.attemptedAt === 'string' ? raw.attemptedAt : null,
        reason: typeof raw.reason === 'string' ? raw.reason : 'update-failed',
        detail: raw.detail == null ? null : raw.detail,
        rolledBack: raw.rolledBack === true,
        rollbackError: raw.rollbackError == null ? null : raw.rollbackError,
    };
}

export function readUpdateFailures(env = process.env) {
    const file = updateFailuresFile(env);
    try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        const list = parsed && Array.isArray(parsed.failures) ? parsed.failures.map(normalizeFailure).filter(Boolean) : [];
        return { schema: UPDATE_FAILURES_SCHEMA, failures: list };
    } catch {
        return emptyStore();
    }
}

function writeStore(store, env) {
    const file = updateFailuresFile(env);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
    fs.renameSync(tmp, file);
}

export function recordUpdateFailure(entry = {}, env = process.env) {
    const store = readUpdateFailures(env);
    const record = normalizeFailure({
        id: 'upf-' + Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex'),
        name: entry.name,
        from: entry.from,
        to: entry.to,
        attemptedAt: typeof entry.attemptedAt === 'string' ? entry.attemptedAt : new Date().toISOString(),
        reason: typeof entry.reason === 'string' && entry.reason !== '' ? entry.reason : 'update-failed',
        detail: entry.detail == null ? null : entry.detail,
        rolledBack: entry.rolledBack === true,
        rollbackError: entry.rollbackError == null ? null : entry.rollbackError,
    });
    const max = UPDATE_FAILURES_DEFAULTS.maxEntries;
    const next = [record, ...store.failures.filter((item) => item.id !== record.id)].slice(0, max);
    writeStore({ schema: UPDATE_FAILURES_SCHEMA, failures: next }, env);
    return record;
}

export function ackUpdateFailure(failureId, env = process.env) {
    const id = typeof failureId === 'string' ? failureId.trim() : '';
    if (id === '') return null;
    const store = readUpdateFailures(env);
    const removed = store.failures.find((item) => item.id === id) || null;
    if (!removed) return null;
    const next = store.failures.filter((item) => item.id !== id);
    writeStore({ schema: UPDATE_FAILURES_SCHEMA, failures: next }, env);
    return removed;
}

export function updateFailureAnomalies(env = process.env, now = new Date()) {
    const store = readUpdateFailures(env);
    return store.failures.map((failure) => {
        const from = failure.from == null ? '—' : String(failure.from);
        const to = failure.to == null ? '—' : String(failure.to);
        const reasons = [failure.reason];
        if (failure.rolledBack) reasons.push('rolled back to ' + from);
        else if (failure.rollbackError) reasons.push('rollback failed: ' + String(failure.rollbackError));
        if (failure.detail) reasons.push(typeof failure.detail === 'object' ? String(failure.detail.diagnostic || failure.detail.code || JSON.stringify(failure.detail)) : String(failure.detail));
        const summary = from + ' → ' + to + ' · ' + failure.reason + (failure.rolledBack ? ' · rolled back' : (failure.rollbackError ? ' · rollback failed' : ''));
        return {
            packageName: failure.name,
            version: failure.to,
            level: 'review',
            checkedAt: failure.attemptedAt || (now instanceof Date ? now.toISOString() : new Date().toISOString()),
            reasons,
            summary,
            enabled: true,
            provider: 'security-officer',
            failureId: failure.id,
            actions: [{ id: 'ack-update-failure', route: '/security-officer/api/update-failures/ack', body: { failureId: failure.id }, primary: true }],
        };
    });
}
