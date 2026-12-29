// Comprehensive security-update orchestration. Version lookup and bundle updates
// are delegated to the host pluginManager service; this module only sequences
// scan -> update -> unified checks and never calls a package manager directly.
import fs from 'node:fs';
import path from 'node:path';
import { resolveProfile } from './profile-paths.js';
import { MESSAGES } from './messages.js';
import { describeIntegration, collectIntegrationSignals, buildFiveDimensionSummary, mergeTrustAudit, INTEGRATION_ADAPTERS, collectUpdateMechanisms } from './integrations.js';
import { buildTargetCatalog } from './integrations/target-catalog.js';
import { collectOfficerPatches, createOfficerPatchesSection } from './lib/officer-kit/index.js';
import { officerErrorIssue, hostUnavailableIssue, mergeIssues, collectChecksIssues } from './issues.js';
import { readAirlockObservations, buildAirlockObservations, saveAirlockObservations } from './integrations/airlock.js';
import { updateFailureAnomalies, recordUpdateFailure } from './update-failures.js';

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
        mechanisms: record.mechanisms || null,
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

/** Ask the host plugin-market service for a pinned Git spec the host accepts as an update for this bundle. */
async function findGitUpdateCandidate(pluginMarket, bundle) {
    if (!pluginMarket || typeof pluginMarket.listIndexes !== 'function' || typeof pluginMarket.search !== 'function') return null;
    let indexes;
    try { indexes = await pluginMarket.listIndexes(); } catch { return null; }
    const list = Array.isArray(indexes) ? indexes : (indexes && Array.isArray(indexes.indexes) ? indexes.indexes : []);
    const urls = list.map((entry) => (typeof entry === 'string' ? entry : (entry && typeof entry.url === 'string' ? entry.url : ''))).filter((url) => url !== '');
    for (const url of urls) {
        let page;
        try { page = await pluginMarket.search(url, { text: bundle.name, limit: 100 }); } catch { continue; }
        const entries = page && Array.isArray(page.entries) ? page.entries : [];
        const entry = entries.find((candidate) => candidate && candidate.name === bundle.name);
        const versions = entry && Array.isArray(entry.versions) ? entry.versions : [];
        for (const version of versions) {
            if (!version || version.update !== true || typeof version.version !== 'string') continue;
            if (version.compatibility && version.compatibility.compatible === false) continue;
            if (version.prerelease === true) continue;
            if (version.prerelease === undefined && version.version.includes('-')) continue;
            const spec = version.install && typeof version.install.spec === 'string' ? version.install.spec : '';
            if (spec === '') continue;
            return {
                version: version.version,
                publishedAt: typeof version.publishTimestamp === 'number' ? new Date(version.publishTimestamp * 1000).toISOString() : null,
                tags: [],
                prerelease: false,
                deprecated: null,
                spec,
                source: version.source && typeof version.source === 'object' ? jsonSafe(version.source) : null,
            };
        }
    }
    return null;
}

export async function scanUpdates(pluginManager, options = {}) {
    const manager = managerOf(pluginManager);
    const base = {
        ok: false,
        schema: 'dsh-security-officer/update-scan@1',
        capturedAt: new Date().toISOString(),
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
            installed: bundle.installed === true,
            update: bundle.update ?? null,
            source: typeof bundle.source === 'string' ? bundle.source : null,
        };
        if (!bundle.update) {
            push({ ...row, status: 'not-updatable' });
            summary.skipped += 1;
            continue;
        }
        summary.updatable += 1;
        if (bundle.update === 'git') {
            const candidate = await findGitUpdateCandidate(options.pluginMarket, bundle);
            if (!candidate) {
                push({ ...row, status: 'needs-spec', reason: 'Git bundles update only with a pinned commit spec from the plugin index.' });
                summary.needsSpec += 1;
                continue;
            }
            const candidateSummary = { version: candidate.version, publishedAt: candidate.publishedAt, tags: [], prerelease: false, deprecated: null };
            push({
                ...row,
                status: 'update-available',
                registry: null,
                sourceKind: 'git',
                available: 1,
                omitted: 0,
                attempts: [],
                candidates: [{ ...candidateSummary, spec: candidate.spec, source: candidate.source }],
                latest: { ...candidateSummary, spec: candidate.spec, source: candidate.source },
            });
            summary.updateAvailable += 1;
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
        const attempts = jsonSafe(Array.isArray(listing.attempts) ? listing.attempts : []);
        const omitted = Number.isFinite(listing.omitted) ? Number(listing.omitted) : 0;
        const candidates = versions.filter((version) => version
            && version.bundle === true
            && version.incompatible === undefined
            && version.deprecated === undefined
            && version.prerelease !== true);
        const candidateList = candidates.map((version) => ({
            version: version.version,
            publishedAt: version.publishedAt ?? null,
            tags: Array.isArray(version.tags) ? [...version.tags] : [],
            prerelease: version.prerelease === true,
            deprecated: version.deprecated ?? null,
        }));
        const latest = candidateList[0] || null;
        if (!latest) {
            const status = versions.length > 0 ? 'no-compatible-version' : 'up-to-date';
            push({ ...row, status, registry: listing.registry ?? null, available: versions.length, omitted, attempts, candidates: [], latest: null });
            if (status === 'up-to-date') summary.upToDate += 1; else summary.skipped += 1;
            continue;
        }
        push({
            ...row,
            status: 'update-available',
            registry: listing.registry ?? null,
            available: versions.length,
            omitted,
            attempts,
            candidates: candidateList,
            latest,
        });
        summary.updateAvailable += 1;
    }
    return { ...base, ok: true, bundles: rows, summary };
}
export async function applyUpdates(pluginManager, scan, options = {}) {
    const base = {
        ok: false,
        schema: 'dsh-security-officer/update-apply@1',
        capturedAt: new Date().toISOString(),
        updates: [],
        issues: [],
        summary: { targets: 0, updated: 0, restartRequired: 0, failed: 0, rolledBack: 0 },
    };
    const manager = managerOf(pluginManager);
    if (!manager || typeof manager.updateBundle !== 'function') {
        return { ...base, error: MESSAGES.pluginManagerUnavailable, issues: [hostUnavailableIssue(MESSAGES.pluginManagerUnavailable, base.capturedAt)] };
    }
    if (!scan || scan.ok !== true || !Array.isArray(scan.bundles)) {
        return { ...base, error: 'update scan did not succeed', issues: [officerErrorIssue('update scan did not succeed', { code: 'E_UPDATE_SCAN_FAILED' })] };
    }
    const selected = Array.isArray(options.selected) ? new Set(options.selected) : null;
    const targets = scan.bundles.filter((bundle) => bundle.status === 'update-available' && bundle.latest && typeof bundle.latest.version === 'string' && (selected === null || selected.has(bundle.name)));
    const summary = { ...base.summary, targets: targets.length };
    const updates = [];
    for (const target of targets) {
        let raw = null;
        let thrown = null;
        try {
            const callOptions = {};
            if (target.registry) callOptions.registry = target.registry;
            if (target.latest && typeof target.latest.spec === 'string' && target.latest.spec !== '') callOptions.spec = target.latest.spec;
            raw = await manager.updateBundle(target.name, target.latest.version, Object.keys(callOptions).length > 0 ? callOptions : undefined);
        } catch (error) {
            thrown = String(error && error.message ? error.message : error);
        }
        const result = raw && raw.result ? raw.result : null;
        const application = result && typeof result.application === 'string' ? result.application : 'failed';
        const changed = result ? result.changed === true : false;
        const pendingBuilds = result && Array.isArray(result.pendingBuilds) ? result.pendingBuilds.map(String) : (raw && Array.isArray(raw.pendingBuilds) ? raw.pendingBuilds.map(String) : []);
        const approvedBuilds = result && Array.isArray(result.approvedBuilds) ? result.approvedBuilds.map(String) : (raw && Array.isArray(raw.approvedBuilds) ? raw.approvedBuilds.map(String) : []);
        const failedAt = result && typeof result.failedAt === 'string' ? result.failedAt : null;
        const entry = {
            name: target.name,
            from: raw && raw.from ? raw.from : target.installedVersion ?? null,
            to: target.latest.version,
            step: raw && raw.step ? raw.step : null,
            changed,
            application,
            failedAt,
            pendingBuilds,
            approvedBuilds,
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

function sentinelCategoryId(ruleId) {
    const id = String(ruleId || '');
    if (id === 'local-test-string') return 'local-test';
    if (id === 'local-secret-string') return 'local-secret';
    const prefix = id.split('-')[0];
    return ['admission', 'release', 'adaptation', 'license', 'local'].includes(prefix) ? prefix : 'sentinel';
}

/** Express linked open-source sentinel reports in the existing capability-findings shape. */
function sentinelCapabilitiesFromIntegration(item) {
    const data = item && item.data;
    const entries = data && data.available && Array.isArray(data.entries) ? data.entries : [];
    const groups = new Map();
    for (const entry of entries) {
        const root = entry && typeof entry.root === 'string' ? entry.root : '';
        for (const finding of Array.isArray(entry && entry.findings) ? entry.findings : []) {
            if (!finding || typeof finding !== 'object') continue;
            const packageName = typeof finding.package === 'string' && finding.package !== ''
                ? finding.package
                : (root || 'unknown');
            let group = groups.get(packageName);
            if (!group) {
                group = { name: packageName, version: null, dir: root, categories: new Map() };
                groups.set(packageName, group);
            }
            const categoryId = sentinelCategoryId(finding.ruleId);
            let category = group.categories.get(categoryId);
            if (!category) {
                category = { id: categoryId, label: categoryId, files: new Set(), matches: [], risk: 'low', tone: null, audience: null };
                group.categories.set(categoryId, category);
            }
            if (finding.severity === 'error') category.risk = 'high';
            if (typeof finding.tone === 'string') {
                const rank = (tone) => (tone === 'red' || tone === 'purple' ? 2 : 1);
                if (!category.tone || rank(finding.tone) > rank(category.tone)) category.tone = finding.tone;
            }
            if (typeof finding.audience === 'string') {
                if (!category.audience || finding.audience === 'user') category.audience = finding.audience;
            }
            const file = typeof finding.file === 'string' && finding.file !== '' ? finding.file : packageName;
            category.files.add(file);
            category.matches.push({
                file,
                line: typeof finding.line === 'number' ? finding.line : null,
                column: null,
                snippet: typeof finding.message === 'string' ? finding.message : '',
            });
        }
    }
    const findings = [...groups.values()].map((group) => ({
        name: group.name,
        version: group.version,
        dir: group.dir,
        categories: [...group.categories.values()].map((category) => {
            const localCategory = category.id.startsWith('local');
            const developerCategory = localCategory || ['release', 'adaptation', 'license'].includes(category.id);
            const fallbackTone = localCategory
                ? (category.id === 'local-secret' ? 'purple' : 'blue')
                : (developerCategory ? (category.risk === 'high' ? 'purple' : 'blue') : (category.risk === 'high' ? 'red' : 'yellow'));
            return {
                id: category.id,
                label: category.label,
                files: [...category.files],
                matches: category.matches,
                risk: category.risk,
                tone: category.tone || fallbackTone,
                audience: category.audience || (developerCategory ? 'developer' : 'user'),
            };
        }),
    }));
    const summary = {
        plugins: data && data.summary && Number.isFinite(data.summary.plugins) ? data.summary.plugins : 0,
        scannedFiles: entries.length,
        categories: {},
    };
    return {
        summary,
        scannedPlugins: [...new Set(findings.map((finding) => finding.name))],
        findings,
        warnings: data && typeof data.reason === 'string' && data.reason !== '' ? [data.reason] : [],
        sentinel: {
            available: Boolean(data && data.available),
            source: data && typeof data.source === 'string' ? data.source : 'none',
            summary: data && data.summary ? data.summary : null,
        },
    };
}

function capabilityRiskWeight(category) {
    if (category.id === 'shell') return 6;
    if (category.id === 'eval') return 8;
    if (category.risk === 'high') return 4;
    if (category.risk === 'medium') return 2;
    return 1;
}

function capabilityRiskBand(category) {
    if (category.id === 'shell' || category.id === 'eval') return 'high';
    return category.risk === 'high' || category.risk === 'medium' ? 'high' : 'low';
}

function sentinelRiskFromCapabilities(capabilities, hostErrors = []) {
    const external = { low: 0, high: 0, lowCategories: 0, highCategories: 0, categories: {} };
    const local = { low: 0, high: 0, lowCategories: 0, highCategories: 0, categories: {} };
    let developerAdvice = 0;
    for (const finding of Array.isArray(capabilities && capabilities.findings) ? capabilities.findings : []) {
        for (const category of Array.isArray(finding.categories) ? finding.categories : []) {
            if (!category || typeof category.id !== 'string') continue;
            const developer = category.audience === 'developer';
            if (developer) developerAdvice += 1;
            const bucket = developer ? local : external;
            const band = capabilityRiskBand(category);
            const weight = capabilityRiskWeight(category);
            bucket[band] += weight;
            if (band === 'high') bucket.highCategories += 1;
            else bucket.lowCategories += 1;
            bucket.categories[category.id] = (bucket.categories[category.id] || 0) + 1;
        }
    }
    const hostErrorCount = Array.isArray(hostErrors) ? hostErrors.length : 0;
    const mergeCategories = (a, b) => {
        const out = { ...a };
        for (const [id, count] of Object.entries(b)) out[id] = (out[id] || 0) + count;
        return out;
    };
    const scopeOf = (source, hostCount) => {
        const high = source.high + hostCount * 8;
        return {
            low: source.low,
            high,
            total: source.low + high,
            lowCategories: source.lowCategories,
            highCategories: source.highCategories,
            hostErrors: hostCount,
            categories: { ...source.categories },
        };
    };
    const scopes = {
        total: scopeOf({ low: external.low + local.low, high: external.high + local.high, lowCategories: external.lowCategories + local.lowCategories, highCategories: external.highCategories + local.highCategories, categories: mergeCategories(external.categories, local.categories) }, hostErrorCount),
        external: scopeOf(external, hostErrorCount),
        local: scopeOf(local, 0),
    };
    const lowScore = scopes.total.low;
    const highScore = scopes.total.high;
    const zeroNetwork = { local: 0, intranet: 0, common: 0, update: 0, remote: 0, unknown: 0 };
    return {
        schema: 'dsh-security-officer/risk@2',
        scope: 'total',
        low: { score: lowScore, counts: { fs: scopes.total.lowCategories, env: 0, network: { ...zeroNetwork } } },
        high: { score: highScore, counts: { shell: 0, eval: 0, network: { remote: 0, unknown: 0 }, hostErrors: hostErrorCount } },
        total: scopes.total.total,
        scopes,
        counts: { fs: scopes.total.lowCategories, env: 0, shell: 0, eval: 0, network: { ...zeroNetwork } },
        developerAdvice,
        hostErrors: hostErrorCount,
        weights: null,
        source: 'open-source-sentinel',
    };
}

/** Exemption is active only when every runtime version the host currently rejects is exempted. */
function exemptionStatus(bundle, exemptionRuntimes) {
    const incompatible = bundle && bundle.error && bundle.error.code === 'incompatible-version' && Array.isArray(bundle.error.incompatible)
        ? bundle.error.incompatible
        : [];
    const runtimes = [...new Set(incompatible.map((entry) => entry && entry.runtimeVersion).filter((value) => typeof value === 'string' && value !== '').map(String))];
    if (runtimes.length > 0) return runtimes.every((runtimeVersion) => exemptionRuntimes.includes(runtimeVersion));
    return exemptionRuntimes.length > 0;
}

export async function unifiedChecks({ pluginManager, config = {}, env = process.env, now = new Date(), runtimeProvider, updateScan, serviceProbe } = {}) {
    const capturedAt = now.toISOString();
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
            let exemptionMap = {};
            if (typeof manager.listVersionExemptions === 'function') {
                try {
                    const raw = manager.listVersionExemptions();
                    exemptionMap = raw && raw.exemptions && typeof raw.exemptions === 'object' ? raw.exemptions : {};
                } catch { exemptionMap = {}; }
            }
            const errors = list.filter((bundle) => bundle && bundle.error).map((bundle) => ({ name: bundle.name, error: jsonSafe(bundle.error) }));
            for (const bundle of list) {
                if (!bundle || typeof bundle.name !== 'string') continue;
                const sourceKind = classifySource(bundle);
                const author = sourceKind === 'npm' && resolvedProfile
                    ? readPackageAuthor(resolvedProfile.dir, resolvedProfile.home, bundle.name)
                    : null;
                const latestVersion = updateAvailability.get(bundle.name) ?? null;
                const exemptionKey = bundle.version ? bundle.name + '@' + String(bundle.version) : null;
                const exemptionRuntimes = exemptionKey && Array.isArray(exemptionMap[exemptionKey]) ? exemptionMap[exemptionKey].map(String) : [];
                const exempted = exemptionStatus(bundle, exemptionRuntimes);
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
                    exempted,
                    exemptionRuntimes,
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
    const airlockItem = integrations.find((item) => item && item.adapter && item.adapter.collector === 'airlock');
    const airlockProfileDir = resolvedProfile && typeof resolvedProfile.dir === 'string' ? resolvedProfile.dir : '';
    const previousAirlockObservations = airlockItem && airlockProfileDir !== '' ? readAirlockObservations(env, airlockProfileDir) : null;
    const signals = collectIntegrationSignals({ integrations, inventory, capturedAt, airlockObservations: previousAirlockObservations });
    if (airlockItem && airlockProfileDir !== '') saveAirlockObservations(env, airlockProfileDir, buildAirlockObservations(airlockItem, inventory));
    const targetCatalog = buildTargetCatalog({ inventory, profileDir: resolvedProfile ? resolvedProfile.dir : null, home: resolvedProfile ? resolvedProfile.home : null });
    const fiveDimensions = buildFiveDimensionSummary(integrations, capturedAt, targetCatalog);
    const sentinelIntegration = integrations.find((item) => item && item.adapter && item.adapter.capability === 'open-source');
    const capabilities = sentinelCapabilitiesFromIntegration(sentinelIntegration);
    const findings = capabilities.findings;
    const trustIntegration = integrations.find((item) => item && item.adapter && item.adapter.capability === 'trust' && item.data);
    const trustAudit = mergeTrustAudit(findings, trustIntegration ? trustIntegration.data : null);
    const capabilitiesOut = { ...capabilities, trustAudit };
    const decisions = signals.decisions;
    const anomalies = [...signals.anomalies, ...buildUpdateFailureAnomalies(env, capturedAt)];
    const privacy = {
        schema: 'dsh-security-officer/privacy@1',
        capturedAt,
        signals: [],
        testUnverifiedSignals: [],
        testSignals: [],
    };
    const ok = host.ok === true;
    const risk = sentinelRiskFromCapabilities({ ...capabilitiesOut, findings: trustAudit.findings || findings }, host.errors);
    const baseIssues = collectChecksIssues({ host, integrations, anomalies, runtime, capturedAt });
    const patchIssues = Array.isArray(patchCollection.issues) ? patchCollection.issues : [];
    const issues = mergeIssues(baseIssues, patchIssues);
    return { ok, schema: 'dsh-security-officer/checks@1', capturedAt, capabilities: capabilitiesOut, host, integrations, fiveDimensions, inventory, targetCatalog, runtime, risk, decisions, anomalies, privacy, patches: patchCollection, patchSection, issues };
}

export function buildUpdateFailureAnomalies(env = process.env, now = new Date()) {
    try { return updateFailureAnomalies(env, now); } catch { return []; }
}

export async function runSecurityUpdate({ action = 'scan', pluginManager, pluginMarket, config = {}, env = process.env, now = new Date(), runtimeProvider, scanState, serviceProbe, preview = false, selected, scan: presetScan } = {}) {
    const capturedAt = now.toISOString();
    const base = { schema: UPDATE_TOOL_SCHEMA, action, capturedAt, issues: [] };
    if (!['scan', 'update', 'check', 'full'].includes(action)) {
        const message = MESSAGES.invalidUpdateAction.replace('{action}', String(action));
        return { ...base, ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_INVALID_UPDATE_ACTION', facts: { action: String(action) } })] };
    }
    if (typeof preview !== 'boolean' || (preview === true && action !== 'full')) {
        const message = 'preview must be a boolean and is only supported for action=full';
        return { ...base, ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_INVALID_UPDATE_PREVIEW', severity: 'warn', facts: { action: String(action) } })] };
    }
    if (selected !== undefined && (!Array.isArray(selected) || selected.some((item) => typeof item !== 'string'))) {
        const message = 'selected updates must be an array of plugin names';
        return { ...base, ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_INVALID_UPDATE_SELECTION', severity: 'warn', facts: { action: String(action) } })] };
    }
    if (action === 'check') {
        const checks = await unifiedChecks({ pluginManager, config, env, now, runtimeProvider, updateScan: scanState ? scanState.scan : undefined, serviceProbe });
        return { ...base, ok: true, checks, issues: checks.issues || [] };
    }
    const usePreset = Boolean(presetScan && presetScan.ok === true && Array.isArray(presetScan.bundles));
    const scan = usePreset ? presetScan : await scanUpdates(pluginManager, { pluginMarket });
    const cachedFlag = usePreset ? { cached: true } : {};
    if (!scan.ok) return { ...base, ok: false, error: scan.error, scan, issues: scan.issues || [] };
    if (scanState) { scanState.scan = scan; scanState.checkedAt = Date.now(); }
    let profileDir = '';
    try {
        const resolved = resolveProfile(env, config);
        profileDir = resolved && typeof resolved.dir === 'string' ? resolved.dir : '';
    } catch { profileDir = ''; }
    const updateTargets = scan.bundles
        .filter((bundle) => bundle && bundle.status === 'update-available' && bundle.latest && typeof bundle.latest.version === 'string')
        .map((bundle) => bundle.name);
    let patchProviders = [];
    try {
        const patchCollection = collectOfficerPatches({
            officerId: PATCH_OFFICER_ID,
            dirName: PATCH_DIR_NAME,
            env,
            profileDir,
            patchesEnabled: config.patchesEnabled !== false,
            existingAdapters: Object.keys(INTEGRATION_ADAPTERS),
            serviceProbe,
            now,
        });
        patchProviders = (Array.isArray(patchCollection.patches) ? patchCollection.patches : [])
            .filter((record) => record && record.status === 'enabled' && record.mechanisms && typeof record.mechanisms === 'object')
            .map((record) => ({ name: record.targetPlugin, mechanisms: record.mechanisms }));
    } catch { patchProviders = []; }
    const mechanisms = collectUpdateMechanisms({ bundles: scan.bundles, env, profileDir, providers: patchProviders })
        .map((mechanism) => ({ ...mechanism, targets: updateTargets }));
    const previewMechanisms = updateTargets.length > 0 ? mechanisms : [];
    if (action === 'scan') return { ...base, ok: true, scan, mechanisms, issues: scan.issues || [] };
    if (action === 'full' && preview === true) return { ...base, ...cachedFlag, ok: true, preview: true, scan, mechanisms: previewMechanisms, issues: scan.issues || [] };
    const updates = await applyUpdates(pluginManager, scan, selected !== undefined ? { selected } : {});
    if (!updates.ok) return { ...base, ok: false, error: updates.error, scan, updates, mechanisms, issues: mergeIssues(scan.issues, updates.issues) };
    const failureManager = managerOf(pluginManager);
    const okApps = new Set(['applied', 'restart-required', 'overridden']);
    const readRuntime = () => (typeof runtimeProvider === 'function' ? (() => { try { return jsonSafe(runtimeProvider()); } catch { return null; } })() : null);
    const readBundles = async () => {
        if (!failureManager || typeof failureManager.listBundles !== 'function') return null;
        try { const list = await failureManager.listBundles(); return Array.isArray(list) ? jsonSafe(list) : null; } catch { return null; }
    };
    const activationFailureFor = (entry, runtime, bundles) => {
        const unhealthy = runtime && Array.isArray(runtime.unhealthy) ? runtime.unhealthy.find((item) => item && item.name === entry.name) : null;
        if (unhealthy) {
            const fibers = Array.isArray(unhealthy.fibers) ? unhealthy.fibers : [];
            const badFibers = fibers.filter((fiber) => fiber && (String(fiber.state || '').toUpperCase() === 'FAILED' || String(fiber.state || '').toLowerCase().includes('error') || fiber.error));
            if (fibers.length === 0 || badFibers.length > 0) return { reason: 'activation-failed', detail: { fibers: badFibers.length > 0 ? badFibers : fibers } };
        }
        if (bundles) {
            const pre = scan.bundles.find((bundle) => bundle && bundle.name === entry.name) || null;
            const post = bundles.find((bundle) => bundle && bundle.name === entry.name) || null;
            if (pre && pre.enabled === true && post && (post.enabled === false || post.error)) {
                return { reason: 'activation-failed', detail: { enabled: post.enabled === true, error: post.error ?? null } };
            }
        }
        return null;
    };
    // Activation can settle asynchronously after the host returns (the fiber may fail or the
    // host may disable the bundle a moment later), so poll runtime health and bundles briefly.
    const settleMs = 800;
    const settleStepMs = 100;
    let runtimeAfter = readRuntime();
    let postBundles = await readBundles();
    const checkable = updates.updates.filter((entry) => entry && okApps.has(entry.application));
    if (typeof runtimeProvider === 'function' && checkable.length > 0) {
        for (let waited = 0; ; waited += settleStepMs) {
            if (checkable.some((entry) => activationFailureFor(entry, runtimeAfter, postBundles))) break;
            if (waited >= settleMs) break;
            await new Promise((resolve) => setTimeout(resolve, settleStepMs));
            runtimeAfter = readRuntime();
            postBundles = await readBundles();
        }
    }
    for (const entry of updates.updates) {
        if (!entry || typeof entry !== 'object') continue;
        const okApplication = okApps.has(entry.application);
        const failedApplication = entry.application === 'failed' || entry.application === 'cancelled';
        let reason = null;
        let detail = null;
        if (okApplication) {
            const detected = activationFailureFor(entry, runtimeAfter, postBundles);
            if (detected) { reason = detected.reason; detail = detected.detail; }
        } else if (failedApplication) {
            reason = entry.application === 'cancelled' ? 'update-cancelled' : 'update-failed';
            detail = { failedAt: entry.failedAt ?? null, error: entry.error ?? null };
        }
        if (!reason) continue;
        const restore = entry.restore && typeof entry.restore === 'object' ? entry.restore : null;
        const restoreOk = Boolean(restore && (restore.changed === true || restore.application === 'applied' || restore.application === 'restart-required' || restore.application === 'overridden'));
        let rolledBack = restoreOk;
        let rollbackError = null;
        if (!restoreOk) {
            const row = scan.bundles.find((bundle) => bundle && bundle.name === entry.name) || null;
            const isGit = Boolean(row && row.sourceKind === 'git');
            const previousSpec = isGit ? (row && row.source ? String(row.source) : '') : (typeof entry.from === 'string' && entry.from !== '' ? entry.name + '@' + entry.from : '');
            const rollbackOptions = { enabled: true };
            if (!isGit && row && row.registry) rollbackOptions.registry = row.registry;
            try {
                if (!failureManager || typeof failureManager.removeBundle !== 'function' || typeof failureManager.installBundle !== 'function') {
                    throw new Error('host pluginManager does not support removeBundle/installBundle');
                }
                if (previousSpec === '') throw new Error('previous spec is unavailable');
                await failureManager.removeBundle(entry.name);
                const rollbackRaw = await failureManager.installBundle(previousSpec, rollbackOptions);
                const rollbackResult = rollbackRaw && rollbackRaw.result ? rollbackRaw.result : rollbackRaw;
                const rollbackApp = rollbackResult && typeof rollbackResult.application === 'string' ? rollbackResult.application : null;
                if (rollbackApp === 'applied' || rollbackApp === 'restart-required' || rollbackApp === 'overridden') rolledBack = true;
                else rollbackError = jsonSafe(rollbackResult && rollbackResult.error ? rollbackResult.error : (rollbackResult || { application: rollbackApp || 'failed' }));
            } catch (error) {
                rollbackError = { code: 'rollback-exception', diagnostic: String(error && error.message ? error.message : error) };
            }
        }
        entry.failureReason = reason;
        entry.rolledBack = rolledBack;
        entry.rollbackError = rolledBack ? null : (rollbackError ?? { code: 'rollback-failed' });
        try {
            const recorded = recordUpdateFailure({ name: entry.name, from: entry.from ?? null, to: entry.to ?? null, attemptedAt: capturedAt, reason, detail, rolledBack, rollbackError: entry.rollbackError }, env);
            entry.failureId = recorded && recorded.id ? recorded.id : null;
        } catch { entry.failureId = null; }
    }
    let updatedCount = 0;
    let failedCount = 0;
    let rolledBackCount = 0;
    let restartCount = 0;
    for (const entry of updates.updates) {
        if (!entry || typeof entry !== 'object') continue;
        const ownOk = entry.rolledBack !== true && !entry.failureReason && entry.changed === true && (entry.application === 'applied' || entry.application === 'restart-required' || entry.application === 'overridden');
        if (ownOk) updatedCount += 1; else failedCount += 1;
        if (entry.rolledBack === true) rolledBackCount += 1;
        if (entry.application === 'restart-required') restartCount += 1;
    }
    updates.summary = { ...updates.summary, updated: updatedCount, failed: failedCount, restartRequired: restartCount, rolledBack: rolledBackCount };
    if (scanState && scanState.scan === scan) {
        const applied = new Map(updates.updates
            .filter((entry) => entry && entry.rolledBack !== true && !entry.failureReason && entry.changed === true && (entry.application === 'applied' || entry.application === 'restart-required' || entry.application === 'overridden') && typeof entry.to === 'string')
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
    const updatedNames = updates.updates
        .filter((entry) => entry && entry.rolledBack !== true && !entry.failureReason && entry.changed === true && (entry.application === 'applied' || entry.application === 'restart-required' || entry.application === 'overridden'))
        .map((entry) => entry.name);
    const resultMechanisms = updatedNames.length > 0 ? mechanisms.map((mechanism) => ({ ...mechanism, targets: updatedNames })) : [];
    if (action === 'update') return { ...base, ...cachedFlag, ok: true, scan, updates, mechanisms: resultMechanisms, issues: mergeIssues(scan.issues, updates.issues) };
    const checks = await unifiedChecks({ pluginManager, config, env, now, runtimeProvider, updateScan: scanState ? scanState.scan : scan, serviceProbe });
    return { ...base, ...cachedFlag, ok: checks.ok, scan, updates, mechanisms: resultMechanisms, checks, issues: mergeIssues(scan.issues, updates.issues, checks.issues) };
}
