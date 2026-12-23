// Pure five-dimension aggregation core: adapters supply standard observations plus an optional
// target catalog; this module never imports an adapter or knows plugin-specific names.
export const SCORE_DIMENSION_IDS = Object.freeze(['install', 'maintenance', 'documentation', 'security', 'compliance']);
const DIMENSION_ID_SET = new Set(SCORE_DIMENSION_IDS);

function normalizeTargetKey(value) {
    return String(value || '')
        .trim()
        .toLowerCase()
        .replace(/^npm:/, '')
        .replace(/^github:/, '')
        .replace(/^git\+/, '')
        .replace(/^git@github\.com:/, '')
        .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//, '')
        .replace(/\.git$/, '')
        .replace(/^\/+|\/+$/g, '');
}

function normalizeVerdict(status) {
    const text = String(status || '').trim().toLowerCase();
    if (text === 'pass' || text === 'ok' || text === 'clean') return 'pass';
    if (text === 'warn' || text === 'warning' || text === 'partial' || text === 'review') return 'warn';
    if (text === 'fail' || text === 'failed' || text === 'error' || text === 'block' || text === 'blocked' || text === 'fail-fast' || text === 'install-fail') return 'fail';
    return null;
}

function orderedDimensionIds(ids) {
    const standard = SCORE_DIMENSION_IDS.filter((id) => ids.includes(id));
    const extra = ids.filter((id) => !DIMENSION_ID_SET.has(id)).sort((a, b) => a.localeCompare(b));
    return [...standard, ...extra];
}

function normalizeSource(observation) {
    const verdict = normalizeVerdict(observation.status);
    if (verdict === null) return null;
    return {
        provider: typeof observation.provider === 'string' && observation.provider !== '' ? observation.provider : 'unknown',
        capability: typeof observation.capability === 'string' && observation.capability !== '' ? observation.capability : null,
        target: typeof observation.target === 'string' ? observation.target : '',
        status: typeof observation.status === 'string' && observation.status !== '' ? observation.status : 'unknown',
        verdict,
        score: typeof observation.score === 'number' && Number.isFinite(observation.score) ? observation.score : null,
        grade: typeof observation.grade === 'string' && observation.grade !== '' ? observation.grade : null,
        observedAt: typeof observation.observedAt === 'string' && observation.observedAt !== '' ? observation.observedAt : null,
    };
}

function newerObservation(current, candidate) {
    if (!current) return true;
    if (!candidate.observedAt) return false;
    if (!current.observedAt) return true;
    return candidate.observedAt > current.observedAt;
}

function observationTokens(observation) {
    const tokens = [];
    const push = (value) => {
        if (typeof value !== 'string') return;
        const token = normalizeTargetKey(value);
        if (token && !tokens.includes(token)) tokens.push(token);
    };
    push(observation.target);
    const hints = observation.targetHints && typeof observation.targetHints === 'object' ? observation.targetHints : {};
    push(hints.repo);
    push(hints.packageName);
    push(hints.name);
    return tokens;
}

function buildAliasIndex(targetCatalog) {
    const aliasMap = new Map();
    const ambiguous = new Set();
    const entries = new Map();
    for (const entry of Array.isArray(targetCatalog) ? targetCatalog : []) {
        if (!entry || typeof entry !== 'object') continue;
        const targetId = typeof entry.targetId === 'string' && entry.targetId.trim() !== '' ? entry.targetId.trim() : '';
        if (!targetId) continue;
        const label = typeof entry.target === 'string' && entry.target.trim() !== '' ? entry.target.trim() : targetId;
        const rawAliases = [entry.target, ...(Array.isArray(entry.aliases) ? entry.aliases : [])].filter((value) => typeof value === 'string' && value.trim() !== '');
        entries.set(targetId, { targetId, target: label, aliases: new Set(rawAliases) });
        for (const raw of rawAliases) {
            const token = normalizeTargetKey(raw);
            if (!token || ambiguous.has(token)) continue;
            const existing = aliasMap.get(token);
            if (existing && existing.targetId !== targetId) { ambiguous.add(token); aliasMap.delete(token); continue; }
            if (!existing) aliasMap.set(token, { targetId, target: label });
        }
    }
    return { aliasMap, entries };
}

function resolveIdentity(observation, aliasMap) {
    for (const token of observationTokens(observation)) {
        const hit = aliasMap.get(token);
        if (hit) return { targetId: hit.targetId, target: hit.target };
    }
    const key = normalizeTargetKey(observation.target);
    return { targetId: key, target: null };
}

export function aggregateFiveDimensions({ observations = [], targetCatalog = [], capturedAt = null } = {}) {
    const { aliasMap, entries: catalogEntries } = buildAliasIndex(targetCatalog);
    const entries = new Map();
    const providers = new Map();
    for (const observation of Array.isArray(observations) ? observations : []) {
        if (!observation || typeof observation !== 'object') continue;
        const dimension = typeof observation.dimension === 'string' ? observation.dimension.trim() : '';
        if (!dimension) continue;
        const source = normalizeSource(observation);
        if (!source) continue;
        const identity = resolveIdentity(observation, aliasMap);
        if (!identity.targetId) continue;
        let entry = entries.get(identity.targetId);
        if (!entry) {
            entry = { targetId: identity.targetId, target: identity.target, labels: new Set(), aliases: new Set(), dimensions: new Map() };
            entries.set(identity.targetId, entry);
        }
        if (typeof observation.target === 'string' && observation.target.trim() !== '') entry.labels.add(observation.target.trim());
        const hints = observation.targetHints && typeof observation.targetHints === 'object' ? observation.targetHints : {};
        for (const hint of [hints.repo, hints.packageName, hints.name]) if (typeof hint === 'string' && hint.trim() !== '') entry.aliases.add(hint.trim());
        let byProvider = entry.dimensions.get(dimension);
        if (!byProvider) { byProvider = new Map(); entry.dimensions.set(dimension, byProvider); }
        if (newerObservation(byProvider.get(source.provider), source)) byProvider.set(source.provider, source);
        let provider = providers.get(source.provider);
        if (!provider) { provider = { name: source.provider, capability: source.capability, dimensions: new Set(), targets: new Set() }; providers.set(source.provider, provider); }
        if (!provider.capability && source.capability) provider.capability = source.capability;
        provider.dimensions.add(dimension);
        provider.targets.add(identity.targetId);
    }
    for (const [targetId, entry] of entries) {
        const catalog = catalogEntries.get(targetId);
        if (catalog) {
            if (!entry.target) entry.target = catalog.target;
            for (const alias of catalog.aliases) entry.aliases.add(alias);
        }
        if (!entry.target) entry.target = [...entry.labels].sort((a, b) => a.localeCompare(b))[0] || targetId;
    }
    const allDimensionIds = new Set(SCORE_DIMENSION_IDS);
    for (const entry of entries.values()) for (const dimension of entry.dimensions.keys()) allDimensionIds.add(dimension);
    const dimensionIds = orderedDimensionIds([...allDimensionIds]);
    const targets = [];
    for (const entry of entries.values()) {
        const presentIds = orderedDimensionIds([...entry.dimensions.keys()]);
        const dimensions = {};
        for (const dimensionId of dimensionIds) {
            const byProvider = entry.dimensions.get(dimensionId);
            const sources = byProvider ? [...byProvider.values()].sort((a, b) => a.provider.localeCompare(b.provider)) : [];
            let status;
            let verdict;
            let score;
            if (sources.length === 0) {
                status = 'no-evidence';
                verdict = null;
                score = null;
            } else if (sources.length === 1) {
                status = 'single-source';
                verdict = sources[0].verdict;
                score = sources[0].score;
            } else {
                const verdicts = new Set(sources.map((source) => source.verdict));
                const agree = verdicts.size === 1;
                status = agree ? 'agree' : 'conflict';
                verdict = agree ? sources[0].verdict : 'mixed';
                const scores = sources.map((source) => source.score).filter((value) => typeof value === 'number');
                score = scores.length > 0 ? Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length) : null;
            }
            dimensions[dimensionId] = {
                status,
                verdict,
                score,
                sources,
                crossCheck: {
                    status,
                    providers: sources.map((source) => source.provider),
                    results: sources.map((source) => ({ provider: source.provider, verdict: source.verdict, status: source.status, score: source.score })),
                },
            };
        }
        const states = presentIds.map((id) => dimensions[id].crossCheck.status);
        const overall = states.includes('conflict') ? 'conflict' : states.includes('agree') ? 'agree' : states.includes('single-source') ? 'single-source' : 'no-evidence';
        targets.push({
            targetId: entry.targetId,
            target: entry.target,
            aliases: [...entry.aliases].sort((a, b) => a.localeCompare(b)),
            dimensionIds: presentIds,
            dimensions,
            crossCheck: {
                status: overall,
                dimensions: Object.fromEntries(presentIds.map((id) => [id, dimensions[id].crossCheck.status])),
            },
        });
    }
    targets.sort((a, b) => String(a.targetId).localeCompare(String(b.targetId)));
    const sources = [...providers.values()]
        .map((provider) => ({
            name: provider.name,
            capability: provider.capability,
            dimensions: orderedDimensionIds([...provider.dimensions]),
            targetCount: provider.targets.size,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    return {
        schema: 'dsh-security-officer/five-dimension-summary@2',
        capturedAt,
        dimensionIds,
        sources,
        targets,
    };
}
