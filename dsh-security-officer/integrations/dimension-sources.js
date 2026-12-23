// Provider-neutral dimension source adapter registry for the five-dimension summary.
// Adapters contribute observations for any dimension; the pure core aggregates targets.
import { collectAirlockDimensionSources } from './airlock.js';
import { collectScoreDimensionSources } from './score.js';

const DIMENSION_SOURCE_PROVIDERS = new Map();

export function registerDimensionSourceProvider(collectorKey, provider) {
    if (typeof collectorKey !== 'string' || collectorKey === '' || typeof provider !== 'function') return () => {};
    DIMENSION_SOURCE_PROVIDERS.set(collectorKey, provider);
    return () => { if (DIMENSION_SOURCE_PROVIDERS.get(collectorKey) === provider) DIMENSION_SOURCE_PROVIDERS.delete(collectorKey); };
}

registerDimensionSourceProvider('airlock', collectAirlockDimensionSources);
registerDimensionSourceProvider('score', collectScoreDimensionSources);

function genericDimensionSources(integration) {
    const data = integration && integration.data;
    const items = data && Array.isArray(data.items) ? data.items : [];
    const out = [];
    for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const target = typeof item.repo === 'string' ? item.repo : (typeof item.target === 'string' ? item.target : (typeof item.name === 'string' ? item.name : ''));
        if (!target) continue;
        const observedAt = typeof item.observedAt === 'string' ? item.observedAt : (typeof item.checkedAt === 'string' ? item.checkedAt : null);
        const targetHints = {};
        if (typeof item.repo === 'string' && item.repo !== '') targetHints.repo = item.repo;
        if (typeof item.packageName === 'string' && item.packageName !== '') targetHints.packageName = item.packageName;
        else if (typeof item.name === 'string' && item.name !== '') targetHints.name = item.name;
        const dimensions = item.dimensions && typeof item.dimensions === 'object' ? item.dimensions : {};
        for (const [dimension, dim] of Object.entries(dimensions)) {
            if (!dim || typeof dim !== 'object') continue;
            const status = typeof dim.status === 'string' ? dim.status : (typeof dim.result === 'string' ? dim.result : 'unknown');
            out.push({
                provider: integration.name,
                capability: integration.adapter && typeof integration.adapter.capability === 'string' ? integration.adapter.capability : null,
                target,
                targetHints,
                dimension,
                status,
                score: typeof dim.score === 'number' ? dim.score : null,
                grade: typeof item.grade === 'string' ? item.grade : null,
                observedAt,
            });
        }
    }
    return out;
}

export function collectDimensionSources(integrations = []) {
    const list = Array.isArray(integrations) ? integrations : [];
    const out = [];
    for (const integration of list) {
        if (!integration || typeof integration !== 'object') continue;
        const collectorKey = integration.adapter && typeof integration.adapter.collector === 'string' ? integration.adapter.collector : null;
        const provider = collectorKey ? DIMENSION_SOURCE_PROVIDERS.get(collectorKey) : null;
        let observations = [];
        if (typeof provider === 'function') {
            try { observations = provider(integration) || []; } catch { observations = []; }
        } else {
            observations = genericDimensionSources(integration);
        }
        for (const observation of observations) {
            if (observation && typeof observation === 'object') out.push(observation);
        }
    }
    return out;
}
