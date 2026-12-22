import fs from 'node:fs';
import path from 'node:path';
import { convertBudget } from './convert.js';
import { DEFAULTS } from './config.js';

export const BUILTIN_SCHEMES = Object.freeze([
    { id: 'soft-budget-watch', name: '软性提醒（budget-watch）', controller: 'budget-watch', mode: 'soft', scope: 'session', nativeUnit: 'weightedTokens', description: 'warn-only token 预算看门狗，不阻断请求或工具。' },
    { id: 'hard-budget-guard', name: '硬熔断（dsh-budget-guard-plugin）', controller: 'dsh-budget-guard', mode: 'hard-stop', scope: 'session', nativeUnit: 'CNY', description: '会话级金额/Token 硬熔断；预算官只读其快照并转写预算方案，不写其配置、不做第二个阻断器。' },
]);

export function stateFile(home) { return path.join(home, 'budget-officer', 'schemes.json'); }
export function readSchemeState(env, home) {
    try {
        const parsed = JSON.parse(fs.readFileSync(stateFile(home), 'utf8'));
        if (parsed && typeof parsed === 'object' && typeof parsed.activeSchemeId === 'string') return parsed;
    } catch { /* default below */ }
    return { activeSchemeId: 'soft-budget-watch', updatedAt: null, advisory: true };
}
export function writeSchemeState(home, value) {
    const file = stateFile(home); fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
    try { fs.writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', 'utf8'); fs.renameSync(temp, file); }
    catch (error) { try { fs.unlinkSync(temp); } catch {} throw error; }
}

export function listSchemes({ env, adapters = [], config = {} } = {}) {
    const home = (config && config._home) || (env && env._home) || null;
    const state = home ? readSchemeState(env, home) : { activeSchemeId: 'soft-budget-watch', updatedAt: null, advisory: true };
    return {
        activeSchemeId: state.activeSchemeId,
        updatedAt: state.updatedAt || null,
        advisory: true,
        schemes: BUILTIN_SCHEMES.map((scheme) => {
            const adapter = adapters.find((a) => a.id === scheme.controller || a.name === scheme.controller);
            const installed = Boolean(adapter && adapter.installed);
            const switchable = Boolean(adapter && adapter.switchable === true && installed);
            return { ...scheme, installed, switchable, available: installed, active: state.activeSchemeId === scheme.id };
        }),
    };
}

export function previewScheme({ schemeId, amount, unit, env, adapters = [], config = {} } = {}) {
    const scheme = BUILTIN_SCHEMES.find((s) => s.id === schemeId);
    if (!scheme) return { ok: false, error: 'unknown scheme: ' + String(schemeId) };
    const policy = config && config.conversionPolicy === 'conservative' ? 'conservative' : 'estimate';
    const converted = convertBudget({ amount, unit, config, targetUnit: { unit: scheme.nativeUnit }, policy });
    if (!converted.ok) return converted;
    const conservative = convertBudget({ amount, unit, config, targetUnit: { unit: scheme.nativeUnit }, policy: 'conservative' });
    const adapter = adapters.find((a) => a.id === scheme.controller || a.name === scheme.controller);
    return {
        ok: true,
        scheme: { ...scheme, installed: Boolean(adapter && adapter.installed), switchable: Boolean(adapter && adapter.installed && adapter.switchable === true) },
        native: converted.native,
        conservativeNative: conservative.ok ? conservative.native : null,
        display: converted.display,
        equivalents: converted.equivalents,
        assumptions: converted.assumptions,
        confidence: 'estimate',
        canApply: Boolean(adapter && adapter.installed && adapter.switchable === true),
        advisoryOnly: !(adapter && adapter.installed && adapter.switchable === true),
        message: adapter && adapter.installed
            ? (adapter.switchable === true ? 'adapter reports runtime write capability; ready for controlled switch' : 'adapter is installed but runtime write contract is not enabled; this preview is advisory')
            : 'target controller is not installed; shown as a suggested scheme',
    };
}

export function applyScheme({ schemeId, env, home, adapters = [], config = {} } = {}) {
    const preview = previewScheme({ schemeId, amount: 1, unit: 'CNY', env, adapters, config });
    if (!preview.ok) return preview;
    const state = { ...readSchemeState(env, home), activeSchemeId: schemeId, updatedAt: new Date().toISOString() };
    writeSchemeState(home, state);
    return { ok: true, activeSchemeId: schemeId, appliedToPlugin: preview.canApply, advisoryOnly: !preview.canApply, updatedAt: state.updatedAt, scheme: preview.scheme, message: preview.canApply ? 'scheme selected' : 'scheme recorded as advisory; target plugin runtime write is not enabled yet' };
}
