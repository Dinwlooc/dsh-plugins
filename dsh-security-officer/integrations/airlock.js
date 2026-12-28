// Airlock report and ledger collector with schema compatibility checks.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readJson } from './shared.js';

/** Read Airlock's effective "switch off changed/unscanned plugins" enforcement from its saved settings. */
export function collectAirlockEnforcement(profileDir) {
    if (typeof profileDir !== 'string' || profileDir === '') {
        return { known: false, unscanned: 'default', disableChanged: true, source: 'default' };
    }
    const settings = readJson(path.join(profileDir, '.airlock', 'settings.json'));
    const enforcement = settings && typeof settings === 'object' && !Array.isArray(settings) && settings.enforcement && typeof settings.enforcement === 'object' && !Array.isArray(settings.enforcement) ? settings.enforcement : null;
    const value = enforcement && (enforcement.unscanned === 'flag' || enforcement.unscanned === 'disable') ? enforcement.unscanned : null;
    const unscanned = value || 'default';
    return {
        known: value !== null,
        unscanned,
        disableChanged: value !== 'flag',
        source: value !== null ? 'settings.json' : 'default',
    };
}

function airlockMechanisms(profileDir) {
    const enforcement = collectAirlockEnforcement(profileDir);
    const active = enforcement.disableChanged === true;
    return {
        reviewAfterUpdate: {
            active,
            effective: enforcement.unscanned,
            source: enforcement.source,
            message: active ? {
                zh: 'Airlock 已开启“停用已变更/未扫描插件”机制：更新完成后，更新过的插件会被 Airlock 暂时停用，仍需在 Airlock 中完成审阅请求（重新扫描或确认并启用）才会真正启用。',
                en: 'Airlock switches off changed or unscanned plugins: after the update, updated plugins stay off until you complete Airlock’s review request (rescan or approve and enable).',
            } : null,
        },
    };
}

export function collectAirlock(profileDir) {
    if (typeof profileDir !== 'string' || profileDir === '') return { available: false };
    const base = path.join(profileDir, '.airlock');
    const ledgerFile = path.join(base, 'ledger.json');
    const mechanisms = airlockMechanisms(profileDir);
    let ledgerExists = false;
    try { ledgerExists = fs.existsSync(ledgerFile); } catch { ledgerExists = false; }
    const ledger = readJson(ledgerFile);
    if (ledgerExists && (!ledger || typeof ledger !== 'object' || (ledger.approved !== undefined && (ledger.approved === null || typeof ledger.approved !== 'object' || Array.isArray(ledger.approved))) || (ledger.disabled !== undefined && (ledger.disabled === null || typeof ledger.disabled !== 'object' || Array.isArray(ledger.disabled))))) {
        return { available: false, incompatible: true, reason: 'airlock ledger schema changed', approvedCount: 0, disabled: [], scanners: [], missing: [], totalScanners: 0, readyScanners: 0, latestReport: null, reports: [], mechanisms };
    }
    const approvedMap = ledger && ledger.approved && typeof ledger.approved === 'object' && !Array.isArray(ledger.approved) ? ledger.approved : {};
    const disabledMap = ledger && ledger.disabled && typeof ledger.disabled === 'object' && !Array.isArray(ledger.disabled) ? ledger.disabled : {};
    const approvedCount = Object.keys(approvedMap).length;
    const disabled = Object.keys(disabledMap).map((packageName) => {
        const approved = approvedMap[packageName];
        const digest = typeof disabledMap[packageName] === 'string' ? disabledMap[packageName] : null;
        const hasApproved = approved !== undefined && approved !== null && typeof approved === 'object';
        const approvedDigest = hasApproved && typeof approved.digest === 'string' ? approved.digest : '';
        const reason = !hasApproved ? 'unscanned' : (approvedDigest !== String(digest ?? '') ? 'changed' : 'unchanged');
        return { packageName, digest, reason };
    });
    let latest = null;
    const byPackage = new Map();
    const reportsDir = path.join(base, 'reports');
    let reportFiles = 0;
    let validReports = 0;
    try {
        for (const file of fs.readdirSync(reportsDir)) {
            if (!file.endsWith('.json')) continue;
            reportFiles += 1;
            const report = readJson(path.join(reportsDir, file));
            if (!report || typeof report !== 'object' || typeof report.packageName !== 'string' || report.packageName === '' || typeof report.level !== 'string' || typeof report.score !== 'number') continue;
            validReports += 1;
            const at = String(report.checkedAt || report.scannedAt || '');
            const entry = {
                checkedAt: at,
                packageName: report.packageName,
                version: report.version || null,
                score: report.score,
                level: report.level,
                reasons: (Array.isArray(report.reasons) ? report.reasons : []).map((reason) => (typeof reason === 'string' ? reason : (reason && (reason.zh || reason.en || reason.ja)) || '')).filter(Boolean),
                reasonCount: Array.isArray(report.reasons) ? report.reasons.length : 0,
                checks: Array.isArray(report.checks) ? report.checks : [],
            };
            if (!byPackage.has(entry.packageName) || at > byPackage.get(entry.packageName).checkedAt) byPackage.set(entry.packageName, entry);
            if (latest === null || at > latest.checkedAt) latest = entry;
        }
    } catch { /* no reports directory */ }
    if (reportFiles > 0 && validReports === 0) {
        return { available: false, incompatible: true, reason: 'airlock report schema changed', approvedCount, scanners: [], missing: [], totalScanners: 0, readyScanners: 0, latestReport: null, reports: [], mechanisms };
    }
    const reports = [...byPackage.values()].map((entry) => ({
        packageName: entry.packageName,
        version: entry.version,
        score: entry.score,
        level: entry.level,
        checkedAt: entry.checkedAt,
        reasons: entry.reasons,
    }));
    if (latest === null) return { available: false, approvedCount, disabled, scanners: [], missing: [], totalScanners: 0, readyScanners: 0, latestReport: null, reports: [], mechanisms };
    const scanners = latest.checks.map((check) => ({
        id: String((check && check.id) || ''),
        name: String((check && (check.name || check.id)) || ''),
        status: String((check && check.status) || 'unknown'),
        detail: String((check && check.detail) || ''),
    }));
    const missing = scanners.filter((scanner) => scanner.status === 'unavailable' || scanner.status === 'error');
    return {
        available: true,
        approvedCount,
        disabled,
        scanners,
        missing,
        totalScanners: scanners.length,
        readyScanners: scanners.length - missing.length,
        mechanisms,
        latestReport: {
            packageName: latest.packageName,
            version: latest.version,
            score: latest.score,
            level: latest.level,
            checkedAt: latest.checkedAt,
            reasonCount: latest.reasonCount,
        },
        reports,
    };
}

/** Contribute the install-dimension source for each scanned package report. */
export function collectAirlockDimensionSources(item) {
    const data = item && item.data;
    const reports = data && Array.isArray(data.reports) ? data.reports : [];
    const out = [];
    for (const report of reports) {
        if (!report || typeof report.packageName !== 'string' || report.packageName === '') continue;
        const level = typeof report.level === 'string' ? report.level : 'unknown';
        const status = level === 'pass' ? 'pass' : (level === 'block' ? 'fail' : (level === 'review' ? 'warn' : 'unknown'));
        out.push({
            provider: item.name,
            capability: item.adapter && typeof item.adapter.capability === 'string' ? item.adapter.capability : 'airlock',
            target: report.packageName,
            targetHints: { packageName: report.packageName },
            dimension: 'install',
            status,
            score: typeof report.score === 'number' ? report.score : null,
            grade: level,
            observedAt: typeof report.checkedAt === 'string' ? report.checkedAt : null,
        });
    }
    return out;
}

/** Normalize Airlock reports into provider-neutral decision/anomaly entries. */
export function collectAirlockSignals(item, context = {}) {
    const decisions = [];
    const anomalies = [];
    const observations = context.airlockObservations && typeof context.airlockObservations === 'object' ? context.airlockObservations : null;
    const reports = item && item.data && Array.isArray(item.data.reports) ? item.data.reports : [];
    const inventory = Array.isArray(context.inventory) ? context.inventory : [];
    const declaredActions = item && item.adapter && Array.isArray(item.adapter.actions) ? item.adapter.actions : [];
    const rescanAction = declaredActions.find((action) => action && action.id === 'rescan') || null;
    const trustAction = declaredActions.find((action) => action && action.id === 'trust') || null;
    for (const report of reports) {
        if (!report || typeof report.packageName !== 'string') continue;
        const installed = inventory.find((entry) => entry && entry.name === report.packageName);
        if (!installed || installed.installed !== true) continue;
        const base = {
            packageName: report.packageName,
            version: report.version || installed.version || null,
            score: report.score,
            level: report.level,
            checkedAt: report.checkedAt,
            reasons: Array.isArray(report.reasons) ? report.reasons : [],
            enabled: installed.enabled === true,
            provider: item.name,
        };
        if (installed.enabled !== true) {
            decisions.push({ ...base, actions: [rescanAction, trustAction].filter(Boolean).map((action) => ({ ...action })) });
        } else if (report.level !== 'pass') {
            anomalies.push({ ...base, actions: rescanAction ? [{ ...rescanAction }] : [] });
        }
    }
    // Airlock closes changed or unscanned local bundles through ledger.disabled without writing a report;
    // surface those disabled installed bundles as decisions as well.
    for (const entry of Array.isArray(item && item.data && item.data.disabled) ? item.data.disabled : []) {
        if (!entry || typeof entry.packageName !== 'string' || entry.packageName === '') continue;
        if (entry.reason !== 'changed') continue;
        if (decisions.some((decision) => decision.packageName === entry.packageName)) continue;
        const previous = observations !== null ? observations[entry.packageName] : undefined;
        const currentDigest = entry.digest ?? '';
        // A stale ledger entry that existed while the plugin was enabled, followed by the plugin being disabled,
        // means the operator switched it off manually; do not report it as closed by Airlock.
        if (previous && previous.enabled === true && String(previous.disabledDigest ?? '') === currentDigest) continue;
        const installed = inventory.find((candidate) => candidate && candidate.name === entry.packageName);
        if (!installed || installed.installed !== true || installed.enabled === true) continue;
        const version = installed.version || null;
        decisions.push({
            packageName: entry.packageName,
            version,
            summary: [version, 'disabled by Airlock', 'source changed'].filter(Boolean).join(' · '),
            score: null,
            level: 'review',
            checkedAt: null,
            reasons: ['files changed since Airlock approval'],
            enabled: false,
            provider: item.name,
            actions: [rescanAction, trustAction].filter(Boolean).map((action) => ({ ...action })),
        });
    }
    return { decisions, anomalies };
}

const AIRLOCK_OBSERVATIONS_SCHEMA = 'dsh-security-officer/airlock-observations@1';

function observationsHome(env) {
    const raw = env && typeof env.DSH_HOME === 'string' ? env.DSH_HOME.trim() : '';
    return raw !== '' ? path.resolve(raw) : path.join(os.homedir(), '.dsh');
}

function observationsFile(env) {
    return path.join(observationsHome(env), 'security-officer', 'airlock-observations.json');
}

/** Read the previous enabled/ledger snapshot of one profile to tell manual disables from Airlock closes. */
export function readAirlockObservations(env, profileDir) {
    if (typeof profileDir !== 'string' || profileDir === '') return {};
    try {
        const parsed = readJson(observationsFile(env));
        const profiles = parsed && parsed.schema === AIRLOCK_OBSERVATIONS_SCHEMA && parsed.profiles && typeof parsed.profiles === 'object' ? parsed.profiles : null;
        const value = profiles ? profiles[profileDir] : null;
        return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch {
        return {};
    }
}

/** Snapshot each installed bundle's enabled state and Airlock disabled digest for the next check. */
export function buildAirlockObservations(item, inventory) {
    const list = Array.isArray(inventory) ? inventory : [];
    const disabledEntries = item && item.data && Array.isArray(item.data.disabled) ? item.data.disabled : [];
    const digests = new Map();
    for (const entry of disabledEntries) {
        if (entry && typeof entry.packageName === 'string' && entry.packageName !== '') digests.set(entry.packageName, typeof entry.digest === 'string' ? entry.digest : null);
    }
    const out = {};
    for (const entry of list) {
        if (!entry || typeof entry.name !== 'string' || entry.name === '' || entry.installed !== true) continue;
        out[entry.name] = { enabled: entry.enabled === true, disabledDigest: digests.get(entry.name) ?? null };
    }
    return out;
}

/** Persist one profile's observation snapshot atomically; failures are ignored. */
export function saveAirlockObservations(env, profileDir, observations) {
    if (typeof profileDir !== 'string' || profileDir === '' || !observations || typeof observations !== 'object') return;
    try {
        const file = observationsFile(env);
        let parsed = null;
        try { parsed = readJson(file); } catch { parsed = null; }
        const profiles = parsed && parsed.schema === AIRLOCK_OBSERVATIONS_SCHEMA && parsed.profiles && typeof parsed.profiles === 'object' && !Array.isArray(parsed.profiles) ? { ...parsed.profiles } : {};
        profiles[profileDir] = observations;
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const temp = file + '.tmp-' + process.pid + '-' + Date.now();
        fs.writeFileSync(temp, JSON.stringify({ schema: AIRLOCK_OBSERVATIONS_SCHEMA, profiles }, null, 2));
        fs.renameSync(temp, file);
    } catch { /* best effort */ }
}
