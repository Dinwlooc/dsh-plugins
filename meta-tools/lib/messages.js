// 模型面文案集中处：这些字符串会作为工具输出/错误提示进入上下文，是最常被优化的部分。
// 改文案只改这里；各工具文件只留数据装配。占位符用 {name}，由 render() 一次性替换。
export const MESSAGES = Object.freeze({
    // meta_route：每次冷启动都会调用，是模型面最高频的一段
    routeError: 'meta_route {code}',
    routeSetup: 'meta_route: model={who} no task types | setup: {steps} | library={dir}',
    routeList: 'meta_route: model={who} taskTypes=[{types}] | knowledge={kb} (search after taskType) | library={dir}',
    routeMustRead: 'meta_route: {who}/{taskType} must-read {n}: {files}{opt} | knowledge: search {kb}/{taskType}',
    // v3.1 inventory: one call carries every type's path plan (no bodies, no line counts).
    routePlan: 'meta_route: model={who} taskTypes=[{types}] | shared: {shared}{boot} | {perType} | knowledge={kb} (search after routing) | library={dir}{opt}',

    // 推理摘要（v6 起无工具，只剩投影；这里保留错误提示的位置）

    // meta_alias
    aliasError: 'meta_alias {code}',
    aliasList: 'meta_alias: {body}',
    aliasChange: 'meta_alias {action}: {changed} | {body}{warning}',

    // meta_tasktype
    tasktypeError: 'meta_tasktype {code}',
    tasktypeState: 'meta_tasktype: active=[{active}] removed=[{removed}]',
    tasktypeChange: 'meta_tasktype {action}: {changed} | active=[{active}] removed=[{removed}]',

    // meta_config（v1.0.0：tasktype/alias/theme 合并；错误文案）
    configError: 'meta_config {code}: {hint}',

    // meta_seat（v1.0.0：浏览、自定义、调遣席位）
    seatError: 'meta_seat {code}{hint}',
    seatList: 'meta_seat: {body}',
    seatShow: 'meta_seat show: {body}',
    seatSave: 'meta_seat save: {id} | {path}\n{body}',
    seatRemove: 'meta_seat remove: {id} removed={removed}',
    seatReuse: 'meta_seat dispatch reuse: {seat} agentId={agentId} (requested {requested}) messageId={messageId}',
    seatDispatch: 'meta_seat dispatch: {seat} candidate={candidate} {provider}/{model} mode={mode} agentId={agentId} child={childId} | attempts: {attempts}{out}',
    seatToolLocked: 'skill gate: tool {tool} is locked until one of these skills loads: {skills}',

    // custom_tool：工作区工具库（按任务类型的树 / 文档页 / 执行）
    customToolList: 'custom_tool: {n} tools (cache hit {cached}) at {root}\n{rows}',
    customToolTypes: 'custom_tool: {n} task types ({m} tools) at {root}\n{rows}\n{hint}',
    customToolRun: 'custom_tool run {id}: exit={exit} {ms}ms',
    customToolRunBackground: 'custom_tool run {id}: background job started after {thresholdMs}ms (jobId={jobId}); retrieve output with job_output / job_list',
    customToolError: 'custom_tool {code}{hint}',
    // meta_kb：知识库清点与规范校验
    kbError: 'meta_kb {code}{hint}',
    kbList: 'meta_kb: {papers} papers in {types} types\n{rows}',
    kbCheck: 'meta_kb check: {verdict} — {errors} errors, {warns} warns{rows}',
    kbNext: 'meta_kb next: {next} (used {used})',

    // 提示语（随错误码回给模型）
    hintModelUnknown: 'no request/context seen yet for this session; retry after your next turn starts',
    hintFromRequired: 'from is required (the raw session model id)',
    hintToRequired: 'to is required (the identity model id whose library to reuse)',
    hintSameModel: 'from and to are the same model — nothing to alias',
    hintPathRequired: 'path is required',
    hintMustReadNative: 'open these paths with your native read tool; bodies are not inlined',
});

/** 渲染一条模型面文案：单次替换全部占位符。 */
export function render(template, values) {
    return template.replace(/\{(\w+)\}/g, (match, key) => (key in values ? String(values[key]) : match));
}
