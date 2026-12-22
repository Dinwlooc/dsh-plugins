import path from 'node:path';
import { homeDir } from '../config.js';
import { listJson, readJson, probePackage, buildDescriptor } from './shared.js';

export const id = 'dsh-budget-guard';

// Compatibility contract for dsh-budget-guard-plugin@0.5.x. The link is read-only:
// budget-officer reads the plugin's cold-start snapshot and never writes its budget or actions.
export const BUDGET_GUARD_CONTRACT = Object.freeze({
    schema: 'dsh-budget-guard-plugin/contract@1',
    package: 'dsh-budget-guard-plugin',
    testedVersion: '0.5.1',
    minVersion: '0.5.0',
    maxExclusiveVersion: '0.6.0',
    snapshotSchema: 2,
    routes: Object.freeze(['/dsh-budget/state','/dsh-budget/config','/dsh-budget/prices','/dsh-budget/workbench/stats','/dsh-budget/workbench/sessions','/dsh-budget/action','/dsh-budget/workbench/action']),
    configKeys: Object.freeze(['budgetAmount','tokenBudget','currency','warnRatio','interceptRatio','interceptMode','enforceAtPreStep','enableSnapshot','snapshotPath','maxGrantedPercent','manualHardStopRatio']),
    writeMode: 'read-only',
});

export const descriptor = buildDescriptor({
    id, name: 'dsh-budget-guard-plugin', role: 'control+data',
    capabilities: ['session-budget-stop','agent-cancel','pre-step-reject','manual-approve','shadow-cost','local-price-overrides','session-snapshot'],
    surface: ['routes:/dsh-budget/state','routes:/dsh-budget/config','routes:/dsh-budget/prices','storage:$DSH_HOME/budget-guard/snapshots.*.json'],
    testedVersion: BUDGET_GUARD_CONTRACT.testedVersion,
    summary: '会话级硬熔断：金额与 Token 双线预算，预警/拦截阈值、auto 取消或 pre-step 拒绝、未定价模型 shadowCost 保护与 local-prices.json 补价接缝；预算官只读其快照，不写配置、不做第二个阻断器。',
    install: BUDGET_GUARD_CONTRACT.package,
    maturity: 'stable',
});

export function parseVersion(value) {
    const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(String(value || '').trim());
    return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}
export function compareVersions(a, b) {
    const left = parseVersion(a); const right = parseVersion(b);
    if (!left || !right) return null;
    for (let i = 0; i < 3; i += 1) {
        if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
    }
    return 0;
}
export function checkBudgetGuardVersion(version) {
    if (!version) return { ok: false, reason: 'version unknown' };
    const low = compareVersions(version, BUDGET_GUARD_CONTRACT.minVersion);
    const high = compareVersions(version, BUDGET_GUARD_CONTRACT.maxExclusiveVersion);
    if (low === null || high === null) return { ok: false, reason: 'version is not semver' };
    if (low < 0) return { ok: false, reason: 'version ' + version + ' is below ' + BUDGET_GUARD_CONTRACT.minVersion };
    if (high >= 0) return { ok: false, reason: 'version ' + version + ' is outside the tested 0.5.x line' };
    return { ok: true, reason: '' };
}

function readLatestSnapshot(dir) {
    const files = listJson(dir).filter((file) => path.basename(file).startsWith('snapshots'));
    const parsed = [];
    for (const file of files) {
        const raw = readJson(file);
        if (!raw || typeof raw !== 'object' || raw.version !== BUDGET_GUARD_CONTRACT.snapshotSchema || !raw.sessions || typeof raw.sessions !== 'object') continue;
        parsed.push({ file, raw, savedAt: Number(raw.savedAt) || 0 });
    }
    parsed.sort((a, b) => b.savedAt - a.savedAt);
    return { files: files.length, latest: parsed[0] || null };
}

function normalizeSession(session) {
    const cost = Number.isFinite(Number(session.cost)) ? Number(session.cost) : 0;
    const shadowCost = Number.isFinite(Number(session.shadowCost)) ? Number(session.shadowCost) : 0;
    const totalTokens = Number.isFinite(Number(session.totalTokens)) ? Number(session.totalTokens) : 0;
    const unknownTokens = Number.isFinite(Number(session.unknownTokens)) ? Number(session.unknownTokens) : 0;
    const effectiveCost = Math.max(cost, shadowCost);
    return {
        sessionId: String(session.sessionId || ''),
        lastModel: typeof session.lastModel === 'string' ? session.lastModel : '',
        lastTier: typeof session.lastTier === 'string' ? session.lastTier : '',
        totalTokens, inputTokens: Number(session.inputTokens) || 0, outputTokens: Number(session.outputTokens) || 0,
        cost, shadowCost, effectiveCost, estimated: shadowCost > cost,
        unknownTokens, unknownModels: session.unknownModels && typeof session.unknownModels === 'object' ? { ...session.unknownModels } : {},
        steps: Number(session.steps) || 0, toolCalls: Number(session.toolCalls) || 0,
        turnsCompleted: Number(session.turnsCompleted) || 0, currentTurn: Number(session.currentTurn) || 0,
        priceWarnings: Array.isArray(session.priceWarnings) ? session.priceWarnings.filter((line) => typeof line === 'string').slice(0, 5) : [],
        source: 'dsh-budget-guard',
    };
}

export function collect({ env = process.env } = {}) {
    const profile = probePackage(env, BUDGET_GUARD_CONTRACT.package);
    const dir = path.join(homeDir(env), 'budget-guard');
    const versions = profile.installed ? checkBudgetGuardVersion(profile.version) : { ok: true, reason: '' };
    const snapshot = readLatestSnapshot(dir);
    const sessions = snapshot.latest ? Object.values(snapshot.latest.raw.sessions).filter((item) => item && typeof item === 'object').map(normalizeSession).sort((a, b) => Number(b.effectiveCost) - Number(a.effectiveCost)) : [];
    const summary = { sessionCount: sessions.length, totalCost: sessions.reduce((sum, item) => sum + item.cost, 0), totalShadowCost: sessions.reduce((sum, item) => sum + item.shadowCost, 0), unknownSessions: sessions.filter((item) => item.unknownTokens > 0).length, totalTokens: sessions.reduce((sum, item) => sum + item.totalTokens, 0) };
    let compatibility = 'compatible'; let error = '';
    if (profile.installed && !versions.ok) { compatibility = 'mismatch'; error = versions.reason; }
    else if (profile.installed && snapshot.files > 0 && !snapshot.latest) { compatibility = 'degraded'; error = 'snapshot files exist but none matches schema v' + BUDGET_GUARD_CONTRACT.snapshotSchema; }
    return {
        descriptor: { ...descriptor, installed: profile.installed, enabled: profile.enabled, version: profile.version, source: profile.source, compatibility, ...(error ? { error } : {}) },
        data: {
            available: Boolean(snapshot.latest),
            dir, snapshotFiles: snapshot.files,
            snapshotFile: snapshot.latest ? path.basename(snapshot.latest.file) : null,
            savedAt: snapshot.latest ? new Date(snapshot.latest.savedAt).toISOString() : null,
            snapshotSchema: BUDGET_GUARD_CONTRACT.snapshotSchema,
            sessions: sessions.slice(0, 30), summary,
            contract: BUDGET_GUARD_CONTRACT,
            writable: false, switchable: false,
            note: profile.installed ? (snapshot.latest ? 'read-only snapshot linked' : 'installed; waiting for first snapshot') : 'not installed',
        },
    };
}
