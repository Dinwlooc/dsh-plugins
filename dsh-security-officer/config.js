// Security-officer configuration: defaults, validation and storage delegate to the inlined officer-kit config kernel.
import { createConfigStore, resolveHomeDir, configFileFor, readJsonFile, writeAtomicJson } from './lib/officer-kit/index.js';
import { MESSAGES } from './messages.js';
import { DEFAULT_RISK_WEIGHTS, validateRiskWeights } from './risk.js';
import { TEST_PATH_DEFAULTS, TEST_MARKER_DEFAULT } from './audit.js';

export const CATEGORY_IDS = Object.freeze(['network', 'shell', 'fs', 'env', 'eval']);
export const DEFAULTS = Object.freeze({
    enabled: true,
    patchesEnabled: true,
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
    privacyTestPaths: TEST_PATH_DEFAULTS,
    privacyTestMarker: TEST_MARKER_DEFAULT,
    watchedPlugins: Object.freeze([
        'dsh-score',
        'dsh-dashcam',
        'dsh-defend',
        'dsh-plugin-airlock',
        '@toryn899/dsh-plugin-trust',
    ]),
});
export const CONFIG_KEYS = Object.freeze(Object.keys(DEFAULTS));
export const SETTINGS_FIELDS = Object.freeze([
    { key: 'enabled', type: 'boolean', description: 'Enable the security_audit tool. When false, security_audit returns a disabled result.' },
    { key: 'patchesEnabled', type: 'boolean', description: 'Enable the declarative local patch channel. Individual patches remain disabled until explicitly enabled with their matching sha256.' },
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
    { key: 'privacyTestPaths', type: 'stringList', description: 'Directory names treated as test directories for the explicit // privacy-test annotation channel.' },
    { key: 'privacyTestMarker', type: 'string', description: 'Same-line comment marker that, together with a test-directory path, classifies a confirmed test string.' },
    { key: 'watchedPlugins', type: 'stringList', description: 'Plugin package names observed by unified checks; matrix-mode adapters are linked, others are listed as suggested installs.' },
]);

const SETTINGS_META = Object.freeze(Object.fromEntries(SETTINGS_FIELDS.map((field) => [field.key, field])));
const STORE_MESSAGES = Object.freeze({
    unknownKey: MESSAGES.unknownKey,
    invalidValue: MESSAGES.invalidValue,
    writeDenied: MESSAGES.readOnlyDenied,
});

export function homeDir(env = process.env) {
    return resolveHomeDir(env);
}

export function configFile(home) {
    return configFileFor(home, 'security-officer');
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
        case 'patchesEnabled':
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
        case 'privacyTestPaths': {
            if (!Array.isArray(value) || value.length === 0) return { ok: false, error: 'expected non-empty list of directory names' };
            const out = [];
            for (const item of value) {
                if (typeof item !== 'string' || item.trim() === '' || /[\\/]/.test(item)) return { ok: false, error: 'expected non-empty list of directory names' };
                const normalized = item.trim().toLowerCase();
                if (!out.includes(normalized)) out.push(normalized);
            }
            return { ok: true, value: out };
        }
        case 'privacyTestMarker': {
            if (typeof value !== 'string' || value.trim() === '') return { ok: false, error: 'expected non-empty string' };
            return { ok: true, value: value.trim() };
        }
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
    return readJsonFile(configFile(home), {});
}

export function writePersisted(home, values) {
    writeAtomicJson(configFile(home), values);
}

export function createConfigState(rawConfig = {}, env = process.env) {
    const fields = CONFIG_KEYS.map((key) => ({
        key,
        defaultValue: DEFAULTS[key],
        validate: (value) => validateField(key, value),
        meta: SETTINGS_META[key] || {},
    }));
    const store = createConfigStore({
        dirName: 'security-officer',
        fields,
        rawConfig,
        env,
        messages: STORE_MESSAGES,
    });
    return {
        home: store.home,
        dirName: store.dirName,
        configFile: store.configFile,
        config: store.config,
        defaults: store.defaults,
        sources: store.sources,
        keys: store.keys,
        validateField: store.validateField,
        readPersisted: store.readPersisted,
        writePersisted: store.writePersisted,
        set: store.set,
        describeFields: store.describeFields,
        describe: store.describe,
    };
}

export function describeFields(state) {
    if (state && typeof state.describeFields === 'function') return state.describeFields();
    return SETTINGS_FIELDS.map((field) => ({
        ...field,
        value: state.config[field.key],
        defaultValue: DEFAULTS[field.key],
        source: state.sources[field.key],
    }));
}
