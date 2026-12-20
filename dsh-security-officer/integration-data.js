// Thin data adapters that pull captured information from integrated plugins
// into the security-officer unified checks. All reads are read-only and
// best-effort; a missing source degrades to { available: false }.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function homeDir(env = process.env) {
    const value = env && env.DSH_HOME;
    if (typeof value === 'string' && value.length > 0) return value;
    return path.join(os.homedir(), '.dsh');
}

function readJson(file) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function collectAirlock(profileDir) {
    if (typeof profileDir !== 'string' || profileDir === '') return { available: false };
    const base = path.join(profileDir, '.airlock');
    const ledger = readJson(path.join(base, 'ledger.json'));
    const approvedCount = ledger && ledger.approved && typeof ledger.approved === 'object' ? Object.keys(ledger.approved).length : 0;
    let latest = null;
    const byPackage = new Map();
    const reportsDir = path.join(base, 'reports');
    try {
        for (const file of fs.readdirSync(reportsDir)) {
            if (!file.endsWith('.json')) continue;
            const report = readJson(path.join(reportsDir, file));
            if (!report || typeof report !== 'object') continue;
            const at = String(report.checkedAt || report.scannedAt || '');
            const packageName = report.packageName || report.spec || null;
            const entry = {
                checkedAt: at,
                packageName,
                version: report.version || null,
                score: typeof report.score === 'number' ? report.score : null,
                level: report.level || null,
                reasons: (Array.isArray(report.reasons) ? report.reasons : []).map((reason) => (typeof reason === 'string' ? reason : (reason && (reason.zh || reason.en || reason.ja)) || '')).filter(Boolean),
                reasonCount: Array.isArray(report.reasons) ? report.reasons.length : 0,
                checks: Array.isArray(report.checks) ? report.checks : [],
            };
            if (packageName && (!byPackage.has(packageName) || at > byPackage.get(packageName).checkedAt)) byPackage.set(packageName, entry);
            if (latest === null || at > latest.checkedAt) latest = entry;
        }
    } catch { /* no reports directory */ }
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
        id: String(check.id || ''),
        name: String(check.name || check.id || ''),
        status: String(check.status || 'unknown'),
        detail: String(check.detail || ''),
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

function normalizeDimensions(dimensions) {
    const out = {};
    for (const id of ['install', 'maintenance', 'documentation', 'security', 'compliance']) {
        const item = dimensions && dimensions[id];
        out[id] = item && typeof item === 'object'
            ? { status: typeof item.status === 'string' ? item.status : 'unknown', score: typeof item.score === 'number' ? item.score : null }
            : { status: 'no-evidence', score: null };
    }
    return out;
}

function collectScore(env) {
    const file = path.join(homeDir(env), 'storages', 'score.json');
    const parsed = readJson(file);
    if (parsed === null) return { available: false, count: 0, latest: null, scores: [] };
    const records = [];
    const seen = new Set();
    const visit = (value, depth) => {
        if (depth > 6 || value === null || typeof value !== 'object') return;
        if (Array.isArray(value)) { for (const item of value) visit(item, depth + 1); return; }
        if (value.target && typeof value.total === 'number' && typeof value.grade === 'string') {
            const id = typeof value.scoreId === 'string' ? value.scoreId : JSON.stringify([value.target, value.scoredAt]);
            if (!seen.has(id)) { seen.add(id); records.push(value); }
            return;
        }
        for (const child of Object.values(value)) visit(child, depth + 1);
    };
    visit(parsed, 0);
    if (records.length === 0) return { available: true, count: 0, latest: null, scores: [] };
    records.sort((a, b) => String(b.scoredAt || '').localeCompare(String(a.scoredAt || '')));
    const scores = records.slice(0, 50).map((record) => ({
        scoreId: typeof record.scoreId === 'string' ? record.scoreId : null,
        target: record.target && typeof record.target.spec === 'string' ? record.target.spec : String(record.target),
        total: record.total,
        grade: record.grade,
        scoredAt: String(record.scoredAt || ''),
        dimensions: normalizeDimensions(record.dimensions),
    }));
    const latest = scores[0];
    return {
        available: true,
        count: records.length,
        latest,
        scores,
    };
}

function collectCert(profileDir) {
    if (typeof profileDir !== 'string' || profileDir === '') return { available: false };
    const file = path.join(profileDir, 'node_modules', 'dsh-cert-mcp', 'data', 'attestations.json');
    const parsed = readJson(file);
    if (!parsed || !Array.isArray(parsed.entries)) return { available: false };
    const grades = {};
    for (const entry of parsed.entries) {
        const grade = entry && typeof entry.grade === 'string' ? entry.grade : '?';
        grades[grade] = (grades[grade] || 0) + 1;
    }
    return {
        available: true,
        entries: parsed.entries.length,
        generatedAt: typeof parsed.generatedAt === 'string' ? parsed.generatedAt : null,
        grades,
    };
}

function collectDefend(probe) {
    if (!probe || probe.kind !== 'service' || probe.available !== true) return { available: false };
    return {
        available: true,
        rulePackVersion: probe.rulePackVersion ?? null,
        scannerIds: Array.isArray(probe.scannerIds) ? probe.scannerIds : [],
    };
}

export function collectIntegrationData(name, context = {}) {
    const { env = process.env, profileDir = null, probe = null } = context;
    try {
        switch (name) {
            case 'dsh-plugin-airlock': return collectAirlock(profileDir);
            case 'dsh-score': return collectScore(env);
            case 'dsh-cert-mcp': return collectCert(profileDir);
            case 'dsh-defend': return collectDefend(probe);
            default: return null;
        }
    } catch {
        return { available: false };
    }
}
