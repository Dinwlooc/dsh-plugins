// Officer integration kit - schema-driven config kernel and atomic JSON storage.
// Canonical source: dsh-plugins/shared/officer-kit. Every local officer plugin
// inlines these files under lib/officer-kit/; do not fork logic per plugin.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const OFFICER_KIT_VERSION = '1.0.0';

export function resolveHomeDir(env = process.env) {
    if (env && typeof env.DSH_HOME === 'string' && env.DSH_HOME !== '') return env.DSH_HOME;
    const base = env && typeof env.USERPROFILE === 'string' && env.USERPROFILE !== ''
        ? env.USERPROFILE
        : (env && typeof env.HOME === 'string' && env.HOME !== '' ? env.HOME : os.homedir());
    return path.join(base, '.dsh');
}

export function resolveProfileDir(env = process.env) {
    if (env && typeof env.DSH_PROFILE_DIR === 'string' && env.DSH_PROFILE_DIR !== '') return env.DSH_PROFILE_DIR;
    const name = env && typeof env.DSH_PROFILE === 'string' ? env.DSH_PROFILE : '';
    return name ? path.join(resolveHomeDir(env), 'profiles', name) : '';
}

export function configFileFor(home, dirName) {
    return path.join(home, dirName, 'config.json');
}

export function readJsonFile(file, fallback = null) {
    try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : fallback;
    } catch {
        return fallback;
    }
}

export function writeAtomicJson(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = file + '.' + process.pid + '.' + Date.now() + '.' + Math.random().toString(16).slice(2) + '.tmp';
    try {
        fs.writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', 'utf8');
        fs.renameSync(temp, file);
    } catch (error) {
        try { fs.unlinkSync(temp); } catch { /* best effort */ }
        throw error;
    }
}

export function cloneValue(value) {
    if (value === undefined) return undefined;
    if (typeof structuredClone === 'function') {
        try { return structuredClone(value); } catch { /* fall through */ }
    }
    return JSON.parse(JSON.stringify(value));
}

export function renderTemplate(template, values = {}) {
    return String(template).replace(/\{(\w+)\}/g, (match, key) => (
        Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match
    ));
}

function normalizeField(field) {
    if (!field || typeof field.key !== 'string' || field.key === '') throw new Error('officer-kit config field requires key');
    return {
        key: field.key,
        defaultValue: cloneValue(field.defaultValue),
        validate: typeof field.validate === 'function' ? field.validate : (value) => ({ ok: true, value }),
        meta: field.meta && typeof field.meta === 'object' ? field.meta : {},
    };
}

/**
 * Create one officer's config store.
 * fields: [{ key, defaultValue, validate(value) -> {ok,value}|{ok:false,error}, meta? }]
 * Precedence: defaults < rawConfig (config) < persisted file.
 */
export function createConfigStore({ dirName, fields = [], rawConfig = {}, env = process.env, home, messages = {} } = {}) {
    if (typeof dirName !== 'string' || dirName === '') throw new Error('officer-kit config store requires dirName');
    const resolvedHome = typeof home === 'string' && home !== '' ? home : resolveHomeDir(env);
    const file = configFileFor(resolvedHome, dirName);
    const descriptors = fields.map(normalizeField);
    const byKey = new Map(descriptors.map((field) => [field.key, field]));
    const defaults = {};
    for (const field of descriptors) defaults[field.key] = cloneValue(field.defaultValue);
    const config = cloneValue(defaults);
    const sources = Object.fromEntries(descriptors.map((field) => [field.key, 'default']));

    const validate = (key, value) => {
        const field = byKey.get(key);
        if (!field) return { ok: false, error: 'unknown key' };
        try {
            const checked = field.validate(value);
            if (!checked || checked.ok !== true) return { ok: false, error: (checked && checked.error) || 'invalid value' };
            return { ok: true, value: cloneValue(checked.value) };
        } catch (error) {
            return { ok: false, error: String(error && error.message ? error.message : error) };
        }
    };
    const apply = (patch, source) => {
        if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return;
        for (const field of descriptors) {
            if (!Object.prototype.hasOwnProperty.call(patch, field.key)) continue;
            const checked = validate(field.key, patch[field.key]);
            if (!checked.ok) continue;
            config[field.key] = checked.value;
            sources[field.key] = source;
        }
    };

    apply(rawConfig, 'config');
    apply(readJsonFile(file, {}), 'persisted');

    return {
        home: resolvedHome,
        dirName,
        configFile: file,
        config,
        defaults,
        sources,
        keys: descriptors.map((field) => field.key),
        validateField: validate,
        readPersisted: () => readJsonFile(file, {}),
        writePersisted: (values) => writeAtomicJson(file, values),
        set(key, value) {
            const field = byKey.get(key);
            if (!field) {
                return { ok: false, error: renderTemplate(messages.unknownKey || 'unknown key: {key}', { key: String(key) }) };
            }
            const checked = validate(key, value);
            if (!checked.ok) {
                return { ok: false, error: renderTemplate(messages.invalidValue || 'invalid value for {key}: {reason}', { key, reason: checked.error }) };
            }
            try {
                const stored = readJsonFile(file, {});
                stored[key] = checked.value;
                writeAtomicJson(file, stored);
                const readBack = readJsonFile(file, null);
                if (!readBack || !Object.prototype.hasOwnProperty.call(readBack, key)) throw new Error('read-back failed');
            } catch (error) {
                const reason = String(error && error.message ? error.message : error);
                return { ok: false, error: renderTemplate(messages.writeDenied || 'config write rejected: {reason}', { reason }) };
            }
            config[key] = cloneValue(checked.value);
            sources[key] = 'persisted';
            return { ok: true, key, value: cloneValue(config[key]), source: 'persisted' };
        },
        describeFields(meta = {}) {
            return descriptors.map((field) => ({
                key: field.key,
                value: cloneValue(config[field.key]),
                default: cloneValue(defaults[field.key]),
                defaultValue: cloneValue(defaults[field.key]),
                source: sources[field.key],
                ...field.meta,
                ...(meta && typeof meta[field.key] === 'object' ? meta[field.key] : {}),
            }));
        },
        describe(meta = {}) {
            return { keys: this.describeFields(meta), home: resolvedHome };
        },
    };
}
