// Comprehensive security-update orchestration. Version lookup and bundle updates
// are delegated to the host pluginManager service; this module only sequences
// scan -> update -> unified checks and never calls a package manager directly.
import fs from 'node:fs';
import path from 'node:path';
import { collectAudit, resolveProfile, resolvePackageDir, scanPrivacy } from './audit.js';
import { MESSAGES } from './messages.js';
import { computeRisk, riskLevelForCategory } from './risk.js';
import { describeIntegration, collectIntegrationSignals, buildFiveDimensionSummary, mergeTrustAudit, INTEGRATION_ADAPTERS } from './integrations.js';
import { redactSecrets, collectOfficerPatches, createOfficerPatchesSection } from './lib/officer-kit/index.js';
import { officerErrorIssue, hostUnavailableIssue, mergeIssues, collectChecksIssues } from './issues.js';

export const UPDATE_TOOL_SCHEMA = 'dsh-security-officer/security-update@1';

const PATCH_DIR_NAME = 'security-officer';
const PATCH_OFFICER_ID = 'security-officer';
const PATCH_CONTROL_LABELS = Object.freeze({
    enable: Object.freeze({ zh: '启用补丁', en: 'Enable patch' }),
    disable: Object.freeze({ zh: '停用补丁', en: 'Disable patch' }),
    rollback: Object.freeze({ zh: '回滚补丁', en: 'Rollback patch' }),
});

function buildPatchControls(record) {
    const controls = [];
    const id = record && typeof record.id === 'string' ? record.id : '';
    if (id === '') return controls;
    const status = record.status;
    if (status === 'enabled' || status === 'degraded') {
        controls.push({ id: 'patch-disable', label: { ...PATCH_CONTROL_LABELS.disable }, params: { id }, tone: 'default' });
    } else if (status === 'disabled') {
        controls.push({ id: 'patch-enable', label: { ...PATCH_CONTROL_LABELS.enable }, params: { id, sha256: record.sha256 || null }, tone: 'primary' });
    }
    if (record.canRollback === true && (status === 'enabled' || status === 'degraded' || status === 'disabled' || status === 'quarantined')) {
        controls.push({ id: 'patch-rollback', label: { ...PATCH_CONTROL_LABELS.rollback }, params: { id }, tone: 'danger' });
    }
    return controls;
}

function derivePatchCompatibility(record, inventory) {
    const target = record && typeof record.targetPlugin === 'string' ? record.targetPlugin : '';
    const inv = Array.isArray(inventory) ? inventory.find((entry) => entry && entry.name === target) : null;
    const installed = Boolean(inv && inv.installed === true);
    const enabled = Boolean(inv && inv.enabled === true);
    const base = {
        installed,
        enabled,
        version: inv && inv.version ? inv.version : null,
        availability: inv && inv.availability ? inv.availability : (inv ? 'profile' : 'missing'),
        error: inv && inv.error ? inv.error : null,
        probe: null,
        toolProbe: null,
    };
    if (!installed) return { ...base, compatibility: 'missing' };
    if (!enabled) return { ...base, compatibility: 'disabled' };
    const probeSpec = record && record.probe && typeof record.probe === 'object' ? record.probe : {};
    let compatibility = 'compatible';
    let probe = null;
    let toolProbe = null;
    if (probeSpec.service && typeof probeSpec.service === 'object') {
        const service = probeSpec.service;
        const missing = Array.isArray(service.missingMethods) ? service.missingMethods.map(String) : [];
        probe = { kind: 'service', name: typeof service.name === 'string' ? service.name : '', available: service.available === true, compatible: service.available === true && missing.length === 0, missingMethods: missing };
        compatibility = probe.compatible ? 'compatible' : 'mismatch';
    }
    if (probeSpec.tools && typeof probeSpec.tools === 'object') {
        const tools = probeSpec.tools;
        const missingTools = Array.isArray(tools.missingTools) ? tools.missingTools.map(String) : [];
        toolProbe = { kind: 'tools', available: tools.available === true, compatible: tools.available === true && missingTools.length === 0, missingTools };
        if (compatibility === 'compatible' && !toolProbe.compatible) compatibility = 'mismatch';
    }
    if (record && record.status === 'degraded' && compatibility === 'compatible') compatibility = 'degraded';
    return { ...base, compatibility, probe, toolProbe };
}

function buildPatchIntegrationItem(adapter, record, inventory) {
    const compatibility = derivePatchCompatibility(record || {}, inventory);
    const target = adapter && typeof adapter.name === 'string' && adapter.name !== '' ? adapter.name : (record && record.targetPlugin) || 'patch';
    const data = record ? {
        status: record.status || 'disabled',
        metrics: Array.isArray(record.metrics) ? record.metrics : [],
        summary: record.summary || null,
        source: record.source || null,
        actions: Array.isArray(record.actions) ? record.actions : [],
        origin: 'patch',
        patchId: record.id || null,
    } : null;
    return {
        name: target,
        installed: compatibility.installed,
        enabled: compatibility.enabled,
        version: compatibility.version,
        availability: compatibility.availability,
        error: compatibility.error,
        compatibility: compatibility.compatibility,
        runtimeState: 'unknown',
        probe: compatibility.probe,
        toolProbe: compatibility.toolProbe,
        mode: adapter && adapter.mode === 'suggested' ? 'suggested' : 'matrix',
        adapter: adapter || null,
        data,
        patchId: record ? record.id : (adapter && adapter.patchId ? adapter.patchId : null),
    };
}

function jsonSafe(value) {
    if (value === undefined) return null;
    try { return JSON.parse(JSON.stringify(value)); } catch { return String(value); }
}

function readPackageAuthor(profileDir, home, name) {
    if (!profileDir || !home || typeof name !== 'string' || name === '') return null;
    const candidates = [
        path.join(profileDir, 'node_modules', name, 'package.json'),
        path.join(home, 'profiles', 'node_modules', name, 'package.json'),
    ];
    for (const file of candidates) {
        try {
            const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
            const raw = typeof pkg.author === 'string' ? pkg.author : pkg.author && typeof pkg.author.name === 'string' ? pkg.author.name : '';
            const author = raw.replace(/\s*<[^>]*>/g, '').replace(/\s*\([^)]*\)/g, '').trim();
            if (author !== '') return author;
        } catch { /* keep looking */ }
    }
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (trimmed.startsWith('@') && trimmed.includes('/')) return trimmed.slice(0, trimmed.indexOf('/'));
    return null;
}

function classifySource(bundle) {
    const name = typeof bundle.name === 'string' ? bundle.name : '';
    const source = typeof bundle.source === 'string' ? bundle.source : '';
    if (bundle.official === true || bundle.availability === 'installation' || name.startsWith('@deepseek-ai/')) return 'official';
    if (/(?:^|[@:])link:|(?:^|[@:])file:|(?:^|[@:])workspace:/.test(source)) return 'local';
    return 'npm';
}

function managerOf(manager) {
    if (!manager || typeof manager !== 'object') return null;
    return manager;
}

function localPluginDir(bundle, item, resolvedProfile) {
    const source = bundle && typeof bundle.source === 'string' ? bundle.source : '';
    const match = source.match(/(?:^|[@:])(?:link|file|workspace):(.+)$/);
    if (match) {
        const candidate = path.resolve(match[1].trim());
        if (fs.existsSync(candidate)) return candidate;
    }
    if (item && item.name && resolvedProfile && resolvedProfile.home && resolvedProfile.dir) {
        return resolvePackageDir(resolvedProfile.home, resolvedProfile.dir, item.name);
    }
    return null;
}

export async function scanUpdates(pluginManager, options = {}) {
    const manager = managerOf(pluginManager);
    const base = {
        ok: false,
        schema: 'dsh-security-officer/update-scan@1',
        capturedAt: new Date().toISOString(),
        includePrerelease: options.includePrerelease === true,
        bundles: [],
        issues: [],
        summary: { totalBundles: 0, updatable: 0, updateAvailable: 0, upToDate: 0, refused: 0, needsSpec: 0, skipped: 0 },
    };
    if (!manager || typeof manager.listBundles !== 'function') {
        return { ...base, error: MESSAGES.pluginManagerUnavailable, issues: [hostUnavailableIssue(MESSAGES.pluginManagerUnavailable, base.capturedAt)] };
    }
    let bundles;
    try { bundles = await manager.listBundles(); } catch (error) {
        const message = 'host listBundles failed: ' + String(error && error.message ? error.message : error);
        return { ...base, error: message, issues: [officerErrorIssue(message, { code: 'E_HOST_LIST_BUNDLES_FAILED', layer: 'host' })] };
    }
    if (!Array.isArray(bundles)) bundles = [];
    const includePrerelease = options.includePrerelease === true;
    const rows = [];
    const summary = { ...base.summary, totalBundles: bundles.length };
    const push = (row) => {
        rows.push(row);
        if (typeof options.onProgress === 'function') {
            options.onProgress({ ...base, ok: true, bundles: rows.slice(), summary: { ...summary } });
        }
    };
    // NPM/registry bundles are checked first; official and local bundles are deferred.
    const ordered = bundles.slice().sort((a, b) => {
        const rank = (bundle) => (bundle && classifySource(bundle) === 'npm' ? 0 : 1);
        return rank(a) - rank(b);
    });
    for (const bundle of ordered) {
        if (!bundle || typeof bundle.name !== 'string') continue;
        const row = {
            name: bundle.name,
            installedVersion: bundle.version ?? null,
            enabled: bundle.enabled === true,
            availability: bundle.availability ?? null,
            update: bundle.update ?? null,
        };
        if (!bundle.update) {
            push({ ...row, status: 'not-updatable' });
            summary.skipped += 1;
            continue;
        }
        summary.updatable += 1;
        if (bundle.update === 'git') {
            push({ ...row, status: 'needs-spec', reason: 'Git bundles update only with a pinned commit spec from the plugin index.' });
            summary.needsSpec += 1;
            continue;
        }
        if (typeof manager.listVersions !== 'function') {
            push({ ...row, status: 'refused', problem: 'unknown', reason: 'host listVersions is unavailable' });
            summary.refused += 1;
            continue;
        }
        let listing;
        try { listing = await manager.listVersions(bundle.name); } catch (error) {
            listing = { status: 'refused', problem: 'unknown', reason: String(error && error.message ? error.message : error), attempts: [] };
        }
        if (!listing || listing.status !== 'listed') {
            push({
                ...row,
                status: 'refused',
                problem: listing && listing.problem ? listing.problem : 'unknown',
                reason: listing && listing.reason ? listing.reason : 'version listing failed',
                attempts: jsonSafe(listing && listing.attempts ? listing.attempts : []),
            });
            summary.refused += 1;
            continue;
        }
        const versions = Array.isArray(listing.versions) ? listing.versions : [];
        const candidates = versions.filter((version) => version
            && version.bundle === true
            && version.incompatible === undefined
            && version.deprecated === undefined
            && (includePrerelease || version.prerelease !== true));
        const latest = candidates[0] || null;
        if (!latest) {
            const status = versions.length > 0 ? 'no-compatible-version' : 'up-to-date';
            push({ ...row, status, registry: listing.registry ?? null, available: versions.length, latest: null });
            if (status === 'up-to-date') summary.upToDate += 1; else summary.skipped += 1;
            continue;
        }
        push({
            ...row,
            status: 'update-available',
            registry: listing.registry ?? null,
            available: versions.length,
            latest: {
                version: latest.version,
                publishedAt: latest.publishedAt ?? null,
                tags: Array.isArray(latest.tags) ? [...latest.tags] : [],
                prerelease: latest.prerelease === true,
                deprecated: latest.deprecated ?? null,
            },
        });
        summary.updateAvailable += 1;
    }
    return { ...base, ok: true, bundles: rows, summary };
}

export async function applyUpdates(pluginManager, scan) {
    const base = {
        ok: false,
        schema: 'dsh-security-officer/update-apply@1',
        capturedAt: new Date().toISOString(),
        updates: [],
        issues: [],
        summary: { targets: 0, updated: 0, restartRequired: 0, failed: 0 },
    };
    const manager = managerOf(pluginManager);
    if (!manager || typeof manager.updateBundle !== 'function') {
        return { ...base, error: MESSAGES.pluginManagerUnavailable, issues: [hostUnavailableIssue(MESSAGES.pluginManagerUnavailable, base.capturedAt)] };
    }
    if (!scan || scan.ok !== true || !Array.isArray(scan.bundles)) {
        return { ...base, error: 'update scan did not succeed', issues: [officerErrorIssue('update scan did not succeed', { code: 'E_UPDATE_SCAN_FAILED' })] };
    }
    const targets = scan.bundles.filter((bundle) => bundle.status === 'update-available' && bundle.latest && typeof bundle.latest.version === 'string');
    const summary = { ...base.summary, targets: targets.length };
    const updates = [];
    for (const target of targets) {
        let raw = null;
        let thrown = null;
        try {
            const options = target.registry ? { registry: target.registry } : undefined;
            raw = await manager.updateBundle(target.name, target.latest.version, options);
        } catch (error) {
            thrown = String(error && error.message ? error.message : error);
        }
        const result = raw && raw.result ? raw.result : null;
        const application = result && typeof result.application === 'string' ? result.application : 'failed';
        const changed = result ? result.changed === true : false;
        const entry = {
            name: target.name,
            from: raw && raw.from ? raw.from : target.installedVersion ?? null,
            to: target.latest.version,
            step: raw && raw.step ? raw.step : null,
            changed,
            application,
            error: jsonSafe(result && result.error ? result.error : (thrown ? { code: 'exception', diagnostic: thrown } : null)),
            restore: raw && raw.restore ? { changed: raw.restore.changed === true, application: raw.restore.application ?? 'failed', error: jsonSafe(raw.restore.error ?? null) } : null,
        };
        updates.push(entry);
        if (application === 'restart-required') summary.restartRequired += 1;
        if (changed && (application === 'applied' || application === 'restart-required' || application === 'overridden')) summary.updated += 1;
        else summary.failed += 1;
    }
    return { ...base, ok: true, updates, summary };
}

export async function unifiedChecks({ pluginManager, config = {}, env = process.env, now = new Date(), runtimeProvider, updateScan, serviceProbe } = {}) {
    const capturedAt = now.toISOString();
    const audit = collectAudit({ config, env, now });
    const findings = audit.plugins
        .filter((plugin) => plugin.categories.length > 0)
        .map((plugin) => ({
            name: plugin.name,
            version: plugin.version,
            dir: plugin.dir,
            categories: plugin.categories.map((category) => ({
                ...category,
                risk: riskLevelForCategory(category, plugin.dir, config.riskWeights),
            })),
        }));
    const capabilities = {
        summary: audit.summary,
        scannedPlugins: audit.plugins.map((plugin) => plugin.name),
        findings,
        warnings: audit.warnings,
    };
    const updateAvailability = new Map();
    if (updateScan && Array.isArray(updateScan.bundles)) {
        for (const row of updateScan.bundles) {
            if (row && row.status === 'update-available' && row.latest && typeof row.latest.version === 'string') {
                updateAvailability.set(row.name, row.latest.version);
            }
        }
    }
    const manager = managerOf(pluginManager);
    let resolvedProfile = null;
    try { resolvedProfile = resolveProfile(env, config); } catch { resolvedProfile = null; }
    let host = { ok: false, error: MESSAGES.pluginManagerUnavailable, summary: null, errors: [] };
    const integrations = [];
    const inventory = [];
    let bundleList = [];
    if (manager && typeof manager.listBundles === 'function') {
        try {
            const bundles = await manager.listBundles();
            const list = Array.isArray(bundles) ? bundles : [];
            bundleList = list;
            const errors = list.filter((bundle) => bundle && bundle.error).map((bundle) => ({ name: bundle.name, error: jsonSafe(bundle.error) }));
            for (const bundle of list) {
                if (!bundle || typeof bundle.name !== 'string') continue;
                const sourceKind = classifySource(bundle);
                const author = sourceKind === 'npm' && resolvedProfile
                    ? readPackageAuthor(resolvedProfile.dir, resolvedProfile.home, bundle.name)
                    : null;
                const latestVersion = updateAvailability.get(bundle.name) ?? null;
                inventory.push({
                    name: bundle.name,
                    version: bundle.version ? String(bundle.version) : null,
                    enabled: bundle.enabled === true,
                    installed: bundle.installed === true,
                    official: bundle.official === true,
                    availability: bundle.availability ?? 'missing',
                    update: bundle.update ?? null,
                    updateAvailable: latestVersion !== null,
                    latestVersion,
                    rows: Array.isArray(bundle.rows) ? bundle.rows.length : 0,
                    error: bundle.error ? jsonSafe(bundle.error) : null,
                    sourceKind,
                    author,
                });
            }
            host = {
                ok: true,
                summary: {
                    bundles: list.length,
                    installed: list.filter((bundle) => bundle && bundle.installed === true).length,
                    enabled: list.filter((bundle) => bundle && bundle.enabled === true).length,
                    missing: list.filter((bundle) => bundle && bundle.availability === 'missing').length,
                    errors: errors.length,
                },
                errors,
            };
        } catch (error) {
            host = { ok: false, error: 'host listBundles failed: ' + String(error && error.message ? error.message : error), summary: null, errors: [] };
        }
    }
    let runtime = null;
    if (typeof runtimeProvider === 'function') {
        try { runtime = jsonSafe(runtimeProvider()); } catch { runtime = null; }
    }
    const watched = Array.isArray(config.watchedPlugins) ? config.watchedPlugins : [];
    for (const name of watched) {
        const bundle = bundleList.find((item) => item && item.name === name);
        integrations.push(describeIntegration({
            name,
            bundle: bundle ? { ...bundle, error: bundle.error ? jsonSafe(bundle.error) : null } : null,
            runtime,
            serviceProbe,
            env,
            profileDir: resolvedProfile ? resolvedProfile.dir : null,
        }));
    }
    const patchRaw = collectOfficerPatches({
        officerId: PATCH_OFFICER_ID,
        dirName: PATCH_DIR_NAME,
        env,
        profileDir: resolvedProfile ? resolvedProfile.dir : '',
        patchesEnabled: config.patchesEnabled !== false,
        existingAdapters: Object.keys(INTEGRATION_ADAPTERS),
        serviceProbe,
        now,
    });
    const patchRecords = (Array.isArray(patchRaw.patches) ? patchRaw.patches : []).map((record) => ({
        ...record,
        origin: record && record.origin ? record.origin : 'patch',
        maturity: record && record.maturity ? record.maturity : 'experimental',
        controls: buildPatchControls(record),
    }));
    const patchCollection = { ...patchRaw, patches: patchRecords };
    const patchSection = createOfficerPatchesSection(patchCollection, { observedAt: capturedAt });
    for (const adapter of Array.isArray(patchRaw.adapters) ? patchRaw.adapters : []) {
        const record = patchRecords.find((entry) => entry && entry.id === adapter.patchId);
        integrations.push(buildPatchIntegrationItem(adapter, record, inventory));
    }
    const signals = collectIntegrationSignals({ integrations, inventory, capturedAt });
    const fiveDimensions = buildFiveDimensionSummary(integrations, capturedAt);
    const trustIntegration = integrations.find((item) => item && item.adapter && item.adapter.capability === 'trust' && item.data);
    const trustAudit = mergeTrustAudit(findings, trustIntegration ? trustIntegration.data : null);
    const capabilitiesOut = { ...capabilities, trustAudit };
    const decisions = signals.decisions;
    const anomalies = signals.anomalies;
    // Local privacy findings stay independent from Airlock's anomalies signal: they are
    // normalized into their own redacted privacy signals and DiagnosticIssues. Confirmed
    // test strings go to testSignals, and unconfirmed secrets in test directories go to
    // testUnverifiedSignals so they get an independent review alert.
    const privacySignals = [];
    const privacyTestUnverifiedSignals = [];
    const privacyTestSignals = [];
    for (const item of inventory) {
        if (item.sourceKind !== 'local' || item.installed !== true) continue;
        const bundle = bundleList.find((entry) => entry && entry.name === item.name);
        const dir = localPluginDir(bundle, item, resolvedProfile);
        if (!dir) continue;
        let scan;
        try { scan = scanPrivacy(dir, config); } catch { continue; }
        if (!scan || ((!Array.isArray(scan.findings) || scan.findings.length === 0) && (!Array.isArray(scan.testUnverifiedFindings) || scan.testUnverifiedFindings.length === 0) && (!Array.isArray(scan.testFindings) || scan.testFindings.length === 0))) continue;
        const normalizeFinding = (hit) => ({
            file: hit.file,
            line: hit.line,
            column: hit.column,
            type: hit.type,
            label: hit.label,
            snippet: redactSecrets(hit.snippet, 160),
        });
        const findingsSafe = Array.isArray(scan.findings) ? scan.findings.slice(0, 24).map(normalizeFinding) : [];
        const testUnverifiedFindingsSafe = Array.isArray(scan.testUnverifiedFindings) ? scan.testUnverifiedFindings.slice(0, 24).map(normalizeFinding) : [];
        const testFindingsSafe = Array.isArray(scan.testFindings) ? scan.testFindings.slice(0, 24).map(normalizeFinding) : [];
        const baseSignal = {
            schema: 'dsh-security-officer/privacy-signal@1',
            packageName: item.name,
            version: item.version || null,
            enabled: item.enabled === true,
            detectedAt: capturedAt,
            truncated: scan.truncated === true,
        };
        if (findingsSafe.length > 0) privacySignals.push({ ...baseSignal, findings: findingsSafe });
        if (testUnverifiedFindingsSafe.length > 0) privacyTestUnverifiedSignals.push({ ...baseSignal, findings: testUnverifiedFindingsSafe });
        if (testFindingsSafe.length > 0) privacyTestSignals.push({ ...baseSignal, findings: testFindingsSafe });
    }
    const privacy = {
        schema: 'dsh-security-officer/privacy@1',
        capturedAt,
        signals: privacySignals,
        testUnverifiedSignals: privacyTestUnverifiedSignals,
        testSignals: privacyTestSignals,
    };
    const ok = audit.ok === true && host.ok === true;
    const risk = computeRisk({ findings, errors: host.errors, weights: config.riskWeights });
    const baseIssues = collectChecksIssues({ audit, host, integrations, anomalies, runtime, privacy: privacySignals, privacyTestUnverified: privacyTestUnverifiedSignals, capturedAt });
    const patchIssues = Array.isArray(patchCollection.issues) ? patchCollection.issues : [];
    const issues = mergeIssues(baseIssues, patchIssues);
    return { ok, schema: 'dsh-security-officer/checks@1', capturedAt, capabilities: capabilitiesOut, host, integrations, fiveDimensions, inventory, runtime, risk, decisions, anomalies, privacy, patches: patchCollection, patchSection, issues };
}

export async function runSecurityUpdate({ action = 'scan', pluginManager, config = {}, env = process.env, now = new Date(), runtimeProvider, scanState, serviceProbe } = {}) {
    const capturedAt = now.toISOString();
    const base = { schema: UPDATE_TOOL_SCHEMA, action, capturedAt, issues: [] };
    if (!['scan', 'update', 'check', 'full'].includes(action)) {
        const message = MESSAGES.invalidUpdateAction.replace('{action}', String(action));
        return { ...base, ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_INVALID_UPDATE_ACTION', facts: { action: String(action) } })] };
    }
    if (action === 'check') {
        const checks = await unifiedChecks({ pluginManager, config, env, now, runtimeProvider, updateScan: scanState ? scanState.scan : undefined, serviceProbe });
        return { ...base, ok: true, checks, issues: checks.issues || [] };
    }
    const scan = await scanUpdates(pluginManager, { includePrerelease: config.includePrerelease === true });
    if (!scan.ok) return { ...base, ok: false, error: scan.error, scan, issues: scan.issues || [] };
    if (scanState) { scanState.scan = scan; scanState.checkedAt = Date.now(); }
    if (action === 'scan') return { ...base, ok: true, scan, issues: scan.issues || [] };
    const updates = await applyUpdates(pluginManager, scan);
    if (!updates.ok) return { ...base, ok: false, error: updates.error, scan, updates, issues: mergeIssues(scan.issues, updates.issues) };
    if (scanState && scanState.scan === scan) {
        const applied = new Map(updates.updates
            .filter((entry) => entry.changed === true && (entry.application === 'applied' || entry.application === 'restart-required' || entry.application === 'overridden') && typeof entry.to === 'string')
            .map((entry) => [entry.name, entry.to]));
        if (applied.size > 0) {
            const bundlesNext = scan.bundles.map((row) => {
                if (!applied.has(row.name)) return row;
                return { ...row, status: 'up-to-date', installedVersion: applied.get(row.name), latest: null };
            });
            const summaryNext = { ...scan.summary };
            summaryNext.updateAvailable = Math.max(0, (Number(summaryNext.updateAvailable) || 0) - applied.size);
            summaryNext.upToDate = (Number(summaryNext.upToDate) || 0) + applied.size;
            scanState.scan = { ...scan, bundles: bundlesNext, summary: summaryNext };
            scanState.checkedAt = Date.now();
        }
    }
    if (action === 'update') return { ...base, ok: true, scan, updates, issues: mergeIssues(scan.issues, updates.issues) };
    const checks = await unifiedChecks({ pluginManager, config, env, now, runtimeProvider, updateScan: scanState ? scanState.scan : scan, serviceProbe });
    return { ...base, ok: checks.ok, scan, updates, checks, issues: mergeIssues(scan.issues, updates.issues, checks.issues) };
}
