import { probePackage } from './adapters/shared.js';

/**
 * Standalone scheme suggestions: plugins that are NOT part of the linked
 * integration matrix. The matrix lists supported linkage sources (uninstalled
 * ones are optional installs by default); these entries are independent
 * install recommendations that fill control gaps without an adapter.
 */
export const STANDALONE_SUGGESTIONS = Object.freeze([
    {
        id: 'dsh-cost-gate',
        package: 'dsh-cost-gate',
        role: 'hard-control',
        capabilities: ['request-hard-block','soft-threshold-downgrade','usd-daily-monthly-total-budget'],
        summary: '请求级硬控制：在 llm/stream 前按 USD 日/月/总预算阻断或降级；适合需要硬封顶时独立安装。',
        install: 'dsh-cost-gate',
    },
    {
        id: 'dsh-budget-guard',
        package: 'dsh-budget-guard',
        role: 'hard-control',
        capabilities: ['request-hard-block','warn-mode','peak-valley-pricing'],
        summary: '请求级 deny/warn 预算执行与峰谷计价；作为独立控制插件，不进入联动矩阵。',
        install: 'dsh-budget-guard',
    },
    {
        id: 'tokenlid',
        package: 'dsh-token-cost-budget-limit-tokenlid',
        role: 'hard-control',
        capabilities: ['task-budget-stop','tool-refusal','model-block','loop-check'],
        summary: '任务级预算止损：到 100% 拒绝工具调用、到 120% 阻断模型请求；适合独立按任务安装。',
        install: 'dsh-token-cost-budget-limit-tokenlid',
    },
    {
        id: 'budget-governor',
        package: '@econym/dsh-budget-governor',
        role: 'hard-control',
        capabilities: ['child-agent-circuit-breaker','token-ceiling','tool-failure-ceiling'],
        summary: '子代理失控熔断：按子代理 token、连续工具失败与编辑抖动上限终止子运行。',
        install: '@econym/dsh-budget-governor',
    },
]);

export function collectSuggestions({ env = process.env, adapterIds = [] } = {}) {
    const ids = new Set(adapterIds);
    return STANDALONE_SUGGESTIONS
        .filter((item) => !ids.has(item.id))
        .map((item) => {
            const profile = probePackage(env, item.package);
            return { ...item, installed: profile.installed, enabled: profile.enabled, version: profile.version };
        })
        .filter((item) => !item.installed);
}
