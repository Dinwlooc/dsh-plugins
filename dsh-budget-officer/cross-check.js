import { estimateCostFromMatch, matchModel } from './pricing.js';

/**
 * Cross-check usage rows against models.dev pricing and cache statistics.
 * Ledger cost > 0 stays authoritative; a zero-cost row is supplemented only
 * when a probable models.dev identity is found, otherwise flagged insufficient.
 */
export function crossCheckModels(models = [], catalog = [], config = {}) {
    const entries = Array.isArray(catalog) ? catalog : (catalog && Array.isArray(catalog.entries) ? catalog.entries : []);
    const summary = { total: models.length, ledger: 0, verified: 0, divergent: 0, supplemented: 0, insufficient: 0, ledgerOnly: 0 };
    const out = models.map((model) => {
        const buckets = {
            inputTokens: Number(model.inputTokens) || 0,
            outputTokens: Number(model.outputTokens) || 0,
            cacheReadTokens: Number(model.cacheReadTokens) || 0,
            cacheWriteTokens: Number(model.cacheWriteTokens) || 0,
        };
        const promptTotal = buckets.inputTokens + buckets.cacheReadTokens + buckets.cacheWriteTokens;
        const cacheHitRate = promptTotal > 0 ? buckets.cacheReadTokens / promptTotal : null;
        const ledgerCost = Number(model.cost) || 0;
        const providerHint = /antigravity|agy/i.test(String(model.provider || '')) ? 'google' : model.provider;
        const match = matchModel(providerHint, model.model, entries);
        const estimate = match ? estimateCostFromMatch(buckets, match, config) : null;
        let status;
        let finalCost = ledgerCost;
        let deltaPct = null;
        let peakAdjusted = false;
        if (ledgerCost > 0) {
            if (estimate) {
                deltaPct = ledgerCost > 0 ? ((estimate.cny - ledgerCost) / ledgerCost) * 100 : null;
                const high = config.peakEnabled === true && model.peakTiered === true ? estimate.cny * Math.max(1, Number(model.peakRatio) || 1) : estimate.cny;
                const inPeakRange = high > estimate.cny && ledgerCost >= estimate.cny * 0.9 && ledgerCost <= high * 1.1;
                const deltaLimit = Number.isFinite(Number(config.crossCheckDeltaPct)) ? Number(config.crossCheckDeltaPct) : 50;
                if (Math.abs(deltaPct) <= deltaLimit) status = 'verified';
                else if (inPeakRange) { status = 'verified'; peakAdjusted = true; }
                else status = 'divergent';
            } else status = 'ledger-only';
        } else if (estimate) {
            status = 'supplemented';
            finalCost = estimate.cny;
        } else status = 'insufficient';
        if (status === 'verified') summary.verified += 1;
        else if (status === 'divergent') summary.divergent += 1;
        else if (status === 'supplemented') summary.supplemented += 1;
        else if (status === 'insufficient') summary.insufficient += 1;
        else if (status === 'ledger-only') summary.ledgerOnly += 1;
        if (ledgerCost > 0) summary.ledger += 1;
        return {
            ...model,
            cacheHitRate,
            pricingMatch: match,
            estimateCostCny: estimate ? estimate.cny : null,
            estimateCostUsd: estimate ? estimate.usd : null,
            estimateConfidence: estimate ? estimate.confidence : null,
            costFinalCny: finalCost,
            costDeltaPct: deltaPct,
            peakAdjusted,
            crossCheck: status,
        };
    });
    return { models: out, summary };
}
