// Web routes for the Security Officer conversation-view panel and the open read-only data channel.
import { unifiedChecks, runSecurityUpdate, scanUpdates } from './update.js';
import { evaluateBackfill } from './backfill.js';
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
    resolveHomeDir,
} from './lib/officer-kit/index.js';
import { hostUnavailableIssue, officerErrorIssue, mergeIssues } from './issues.js';
import { MESSAGES } from './messages.js';
import { ackUpdateFailure as ackUpdateFailureRecord } from './update-failures.js';
import { collectUpdateAgents, isUpdateAgentId, UPDATE_AGENT_EVENTS, UPDATE_AGENT_IDS } from './update-agents/index.js';
import { describeFields } from './config.js';
import { evaluateNotices, ackNotice as ackNoticeRecord } from './notices.js';
import { findRecoveryDecisions, recoverUpdate, recordRecovery, readRecoveryRecords, summarizeRecovery, dismissRecovery } from './recovery.js';
import { collectAupdateSnapshot } from './update-agents/aupdate.js';

export const OFFICER_ID = 'security-officer';
export const OFFICER_PACKAGE_NAME = '@dinwlooc/dsh-security-officer';
const CHANGELOG_FILE = new URL('./changelog.json', import.meta.url);
export const OFFICER_VERSION = '0.6.1';
export const OFFICER_DISPLAY_NAME = 'Security Officer';
export const OFFICER_CAPABILITIES = Object.freeze([
    'security.checks',
    'security.host',
    'security.integrations',
    'security.inventory',
    'security.risks',
    'officer.changelog',
    'officer.patches',
    'security.updateAgents',
]);

function jsonSafe(value) {
    try { return JSON.parse(JSON.stringify(value)); } catch { return String(value); }
}

function buildDashboardActions({ manager, capturedAt, checks, config }) {
    const managerReady = Boolean(manager && typeof manager.listBundles === 'function');
    const disabledIssue = managerReady ? undefined : hostUnavailableIssue(MESSAGES.pluginManagerUnavailable, capturedAt);
    const backfill = evaluateBackfill({ checks, config, managerReady, capturedAt });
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
            id: 'backfill', contributorId: OFFICER_ID, transport: 'officer-http', tone: 'default',
            rpc: '/security-officer/api/action',
            availability: backfill.availability, disabledIssue: backfill.disabledIssue,
            label: { zh: '补全安全信息', en: 'Backfill security info' },
            description: { zh: '只读筛选缺少五维信息的已安装插件；在会话视图中经宿主命令通道发送 /score 命令，主面板仅给出回退命令，不直接调用插件工具', en: 'Read-only: list installed plugins with five-dimension gaps; in a conversation view submits /score through the host command channel, while the main panel only offers fallback commands; never invokes plugin tools directly' },
            fallbackCommands: backfill.plan.commands,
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
            label: { zh: '全面插件更新', en: 'Update plugins' },
            description: { zh: '先列出可更新插件供你勾选，经你最终确认后才下载并安装所选更新，再运行统一检查；取消不会下载或安装任何内容', en: 'List updatable plugins for you to choose, download and install only the selected updates after your final confirmation, then run unified checks; cancelling downloads or installs nothing' },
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
    const updateAgentIssues = Array.isArray(current.updateAgents && current.updateAgents.issues) ? current.updateAgents.issues : [];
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
        'security.recovery': createSection({
            schema: 'dsh-security-officer/security.recovery@1',
            status: current.recovery && current.recovery.failed > 0 ? 'degraded' : 'ok',
            observedAt,
            stale: false,
            source,
            data: current.recovery || null,
            summary: current.recovery ? { total: current.recovery.total, recovered: current.recovery.recovered, failed: current.recovery.failed, decisions: Array.isArray(current.recovery.decisions) ? current.recovery.decisions.length : 0, autoApprove: current.recovery.autoApprove === true } : null,
            issues: [],
        }),
        'security.updateAgents': createSection({
            schema: 'dsh-security-officer/security.updateAgents@1',
            status: updateAgentIssues.length === 0 ? 'ok' : 'degraded',
            observedAt,
            stale: false,
            source,
            data: current.updateAgents || null,
            summary: current.updateAgents && current.updateAgents.summary ? { ...current.updateAgents.summary } : null,
            issues: updateAgentIssues,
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

export function createDashboardActions({ state, getPluginManager, getPluginMarket, runtimeProvider, env = process.env, envProvider, scanState, serviceProbe, getAgents, getCommands, sentinelLink }) {
    const resolveEnv = () => (typeof envProvider === 'function' ? envProvider() : env);
    let lastUpdate = null;
    const hub = createSseHub({ eventName: 'overview' });
    function broadcast() { hub.broadcast({ at: Date.now() }); }
    function attachEventClient(response) { hub.attach(response); }
    function closeEventClients() { hub.close(); }
    let panelSentinelInflight = null;
    function refreshSentinelForPanel() {
        if (!sentinelLink || typeof sentinelLink.refresh !== 'function') return Promise.resolve();
        if (panelSentinelInflight) return panelSentinelInflight;
        panelSentinelInflight = Promise.resolve()
            .then(() => sentinelLink.refresh({ reason: 'panel', force: true }))
            .catch(() => {})
            .finally(() => { panelSentinelInflight = null; broadcast(); });
        return panelSentinelInflight;
    }
    function waitForPanelSentinel() {
        const pending = refreshSentinelForPanel();
        const rawWait = Number(state.config.sentinelPanelWaitMs);
        const waitMs = Number.isFinite(rawWait) && rawWait > 0 ? rawWait : 0;
        if (waitMs === 0) return Promise.resolve();
        return new Promise((resolve) => {
            let settled = false;
            const finish = () => { if (settled) return; settled = true; clearTimeout(timer); resolve(); };
            const timer = setTimeout(finish, waitMs);
            if (typeof timer.unref === 'function') timer.unref();
            Promise.resolve(pending).then(finish, finish);
        });
    }

    function invalidate() {
        if (scanState) scanState.checkedAt = 0;
        broadcast();
    }
    function kickVersionScan(manager, force = false) {
        const ttl = Number(state.config.updateCheckTtlSeconds);
        if (!scanState || !(ttl > 0) || !manager || typeof manager.listBundles !== 'function' || typeof manager.listVersions !== 'function') return;
        if (force) scanState.checkedAt = 0;
        if (scanState.pending) return;
        if (scanState.scan && scanState.checkedAt) return;
        scanState.pending = (async () => {
            try {
                const pluginMarket = typeof getPluginMarket === 'function' ? getPluginMarket() : undefined;
                const scan = await scanUpdates(manager, {
                    pluginMarket,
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
    let recoveryInflight = null;
    function recoveryDecisions(checks, env) {
        try {
            const bundles = Array.isArray(checks.inventory) ? checks.inventory : [];
            const snapshot = collectAupdateSnapshot({ env, home: resolveHomeDir(env), bundles, capturedAt: new Date().toISOString() });
            return findRecoveryDecisions({ records: Array.isArray(snapshot.records) ? snapshot.records : [], runtime: checks.runtime || null, bundles, env, now: new Date(), windowHours: Number(state.config.recoveryWindowHours) || 24 });
        } catch { return []; }
    }
    function recoveryPayload(checks, env) {
        const enabled = state.config.recoveryEnabled !== false;
        const decisions = enabled ? recoveryDecisions(checks, env) : [];
        const installed = new Map();
        for (const bundle of Array.isArray(checks.inventory) ? checks.inventory : []) {
            if (bundle && typeof bundle.name === 'string' && bundle.name !== '') installed.set(bundle.name, typeof bundle.version === 'string' ? bundle.version : null);
        }
        const allRecords = readRecoveryRecords(env).slice(-10);
        const records = allRecords.filter((record) => {
            if (!record || typeof record !== 'object') return false;
            if (record.action === 'dismissed' || record.dismissed === true) return false;
            const current = installed.has(record.name) ? installed.get(record.name) : undefined;
            return record.ok === true ? current === record.from : current === record.to;
        });
        return { schema: 'dsh-security-officer/recovery@1', enabled, autoApprove: state.config.recoveryAutoApprove === true, windowHours: Number(state.config.recoveryWindowHours) || 24, decisions, ...summarizeRecovery(records), records };
    }
    function kickRecovery(manager, decisions) {
        if (state.config.recoveryEnabled === false || state.config.recoveryAutoApprove !== true) return;
        if (!manager || !Array.isArray(decisions) || decisions.length === 0 || recoveryInflight) return;
        const env = resolveEnv();
        recoveryInflight = (async () => {
            try {
                for (const decision of decisions) {
                    const entry = await recoverUpdate({ pluginManager: manager, target: decision, now: new Date(), runtimeProvider });
                    recordRecovery(entry, env);
                }
            } catch { /* recovery must never break the overview */ }
            finally { recoveryInflight = null; broadcast(); }
        })();
    }
    async function overview() {
        const manager = getPluginManager();
        // Version lookup is remote and slow; never block the cached/local overview on it.
        kickVersionScan(manager);
        const checks = await unifiedChecks({ pluginManager: manager, config: state.config, env: resolveEnv(), runtimeProvider, updateScan: scanState ? scanState.scan : undefined, serviceProbe });
        const capturedAt = new Date().toISOString();
        const actions = buildDashboardActions({ manager, capturedAt, checks, config: state.config });
        const issues = mergeIssues(checks.issues);
        const env = resolveEnv();
        const updateAgents = await collectUpdateAgents({
            selected: state.config.updateAgent,
            pluginManager: manager,
            pluginMarket: typeof getPluginMarket === 'function' ? getPluginMarket() : undefined,
            env,
            home: resolveHomeDir(env),
            hostScan: scanState ? scanState.scan : null,
            hostScanPending: Boolean(scanState && scanState.pending),
            bundles: Array.isArray(checks.inventory) ? checks.inventory : [],
            capturedAt,
        });
        const recovery = recoveryPayload(checks, env);
        kickRecovery(manager, recovery.decisions);
        return {
            ok: checks.ok,
            schema: 'dsh-security-officer/overview@1',
            capturedAt,
            checks,
            config: describeFields(state),
            recovery,
            updateAgents,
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
    async function perform(action, params = {}) {
        // Do not wait for the background overview version scan: runSecurityUpdate performs its own
        // fresh scan and a slow registry lookup here would delay the update preview dialog.
        const options = {};
        if (params && typeof params === 'object') {
            if (params.preview !== undefined) {
                if (typeof params.preview !== 'boolean') {
                    const message = 'preview must be a boolean';
                    return { ok: false, schema: 'dsh-security-officer/security-update@1', action, capturedAt: new Date().toISOString(), error: message, issues: [officerErrorIssue(message, { code: 'E_INVALID_UPDATE_PREVIEW', severity: 'warn', facts: { action: String(action) } })] };
                }
                if (params.preview === true) options.preview = true;
            }
            if (params.selected !== undefined) {
                if (!Array.isArray(params.selected) || params.selected.some((item) => typeof item !== 'string')) {
                    const message = 'selected updates must be an array of plugin names';
                    return { ok: false, schema: 'dsh-security-officer/security-update@1', action, capturedAt: new Date().toISOString(), error: message, issues: [officerErrorIssue(message, { code: 'E_INVALID_UPDATE_SELECTION', severity: 'warn', facts: { action: String(action) } })] };
                }
                options.selected = params.selected.slice();
            }
        }
        const cachedScan = scanState && scanState.scan && scanState.scan.ok === true ? scanState.scan : null;
        let presetScan = null;
        if (action === 'full' && options.preview === true && cachedScan) {
            presetScan = cachedScan;
            kickVersionScan(getPluginManager(), true);
        } else if (params && params.cached === true && (action === 'full' || action === 'update') && cachedScan) {
            presetScan = cachedScan;
        }
        const result = await runSecurityUpdate({ action, pluginManager: getPluginManager(), pluginMarket: typeof getPluginMarket === 'function' ? getPluginMarket() : undefined, config: state.config, env: resolveEnv(), runtimeProvider, scanState, serviceProbe, ...options, ...(presetScan ? { scan: presetScan } : {}) });
        if ((action === 'scan' || action === 'update' || action === 'full') && result.preview !== true) {
            lastUpdate = {
                action,
                capturedAt: result.capturedAt,
                ok: result.ok === true,
                error: result.error ?? null,
                preview: false,
                scanSummary: result.scan && result.scan.summary ? result.scan.summary : null,
                updateSummary: result.updates && result.updates.summary ? result.updates.summary : null,
                updates: result.updates && Array.isArray(result.updates.updates) ? result.updates.updates : [],
                mechanisms: Array.isArray(result.mechanisms) ? result.mechanisms : [],
            };
        }
        broadcast();
        return result;
    }
    async function backfill(params = {}) {
        const manager = getPluginManager();
        const checks = await unifiedChecks({ pluginManager: manager, config: state.config, env: resolveEnv(), runtimeProvider, updateScan: scanState ? scanState.scan : undefined, serviceProbe });
        const managerReady = Boolean(manager && typeof manager.listBundles === 'function');
        const evaluated = evaluateBackfill({ checks, config: state.config, managerReady, capturedAt: checks.capturedAt });
        const plan = evaluated.plan;
        const base = { schema: plan.schema, capturedAt: plan.capturedAt, enabled: plan.enabled, providerReady: plan.providerReady, maxTargets: plan.maxTargets, totalGaps: plan.totalGaps, targets: plan.targets, commands: plan.commands };
        if (evaluated.availability !== 'ready') {
            return { ok: false, ...base, mode: 'fallback', message: { zh: '当前无法生成补全命令。', en: 'Backfill commands are not available right now.' }, issues: evaluated.issues };
        }
        const sessionId = params && typeof params.sessionId === 'string' && params.sessionId.trim() !== '' ? params.sessionId.trim() : '';
        if (!sessionId) {
            return { ok: true, ...base, mode: 'fallback', message: { zh: '已生成 ' + plan.targets.length + ' 条 /score 补全命令（共 ' + plan.totalGaps + ' 个缺口目标）。请在命令通道中逐条运行。', en: 'Generated ' + plan.targets.length + ' /score backfill command(s) for ' + plan.totalGaps + ' gap target(s). Run them in the command channel.' }, issues: [] };
        }
        const issueFor = (code, message, title, summary, nextSteps = []) => officerErrorIssue(message, { code, severity: 'warn', capturedAt: plan.capturedAt, user: { title, summary, nextSteps } });
        const agents = typeof getAgents === 'function' ? getAgents() : undefined;
        const agent = agents && typeof agents.get === 'function' ? agents.get(sessionId) : undefined;
        if (!agent) {
            const failure = { zh: '找不到该会话的活跃代理，未发送命令。', en: 'No live agent was found for this session; no command was sent.' };
            return { ok: false, ...base, mode: 'command', message: failure, issues: [issueFor('E_BACKFILL_SESSION_UNAVAILABLE', MESSAGES.backfillSessionUnavailable, { zh: '会话不可用', en: 'Session unavailable' }, failure, [{ zh: '请刷新页面或从会话视图重试。', en: 'Refresh the page or retry from the conversation view.' }])] };
        }
        const commands = typeof getCommands === 'function' ? getCommands() : undefined;
        if (!commands || typeof commands.execute !== 'function') {
            const failure = { zh: '宿主命令通道不可用，未发送命令。', en: 'The host command channel is unavailable; no command was sent.' };
            return { ok: false, ...base, mode: 'command', message: failure, issues: [issueFor('E_BACKFILL_COMMAND_UNAVAILABLE', MESSAGES.backfillCommandUnavailable, { zh: '命令通道不可用', en: 'Command channel unavailable' }, failure)] };
        }
        if (typeof commands.find === 'function' && commands.find(agent, 'score') === undefined) {
            const failure = { zh: '当前会话未注册 score 命令，未发送命令。', en: 'The score command is not registered for this session; no command was sent.' };
            return { ok: false, ...base, mode: 'command', message: failure, issues: [issueFor('E_BACKFILL_COMMAND_MISSING', MESSAGES.backfillCommandMissing, { zh: '缺少 score 命令', en: 'Score command missing' }, failure)] };
        }
        const line = '/score ' + plan.targets.map((target) => target.repo).join(' ');
        try {
            const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(15000) : undefined;
            const execution = await commands.execute(agent, line, [], signal);
            const result = execution && execution.result ? execution.result : null;
            if (!result || result.kind !== 'success') {
                const detail = result && typeof result.text === 'string' ? result.text : 'no result';
                const text = render(MESSAGES.backfillSendFailed, { detail: String(detail).slice(0, 400) });
                return { ok: false, ...base, mode: 'command', command: line, execution: execution ? { commandId: execution.commandId, result } : null, message: { zh: text, en: text }, issues: [issueFor('E_BACKFILL_SEND_FAILED', text, { zh: '命令发送失败', en: 'Command send failed' }, { zh: text, en: text })] };
            }
            return { ok: true, ...base, mode: 'command', command: line, execution: { commandId: execution.commandId, result }, message: { zh: '已通过命令通道提交：' + line + '，后台评分已启动。', en: 'Submitted through the command channel: ' + line + '; background scoring started.' }, issues: [] };
        } catch (error) {
            const detail = error && error.message ? error.message : String(error);
            const text = render(MESSAGES.backfillSendFailed, { detail: String(detail).slice(0, 400) });
            return { ok: false, ...base, mode: 'command', command: line, message: { zh: text, en: text }, issues: [issueFor('E_BACKFILL_SEND_FAILED', text, { zh: '命令发送失败', en: 'Command send failed' }, { zh: text, en: text })] };
        }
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
    async function exemptInstall(params = {}) {
        const manager = getPluginManager();
        const name = params && typeof params.name === 'string' ? params.name.trim() : '';
        const fail = (message, code, facts, user) => ({ ok: false, error: message, issues: [officerErrorIssue(message, { code, severity: 'warn', facts: facts || {}, user })] });
        if (!manager || typeof manager.listBundles !== 'function' || typeof manager.setVersionExemption !== 'function') {
            return fail(MESSAGES.pluginManagerUnavailable, 'E_HOST_PLUGIN_MANAGER_UNAVAILABLE');
        }
        if (name === '') return fail('missing plugin name', 'E_EXEMPTION_INVALID_TARGET');
        let bundles;
        try { bundles = await manager.listBundles(); }
        catch (error) { return fail('host listBundles failed: ' + String(error && error.message ? error.message : error), 'E_HOST_LIST_BUNDLES_FAILED', { name }); }
        const bundle = (Array.isArray(bundles) ? bundles : []).find((item) => item && item.name === name);
        if (!bundle || bundle.installed !== true) {
            return fail('plugin ' + name + ' is not installed', 'E_EXEMPTION_NOT_APPLICABLE', { name }, { title: { zh: '版本豁免不适用', en: 'Exemption not applicable' }, summary: { zh: '插件 ' + name + ' 未安装，不能授予版本豁免。', en: 'Plugin ' + name + ' is not installed, so a version exemption cannot be granted.' }, nextSteps: [] });
        }
        const error = bundle.error;
        if (!error || error.code !== 'incompatible-version') {
            return fail('plugin ' + name + ' has no incompatible-version error', 'E_EXEMPTION_NOT_APPLICABLE', { name }, { title: { zh: '版本豁免不适用', en: 'Exemption not applicable' }, summary: { zh: '插件 ' + name + ' 当前没有被宿主的版本检查拒绝。', en: 'Plugin ' + name + ' is not currently rejected by the host version check.' }, nextSteps: [] });
        }
        const incompatible = Array.isArray(error.incompatible) && error.incompatible.length > 0 ? error.incompatible[0] : null;
        const version = incompatible && incompatible.version ? String(incompatible.version) : (bundle.version ? String(bundle.version) : '');
        const runtimeVersion = incompatible && incompatible.runtimeVersion ? String(incompatible.runtimeVersion) : '';
        if (version === '' || runtimeVersion === '') {
            return fail('host error does not identify an exact plugin version and runtime version', 'E_EXEMPTION_INVALID_TARGET', { name });
        }
        const target = name + '@' + version;
        let raw;
        try { raw = await manager.setVersionExemption(target, runtimeVersion, true, true); }
        catch (error) { return fail(String(error && error.message ? error.message : error), 'E_EXEMPTION_FAILED', { name, target }); }
        const result = raw && raw.result ? raw.result : raw;
        const application = result && typeof result.application === 'string' ? result.application : 'failed';
        const changed = Boolean(result && result.changed === true);
        const applied = changed && (application === 'applied' || application === 'restart-required' || application === 'overridden');
        if (!applied) {
            const detail = result && result.error ? JSON.stringify(result.error) : 'exemption was not applied';
            return { ok: false, error: detail, application, changed, result: jsonSafe(result), issues: [officerErrorIssue(detail, { code: 'E_EXEMPTION_FAILED', severity: 'warn', facts: { name, target, runtimeVersion, application } })] };
        }
        if (scanState) scanState.checkedAt = 0;
        broadcast();
        return { ok: true, name, version, runtimeVersion, target, application, changed, result: jsonSafe(result), issues: [] };
    }
    async function ackUpdateFailure(failureId) {
        const id = typeof failureId === 'string' ? failureId.trim() : '';
        if (id === '') {
            const message = 'failureId is required';
            return { ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_INVALID_UPDATE_FAILURE_ID', severity: 'warn' })] };
        }
        let removed = null;
        try { removed = ackUpdateFailureRecord(id, resolveEnv()); } catch (error) {
            const message = 'failed to acknowledge update failure: ' + String(error && error.message ? error.message : error);
            return { ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_UPDATE_FAILURE_ACK_FAILED', severity: 'warn' })] };
        }
        if (!removed) {
            const message = 'update failure not found: ' + id;
            return { ok: false, status: 404, error: message, issues: [officerErrorIssue(message, { code: 'E_UPDATE_FAILURE_NOT_FOUND', severity: 'warn', facts: { failureId: id } })] };
        }
        broadcast();
        return { ok: true, failureId: id, removed };
    }
    function dismissRecoveryNow(name) {
        const targetName = typeof name === 'string' ? name.trim() : '';
        const env = resolveEnv();
        const snapshot = collectAupdateSnapshot({ env, home: resolveHomeDir(env), bundles: [], capturedAt: new Date().toISOString() });
        const record = (Array.isArray(snapshot.records) ? snapshot.records : []).find((item) => item && item.name === targetName && item.status !== 'rolled-back' && typeof item.from === 'string' && item.from !== '');
        if (!record) {
            const message = 'no automatic update record to dismiss for ' + String(name);
            return { ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_RECOVERY_NO_RECORD', severity: 'warn', facts: { name: String(name) } })] };
        }
        dismissRecovery({ key: record.name + '@' + String(record.to || '') + '@' + String(record.at || ''), name: record.name, from: record.from, to: record.to || '' }, env);
        broadcast();
        return { ok: true, name: record.name, issues: [] };
    }
    async function recoverNow(name) {
        const targetName = typeof name === 'string' ? name.trim() : '';
        const env = resolveEnv();
        const manager = getPluginManager();
        const snapshot = collectAupdateSnapshot({ env, home: resolveHomeDir(env), bundles: [], capturedAt: new Date().toISOString() });
        const record = (Array.isArray(snapshot.records) ? snapshot.records : []).find((item) => item && item.name === targetName && item.status !== 'rolled-back' && typeof item.from === 'string' && item.from !== '');
        if (!record) {
            const message = 'no automatic update record to roll back for ' + String(name);
            return { ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_RECOVERY_NO_RECORD', severity: 'warn', facts: { name: String(name) } })] };
        }
        const target = { key: record.name + '@' + String(record.to || '') + '@' + String(record.at || ''), name: record.name, from: record.from, to: record.to || '', at: record.at || null, reason: 'manual-recovery' };
        const entry = await recoverUpdate({ pluginManager: manager, target, now: new Date(), runtimeProvider });
        recordRecovery(entry, env);
        broadcast();
        return { ok: entry.ok === true, entry, issues: entry.issues };
    }
    async function notices() {
        const manager = getPluginManager();
        const env = resolveEnv();
        const checks = await unifiedChecks({ pluginManager: manager, config: state.config, env, runtimeProvider, updateScan: scanState ? scanState.scan : undefined, serviceProbe });
        kickRecovery(manager, recoveryPayload(checks, env).decisions);
        const remindRaw = Number(state.config.recoveryRemindMinutes);
        const remindMinutes = Number.isFinite(remindRaw) ? remindRaw : 30;
        return evaluateNotices({ checks, scan: scanState ? scanState.scan : null, env, remindMinutes });
    }
    function ackNotice(id) {
        const remindRaw = Number(state.config.recoveryRemindMinutes);
        const remindMinutes = Number.isFinite(remindRaw) ? remindRaw : 30;
        const result = ackNoticeRecord(id, resolveEnv(), { remindMinutes });
        if (result && result.ok === true) broadcast();
        return result;
    }
    function setConfig(key, value) {
        const name = typeof key === 'string' ? key.trim() : '';
        if (name === '') return { ok: false, error: 'config key is required', issues: [officerErrorIssue('config key is required', { code: 'E_CONFIG_KEY_REQUIRED', severity: 'warn' })] };
        const outcome = state.set(name, value);
        if (!outcome || outcome.ok !== true) {
            const message = outcome && outcome.error ? outcome.error : 'config was not saved';
            return { ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_CONFIG_WRITE_REJECTED', severity: 'warn', facts: { key: name } })] };
        }
        broadcast();
        return { ok: true, key: name, value: outcome.value, source: outcome.source || null, fields: describeFields(state), issues: [] };
    }
    async function selectUpdateAgent(agentId) {
        const id = typeof agentId === 'string' ? agentId.trim() : '';
        if (!isUpdateAgentId(id)) {
            const message = 'unknown update agent: ' + String(agentId);
            return { ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_UPDATE_AGENT_UNKNOWN', severity: 'warn', facts: { agentId: String(agentId), known: UPDATE_AGENT_IDS.join(',') } })] };
        }
        const outcome = state.set('updateAgent', id);
        if (!outcome || outcome.ok !== true) {
            const message = outcome && outcome.error ? outcome.error : 'update agent was not saved';
            return { ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_UPDATE_AGENT_WRITE_FAILED', severity: 'warn', facts: { agentId: id } })] };
        }
        broadcast();
        return { ok: true, agentId: id, source: outcome.source || null, issues: [] };
    }
    return { refreshSentinelForPanel, waitForPanelSentinel, overview, readModel, perform, backfill, releaseNotes, changelog, patchAction, exemptInstall, ackUpdateFailure, selectUpdateAgent, notices, ackNotice, setConfig, recoverNow, dismissRecoveryNow, attachEventClient, closeEventClients, invalidate, broadcast };
}

export function mountRoutes(webServer, actions) {
    const disposers = [];
    registerExactRoute(webServer, disposers, '/security-officer/api/overview', async (request, response) => {
        try {
            const url = new URL(request.url || '/security-officer/api/overview', 'http://localhost');
            if (url.searchParams.get('panel') === 'open') {
                if (typeof actions.waitForPanelSentinel === 'function') await actions.waitForPanelSentinel();
                else await actions.refreshSentinelForPanel?.();
            }
        } catch { /* best effort */ }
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
        if (body.preview !== undefined && typeof body.preview !== 'boolean') {
            const message = 'preview must be a boolean';
            sendJson(response, 400, { ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_INVALID_UPDATE_PREVIEW', facts: { action: String(action) } })] });
            return;
        }
        if (body.selected !== undefined && (!Array.isArray(body.selected) || body.selected.some((item) => typeof item !== 'string'))) {
            const message = 'selected updates must be an array of plugin names';
            sendJson(response, 400, { ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_INVALID_UPDATE_SELECTION', facts: { action: String(action) } })] });
            return;
        }
        try { sendJson(response, 200, await actions.perform(action, { preview: body.preview === true, ...(body.selected !== undefined ? { selected: body.selected } : {}) })); }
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
    registerExactRoute(webServer, disposers, '/security-officer/api/notices', async (request, response) => {
        if (request.method !== 'GET') {
            response.writeHead(405, { allow: 'GET' });
            response.end();
            return;
        }
        if (rejectCrossOrigin(request, response)) return;
        try { sendJson(response, 200, { ok: true, ...(await actions.notices()) }); }
        catch (error) {
            sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error), issues: [issueFromError(error, { code: 'E_NOTICES_FAILED', source: 'security-officer' })] });
        }
    });
    registerExactRoute(webServer, disposers, '/security-officer/api/notices/ack', async (request, response) => {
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
        try {
            const result = body && typeof body.id === 'string' ? actions.ackNotice(body.id) : { ok: false, error: 'notice id is required' };
            if (!result || result.ok !== true) {
                const message = result && result.error ? result.error : 'notice was not acknowledged';
                sendJson(response, 400, { ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_NOTICE_ACK_FAILED', severity: 'warn' })] });
                return;
            }
            sendJson(response, 200, { ok: true });
        } catch (error) {
            const message = String(error && error.message ? error.message : error);
            sendJson(response, 500, { ok: false, error: message, issues: [issueFromError(error, { code: 'E_NOTICE_ACK_FAILED', source: 'security-officer' })] });
        }
    });
    registerExactRoute(webServer, disposers, '/security-officer/api/config', async (request, response) => {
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
        try {
            const result = actions.setConfig(body && typeof body.key === 'string' ? body.key : '', body ? body.value : undefined);
            sendJson(response, result && result.ok === true ? 200 : 400, result);
        } catch (error) {
            const message = String(error && error.message ? error.message : error);
            sendJson(response, 500, { ok: false, error: message, issues: [issueFromError(error, { code: 'E_CONFIG_SAVE_FAILED', source: 'security-officer' })] });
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
        const exemptionActions = ['exempt-install'];
        const updateAgentActions = [UPDATE_AGENT_EVENTS.select, UPDATE_AGENT_EVENTS.refresh];
        const recoveryActions = ['recover', 'recover-dismiss'];
        if (!['refresh', 'scan', 'check', 'full', 'backfill', ...patchActions, ...exemptionActions, ...updateAgentActions, ...recoveryActions].includes(actionId)) {
            const message = 'unknown action: ' + String(actionId);
            sendJson(response, 400, { ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_UNKNOWN_ACTION', facts: { actionId: String(actionId) } })] });
            return;
        }
        try {
            if (actionId === 'refresh') {
                sendJson(response, 200, createActionResult({ ok: true, actionId, status: 'completed', refresh: true, summary: null, issues: [] }));
                return;
            }
            if (actionId === 'backfill') {
                const params = body.params && typeof body.params === 'object' && !Array.isArray(body.params) ? body.params : {};
                const result = await actions.backfill(params);
                const ok = Boolean(result && result.ok === true);
                const summary = {
                    kind: 'backfill',
                    mode: result && typeof result.mode === 'string' ? result.mode : 'fallback',
                    count: Array.isArray(result.targets) ? result.targets.length : 0,
                    totalGaps: Number(result.totalGaps) || 0,
                    targets: Array.isArray(result.targets) ? result.targets : [],
                    commands: Array.isArray(result.commands) ? result.commands : [],
                    command: result && typeof result.command === 'string' ? result.command : null,
                    message: result.message || null,
                };
                sendJson(response, 200, createActionResult({ ok, actionId, status: ok ? 'completed' : 'failed', refresh: true, summary, issues: Array.isArray(result.issues) ? result.issues : [], data: result }));
                return;
            }
            if (actionId === 'recover-dismiss') {
                const params = body.params && typeof body.params === 'object' && !Array.isArray(body.params) ? body.params : {};
                const result = actions.dismissRecoveryNow(typeof params.name === 'string' ? params.name : '');
                const ok = Boolean(result && result.ok === true);
                sendJson(response, 200, createActionResult({ ok, actionId, status: ok ? 'completed' : 'failed', refresh: true, summary: { kind: 'recovery-dismiss', name: result && typeof result.name === 'string' ? result.name : null }, issues: Array.isArray(result && result.issues) ? result.issues : [], data: result }));
                return;
            }
            if (actionId === 'recover') {
                const params = body.params && typeof body.params === 'object' && !Array.isArray(body.params) ? body.params : {};
                const result = await actions.recoverNow(typeof params.name === 'string' ? params.name : '');
                const ok = Boolean(result && result.ok === true);
                sendJson(response, 200, createActionResult({ ok, actionId, status: ok ? 'completed' : 'failed', refresh: true, summary: { kind: 'recovery', name: result && result.entry ? result.entry.name : null, from: result && result.entry ? result.entry.from : null, to: result && result.entry ? result.entry.to : null }, issues: Array.isArray(result && result.issues) ? result.issues : [], data: result }));
                return;
            }
            if (actionId === UPDATE_AGENT_EVENTS.select) {
                const params = body.params && typeof body.params === 'object' && !Array.isArray(body.params) ? body.params : {};
                const result = await actions.selectUpdateAgent(typeof params.agentId === 'string' ? params.agentId : '');
                const ok = Boolean(result && result.ok === true);
                sendJson(response, 200, createActionResult({ ok, actionId, status: ok ? 'completed' : 'failed', refresh: true, summary: { kind: 'update-agent', agentId: result && typeof result.agentId === 'string' ? result.agentId : null }, issues: Array.isArray(result && result.issues) ? result.issues : [], data: result }));
                return;
            }
            if (actionId === UPDATE_AGENT_EVENTS.refresh) {
                actions.invalidate();
                sendJson(response, 200, createActionResult({ ok: true, actionId, status: 'completed', refresh: true, summary: { kind: 'update-agent', refreshed: true }, issues: [] }));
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
            if (exemptionActions.includes(actionId)) {
                const params = body.params && typeof body.params === 'object' && !Array.isArray(body.params) ? body.params : {};
                const result = await actions.exemptInstall(params);
                const ok = Boolean(result && result.ok === true);
                const summary = {
                    kind: 'exemption',
                    name: result && typeof result.name === 'string' ? result.name : (typeof params.name === 'string' ? params.name : null),
                    version: result && typeof result.version === 'string' ? result.version : null,
                    runtimeVersion: result && typeof result.runtimeVersion === 'string' ? result.runtimeVersion : null,
                    application: result && typeof result.application === 'string' ? result.application : null,
                };
                sendJson(response, 200, createActionResult({ ok, actionId, status: ok ? 'completed' : 'failed', refresh: true, summary, issues: Array.isArray(result && result.issues) ? result.issues : [], data: result }));
                return;
            }
            const params = body.params && typeof body.params === 'object' && !Array.isArray(body.params) ? body.params : {};
            const result = await actions.perform(actionId, params);
            const summary = { scan: result.scan && result.scan.summary ? result.scan.summary : null, updates: result.updates && result.updates.summary ? result.updates.summary : null, preview: result.preview === true, mechanisms: Array.isArray(result.mechanisms) ? result.mechanisms : [] };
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
    registerExactRoute(webServer, disposers, '/security-officer/api/update-failures/ack', async (request, response) => {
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
        const failureId = body && typeof body.failureId === 'string' ? body.failureId.trim() : '';
        if (failureId === '') {
            const message = 'failureId is required';
            sendJson(response, 400, { ok: false, error: message, issues: [officerErrorIssue(message, { code: 'E_INVALID_UPDATE_FAILURE_ID', severity: 'warn' })] });
            return;
        }
        try {
            const result = await actions.ackUpdateFailure(failureId);
            if (!result || result.ok !== true) {
                sendJson(response, result && result.status === 404 ? 404 : 400, { ok: false, error: result && result.error ? result.error : 'update failure was not acknowledged', issues: Array.isArray(result && result.issues) ? result.issues : [officerErrorIssue('update failure was not acknowledged', { code: 'E_UPDATE_FAILURE_ACK_FAILED', severity: 'warn', facts: { failureId } })] });
                return;
            }
            sendJson(response, 200, { ok: true });
        } catch (error) {
            const message = String(error && error.message ? error.message : error);
            sendJson(response, 500, { ok: false, error: message, issues: [issueFromError(error, { code: 'E_UPDATE_FAILURE_ACK_FAILED', source: 'security-officer' })] });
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
