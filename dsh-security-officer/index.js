import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConfigState, describeFields } from './config.js';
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
import { createSentinelLink } from './sentinel-link.js';

export const name = 'security-officer';
export const inject = ['tools'];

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
                action: { type: 'string', enum: ['scan', 'check'], description: 'scan lists newer compatible versions from the host plugin manager without installing; check runs unified local checks. Plugin updates are intentionally unavailable to the model tool and run only through the Security Officer panel after the user confirms.' },
            },
        },
        output: {
            schema: { type: 'object', additionalProperties: true },
            render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
        },
        async execute(args = {}) {
            const action = args.action || 'scan';
            if (state.config.enabled === false) {
                return { ok: false, disabled: true, schema: 'dsh-security-officer/security-update@1', action, error: MESSAGES.disabled, issues: [officerErrorIssue(MESSAGES.disabled, { code: 'E_SECURITY_DISABLED', severity: 'info', user: { title: { zh: '安全官已禁用', en: 'Security Officer disabled' }, summary: { zh: MESSAGES.disabled, en: MESSAGES.disabled }, nextSteps: [] } })] };
            }
            if (!['scan', 'check'].includes(action)) {
                const disabled = action === 'update' || action === 'full';
                const message = disabled ? MESSAGES.toolUpdateDisabled : render(MESSAGES.invalidUpdateAction, { action: String(action) });
                return { ok: false, schema: 'dsh-security-officer/security-update@1', action, error: message, issues: [officerErrorIssue(message, { code: disabled ? 'E_TOOL_UPDATE_DISABLED' : 'E_INVALID_UPDATE_ACTION', facts: { action: String(action) } })] };
            }
            const pluginManager = typeof ctx.get === 'function' ? ctx.get('pluginManager') : undefined;
            const pluginMarket = typeof ctx.get === 'function' ? ctx.get('pluginMarket') : undefined;
            return runSecurityUpdate({ action, pluginManager, pluginMarket, config: state.config, env: envProvider ? envProvider() : process.env, runtimeProvider, scanState, serviceProbe });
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

// Ship the bundled analysis skill into $DSH_HOME/skills so skill discovery can find it.
function provisionBundledSkills(env) {
    const home = env && typeof env.DSH_HOME === 'string' && env.DSH_HOME !== ''
        ? env.DSH_HOME
        : join(process.env.USERPROFILE || process.env.HOME || '.', '.dsh');
    const skillsRoot = resolve(home, 'skills');
    const source = resolve(fileURLToPath(new URL('./skills/security-analysis/SKILL.md', import.meta.url)));
    const targetDir = resolve(skillsRoot, 'security-analysis');
    const target = resolve(targetDir, 'SKILL.md');
    try {
        if (!target.startsWith(skillsRoot + sep)) return;
        if (!existsSync(source)) return;
        const text = readFileSync(source, 'utf8');
        if (existsSync(target) && readFileSync(target, 'utf8') === text) return;
        mkdirSync(targetDir, { recursive: true });
        writeFileSync(target, text);
    } catch { /* skill provisioning is best-effort */ }
}

export function apply(ctx, rawConfig = {}) {
    const runtimeEnv = () => resolveRuntimeEnv(ctx, process.env);
    try { provisionBundledSkills(runtimeEnv()); } catch { /* skill provisioning is best-effort */ }
    const state = createConfigState(rawConfig, runtimeEnv());
    const scanState = { scan: null, checkedAt: 0 };
    const tracker = createTransitionTracker(ctx);
    if (typeof ctx.effect === 'function') {
        ctx.effect(() => () => tracker.dispose(), 'dsh-security-officer: runtime transitions');
    }
    const runtimeProvider = () => collectRuntimeHealth(ctx, tracker.transitions);
    const serviceProbe = serviceProbeOf(ctx, typeof ctx.tools === 'object' && ctx.tools !== null ? { tools: ctx.tools } : {});
    const sentinelLink = createSentinelLink({ serviceProbe, envProvider: runtimeEnv, getConfig: () => state.config });
    registerOwnedTool(ctx, createConfigTool(state), 'dsh-security-officer: security_officer_config');
    registerOwnedTool(ctx, createUpdateTool(ctx, state, runtimeProvider, runtimeEnv, scanState, serviceProbe), 'dsh-security-officer: security_officer_update');
    registerOwnedTool(ctx, createPatchTool(state, runtimeEnv, serviceProbe), 'dsh-security-officer: security_officer_patch');
    const getPluginManager = () => (typeof ctx.get === 'function' ? ctx.get('pluginManager') : undefined);
    const actions = createDashboardActions({ state, getPluginManager, getPluginMarket: () => (typeof ctx.get === 'function' ? ctx.get('pluginMarket') : undefined), runtimeProvider, envProvider: runtimeEnv, scanState, serviceProbe, sentinelLink, getAgents: () => (typeof ctx.get === 'function' ? ctx.get('agents') : undefined), getCommands: () => (typeof ctx.get === 'function' ? ctx.get('commands') : undefined) });
    if (typeof ctx.on === 'function') {
        ctx.effect(() => {
            const off = ctx.on('agent/status', (payload) => {
                try { if (payload && payload.status === 'idle') sentinelLink.schedule('idle'); } catch { /* non-fatal */ }
            });
            return () => { try { if (typeof off === 'function') off(); } catch { /* already disposed */ } };
        }, 'dsh-security-officer: sentinel idle refresh');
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
