// 模型面文案集中处：这些字符串会作为工具错误进入上下文，是最常被优化的部分。
// 改文案只改这里；index.js 不再内联。占位符用 {name}，由 render() 一次性替换。
// 计数口径（Owner 2026-10-31）：只按 step 计——一段 run_code 程序算一步，程序内多少次嵌套调用都不推进熔断。
export const MESSAGES = Object.freeze({
    softBlock:
        'Blocked: {steps} step(s) since the last completed todo (soft={soft}, completed={done}). '
        + 'Rewriting the list does not count. Honest ways out: mark a genuinely finished item completed, '
        + 'update_goal blocked, or ask the Owner.',
    hardBlock:
        'Blocked: {steps} step(s) since the last completed todo (hard={hard}, completed={done}). '
        + 'Only honest progress passes: mark a genuinely finished item completed, update_goal blocked, or ask the Owner '
        + '— never mark work complete just to unblock.',
    // 会话内首次越过软阈值：一次性长告警，等于在软档"软加载"插件提示词库；
    // 之后再越线只发短提醒（ptcSoftNotice），不为重复的长文案每步付费。
    // 两条都由 index.js 以 developer/message 注入（v0.7.0），走同一通道；首次之后被忽略源于短提醒不带后果，
    // 故两条统一 [Warning] 前缀与 "tools banned" 收尾，差别只在正文详略。
    ptcFirstSoftNotice:
        '[Warning] [exploration-guard] {steps} step(s) since the last completed todo.\n'
        + 'Exploration that does not advance a todo is counted. At the hard limit ({hard} step(s)) the brake trips and run_code is disabled.\n'
        + 'Ways to reset the count: 1) write a genuinely completed todo whose content signature has never appeared; '
        + '2) update the goal to a terminal state (complete or blocked); 3) stop the current loop.\n'
        + 'Act on this now to avoid tools being banned.',
    // 短提醒只在该越过软线的**节点**出现一次，不按步重复（Owner 2026-11-12：忽略一次就会一直忽略，
    // 而它最终总要撞硬阈值——重复只是白付上下文）。因此它只讲"现在该做什么"，具体约束指回首次长提醒。
    ptcSoftNotice:
        '[Warning] [exploration-guard] {steps} step(s) since the last completed todo. Update the todo list. Act on this now to avoid tools being banned.',
    // 硬阈值：锁的是"开始新程序"，正在跑的程序不打断；下一步计数重置即解锁。
    ptcHardBlock:
        '[exploration-guard] The hard limit ({hard} step(s)) is reached. run_code is disabled: '
        + 'stop the loop and report to the Owner in a short message. '
        + 'The count resets on the next round and tool calls resume.',
});

/** 渲染一条模型面文案：单次替换全部占位符。 */
export function render(template, values) {
    return template.replace(/\{(\w+)\}/g, (match, key) => (key in values ? String(values[key]) : match));
}
