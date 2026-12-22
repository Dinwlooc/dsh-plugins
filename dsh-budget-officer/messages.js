// 模型面文案集中处：工具描述与错误回执以此为唯一来源。
export const MESSAGES = Object.freeze({
    statusDescription: 'Read-only budget officer overview for DeepSeek Harness: aggregates quota, cost, budget control records and funding amortization from linked plugins; returns normalized values, source status and suggested installs.',
    convertDescription: 'Preview a unified budget conversion. amount and unit (CNY, USD, weightedTokens, rawTokens) are converted into the chosen target plugin native unit; estimation assumptions are returned in the result.',
    configDescription: 'Inspect or update budget-officer own configuration. action=list returns every key; action=get reads one key; action=set writes one key to the plugin config file.',
    disabled: 'budget-officer is disabled; enable it with budget_officer_config action=set key=enabled value=true.',
    unknownKey: 'Unknown configuration key: {key}.',
    invalidValue: 'Invalid value for {key}: {reason}',
    patchToolName: 'budget_officer_patch',
    patchInvalidAction: 'Unsupported patch action: {action}. Expected list, validate, save, enable, disable or rollback.',
    patchDescription:
        'Manage declarative local patches for budget-officer (Phase 1, no executable code). '
        + 'action=list shows collected patches and their status; '
        + 'action=validate normalizes a patch object and returns its sha256; '
        + 'action=save writes a validated patch (forced disabled) and returns its sha256; '
        + 'action=enable enables a saved patch only when the supplied sha256 matches and patchesEnabled is true; '
        + 'action=disable disables an enabled patch; '
        + 'action=rollback restores the previous saved patch snapshot (disabled). '
        + 'Only declarative JSON sources, manual commands and https links are accepted; patches remain local-only.',
});
export function render(template, values) {
    return template.replace(/\{(\w+)\}/g, (match, key) => (Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match));
}

// 结构化问题报告（DiagnosticIssue）的三方文案来源。
export const ISSUE_MESSAGES = Object.freeze({
    adapterUnavailable: { title: { zh: '集成适配器不可用', en: 'Integration adapter unavailable' }, summary: { zh: '适配器未安装，相关数据段已标记为不可用。', en: 'Adapter is not installed; related sections are marked unavailable.' } },
    adapterDisabled: { title: { zh: '集成适配器未启用', en: 'Integration adapter disabled' }, summary: { zh: '适配器已安装但未启用，相关数据可能缺失。', en: 'Adapter is installed but not enabled; related data may be missing.' } },
    adapterIncompatible: { title: { zh: '集成适配器不兼容', en: 'Integration adapter incompatible' }, summary: { zh: '适配器版本或契约不兼容，数据可能降级。', en: 'Adapter version or contract is incompatible; data may be degraded.' } },
    adapterError: { title: { zh: '集成适配器异常', en: 'Integration adapter error' }, summary: { zh: '适配器采集时报告错误。', en: 'Adapter reported an error while collecting data.' } },
    anomalyBudgetOver: { title: { zh: '会话预算超支', en: 'Session budget exceeded' }, summary: { zh: '有会话已超出授权预算。', en: 'One or more sessions exceeded the granted budget.' } },
    anomalyBudgetThreshold: { title: { zh: '会话预算达到阈值', en: 'Session budget threshold reached' }, summary: { zh: '有会话达到预算提醒阈值。', en: 'One or more sessions reached the budget threshold.' } },
    anomalyPlanError: { title: { zh: '额度计划读取失败', en: 'Quota plan error' }, summary: { zh: '费用计量适配器读取某个额度计划失败。', en: 'The cost meter adapter failed to read a quota plan.' } },
    anomalyGeneric: { title: { zh: '预算异常', en: 'Budget anomaly' }, summary: { zh: '检测到预算相关异常。', en: 'A budget-related anomaly was detected.' } },
    priceCatalog: { title: { zh: '价格目录不可用', en: 'Price catalog unavailable' }, summary: { zh: '挂牌定价拉取失败，估算可能回退到缓存或缺失。', en: 'Listed pricing fetch failed; estimates may use stale cache or be missing.' } },
    probeFailed: { title: { zh: '探测标定失败', en: 'Probe calibration failed' }, summary: { zh: '最近一次手动探测未成功。', en: 'The most recent manual probe did not succeed.' } },
    grantFallback: { title: { zh: '拨款降级为 HTTP 通道', en: 'Grant degraded to HTTP channel' }, summary: { zh: 'budgetWatch service 不可用，已回退到 loopback HTTP。', en: 'budgetWatch service unavailable; fell back to loopback HTTP.' } },
    grantError: { title: { zh: '拨款服务调用失败', en: 'Grant service call failed' }, summary: { zh: 'budgetWatch service.grant 调用失败，未自动降级。', en: 'budgetWatch service.grant failed; no automatic fallback was attempted.' } },
    configInvalid: { title: { zh: '配置写入被拒绝', en: 'Config write rejected' }, summary: { zh: '配置值未通过校验，原值保持不变。', en: 'Configuration value failed validation; the previous value was kept.' } },
    disabled: { title: { zh: '预算官已停用', en: 'Budget officer disabled' }, summary: { zh: '插件已停用，概览不可用。', en: 'The plugin is disabled; the overview is unavailable.' } },
});
