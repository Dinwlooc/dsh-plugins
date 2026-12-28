import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { DEFAULTS, CONFIG_FIELDS, normalizeField, readJsonFile, atomicWriteJson, resolveConfig, resolveDataDir, describeConfig } from './config.js';
import { MESSAGES, render } from './messages.js';
import { createWriteWatch, ownerOf } from './watch.js';
import { scanRepository, checkPackage } from './lib/sentinel-core.js';
import { scanStaticText } from './lib/rules.js';

export const name = 'open-source-sentinel';
export const inject = ['tools', 'webServer'];

const SERVICE_NAME = 'openSourceSentinel';
const CACHE_SCHEMA = 'dsh-open-source-sentinel/cache@1';

function buildOptions(config, extra = {}) {
    return {
        maxFiles: config.maxFiles,
        maxFileBytes: config.maxFileBytes,
        maxDepth: config.maxDepth,
        includeStatic: config.includeStatic,
        fullEcosystemScan: config.fullEcosystemScan === true,
        disabledRules: config.disabledRules,
        disabledRuleGroups: config.disabledRuleGroups,
        publishIgnorePolicy: config.publishIgnorePolicy,
        ignoredPublishPackages: config.ignoredPublishPackages,
        ...extra,
    };
}

function isDirectory(dir) {
    try { return fs.statSync(dir).isDirectory(); } catch { return false; }
}

export function workspaceDirFor(ctx, agent) {
    try {
        const wd = typeof ctx?.get === 'function' ? ctx.get('workingDirectory') : undefined;
        if (wd && typeof wd.get === 'function') {
            const dir = wd.get(agent?.session ?? agent) ?? wd.get(agent);
            if (typeof dir === 'string' && dir !== '') return path.resolve(dir);
        }
    } catch { /* service absent: fall through */ }
    try {
        const cwd = agent?.session?.header?.cwd ?? agent?.header?.cwd;
        if (typeof cwd === 'string' && cwd !== '') return path.resolve(cwd);
    } catch { /* fall through */ }
    return process.cwd();
}
function findWorkspaceConfigDir(target) {
    try {
        let dir = isDirectory(target) ? path.resolve(target) : path.dirname(path.resolve(target));
        for (let i = 0; i < 40; i += 1) {
            if (fs.existsSync(path.join(dir, '.dsh', 'open-source-sentinel.json'))) return dir;
            const parent = path.dirname(dir);
            if (parent === dir) break;
            dir = parent;
        }
    } catch { /* fall through */ }
    return null;
}


function resolveState(pluginConfig, workspaceDir = process.cwd()) {
    const env = process.env;
    const data = resolveDataDir(env);
    const configFile = path.join(data.dir, 'config.json');
    const persisted = readJsonFile(configFile) || {};
    const resolved = resolveConfig({ env, pluginConfig, persisted, workspaceDir });
    return { resolved, config: resolved.config, persisted, dataDir: data.dir, configFile, cacheFile: path.join(data.dir, 'cache.json'), workspaceDir };
}

function errorResult(code, message, schema = 'dsh-open-source-sentinel/result@1') {
    return { ok: false, schema, error: message, code, issues: [{ code, severity: 'warn', message }] };
}

function sendJson(res, status, body) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on('data', (chunk) => {
            size += chunk.length;
            if (size > 64 * 1024) { reject(new Error('body too large')); req.destroy(); return; }
            chunks.push(chunk);
        });
        req.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8').trim();
            if (text === '') return resolve({});
            try { resolve(JSON.parse(text)); } catch { reject(new Error('invalid JSON body')); }
        });
        req.on('error', reject);
    });
}

function configSnapshot(state) {
    const described = describeConfig(state.resolved);
    const values = {};
    const fields = [];
    for (const item of described.keys) {
        values[item.key] = item.value;
        fields.push({
            key: item.key,
            type: item.type,
            label: item.label,
            hint: item.hint,
            labelZh: item.labelZh,
            hintZh: item.hintZh,
            apply: item.apply,
            default: item.default,
            source: item.source,
            ...(item.options ? { options: item.options } : {}),
            ...(item.min !== undefined ? { min: item.min, max: item.max } : {}),
        });
    }
    return {
        ok: true,
        plugin: 'open-source-sentinel',
        schema: described.schema,
        dataDir: described.dataDir,
        configFile: described.configFile,
        workspaceFile: described.workspaceFile,
        warnings: described.warnings,
        values,
        fields,
    };
}

async function handleConfigRequest(getState, setState, req, res) {
    try {
        if (req.method === 'GET') return sendJson(res, 200, configSnapshot(getState()));
        if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
        const state = getState();
        const body = await readJsonBody(req);
        if (body === null || typeof body !== 'object' || Array.isArray(body)) {
            return sendJson(res, 400, { ok: false, error: 'body must be an object of {key: value}' });
        }
        const entries = Object.entries(body);
        if (entries.length === 0) return sendJson(res, 400, { ok: false, error: 'empty patch' });
        const patch = {};
        for (const [key, value] of entries) {
            const field = CONFIG_FIELDS.find((item) => item.key === key);
            if (!field) return sendJson(res, 400, { ok: false, error: 'unknown key: ' + key });
            const normalized = normalizeField(key, value);
            if (normalized === undefined) return sendJson(res, 400, { ok: false, error: 'invalid value for ' + key });
            patch[key] = normalized;
        }
        const file = state.configFile;
        if (path.dirname(path.resolve(file)) !== path.resolve(state.dataDir)) {
            return sendJson(res, 400, { ok: false, error: 'E_PATH_REJECTED' });
        }
        const persisted = { ...(readJsonFile(file) || {}), ...patch };
        atomicWriteJson(file, persisted);
        setState(state.workspaceDir);
        return sendJson(res, 200, configSnapshot(getState()));
    } catch (error) {
        return sendJson(res, 400, { ok: false, error: error && error.message ? error.message : String(error) });
    }
}

function createService(getState, stateForDir) {
    let inflight = null;
    let memoryCache = null;

    const cacheFile = () => getState().cacheFile;
    const loadCache = () => {
        if (memoryCache) return memoryCache;
        const raw = readJsonFile(cacheFile());
        if (raw && raw.schema === CACHE_SCHEMA && raw.entries && typeof raw.entries === 'object') {
            memoryCache = raw;
        } else {
            memoryCache = { schema: CACHE_SCHEMA, ts: null, paths: [], entries: {} };
        }
        return memoryCache;
    };
    const saveCache = (cache) => {
        try { atomicWriteJson(cacheFile(), cache); } catch { /* cache write failure must not throw to caller */ }
    };

    const scanOne = (root) => {
        const state = stateForDir(root) || getState();
        return scanRepository(root, buildOptions(state.config));
    };

    const publicApi = {
        name: SERVICE_NAME,
        version: '0.1.0',
        schema: 'dsh-open-source-sentinel/service@1',
        async refresh({ paths, force = false, budgetMs = 5000 } = {}) {
            if (getState().config.enabled === false) {
                return { schema: CACHE_SCHEMA, ok: false, scanned: 0, changed: 0, errors: [{ path: '', error: MESSAGES.disabled }], ts: new Date().toISOString() };
            }
            if (inflight) return inflight;
            inflight = (async () => {
                const startedAt = Date.now();
                const ts = new Date().toISOString();
                const cache = loadCache();
                const requested = Array.isArray(paths) && paths.length > 0
                    ? paths.filter((item) => typeof item === 'string' && item.trim() !== '').map((item) => path.resolve(item.trim()))
                    : (cache.paths.length > 0 ? cache.paths : [process.cwd()]);
                const errors = [];
                let scanned = 0;
                let changed = 0;
                const entries = { ...cache.entries };
                for (const root of requested) {
                    if (Date.now() - startedAt > budgetMs) {
                        errors.push({ path: root, error: 'budget exhausted' });
                        break;
                    }
                    if (!isDirectory(root)) {
                        errors.push({ path: root, error: 'not a directory' });
                        continue;
                    }
                    try {
                        const rootState = stateForDir(root) || getState();
                        const report = scanRepository(root, buildOptions(rootState.config));
                        const rootFingerprint = rootState.resolved.configFingerprint || null;
                        const signature = createHash('sha256').update(JSON.stringify(report)).digest('hex');
                        const previous = entries[root];
                        if (force !== true && previous && previous.signature === signature) {
                            entries[root] = { ...previous, ts };
                        } else {
                            entries[root] = { report, signature, ts, configFingerprint: rootFingerprint };
                            changed += 1;
                        }
                        scanned += 1;
                    } catch (error) {
                        errors.push({ path: root, error: error && error.message ? error.message : String(error) });
                    }
                }
                const next = { schema: CACHE_SCHEMA, ts, paths: requested, entries, fullEcosystemScan: getState().config.fullEcosystemScan === true, configFingerprint: getState().resolved.configFingerprint || null };
                memoryCache = next;
                saveCache(next);
                return { schema: CACHE_SCHEMA, ok: errors.length === 0, scanned, changed, errors, ts };
            })();
            try { return await inflight; }
            catch (error) { return { schema: CACHE_SCHEMA, ok: false, scanned: 0, changed: 0, errors: [{ path: '', error: error && error.message ? error.message : String(error) }], ts: new Date().toISOString() }; }
            finally { inflight = null; }
        },
        getCache() {
            try { return loadCache(); } catch { return { schema: CACHE_SCHEMA, ts: null, paths: [], entries: {} }; }
        },
        scanRepository(root, options = {}) {
            try {
                if (getState().config.enabled === false) return errorResult('E_DISABLED', MESSAGES.disabled);
                if (typeof root !== 'string' || root.trim() === '') return errorResult('E_PATH_REQUIRED', MESSAGES.pathRequired);
                const resolvedRoot = path.resolve(root);
                if (!isDirectory(resolvedRoot)) return errorResult('E_PATH_NOT_FOUND', render(MESSAGES.pathNotFound, { path: resolvedRoot }));
                const state = stateForDir(resolvedRoot) || getState();
                return scanRepository(resolvedRoot, buildOptions(state.config, options));
            } catch (error) {
                return errorResult('E_SCAN_FAILED', error && error.message ? error.message : String(error));
            }
        },
        checkPackage(dir, options = {}) {
            try {
                if (getState().config.enabled === false) return errorResult('E_DISABLED', MESSAGES.disabled);
                if (typeof dir !== 'string' || dir.trim() === '') return errorResult('E_PATH_REQUIRED', MESSAGES.pathRequired);
                const resolvedDir = path.resolve(dir);
                if (!isDirectory(resolvedDir)) return errorResult('E_PATH_NOT_FOUND', render(MESSAGES.pathNotFound, { path: resolvedDir }));
                const state = stateForDir(resolvedDir) || getState();
                return checkPackage(resolvedDir, buildOptions(state.config, options));
            } catch (error) {
                return errorResult('E_CHECK_FAILED', error && error.message ? error.message : String(error));
            }
        },
        describeConfig() {
            return describeConfig(getState().resolved);
        },
    };
    return publicApi;
}

function createScanTool(getState, stateForDir) {
    return {
        name: 'sentinel_scan',
        description: MESSAGES.scanDescription,
        parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
                path: { type: 'string', description: 'Local repository or plugin package directory to scan. Relative paths resolve against the session workspace; defaults to the session workspace.' },
                includeStatic: { type: 'boolean', description: 'Optional per-call override for static safety analysis.' },
                fullEcosystemScan: { type: 'boolean', description: 'Optional per-call override: run release completeness checks for all plugins instead of local plugins only.' },
            },
        },
        output: {
            schema: { type: 'object', additionalProperties: true },
            render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
        },
        async execute(args = {}, exec = {}) {
            const baseState = getState(exec?.agent);
            const target = typeof args.path === 'string' && args.path.trim() !== '' ? path.resolve(baseState.workspaceDir, args.path.trim()) : baseState.workspaceDir;
            const state = stateForDir(target) || baseState;
            if (state.config.enabled === false) return errorResult('E_DISABLED', MESSAGES.disabled);
            if (!isDirectory(target)) return errorResult('E_PATH_NOT_FOUND', render(MESSAGES.pathNotFound, { path: target }));
            try {
                const options = {};
                if (typeof args.includeStatic === 'boolean') options.includeStatic = args.includeStatic;
                if (typeof args.fullEcosystemScan === 'boolean') options.fullEcosystemScan = args.fullEcosystemScan;
                return scanRepository(target, buildOptions(state.config, options));
            } catch (error) {
                return errorResult('E_SCAN_FAILED', error && error.message ? error.message : String(error));
            }
        },
    };
}

function createPublishTool(getState, stateForDir) {
    return {
        name: 'sentinel_publish_check',
        description: MESSAGES.publishDescription,
        parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
                path: { type: 'string', description: 'Local plugin package directory to check. Relative paths resolve against the session workspace; defaults to the session workspace.' },
                fullEcosystemScan: { type: 'boolean', description: 'Optional per-call override: run release completeness checks for all plugins instead of local plugins only.' },
            },
        },
        output: {
            schema: { type: 'object', additionalProperties: true },
            render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
        },
        async execute(args = {}, exec = {}) {
            const baseState = getState(exec?.agent);
            const target = typeof args.path === 'string' && args.path.trim() !== '' ? path.resolve(baseState.workspaceDir, args.path.trim()) : baseState.workspaceDir;
            const state = stateForDir(target) || baseState;
            if (state.config.enabled === false) return errorResult('E_DISABLED', MESSAGES.disabled);
            if (!isDirectory(target)) return errorResult('E_PATH_NOT_FOUND', render(MESSAGES.pathNotFound, { path: target }));
            try {
                const options = typeof args.fullEcosystemScan === 'boolean' ? { fullEcosystemScan: args.fullEcosystemScan } : {};
                return checkPackage(target, buildOptions(state.config, options));
            } catch (error) {
                return errorResult('E_CHECK_FAILED', error && error.message ? error.message : String(error));
            }
        },
    };
}

function createConfigTool(getState, setState) {
    return {
        name: 'sentinel_config',
        description: MESSAGES.configDescription,
        parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
                action: { type: 'string', enum: ['list', 'get', 'set'], description: 'list | get | set' },
                key: { type: 'string', description: 'Configuration key for get/set.' },
                value: { description: 'New value for set; type depends on the key.' },
            },
            required: ['action'],
        },
        output: {
            schema: { type: 'object', additionalProperties: true },
            render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
        },
        async execute(args = {}, exec = {}) {
            const action = typeof args.action === 'string' ? args.action : 'list';
            const state = getState(exec?.agent);
            if (action === 'list' || action === 'get') {
                const described = describeConfig(state.resolved);
                if (action === 'get') {
                    if (typeof args.key !== 'string' || args.key === '') return errorResult('E_UNKNOWN_CONFIG_KEY', render(MESSAGES.unknownKey, { key: String(args.key) }), 'dsh-open-source-sentinel/config@1');
                    const found = described.keys.find((field) => field.key === args.key);
                    if (!found) return errorResult('E_UNKNOWN_CONFIG_KEY', render(MESSAGES.unknownKey, { key: args.key }), 'dsh-open-source-sentinel/config@1');
                    return { ok: true, schema: described.schema, key: found, issues: [] };
                }
                return { ok: true, ...described, issues: [] };
            }
            if (action === 'set') {
                if (typeof args.key !== 'string' || !CONFIG_FIELDS.some((field) => field.key === args.key)) {
                    return errorResult('E_INVALID_CONFIG_KEY', render(MESSAGES.invalidKey, { key: String(args.key) }), 'dsh-open-source-sentinel/config@1');
                }
                const field = CONFIG_FIELDS.find((item) => item.key === args.key);
                const normalized = normalizeField(args.key, args.value);
                if (normalized === undefined) {
                    const expected = field.type === 'number' ? 'integer ' + field.min + '..' + field.max : field.type === 'enum' ? field.options.join(' | ') : field.type;
                    return errorResult('E_INVALID_CONFIG_VALUE', render(MESSAGES.invalidValue, { key: args.key, expected }), 'dsh-open-source-sentinel/config@1');
                }
                const persisted = { ...(readJsonFile(state.configFile) || {}) };
                persisted[args.key] = normalized;
                const file = state.configFile;
                if (path.dirname(path.resolve(file)) !== path.resolve(state.dataDir)) {
                    return errorResult('E_PATH_REJECTED', 'refusing to write configuration outside the plugin data directory', 'dsh-open-source-sentinel/config@1');
                }
                try {
                    atomicWriteJson(file, persisted);
                } catch (error) {
                    return errorResult('E_WRITE_FAILED', error && error.message ? error.message : String(error), 'dsh-open-source-sentinel/config@1');
                }
                setState(state.workspaceDir);
                const updated = describeConfig(getState(exec?.agent).resolved);
                const keyInfo = updated.keys.find((item) => item.key === args.key);
                return { ok: true, schema: updated.schema, key: keyInfo, applied: 'live', issues: [] };
            }
            return errorResult('E_INVALID_ACTION', render(MESSAGES.invalidAction, { action }), 'dsh-open-source-sentinel/config@1');
        },
    };
}

export function apply(ctx, pluginConfig = {}) {
    let state = resolveState(pluginConfig);
    const getGlobalState = () => state;
    const setState = (workspaceDir) => { state = resolveState(pluginConfig, workspaceDir || state.workspaceDir); };
    const getStateFor = (agent) => {
        const workspaceDir = workspaceDirFor(ctx, agent);
        return workspaceDir === state.workspaceDir ? state : resolveState(pluginConfig, workspaceDir);
    };
    const stateForDir = (target) => {
        const workspaceDir = findWorkspaceConfigDir(target) || state.workspaceDir;
        return workspaceDir === state.workspaceDir ? state : resolveState(pluginConfig, workspaceDir);
    };
    const service = createService(getGlobalState, stateForDir);

    const watch = createWriteWatch({
        getConfig: (baseDir) => (stateForDir(baseDir || state.workspaceDir) || state).config,
        scanText: (relPath, content, options = {}) => scanStaticText(relPath, content, options),
        getDataDir: () => getGlobalState().dataDir,
    });
    const registerTool = (tool, label) => {
        if (typeof ctx.effect === 'function') ctx.effect(() => ctx.tools.register(tool), label);
        else ctx.tools.register(tool);
    };
    registerTool(createScanTool(getStateFor, stateForDir), 'dsh-open-source-sentinel: sentinel_scan tool');
    registerTool(createPublishTool(getStateFor, stateForDir), 'dsh-open-source-sentinel: sentinel_publish_check tool');
    registerTool(createConfigTool(getStateFor, setState), 'dsh-open-source-sentinel: sentinel_config tool');

    if (typeof ctx.provide === 'function') {
        try { ctx.provide(SERVICE_NAME, service); } catch { /* already provided on this root */ }
    }

    if (ctx.tools && typeof ctx.tools.guard === 'function') {
        ctx.tools.guard((exec) => {
            try {
                const toolName = String(exec?.name ?? '').split('__').pop();
                let args = exec?.arguments;
                if (typeof args === 'string') {
                    try { args = JSON.parse(args); } catch { args = {}; }
                }
                watch.note(toolName, args, ownerOf(exec?.agent), workspaceDirFor(ctx, exec?.agent));
            } catch { /* guard must never block a tool call */ }
            return undefined;
        });
    }

    if (typeof ctx.on === 'function') {
        ctx.on('agent/request', async (payload, next) => {
            try {
                await watch.checkForAgent(payload?.agent, payload?.turn, payload?.step);
            } catch { /* check must never block a request */ }
            return typeof next === 'function' ? next() : undefined;
        });
    }

    if (ctx.webServer && typeof ctx.webServer.register === 'function') {
        const handler = (req, res) => handleConfigRequest(getGlobalState, setState, req, res);
        if (typeof ctx.effect === 'function') {
            ctx.effect(() => ctx.webServer.register({ kind: 'exact', auth: 'required', path: '/api/open-source-sentinel/config', handler }), 'dsh-open-source-sentinel: settings API');
        } else {
            ctx.webServer.register({ kind: 'exact', auth: 'required', path: '/api/open-source-sentinel/config', handler });
        }
    }
}
