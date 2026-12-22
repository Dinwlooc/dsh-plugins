// Integration compatibility layer: action descriptors, contract probes and generic dispatch.
// Each contract declares the host service it needs and the patch actions the budget officer
// may deploy into the linked plugin's configuration. Core routes and UI stay plugin-agnostic.

export const INTEGRATION_CONTRACTS = Object.freeze({
    'dsh-cost-meter': Object.freeze({
        service: 'costMeter',
        requiredMethods: Object.freeze(['getState', 'updateConfig']),
        actions: Object.freeze([
            Object.freeze({
                id: 'qwen-enable-cli',
                cliKey: 'qwen',
                whenStates: Object.freeze(['disabled', 'unknown', 'error', 'login-required', 'stale', 'cli-missing']),
                label: Object.freeze({ zh: '一键启用千问 CLI 额度查询', en: 'Enable Qwen CLI quota query' }),
                description: Object.freeze({ zh: '在 dsh-cost-meter 中开启 codingPlans.qwen.enabled 并切换 quotaSource=cli；完成后若 CLI 已登录即可读取额度。', en: 'Set codingPlans.qwen.enabled=true and quotaSource=cli in dsh-cost-meter; quota is read once the CLI is logged in.' }),
                primary: true,
                method: 'updateConfig',
                patch: Object.freeze({ codingPlans: Object.freeze({ qwen: Object.freeze({ enabled: true, quotaSource: 'cli' }) }) }),
            }),
        ]),
    }),
});

export function probeIntegrationContract(contract, serviceProbe) {
    if (!contract) return { available: false, compatible: false, reason: 'unknown integration contract', missingMethods: [] };
    const expected = Array.isArray(contract.requiredMethods) ? contract.requiredMethods : [];
    let service;
    if (typeof serviceProbe === 'function') {
        try { service = serviceProbe(contract.service); } catch { service = undefined; }
    }
    if (!service || typeof service !== 'object') return { available: false, compatible: false, reason: contract.service + ' service unavailable', missingMethods: [...expected] };
    const missingMethods = expected.filter((method) => typeof service[method] !== 'function');
    return { available: true, compatible: missingMethods.length === 0, reason: missingMethods.length === 0 ? '' : contract.service + ' missing method(s): ' + missingMethods.join(', '), missingMethods, service };
}

function findAction(actionId) {
    for (const [name, contract] of Object.entries(INTEGRATION_CONTRACTS)) {
        const action = (contract.actions || []).find((item) => item && item.id === actionId);
        if (action) return { name, contract, action };
    }
    return null;
}

export function listActionsForCliItem(item, { serviceProbe } = {}) {
    if (!item || typeof item.key !== 'string') return [];
    const out = [];
    for (const [name, contract] of Object.entries(INTEGRATION_CONTRACTS)) {
        const probe = probeIntegrationContract(contract, serviceProbe);
        for (const action of contract.actions || []) {
            if (!action || action.cliKey !== item.key) continue;
            if (Array.isArray(action.whenStates) && action.whenStates.length > 0 && !action.whenStates.includes(item.state)) continue;
            out.push({
                id: action.id, integration: name, cliKey: action.cliKey,
                label: action.label, description: action.description, primary: action.primary === true,
                rpc: '/budget-officer/api/action',
                available: probe.available && probe.compatible,
                reason: probe.available && probe.compatible ? '' : probe.reason,
            });
        }
    }
    return out;
}

export async function executeIntegrationAction({ actionId, serviceProbe } = {}) {
    const found = findAction(String(actionId || ''));
    if (!found) return { ok: false, error: 'unknown action: ' + String(actionId) };
    const probe = probeIntegrationContract(found.contract, serviceProbe);
    if (!probe.available || !probe.compatible) return { ok: false, error: probe.reason || 'integration incompatible' };
    const method = found.action.method || 'updateConfig';
    if (typeof probe.service[method] !== 'function') return { ok: false, error: found.contract.service + ' missing method: ' + method };
    try {
        await probe.service[method](found.action.patch);
        return { ok: true, actionId: found.action.id, integration: found.name, applied: true };
    } catch (error) {
        return { ok: false, error: String(error && error.message ? error.message : error) };
    }
}

export function checkBudgetWatchGrantCompatibility(adapters = []) {
    const adapter = (Array.isArray(adapters) ? adapters : []).find((item) => item && item.id === 'budget-watch');
    if (!adapter) return { ok: false, error: 'budget-watch adapter unavailable' };
    if (adapter.installed !== true) return { ok: false, error: 'budget-watch is not installed' };
    if (adapter.enabled === false) return { ok: false, error: 'budget-watch is disabled' };
    if (adapter.compatibility && adapter.compatibility !== 'compatible') return { ok: false, error: 'budget-watch compatibility is ' + adapter.compatibility };
    return { ok: true };
}
