import fs from 'node:fs';
import path from 'node:path';
import { collectAdapters, ADAPTERS } from './adapters/index.js';
import * as budgetWatchAdapter from './adapters/budget-watch.js';
import { listSchemes, previewScheme, applyScheme } from './schemes.js';
import { homeDir, DEFAULTS, profileDir } from './config.js';
import { loadPriceCatalog, matchModel, estimateCostFromMatch } from './pricing.js';
import { runProbe } from './probe.js';
import { resolveProviderAlias } from './funding.js';
import { listActionsForCliItem, executeIntegrationAction, checkBudgetWatchGrantCompatibility } from './compatibility.js';
import { syncOnce, syncSnapshot, ensureSyncLedger } from './sync.js';
import { runPriceAssist, priceAssistSnapshot, buildPriceAssistSection, ensurePriceAssistLedger } from './price_assist.mjs';
import {
    sendJson, sendJsonError, rejectCrossOrigin, readJsonBody, registerExactRoute,
    createSection, createOfficerReadModel, createDiagnosticIssue, createActionDescriptor,
    readOfficerChangelogFile, normalizeAdapterDescriptor,
    collectOfficerPatches, createOfficerPatchesSection,
    normalizeOfficerPatch, serializeOfficerPatch, hashPatchText,
    saveOfficerPatch, enableOfficerPatch, disableOfficerPatch, rollbackOfficerPatch,
} from './lib/officer-kit/index.js';
import { ISSUE_MESSAGES } from './messages.js';

function readLedgerCny(env, cnyPerUsd) {
    try {
        const home = env && typeof env.DSH_HOME === 'string' && env.DSH_HOME ? env.DSH_HOME : (env && typeof env._home === 'string' ? env._home : '');
        if (!home) return null;
        const parsed = JSON.parse(fs.readFileSync(path.join(home, 'storages', 'cost-meter', 'ledger.json'), 'utf8'));
        const d = new Date(); const p = (n) => String(n).padStart(2, '0');
        const today = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
        const row = parsed && parsed.days && parsed.days[today];
        if (!row) return 0;
        const cost = Number(row.cost);
        if (!Number.isFinite(cost)) return null;
        return cost * (Number(cnyPerUsd) || 7.2);
    } catch { return null; }
}
function localDateKey(value = new Date()) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return date.getFullYear() + '-' + p(date.getMonth() + 1) + '-' + p(date.getDate());
}
function probeHistoryFile(env) {
    const home = env && typeof env.DSH_HOME === 'string' && env.DSH_HOME ? env.DSH_HOME : (env && typeof env._home === 'string' ? env._home : '');
    return home ? path.join(home, 'budget-officer', 'probe-history.json') : '';
}
function readProbeHistoryFile(env) {
    try {
        const file = probeHistoryFile(env);
        if (!file) return [];
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item === 'object') : [];
    } catch { return []; }
}
function writeProbeHistoryFile(env, list) {
    try {
        const file = probeHistoryFile(env);
        if (!file) return;
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const temp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
        fs.writeFileSync(temp, JSON.stringify(list), 'utf8');
        fs.renameSync(temp, file);
    } catch { /* history persistence is best effort */ }
}

function flattenBudgetRecords(list, out = []) {
    for (const record of Array.isArray(list) ? list : []) {
        if (!record || typeof record !== 'object') continue;
        out.push(record);
        if (Array.isArray(record.children) && record.children.length > 0) flattenBudgetRecords(record.children, out);
    }
    return out;
}

async function attachSessionTitles(budgetWatch, sessionQuery) {
    const records = flattenBudgetRecords(budgetWatch && Array.isArray(budgetWatch.records) ? budgetWatch.records : []);
    const diag = { attempted: records.length, requested: 0, fulfilled: 0, rejected: 0, titles: 0, firstError: null, sample: [] };
    if (records.length === 0 || !sessionQuery || typeof sessionQuery.readTitleSnapshots !== 'function') return diag;
    const variants = new Map();
    for (const record of records) {
        const id = String(record.sessionId || '');
        if (!id) continue;
        variants.set(id, id.startsWith('session-') ? [id, id.slice(8)] : [id, 'session-' + id]);
    }
    const ids = [];
    for (const list of variants.values()) for (const id of list) if (!ids.includes(id)) ids.push(id);
    if (ids.length === 0) return diag;
    diag.requested = ids.length;
    let results;
    try { results = await sessionQuery.readTitleSnapshots(ids); }
    catch (error) { diag.firstError = String(error && error.message ? error.message : error); return diag; }
    if (!Array.isArray(results)) { diag.firstError = 'results not array'; return diag; }
    const titles = new Map();
    results.forEach((result, index) => {
        const id = result && typeof result.sessionId === 'string' ? result.sessionId : ids[index];
        if (result && result.status === 'fulfilled') diag.fulfilled += 1;
        else { diag.rejected += 1; if (!diag.firstError && result && result.reason) diag.firstError = String(result.reason.message || result.reason); }
        if (result && result.status === 'fulfilled' && result.value) {
            const rawTitle = result.value.title;
            const titleText = typeof rawTitle === 'string' ? rawTitle : (rawTitle && typeof rawTitle.title === 'string' ? rawTitle.title : '');
            if (titleText) titles.set(id, titleText);
        }
    });
    diag.titles = titles.size;
    diag.sample = [...titles.entries()].slice(0, 3);
    for (const record of records) {
        const list = variants.get(String(record.sessionId || '')) || [];
        for (const candidate of list) {
            if (titles.has(candidate)) { record.title = titles.get(candidate); break; }
        }
    }
    return diag;
}

const PATCH_DIR_NAME = 'budget-officer';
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
    if (status === 'enabled' || status === 'degraded') controls.push({ id: 'patch-disable', label: { ...PATCH_CONTROL_LABELS.disable }, params: { id }, tone: 'default' });
    else if (status === 'disabled') controls.push({ id: 'patch-enable', label: { ...PATCH_CONTROL_LABELS.enable }, params: { id, sha256: record.sha256 || null }, tone: 'primary' });
    if (record.canRollback === true && (status === 'enabled' || status === 'degraded' || status === 'disabled' || status === 'quarantined')) controls.push({ id: 'patch-rollback', label: { ...PATCH_CONTROL_LABELS.rollback }, params: { id }, tone: 'danger' });
    return controls;
}
function collectBudgetPatches({ env, state, serviceProbe, observedAt }) {
    const raw = collectOfficerPatches({
        officerId: OFFICER_ID, dirName: PATCH_DIR_NAME, env, profileDir: profileDir(env) || '',
        patchesEnabled: state.config.patchesEnabled === true,
        existingAdapters: ADAPTERS.map((adapter) => adapter.id), serviceProbe, now: new Date(),
    });
    const patches = (Array.isArray(raw.patches) ? raw.patches : []).map((record) => ({
        ...record, origin: record && record.origin ? record.origin : 'patch',
        maturity: record && record.maturity ? record.maturity : 'experimental', controls: buildPatchControls(record),
    }));
    const collection = { ...raw, patches };
    return { collection, section: createOfficerPatchesSection(collection, { observedAt }) };
}

export function describeControllers(adapters = [], data = {}) {
    const list = Array.isArray(adapters) ? adapters : [];
    const find = (id) => list.find((adapter) => adapter && adapter.id === id) || null;
    const hard = find('dsh-budget-guard'); const soft = find('budget-watch');
    const active = (adapter) => Boolean(adapter && adapter.installed === true && adapter.enabled !== false && ['compatible', 'degraded'].includes(String(adapter.compatibility || '')));
    const hardActive = active(hard); const softActive = active(soft);
    const overlap = hardActive && softActive;
    return {
        schema: 'dsh-budget-officer/controllers@1',
        overlap,
        recommendation: 'hard cap: dsh-budget-guard-plugin; soft/advisory + pass-through + reverse-link: budget-watch',
        singleMaster: overlap ? 'both per-session budget controllers are active; keep the auto hard blocker on dsh-budget-guard-plugin and keep budget-watch advisory/pass-through, and ensure only one auto-blocker' : 'no per-session controller overlap',
        controllers: {
            'dsh-budget-guard': { role: 'hard-cap', dimension: 'amount+token', installed: Boolean(hard && hard.installed), enabled: Boolean(hard && hard.enabled), active: hardActive, compatibility: hard ? hard.compatibility : 'missing', shadowCost: Number(data && data.budgetGuard && data.budgetGuard.summary ? data.budgetGuard.summary.totalShadowCost : 0) || 0, notes: 'auto-cancel/pre-step reject with shadowCost protection; read-only adapter' },
            'budget-watch': { role: 'advisory+pass-through+reverse-link', dimension: 'weightedTokens', installed: Boolean(soft && soft.installed), enabled: Boolean(soft && soft.enabled), active: softActive, compatibility: soft ? soft.compatibility : 'missing', notes: 'warn-only ledger; local plugin consumes budget-officer read model' },
        },
    };
}
function controllerOverlapIssue(controllers) {
    if (!controllers || controllers.overlap !== true) return null;
    return createDiagnosticIssue({
        code: 'E_CONTROLLER_OVERLAP', severity: 'info', layer: 'officer', source: OFFICER_ID,
        user: { title: { zh: '预算控制器重叠提示', en: 'Budget controller overlap notice' }, summary: { zh: 'dsh-budget-guard-plugin 与 budget-watch 同时启用：前者做会话级硬上限，后者保持告警、透传与反向联动；同一会话只保留一个自动阻断源。', en: 'dsh-budget-guard-plugin and budget-watch are both active: keep the session hard cap on the former and advisory/pass-through/reverse-link on the latter; keep only one auto-blocker per session.' }, nextSteps: [] },
        developer: { observed: controllers.singleMaster },
        llm: { summary: 'per-session controllers overlap: ' + controllers.singleMaster, facts: { overlap: true, recommendation: controllers.recommendation } },
    });
}

export const OFFICER_ID = 'budget-officer';
export const OFFICER_VERSION = '0.1.0';
export const CHANGELOG_PLUGIN_NAME = '@dinwlooc/dsh-budget-officer';
const PACKAGE_CHANGELOG_FILE = new URL('./changelog.json', import.meta.url);
export const READ_MODEL_SECTION_SCHEMAS = Object.freeze({
    sessions: 'dsh-budget-officer/budget.sessions@1',
    usage: 'dsh-budget-officer/budget.usage@1',
    pricing: 'dsh-budget-officer/budget.pricing@1',
    funding: 'dsh-budget-officer/budget.funding@1',
    adapters: 'dsh-budget-officer/budget.adapters@1',
    controllers: 'dsh-budget-officer/budget.controllers@1',
    sync: 'dsh-budget-officer/budget.sync@1',
    priceAssist: 'dsh-budget-officer/budget.price-assist@1',
    issues: 'dsh-budget-officer/budget.issues@1',
    changelog: 'dsh-officer-kit/officer.changelog@1',
    patches: 'dsh-officer-kit/officer.patches@1',
});
export const OFFICER_CAPABILITIES = Object.freeze([
    'budget.sessions', 'budget.usage', 'budget.pricing', 'budget.funding', 'budget.adapters', 'budget.controllers', 'budget.sync', 'budget.priceAssist', 'budget.issues', 'officer.changelog', 'officer.patches', 'actions', 'issues',
]);

function adapterIssues(adapters = []) {
    const issues = [];
    for (const adapter of Array.isArray(adapters) ? adapters : []) {
        if (!adapter || typeof adapter !== 'object') continue;
        const id = String(adapter.id || adapter.name || 'adapter');
        const base = { source: id, layer: 'adapter', capturedAt: new Date().toISOString() };
        if (adapter.installed !== true) {
            issues.push(createDiagnosticIssue({
                ...base, id, code: 'E_ADAPTER_UNAVAILABLE', severity: 'info',
                user: ISSUE_MESSAGES.adapterUnavailable,
                developer: { observed: id + ' not installed', ...(adapter.version ? { versions: { [id]: String(adapter.version) } } : {}) },
                llm: { summary: 'adapter unavailable: ' + id, facts: { adapterId: id, installed: false, compatibility: String(adapter.compatibility || '') } },
                ...(adapter.install ? { actions: [{ id: 'install:' + id, label: { zh: '安装 ' + adapter.install, en: 'Install ' + adapter.install }, command: 'dsh plugin install ' + adapter.install }] } : {}),
            }));
            continue;
        }
        if (adapter.enabled === false) {
            issues.push(createDiagnosticIssue({
                ...base, id, code: 'E_ADAPTER_DISABLED', severity: 'warn',
                user: ISSUE_MESSAGES.adapterDisabled,
                developer: { observed: id + ' installed but not enabled' },
                llm: { summary: 'adapter disabled: ' + id, facts: { adapterId: id, installed: true, enabled: false } },
            }));
        }
        if (adapter.compatibility && !['compatible', 'degraded'].includes(adapter.compatibility)) {
            issues.push(createDiagnosticIssue({
                ...base, id, code: 'E_ADAPTER_INCOMPATIBLE', severity: 'warn',
                user: ISSUE_MESSAGES.adapterIncompatible,
                developer: { observed: id + ' compatibility=' + String(adapter.compatibility), expectedContract: 'compatible' },
                llm: { summary: 'adapter incompatible: ' + id + ' (' + String(adapter.compatibility) + ')', facts: { adapterId: id, compatibility: String(adapter.compatibility) } },
            }));
        }
        if (adapter.error) {
            issues.push(createDiagnosticIssue({
                ...base, id, code: 'E_ADAPTER_ERROR', severity: 'warn',
                user: ISSUE_MESSAGES.adapterError,
                developer: { observed: String(adapter.error) },
                llm: { summary: 'adapter error: ' + id + ': ' + String(adapter.error), facts: { adapterId: id } },
            }));
        }
    }
    return issues;
}

function anomalyIssues(anomalies = []) {
    return (Array.isArray(anomalies) ? anomalies : []).filter((anomaly) => anomaly && String(anomaly.id || '').startsWith('plan-error:')).map((anomaly) => {
        if (!anomaly || typeof anomaly !== 'object') return null;
        const idText = String(anomaly.id || 'anomaly');
        const code = idText === 'budget-over' ? 'E_BUDGET_OVER'
            : (idText === 'budget-threshold' ? 'E_BUDGET_THRESHOLD'
                : (idText.startsWith('plan-error:') ? 'E_PLAN_ERROR' : 'E_BUDGET_ANOMALY'));
        const userText = code === 'E_BUDGET_OVER' ? ISSUE_MESSAGES.anomalyBudgetOver
            : (code === 'E_BUDGET_THRESHOLD' ? ISSUE_MESSAGES.anomalyBudgetThreshold
                : (code === 'E_PLAN_ERROR' ? ISSUE_MESSAGES.anomalyPlanError : ISSUE_MESSAGES.anomalyGeneric));
        const source = String(anomaly.source || OFFICER_ID);
        const facts = { anomalyId: idText, ...(anomaly.params && typeof anomaly.params === 'object' ? anomaly.params : {}) };
        return createDiagnosticIssue({
            id: idText, code, severity: anomaly.level === 'warn' ? 'warn' : 'info',
            layer: source === 'budget-officer' ? 'officer' : 'adapter', source,
            user: userText,
            developer: { observed: idText + (anomaly.messageKey ? ' (' + anomaly.messageKey + ')' : '') },
            llm: { summary: 'budget anomaly: ' + idText, facts },
            quickActionIds: code === 'E_BUDGET_OVER' || code === 'E_BUDGET_THRESHOLD' ? ['grant'] : ['probe'],
        });
    }).filter(Boolean);
}

function pricingIssues(priceCatalog = {}) {
    if (!priceCatalog || !priceCatalog.error) return [];
    return [createDiagnosticIssue({
        code: 'E_PRICE_CATALOG', severity: 'warn', layer: 'external', source: 'models.dev',
        user: ISSUE_MESSAGES.priceCatalog,
        developer: { observed: String(priceCatalog.error), versions: { source: String(priceCatalog.source || '') } },
        llm: {
            summary: 'price catalog error: ' + String(priceCatalog.error),
            facts: { available: Boolean(priceCatalog.available), stale: Boolean(priceCatalog.stale), source: String(priceCatalog.source || '') },
        },
        quickActionIds: ['config-set'],
    })];
}

function probeIssues(history = []) {
    return (Array.isArray(history) ? history : []).filter((item) => item && item.ok === false).map((item) => createDiagnosticIssue({
        id: String(item.at || item.code || 'probe'),
        code: 'E_PROBE_FAILED', severity: 'warn', layer: 'officer', source: OFFICER_ID,
        user: ISSUE_MESSAGES.probeFailed,
        developer: { observed: String(item.message || item.code || 'probe failed') },
        llm: {
            summary: 'probe failed: ' + String(item.code || 'failed'),
            facts: { code: String(item.code || 'failed'), planName: String(item.planName || ''), at: String(item.at || '') },
        },
        quickActionIds: ['probe'],
    }));
}

function buildSessionsSection({ adapters = [], bw = {}, issues = [], observedAt } = {}) {
    const records = Array.isArray(bw.records) ? bw.records : [];
    const sessions = records.map((record) => {
        const granted = Number(record.granted) || 0;
        const usedWeighted = Number(record.usedWeighted) || 0;
        return {
            sessionId: String(record.sessionId || ''),
            title: typeof record.title === 'string' ? record.title : '',
            usedWeighted,
            granted,
            remaining: Math.max(0, granted - usedWeighted),
            pct: record.pct === undefined ? null : record.pct,
            overBudget: record.overBudget === true,
            overThreshold: record.overThreshold === true,
            updatedAt: record.updatedAt || null,
            active: record.active === true,
            unit: 'weightedTokens',
            source: 'budget-watch',
        };
    });
    const bwAdapter = adapters.find((adapter) => adapter && adapter.id === 'budget-watch');
    const bwUsable = Boolean(bwAdapter && bwAdapter.installed === true && bw.available === true);
    const sessionsStatus = bwUsable ? 'ok' : 'unavailable';
    const sessionsIssues = issues.filter((issue) => {
        if (!issue) return false;
        const isAdapterIssue = ['E_ADAPTER_UNAVAILABLE', 'E_ADAPTER_DISABLED', 'E_ADAPTER_INCOMPATIBLE', 'E_ADAPTER_ERROR'].includes(issue.code);
        return isAdapterIssue ? String(issue.issueId || '').includes('budget-watch') : issue.source === 'budget-watch';
    });
    const sessionsSection = createSection({
        schema: READ_MODEL_SECTION_SCHEMAS.sessions, status: sessionsStatus, observedAt, stale: !bwUsable,
        source: 'budget-watch',
        data: {
            sessions,
            summary: bw.summary && typeof bw.summary === 'object' ? bw.summary : {},
        },
        summary: {
            sessions: sessions.length,
            overBudget: sessions.filter((item) => item.overBudget).length,
            overThreshold: sessions.filter((item) => item.overThreshold).length,
            available: bwUsable,
        },
        issues: sessionsIssues,
    });
    return sessionsSection;
}

function buildSections({ data, issues, observedAt }) {
    const adapters = Array.isArray(data.adapters) ? data.adapters : [];
    const bw = data.budgetWatch && typeof data.budgetWatch === 'object' ? data.budgetWatch : {};
    const sessionsSection = buildSessionsSection({ adapters, bw, issues, observedAt });

    const cmAdapter = adapters.find((adapter) => adapter && adapter.id === 'dsh-cost-meter');
    const usageData = data.usage && typeof data.usage === 'object' ? data.usage : {};
    const cmInstalled = Boolean(cmAdapter && cmAdapter.installed === true);
    const cmAvailable = cmInstalled && usageData.available !== false;
    const usageStatus = !cmInstalled ? 'unavailable' : (cmAvailable ? 'ok' : 'degraded');
    const usageSection = createSection({
        schema: READ_MODEL_SECTION_SCHEMAS.usage, status: usageStatus, observedAt, stale: !cmAvailable,
        source: 'dsh-cost-meter',
        data: {
            usage: usageData.usage && typeof usageData.usage === 'object' ? usageData.usage : {},
            balances: Array.isArray(usageData.balances) ? usageData.balances : [],
            plans: Array.isArray(usageData.plans) ? usageData.plans : [],
        },
        summary: { available: cmAvailable, balances: Array.isArray(usageData.balances) ? usageData.balances.length : 0, plans: Array.isArray(usageData.plans) ? usageData.plans.length : 0 },
        issues: issues.filter((issue) => issue && issue.source === 'dsh-cost-meter'),
    });

    const priceCatalog = data.priceCatalog && typeof data.priceCatalog === 'object' ? data.priceCatalog : {};
    const priceUnavailable = priceCatalog.available === false;
    const priceStale = priceCatalog.stale === true || priceUnavailable;
    const pricingStatus = priceUnavailable ? 'unavailable' : (priceStale ? 'degraded' : 'ok');
    const pricingSection = createSection({
        schema: READ_MODEL_SECTION_SCHEMAS.pricing, status: pricingStatus, observedAt, stale: priceStale,
        source: String(priceCatalog.source || 'models.dev'),
        data: priceCatalog,
        summary: { available: Boolean(priceCatalog.available), stale: Boolean(priceCatalog.stale), entries: Number(priceCatalog.entries) || 0, error: priceCatalog.error || null },
        issues: issues.filter((issue) => issue && issue.code === 'E_PRICE_CATALOG'),
    });

    const fundingPlans = data.config && Array.isArray(data.config.fundingPlans) ? data.config.fundingPlans : [];
    const fundingSection = createSection({
        schema: READ_MODEL_SECTION_SCHEMAS.funding, status: 'ok', observedAt, stale: false,
        source: 'config',
        data: {
            schemes: data.schemes && typeof data.schemes === 'object' ? data.schemes : {},
            fundingPlans,
        },
        summary: { plans: fundingPlans.length, activeSchemeId: data.schemes && data.schemes.activeSchemeId ? data.schemes.activeSchemeId : null },
        issues: [],
    });

    const adapterDegraded = adapters.some((adapter) => adapter && (adapter.installed !== true || (adapter.compatibility && !['compatible', 'degraded'].includes(adapter.compatibility))));
    const adaptersSection = createSection({
        schema: READ_MODEL_SECTION_SCHEMAS.adapters, status: adapterDegraded ? 'degraded' : 'ok', observedAt, stale: false,
        source: 'officer',
        data: {
            adapters,
            suggestions: Array.isArray(data.suggestions) ? data.suggestions : [],
        },
        summary: { installed: adapters.filter((adapter) => adapter && adapter.installed === true).length, total: adapters.length, suggestions: Array.isArray(data.suggestions) ? data.suggestions.length : 0 },
        issues: issues.filter((issue) => issue && ['adapter'].includes(issue.layer) && String(issue.code || '').startsWith('E_ADAPTER_')),
    });

    const anomalies = Array.isArray(data.anomalies) ? data.anomalies : [];
    const issuesSection = createSection({
        schema: READ_MODEL_SECTION_SCHEMAS.issues, status: 'ok', observedAt, stale: false,
        source: OFFICER_ID,
        data: { anomalies, issues },
        summary: {
            anomalies: anomalies.length,
            issues: issues.length,
            warnings: issues.filter((issue) => issue && ['warn', 'error', 'critical'].includes(issue.severity)).length,
        },
        issues,
    });

    const changelogSection = data.changelog && data.changelog.schema === 'dsh-officer-kit/officer.changelog@1'
        ? data.changelog
        : (data.changelog && data.changelog.section ? data.changelog.section : createSection({
            schema: READ_MODEL_SECTION_SCHEMAS.changelog, status: 'unavailable', observedAt, stale: false,
            source: 'changelog.json',
            data: { ok: false, plugin: CHANGELOG_PLUGIN_NAME, currentVersion: OFFICER_VERSION, entries: [] },
            summary: { entries: 0, latestVersion: null },
            issues: [],
        }));

    const patchesSection = data.patchSection && typeof data.patchSection === 'object'
        ? data.patchSection
        : createOfficerPatchesSection({ enabled: false, patches: [], adapters: [], issues: [], audit: [] }, { observedAt });
    const controllers = data.controllers && typeof data.controllers === 'object' ? data.controllers : describeControllers(adapters, data);
    const controllersSection = createSection({
        schema: READ_MODEL_SECTION_SCHEMAS.controllers, status: 'ok', observedAt, stale: false,
        source: OFFICER_ID, data: controllers,
        summary: { overlap: controllers.overlap === true, hardActive: Boolean(controllers.controllers && controllers.controllers['dsh-budget-guard'] && controllers.controllers['dsh-budget-guard'].active), softActive: Boolean(controllers.controllers && controllers.controllers['budget-watch'] && controllers.controllers['budget-watch'].active) },
        issues: [],
    });
    const syncData = data.sync && typeof data.sync === 'object' ? data.sync : { enabled: false, master: 'budget-watch', conflictWindowMs: DEFAULTS.syncConflictWindowMs, intervalSec: DEFAULTS.syncIntervalSec, lastRunAt: null, lastDecision: null, sessions: [] };
    const syncSection = createSection({
        schema: READ_MODEL_SECTION_SCHEMAS.sync, status: 'ok', observedAt, stale: false,
        source: OFFICER_ID, data: syncData,
        summary: { enabled: syncData.enabled === true, master: String(syncData.master || ''), sessions: Array.isArray(syncData.sessions) ? syncData.sessions.length : 0, applied: syncData.lastDecision ? Number(syncData.lastDecision.applied) || 0 : 0, conflicts: syncData.lastDecision ? Number(syncData.lastDecision.conflicts) || 0 : 0 },
        issues: [],
    });
    const priceAssistData = data.priceAssist && typeof data.priceAssist === 'object' ? data.priceAssist : { enabled: false, intervalSec: DEFAULTS.guardPriceAssistIntervalSec, maxModels: DEFAULTS.guardPriceAssistMaxModels, lastRunAt: null, lastDecision: null, models: [] };
    const priceAssistSection = createSection({
        schema: READ_MODEL_SECTION_SCHEMAS.priceAssist, status: 'ok', observedAt, stale: false,
        source: OFFICER_ID, data: priceAssistData,
        summary: { enabled: priceAssistData.enabled === true, models: Array.isArray(priceAssistData.models) ? priceAssistData.models.length : 0, lastConfigured: priceAssistData.lastDecision ? Number(priceAssistData.lastDecision.configured) || 0 : 0 },
        issues: [],
    });
    return {
        'budget.sessions': sessionsSection,
        'budget.usage': usageSection,
        'budget.pricing': pricingSection,
        'budget.funding': fundingSection,
        'budget.adapters': adaptersSection,
        'budget.controllers': controllersSection,
        'budget.sync': syncSection,
        'budget.priceAssist': priceAssistSection,
        'budget.issues': issuesSection,
        'officer.changelog': changelogSection,
        'officer.patches': patchesSection,
    };
}

function buildReadModel(data, observedAt) {
    const issues = Array.isArray(data.issues) ? data.issues : [];
    const sections = buildSections({ data, issues, observedAt });
    const degraded = issues.some((issue) => issue && ['warn', 'error', 'critical'].includes(issue.severity))
        || Object.values(sections).some((section) => section && section.status !== 'ok');
    return createOfficerReadModel({
        officerId: OFFICER_ID,
        displayName: 'Budget Officer',
        version: OFFICER_VERSION,
        status: degraded ? 'degraded' : 'ok',
        capturedAt: observedAt,
        capabilities: [...OFFICER_CAPABILITIES],
        sections,
        actions: Array.isArray(data.actions) ? data.actions : [],
        issues,
    });
}

function actionIssue(code, title, summary, observed) {
    return createDiagnosticIssue({
        code, severity: 'warn', layer: 'officer', source: OFFICER_ID,
        user: { title, summary, nextSteps: [] },
        developer: { observed },
        llm: { summary: code + ': ' + observed, facts: { observed } },
    });
}

function buildActions({ data, state, serviceProbe }) {
    const adapters = Array.isArray(data.adapters) ? data.adapters : [];
    const enabled = state.config.enabled === true;
    const gate = checkBudgetWatchGrantCompatibility(adapters);
    let grantService;
    try { grantService = typeof serviceProbe === 'function' ? serviceProbe('budgetWatch') : undefined; } catch { grantService = undefined; }
    const grantChannel = grantService && typeof grantService.grant === 'function' ? 'service' : 'http-fallback';
    const grantReady = enabled && gate.ok;
    const grantReason = !enabled ? 'plugin disabled' : (!gate.ok ? String(gate.error || 'budget-watch grant gate failed') : '');
    const grantDesc = grantReady
        ? (grantChannel === 'service'
            ? { zh: '通过 budgetWatch service.grant 执行受控拨款。', en: 'Controlled grant via budgetWatch service.grant.' }
            : { zh: 'budgetWatch service 不可用（缺失或无 grant 方法），降级为 loopback HTTP /api/budget-watch/grant。', en: 'budgetWatch service unavailable (missing or no grant method); falls back to loopback HTTP /api/budget-watch/grant.' })
        : { zh: '不可用：' + grantReason, en: 'Unavailable: ' + grantReason };
    const actions = [];
    actions.push(createActionDescriptor({
        id: 'grant', contributorId: OFFICER_ID,
        label: { zh: '受控拨款', en: 'Controlled grant' },
        description: grantDesc, tone: 'primary', transport: 'officer-http', rpc: '/budget-officer/api/grant',
        availability: grantReady ? 'ready' : 'disabled',
        ...(grantReady ? {} : { disabledIssue: actionIssue('E_ACTION_GRANT_UNAVAILABLE', { zh: '拨款动作不可用', en: 'Grant action unavailable' }, { zh: grantReason, en: grantReason }, grantReason) }),
        confirm: { zh: '确认向目标会话拨款？', en: 'Grant budget to the target session?' },
        paramsSchema: { type: 'object', properties: { sessionId: { type: 'string' }, amount: { type: 'number' }, unit: { type: 'string' } }, required: ['sessionId', 'amount'] },
        ...(grantReady && grantChannel === 'http-fallback' ? { fallbackCommands: ['POST /api/budget-watch/grant (loopback HTTP fallback)'] } : {}),
    }));
    const plansCount = Array.isArray(state.config.fundingPlans) ? state.config.fundingPlans.length : 0;
    actions.push(createActionDescriptor({
        id: 'probe', contributorId: OFFICER_ID,
        label: { zh: '探测标定', en: 'Probe calibration' },
        description: {
            zh: plansCount > 0 ? '运行一轮手动探测并回写套餐标定；需要对应 CLI 可用。' : '降级：当前没有可标定的套餐，需先添加 fundingPlans；对应 CLI 缺失时安全失败。',
            en: plansCount > 0 ? 'Run one manual probe and persist plan calibration; requires the matching CLI.' : 'Degraded: no funding plan to calibrate; add fundingPlans first. Missing CLI fails safely.',
        },
        transport: 'officer-http', rpc: '/budget-officer/api/probe',
        availability: enabled ? 'ready' : 'disabled',
        ...(enabled ? {} : { disabledIssue: actionIssue('E_ACTION_PROBE_UNAVAILABLE', { zh: '探测动作不可用', en: 'Probe action unavailable' }, { zh: '插件已停用', en: 'Plugin disabled' }, 'plugin disabled') }),
        paramsSchema: { type: 'object', properties: { planName: { type: 'string' }, provider: { type: 'string' } } },
    }));
    const schemeState = data.schemes && typeof data.schemes === 'object' ? data.schemes : {};
    const activeScheme = Array.isArray(schemeState.schemes) ? schemeState.schemes.find((scheme) => scheme && scheme.active) : null;
    const canApply = Boolean(activeScheme && activeScheme.installed === true && activeScheme.switchable === true);
    actions.push(createActionDescriptor({
        id: 'scheme-preview', contributorId: OFFICER_ID,
        label: { zh: '方案预览', en: 'Preview scheme' },
        description: { zh: '预览目标控制方案的换算结果与可应用性。', en: 'Preview conversion and applicability of a control scheme.' },
        transport: 'officer-http', rpc: '/budget-officer/api/scheme/preview',
        availability: enabled ? 'ready' : 'disabled',
        ...(enabled ? {} : { disabledIssue: actionIssue('E_ACTION_SCHEME_PREVIEW_UNAVAILABLE', { zh: '方案预览不可用', en: 'Scheme preview unavailable' }, { zh: '插件已停用', en: 'Plugin disabled' }, 'plugin disabled') }),
        paramsSchema: { type: 'object', properties: { schemeId: { type: 'string' }, amount: { type: 'number' }, unit: { type: 'string' } }, required: ['amount', 'unit'] },
    }));
    actions.push(createActionDescriptor({
        id: 'scheme-apply', contributorId: OFFICER_ID,
        label: { zh: '应用控制方案', en: 'Apply control scheme' },
        description: {
            zh: canApply ? '应用当前控制方案并通知目标控制器。' : '降级：目标控制器未启用运行时写入，仅记录为 advisory 方案。',
            en: canApply ? 'Apply the active control scheme and notify the target controller.' : 'Degraded: target runtime write is not enabled; recorded as advisory only.',
        },
        tone: 'primary', transport: 'officer-http', rpc: '/budget-officer/api/scheme/apply',
        availability: enabled ? 'ready' : 'disabled',
        ...(enabled ? {} : { disabledIssue: actionIssue('E_ACTION_SCHEME_APPLY_UNAVAILABLE', { zh: '方案应用不可用', en: 'Scheme apply unavailable' }, { zh: '插件已停用', en: 'Plugin disabled' }, 'plugin disabled') }),
        confirm: { zh: '确认切换控制方案？', en: 'Switch the control scheme?' },
        paramsSchema: { type: 'object', properties: { schemeId: { type: 'string', enum: ['soft-budget-watch', 'hard-budget-guard'] } }, required: ['schemeId'] },
        ...(canApply ? {} : { fallbackCommands: ['POST /budget-officer/api/scheme/apply ' + JSON.stringify({ schemeId: 'soft-budget-watch' })] }),
    }));
    return actions;
}

export function createDashboardActions({ state, envProvider, serviceProbe, probeOptions, changelogFile } = {}) {
    const resolveEnv = () => ({ ...(typeof envProvider === 'function' ? envProvider() : process.env) });
    const changelogPath = changelogFile || PACKAGE_CHANGELOG_FILE;
    const readChangelog = () => readOfficerChangelogFile(changelogPath, {
        pluginName: CHANGELOG_PLUGIN_NAME, currentVersion: OFFICER_VERSION, now: new Date(),
    });
    async function getChangelog() {
        return { ok: true, section: readChangelog().section };
    }
    let lastModel = null;
    let lastModelAt = 0;
    let lastSessionsSection = null;
    let lastSessionsAt = 0;
    let publisher = null;
    let probing = false;
    let probeHistory = [];
    let lastSyncAt = 0;
    let lastSyncResult = null;
    let lastLoopbackHost = '';
    let syncBusy = false;
    try { ensureSyncLedger(state.home); } catch { /* best effort */ }
    let lastPriceAt = 0;
    let priceBusy = false;
    try { ensurePriceAssistLedger(state.home); } catch { /* best effort */ }
    const publicProbeHistory = (env) => (env ? readProbeHistoryFile(env) : probeHistory).map((item) => ({ ...item }));
    async function probe(payload = {}) {
        if (probing) return { ok: false, code: 'probe-busy', message: '已有一次探测正在进行，请等它结束再试。' };
        probing = true;
        let probeCfg = { ...DEFAULTS.probe, ...(state.config.probe || {}) };
        const record = { at: new Date().toISOString(), day: localDateKey(new Date()), ok: false, sent: false, code: '', planName: '', provider: '' };
        const viewHistory = () => [{ ...record }, ...probeHistory].slice(0, probeCfg.historyLimit);
        let historyEnv = null;
        try {
            const env = resolveEnv(); env._home = state.home;
            historyEnv = env;
            probeCfg = { ...DEFAULTS.probe, ...(state.config.probe || {}) };
            probeHistory = readProbeHistoryFile(env).slice(0, probeCfg.historyLimit);
            const plans = Array.isArray(state.config.fundingPlans) ? state.config.fundingPlans : [];
            const requestedName = typeof payload.planName === 'string' ? payload.planName : '';
            const requestedProvider = typeof payload.provider === 'string' ? payload.provider : '';
            let plan = requestedName ? plans.find((item) => item.name === requestedName) : null;
            if (!plan && requestedProvider) {
                const aliases = state.config.providerAliases || {};
                const requestedLower = requestedProvider.trim().toLowerCase();
                const resolvedRequested = resolveProviderAlias(requestedProvider, aliases);
                plan = plans.find((item) => (item.providerPrefixes || []).some((p) => {
                    const rawPrefix = String(p || '').trim().toLowerCase();
                    if (requestedLower && rawPrefix.startsWith(requestedLower)) return true;
                    return resolvedRequested !== '' && resolveProviderAlias(p, aliases).startsWith(resolvedRequested);
                }));
            }
            if (!plan && plans.length === 1) plan = plans[0];
            if (!plan) {
                record.code = 'no-plan'; record.message = plans.length === 0 ? '还没有可标定的套餐，请先添加套餐卡牌。' : '请指明要标定的套餐。';
                return { ok: false, code: 'no-plan', message: record.message, history: viewHistory() };
            }
            record.planName = plan.name; record.provider = requestedProvider || '';
            const payloadModels = payload.models && typeof payload.models === 'object' && !Array.isArray(payload.models) ? payload.models : null;
            const planProbeModels = plan.probeModels && typeof plan.probeModels === 'object' && !Array.isArray(plan.probeModels) ? plan.probeModels : null;
            const configuredTargets = payloadModels || planProbeModels;
            const discountMode = Boolean(configuredTargets && Object.keys(configuredTargets).length > 0);
            const targets = discountMode
                ? Object.entries(configuredTargets).map(([prefix, modelId]) => ({ prefix: String(prefix || '').trim().toLowerCase(), modelId: String(modelId || '').trim() }))
                : [{ prefix: '*', modelId: '' }];
            if (discountMode) {
                if (targets.some((target) => !target.prefix || !target.modelId)) {
                    record.code = 'bad-targets'; record.message = '标定模型映射不完整：每个条目都要有模型前缀（或 *）与非空 CLI 模型 id。';
                    return { ok: false, code: record.code, message: record.message, history: viewHistory() };
                }
                if (targets.some((target) => target.prefix === '*') && Array.isArray(plan.segments) && plan.segments.length > 0) {
                    record.code = 'segments-conflict'; record.message = '这个套餐使用分段折扣，不能把 * 写入单段默认折扣因子；请改成具体的模型前缀。';
                    return { ok: false, code: record.code, message: record.message, history: viewHistory() };
                }
                if (!targets.some((target) => target.prefix === '*') && plan.discountFactor === undefined && !(Array.isArray(plan.segments) && plan.segments.length > 0)) {
                    record.code = 'no-default-factor'; record.message = '按模型标定需要先有默认折扣因子或分段折扣，请先给出默认折扣因子或加入 * 目标。';
                    return { ok: false, code: record.code, message: record.message, history: viewHistory() };
                }
            }
            const today = localDateKey(new Date());
            const usedToday = probeHistory.filter((item) => (item.day || localDateKey(item.at)) === today && item.sent === true).length;
            const needed = discountMode ? targets.length : 1;
            if (usedToday + needed > probeCfg.dailyLimit) {
                record.code = 'daily-limit'; record.message = '今天已经探测 ' + usedToday + ' 次，本次需要 ' + needed + ' 次，超过每日上限（' + probeCfg.dailyLimit + ' 次），明天再试或手动填写标定。';
                return { ok: false, code: 'daily-limit', message: record.message, history: viewHistory() };
            }
            const overrides = probeOptions && typeof probeOptions === 'object' ? probeOptions : {};
            const priceOf = overrides.priceOf || (async (usage, adapter) => {
                try {
                    const catalog = await loadPriceCatalog({ env, config: state.config, allowFetch: state.config.enableModelsDev === true });
                    const providerHint = adapter && adapter.id === 'antigravity' ? 'google' : String((plan.providerPrefixes || [])[0] || (adapter && adapter.id) || '');
                    const match = matchModel(providerHint, usage.model || '', catalog.entries || []);
                    if (!match) return null;
                    const estimate = estimateCostFromMatch(usage.tokens || {}, match, state.config);
                    return estimate && Number.isFinite(Number(estimate.cny)) ? Number(estimate.cny) : null;
                } catch { return null; }
            });
            const results = [];
            for (const target of targets) {
                const result = await runProbe({
                    config: state.config, env, plan, provider: requestedProvider || undefined, model: target.modelId || undefined,
                    adapters: overrides.adapters, runCommand: overrides.runCommand, sleep: overrides.sleep, now: overrides.now,
                    ledgerSnapshot: overrides.ledgerSnapshot || (async () => readLedgerCny(env, state.config.cnyPerUsd)),
                    priceOf,
                });
                record.sent = record.sent || Boolean(result && result.sent === true);
                if (!result || !result.ok) {
                    record.code = (result && result.code) || 'failed';
                    record.message = (target.modelId ? '[' + target.modelId + '] ' : '') + ((result && result.message) || '探测失败');
                    return { ok: false, ...result, message: record.message, history: viewHistory() };
                }
                results.push({ ...result, targetPrefix: target.prefix });
            }
            let nextPlans;
            if (discountMode) {
                const updated = { ...plan };
                for (const result of results) {
                    if (!(Number(result.discountFactor) > 0 && Number(result.discountFactor) <= 1)) {
                        record.code = 'bad-factor'; record.message = '标定得到的折扣因子无效：' + String(result.discountFactor);
                        return { ok: false, code: record.code, message: record.message, history: viewHistory() };
                    }
                    if (result.targetPrefix === '*') updated.discountFactor = result.discountFactor;
                    else updated.modelDiscountFactors = { ...(updated.modelDiscountFactors && typeof updated.modelDiscountFactors === 'object' ? updated.modelDiscountFactors : {}), [result.targetPrefix]: result.discountFactor };
                }
                delete updated.quotaTotal;
                delete updated.quotaValueCny;
                nextPlans = plans.map((item) => item.name === plan.name ? updated : item);
            } else {
                const primary = results[0];
                nextPlans = plans.map((item) => item.name === plan.name ? { ...item, quotaTotal: primary.quotaTotal, quotaValueCny: primary.quotaValueCny } : item);
            }
            const saved = state.set('fundingPlans', nextPlans);
            if (!saved || saved.ok === false) {
                record.code = 'save-failed'; record.message = '标定算出来了但保存失败：' + String((saved && saved.error) || '');
                return { ok: false, code: 'save-failed', message: record.message, history: viewHistory() };
            }
            const primary = results[0];
            record.ok = true; record.code = 'ok'; record.provider = primary.provider; record.bucket = primary.bucket;
            record.deltaUsed = primary.deltaUsed; record.costCny = primary.costCny; record.costSource = primary.costSource; record.windowValueCny = primary.windowValueCny;
            if (discountMode) {
                record.models = results.map((result) => ({ prefix: result.targetPrefix, model: result.model, windowValueCny: result.windowValueCny, discountFactor: result.discountFactor }));
                const summary = results.map((result) => (result.targetPrefix === '*' ? '默认' : result.targetPrefix) + ' = ' + Number(result.discountFactor).toFixed(8)).join('，');
                return { ...primary, ok: true, models: record.models, message: '标定完成：' + summary + '；核销金额会按新的标定重新计算。', history: viewHistory() };
            }
            return { ...primary, ok: true, message: primary.message + ' 核销金额会按新的标定重新计算。', history: viewHistory() };
        } catch (error) {
            record.code = 'failed'; record.message = String(error && error.message ? error.message : error);
            return { ok: false, code: 'failed', message: '探测失败：' + record.message, history: viewHistory() };
        } finally {
            probing = false;
            if (!record.code) { record.code = 'failed'; record.message = record.message || '探测未完成'; }
            probeHistory.unshift(record);
            if (probeHistory.length > probeCfg.historyLimit) probeHistory.length = probeCfg.historyLimit;
            if (historyEnv) writeProbeHistoryFile(historyEnv, probeHistory);
        }
    }
    async function overview(payload = {}) {
        const changelog = readChangelog();
        const env = resolveEnv();
        env._home = state.home;
        const priceCatalog = await loadPriceCatalog({ env, config: state.config, allowFetch: state.config.enableModelsDev === true });
        const workspaceRegistry = typeof serviceProbe === 'function' ? serviceProbe('workspaceRegistry') : undefined;
        const variantsOf = (id) => { const s = String(id || ''); return s.startsWith('session-') ? [s, s.slice(8)] : [s, 'session-' + s]; };
        const archivedSet = new Set(Array.isArray(workspaceRegistry && workspaceRegistry.archivedSessionIds) ? workspaceRegistry.archivedSessionIds : []);
        const activeSet = new Set();
        let hasActiveList = false;
        try {
            if (workspaceRegistry && typeof workspaceRegistry.list === 'function') {
                hasActiveList = true;
                for (const workspace of workspaceRegistry.list()) {
                    for (const id of (workspace && Array.isArray(workspace.sessionIds) ? workspace.sessionIds : [])) for (const v of variantsOf(id)) activeSet.add(v);
                }
            }
        } catch { hasActiveList = false; }
        const sessionFilter = (id) => {
            const variants = variantsOf(id);
            if (variants.some((v) => archivedSet.has(v))) return false;
            if (hasActiveList && activeSet.size > 0) return variants.some((v) => activeSet.has(v));
            return true;
        };
        const collected = await collectAdapters({ env, config: state.config, serviceProbe, priceCatalog, sessionFilter, quotaHint: payload && payload.quotaHint ? payload.quotaHint : null });
        const patchResult = collectBudgetPatches({ env, state, serviceProbe, observedAt: new Date().toISOString() });
        const patchAdapters = Array.isArray(patchResult.collection.adapters) ? patchResult.collection.adapters.map((adapter) => normalizeAdapterDescriptor(adapter)) : [];
        const allAdapters = [...collected.adapters, ...patchAdapters];
        const controllers = describeControllers(allAdapters, { budgetGuard: collected.data['dsh-budget-guard'] });
        const bw = collected.data['budget-watch'] || { summary: {} };
        const sessionQuery = typeof serviceProbe === 'function' ? serviceProbe('sessionQuery') : undefined;
        const sessionTitleDiag = await attachSessionTitles(bw, sessionQuery);
        const sessionTitleStats = { sourceAvailable: Boolean(sessionQuery && typeof sessionQuery.readTitleSnapshots === 'function'), withTitle: (bw.records || []).filter((r) => typeof r.title === 'string' && r.title).length };
        const cm = collected.data['dsh-cost-meter'] || {};
        const usage = cm.available ? cm : { ...cm, usage: cm.usage || {}, balances: cm.balances || [], plans: cm.plans || [] };
        const schemes = listSchemes({ env, adapters: allAdapters, config: { ...state.config, _home: state.home } });
        const sync = syncSnapshot({ env, config: state.config, home: state.home, activeSchemeId: schemes.activeSchemeId });
        const priceAssist = priceAssistSnapshot({ env, config: state.config, home: state.home });
        const anomalies = [];
        if (bw.summary && bw.summary.overBudget > 0) anomalies.push({ id: 'budget-over', level: 'warn', source: 'budget-watch', count: bw.summary.overBudget, messageKey: 'anomalies.budgetOver', params: { count: bw.summary.overBudget } });
        if (bw.summary && bw.summary.overThreshold > 0) anomalies.push({ id: 'budget-threshold', level: 'info', source: 'budget-watch', count: bw.summary.overThreshold, messageKey: 'anomalies.budgetThreshold', params: { count: bw.summary.overThreshold } });
        for (const plan of usage.plans || []) if (plan.planError) anomalies.push({ id: 'plan-error:' + plan.provider, level: 'info', source: 'dsh-cost-meter', messageKey: 'anomalies.planError', params: { provider: plan.provider, error: plan.planError } });
        const summary = {
            budgetSessions: bw.summary ? bw.summary.sessions || 0 : 0,
            budgetUsedPct: bw.summary ? bw.summary.usedPct ?? null : null,
            totalGranted: bw.summary ? bw.summary.totalGranted || 0 : 0,
            totalUsedWeighted: bw.summary ? bw.summary.totalUsedWeighted || 0 : 0,
            todayCostCny: usage.usage && usage.usage.today ? usage.usage.today.cost || 0 : 0,
            totalCostCny: usage.usage ? usage.usage.totalCostCny || 0 : 0,
            balances: (usage.balances || []).length,
            installedAdapters: allAdapters.filter((a) => a.installed).length,
            totalAdapters: allAdapters.length,
            activeSchemeId: schemes.activeSchemeId,
            sessionTitles: sessionTitleStats,
        };
        const cliChecklist = (Array.isArray(collected.data['dsh-cost-meter'] && collected.data['dsh-cost-meter'].cliChecklist) ? collected.data['dsh-cost-meter'].cliChecklist : [])
            .map((item) => ({ ...item, actions: listActionsForCliItem(item, { serviceProbe }) }));
        const capturedAt = new Date().toISOString();
        const base = {
            ok: true,
            schema: 'dsh-budget-officer/overview@1',
            capturedAt,
            changelog: changelog.section,
            patches: patchResult.collection,
            patchSection: patchResult.section,
            controllers,
            config: { enabled: state.config.enabled, displayCurrency: state.config.displayCurrency, cnyPerUsd: state.config.cnyPerUsd, refreshIntervalSec: state.config.refreshIntervalSec, conversionPolicy: state.config.conversionPolicy, weightedPriceCnyPerMillion: state.config.weightedPriceCnyPerMillion, weightedRatios: state.config.weightedRatios, watchedPlugins: state.config.watchedPlugins, enableModelsDev: state.config.enableModelsDev, pricingCacheTtlMs: state.config.pricingCacheTtlMs, pricingFetchTimeoutMs: state.config.pricingFetchTimeoutMs, crossCheckDeltaPct: state.config.crossCheckDeltaPct, fundingPlans: Array.isArray(state.config.fundingPlans) ? state.config.fundingPlans : [], providerAliases: { ...(state.config.providerAliases || {}) } },
            summary, anomalies, adapters: allAdapters, suggestions: collected.suggestions,
            schemes,
            sync,
            priceAssist,
            budgetWatch: collected.data['budget-watch'],
            usage,
            cliChecklist,
            priceCatalog: { source: priceCatalog.source, fetchedAt: priceCatalog.fetchedAt, available: priceCatalog.available, stale: Boolean(priceCatalog.stale), error: priceCatalog.error || null, entries: Array.isArray(priceCatalog.entries) ? priceCatalog.entries.length : 0 },
            costMeter: collected.data['dsh-cost-meter'],
            budgetGuard: collected.data['dsh-budget-guard'],
            probeHistory: publicProbeHistory(env),
        };
        const issues = [
            ...anomalyIssues(anomalies),
            ...pricingIssues(priceCatalog),
            ...probeIssues(base.probeHistory),
            ...(Array.isArray(changelog.issues) ? changelog.issues : []),
            ...(Array.isArray(patchResult.collection.issues) ? patchResult.collection.issues : []),
        ].filter(Boolean);
        const actions = buildActions({ data: base, state, serviceProbe });
        const overviewResult = { ...base, observedAt: capturedAt, issues, actions };
        lastModel = buildReadModel(overviewResult, capturedAt);
        lastModelAt = Date.now();
        if (typeof publisher === 'function') { try { publisher(lastModel); } catch { /* notification is best effort */ } }
        return overviewResult;
    }
    async function preview(payload = {}) {
        const env = resolveEnv(); env._home = state.home;
        const collected = await collectAdapters({ env, config: state.config, serviceProbe });
        const result = previewScheme({ schemeId: payload.schemeId || 'soft-budget-watch', amount: payload.amount, unit: payload.unit, env, adapters: collected.adapters, config: state.config });
        if (!result || typeof result !== 'object') return result;
        return { ...result, issues: adapterIssues(collected.adapters) };
    }
    async function apply(payload = {}) {
        const env = resolveEnv(); env._home = state.home;
        const collected = await collectAdapters({ env, config: state.config, serviceProbe });
        return applyScheme({ schemeId: payload.schemeId || 'soft-budget-watch', env, home: state.home, adapters: collected.adapters, config: state.config });
    }
    function configList() { return { ok: true, ...state.describe() }; }
    function configSet(key, value) { return state.set(key, value); }
    async function patchAction(actionId, params = {}) {
        const env = resolveEnv(); env._home = state.home;
        const id = params && typeof params.id === 'string' ? params.id : '';
        const existingAdapters = ADAPTERS.map((adapter) => adapter.id);
        let result;
        if (actionId === 'patch-enable') {
            result = enableOfficerPatch({ officerId: OFFICER_ID, existingAdapters, dirName: PATCH_DIR_NAME, env, id, sha256: params && typeof params.sha256 === 'string' ? params.sha256 : '', enabledBy: 'ui', patchesEnabled: state.config.patchesEnabled === true });
        } else if (actionId === 'patch-disable') {
            result = disableOfficerPatch({ dirName: PATCH_DIR_NAME, env, id, enabledBy: 'ui' });
        } else if (actionId === 'patch-rollback') {
            result = rollbackOfficerPatch({ officerId: OFFICER_ID, existingAdapters, dirName: PATCH_DIR_NAME, env, id, enabledBy: 'ui' });
        } else {
            const message = 'unknown patch action: ' + String(actionId);
            return { ok: false, id, issues: [actionIssue('E_UNKNOWN_PATCH_ACTION', { zh: '未知补丁动作', en: 'Unknown patch action' }, { zh: message, en: message }, message)] };
        }
        if (result && result.ok === true) { lastModel = null; lastModelAt = 0; if (lastSessionsSection) { lastSessionsSection = null; lastSessionsAt = 0; } }
        return result;
    }
    async function getPatches() {
        const env = resolveEnv();
        return collectBudgetPatches({ env, state, serviceProbe, observedAt: new Date().toISOString() });
    }
    async function runAction(payload = {}) {
        const actionId = String(payload && payload.actionId ? payload.actionId : '');
        if (actionId.startsWith('patch-')) return patchAction(actionId, payload && payload.params && typeof payload.params === 'object' ? payload.params : {});
        return executeIntegrationAction({ actionId, serviceProbe });
    }
    async function grantBudget(payload = {}, host = '') {
        const env = resolveEnv(); env._home = state.home;
        const collected = await collectAdapters({ env, config: state.config, serviceProbe });
        const gate = checkBudgetWatchGrantCompatibility(collected.adapters);
        if (!gate.ok) return { ok: false, error: gate.error };
        let service;
        if (typeof serviceProbe === 'function') { try { service = serviceProbe('budgetWatch'); } catch { service = undefined; } }
        const hasGrantMethod = Boolean(service && typeof service.grant === 'function');
        if (hasGrantMethod) {
            try {
                const result = await service.grant(payload);
                const sync = await syncAfterGrant(host);
                if (result && typeof result === 'object') return { ...result, transport: 'service', ...(sync ? { sync } : {}) };
                return { ok: true, result, transport: 'service', ...(sync ? { sync } : {}) };
            } catch (error) {
                const message = String(error && error.message ? error.message : error);
                return {
                    ok: false, error: message, transport: 'service', degraded: false,
                    issues: [actionIssue('E_GRANT_SERVICE_ERROR', ISSUE_MESSAGES.grantError.title, ISSUE_MESSAGES.grantError.summary, message)],
                };
            }
        }
        const fallbackReason = service && typeof service === 'object'
            ? 'budgetWatch service missing grant method'
            : 'budgetWatch service unavailable (missing service or grant method)';
        const fallbackIssue = actionIssue('E_GRANT_HTTP_FALLBACK', ISSUE_MESSAGES.grantFallback.title, ISSUE_MESSAGES.grantFallback.summary, fallbackReason);
        const targetHost = /^127\.0\.0\.1:\d{1,5}$/.test(String(host || '')) ? String(host) : '';
        if (!targetHost || typeof fetch !== 'function') {
            return { ok: false, error: 'budget-watch grant route unavailable', transport: 'http-fallback', degraded: true, fallbackReason, issues: [fallbackIssue] };
        }
        try {
            const response = await fetch('http://' + targetHost + '/api/budget-watch/grant', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(payload) });
            const body = await response.json().catch(() => null);
            if (!response.ok || !body) {
                return { ok: false, error: (body && body.error) || ('HTTP ' + response.status), transport: 'http-fallback', degraded: true, fallbackReason, issues: [fallbackIssue] };
            }
            const sync = await syncAfterGrant(host);
            return { ...body, transport: 'http-fallback', degraded: true, fallbackReason, issues: [...(Array.isArray(body.issues) ? body.issues : []), fallbackIssue], ...(sync ? { sync } : {}) };
        } catch (error) {
            return { ok: false, error: String(error && error.message ? error.message : error), transport: 'http-fallback', degraded: true, fallbackReason, issues: [fallbackIssue] };
        }
    }
    function summarizeSync(result) {
        if (!result || typeof result !== 'object') return { ok: false };
        return { ok: result.ok !== false, enabled: result.enabled !== false, master: result.master || '', applied: Array.isArray(result.applied) ? result.applied.length : 0, skipped: Array.isArray(result.skipped) ? result.skipped.length : 0, conflicts: Array.isArray(result.conflicts) ? result.conflicts.length : 0, issues: Array.isArray(result.issues) ? result.issues.length : 0, ...(result.error ? { error: String(result.error) } : {}) };
    }
    async function syncNow({ host = '', reason = 'tick', activeSchemeId } = {}) {
        if (syncBusy) return { ok: true, busy: true };
        syncBusy = true;
        try {
            const env = resolveEnv(); env._home = state.home;
            const desiredHost = /^(?:127\.0\.0\.1|localhost):\d{1,5}$/.test(String(host || '')) ? String(host) : (typeof state.config.syncLocalHost === 'string' && state.config.syncLocalHost ? state.config.syncLocalHost : '');
            if (desiredHost) lastLoopbackHost = desiredHost;
            let commands; try { commands = typeof serviceProbe === 'function' ? serviceProbe('commands') : undefined; } catch { commands = undefined; }
            let agents; try { agents = typeof serviceProbe === 'function' ? serviceProbe('agents') : undefined; } catch { agents = undefined; }
            const schemeId = activeSchemeId !== undefined ? activeSchemeId : listSchemes({ env, adapters: [], config: { ...state.config, _home: state.home } }).activeSchemeId;
            const result = await syncOnce({ env, config: state.config, home: state.home, activeSchemeId: schemeId, host: lastLoopbackHost, serviceProbe, commands, agents, reason, now: Date.now() });
            lastSyncAt = Date.now();
            lastSyncResult = result;
            if (result && Array.isArray(result.applied) && result.applied.length > 0) { lastModel = null; lastModelAt = 0; if (lastSessionsSection) { lastSessionsSection = null; lastSessionsAt = 0; } }
            return result;
        } catch (error) {
            return { ok: false, error: String(error && error.message ? error.message : error), applied: [], skipped: [], conflicts: [], issues: [] };
        } finally {
            syncBusy = false;
        }
    }
    async function syncTick() {
        if (state.config.syncEnabled !== true) return { ok: true, enabled: false, throttled: true };
        const intervalMs = Math.max(5, Number(state.config.syncIntervalSec) || DEFAULTS.syncIntervalSec) * 1000;
        if (Date.now() - lastSyncAt < intervalMs) return { ok: true, throttled: true };
        return syncNow({ reason: 'tick' });
    }
    async function syncAfterGrant(host) {
        try {
            if (state.config.syncEnabled !== true) return null;
            return summarizeSync(await syncNow({ host, reason: 'grant' }));
        } catch { return null; }
    }
    function summarizePriceAssist(result) {
        if (!result || typeof result !== 'object') return { ok: false };
        return { ok: result.ok !== false, enabled: result.enabled !== false, unknown: Number(result.unknown) || 0, configured: Array.isArray(result.configured) ? result.configured.length : 0, skipped: Array.isArray(result.skipped) ? result.skipped.length : 0, issues: Array.isArray(result.issues) ? result.issues.length : 0, ...(result.error ? { error: String(result.error) } : {}) };
    }
    async function priceAssistNow({ host = '', reason = 'tick' } = {}) {
        if (priceBusy) return { ok: true, busy: true };
        priceBusy = true;
        try {
            const env = resolveEnv(); env._home = state.home;
            const desiredHost = /^(?:127\.0\.0\.1|localhost):\d{1,5}$/.test(String(host || '')) ? String(host) : (typeof state.config.syncLocalHost === 'string' && state.config.syncLocalHost ? state.config.syncLocalHost : '');
            if (desiredHost) lastLoopbackHost = desiredHost;
            const result = await runPriceAssist({ env, config: state.config, home: state.home, host: lastLoopbackHost, reason, now: Date.now() });
            lastPriceAt = Date.now();
            if (result && Array.isArray(result.configured) && result.configured.length > 0) { lastModel = null; lastModelAt = 0; }
            return result;
        } catch (error) {
            return { ok: false, error: String(error && error.message ? error.message : error), configured: [], skipped: [], issues: [] };
        } finally {
            priceBusy = false;
        }
    }
    async function priceTick() {
        if (state.config.guardPriceAssist !== true) return { ok: true, enabled: false, throttled: true };
        const intervalMs = Math.max(10, Number(state.config.guardPriceAssistIntervalSec) || DEFAULTS.guardPriceAssistIntervalSec) * 1000;
        if (Date.now() - lastPriceAt < intervalMs) return { ok: true, throttled: true };
        return priceAssistNow({ reason: 'tick' });
    }
    async function issuesNow() {
        const env = resolveEnv(); env._home = state.home;
        const collected = await collectAdapters({ env, config: state.config, serviceProbe });
        return adapterIssues(collected.adapters);
    }
    async function getReadModel() {
        // Short cache keeps reverse consumers from triggering a full overview storm.
        if (lastModel && Date.now() - lastModelAt < 2000) return lastModel;
        await overview();
        return lastModel;
    }
    async function getSection(sectionId) {
        // Lightweight hook for reverse consumers: budget.sessions only reads the budget-watch
        // ledger adapter and never triggers the full overview (price catalog, cost-meter scan).
        if (sectionId === 'officer.patches') {
            const env = resolveEnv();
            return collectBudgetPatches({ env, state, serviceProbe, observedAt: new Date().toISOString() }).section;
        }
        if (sectionId === 'budget.priceAssist') {
            const env = resolveEnv(); env._home = state.home;
            return buildPriceAssistSection({ env, config: state.config, home: state.home, observedAt: new Date().toISOString() });
        }
        if (sectionId === 'budget.sync') {
            const env = resolveEnv(); env._home = state.home;
            const schemeId = listSchemes({ env, adapters: [], config: { ...state.config, _home: state.home } }).activeSchemeId;
            const snapshot = syncSnapshot({ env, config: state.config, home: state.home, activeSchemeId: schemeId });
            return createSection({
                schema: READ_MODEL_SECTION_SCHEMAS.sync, status: 'ok', observedAt: new Date().toISOString(), stale: false, source: OFFICER_ID, data: snapshot,
                summary: { enabled: snapshot.enabled === true, master: snapshot.master, sessions: snapshot.sessions.length },
                issues: [],
            });
        }
        if (sectionId !== 'budget.sessions') return undefined;
        if (lastSessionsSection && Date.now() - lastSessionsAt < 1000) return lastSessionsSection;
        const env = resolveEnv(); env._home = state.home;
        const capturedAt = new Date().toISOString();
        let collected;
        try { collected = budgetWatchAdapter.collect({ env, config: state.config, serviceProbe }); }
        catch (error) {
            collected = { descriptor: { ...budgetWatchAdapter.descriptor, installed: false, enabled: false, error: String(error && error.message ? error.message : error) }, data: { available: false, records: [], summary: {} } };
        }
        const issues = adapterIssues([collected.descriptor]);
        const section = buildSessionsSection({ adapters: [collected.descriptor], bw: collected.data || {}, issues, observedAt: capturedAt });
        lastSessionsSection = section;
        lastSessionsAt = Date.now();
        return section;
    }
    function rememberHost(host) { const value = String(host || ''); if (/^(?:127\.0\.0\.1|localhost):\d{1,5}$/.test(value)) lastLoopbackHost = value; }
    function setPublisher(fn) { publisher = typeof fn === 'function' ? fn : null; }
    return { overview, preview, apply, configList, configSet, patchAction, getPatches, runAction, probe, grantBudget, syncNow, syncTick, priceAssistNow, priceTick, rememberHost, issuesNow, getReadModel, getSection, getChangelog, setPublisher };
}

export function mountRoutes(webServer, actions) {
    const disposers = [];
    const register = (routePath, handler) => registerExactRoute(webServer, disposers, routePath, (request, response) => {
        try {
            const localPort = request && request.socket && Number(request.socket.localPort);
            if (Number.isInteger(localPort) && localPort > 0 && localPort <= 65535 && typeof actions.rememberHost === 'function') actions.rememberHost('127.0.0.1:' + localPort);
        } catch { /* best effort */ }
        return handler(request, response);
    });
    register('/budget-officer/api/overview', async (request, response) => {
        if (request.method !== 'GET') { response.writeHead(405, { allow: 'GET' }); response.end(); return; }
        let quotaHint = null;
        try {
            const url = new URL(request.url || '/', 'http://localhost');
            const raw = url.searchParams.get('quotaHint');
            if (raw) { const parsed = JSON.parse(raw); if (Array.isArray(parsed)) quotaHint = parsed; }
        } catch { quotaHint = null; }
        try { sendJson(response, 200, await actions.overview({ quotaHint })); } catch (error) { sendJsonError(response, 500, error); }
    });
    register('/budget-officer/api/read-model', async (request, response) => {
        if (request.method !== 'GET') { response.writeHead(405, { allow: 'GET' }); response.end(); return; }
        if (typeof actions.getReadModel !== 'function') { sendJsonError(response, 503, new Error('read model unavailable')); return; }
        try { sendJson(response, 200, await actions.getReadModel()); } catch (error) { sendJsonError(response, 500, error); }
    });
    register('/budget-officer/api/changelog', async (request, response) => {
        if (request.method !== 'GET') { response.writeHead(405, { allow: 'GET' }); response.end(); return; }
        if (typeof actions.getChangelog !== 'function') { sendJsonError(response, 503, new Error('changelog unavailable')); return; }
        try { sendJson(response, 200, await actions.getChangelog()); } catch (error) { sendJsonError(response, 500, error); }
    });
    register('/budget-officer/api/scheme/preview', async (request, response) => {
        if (request.method !== 'POST') { response.writeHead(405, { allow: 'POST' }); response.end(); return; }
        if (rejectCrossOrigin(request, response)) return;
        let body; try { body = await readJsonBody(request); } catch (error) { sendJsonError(response, 400, error); return; }
        try { sendJson(response, 200, await actions.preview(body)); } catch (error) { sendJsonError(response, 500, error); }
    });
    register('/budget-officer/api/scheme/apply', async (request, response) => {
        if (request.method !== 'POST') { response.writeHead(405, { allow: 'POST' }); response.end(); return; }
        if (rejectCrossOrigin(request, response)) return;
        let body; try { body = await readJsonBody(request); } catch (error) { sendJsonError(response, 400, error); return; }
        try { sendJson(response, 200, await actions.apply(body)); } catch (error) { sendJsonError(response, 500, error); }
    });
    register('/budget-officer/api/action', async (request, response) => {
        if (request.method !== 'POST') { response.writeHead(405, { allow: 'POST' }); response.end(); return; }
        if (rejectCrossOrigin(request, response)) return;
        let body; try { body = await readJsonBody(request); } catch (error) { sendJsonError(response, 400, error); return; }
        try { const result = await actions.runAction(body); sendJson(response, result && result.ok ? 200 : 400, result); } catch (error) { sendJsonError(response, 500, error); }
    });
    register('/budget-officer/api/probe', async (request, response) => {
        if (request.method !== 'POST') { response.writeHead(405, { allow: 'POST' }); response.end(); return; }
        if (rejectCrossOrigin(request, response)) return;
        let body; try { body = await readJsonBody(request); } catch (error) { sendJsonError(response, 400, error); return; }
        try {
            const result = await actions.probe(body);
            const status = result && result.ok ? 200 : (result && result.code === 'probe-busy' ? 409 : 400);
            sendJson(response, status, result);
        } catch (error) { sendJsonError(response, 500, error); }
    });
    register('/budget-officer/api/config', async (request, response) => {
        if (request.method === 'GET') { sendJson(response, 200, actions.configList()); return; }
        if (request.method !== 'POST') { response.writeHead(405, { allow: 'GET, POST' }); response.end(); return; }
        if (rejectCrossOrigin(request, response)) return;
        let body; try { body = await readJsonBody(request); } catch (error) { sendJsonError(response, 400, error); return; }
        if (typeof body.key !== 'string') { sendJsonError(response, 400, new Error('key is required')); return; }
        sendJson(response, 200, actions.configSet(body.key, body.value));
    });
    register('/budget-officer/api/grant', async (request, response) => {
        if (request.method !== 'POST') { response.writeHead(405, { allow: 'POST' }); response.end(); return; }
        if (rejectCrossOrigin(request, response)) return;
        let body; try { body = await readJsonBody(request); } catch (error) { sendJsonError(response, 400, error); return; }
        try {
            const localPort = request.socket && Number(request.socket.localPort);
            const loopback = Number.isInteger(localPort) && localPort > 0 && localPort <= 65535 ? '127.0.0.1:' + localPort : '';
            const result = await actions.grantBudget(body, loopback);
            sendJson(response, result && result.ok ? 200 : 400, result);
        } catch (error) { sendJsonError(response, 500, error); }
    });
    register('/budget-officer/api/sync', async (request, response) => {
        if (request.method !== 'POST') { response.writeHead(405, { allow: 'POST' }); response.end(); return; }
        if (rejectCrossOrigin(request, response)) return;
        let body; try { body = await readJsonBody(request); } catch (error) { sendJsonError(response, 400, error); return; }
        try {
            const localPort = request.socket && Number(request.socket.localPort);
            const loopback = Number.isInteger(localPort) && localPort > 0 && localPort <= 65535 ? '127.0.0.1:' + localPort : '';
            const result = await actions.syncNow({ host: loopback, reason: 'manual' });
            sendJson(response, result && result.ok !== false ? 200 : 500, result);
        } catch (error) { sendJsonError(response, 500, error); }
    });
    register('/budget-officer/api/price-assist', async (request, response) => {
        if (request.method !== 'POST') { response.writeHead(405, { allow: 'POST' }); response.end(); return; }
        if (rejectCrossOrigin(request, response)) return;
        let body; try { body = await readJsonBody(request); } catch (error) { sendJsonError(response, 400, error); return; }
        try {
            const localPort = request.socket && Number(request.socket.localPort);
            const loopback = Number.isInteger(localPort) && localPort > 0 && localPort <= 65535 ? '127.0.0.1:' + localPort : '';
            const result = await actions.priceAssistNow({ host: loopback, reason: 'manual' });
            sendJson(response, result && result.ok !== false ? 200 : 500, result);
        } catch (error) { sendJsonError(response, 500, error); }
    });
    return disposers;
}
