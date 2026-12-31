// 模型面文案集中处：这些字符串会作为工具错误进入上下文，是最常被优化的部分。
// 改文案只改这里；index.js 不再内联。占位符用 {name}，由 render() 一次性替换。
// 计数口径（Owner 2026-10-31）：只按 step 计——一段 run_code 程序算一步，程序内多少次嵌套调用都不推进熔断。
export const MESSAGES = Object.freeze({
    softBlock:
        'Blocked: {steps} step(s) since the last completed todo (soft={soft}, completed={done}). '
        + 'Rewriting the list does not count. If no effective exploration was actually produced, '
        + 'report to the Owner directly instead of faking progress with a progress tool to unlock. '
        + 'Unlock by: {unlock}.',
    hardBlock:
        '[exploration-guard] The hard limit ({hard} step(s)) is reached. All tools are disabled: '
        + 'stop the loop and report to the Owner in a short message. '
        + 'The count resets on the next round and tool calls resume.',
    softBlockPtc:
        'Blocked: {calls} run_code call(s) since the last completed todo (ptcSoft={soft}, completed={done}). '
        + 'Non-allowAlways tools in this program fail; allowAlways tools still pass. '
        + 'Rewriting the list does not count. If no effective exploration was actually produced, '
        + 'report to the Owner directly instead of faking progress with a progress tool to unlock. '
        + 'Unlock by: {unlock}.',
    hardBlockPtc:
        '[exploration-guard] The PTC hard limit ({hard} run_code call(s)) is reached. All tools are disabled: '
        + 'stop the loop and report to the Owner in a short message. '
        + 'The count resets on the next round and tool calls resume.',
    // 最后通牒（Owner 2026-12-19）：在到达软阈值的前一步开头注入，提醒模型下一步将熔断。
    ultimatum:
        '[Warning] [exploration-guard] {steps} step(s) since the last completed todo; the soft limit is {soft}. '
        + 'Without progress, the next step disables non-essential tools until progress is recorded. '
        + 'Advance the task now: mark a genuinely completed todo, update_goal blocked, or stop the current loop.',
    ultimatumPtc:
        '[Warning] [exploration-guard] {calls} run_code call(s) since the last completed todo; the PTC soft limit is {soft}. '
        + 'The next run_code call is the last before the limit; after it non-essential tools are disabled until progress is recorded. '
        + 'Advance the task now: mark a genuinely completed todo, update_goal blocked, or stop the current loop.',
    abortResume:
        '[exploration-guard] The previous loop was force-aborted at the hard threshold after repeated tool retries. '
        + 'Continue with a short status report to the Owner; do not retry blocked tools without recording progress first.',
});

/** 渲染一条模型面文案：单次替换全部占位符。 */
export function render(template, values) {
    return template.replace(/\{(\w+)\}/g, (match, key) => (key in values ? String(values[key]) : match));
}
