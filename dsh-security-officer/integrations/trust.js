// dsh-plugin-trust persisted report collector with schema compatibility checks.
import fs from 'node:fs';
import path from 'node:path';
import { homeDir, readJson } from './shared.js';

function safeNumber(value) {
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function normalizeDeclared(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const out = {};
    for (const [key, value] of Object.entries(raw)) {
        if (Array.isArray(value)) out[key] = value.map(String).filter(Boolean);
        else if (typeof value === 'string') out[key] = [value];
        else if (value === true) out[key] = true;
    }
    return out;
}

function coversFinding(declared, ruleId) {
    if (!declared) return false;
    const list = (key) => (Array.isArray(declared[key]) ? declared[key] : []);
    if (ruleId === 'exec') return list('exec').length > 0;
    if (ruleId === 'process') return list('process').length > 0;
    if (ruleId === 'credentials') return list('credentials').length > 0;
    if (ruleId === 'network') return list('network').length > 0;
    if (ruleId === 'sessionRead') return list('session').some((value) => value === 'read' || value.startsWith('read:'));
    if (ruleId === 'fsRead') return list('filesystem').some((value) => value === 'read' || value.startsWith('read'));
    if (ruleId === 'fsWrite') return list('filesystem').some((value) => value === 'write' || value.startsWith('write'));
    if (ruleId === 'env') return list('env').length > 0 || list('environment').length > 0;
    if (ruleId === 'uiDom') return list('ui').length > 0;
    return false;
}

function loadProfileDeclarations(home, env, profileDir) {
    const map = new Map();
    const dirs = [];
    if (typeof profileDir === 'string' && profileDir !== '') dirs.push(profileDir);
    const envDir = env && typeof env.DSH_PROFILE_DIR === 'string' ? env.DSH_PROFILE_DIR : '';
    if (envDir) dirs.push(envDir);
    const profileName = env && typeof env.DSH_PROFILE === 'string' ? env.DSH_PROFILE : '';
    if (profileName) dirs.push(path.join(home, 'profiles', profileName));
    for (const dir of dirs) {
        const profilePkg = readJson(path.join(dir, 'package.json'));
        if (!profilePkg || !profilePkg.dependencies || typeof profilePkg.dependencies !== 'object') continue;
        for (const [key, spec] of Object.entries(profilePkg.dependencies)) {
            if (typeof spec !== 'string') continue;
            const pkgFile = spec.startsWith('link:') ? path.resolve(dir, spec.slice(5), 'package.json') : path.join(dir, 'node_modules', key, 'package.json');
            const manifest = readJson(pkgFile);
            if (!manifest || typeof manifest !== 'object') continue;
            const capabilities = normalizeDeclared(manifest.dsh && manifest.dsh.capabilities);
            if (typeof manifest.name === 'string') map.set(manifest.name, capabilities);
            map.set(key, capabilities);
        }
        if (map.size > 0) break;
    }
    return map;
}

function readDeclaredCapabilities(home, env, profileDir, name, directory = null, liveMap = null) {
    if (liveMap && liveMap.has(name)) return { available: true, declared: liveMap.get(name) };
    const candidates = [];
    if (typeof directory === 'string' && directory !== '') candidates.push(path.join(directory, 'package.json'));
    if (typeof profileDir === 'string' && profileDir !== '') candidates.push(path.join(profileDir, 'node_modules', name, 'package.json'));
    const envDir = env && typeof env.DSH_PROFILE_DIR === 'string' ? env.DSH_PROFILE_DIR : '';
    if (envDir) candidates.push(path.join(envDir, 'node_modules', name, 'package.json'));
    const profileName = env && typeof env.DSH_PROFILE === 'string' ? env.DSH_PROFILE : '';
    if (profileName) candidates.push(path.join(home, 'profiles', profileName, 'node_modules', name, 'package.json'));
    candidates.push(path.join(home, 'profiles', 'node_modules', name, 'package.json'));
    for (const file of candidates) {
        const manifest = readJson(file);
        if (manifest && typeof manifest === 'object') return { available: true, declared: normalizeDeclared(manifest.dsh && manifest.dsh.capabilities) };
    }
    return { available: false, declared: null };
}

export function collectTrust(env, profileDir = null) {
    const home = homeDir(env || process.env);
    const file = path.join(home, 'plugin-trust', 'last-report.json');
    let exists = false;
    try { exists = fs.existsSync(file); } catch { exists = false; }
    if (!exists) return { available: false, reason: 'trust report not generated yet' };
    const report = readJson(file);
    if (!report || typeof report !== 'object' || !report.summary || typeof report.summary !== 'object' || !Array.isArray(report.plugins)) {
        return { available: false, incompatible: true, reason: 'trust report schema changed: summary/plugins missing' };
    }
    const s = report.summary;
    const policy = readJson(path.join(home, 'plugin-trust', 'policy.json'));
    const policyPlugins = policy && policy.plugins && typeof policy.plugins === 'object' && !Array.isArray(policy.plugins) ? policy.plugins : null;
    const liveDeclarations = loadProfileDeclarations(home, env || process.env, profileDir);
    const allPlugins = report.plugins.map((item) => {
        const p = item && typeof item === 'object' ? item : {};
        const name = String(p.name || '');
        const version = typeof p.version === 'string' ? p.version : null;
        const live = readDeclaredCapabilities(home, env || process.env, profileDir, name, typeof p.directory === 'string' ? p.directory : null, liveDeclarations);
        const reviewEntry = policyPlugins && Object.prototype.hasOwnProperty.call(policyPlugins, name) && policyPlugins[name] && typeof policyPlugins[name] === 'object' ? policyPlugins[name] : null;
        const reviewed = policyPlugins ? Boolean(reviewEntry && reviewEntry.reviewed === true) : p.reviewed === true;
        const reviewedVersion = reviewEntry && typeof reviewEntry.version === 'string' ? reviewEntry.version : (typeof p.reviewedVersion === 'string' ? p.reviewedVersion : null);
        const reviewStale = policyPlugins ? Boolean(reviewed && reviewedVersion && version && reviewedVersion !== version) : p.reviewStale === true;
        const contract = p.contract && typeof p.contract === 'object'
            ? { ok: p.contract.ok === true, issues: Array.isArray(p.contract.issues) ? p.contract.issues.slice(0, 12).map((issue) => ({ code: String(issue && issue.code || ''), message: String(issue && issue.message || '') })) : [] }
            : null;
        const findings = Array.isArray(p.findings) ? p.findings.slice(0, 12).map((finding) => {
            const id = String(finding && finding.id || '');
            return {
                id,
                label: String(finding && finding.label || ''),
                severity: String(finding && finding.severity || ''),
                count: safeNumber(finding && finding.count),
                declared: live.available ? coversFinding(live.declared, id) : finding && finding.declared === true,
                files: Array.isArray(finding && finding.files) ? finding.files.slice(0, 3).map((hit) => ({ file: String(hit && hit.file || ''), line: safeNumber(hit && hit.line) })) : [],
            };
        }) : [];
        const declaredOnly = Array.isArray(p.declaredOnly) ? p.declaredOnly.slice(0, 12).map((item) => ({ key: String(item && item.key || ''), value: String(item && item.value || '') })) : [];
        return {
            name,
            version,
            directory: typeof p.directory === 'string' ? p.directory : null,
            risk: typeof p.risk === 'string' ? p.risk : 'unknown',
            reviewed,
            reviewedVersion,
            reviewStale,
            runtime: p.runtime && typeof p.runtime === 'object' ? { enabled: p.runtime.enabled === true, fiberPhase: p.runtime.fiberPhase || null, diagnostic: p.runtime.diagnostic || null } : null,
            contract,
            declaredOnly,
            findings,
            scan: p.scan && typeof p.scan === 'object' ? { files: safeNumber(p.scan.files), bytes: safeNumber(p.scan.bytes), truncated: p.scan.truncated === true, durationMs: safeNumber(p.scan.durationMs) } : null,
            errors: Array.isArray(p.errors) ? p.errors.slice(0, 5).map(String) : [],
        };
    });
    const plugins = allPlugins.slice(0, 80);
    const reviewedCount = allPlugins.filter((item) => item.reviewed === true).length;
    const staleCount = allPlugins.filter((item) => item.reviewStale === true).length;
    return {
        available: true,
        generatedAt: typeof report.generatedAt === 'number' ? report.generatedAt : null,
        runtimeVersion: typeof report.runtimeVersion === 'string' ? report.runtimeVersion : null,
        summary: {
            total: safeNumber(s.total),
            high: safeNumber(s.high),
            medium: safeNumber(s.medium),
            undeclared: allPlugins.filter((item) => item.findings.some((finding) => finding.declared !== true)).length,
            declaredOnly: safeNumber(s.declaredOnly),
            reviewed: policyPlugins ? reviewedCount : safeNumber(s.reviewed),
            reviewStale: policyPlugins ? staleCount : safeNumber(s.reviewStale),
            pendingReview: policyPlugins ? allPlugins.filter((item) => item.reviewed !== true || item.reviewStale === true).length : safeNumber(s.pendingReview),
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

/** Normalize trust report review and quarantine state into provider-neutral signals. */
export function collectTrustSignals(item, context = {}) {
    const decisions = [];
    const anomalies = [];
    const plugins = item && item.data && Array.isArray(item.data.plugins) ? item.data.plugins : [];
    const inventory = Array.isArray(context.inventory) ? context.inventory : [];
    const declaredActions = item && item.adapter && Array.isArray(item.adapter.actions) ? item.adapter.actions : [];
    const reviewAction = declaredActions.find((action) => action && action.id === 'review') || null;
    for (const plugin of plugins) {
        if (!plugin || typeof plugin.name !== 'string' || plugin.name === '') continue;
        const installed = inventory.find((entry) => entry && entry.name === plugin.name);
        if (!installed || installed.installed !== true) continue;
        const pendingReview = plugin.reviewed !== true || plugin.reviewStale === true;
        const enabled = installed.enabled === true;
        if (!pendingReview) continue;
        const reasons = [];
        if (plugin.reviewStale === true) reasons.push('trust review stale');
        else if (plugin.reviewed !== true) reasons.push('trust review pending');
        if (typeof plugin.risk === 'string' && plugin.risk !== 'low' && plugin.risk !== 'unknown') reasons.push('risk: ' + plugin.risk);
        if (!enabled) reasons.push('disabled or quarantined');
        const risk = plugin.risk === 'high' ? 'block' : (pendingReview ? 'review' : 'warn');
        const actions = [];
        if (pendingReview && reviewAction) actions.push({ ...reviewAction });
        const base = {
            packageName: plugin.name,
            version: plugin.version || installed.version || null,
            summary: [
                plugin.version || installed.version || null,
                typeof plugin.risk === 'string' && plugin.risk !== 'unknown' ? 'risk ' + plugin.risk : null,
                plugin.reviewStale === true ? 'review stale' : (plugin.reviewed === true ? 'reviewed' : 'review pending'),
                enabled ? 'enabled' : 'disabled',
            ].filter(Boolean).join(' · '),
            score: null,
            level: plugin.reviewStale === true ? 'review' : risk,
            checkedAt: item && item.data && typeof item.data.generatedAt === 'number' ? new Date(item.data.generatedAt).toISOString() : null,
            reasons,
            enabled,
            provider: item.name,
            actions,
        };
        if (enabled) anomalies.push(base);
        else decisions.push(base);
    }
    return { decisions, anomalies };
}
