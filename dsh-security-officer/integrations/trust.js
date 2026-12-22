// dsh-plugin-trust persisted report collector with schema compatibility checks.
import fs from 'node:fs';
import path from 'node:path';
import { homeDir, readJson } from './shared.js';

function safeNumber(value) {
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export function collectTrust(env) {
    const file = path.join(homeDir(env || process.env), 'plugin-trust', 'last-report.json');
    let exists = false;
    try { exists = fs.existsSync(file); } catch { exists = false; }
    if (!exists) return { available: false, reason: 'trust report not generated yet' };
    const report = readJson(file);
    if (!report || typeof report !== 'object' || !report.summary || typeof report.summary !== 'object' || !Array.isArray(report.plugins)) {
        return { available: false, incompatible: true, reason: 'trust report schema changed: summary/plugins missing' };
    }
    const s = report.summary;
    const plugins = report.plugins.slice(0, 80).map((item) => {
        const p = item && typeof item === 'object' ? item : {};
        const contract = p.contract && typeof p.contract === 'object'
            ? { ok: p.contract.ok === true, issues: Array.isArray(p.contract.issues) ? p.contract.issues.slice(0, 12).map((issue) => ({ code: String(issue && issue.code || ''), message: String(issue && issue.message || '') })) : [] }
            : null;
        const findings = Array.isArray(p.findings) ? p.findings.slice(0, 12).map((finding) => ({
            id: String(finding && finding.id || ''),
            label: String(finding && finding.label || ''),
            severity: String(finding && finding.severity || ''),
            count: safeNumber(finding && finding.count),
            declared: finding && finding.declared === true,
            files: Array.isArray(finding && finding.files) ? finding.files.slice(0, 3).map((hit) => ({ file: String(hit && hit.file || ''), line: safeNumber(hit && hit.line) })) : [],
        })) : [];
        const declaredOnly = Array.isArray(p.declaredOnly) ? p.declaredOnly.slice(0, 12).map((item) => ({ key: String(item && item.key || ''), value: String(item && item.value || '') })) : [];
        return {
            name: String(p.name || ''),
            version: typeof p.version === 'string' ? p.version : null,
            directory: typeof p.directory === 'string' ? p.directory : null,
            risk: typeof p.risk === 'string' ? p.risk : 'unknown',
            reviewed: p.reviewed === true,
            reviewStale: p.reviewStale === true,
            runtime: p.runtime && typeof p.runtime === 'object' ? { enabled: p.runtime.enabled === true, fiberPhase: p.runtime.fiberPhase || null, diagnostic: p.runtime.diagnostic || null } : null,
            contract,
            declaredOnly,
            findings,
            scan: p.scan && typeof p.scan === 'object' ? { files: safeNumber(p.scan.files), bytes: safeNumber(p.scan.bytes), truncated: p.scan.truncated === true, durationMs: safeNumber(p.scan.durationMs) } : null,
            errors: Array.isArray(p.errors) ? p.errors.slice(0, 5).map(String) : [],
        };
    });
    return {
        available: true,
        generatedAt: typeof report.generatedAt === 'number' ? report.generatedAt : null,
        runtimeVersion: typeof report.runtimeVersion === 'string' ? report.runtimeVersion : null,
        summary: {
            total: safeNumber(s.total),
            high: safeNumber(s.high),
            medium: safeNumber(s.medium),
            undeclared: safeNumber(s.undeclared),
            declaredOnly: safeNumber(s.declaredOnly),
            reviewed: safeNumber(s.reviewed),
            reviewStale: safeNumber(s.reviewStale),
            pendingReview: safeNumber(s.pendingReview),
            contract: safeNumber(s.contract),
            scannedFiles: safeNumber(s.scannedFiles),
            shipped: safeNumber(s.shipped),
            warnings: safeNumber(s.warnings),
        },
        audit: {
            enabled: Boolean(report.audit && report.audit.enabled === true),
            wrapped: report.audit && Array.isArray(report.audit.wrapped) ? report.audit.wrapped.length : 0,
            calls: report.audit && Array.isArray(report.audit.calls) ? report.audit.calls.length : 0,
        },
        plugins,
    };
}
