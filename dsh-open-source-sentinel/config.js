import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { validateRuleConfig } from './lib/rules.js';

/** Single default table. Consumers read from here or from the resolved config. */
export const DEFAULTS = Object.freeze({
    enabled: true,
    includeStatic: true,
    fullEcosystemScan: false,
    autoCheckOnWrite: true,
    noticeChannel: 'context',
    watchTools: Object.freeze(['write', 'edit', 'apply_patch', 'replace_lines', 'insert_line', 'delete_lines', 'replace_in_files', 'copy_block', 'move_block']),
    hookExtensions: Object.freeze(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx']),
    maxFiles: 400,
    maxFileBytes: 1048576,
    maxDepth: 6,
    checkTimeoutMs: 400,
    maxNoticeKeys: 500,
    disabledRules: Object.freeze([]),
    disabledRuleGroups: Object.freeze([]),
    publishIgnorePolicy: 'explicit',
    ignoredPublishPackages: Object.freeze([]),
});

export const CONFIG_FIELDS = Object.freeze([
    { key: 'enabled', type: 'boolean', label: 'Enabled', hint: 'Master switch for tools, service and write hook.', apply: 'live' },
    { key: 'includeStatic', type: 'boolean', label: 'Include static analysis', hint: 'Run static safety rules during repository/package scans.', apply: 'live' },
    { key: 'fullEcosystemScan', type: 'boolean', label: 'Full ecosystem scan', hint: 'When false, release completeness checks apply only to local plugins and surface as blue/purple developer suggestions. When true, release checks run for all plugins and surface as yellow/red user warnings.', apply: 'live' },
    { key: 'autoCheckOnWrite', type: 'boolean', label: 'Auto check after writes', hint: 'Inspect files written by guarded tools before the next model request and inject notices.', apply: 'live' },
    { key: 'noticeChannel', type: 'enum', options: ['context', 'user'], label: 'Notice channel', hint: 'context = developer/message context line; user = user/message. One channel per notice.', apply: 'live' },
    { key: 'watchTools', type: 'stringList', label: 'Guarded write tools', hint: 'Tool names whose file arguments are recorded by the guard.', apply: 'live' },
    { key: 'hookExtensions', type: 'stringList', label: 'Hook file extensions', hint: 'Extensions checked by the write hook.', apply: 'live' },
    { key: 'maxFiles', type: 'number', min: 1, max: 10000, label: 'Max scanned files', hint: 'Upper bound for repository/package source scans.', apply: 'live' },
    { key: 'maxFileBytes', type: 'number', min: 1024, max: 16777216, label: 'Max file bytes', hint: 'Source files larger than this are skipped.', apply: 'live' },
    { key: 'maxDepth', type: 'number', min: 0, max: 20, label: 'Max scan depth', hint: 'Directory recursion bound.', apply: 'live' },
    { key: 'checkTimeoutMs', type: 'number', min: 10, max: 10000, label: 'Write check timeout (ms)', hint: 'Budget for the post-write static check before it degrades silently.', apply: 'live' },
    { key: 'maxNoticeKeys', type: 'number', min: 10, max: 10000, label: 'Max dedupe keys', hint: 'Bounded LRU size for delivered notice keys.', apply: 'live' },
    { key: 'disabledRules', type: 'stringList', label: 'Disabled static rules', hint: 'Rule ids to suppress in static checks. Unknown ids are reported as warnings.', apply: 'live' },
    { key: 'disabledRuleGroups', type: 'stringList', label: 'Disabled rule groups', hint: 'Rule groups to suppress: culture, license, adaptation. security and local groups cannot be disabled by group.', apply: 'live' },
    { key: 'publishIgnorePolicy', type: 'enum', options: ['explicit', 'private-skip-publish'], label: 'Unpublished package policy', hint: 'explicit skips release/culture checks only for dsh.publish=false; private-skip-publish also skips packages with private:true.', apply: 'live' },
    { key: 'ignoredPublishPackages', type: 'stringList', label: 'Ignored publish packages', hint: 'Package names or relative directories whose release/culture checks are skipped (security, adaptation and local secret checks stay on).', apply: 'live' },
]);

const CONFIG_DIR = path.dirname(fileURLToPath(import.meta.url));
const SCANNER_FINGERPRINT = createHash('sha256').update(['index.js', 'config.js', 'watch.js', 'lib/rules.js', 'lib/sentinel-core.js'].map((rel) => { try { return rel + ':' + fs.readFileSync(path.join(CONFIG_DIR, rel), 'utf8'); } catch { return rel + ':missing'; } }).join('\n')).digest('hex');

const FIELD_BY_KEY = new Map(CONFIG_FIELDS.map((field) => [field.key, field]));

export function envNameFor(key) {
    return 'OPEN_SOURCE_SENTINEL_' + key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();
}

function parseBoolean(value) {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
        const lower = value.trim().toLowerCase();
        if (lower === 'true' || lower === '1' || lower === 'on') return true;
        if (lower === 'false' || lower === '0' || lower === 'off') return false;
    }
    return undefined;
}

function parseStringList(value) {
    if (Array.isArray(value)) {
        if (value.some((item) => typeof item !== 'string')) return undefined;
        return value.map((item) => item.trim()).filter(Boolean);
    }
    if (typeof value === 'string') {
        return value.split(',').map((item) => item.trim()).filter(Boolean);
    }
    return undefined;
}

/** Validate one key/value. Returns undefined when the value is invalid for the key. */
export function normalizeField(key, value) {
    const field = FIELD_BY_KEY.get(key);
    if (!field) return undefined;
    if (field.type === 'boolean') return parseBoolean(value);
    if (field.type === 'enum') {
        return typeof value === 'string' && field.options.includes(value) ? value : undefined;
    }
    if (field.type === 'stringList') return parseStringList(value);
    if (field.type === 'number') {
        let n;
        if (typeof value === 'number') n = value;
        else if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) n = Number(value.trim());
        else return undefined;
        if (!Number.isInteger(n)) return undefined;
        if (n < field.min || n > field.max) return undefined;
        return n;
    }
    return undefined;
}

export function readJsonFile(file) {
    try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

export function atomicWriteJson(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.' + process.pid + '.' + randomUUID() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, file);
}

export function resolveDataDir(env = process.env) {
    const explicit = typeof env.OPEN_SOURCE_SENTINEL_HOME === 'string' && env.OPEN_SOURCE_SENTINEL_HOME.trim() !== ''
        ? env.OPEN_SOURCE_SENTINEL_HOME.trim()
        : null;
    if (explicit) return { dir: path.resolve(explicit), source: 'env' };
    const dshHome = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== ''
        ? env.DSH_HOME.trim()
        : path.join(os.homedir(), '.dsh');
    return { dir: path.join(path.resolve(dshHome), 'open-source-sentinel'), source: env.DSH_HOME ? 'env:DSH_HOME' : 'default' };
}

/**
 * Resolve configuration in the documented order:
 * environment variable -> plugin config (patch + persisted) -> workspace file -> DEFAULTS.
 * Invalid values are skipped (safe fallback to the next layer) and reported in warnings.
 */
export function resolveConfig({ env = process.env, pluginConfig = {}, persisted = {}, workspaceDir = process.cwd() } = {}) {
    const sources = {};
    const warnings = [];
    const config = { ...DEFAULTS, watchTools: [...DEFAULTS.watchTools], hookExtensions: [...DEFAULTS.hookExtensions], disabledRules: [...DEFAULTS.disabledRules], disabledRuleGroups: [...DEFAULTS.disabledRuleGroups], ignoredPublishPackages: [...DEFAULTS.ignoredPublishPackages] };
    for (const field of CONFIG_FIELDS) {
        const key = field.key;
        const envKey = envNameFor(key);
        const layers = [];
        if (env && env[envKey] !== undefined) layers.push({ source: 'env', value: env[envKey] });
        if (persisted && persisted[key] !== undefined) layers.push({ source: 'plugin', value: persisted[key] });
        if (pluginConfig && pluginConfig[key] !== undefined) layers.push({ source: 'plugin', value: pluginConfig[key] });
        let workspace = null;
        if (workspaceDir) {
            const file = path.join(workspaceDir, '.dsh', 'open-source-sentinel.json');
            workspace = readJsonFile(file);
            if (workspace && workspace[key] !== undefined) layers.push({ source: 'workspace', value: workspace[key] });
        }
        let chosen = false;
        for (const layer of layers) {
            const normalized = normalizeField(key, layer.value);
            if (normalized === undefined) {
                warnings.push('invalid value for ' + key + ' from ' + layer.source + ' ignored');
                continue;
            }
            config[key] = normalized;
            sources[key] = layer.source;
            chosen = true;
            break;
        }
        if (!chosen) sources[key] = 'default';
    }
    const ruleCheck = validateRuleConfig({ disabledRules: config.disabledRules, disabledRuleGroups: config.disabledRuleGroups });
    for (const warning of ruleCheck.warnings) warnings.push(warning);
    config.disabledRuleGroups = ruleCheck.disabledRuleGroups;
    for (const key of ['disabledRules', 'disabledRuleGroups', 'publishIgnorePolicy', 'ignoredPublishPackages']) {
        if (sources[key] === undefined) sources[key] = 'default';
    }
    const configFingerprint = createHash('sha256').update(JSON.stringify(config)).digest('hex');
    const data = resolveDataDir(env);
    return {
        config,
        scannerFingerprint: SCANNER_FINGERPRINT,
        configFingerprint,
        sources,
        warnings,
        dataDir: data.dir,
        dataDirSource: data.source,
        configFile: path.join(data.dir, 'config.json'),
        cacheFile: path.join(data.dir, 'cache.json'),
        workspaceFile: workspaceDir ? path.join(workspaceDir, '.dsh', 'open-source-sentinel.json') : null,
    };
}

export function describeConfig(resolved) {
    return {
        schema: 'dsh-open-source-sentinel/config@1',
        scannerFingerprint: resolved.scannerFingerprint || SCANNER_FINGERPRINT,
        configFingerprint: resolved.configFingerprint,
        dataDir: resolved.dataDir,
        dataDirSource: resolved.dataDirSource,
        configFile: resolved.configFile,
        workspaceFile: resolved.workspaceFile,
        warnings: resolved.warnings,
        keys: CONFIG_FIELDS.map((field) => ({
            key: field.key,
            type: field.type,
            label: field.label,
            hint: field.hint,
            apply: field.apply,
            value: resolved.config[field.key],
            default: DEFAULTS[field.key],
            source: resolved.sources[field.key] || 'default',
            ...(field.options ? { options: [...field.options] } : {}),
            ...(field.type === 'number' ? { min: field.min, max: field.max } : {}),
        })),
    };
}
