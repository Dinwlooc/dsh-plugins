import { createConfigState } from './config.js';
import { createDashboardActions, mountRoutes, OFFICER_ID, OFFICER_VERSION, OFFICER_CAPABILITIES } from './routes.js';
import { MESSAGES, ISSUE_MESSAGES, render } from './messages.js';
import { listSchemes, previewScheme } from './schemes.js';
import {
    resolveRuntimeEnv, serviceProbeOf, registerOwnedTool, mountOfficerPanel,
    registerOfficerPlatform, createDiagnosticIssue,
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
                schemeId: { type: 'string', description: 'Optional target scheme id (soft-budget-watch or hard-os-quota).' },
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

export function apply(ctx, rawConfig = {}) {
    const runtimeEnv = () => resolveRuntimeEnv(ctx);
    const state = createConfigState(rawConfig, runtimeEnv());
    const serviceProbe = serviceProbeOf(ctx);
    const actions = createDashboardActions({ state, envProvider: runtimeEnv, serviceProbe });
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
    mountOfficerPanel(ctx, {
        name: 'dsh-budget-officer-panel',
        inject: ['webServer'],
        label: 'dsh-budget-officer: panel routes',
        mountRoutes: (webServer) => mountRoutes(webServer, actions),
    });
}
