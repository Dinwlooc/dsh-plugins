import path from 'node:path';
import { homeDir } from '../config.js';
import { listJson, readJson, probePackage, clampPct, buildDescriptor } from './shared.js';

export const id = 'budget-watch';
export const descriptor = buildDescriptor({
    id, name: '@dinwlooc/dsh-budget-watch', role: 'control+data',
    capabilities: ['budget-ledger','soft-control','thresholds','subagent-pass-through'],
    surface: ['storage'], testedVersion: '0.8.0',
    summary: '本地 warn-only token 预算看门狗；每会话一个 JSON ledger，记录授权、阈值与折算后的未命中缓存等价 token。',
    install: '@dinwlooc/dsh-budget-watch',
});

export function collect({ env = process.env, config = {} } = {}) {
    const profile = probePackage(env, '@dinwlooc/dsh-budget-watch');
    const dir = path.join(homeDir(env), 'budget-watch');
    const records = [];
    for (const file of listJson(dir)) {
        const raw = readJson(file);
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
        const sessionId = typeof raw.sessionId === 'string' && raw.sessionId ? raw.sessionId : path.basename(file, '.json');
        if (!raw.cost && !raw.task) continue;
        const cost = raw.cost && typeof raw.cost === 'object' ? raw.cost : {};
        const task = raw.task && typeof raw.task === 'object' ? raw.task : {};
        const weighted = Number.isFinite(Number(cost.weighted)) ? Number(cost.weighted) : 0;
        const baseline = Number.isFinite(Number(task.baselineWeighted)) ? Number(task.baselineWeighted) : 0;
        const usedWeighted = Math.max(0, weighted - baseline);
        const granted = Number.isFinite(Number(task.granted)) ? Number(task.granted) : 0;
        const pct = granted > 0 ? clampPct((usedWeighted / granted) * 100) : null;
        const models = raw.models && typeof raw.models === 'object' ? raw.models : {};
        const hit = Object.values(models).reduce((n, m) => n + (Number(m && m.hit) || 0), 0);
        const miss = Object.values(models).reduce((n, m) => n + (Number(m && m.miss) || 0), 0);
        const out = Object.values(models).reduce((n, m) => n + (Number(m && m.out) || 0), 0);
        const write = Object.values(models).reduce((n, m) => n + (Number(m && m.write) || 0), 0);
        records.push({
            sessionId,
            updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
            nativeUnit: 'weightedTokens',
            weighted, usedWeighted, granted, pct,
            billed: Number(cost.billed) || 0, quota: Number(cost.quota) || 0, hitWeighted: Number(cost.hitWeighted) || 0,
            rawTokens: { hit, miss, out, write },
            active: granted > 0,
            overThreshold: pct !== null && pct >= 60,
            overBudget: pct !== null && pct >= 100,
            grants: Array.isArray(task.grants) ? task.grants.length : 0,
            source: 'budget-watch',
        });
    }
    records.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    const totalGranted = records.reduce((n, r) => n + r.granted, 0);
    const totalUsed = records.reduce((n, r) => n + r.usedWeighted, 0);
    return {
        descriptor: { ...descriptor, installed: profile.installed, enabled: profile.enabled, version: profile.version, source: profile.source },
        data: {
            available: records.length > 0,
            dir,
            records: records.slice(0, 30),
            summary: {
                sessions: records.length,
                totalGranted,
                totalUsedWeighted: totalUsed,
                totalWeighted: records.reduce((n, r) => n + r.weighted, 0),
                overThreshold: records.filter((r) => r.overThreshold).length,
                overBudget: records.filter((r) => r.overBudget).length,
                usedPct: totalGranted > 0 ? clampPct((totalUsed / totalGranted) * 100) : null,
            },
        },
    };
}
