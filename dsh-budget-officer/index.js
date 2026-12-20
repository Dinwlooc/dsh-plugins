import path from 'node:path';
import { createConfigState } from './config.js';
import { createDashboardActions, mountRoutes } from './routes.js';
import { MESSAGES, render } from './messages.js';
import { listSchemes, previewScheme } from './schemes.js';

export const name = 'budget-officer';
export const inject = ['tools'];

function createStatusTool(actions, state) {
    return {
        name: 'budget_officer_status',
        description: MESSAGES.statusDescription,
        parameters: { type: 'object', additionalProperties: false, properties: {} },
        output: { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }] },
        async execute() {
            if (state.config.enabled !== true) return { ok: false, disabled: true, schema: 'dsh-budget-officer/overview@1', reason: MESSAGES.disabled };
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
        async execute(args = {}) { return actions.preview({ schemeId: args.schemeId, amount: args.amount, unit: args.unit }); },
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
            if (action === 'list') return actions.configList();
            if (action === 'get') {
                const key = typeof args.key === 'string' ? args.key : '';
                const found = state.describe().keys.find((k) => k.key === key);
                return found ? { ok: true, key: found } : { ok: false, error: render(MESSAGES.unknownKey, { key }) };
            }
            if (action === 'set') {
                if (typeof args.key !== 'string' || !args.key) return { ok: false, error: render(MESSAGES.unknownKey, { key: String(args.key) }) };
                const outcome = state.set(args.key, args.value);
                return outcome.ok ? { ok: true, key: outcome.key, value: outcome.value, source: outcome.source } : { ok: false, error: render(MESSAGES.invalidValue, { key: args.key, reason: outcome.error }) };
            }
            return { ok: false, error: 'unsupported action: ' + String(action) };
        },
    };
}

export function apply(ctx, rawConfig = {}) {
    const runtimeEnv = () => {
        const env = { ...process.env };
        const profileContext = typeof ctx.get === 'function' ? ctx.get('profileContext') : undefined;
        const dir = profileContext && typeof profileContext.dir === 'string' ? profileContext.dir : '';
        if (dir !== '') { env.DSH_PROFILE_DIR = dir; if (!env.DSH_HOME) env.DSH_HOME = path.resolve(dir, '..', '..'); }
        return env;
    };
    const state = createConfigState(rawConfig, runtimeEnv());
    const serviceProbe = (serviceName) => { try { return typeof ctx.get === 'function' ? ctx.get(serviceName) : undefined; } catch { return undefined; } };
    const actions = createDashboardActions({ state, envProvider: runtimeEnv, serviceProbe });
    ctx.effect(() => ctx.tools.register(createStatusTool(actions, state)), 'dsh-budget-officer: budget_officer_status');
    ctx.effect(() => ctx.tools.register(createConvertTool(actions)), 'dsh-budget-officer: budget_officer_convert');
    ctx.effect(() => ctx.tools.register(createConfigTool(state, actions)), 'dsh-budget-officer: budget_officer_config');
    if (typeof ctx.plugin === 'function') {
        ctx.plugin({
            name: 'dsh-budget-officer-panel',
            inject: ['webServer'],
            apply: (wctx) => {
                wctx.effect(() => {
                    const disposers = mountRoutes(wctx.webServer, actions);
                    return () => { for (const dispose of disposers) { try { if (typeof dispose === 'function') dispose(); } catch {} } };
                }, 'dsh-budget-officer: panel routes');
            },
        });
    }
}
