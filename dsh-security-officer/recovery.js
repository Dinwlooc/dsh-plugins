// Fallback after automatic updates: only a failure attributable to the update
// becomes a pending decision, never an automatic verdict. A package held off by
// the operator's own switch or a gatekeeper (for example airlock's review-after-update
// hold or the host version gate) is not an update failure and is excluded here.
// Approving a decision rolls the package back through the host pluginManager;
// recoveryAutoApprove only auto-approves the same decision (same path, same record).
import path from 'node:path';
import { resolveHomeDir, readJsonFile, writeAtomicJson } from './lib/officer-kit/index.js';
import { officerErrorIssue } from './issues.js';

export const RECOVERY_SCHEMA = 'dsh-security-officer/recovery@1';
const RECORD_MAX = 50;

function stateFile(env) {
    return path.join(resolveHomeDir(env), 'security-officer', 'recovery.json');
}

export function readRecoveryRecords(env = process.env) {
    const raw = readJsonFile(stateFile(env), {});
    return raw && Array.isArray(raw.attempts) ? raw.attempts.filter((item) => item && typeof item === 'object') : [];
}

export function recordRecovery(entry, env = process.env) {
    const records = readRecoveryRecords(env).filter((item) => !(item && item.key === entry.key && item.action !== 'dismissed' && entry.action === 'dismissed'));
    records.push(entry);
    try { writeAtomicJson(stateFile(env), { schema: RECOVERY_SCHEMA, attempts: records.slice(-RECORD_MAX) }); } catch { /* record failure is non-fatal */ }
    return entry;
}

function timeMs(value) {
    const ms = Date.parse(typeof value === 'string' ? value : '');
    return Number.isFinite(ms) ? ms : null;
}

function handledKey(item) {
    if (!item || typeof item !== 'object') return '';
    if (typeof item.key === 'string' && item.key !== '') return item.key;
    return String(item.name || '') + '@' + String(item.to || '');
}

function fiberFailed(entry) {
    const fibers = entry && Array.isArray(entry.fibers) ? entry.fibers : [];
    return fibers.some((fiber) => fiber && (fiber.state === 'FAILED' || fiber.error));
}

/**
 * Update records introduced by a linked updater that currently look like an
 * update-caused activation failure: the package is still enabled (not held by a
 * switch or gatekeeper), its runtime entry is unhealthy with a concrete fiber
 * failure, and the host did not reject it on the version gate. Each result is a
 * pending decision; approving it calls recoverUpdate.
 */
export function findRecoveryDecisions({ records = [], runtime = null, bundles = [], env = process.env, now = new Date(), windowHours = 24 } = {}) {
    const attempts = readRecoveryRecords(env);
    const handled = new Set(attempts.map(handledKey).filter((key) => key !== ''));
    const bundleByName = new Map();
    for (const bundle of Array.isArray(bundles) ? bundles : []) {
        if (bundle && typeof bundle.name === 'string' && bundle.name !== '') bundleByName.set(bundle.name, bundle);
    }
    const unhealthyByName = new Map();
    for (const item of runtime && Array.isArray(runtime.unhealthy) ? runtime.unhealthy : []) {
        if (item && typeof item.name === 'string' && item.name !== '') unhealthyByName.set(item.name, item);
    }
    const windowMs = Math.max(1, Number(windowHours) || 24) * 3600000;
    const nowMs = now && typeof now.getTime === 'function' ? now.getTime() : Date.now();
    const out = [];
    for (const entry of Array.isArray(records) ? records : []) {
        if (!entry || typeof entry !== 'object') continue;
        if (typeof entry.name !== 'string' || typeof entry.from !== 'string' || typeof entry.to !== 'string') continue;
        if (entry.name === '' || entry.from === '' || entry.to === '') continue;
        if (entry.status === 'rolled-back') continue;
        const at = timeMs(entry.at);
        if (at === null || nowMs - at > windowMs || at - nowMs > 300000) continue;
        const key = entry.name + '@' + entry.to + '@' + String(entry.at || '');
        if (handled.has(key)) continue;
        const bundle = bundleByName.get(entry.name) || null;
        if (bundle) {
            if (bundle.enabled === false) continue;
            if (bundle.error && bundle.error.code === 'incompatible-version') continue;
        }
        const unhealthy = unhealthyByName.get(entry.name) || null;
        if (!unhealthy || !fiberFailed(unhealthy)) continue;
        out.push({
            key,
            name: entry.name,
            from: entry.from,
            to: entry.to,
            at: entry.at || null,
            reason: 'activation-failed',
            evidence: { fibers: (Array.isArray(unhealthy.fibers) ? unhealthy.fibers : []).map((fiber) => ({ state: fiber && fiber.state ? String(fiber.state) : null, error: fiber && fiber.error ? String(fiber.error) : null })) },
            actions: [
                { id: 'recover-approve', label: { zh: '回退到 ' + entry.from, en: 'Roll back to ' + entry.from }, params: { name: entry.name } },
                { id: 'recover-dismiss', label: { zh: '忽略', en: 'Dismiss' }, params: { name: entry.name } },
            ],
        });
    }
    return out;
}

/** Roll one package back to `from` through the host pluginManager and verify it is healthy again. */
export async function recoverUpdate({ pluginManager, target, now = new Date(), runtimeProvider } = {}) {
    const capturedAt = now && typeof now.toISOString === 'function' ? now.toISOString() : new Date().toISOString();
    const base = {
        schema: RECOVERY_SCHEMA,
        key: target && target.key ? String(target.key) : '',
        name: target && target.name ? String(target.name) : '',
        from: target && target.from ? String(target.from) : '',
        to: target && target.to ? String(target.to) : '',
        attemptedAt: capturedAt,
        action: 'rollback',
        ok: false,
        detail: null,
        issues: [],
    };
    if (base.name === '' || base.from === '') {
        const message = 'recovery target is incomplete';
        return { ...base, detail: message, issues: [officerErrorIssue(message, { code: 'E_RECOVERY_INVALID_TARGET', severity: 'warn' })] };
    }
    if (!pluginManager || typeof pluginManager.removeBundle !== 'function' || typeof pluginManager.installBundle !== 'function') {
        const message = 'host pluginManager cannot roll back ' + base.name + ' (removeBundle/installBundle unavailable)';
        return { ...base, detail: message, issues: [officerErrorIssue(message, { code: 'E_RECOVERY_HOST_UNAVAILABLE', severity: 'error', facts: { name: base.name, from: base.from } })] };
    }
    let rolledBack = false;
    let rollbackError = null;
    try {
        await pluginManager.removeBundle(base.name);
        const raw = await pluginManager.installBundle(base.name + '@' + base.from, { enabled: true });
        const result = raw && raw.result ? raw.result : raw;
        const application = result && typeof result.application === 'string' ? result.application : 'failed';
        if (application === 'applied' || application === 'restart-required' || application === 'overridden') rolledBack = true;
        else rollbackError = result && result.error ? result.error : { application };
    } catch (error) {
        rollbackError = { code: 'exception', diagnostic: String(error && error.message ? error.message : error) };
    }
    if (rolledBack && typeof runtimeProvider === 'function') {
        try {
            const runtime = runtimeProvider();
            const stillUnhealthy = runtime && Array.isArray(runtime.unhealthy) ? runtime.unhealthy.some((item) => item && item.name === base.name) : false;
            if (stillUnhealthy) { rolledBack = false; rollbackError = { code: 'still-unhealthy' }; }
        } catch { /* verification unavailable: keep the host application verdict */ }
    }
    if (rolledBack) return { ...base, ok: true, detail: null, issues: [] };
    const message = 'automatic rollback of ' + base.name + ' ' + base.to + ' -> ' + base.from + ' failed';
    return { ...base, ok: false, detail: rollbackError, issues: [officerErrorIssue(message, { code: 'E_RECOVERY_FAILED', severity: 'error', facts: { name: base.name, from: base.from, to: base.to } })] };
}

/** Record that the operator dismissed a pending recovery decision. */
export function dismissRecovery(decision, env = process.env, now = new Date()) {
    const capturedAt = now && typeof now.toISOString === 'function' ? now.toISOString() : new Date().toISOString();
    const entry = {
        schema: RECOVERY_SCHEMA,
        key: decision && decision.key ? String(decision.key) : '',
        name: decision && decision.name ? String(decision.name) : '',
        from: decision && decision.from ? String(decision.from) : '',
        to: decision && decision.to ? String(decision.to) : '',
        attemptedAt: capturedAt,
        action: 'dismissed',
        ok: false,
        dismissed: true,
        detail: 'dismissed',
        issues: [],
    };
    recordRecovery(entry, env);
    return entry;
}

export function summarizeRecovery(records = []) {
    const list = (Array.isArray(records) ? records : []).filter((item) => item && item.action !== 'dismissed');
    const recovered = list.filter((item) => item && item.ok === true).length;
    const failed = list.length - recovered;
    return { total: list.length, recovered, failed };
}
