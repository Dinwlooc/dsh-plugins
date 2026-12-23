// dsh-score storage-domain collector with schema compatibility checks and CLI diagnostics.
import fs from 'node:fs';
import path from 'node:path';
import { homeDir, readJson } from './shared.js';
import { checkScoreCli } from './cli.js';

function normalizeDimensions(dimensions) {
    const out = {};
    for (const id of ['install', 'maintenance', 'documentation', 'security', 'compliance']) {
        const item = dimensions && dimensions[id];
        out[id] = item && typeof item === 'object'
            ? { status: typeof item.status === 'string' ? item.status : 'unknown', score: typeof item.score === 'number' ? item.score : null }
            : { status: 'no-evidence', score: null };
    }
    return out;
}

export function collectScore(env) {
    const cli = checkScoreCli(env || process.env);
    const file = path.join(homeDir(env), 'storages', 'score.json');
    let exists = false;
    try { exists = fs.existsSync(file); } catch { exists = false; }
    if (!exists) return { available: false, count: 0, latest: null, scores: [], cli };
    const parsed = readJson(file);
    if (parsed === null) return { available: false, incompatible: true, reason: 'score storage is not valid JSON', count: 0, latest: null, scores: [], cli };
    const tables = parsed && typeof parsed === 'object' ? parsed.tables : null;
    if (!tables || typeof tables !== 'object' || Array.isArray(tables) || !tables.scores || typeof tables.scores !== 'object' || Array.isArray(tables.scores)) {
        return { available: false, incompatible: true, reason: 'score storage schema changed: tables.scores missing', count: 0, latest: null, scores: [], cli };
    }
    const records = [];
    const seen = new Set();
    const visit = (value, depth) => {
        if (depth > 6 || value === null || typeof value !== 'object') return;
        if (Array.isArray(value)) { for (const item of value) visit(item, depth + 1); return; }
        if (value.target && typeof value.total === 'number' && typeof value.grade === 'string' && value.dimensions && typeof value.dimensions === 'object') {
            const id = typeof value.scoreId === 'string' ? value.scoreId : JSON.stringify([value.target, value.scoredAt]);
            if (!seen.has(id)) { seen.add(id); records.push(value); }
            return;
        }
        for (const child of Object.values(value)) visit(child, depth + 1);
    };
    visit(parsed, 0);
    if (records.length === 0) {
        if (Object.keys(tables.scores).length > 0) return { available: false, incompatible: true, reason: 'score record schema changed', count: 0, latest: null, scores: [], cli };
        return { available: true, count: 0, latest: null, scores: [], cli };
    }
    records.sort((a, b) => String(b.scoredAt || '').localeCompare(String(a.scoredAt || '')));
    const scores = records.slice(0, 50).map((record) => ({
        scoreId: typeof record.scoreId === 'string' ? record.scoreId : null,
        target: record.target && typeof record.target.spec === 'string' ? record.target.spec : String(record.target),
        targetKind: record.target && typeof record.target.kind === 'string' ? record.target.kind : null,
        total: record.total,
        grade: record.grade,
        scoredAt: String(record.scoredAt || ''),
        dimensions: normalizeDimensions(record.dimensions),
    }));
    const latest = scores[0];
    return {
        available: true,
        count: records.length,
        latest,
        scores,
        cli,
    };
}

/** Contribute one install/maintenance/documentation/security/compliance source per score record. */
export function collectScoreDimensionSources(item) {
    const data = item && item.data;
    const scores = data && Array.isArray(data.scores) ? data.scores : [];
    const out = [];
    for (const record of scores) {
        if (!record || typeof record !== 'object') continue;
        const target = record.target && typeof record.target === 'object' && typeof record.target.spec === 'string' ? record.target.spec : (typeof record.target === 'string' ? record.target : '');
        if (!target) continue;
        const observedAt = typeof record.scoredAt === 'string' ? record.scoredAt : null;
        const grade = typeof record.grade === 'string' ? record.grade : null;
        const targetKind = typeof record.targetKind === 'string' ? record.targetKind : null;
        const targetHints = {};
        if (targetKind === 'repo') targetHints.repo = target;
        else if (targetKind === 'npm') targetHints.packageName = target;
        const dimensions = record.dimensions && typeof record.dimensions === 'object' ? record.dimensions : {};
        for (const [dimension, dim] of Object.entries(dimensions)) {
            if (!dim || typeof dim !== 'object') continue;
            out.push({
                provider: item.name,
                capability: item.adapter && typeof item.adapter.capability === 'string' ? item.adapter.capability : 'quality',
                target,
                targetHints,
                dimension,
                status: typeof dim.status === 'string' ? dim.status : 'unknown',
                score: typeof dim.score === 'number' ? dim.score : null,
                grade,
                observedAt,
            });
        }
    }
    return out;
}
