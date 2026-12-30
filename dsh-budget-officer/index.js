import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConfigState } from './config.js';
import { createDashboardActions, mountRoutes, OFFICER_ID, OFFICER_VERSION, OFFICER_CAPABILITIES } from './routes.js';
import { MESSAGES, ISSUE_MESSAGES, render } from './messages.js';
import { listSchemes, previewScheme } from './schemes.js';
import { ADAPTERS } from './adapters/index.js';
import {
    resolveRuntimeEnv, serviceProbeOf, registerOwnedTool, mountOfficerPanel,
    registerOfficerPlatform, createDiagnosticIssue,
    collectOfficerPatches, normalizeOfficerPatch, serializeOfficerPatch, hashPatchText,
    saveOfficerPatch, enableOfficerPatch, disableOfficerPatch, rollbackOfficerPatch,
} from './lib/officer-kit/index.js';

export const name = 'budget-officer';
export const inject = ['tools'];
export const version = OFFICER_VERSION;

function disabledIssue() {
    return createDiagnosticIssue({
        code: 'E_OFFICER_DISABLED', severity: 'warn', layer: 'officer', source: OFFICER_ID,
        user: ISSUE_MESSAGES.disabled,
        developer: { observed: 'config.enabled=false' },
        llm: { summary: 'budget-officer disabled', facts: { enabled: false } },
        quickActionIds: ['config-set'],
    });
}
function configInvalidIssue(key, reason) {
    return createDiagnosticIssue({
        code: 'E_CONFIG_INVALID', severity: 'warn', layer: 'officer', source: OFFICER_ID,
        user: ISSUE_MESSAGES.configInvalid,
        developer: { observed: 'key=' + String(key) + ': ' + String(reason) },
        llm: { summary: 'config rejected: ' + String(key) + ': ' + String(reason), facts: { key: String(key) } },
        quickActionIds: ['config-set'],
    });
}
async function currentIssues(actions) {
    try { return typeof actions.issuesNow === 'function' ? await actions.issuesNow() : []; } catch { return []; }
}

function createStatusTool(actions, state) {
    return {
        name: 'budget_officer_status',
        description: MESSAGES.statusDescription,
        parameters: { type: 'object', additionalProperties: false, properties: {} },
        output: { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }] },
        async execute() {
            if (state.config.enabled !== true) return { ok: false, disabled: true, schema: 'dsh-budget-officer/overview@1', reason: MESSAGES.disabled, issues: [disabledIssue()] };
            return actions.overview();
        },
    };
}
function createConvertTool(actions) {
    return {
        name: 'budget_officer_convert',
        description: MESSAGES.convertDescription,
        parameters: {
            type: 'object', additionalProperties: false,
            properties: {
                amount: { type: 'number', description: 'Positive budget amount.' },
                unit: { type: 'string', enum: ['CNY','USD','weightedTokens','rawTokens'], description: 'Input unit.' },
                schemeId: { type: 'string', description: 'Optional target scheme id (soft-budget-watch or hard-budget-guard).' },
            },
            required: ['amount','unit'],
        },
        output: { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }] },
        async execute(args = {}) {
            const result = await actions.preview({ schemeId: args.schemeId, amount: args.amount, unit: args.unit });
            if (!result || typeof result !== 'object') return result;
            return { ...result, issues: Array.isArray(result.issues) ? result.issues : [] };
        },
    };
}
function createConfigTool(state, actions) {
    return {
        name: 'budget_officer_config',
        description: MESSAGES.configDescription,
        parameters: {
            type: 'object', additionalProperties: false,
            properties: {
                action: { type: 'string', enum: ['list','get','set'] },
                key: { type: 'string' },
                value: {},
            },
            required: ['action'],
        },
        output: { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }] },
        async execute(args = {}) {
            const action = args.action || 'list';
            const issues = await currentIssues(actions);
            if (action === 'list') return { ...actions.configList(), issues };
            if (action === 'get') {
                const key = typeof args.key === 'string' ? args.key : '';
                const found = state.describe().keys.find((k) => k.key === key);
                return found ? { ok: true, key: found, issues } : { ok: false, error: render(MESSAGES.unknownKey, { key }), issues };
            }
            if (action === 'set') {
                if (typeof args.key !== 'string' || !args.key) return { ok: false, error: render(MESSAGES.unknownKey, { key: String(args.key) }), issues };
                const outcome = state.set(args.key, args.value);
                if (outcome.ok) return { ok: true, key: outcome.key, value: outcome.value, source: outcome.source, issues };
                const reason = render(MESSAGES.invalidValue, { key: args.key, reason: outcome.error });
                return { ok: false, error: reason, issues: [...issues, configInvalidIssue(args.key, outcome.error)] };
            }
            return { ok: false, error: 'unsupported action: ' + String(action), issues };
        },
    };
}

function jsonSafe(value) {
    try { return JSON.parse(JSON.stringify(value)); } catch { return String(value); }
}
function createPatchTool(state, envProvider, serviceProbe) {
    const resolveEnv = () => (typeof envProvider === 'function' ? envProvider() : process.env);
    const dirName = 'budget-officer';
    const adapters = () => ADAPTERS.map((adapter) => adapter.id);
    const issuesOf = (result) => (result && Array.isArray(result.issues) ? result.issues : []);
    const failed = (action, message, code, facts) => jsonSafe({ ok: false, action, error: message, issues: [createDiagnosticIssue({ code: code || 'E_PATCH_TOOL_FAILED', severity: 'warn', layer: 'patch', source: OFFICER_ID, user: { title: { zh: '补丁操作失败', en: 'Patch action failed' }, summary: { zh: message, en: message }, nextSteps: [] }, developer: { observed: message }, llm: { summary: message, facts: facts || {} } })] });
    return {
        name: MESSAGES.patchToolName,
        description: MESSAGES.patchDescription,
        parameters: {
            type: 'object', additionalProperties: false,
            properties: {
                action: { type: 'string', enum: ['list', 'validate', 'save', 'enable', 'disable', 'rollback'], description: 'list collected patches; validate a patch object and return its sha256; save a declarative patch (disabled); enable/disable/rollback a saved patch.' },
                patch: { type: 'object', additionalProperties: true, description: 'Declarative patch object for validate or save (schema dsh-officer-kit/patch@1; no executable code, routes or RPC).' },
                id: { type: 'string', description: 'Patch id for enable, disable or rollback.' },
                sha256: { type: 'string', description: 'sha256 returned by validate/save; required by enable and must match the current file.' },
            },
        },
        output: { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }] },
        async execute(args = {}) {
            const action = typeof args.action === 'string' && args.action !== '' ? args.action : 'list';
            try {
                if (action === 'list') {
                    const collection = collectOfficerPatches({ officerId: OFFICER_ID, dirName, env: resolveEnv(), profileDir: '', patchesEnabled: state.config.patchesEnabled === true, existingAdapters: adapters(), serviceProbe, now: new Date() });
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
                return failed(action, String(error && error.message ? error.message : error), 'E_PATCH_TOOL_FAILED', { action: String(action) });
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
    const source = resolve(fileURLToPath(new URL('./skills/budget-analysis/SKILL.md', import.meta.url)));
    const targetDir = resolve(skillsRoot, 'budget-analysis');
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
    const runtimeEnv = () => resolveRuntimeEnv(ctx);
    try { provisionBundledSkills(runtimeEnv()); } catch { /* skill provisioning is best-effort */ }
    const state = createConfigState(rawConfig, runtimeEnv());
    const serviceProbe = serviceProbeOf(ctx);
    const actions = createDashboardActions({ state, envProvider: runtimeEnv, serviceProbe });
    if (typeof ctx.effect === 'function') {
        ctx.effect(() => {
            const timer = setInterval(() => {
                try { Promise.resolve(actions.syncTick()).catch(() => {}); Promise.resolve(actions.priceTick()).catch(() => {}); } catch { /* best effort */ }
            }, 5000);
            if (timer && typeof timer.unref === 'function') timer.unref();
            return () => clearInterval(timer);
        }, 'budget-officer: budget sync tick');
    }
    const registration = registerOfficerPlatform(ctx, {
        officerId: OFFICER_ID,
        version: OFFICER_VERSION,
        displayName: 'Budget Officer',
        capabilities: [...OFFICER_CAPABILITIES],
        getSnapshot: () => actions.getReadModel(),
        getSection: (sectionId, options) => actions.getSection(sectionId, options),
    });
    if (typeof actions.setPublisher === 'function') actions.setPublisher((model) => registration.publish(model));
    registerOwnedTool(ctx, createStatusTool(actions, state), 'dsh-budget-officer: budget_officer_status');
    registerOwnedTool(ctx, createConvertTool(actions), 'dsh-budget-officer: budget_officer_convert');
    registerOwnedTool(ctx, createConfigTool(state, actions), 'dsh-budget-officer: budget_officer_config');
    registerOwnedTool(ctx, createPatchTool(state, runtimeEnv, serviceProbe), 'dsh-budget-officer: budget_officer_patch');
    mountOfficerPanel(ctx, {
        name: 'dsh-budget-officer-panel',
        inject: ['webServer'],
        label: 'dsh-budget-officer: panel routes',
        mountRoutes: (webServer) => mountRoutes(webServer, actions),
    });
}
