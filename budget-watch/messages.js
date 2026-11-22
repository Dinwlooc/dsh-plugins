// 模型面文案集中处：这些字符串会作为 developer/用户消息进入上下文，是最常被优化的部分。
// 改文案只改这里；index.js 不再内联。占位符用 {name}，由 render() 一次性替换。
// 口径（Owner 2026-11-18）：模型面文案一律英文；首次越线给全文（含该做什么），
// 之后只报预算到哪了，不再携带提示句段——重复的建议每步都要付费，且已被忽略一次就会被忽略到底。
export const MESSAGES = Object.freeze({
    // 首次越线：全文，含动作建议。
    warnThresholdFirst:
        '[budget-watch] {pct} of the budget is used ({used}/{granted}). Prepare to wrap up.',
    warnAccelerateFirst:
        '[budget-watch] {pct} of the budget is used ({used}/{granted}). Compress steps: batch calls, '
        + 'cut exploration, ask the Owner instead of guessing.',
    warnStopFirst:
        '[budget-watch] Budget exhausted ({pct}, {used}/{granted}). Stop file output: report status and '
        + 'remaining work to the Owner, then wait for a new grant.',
    // 之后越线：只报位置，不给建议。
    noticeBrief: '[budget-watch] Budget {pct} used ({used}/{granted}).',
    statusUnregistered:
        '[budget-watch] No budget registered; this session has used {total} tok. Call budget_register(tokens=...) after a grant.',
    statusRegistered: '[budget-watch] granted={granted} used={used} remaining={remaining} pct={pct}',
    statusWarning: 'warn: {warnings}',
    errSessionIdInvalid: 'sessionId invalid: letters, digits and . _ : - only',
    errNoSession: 'No owning session for this call; pass sessionId explicitly for parallel sessions.',
    defaultRatesWarning: 'defaultRates invalid — falling back to flash rates',
    autoRegistered:
        '[budget-watch] No budget register for {rounds} rounds; auto-registered granted={granted} (re-baselined from the current reading).',
    panelStepFirst:
        '[budget-watch] This step cost {pct} of the cold-start baseline. Compress steps: batch calls, cut exploration, ask the Owner.',
    panelStepBrief: '[budget-watch] This step cost {pct} of the cold-start baseline.',
    panelStopFirst:
        '[budget-watch] This step cost {pct} of the cold-start baseline. Stop file output: report status and remaining work to the Owner.',
    pricesDropped: 'prices: dropped {dropped} invalid row(s)',
});

/** 渲染一条模型面文案：单次替换全部占位符。 */
export function render(template, values) {
    return template.replace(/\{(\w+)\}/g, (match, key) => (key in values ? String(values[key]) : match));
}
