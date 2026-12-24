import path from 'node:path';
import { homeDir } from '../config.js';
import { listJson, readJson, probePackage, clampPct, buildDescriptor } from './shared.js';
import { canonicalSessionId, detectFoldMode, foldBudgetRecords, summarizeFolded } from '../folding.js';

export const id = 'budget-watch';
function normalizeLastGrant(task) {
    const grants = Array.isArray(task && task.grants) ? task.grants : [];
    const last = grants.length > 0 ? grants[grants.length - 1] : null;
    if (!last || typeof last !== 'object') return null;
    return {
        id: typeof last.id === 'string' ? last.id : null,
        tokens: Number.isFinite(Number(last.tokens)) ? Number(last.tokens) : null,
        at: typeof last.at === 'string' ? last.at : null,
        note: typeof last.note === 'string' ? last.note : '',
        origin: typeof last.origin === 'string' ? last.origin : '',
        syncId: typeof last.syncId === 'string' ? last.syncId : '',
    };
}
export const descriptor = buildDescriptor({
    id, name: '@dinwlooc/dsh-budget-watch', role: 'control+data',
    capabilities: ['budget-ledger','soft-control','thresholds','subagent-pass-through'],
    surface: ['storage'], testedVersion: '0.8.0',
    summary: '本地 warn-only token 预算看门狗；每会话一个 JSON ledger，记录授权、阈值与折算后的未命中缓存等价 token。',
    install: '@dinwlooc/dsh-budget-watch',
});

export function collect({ env = process.env, config = {}, sessionFilter = null } = {}) {
    const profile = probePackage(env, '@dinwlooc/dsh-budget-watch');
    const dir = path.join(homeDir(env), 'budget-watch');
    const stored = readJson(path.join(dir, 'config.json'));
    const storedThresholds = stored && Array.isArray(stored.thresholds) ? stored.thresholds.map(Number).filter((v) => Number.isFinite(v) && v > 0 && v <= 1) : [];
    const foldThresholds = storedThresholds.length > 0 ? [...new Set(storedThresholds)].sort((a, b) => a - b) : [0.6, 1.0];
    const records = [];
    const raws = [];
    for (const file of listJson(dir)) {
        const raw = readJson(file);
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
        if (raw.cost || raw.task) raws.push(raw);
        const sessionId = typeof raw.sessionId === 'string' && raw.sessionId ? raw.sessionId : path.basename(file, '.json');
        if (!raw.cost && !raw.task) continue;
        const cost = raw.cost && typeof raw.cost === 'object' ? raw.cost : {};
        const task = raw.task && typeof raw.task === 'object' ? raw.task : {};
        const weighted = Number.isFinite(Number(cost.weighted)) ? Number(cost.weighted) : 0;
        const quota = Number.isFinite(Number(cost.quota)) ? Number(cost.quota) : 0;
        const baseline = Number.isFinite(Number(task.baselineWeighted)) ? Number(task.baselineWeighted) : 0;
        const baselineQuota = Number.isFinite(Number(task.baselineCost && task.baselineCost.quota)) ? Number(task.baselineCost.quota) : 0;
        const usedWeighted = Math.max(0, weighted - baseline) + Math.max(0, quota - baselineQuota);
        const granted = Number.isFinite(Number(task.granted)) ? Number(task.granted) : 0;
        const pct = granted > 0 ? clampPct((usedWeighted / granted) * 100) : null;
        const models = raw.models && typeof raw.models === 'object' ? raw.models : {};
        const hit = Object.values(models).reduce((n, m) => n + (Number(m && m.hit) || 0), 0);
        const miss = Object.values(models).reduce((n, m) => n + (Number(m && m.miss) || 0), 0);
        const out = Object.values(models).reduce((n, m) => n + (Number(m && m.out) || 0), 0);
        const write = Object.values(models).reduce((n, m) => n + (Number(m && m.write) || 0), 0);
        records.push({
            sessionId,
            parentSession: typeof raw.parentSession === 'string' && raw.parentSession ? raw.parentSession : null,
            updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
            nativeUnit: 'weightedTokens',
            weighted, usedWeighted, granted, pct,
            billed: Number(cost.billed) || 0, quota, hitWeighted: Number(cost.hitWeighted) || 0,
            rawTokens: { hit, miss, out, write },
            active: granted > 0,
            overThreshold: pct !== null && pct >= 60,
            overBudget: pct !== null && pct >= 100,
            grants: Array.isArray(task.grants) ? task.grants.length : 0,
            lastGrant: normalizeLastGrant(task),
            source: 'budget-watch',
        });
    }
    let filteredOut = 0;
    if (typeof sessionFilter === 'function') {
        const byKey = new Map();
        for (const record of records) {
            const key = canonicalSessionId(record.sessionId);
            if (key) byKey.set(key, record);
        }
        const keepCache = new Map();
        const keep = (record, stack = new Set()) => {
            const key = canonicalSessionId(record.sessionId);
            if (keepCache.has(key)) return keepCache.get(key);
            if (stack.has(key)) return false;
            stack.add(key);
            let allowed = sessionFilter(record.sessionId) === true;
            if (!allowed) {
                const parentKey = canonicalSessionId(record.parentSession);
                const parent = parentKey && parentKey !== key ? byKey.get(parentKey) : null;
                if (parent) allowed = keep(parent, stack);
            }
            stack.delete(key);
            keepCache.set(key, allowed);
            return allowed;
        };
        const before = records.length;
        const kept = records.filter((record) => keep(record));
        filteredOut = before - kept.length;
        records.length = 0;
        records.push(...kept);
    }
    const foldMode = detectFoldMode(raws);
    const folded = foldBudgetRecords(records, { mode: foldMode.mode, dropOrphans: true, thresholds: foldThresholds });
    const summary = summarizeFolded(folded.records);
    return {
        descriptor: { ...descriptor, installed: profile.installed, enabled: profile.enabled, version: profile.version, source: profile.source, compatibility: 'compatible' },
        data: {
            available: folded.records.length > 0,
            dir,
            records: folded.records.slice(0, 30),
            filteredOut,
            hiddenOrphans: folded.hiddenOrphans,
            fold: { mode: folded.mode, reason: foldMode.reason },
            foldMode: { ...foldMode },
            caliber: {
                plugin: descriptor.name,
                budgetModel: 'per-session-overwrite',
                usedFormula: 'max(0, cost.weighted - baselineWeighted) + max(0, cost.quota - baselineCost.quota)',
                remainingFormula: 'max(0, granted - used)',
                thresholds: foldThresholds,
                thresholdsSource: storedThresholds.length > 0 ? 'settings' : 'defaults',
            },
            summary,
        },
    };
}

// Raw per-session ledger state for the budget sync module (no workspace filtering, no folding).
export function isInstalled({ env = process.env } = {}) { return probePackage(env, '@dinwlooc/dsh-budget-watch').installed === true; }
export function readSessionStates({ env = process.env } = {}) {
    const dir = path.join(homeDir(env), 'budget-watch');
    const out = {};
    for (const file of listJson(dir)) {
        const raw = readJson(file);
        if (!raw || typeof raw !== 'object' || Array.isArray(raw) || (!raw.cost && !raw.task)) continue;
        const sessionId = typeof raw.sessionId === 'string' && raw.sessionId ? raw.sessionId : path.basename(file, '.json');
        const cost = raw.cost && typeof raw.cost === 'object' ? raw.cost : {};
        const task = raw.task && typeof raw.task === 'object' ? raw.task : {};
        const weighted = Number.isFinite(Number(cost.weighted)) ? Number(cost.weighted) : 0;
        const quota = Number.isFinite(Number(cost.quota)) ? Number(cost.quota) : 0;
        const baseline = Number.isFinite(Number(task.baselineWeighted)) ? Number(task.baselineWeighted) : 0;
        const baselineQuota = Number.isFinite(Number(task.baselineCost && task.baselineCost.quota)) ? Number(task.baselineCost.quota) : 0;
        out[sessionId] = {
            sessionId,
            granted: Number.isFinite(Number(task.granted)) ? Number(task.granted) : 0,
            usedWeighted: Math.max(0, weighted - baseline) + Math.max(0, quota - baselineQuota),
            updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
            lastGrant: normalizeLastGrant(task),
        };
    }
    return out;
}
