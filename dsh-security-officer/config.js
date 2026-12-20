import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MESSAGES, render } from './messages.js';
import { DEFAULT_RISK_WEIGHTS, validateRiskWeights } from './risk.js';

export const CATEGORY_IDS = Object.freeze(['network', 'shell', 'fs', 'env', 'eval']);
export const DEFAULTS = Object.freeze({
    enabled: true,
    maxFiles: 400,
    maxFileBytes: 1024 * 1024,
    maxDepth: 6,
    maxHitsPerCategory: 5,
    categories: Object.freeze([...CATEGORY_IDS]),
    scanExtensions: Object.freeze(['.js', '.cjs', '.mjs', '.ts']),
    profile: '',
    includePrerelease: false,
    updateCheckTtlSeconds: 1800,
    riskWeights: DEFAULT_RISK_WEIGHTS,
    watchedPlugins: Object.freeze([
        'dsh-cert-mcp',
        'dsh-score',
        'dsh-dashcam',
        'dsh-defend',
        'dsh-plugin-airlock',
    ]),
});
export const CONFIG_KEYS = Object.freeze(Object.keys(DEFAULTS));
export const SETTINGS_FIELDS = Object.freeze([
    { key: 'enabled', type: 'boolean', description: 'Enable the security_audit tool. When false, security_audit returns a disabled result.' },
    { key: 'maxFiles', type: 'integer', min: 1, max: 5000, description: 'Maximum source files read per package.' },
    { key: 'maxFileBytes', type: 'integer', min: 256, max: 10 * 1024 * 1024, description: 'Skip files larger than this many bytes.' },
    { key: 'maxDepth', type: 'integer', min: 0, max: 12, description: 'Maximum directory depth below the package root.' },
    { key: 'maxHitsPerCategory', type: 'integer', min: 1, max: 100, description: 'Maximum files recorded per capability category.' },
    { key: 'categories', type: 'stringList', options: CATEGORY_IDS, description: 'Capability categories to scan.' },
    { key: 'scanExtensions', type: 'stringList', description: 'File extensions treated as source files.' },
    { key: 'profile', type: 'string', description: 'Profile name to scan when DSH_PROFILE_DIR and DSH_PROFILE are unset.' },
    { key: 'includePrerelease', type: 'boolean', description: 'Allow prerelease versions when choosing the latest update target.' },
    { key: 'updateCheckTtlSeconds', type: 'integer', min: 0, max: 86400, description: 'Automatic version-check switch: >0 enables event-driven checks on first read and host plugin changes; 0 disables automatic checks.' },
    { key: 'riskWeights', type: 'object', description: 'Risk score weights by capability category (fs, env, shell, eval, network purposes local/update/remote/unknown) and hostError; split into low and high risk gauges.' },
    { key: 'watchedPlugins', type: 'stringList', description: 'Plugin package names observed by unified checks; matrix-mode adapters are linked, others are listed as suggested installs.' },
]);

export function homeDir(env = process.env) {
    const value = env && env.DSH_HOME;
    if (typeof value === 'string' && value.length > 0) return value;
    return path.join(os.homedir(), '.dsh');
}

export function configFile(home) {
    return path.join(home, 'security-officer', 'config.json');
}

function clampInt(value, min, max) {
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n)) return undefined;
    const rounded = Math.round(n);
    if (rounded !== n || rounded < min || rounded > max) return undefined;
    return rounded;
}

function stringList(value, options) {
    if (!Array.isArray(value) || value.length === 0) return undefined;
    const out = [];
    for (const item of value) {
        if (typeof item !== 'string' || item.length === 0) return undefined;
        const normalized = options ? item : item.startsWith('.') ? item : null;
        if (normalized === null || normalized === undefined) return undefined;
        if (options && !options.includes(normalized)) return undefined;
        if (!out.includes(normalized)) out.push(normalized);
    }
    return out;
}

/** @returns {{ok:true,value:any}|{ok:false,error:string}} */
export function validateField(key, value) {
    switch (key) {
        case 'enabled':
            return typeof value === 'boolean' ? { ok: true, value } : { ok: false, error: 'expected boolean' };
        case 'maxFiles': {
            const v = clampInt(value, 1, 5000);
            return v === undefined ? { ok: false, error: 'expected integer between 1 and 5000' } : { ok: true, value: v };
        }
        case 'maxFileBytes': {
            const v = clampInt(value, 256, 10 * 1024 * 1024);
            return v === undefined ? { ok: false, error: 'expected integer between 256 and 10485760' } : { ok: true, value: v };
        }
        case 'maxDepth': {
            const v = clampInt(value, 0, 12);
            return v === undefined ? { ok: false, error: 'expected integer between 0 and 12' } : { ok: true, value: v };
        }
        case 'maxHitsPerCategory': {
            const v = clampInt(value, 1, 100);
            return v === undefined ? { ok: false, error: 'expected integer between 1 and 100' } : { ok: true, value: v };
        }
        case 'categories': {
            const v = stringList(value, CATEGORY_IDS);
            return v === undefined ? { ok: false, error: 'expected non-empty list drawn from ' + CATEGORY_IDS.join(', ') } : { ok: true, value: v };
        }
        case 'scanExtensions': {
            const v = stringList(value, null);
            return v === undefined ? { ok: false, error: 'expected non-empty list of extensions starting with dot' } : { ok: true, value: v };
        }
        case 'profile': {
            if (typeof value !== 'string') return { ok: false, error: 'expected string' };
            return { ok: true, value: value.trim() };
        }
        case 'includePrerelease':
            return typeof value === 'boolean' ? { ok: true, value } : { ok: false, error: 'expected boolean' };
        case 'updateCheckTtlSeconds': {
            const v = clampInt(value, 0, 86400);
            return v === undefined ? { ok: false, error: 'expected integer between 0 and 86400' } : { ok: true, value: v };
        }
        case 'riskWeights':
            return validateRiskWeights(value);
        case 'watchedPlugins': {
            if (!Array.isArray(value) || value.length === 0) return { ok: false, error: 'expected non-empty list of package names' };
            const out = [];
            for (const item of value) {
                if (typeof item !== 'string' || item.trim() === '') return { ok: false, error: 'expected non-empty list of package names' };
                if (!out.includes(item.trim())) out.push(item.trim());
            }
            return { ok: true, value: out };
        }
        default:
            return { ok: false, error: 'unknown key' };
    }
}

export function readPersisted(home) {
    try {
        const parsed = JSON.parse(fs.readFileSync(configFile(home), 'utf8'));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {};
    }
}

export function writePersisted(home, values) {
    const file = configFile(home);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
    try {
        fs.writeFileSync(temp, JSON.stringify(values, null, 2) + '\n', 'utf8');
        fs.renameSync(temp, file);
    } catch (error) {
        try { fs.unlinkSync(temp); } catch { /* best effort */ }
        throw error;
    }
}

export function createConfigState(rawConfig = {}, env = process.env) {
    const home = homeDir(env);
    const config = { ...DEFAULTS, categories: [...DEFAULTS.categories], scanExtensions: [...DEFAULTS.scanExtensions], riskWeights: { ...DEFAULTS.riskWeights, network: { ...DEFAULTS.riskWeights.network } }, watchedPlugins: [...DEFAULTS.watchedPlugins] };
    const sources = Object.fromEntries(CONFIG_KEYS.map((key) => [key, 'default']));
    const apply = (patch, source) => {
        if (!patch || typeof patch !== 'object') return;
        for (const key of CONFIG_KEYS) {
            if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
            const checked = validateField(key, patch[key]);
            if (checked.ok) {
                config[key] = key === 'riskWeights' ? { ...checked.value, network: { ...checked.value.network } } : checked.value;
                sources[key] = source;
            }
        }
    };
    apply(rawConfig, 'config');
    apply(readPersisted(home), 'persisted');
    return {
        home,
        config,
        sources,
        set(key, value) {
            if (!CONFIG_KEYS.includes(key)) {
                return { ok: false, error: render(MESSAGES.unknownKey, { key: String(key) }) };
            }
            const checked = validateField(key, value);
            if (!checked.ok) {
                return { ok: false, error: render(MESSAGES.invalidValue, { key, reason: checked.error }) };
            }
            const stored = readPersisted(home);
            stored[key] = checked.value;
            try {
                writePersisted(home, stored);
            } catch (error) {
                return { ok: false, error: render(MESSAGES.readOnlyDenied, { reason: String(error && error.message ? error.message : error) }) };
            }
            const readBack = readPersisted(home);
            if (!Object.prototype.hasOwnProperty.call(readBack, key)) {
                return { ok: false, error: render(MESSAGES.readOnlyDenied, { reason: 'read-back failed' }) };
            }
            config[key] = key === 'riskWeights' ? { ...checked.value, network: { ...checked.value.network } } : checked.value;
            sources[key] = 'persisted';
            return { ok: true, key, value: checked.value, source: 'persisted' };
        },
    };
}

export function describeFields(state) {
    return SETTINGS_FIELDS.map((field) => ({
        ...field,
        value: state.config[field.key],
        defaultValue: DEFAULTS[field.key],
        source: state.sources[field.key],
    }));
}
