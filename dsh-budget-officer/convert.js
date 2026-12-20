import { DEFAULTS } from './config.js';

export const UNITS = Object.freeze(['CNY','USD','weightedTokens','rawTokens']);

function cf(config) {
    return {
        displayCurrency: config && config.displayCurrency ? config.displayCurrency : DEFAULTS.displayCurrency,
        cnyPerUsd: Number.isFinite(Number(config && config.cnyPerUsd)) ? Number(config.cnyPerUsd) : DEFAULTS.cnyPerUsd,
        weightedPriceCnyPerMillion: Number.isFinite(Number(config && config.weightedPriceCnyPerMillion)) ? Number(config.weightedPriceCnyPerMillion) : DEFAULTS.weightedPriceCnyPerMillion,
        ratios: config && config.weightedRatios ? { ...DEFAULTS.weightedRatios, ...config.weightedRatios } : { ...DEFAULTS.weightedRatios },
    };
}

export function convertBudget({ amount, unit, config = {}, targetUnit, policy } = {}) {
    const numeric = Number(amount);
    if (!Number.isFinite(numeric) || numeric <= 0) return { ok: false, error: 'amount must be a positive number' };
    if (!UNITS.includes(unit)) return { ok: false, error: 'unit must be one of ' + UNITS.join(', ') };
    const c = cf(config);
    const miss = c.ratios.miss > 0 ? c.ratios.miss : 1;
    let cny; let weighted; let raw;
    if (unit === 'CNY') cny = numeric;
    else if (unit === 'USD') cny = numeric * c.cnyPerUsd;
    else if (unit === 'weightedTokens') weighted = numeric;
    else if (unit === 'rawTokens') { raw = numeric; weighted = raw * miss; }
    if (weighted === undefined && cny !== undefined) weighted = (cny / c.weightedPriceCnyPerMillion) * 1e6;
    if (cny === undefined) cny = (weighted / 1e6) * c.weightedPriceCnyPerMillion;
    if (raw === undefined) raw = weighted / miss;
    const conservative = policy === 'conservative' || Boolean(targetUnit && targetUnit.conservative);
    const factor = conservative ? 1.25 : 1;
    let nativeUnit = targetUnit && typeof targetUnit === 'object' ? targetUnit.unit : targetUnit;
    if (!nativeUnit) nativeUnit = c.displayCurrency;
    let nativeValue;
    if (nativeUnit === 'CNY') nativeValue = cny * factor;
    else if (nativeUnit === 'USD') nativeValue = (cny / c.cnyPerUsd) * factor;
    else if (nativeUnit === 'weightedTokens') nativeValue = weighted / factor;
    else if (nativeUnit === 'rawTokens') nativeValue = raw / factor;
    else return { ok: false, error: 'unsupported target unit: ' + String(nativeUnit) };
    if (nativeUnit === 'weightedTokens' || nativeUnit === 'rawTokens') nativeValue = Math.ceil(nativeValue);
    else nativeValue = Math.round(nativeValue * 100) / 100;
    const assumptions = [
        'weighted price = ' + c.weightedPriceCnyPerMillion + ' CNY / 1M weighted tokens',
        'weighted ratios: hit=' + c.ratios.hit + ', miss=' + c.ratios.miss + ', out=' + c.ratios.out + ', write=' + c.ratios.write,
        'CNY/USD = ' + c.cnyPerUsd,
        conservative ? 'conservative buffer factor = 1.25' : 'estimate conversion without safety buffer',
    ];
    return {
        ok: true,
        input: { amount: numeric, unit },
        native: { value: nativeValue, unit: nativeUnit },
        display: c.displayCurrency === 'USD' ? { value: Math.round((cny / c.cnyPerUsd) * 100) / 100, unit: 'USD' } : { value: Math.round(cny * 100) / 100, unit: 'CNY' },
        equivalents: { CNY: Math.round(cny * 100) / 100, USD: Math.round((cny / c.cnyPerUsd) * 100) / 100, weightedTokens: Math.round(weighted), rawTokens: Math.round(raw) },
        policy: conservative ? 'conservative' : 'estimate',
        confidence: 'estimate',
        assumptions,
    };
}
