// Provider-neutral five-dimension summary and optional cross-check framework.
// Primary source is the quality scorer (dsh-score); any future adapter exposing
// data.items[].dimensions can act as a supplementary verification source without
// changing this module or the UI.
export const SCORE_DIMENSION_IDS = Object.freeze(['install', 'maintenance', 'documentation', 'security', 'compliance']);

function normalizeTargetKey(value) {
    return String(value || '')
        .trim()
        .toLowerCase()
        .replace(/^github:/, '')
        .replace(/^git\+https?:\/\//, '')
        .replace(/^https?:\/\/github\.com\//, '')
        .replace(/\.git$/, '')
        .replace(/^\/+|\/+$/g, '');
}

function normalizeScoreDimensions(dimensions) {
    const out = {};
    for (const id of SCORE_DIMENSION_IDS) {
        const item = dimensions && typeof dimensions === 'object' ? dimensions[id] : null;
        out[id] = item && typeof item === 'object'
            ? { status: typeof item.status === 'string' ? item.status : 'unknown', score: typeof item.score === 'number' ? item.score : null }
            : { status: 'no-evidence', score: null };
    }
    return out;
}

function normalizeGenericDimensions(dimensions) {
    const out = {};
    if (!dimensions || typeof dimensions !== 'object') return out;
    for (const [id, item] of Object.entries(dimensions)) {
        if (!item || typeof item !== 'object') continue;
        const status = typeof item.status === 'string' ? item.status : (typeof item.result === 'string' ? item.result : 'unknown');
        out[id] = {
            status,
            result: typeof item.result === 'string' ? item.result : status,
            score: typeof item.score === 'number' ? item.score : null,
        };
    }
    return out;
}

function scoreEvidenceCount(dimensions) {
    return SCORE_DIMENSION_IDS.filter((id) => dimensions[id] && dimensions[id].status !== 'no-evidence').length;
}

function genericEvidenceCount(dimensions) {
    return Object.values(dimensions).filter((item) => item && item.status !== 'no-evidence').length;
}

export function buildFiveDimensionSummary(integrations = [], capturedAt = null) {
    const list = Array.isArray(integrations) ? integrations : [];
    const quality = list.find((item) => item && item.adapter && item.adapter.capability === 'quality') || null;
    const scoreRecords = quality && quality.data && Array.isArray(quality.data.scores) ? quality.data.scores : [];
    const supplementarySources = list.filter((item) => item && item.adapter && item.adapter.capability !== 'quality' && item.data && Array.isArray(item.data.items) && item.data.items.length > 0);
    const entries = new Map();
    const ensure = (key, label) => {
        if (!key) return null;
        if (!entries.has(key)) entries.set(key, { target: label || key, score: null, supplement: null });
        return entries.get(key);
    };
    for (const record of scoreRecords.slice(0, 50)) {
        if (!record || typeof record !== 'object') continue;
        const target = record.target && typeof record.target === 'object' && record.target.spec ? record.target.spec : String(record.target || '');
        const key = normalizeTargetKey(target);
        const entry = ensure(key, target);
        if (!entry) continue;
        entry.score = {
            target,
            total: typeof record.total === 'number' ? record.total : null,
            grade: typeof record.grade === 'string' ? record.grade : null,
            scoredAt: typeof record.scoredAt === 'string' ? record.scoredAt : null,
            dimensions: normalizeScoreDimensions(record.dimensions),
        };
    }
    for (const integration of supplementarySources) {
        const capability = integration.adapter.capability;
        for (const item of integration.data.items.slice(0, 50)) {
            if (!item || typeof item !== 'object') continue;
            const label = item.repo || item.target || item.name || '';
            const key = normalizeTargetKey(label);
            const entry = ensure(key, label);
            if (!entry) continue;
            entry.supplement = {
                provider: integration.name,
                capability,
                target: label,
                grade: typeof item.grade === 'string' ? item.grade : null,
                snapshot: typeof item.snapshot === 'string' ? item.snapshot : null,
                dimensions: normalizeGenericDimensions(item.dimensions),
            };
        }
    }
    const targets = [];
    for (const entry of entries.values()) {
        const scoreGrade = entry.score && entry.score.grade ? String(entry.score.grade).toUpperCase() : null;
        const supplementGrade = entry.supplement && entry.supplement.grade ? String(entry.supplement.grade).toUpperCase() : null;
        const sources = [];
        if (entry.score) sources.push('score');
        if (entry.supplement) sources.push('supplement');
        let status;
        if (sources.length === 0) status = 'no-data';
        else if (sources.length === 1) status = 'single-source';
        else if (!scoreGrade || scoreGrade === 'N/A') status = 'no-score-evidence';
        else status = scoreGrade === supplementGrade ? 'agree' : 'conflict';
        targets.push({
            target: entry.target,
            score: entry.score,
            supplement: entry.supplement,
            crossCheck: {
                status,
                sources,
                grade: { score: scoreGrade, supplement: supplementGrade },
                compared: ['grade'],
                scoreEvidence: entry.score ? scoreEvidenceCount(entry.score.dimensions) : 0,
                supplementEvidence: entry.supplement ? genericEvidenceCount(entry.supplement.dimensions) : 0,
            },
        });
    }
    targets.sort((a, b) => String(a.target).localeCompare(String(b.target)));
    return {
        schema: 'dsh-security-officer/five-dimension-summary@1',
        capturedAt,
        sources: {
            quality: quality ? { name: quality.name, available: Boolean(quality.data && quality.data.available), cli: quality.data && quality.data.cli ? quality.data.cli : null } : null,
            supplementary: supplementarySources.map((item) => ({ name: item.name, capability: item.adapter.capability, available: Boolean(item.data && item.data.available) })),
        },
        targets,
    };
}
