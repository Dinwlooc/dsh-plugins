// Web routes for the Security Officer conversation-view panel and the open read-only data channel.
import { unifiedChecks, runSecurityUpdate, scanUpdates } from './update.js';
import { INTEGRATION_ADAPTERS } from './integrations.js';
import { buildReleaseNotes } from './release-notes.js';
import {
    sendJson,
    sendJsonError,
    rejectCrossOrigin,
    readJsonBody,
    createSseHub,
    registerExactRoute,
    createActionDescriptor,
    createActionResult,
    createOfficerReadModel,
    createSection,
    issueFromError,
    readOfficerChangelogFile,
    createOfficerPatchesSection,
    enableOfficerPatch,
    disableOfficerPatch,
    rollbackOfficerPatch,
} from './lib/officer-kit/index.js';
import { hostUnavailableIssue, officerErrorIssue, mergeIssues } from './issues.js';
import { MESSAGES } from './messages.js';

export const OFFICER_ID = 'security-officer';
export const OFFICER_PACKAGE_NAME = '@dinwlooc/dsh-security-officer';
const CHANGELOG_FILE = new URL('./changelog.json', import.meta.url);
export const OFFICER_VERSION = '0.3.0';
export const OFFICER_DISPLAY_NAME = 'Security Officer';
export const OFFICER_CAPABILITIES = Object.freeze([
    'security.checks',
    'security.host',
    'security.integrations',
    'security.inventory',
    'security.risks',
    'security.privacy',
    'officer.changelog',
    'officer.patches',
]);

function buildDashboardActions({ manager, capturedAt }) {
    const managerReady = Boolean(manager && typeof manager.listBundles === 'function');
    const disabledIssue = managerReady ? undefined : hostUnavailableIssue(MESSAGES.pluginManagerUnavailable, capturedAt);
    return [
        createActionDescriptor({
            id: 'refresh', contributorId: OFFICER_ID, transport: 'officer-http', tone: 'default', availability: 'ready',
            rpc: '/security-officer/api/action',
            label: { zh: '刷新', en: 'Refresh' },
            description: { zh: '重新读取本地安全检查结果', en: 'Reload the local security check results' },
        }),
        createActionDescriptor({
            id: 'scan', contributorId: OFFICER_ID, transport: 'officer-http', tone: 'default',
            rpc: '/security-officer/api/action',
            availability: managerReady ? 'ready' : 'disabled', disabledIssue,
            label: { zh: '扫描更新', en: 'Scan updates' },
            description: { zh: '经宿主插件管理器列出可更新的兼容版本', en: 'List newer compatible versions through the host plugin manager' },
        }),
        createActionDescriptor({
            id: 'check', contributorId: OFFICER_ID, transport: 'officer-http', tone: 'default', availability: 'ready',
            rpc: '/security-officer/api/action',
            label: { zh: '本地检查', en: 'Run checks' },
            description: { zh: '运行统一本地检查，不访问网络', en: 'Run unified local checks without network access' },
        }),
        createActionDescriptor({
            id: 'full', contributorId: OFFICER_ID, transport: 'officer-http', tone: 'primary',
            rpc: '/security-officer/api/action',
            availability: managerReady ? 'ready' : 'disabled', disabledIssue,
            label: { zh: '全面检查', en: 'Full check' },
            description: { zh: '扫描、更新并运行统一检查', en: 'Scan, update and run unified checks' },
        }),
    ];
}

function summaryOfIssues(issues) {
    return { total: issues.length, critical: issues.filter((item) => item.severity === 'critical').length, error: issues.filter((item) => item.severity === 'error').length, warn: issues.filter((item) => item.severity === 'warn').length, info: issues.filter((item) => item.severity === 'info').length };
}

function readPluginChangelog() {
    return readOfficerChangelogFile(CHANGELOG_FILE, { pluginName: OFFICER_PACKAGE_NAME, currentVersion: OFFICER_VERSION });
}

function buildReadModel(current) {
    const checks = current.checks || {};
    const changelog = readPluginChangelog();
    const allIssues = mergeIssues(Array.isArray(current.issues) ? current.issues : [], changelog.issues);
    const hostIssues = allIssues.filter((item) => item.layer === 'host');
    const integrationIssues = allIssues.filter((item) => item.code === 'E_INTEGRATION_MISMATCH' || item.code === 'E_INTEGRATION_ANOMALY' || item.code === 'E_INTEGRATION_CLI_MISSING');
    const privacyIssues = allIssues.filter((item) => item.code === 'E_PRIVACY_SECRET_FOUND' || item.code === 'E_PRIVACY_TEST_UNVERIFIED');
    const privacySignals = checks.privacy && Array.isArray(checks.privacy.signals) ? checks.privacy.signals : [];
    const privacyTestUnverifiedSignals = checks.privacy && Array.isArray(checks.privacy.testUnverifiedSignals) ? checks.privacy.testUnverifiedSignals : [];
    const privacyTestSignals = checks.privacy && Array.isArray(checks.privacy.testSignals) ? checks.privacy.testSignals : [];
    const privacyFindingCount = privacySignals.reduce((sum, signal) => sum + (Array.isArray(signal.findings) ? signal.findings.length : 0), 0);
    const privacyTestUnverifiedFindingCount = privacyTestUnverifiedSignals.reduce((sum, signal) => sum + (Array.isArray(signal.findings) ? signal.findings.length : 0), 0);
    const privacyTestFindingCount = privacyTestSignals.reduce((sum, signal) => sum + (Array.isArray(signal.findings) ? signal.findings.length : 0), 0);
    const observedAt = typeof checks.capturedAt === 'string' ? checks.capturedAt : current.capturedAt;
    const source = 'security-officer';
    const patchSection = checks.patchSection && typeof checks.patchSection === 'object'
        ? checks.patchSection
        : createOfficerPatchesSection({ enabled: false, patches: [], adapters: [], issues: [], audit: [] }, { observedAt });
    const sections = {
        'security.checks': createSection({
            schema: 'dsh-security-officer/security.checks@1',
            status: checks.ok === true ? 'ok' : 'degraded',
            observedAt,
            stale: false,
            source,
            data: checks,
            summary: { ok: checks.ok === true, issues: allIssues.length, plugins: checks.capabilities && checks.capabilities.summary ? checks.capabilities.summary.plugins || 0 : 0 },
            issues: allIssues,
        }),
        'security.host': createSection({
            schema: 'dsh-security-officer/security.host@1',
            status: checks.host && checks.host.ok === true ? 'ok' : 'degraded',
            observedAt, stale: false, source,
            data: checks.host || null,
            summary: checks.host && checks.host.summary ? { ...checks.host.summary } : null,
            issues: hostIssues,
        }),
        'security.integrations': createSection({
            schema: 'dsh-security-officer/security.integrations@1',
            status: integrationIssues.length === 0 ? 'ok' : 'degraded',
            observedAt, stale: false, source,
            data: Array.isArray(checks.integrations) ? checks.integrations : [],
            summary: { watched: Array.isArray(checks.integrations) ? checks.integrations.length : 0, issues: integrationIssues.length },
            issues: integrationIssues,
        }),
        'security.inventory': createSection({
            schema: 'dsh-security-officer/security.inventory@1',
            status: 'ok',
            observedAt, stale: false, source,
            data: Array.isArray(checks.inventory) ? checks.inventory : [],
            summary: { bundles: Array.isArray(checks.inventory) ? checks.inventory.length : 0 },
            issues: [],
        }),
        'security.risks': createSection({
            schema: 'dsh-security-officer/security.risks@1',
            status: 'ok',
            observedAt, stale: false, source,
            data: checks.risk || null,
            summary: checks.risk ? { total: checks.risk.total, low: checks.risk.low ? checks.risk.low.score : 0, high: checks.risk.high ? checks.risk.high.score : 0 } : null,
            issues: [],
        }),
        'security.privacy': createSection({
            schema: 'dsh-security-officer/security.privacy@1',
            status: privacyFindingCount === 0 && privacyTestUnverifiedFindingCount === 0 ? 'ok' : 'degraded',
            observedAt, stale: false, source,
            data: checks.privacy || { schema: 'dsh-security-officer/privacy@1', capturedAt: observedAt, signals: [] },
            summary: { packages: privacySignals.length, findings: privacyFindingCount, testUnverifiedPackages: privacyTestUnverifiedSignals.length, testUnverifiedFindings: privacyTestUnverifiedFindingCount, testPackages: privacyTestSignals.length, testFindings: privacyTestFindingCount },
            issues: privacyIssues,
        }),
        'officer.changelog': changelog.section,
        'officer.patches': patchSection,
    };
    return createOfficerReadModel({
        officerId: OFFICER_ID,
        displayName: OFFICER_DISPLAY_NAME,
        version: OFFICER_VERSION,
        status: checks.ok === true ? 'ok' : 'degraded',
        capturedAt: current.capturedAt,
        capabilities: [...OFFICER_CAPABILITIES],
        sections,
        actions: Array.isArray(current.actions) ? current.actions : [],
        issues: allIssues,
    });
}

export function createDashboardActions({ state, getPluginManager, runtimeProvider, env = process.env, envProvider, scanState, serviceProbe }) {
    const resolveEnv = () => (typeof envProvider === 'function' ? envProvider() : env);
    let lastUpdate = null;
    const hub = createSseHub({ eventName: 'overview' });
    function broadcast() { hub.broadcast({ at: Date.now() }); }
    function attachEventClient(response) { hub.attach(response); }
    function closeEventClients() { hub.close(); }
    function invalidate() {
        if (scanState) scanState.checkedAt = 0;
        broadcast();
    }
    function kickVersionScan(manager) {
        const ttl = Number(state.config.updateCheckTtlSeconds);
        if (!scanState || !(ttl > 0) || !manager || typeof manager.listBundles !== 'function' || typeof manager.listVersions !== 'function') return;
        if (scanState.pending) return;
        if (scanState.scan && scanState.checkedAt) return;
        scanState.pending = (async () => {
            try {
                const scan = await scanUpdates(manager, {
                    includePrerelease: state.config.includePrerelease === true,
                    onProgress: (partial) => { scanState.scan = partial; },
                });
                if (scan.ok) scanState.scan = scan;
            } catch { /* keep the previous scan */ }
            finally {
                scanState.checkedAt = Date.now();
                scanState.pending = null;
                broadcast();
            }
        })();
    }
    async function overview() {
        const manager = getPluginManager();
        // Version lookup is remote and slow; never block the cached/local overview on it.
        kickVersionScan(manager);
        const checks = await unifiedChecks({ pluginManager: manager, config: state.config, env: resolveEnv(), runtimeProvider, updateScan: scanState ? scanState.scan : undefined, serviceProbe });
        const capturedAt = new Date().toISOString();
        const actions = buildDashboardActions({ manager, capturedAt });
        const issues = mergeIssues(checks.issues);
        return {
            ok: checks.ok,
            schema: 'dsh-security-officer/overview@1',
            capturedAt,
            checks,
            changelog: readPluginChangelog().section,
            issues,
            issueSummary: summaryOfIssues(issues),
            actions,
            lastUpdate,
            versionScan: {
                pending: Boolean(scanState && scanState.pending),
                checkedAt: scanState && scanState.checkedAt ? new Date(scanState.checkedAt).toISOString() : null,
                ttlSeconds: Number(state.config.updateCheckTtlSeconds) || 0,
                hasScan: Boolean(scanState && scanState.scan),
            },
        };
    }
    async function readModel() {
        return buildReadModel(await overview());
    }
    async function perform(action) {
        if (scanState && scanState.pending) {
            try { await scanState.pending; } catch { /* background scan best effort */ }
        }
        const result = await runSecurityUpdate({ action, pluginManager: getPluginManager(), config: state.config, env: resolveEnv(), runtimeProvider, scanState, serviceProbe });
        if (action === 'scan' || action === 'update' || action === 'full') {
            lastUpdate = {
                action,
                capturedAt: result.capturedAt,
                ok: result.ok === true,
                error: result.error ?? null,
                scanSummary: result.scan && result.scan.summary ? result.scan.summary : null,
                updateSummary: result.updates && result.updates.summary ? result.updates.summary : null,
            };
        }
        broadcast();
        return result;
    }
    async function releaseNotes(options = {}) {
        return buildReleaseNotes({
            force: options.force === true,
            env: resolveEnv(),
        });
    }
    async function changelog() {
        return readPluginChangelog().section;
    }
    async function patchAction(actionId, params = {}) {
        const env = resolveEnv();
        const id = params && typeof params.id === 'string' ? params.id : '';
        const dirName = 'security-officer';
        let result;
        if (actionId === 'patch-enable') {
            result = enableOfficerPatch({
                officerId: OFFICER_ID,
                existingAdapters: Object.keys(INTEGRATION_ADAPTERS),
                dirName,
                env,
                id,
                sha256: params && typeof params.sha256 === 'string' ? params.sha256 : '',
                enabledBy: 'ui',
                patchesEnabled: state.config.patchesEnabled === true,
            });
        } else if (actionId === 'patch-disable') {
            result = disableOfficerPatch({ dirName, env, id, enabledBy: 'ui' });
        } else if (actionId === 'patch-rollback') {
            result = rollbackOfficerPatch({ officerId: OFFICER_ID, existingAdapters: Object.keys(INTEGRATION_ADAPTERS), dirName, env, id, enabledBy: 'ui' });
        } else {
            const message = 'unknown patch action: ' + String(actionId);
            return { ok: false, id, issues: [officerErrorIssue(message, { code: 'E_UNKNOWN_PATCH_ACTION', facts: { actionId: String(actionId) } })] };
        }
        if (result && result.ok === true) broadcast();
        return result;
    }
    return { overview, readModel, perform, releaseNotes, changelog, patchAction, attachEventClient, closeEventClients, invalidate, broadcast };
}

export function mountRoutes(webServer, actions) {
    const disposers = [];
    registerExactRoute(webServer, disposers, '/security-officer/api/overview', async (request, response) => {
        if (request.method !== 'GET') {
            response.writeHead(405, { allow: 'GET' });
            response.end();
            return;
        }
        if (rejectCrossOrigin(request, response)) return;
        try { sendJson(response, 200, await actions.overview()); }
        catch (error) {
            sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error), issues: [issueFromError(error, { code: 'E_OVERVIEW_FAILED', source: 'security-officer' })] });
        }
    });
    registerExactRoute(webServer, disposers, '/security-officer/api/read-model', async (request, response) => {
        if (request.method !== 'GET') {
            response.writeHead(405, { allow: 'GET' });
            response.end();
            return;
        }
        if (rejectCrossOrigin(request, response)) return;
        try { sendJson(response, 200, await actions.readModel()); }
        catch (error) {
            sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error), issues: [issueFromError(error, { code: 'E_READ_MODEL_FAILED', source: 'security-officer' })] });
        }
    });
    registerExactRoute(webServer, disposers, '/security-officer/api/update', async (request, response) => {
        if (request.method !== 'POST') {
            response.writeHead(405, { allow: 'POST' });
            response.end();
            return;
        }
        // All write routes require a same-origin Origin/Host match (kit rejectCrossOrigin, 403 on cross-origin).
        if (rejectCrossOrigin(request, response)) return;
        let body;
        try { body = await readJsonBody(request); }
        catch (error) {
            const message = String(error && error.message ? error.message : error);
            sendJson(response, 400, { ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_INVALID_REQUEST_BODY' })] });
            return;
        }
        const action = typeof body.action === 'string' ? body.action : 'scan';
        if (!['scan', 'update', 'check', 'full'].includes(action)) {
            const message = 'unsupported update action: ' + action;
            sendJson(response, 400, { ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_INVALID_UPDATE_ACTION', facts: { action: String(action) } })] });
            return;
        }
        try { sendJson(response, 200, await actions.perform(action)); }
        catch (error) {
            sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error), issues: [issueFromError(error, { code: 'E_UPDATE_FAILED', source: 'security-officer' })] });
        }
    });
    registerExactRoute(webServer, disposers, '/security-officer/api/changelog', async (request, response) => {
        if (request.method !== 'GET') {
            response.writeHead(405, { allow: 'GET' });
            response.end();
            return;
        }
        if (rejectCrossOrigin(request, response)) return;
        try {
            sendJson(response, 200, { ok: true, section: await actions.changelog() });
        } catch (error) {
            sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error), issues: [issueFromError(error, { code: 'E_CHANGELOG_UNAVAILABLE', source: 'security-officer' })] });
        }
    });
    registerExactRoute(webServer, disposers, '/security-officer/api/action', async (request, response) => {
        if (request.method !== 'POST') {
            response.writeHead(405, { allow: 'POST' });
            response.end();
            return;
        }
        if (rejectCrossOrigin(request, response)) return;
        let body;
        try { body = await readJsonBody(request); }
        catch (error) {
            const message = String(error && error.message ? error.message : error);
            sendJson(response, 400, { ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_INVALID_REQUEST_BODY' })] });
            return;
        }
        const actionId = typeof body.actionId === 'string' ? body.actionId : '';
        const patchActions = ['patch-enable', 'patch-disable', 'patch-rollback'];
        if (!['refresh', 'scan', 'check', 'full', ...patchActions].includes(actionId)) {
            const message = 'unknown action: ' + String(actionId);
            sendJson(response, 400, { ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_UNKNOWN_ACTION', facts: { actionId: String(actionId) } })] });
            return;
        }
        try {
            if (actionId === 'refresh') {
                sendJson(response, 200, createActionResult({ ok: true, actionId, status: 'completed', refresh: true, summary: null, issues: [] }));
                return;
            }
            if (patchActions.includes(actionId)) {
                const params = body.params && typeof body.params === 'object' && !Array.isArray(body.params) ? body.params : {};
                const result = await actions.patchAction(actionId, params);
                const ok = Boolean(result && result.ok === true);
                const summary = {
                    patchId: result && typeof result.id === 'string' ? result.id : (typeof params.id === 'string' ? params.id : null),
                    status: result && typeof result.status === 'string' ? result.status : null,
                    enabled: result && typeof result.enabled === 'boolean' ? result.enabled : null,
                };
                sendJson(response, 200, createActionResult({ ok, actionId, status: ok ? 'completed' : 'failed', refresh: true, summary, issues: Array.isArray(result && result.issues) ? result.issues : [], data: result }));
                return;
            }
            const result = await actions.perform(actionId);
            const summary = { scan: result.scan && result.scan.summary ? result.scan.summary : null, updates: result.updates && result.updates.summary ? result.updates.summary : null };
            sendJson(response, 200, createActionResult({ ok: result.ok === true, actionId, status: result.ok === true ? 'completed' : 'failed', refresh: true, summary, issues: Array.isArray(result.issues) ? result.issues : [], data: result }));
        } catch (error) {
            sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error), issues: [issueFromError(error, { code: 'E_ACTION_FAILED', source: 'security-officer' })] });
        }
    });
    registerExactRoute(webServer, disposers, '/security-officer/api/release-notes', async (request, response) => {
        if (request.method !== 'GET') {
            response.writeHead(405, { allow: 'GET' });
            response.end();
            return;
        }
        if (rejectCrossOrigin(request, response)) return;
        try {
            const url = new URL(request.url || '/', 'http://localhost');
            const report = await actions.releaseNotes({ force: url.searchParams.get('force') === '1' });
            sendJson(response, 200, report);
        } catch (error) {
            const detail = String(error && error.message ? error.message : error);
            sendJson(response, 502, { ok: false, error: 'release notes unavailable', detail, issues: [issueFromError(error, { code: 'E_RELEASE_NOTES_UNAVAILABLE', source: 'security-officer' })] });
        }
    });
    registerExactRoute(webServer, disposers, '/security-officer/api/events', (request, response) => {
        if (request.method !== 'GET') {
            response.writeHead(405, { allow: 'GET' });
            response.end();
            return;
        }
        if (rejectCrossOrigin(request, response)) return;
        response.writeHead(200, {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-cache, no-transform',
            connection: 'keep-alive',
        });
        if (typeof response.flushHeaders === 'function') response.flushHeaders();
        if (actions && typeof actions.attachEventClient === 'function') actions.attachEventClient(response);
    });
    disposers.push(() => { if (actions && typeof actions.closeEventClients === 'function') actions.closeEventClients(); });
    return disposers;
}
