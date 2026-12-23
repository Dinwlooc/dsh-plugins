// Airlock report and ledger collector with schema compatibility checks.
import fs from 'node:fs';
import path from 'node:path';
import { readJson } from './shared.js';

export function collectAirlock(profileDir) {
    if (typeof profileDir !== 'string' || profileDir === '') return { available: false };
    const base = path.join(profileDir, '.airlock');
    const ledgerFile = path.join(base, 'ledger.json');
    let ledgerExists = false;
    try { ledgerExists = fs.existsSync(ledgerFile); } catch { ledgerExists = false; }
    const ledger = readJson(ledgerFile);
    if (ledgerExists && (!ledger || typeof ledger !== 'object' || (ledger.approved !== undefined && (ledger.approved === null || typeof ledger.approved !== 'object' || Array.isArray(ledger.approved))))) {
        return { available: false, incompatible: true, reason: 'airlock ledger schema changed', approvedCount: 0, scanners: [], missing: [], totalScanners: 0, readyScanners: 0, latestReport: null, reports: [] };
    }
    const approvedCount = ledger && ledger.approved && typeof ledger.approved === 'object' ? Object.keys(ledger.approved).length : 0;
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
        return { available: false, incompatible: true, reason: 'airlock report schema changed', approvedCount, scanners: [], missing: [], totalScanners: 0, readyScanners: 0, latestReport: null, reports: [] };
    }
    const reports = [...byPackage.values()].map((entry) => ({
        packageName: entry.packageName,
        version: entry.version,
        score: entry.score,
        level: entry.level,
        checkedAt: entry.checkedAt,
        reasons: entry.reasons,
    }));
    if (latest === null) return { available: false, approvedCount, scanners: [], missing: [], totalScanners: 0, readyScanners: 0, latestReport: null, reports: [] };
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
        scanners,
        missing,
        totalScanners: scanners.length,
        readyScanners: scanners.length - missing.length,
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
    return { decisions, anomalies };
}
