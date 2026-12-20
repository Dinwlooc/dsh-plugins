import fs from 'node:fs';
import path from 'node:path';

export const CONFIG_KEYS = ['enabled','displayCurrency','cnyPerUsd','refreshIntervalSec','conversionPolicy','weightedPriceCnyPerMillion','weightedRatios','watchedPlugins','enableModelsDev'];
export const DEFAULTS = Object.freeze({
    enabled: true,
    displayCurrency: 'CNY',
    cnyPerUsd: 7.2,
    refreshIntervalSec: 60,
    conversionPolicy: 'estimate',
    weightedPriceCnyPerMillion: 2,
    weightedRatios: { hit: 0, miss: 1, out: 2, write: 1 },
    enableModelsDev: true,
    watchedPlugins: ['dsh-cost-meter','@dinwlooc/dsh-budget-watch','dsh-gemini-quota','dsh-os-quota','dsh-cost-gate','dsh-budget-guard'],
});

export function homeDir(env = process.env) {
    if (env && typeof env.DSH_HOME === 'string' && env.DSH_HOME !== '') return env.DSH_HOME;
    return path.join(env && env.USERPROFILE ? env.USERPROFILE : (env && env.HOME ? env.HOME : '.'), '.dsh');
}
export function profileDir(env = process.env) {
    if (env && typeof env.DSH_PROFILE_DIR === 'string' && env.DSH_PROFILE_DIR !== '') return env.DSH_PROFILE_DIR;
    const name = env && typeof env.DSH_PROFILE === 'string' ? env.DSH_PROFILE : '';
    return name ? path.join(homeDir(env), 'profiles', name) : '';
}
export function configFile(home) { return path.join(home, 'budget-officer', 'config.json'); }

function clampNumber(value, min, max) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) return undefined;
    return value;
}
export function validateField(key, value) {
    switch (key) {
        case 'enabled': return typeof value === 'boolean' ? { ok: true, value } : { ok: false, error: 'expected boolean' };
        case 'displayCurrency': return value === 'CNY' || value === 'USD' ? { ok: true, value } : { ok: false, error: 'expected CNY or USD' };
        case 'cnyPerUsd': { const v = clampNumber(value, 0.1, 100); return v === undefined ? { ok: false, error: 'expected number between 0.1 and 100' } : { ok: true, value: v }; }
        case 'refreshIntervalSec': { const v = clampNumber(value, 15, 3600); return v === undefined || !Number.isInteger(v) ? { ok: false, error: 'expected integer between 15 and 3600' } : { ok: true, value: v }; }
        case 'conversionPolicy': return value === 'estimate' || value === 'conservative' ? { ok: true, value } : { ok: false, error: 'expected estimate or conservative' };
        case 'weightedPriceCnyPerMillion': { const v = clampNumber(value, 0.01, 10000); return v === undefined ? { ok: false, error: 'expected number between 0.01 and 10000' } : { ok: true, value: v }; }
        case 'weightedRatios': {
            if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: 'expected object with hit/miss/out/write' };
            const out = {};
            for (const k of ['hit','miss','out','write']) {
                const v = clampNumber(value[k] === undefined ? DEFAULTS.weightedRatios[k] : value[k], 0, 100);
                if (v === undefined) return { ok: false, error: 'expected non-negative number for ' + k };
                out[k] = v;
            }
            return { ok: true, value: out };
        }
        case 'enableModelsDev': return typeof value === 'boolean' ? { ok: true, value } : { ok: false, error: 'expected boolean' };
        case 'watchedPlugins': {
            if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) return { ok: false, error: 'expected array of package names' };
            return { ok: true, value: [...new Set(value.map((s) => s.trim()).filter(Boolean))] };
        }
        default: return { ok: false, error: 'unknown key' };
    }
}

export function readPersisted(home) {
    try { const parsed = JSON.parse(fs.readFileSync(configFile(home), 'utf8')); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}; } catch { return {}; }
}
export function writePersisted(home, values) {
    const file = configFile(home); fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
    try { fs.writeFileSync(temp, JSON.stringify(values, null, 2) + '\n', 'utf8'); fs.renameSync(temp, file); }
    catch (error) { try { fs.unlinkSync(temp); } catch {} throw error; }
}

export function createConfigState(rawConfig = {}, env = process.env) {
    const home = homeDir(env);
    const config = { ...DEFAULTS, weightedRatios: { ...DEFAULTS.weightedRatios }, watchedPlugins: [...DEFAULTS.watchedPlugins] };
    const sources = Object.fromEntries(CONFIG_KEYS.map((key) => [key, 'default']));
    const apply = (patch, source) => {
        if (!patch || typeof patch !== 'object') return;
        for (const key of CONFIG_KEYS) {
            if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
            const checked = validateField(key, patch[key]);
            if (checked.ok) { config[key] = key === 'weightedRatios' ? { ...checked.value } : (key === 'watchedPlugins' ? [...checked.value] : checked.value); sources[key] = source; }
        }
    };
    apply(rawConfig, 'config');
    apply(readPersisted(home), 'persisted');
    return {
        home, config, sources,
        set(key, value) {
            if (!CONFIG_KEYS.includes(key)) return { ok: false, error: 'unknown key: ' + String(key) };
            const checked = validateField(key, value);
            if (!checked.ok) return { ok: false, error: checked.error };
            config[key] = key === 'weightedRatios' ? { ...checked.value } : (key === 'watchedPlugins' ? [...checked.value] : checked.value);
            const stored = readPersisted(home); stored[key] = config[key]; writePersisted(home, stored); sources[key] = 'persisted';
            return { ok: true, key, value: config[key], source: sources[key] };
        },
        describe() {
            return { keys: CONFIG_KEYS.map((key) => ({ key, value: config[key], default: DEFAULTS[key], source: sources[key] })), home };
        },
    };
}
