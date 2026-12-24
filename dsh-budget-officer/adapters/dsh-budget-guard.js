import fs from 'node:fs';
import path from 'node:path';
import { homeDir } from '../config.js';
import { listJson, readJson, probePackage, buildDescriptor } from './shared.js';

export const id = 'dsh-budget-guard';

// Compatibility contract for dsh-budget-guard-plugin@0.5.x. The link reads the plugin's
// cold-start snapshot and owns one write surface: per-session budget sync (manual grant
// broadcast) through the plugin's own workbench action or /budget command channel.
export const BUDGET_GUARD_CONTRACT = Object.freeze({
    schema: 'dsh-budget-guard-plugin/contract@1',
    package: 'dsh-budget-guard-plugin',
    testedVersion: '0.5.1',
    minVersion: '0.5.0',
    maxExclusiveVersion: '0.6.0',
    snapshotSchema: 2,
    routes: Object.freeze(['/dsh-budget/state','/dsh-budget/config','/dsh-budget/prices','/dsh-budget/workbench/stats','/dsh-budget/workbench/sessions','/dsh-budget/action','/dsh-budget/workbench/action']),
    configKeys: Object.freeze(['budgetAmount','tokenBudget','currency','warnRatio','interceptRatio','interceptMode','enforceAtPreStep','enableSnapshot','snapshotPath','maxGrantedPercent','manualHardStopRatio']),
    writeMode: 'budget-sync',
    budgetSync: Object.freeze({
        routes: Object.freeze(['/dsh-budget/workbench/action']),
        commands: Object.freeze(['/budget both <amount> <tokens>']),
        scope: 'per-session budget override only; never config, unlock/lock or abort',
    }),
});

export const descriptor = buildDescriptor({
    id, name: 'dsh-budget-guard-plugin', role: 'control+data',
    capabilities: ['session-budget-stop','agent-cancel','pre-step-reject','manual-approve','shadow-cost','local-price-overrides','session-snapshot','budget-sync-write'],
    surface: ['routes:/dsh-budget/state','routes:/dsh-budget/config','routes:/dsh-budget/prices','storage:$DSH_HOME/budget-guard/snapshots.*.json'],
    testedVersion: BUDGET_GUARD_CONTRACT.testedVersion,
    summary: '会话级硬熔断：金额与 Token 双线预算，预警/拦截阈值、auto 取消或 pre-step 拒绝、未定价模型 shadowCost 保护与 local-prices.json 补价接缝；预算官只读其快照，并仅在适配层经会话预算写入通道同步手动拨款，不写配置、不做第二个阻断器。',
    install: BUDGET_GUARD_CONTRACT.package,
    maturity: 'stable',
});

export function isInstalled({ env = process.env } = {}) { const p = probePackage(env, BUDGET_GUARD_CONTRACT.package); return p.installed === true; }
export function isEnabled({ env = process.env } = {}) { const p = probePackage(env, BUDGET_GUARD_CONTRACT.package); return p.installed === true && p.enabled === true; }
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
        overrideAmount: Number(session.override && session.override.amount) || 0,
        overrideTokens: Number(session.override && session.override.tokens) || 0,
        guardDisabled: session.guardDisabled === true,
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
            writable: true, switchable: false,
            note: profile.installed ? (snapshot.latest ? 'snapshot linked; budget sync write enabled' : 'installed; waiting for first snapshot') : 'not installed',
        },
    };
}

// Latest per-session guard state across the instance snapshot files (largest savedAt wins).
export function readSessionStates({ env = process.env } = {}) {
    const dir = path.join(homeDir(env), 'budget-guard');
    const parsed = [];
    for (const file of listJson(dir)) {
        if (!path.basename(file).startsWith('snapshots')) continue;
        const raw = readJson(file);
        if (!raw || typeof raw !== 'object' || raw.version !== BUDGET_GUARD_CONTRACT.snapshotSchema || !raw.sessions || typeof raw.sessions !== 'object') continue;
        parsed.push({ raw, savedAt: Number(raw.savedAt) || 0 });
    }
    parsed.sort((a, b) => b.savedAt - a.savedAt);
    const out = {};
    for (const { raw, savedAt } of parsed) {
        for (const [key, session] of Object.entries(raw.sessions)) {
            if (out[key] || !session || typeof session !== 'object') continue;
            const override = session.override && typeof session.override === 'object' ? session.override : {};
            out[key] = {
                sessionId: String(session.sessionId || key),
                override: { amount: Number(override.amount) || 0, tokens: Number(override.tokens) || 0 },
                guardDisabled: session.guardDisabled === true,
                cost: Number(session.cost) || 0,
                shadowCost: Number(session.shadowCost) || 0,
                totalTokens: Number(session.totalTokens) || 0,
                unknownModels: session.unknownModels && typeof session.unknownModels === 'object' ? { ...session.unknownModels } : {},
                savedAt,
            };
        }
    }
    return out;
}

// Budget sync write channel (adaptation layer only): prefer the live-agent /budget command,
// fall back to the loopback workbench action for cold sessions. Never writes snapshot files.
export async function writeSessionBudget({ sessionId, amount, tokens, host = '', commands, agents, fetchImpl, config = {} } = {}) {
    const id = typeof sessionId === 'string' ? sessionId : '';
    if (!id) return { ok: false, channel: 'none', error: 'missing-session' };
    const amt = Math.round(Number(amount) * 100) / 100;
    const tok = Math.max(0, Math.round(Number(tokens)));
    if (!(amt > 0) || !Number.isFinite(tok)) return { ok: false, channel: 'none', error: 'invalid-budget' };
    const line = '/budget both ' + amt + ' ' + tok;
    let agent;
    try { agent = agents && typeof agents.get === 'function' ? agents.get(id) : undefined; } catch { agent = undefined; }
    if (agent && commands && typeof commands.execute === 'function') {
        try {
            const controller = typeof AbortController === 'function' ? new AbortController() : null;
            await commands.execute(agent, line, [], controller ? controller.signal : undefined);
            return { ok: true, channel: 'command', line };
        } catch { /* fall through to loopback HTTP */ }
    }
    const target = /^(?:127\.0\.0\.1|localhost):\d{1,5}$/.test(String(host || '')) ? String(host) : '';
    if (!target) return { ok: false, channel: 'none', error: 'guard route host unavailable' };
    const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
    if (!doFetch) return { ok: false, channel: 'http', error: 'fetch unavailable' };
    try {
        const response = await doFetch('http://' + target + '/dsh-budget/workbench/action', {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ sessionId: id, action: 'set-budget', amount: amt, tokens: tok }),
        });
        const body = await response.json().catch(() => null);
        const first = body && Array.isArray(body.results) ? body.results[0] : null;
        if (!response.ok || !body || body.ok === false || (first && first.ok === false)) {
            return { ok: false, channel: 'http', status: response.status, error: (first && first.error) || (body && body.error) || ('HTTP ' + response.status) };
        }
        return { ok: true, channel: 'http', line };
    } catch (error) {
        return { ok: false, channel: 'http', error: String(error && error.message ? error.message : error) };
    }
}

// Aggregate unpriced model names reported by guard snapshots (model -> observed count).
export function readUnknownModels({ env = process.env } = {}) {
    const states = readSessionStates({ env });
    const out = {};
    for (const state of Object.values(states)) {
        const unknown = state && state.unknownModels && typeof state.unknownModels === 'object' ? state.unknownModels : {};
        for (const [model, count] of Object.entries(unknown)) {
            const n = Number(count) || 0;
            if (!model || n <= 0) continue;
            out[model] = (out[model] || 0) + n;
        }
    }
    return out;
}

function mergeLocalPriceFile({ home, models }) {
    const file = path.join(home, 'budget-guard', 'local-prices.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let doc = {};
    try { const parsed = JSON.parse(fs.readFileSync(file, 'utf8')); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) doc = parsed; } catch { /* new file */ }
    const existing = doc.models && typeof doc.models === 'object' && !Array.isArray(doc.models) ? { ...doc.models } : {};
    let written = 0; let skipped = 0;
    for (const [name, price] of Object.entries(models || {})) {
        if (existing[name] && typeof existing[name] === 'object') { skipped += 1; continue; }
        existing[name] = { peak: { ...(price.peak || {}) }, offpeak: { ...(price.offpeak || {}) } };
        written += 1;
    }
    if (written > 0) {
        doc.models = existing;
        const temp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
        fs.writeFileSync(temp, JSON.stringify(doc, null, 2) + '\n', 'utf8'); fs.renameSync(temp, file);
    }
    return { file, written, skipped };
}

// Price assist write channel (adaptation layer only): try guard's official local-price save route
// (hot reload), then fall back to writing guard's documented local-prices.json atomically
// (effective at guard's next load). Never writes snapshot files.
export async function writeLocalPrices({ models, host = '', env = process.env, fetchImpl, allowFileFallback = true } = {}) {
    if (!models || typeof models !== 'object' || Object.keys(models).length === 0) return { ok: false, channel: 'none', error: 'empty-models' };
    let httpError = '';
    const target = /^(?:127\.0\.0\.1|localhost):\d{1,5}$/.test(String(host || '')) ? String(host) : '';
    const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
    if (target && doFetch) {
        try {
            const response = await doFetch('http://' + target + '/dsh-budget/prices/save', {
                method: 'POST',
                headers: { 'content-type': 'application/json', accept: 'application/json' },
                body: JSON.stringify({ models }),
            });
            const body = await response.json().catch(() => null);
            if (response.ok && body && body.ok !== false) {
                return { ok: true, channel: 'http', hot: true, written: Number(body.written) || Object.keys(models).length, localPath: body.localPath || '', prices: body.prices || null };
            }
            httpError = (body && (body.error || body.message)) || ('HTTP ' + response.status);
        } catch (error) { httpError = String(error && error.message ? error.message : error); }
    } else if (!target) httpError = 'guard route host unavailable';
    else httpError = 'fetch unavailable';
    if (allowFileFallback !== true) return { ok: false, channel: target ? 'http' : 'none', error: httpError, ...(target ? { degradedReason: httpError } : {}) };
    try {
        const home = homeDir(env);
        if (!home) return { ok: false, channel: 'file', error: 'guard home unavailable' };
        const merged = mergeLocalPriceFile({ home, models });
        return { ok: true, channel: 'file', hot: false, written: merged.written, skipped: merged.skipped, localPath: merged.file, ...(httpError ? { degradedReason: httpError } : {}) };
    } catch (error) {
        return { ok: false, channel: 'file', error: String(error && error.message ? error.message : error) };
    }
}

// Guard command channel helper (adaptation layer only): /budget amount commands, unlock and
// reset-snapshot against a live agent. Never writes snapshots or calls other plugin tools.
export async function runGuardCommand({ sessionId, line, commands, agents } = {}) {
    const id = typeof sessionId === 'string' ? sessionId : '';
    if (!id) return { ok: false, channel: 'command', error: 'missing-session' };
    if (typeof line !== 'string' || !line.startsWith('/budget ')) return { ok: false, channel: 'command', error: 'invalid-command' };
    let agent; try { agent = agents && typeof agents.get === 'function' ? agents.get(id) : undefined; } catch { agent = undefined; }
    if (!agent || !commands || typeof commands.execute !== 'function') return { ok: false, channel: 'command', error: 'no-live-agent' };
    try {
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        await commands.execute(agent, line, [], controller ? controller.signal : undefined);
        return { ok: true, channel: 'command', line };
    } catch (error) {
        return { ok: false, channel: 'command', error: String(error && error.message ? error.message : error) };
    }
}
