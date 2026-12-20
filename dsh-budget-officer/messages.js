// 模型面文案集中处：工具描述与错误回执以此为唯一来源。
export const MESSAGES = Object.freeze({
    statusDescription: 'Read-only budget officer overview for DeepSeek Harness: aggregates quota, balance, budget control records and context billing calibers from linked plugins; returns normalized values, source status and suggested installs.',
    convertDescription: 'Preview a unified budget conversion. amount and unit (CNY, USD, weightedTokens, rawTokens) are converted into the chosen target plugin native unit; estimation assumptions are returned in the result.',
    configDescription: 'Inspect or update budget-officer own configuration. action=list returns every key; action=get reads one key; action=set writes one key to the plugin config file.',
    disabled: 'budget-officer is disabled; enable it with budget_officer_config action=set key=enabled value=true.',
    unknownKey: 'Unknown configuration key: {key}.',
    invalidValue: 'Invalid value for {key}: {reason}',
});
export function render(template, values) {
    return template.replace(/\{(\w+)\}/g, (match, key) => (Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match));
}
