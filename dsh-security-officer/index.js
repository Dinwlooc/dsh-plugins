import path from 'node:path';
import { createConfigState, describeFields, CATEGORY_IDS } from './config.js';
import { collectAudit } from './audit.js';
import { runSecurityUpdate } from './update.js';
import { createDashboardActions, mountRoutes } from './routes.js';
import { collectRuntimeHealth, createTransitionTracker } from './runtime.js';
import { MESSAGES, render } from './messages.js';

export const name = 'security-officer';
export const inject = ['tools'];

function normalizeCategories(value) {
    if (!Array.isArray(value) || value.length === 0) return null;
    const out = [];
    for (const item of value) {
        if (typeof item !== 'string' || !CATEGORY_IDS.includes(item)) return null;
        if (!out.includes(item)) out.push(item);
    }
    return out;
}

function createAuditTool(state, envProvider) {
    return {
        name: 'security_audit',
        description: MESSAGES.auditDescription,
        parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
                paths: { type: 'array', items: { type: 'string' }, description: 'Optional package directories to scan; omit to scan the active profile dependencies.' },
                categories: { type: 'array', items: { type: 'string', enum: [...CATEGORY_IDS] }, description: 'Optional subset of capability categories.' },
                maxFiles: { type: 'integer', minimum: 1, maximum: 5000, description: 'Optional per-call override for the maximum source files read per package.' },
            },
        },
        output: {
            schema: { type: 'object', additionalProperties: true },
            render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
        },
        async execute(args = {}) {
            if (state.config.enabled !== true) {
                return { ok: false, disabled: true, schema: 'dsh-security-officer/audit@1', reason: MESSAGES.disabled };
            }
            if (args.paths !== undefined && (!Array.isArray(args.paths) || args.paths.some((item) => typeof item !== 'string'))) {
                return { ok: false, schema: 'dsh-security-officer/audit@1', error: MESSAGES.invalidPaths };
            }
            let categories = state.config.categories;
            if (args.categories !== undefined) {
                const parsed = normalizeCategories(args.categories);
                if (parsed === null) return { ok: false, schema: 'dsh-security-officer/audit@1', error: MESSAGES.invalidCategories };
                categories = parsed;
            }
            let maxFiles = state.config.maxFiles;
            if (args.maxFiles !== undefined) {
                if (!Number.isInteger(args.maxFiles) || args.maxFiles < 1 || args.maxFiles > 5000) {
                    return { ok: false, schema: 'dsh-security-officer/audit@1', error: MESSAGES.invalidMaxFiles };
                }
                maxFiles = args.maxFiles;
            }
            return collectAudit({
                paths: args.paths,
                config: { ...state.config, categories, maxFiles },
                env: envProvider ? envProvider() : process.env,
            });
        },
    };
}

function createConfigTool(state) {
    return {
        name: 'security_officer_config',
        description: MESSAGES.configDescription,
        parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
                action: { type: 'string', enum: ['list', 'get', 'set'], description: 'list/get show current keys with source; set writes one key.' },
                key: { type: 'string', description: 'Configuration key for set.' },
                value: { description: 'New value for set; type depends on the key.' },
            },
            required: ['action'],
        },
        output: {
            schema: { type: 'object', additionalProperties: true },
            render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
        },
        async execute(args = {}) {
            const action = args.action || 'list';
            if (action === 'list' || action === 'get') {
                const result = { ok: true, keys: describeFields(state) };
                if (action === 'get' && typeof args.key === 'string') {
                    const found = result.keys.find((field) => field.key === args.key);
                    if (!found) return { ok: false, error: render(MESSAGES.unknownKey, { key: args.key }) };
                    return { ok: true, key: found };
                }
                return result;
            }
            if (action === 'set') {
                if (typeof args.key !== 'string' || args.key.length === 0) {
                    return { ok: false, error: render(MESSAGES.unknownKey, { key: String(args.key) }) };
                }
                const outcome = state.set(args.key, args.value);
                return outcome.ok ? { ok: true, key: outcome.key, value: outcome.value, source: outcome.source } : { ok: false, error: outcome.error };
            }
            return { ok: false, error: 'unsupported action: ' + String(action) };
        },
    };
}

function createUpdateTool(ctx, state, runtimeProvider, envProvider, scanState, serviceProbe) {
    return {
        name: 'security_officer_update',
        description: MESSAGES.updateDescription,
        parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
                action: { type: 'string', enum: ['scan', 'update', 'check', 'full'], description: 'scan lists newer compatible versions; update scans then applies; check runs unified local checks; full runs scan, update then checks.' },
            },
        },
        output: {
            schema: { type: 'object', additionalProperties: true },
            render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
        },
        async execute(args = {}) {
            const action = args.action || 'scan';
            if (!['scan', 'update', 'check', 'full'].includes(action)) {
                return { ok: false, schema: 'dsh-security-officer/security-update@1', action, error: render(MESSAGES.invalidUpdateAction, { action: String(action) }) };
            }
            const pluginManager = typeof ctx.get === 'function' ? ctx.get('pluginManager') : undefined;
            return runSecurityUpdate({ action, pluginManager, config: state.config, env: envProvider ? envProvider() : process.env, runtimeProvider, scanState, serviceProbe });
        },
    };
}

export function apply(ctx, rawConfig = {}) {
    const runtimeEnv = () => {
        const env = { ...process.env };
        const profileContext = typeof ctx.get === 'function' ? ctx.get('profileContext') : undefined;
        const dir = profileContext && typeof profileContext.dir === 'string' ? profileContext.dir : '';
        if (dir !== '') {
            env.DSH_PROFILE_DIR = dir;
            if (!env.DSH_HOME) env.DSH_HOME = path.resolve(dir, '..', '..');
        }
        return env;
    };
    const state = createConfigState(rawConfig, runtimeEnv());
    const scanState = { scan: null, checkedAt: 0 };
    const tracker = createTransitionTracker(ctx);
    if (typeof ctx.effect === 'function') {
        ctx.effect(() => () => tracker.dispose(), 'dsh-security-officer: runtime transitions');
    }
    const runtimeProvider = () => collectRuntimeHealth(ctx, tracker.transitions);
    const serviceProbe = (serviceName) => {
        try {
            if (serviceName === 'tools') return typeof ctx.tools === 'object' ? ctx.tools : (typeof ctx.get === 'function' ? ctx.get('tools') : undefined);
            return typeof ctx.get === 'function' ? ctx.get(serviceName) : undefined;
        } catch { return undefined; }
    };
    ctx.effect(() => ctx.tools.register(createAuditTool(state, runtimeEnv)), 'dsh-security-officer: security_audit');
    ctx.effect(() => ctx.tools.register(createConfigTool(state)), 'dsh-security-officer: security_officer_config');
    ctx.effect(() => ctx.tools.register(createUpdateTool(ctx, state, runtimeProvider, runtimeEnv, scanState, serviceProbe)), 'dsh-security-officer: security_officer_update');
    const getPluginManager = () => (typeof ctx.get === 'function' ? ctx.get('pluginManager') : undefined);
    const actions = createDashboardActions({ state, getPluginManager, runtimeProvider, envProvider: runtimeEnv, scanState, serviceProbe });
    if (typeof ctx.on === 'function') {
        ctx.effect(() => {
            const off = ctx.on('plugin-manager/changed', () => {
                try { actions.invalidate(); } catch { /* keep host event handling non-fatal */ }
            });
            return () => { try { if (typeof off === 'function') off(); } catch { /* already disposed */ } };
        }, 'dsh-security-officer: host inventory changes');
    }
    if (typeof ctx.plugin === 'function') {
        ctx.plugin({
            name: 'dsh-security-officer-panel',
            inject: ['webServer'],
            apply: (wctx) => {
                wctx.effect(() => {
                    const disposers = mountRoutes(wctx.webServer, actions);
                    return () => { for (const dispose of disposers) { try { if (typeof dispose === 'function') dispose(); } catch { /* best effort */ } } };
                }, 'dsh-security-officer: panel routes');
            },
        });
    }
}
