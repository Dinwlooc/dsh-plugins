import { createConfigState, describeFields, CATEGORY_IDS } from './config.js';
import { collectAudit } from './audit.js';
import { runSecurityUpdate } from './update.js';
import { createDashboardActions, mountRoutes, OFFICER_ID, OFFICER_VERSION, OFFICER_DISPLAY_NAME, OFFICER_CAPABILITIES } from './routes.js';
import { collectRuntimeHealth, createTransitionTracker } from './runtime.js';
import { MESSAGES, render } from './messages.js';
import {
    resolveRuntimeEnv,
    serviceProbeOf,
    registerOwnedTool,
    mountOfficerPanel,
    registerOfficerPlatform,
    collectOfficerPatches,
    normalizeOfficerPatch,
    serializeOfficerPatch,
    hashPatchText,
    saveOfficerPatch,
    enableOfficerPatch,
    disableOfficerPatch,
    rollbackOfficerPatch,
} from './lib/officer-kit/index.js';
import { INTEGRATION_ADAPTERS } from './integrations.js';
import { officerErrorIssue } from './issues.js';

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
                return { ok: false, disabled: true, schema: 'dsh-security-officer/audit@1', reason: MESSAGES.disabled, issues: [officerErrorIssue(MESSAGES.disabled, { code: 'E_SECURITY_DISABLED', severity: 'info', user: { title: { zh: '安全官已禁用', en: 'Security Officer disabled' }, summary: { zh: MESSAGES.disabled, en: MESSAGES.disabled }, nextSteps: [] } })] };
            }
            if (args.paths !== undefined && (!Array.isArray(args.paths) || args.paths.some((item) => typeof item !== 'string'))) {
                return { ok: false, schema: 'dsh-security-officer/audit@1', error: MESSAGES.invalidPaths, issues: [officerErrorIssue(MESSAGES.invalidPaths, { code: 'E_INVALID_PATHS', severity: 'warn' })] };
            }
            let categories = state.config.categories;
            if (args.categories !== undefined) {
                const parsed = normalizeCategories(args.categories);
                if (parsed === null) return { ok: false, schema: 'dsh-security-officer/audit@1', error: MESSAGES.invalidCategories, issues: [officerErrorIssue(MESSAGES.invalidCategories, { code: 'E_INVALID_CATEGORIES', severity: 'warn' })] };
                categories = parsed;
            }
            let maxFiles = state.config.maxFiles;
            if (args.maxFiles !== undefined) {
                if (!Number.isInteger(args.maxFiles) || args.maxFiles < 1 || args.maxFiles > 5000) {
                    return { ok: false, schema: 'dsh-security-officer/audit@1', error: MESSAGES.invalidMaxFiles, issues: [officerErrorIssue(MESSAGES.invalidMaxFiles, { code: 'E_INVALID_MAX_FILES', severity: 'warn' })] };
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
    const failed = (message, code) => ({ ok: false, error: message, issues: [officerErrorIssue(message, { code, severity: 'warn' })] });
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
                const result = { ok: true, keys: describeFields(state), issues: [] };
                if (action === 'get' && typeof args.key === 'string') {
                    const found = result.keys.find((field) => field.key === args.key);
                    if (!found) return failed(render(MESSAGES.unknownKey, { key: args.key }), 'E_UNKNOWN_CONFIG_KEY');
                    return { ok: true, key: found, issues: [] };
                }
                return result;
            }
            if (action === 'set') {
                if (typeof args.key !== 'string' || args.key.length === 0) {
                    return failed(render(MESSAGES.unknownKey, { key: String(args.key) }), 'E_UNKNOWN_CONFIG_KEY');
                }
                const outcome = state.set(args.key, args.value);
                return outcome.ok
                    ? { ok: true, key: outcome.key, value: outcome.value, source: outcome.source, issues: [] }
                    : failed(outcome.error, 'E_CONFIG_WRITE_REJECTED');
            }
            return failed('unsupported action: ' + String(action), 'E_UNSUPPORTED_CONFIG_ACTION');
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
                const message = render(MESSAGES.invalidUpdateAction, { action: String(action) });
                return { ok: false, schema: 'dsh-security-officer/security-update@1', action, error: message, issues: [officerErrorIssue(message, { code: 'E_INVALID_UPDATE_ACTION', facts: { action: String(action) } })] };
            }
            const pluginManager = typeof ctx.get === 'function' ? ctx.get('pluginManager') : undefined;
            return runSecurityUpdate({ action, pluginManager, config: state.config, env: envProvider ? envProvider() : process.env, runtimeProvider, scanState, serviceProbe });
        },
    };
}

function jsonSafe(value) {
    try { return JSON.parse(JSON.stringify(value)); } catch { return String(value); }
}

function createPatchTool(state, envProvider, serviceProbe) {
    const resolveEnv = () => (typeof envProvider === 'function' ? envProvider() : process.env);
    const dirName = 'security-officer';
    const adapters = () => Object.keys(INTEGRATION_ADAPTERS);
    const issuesOf = (result) => (result && Array.isArray(result.issues) ? result.issues : []);
    const failed = (action, message, code, facts) => jsonSafe({ ok: false, action, error: message, issues: [officerErrorIssue(message, { code, facts: facts || {} })] });
    return {
        name: MESSAGES.patchToolName,
        description: MESSAGES.patchDescription,
        parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
                action: { type: 'string', enum: ['list', 'validate', 'save', 'enable', 'disable', 'rollback'], description: 'list collected patches; validate a patch object and return its sha256; save a declarative patch (disabled); enable/disable/rollback a saved patch.' },
                patch: { type: 'object', additionalProperties: true, description: 'Declarative patch object for validate or save (schema dsh-officer-kit/patch@1; no executable code, routes or RPC).' },
                id: { type: 'string', description: 'Patch id for enable, disable or rollback.' },
                sha256: { type: 'string', description: 'sha256 returned by validate/save; required by enable and must match the current file.' },
            },
        },
        output: {
            schema: { type: 'object', additionalProperties: true },
            render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
        },
        async execute(args = {}) {
            const action = typeof args.action === 'string' && args.action !== '' ? args.action : 'list';
            try {
                if (action === 'list') {
                    const collection = collectOfficerPatches({
                        officerId: OFFICER_ID,
                        dirName,
                        env: resolveEnv(),
                        profileDir: '',
                        patchesEnabled: state.config.patchesEnabled === true,
                        existingAdapters: adapters(),
                        serviceProbe,
                        now: new Date(),
                    });
                    return jsonSafe({ ok: true, action, ...collection, issues: issuesOf(collection) });
                }
                if (action === 'validate') {
                    const normalized = normalizeOfficerPatch(args.patch, { officerId: OFFICER_ID, existingAdapters: adapters() });
                    if (!normalized.ok) return jsonSafe({ ok: false, action, issues: issuesOf(normalized) });
                    const sha256 = hashPatchText(serializeOfficerPatch(normalized.patch));
                    return jsonSafe({ ok: true, action, id: normalized.patch.id, sha256, enabled: false, patch: normalized.patch, issues: issuesOf(normalized) });
                }
                if (action === 'save') {
                    const result = saveOfficerPatch({ officerId: OFFICER_ID, dirName, env: resolveEnv(), input: args.patch, existingAdapters: adapters(), enabledBy: 'llm' });
                    return jsonSafe({ action, ...result, issues: issuesOf(result) });
                }
                if (action === 'enable') {
                    const result = enableOfficerPatch({ officerId: OFFICER_ID, existingAdapters: adapters(), dirName, env: resolveEnv(), id: args.id, sha256: args.sha256, enabledBy: 'llm', patchesEnabled: state.config.patchesEnabled === true });
                    return jsonSafe({ action, ...result, issues: issuesOf(result) });
                }
                if (action === 'disable') {
                    const result = disableOfficerPatch({ dirName, env: resolveEnv(), id: args.id, enabledBy: 'llm' });
                    return jsonSafe({ action, ...result, issues: issuesOf(result) });
                }
                if (action === 'rollback') {
                    const result = rollbackOfficerPatch({ officerId: OFFICER_ID, existingAdapters: adapters(), dirName, env: resolveEnv(), id: args.id, enabledBy: 'llm' });
                    return jsonSafe({ action, ...result, issues: issuesOf(result) });
                }
                return failed(action, render(MESSAGES.patchInvalidAction, { action: String(action) }), 'E_INVALID_PATCH_ACTION', { action: String(action) });
            } catch (error) {
                const message = error && error.message ? error.message : String(error);
                return failed(action, message, 'E_PATCH_TOOL_FAILED', { action: String(action) });
            }
        },
    };
}

export function apply(ctx, rawConfig = {}) {
    const runtimeEnv = () => resolveRuntimeEnv(ctx, process.env);
    const state = createConfigState(rawConfig, runtimeEnv());
    const scanState = { scan: null, checkedAt: 0 };
    const tracker = createTransitionTracker(ctx);
    if (typeof ctx.effect === 'function') {
        ctx.effect(() => () => tracker.dispose(), 'dsh-security-officer: runtime transitions');
    }
    const runtimeProvider = () => collectRuntimeHealth(ctx, tracker.transitions);
    const serviceProbe = serviceProbeOf(ctx, typeof ctx.tools === 'object' && ctx.tools !== null ? { tools: ctx.tools } : {});
    registerOwnedTool(ctx, createAuditTool(state, runtimeEnv), 'dsh-security-officer: security_audit');
    registerOwnedTool(ctx, createConfigTool(state), 'dsh-security-officer: security_officer_config');
    registerOwnedTool(ctx, createUpdateTool(ctx, state, runtimeProvider, runtimeEnv, scanState, serviceProbe), 'dsh-security-officer: security_officer_update');
    registerOwnedTool(ctx, createPatchTool(state, runtimeEnv, serviceProbe), 'dsh-security-officer: security_officer_patch');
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
    registerOfficerPlatform(ctx, {
        officerId: OFFICER_ID,
        version: OFFICER_VERSION,
        displayName: OFFICER_DISPLAY_NAME,
        capabilities: [...OFFICER_CAPABILITIES],
        getSnapshot: () => actions.readModel(),
    });
    mountOfficerPanel(ctx, {
        name: 'dsh-security-officer-panel',
        inject: ['webServer'],
        label: 'dsh-security-officer: panel routes',
        mountRoutes: (webServer) => mountRoutes(webServer, actions),
    });
}
