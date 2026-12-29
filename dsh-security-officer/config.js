// Security-officer configuration: defaults, validation and storage delegate to the inlined officer-kit config kernel.
import { createConfigStore, resolveHomeDir, configFileFor, readJsonFile, writeAtomicJson } from './lib/officer-kit/index.js';
import { MESSAGES } from './messages.js';
import { DEFAULT_UPDATE_AGENT, UPDATE_AGENT_IDS, isUpdateAgentId } from './update-agents/index.js';

export const DEFAULTS = Object.freeze({
    enabled: true,
    patchesEnabled: true,
    updateAgent: DEFAULT_UPDATE_AGENT,
    recoveryEnabled: true,
    recoveryWindowHours: 24,
    recoveryAutoApprove: false,
    recoveryRemindMinutes: 30,
    profile: '',
    updateCheckTtlSeconds: 1800,
    sentinelRefreshOnIdle: true,
    sentinelRefreshTtlSeconds: 1800,
    sentinelPanelWaitMs: 6000,
    backfillEnabled: true,
    backfillMaxTargets: 10,
    watchedPlugins: Object.freeze([
        'dsh-score',
        'dsh-dashcam',
        'dsh-defend',
        'dsh-plugin-airlock',
        '@toryn899/dsh-plugin-trust',
        '@dinwlooc/dsh-open-source-sentinel',
        'dsh-aupdate',
    ]),
});
export const CONFIG_KEYS = Object.freeze(Object.keys(DEFAULTS));
export const SETTINGS_FIELDS = Object.freeze([
    { key: 'enabled', type: 'boolean', description: 'Master switch for security-officer tools. When false, checks return a disabled result.' },
    { key: 'patchesEnabled', type: 'boolean', description: 'Enable the declarative local patch channel. Individual patches remain disabled until explicitly enabled with their matching sha256.' },
    { key: 'updateAgent', type: 'string', enum: [...UPDATE_AGENT_IDS], description: 'Which update agent the officer presents as selected: host uses the built-in host pluginManager path; aupdate is a single-direction read-only adapter for the third-party dsh-aupdate updater. The kernel still aggregates every available agent and dedupes items, display only.' },
    { key: 'recoveryEnabled', type: 'boolean', description: 'Safety net after automatic updates: offer a pending recovery decision (one-click rollback to the previous version) when a plugin installed by a linked updater is still enabled but its own runtime entry failed with a concrete error. Packages held off by a switch, gatekeeper (e.g. review-after-update) or the host version gate are never treated as update failures.' },
    { key: 'recoveryWindowHours', type: 'integer', min: 1, max: 168, description: 'Only automatic-update records younger than this many hours are considered for a recovery decision.' },
    { key: 'recoveryAutoApprove', type: 'boolean', description: 'Fully automatic mode: approve the same recovery decisions automatically (same rollback path and record as a manual approval) instead of waiting for the operator.' },
    { key: 'recoveryRemindMinutes', type: 'integer', min: 0, max: 1440, description: 'Minutes before a pending recovery decision reminder pops again after dismissal; 0 pops it once only.' },
    { key: 'profile', type: 'string', description: 'Profile name to inspect when DSH_PROFILE_DIR and DSH_PROFILE are unset.' },
    { key: 'updateCheckTtlSeconds', type: 'integer', min: 0, max: 86400, description: 'Automatic version-check switch: >0 enables event-driven checks on first read and host plugin changes; 0 disables automatic checks.' },
    { key: 'sentinelRefreshOnIdle', type: 'boolean', description: 'Allow the linked open-source sentinel service to be refreshed when the agent becomes idle.' },
    { key: 'sentinelRefreshTtlSeconds', type: 'integer', min: 0, max: 86400, description: 'Minimum seconds between idle sentinel refreshes; 0 allows every idle event.' },
    { key: 'sentinelPanelWaitMs', type: 'integer', min: 0, max: 60000, description: 'Maximum milliseconds the panel-open overview waits for the linked open-source sentinel local check; 0 returns immediately and relies on the SSE refresh.' },
    { key: 'backfillEnabled', type: 'boolean', description: 'Offer the read-only "Backfill security info" action and its /score fallback commands. It never invokes plugin tools from the panel.' },
    { key: 'backfillMaxTargets', type: 'integer', min: 1, max: 100, description: 'Maximum number of gap targets listed by the backfill action; each target yields one /score command.' },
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
    let n;
    if (typeof value === 'number') n = value;
    else if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) n = Number(value.trim());
    else return undefined;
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
        case 'updateAgent':
            return isUpdateAgentId(value) ? { ok: true, value } : { ok: false, error: 'expected one of: ' + UPDATE_AGENT_IDS.join(', ') };
        case 'recoveryEnabled':
            return typeof value === 'boolean' ? { ok: true, value } : { ok: false, error: 'expected boolean' };
        case 'recoveryWindowHours': {
            const v = clampInt(value, 1, 168);
            return v === undefined ? { ok: false, error: 'expected integer between 1 and 168' } : { ok: true, value: v };
        }
        case 'recoveryAutoApprove':
            return typeof value === 'boolean' ? { ok: true, value } : { ok: false, error: 'expected boolean' };
        case 'recoveryRemindMinutes': {
            const v = clampInt(value, 0, 1440);
            return v === undefined ? { ok: false, error: 'expected integer between 0 and 1440' } : { ok: true, value: v };
        }
        case 'profile': {
            if (typeof value !== 'string') return { ok: false, error: 'expected string' };
            return { ok: true, value: value.trim() };
        }
        case 'updateCheckTtlSeconds': {
            const v = clampInt(value, 0, 86400);
            return v === undefined ? { ok: false, error: 'expected integer between 0 and 86400' } : { ok: true, value: v };
        }
        case 'sentinelRefreshOnIdle':
            return typeof value === 'boolean' ? { ok: true, value } : { ok: false, error: 'expected boolean' };
        case 'sentinelRefreshTtlSeconds': {
            const v = clampInt(value, 0, 86400);
            return v === undefined ? { ok: false, error: 'expected integer between 0 and 86400' } : { ok: true, value: v };
        }
        case 'backfillEnabled':
            return typeof value === 'boolean' ? { ok: true, value } : { ok: false, error: 'expected boolean' };
        case 'backfillMaxTargets': {
            const v = clampInt(value, 1, 100);
            return v === undefined ? { ok: false, error: 'expected integer between 1 and 100' } : { ok: true, value: v };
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
