// 模型面文案集中处：工具描述、禁用与错误回执以此为唯一来源。
export const MESSAGES = Object.freeze({
    updateDescription:
        'Read-only plugin update inspection for the active DSH profile. ' 
        + 'action=scan asks the host plugin manager for newer compatible versions of updatable bundles (including pinned Git candidates when the host plugin market is available) without downloading or installing anything; ' 
        + 'action=check runs unified local checks without network access and reports linked open-source sentinel findings, watched security-plugin integration status and host bundle health. ' 
        + 'The model tool cannot install or update plugins: batch updates run only from the Security Officer panel after the user reviews the pending list and confirms. ' 
        + 'Version lookup stays with the host plugin manager; this tool never calls package managers directly.',
    pluginManagerUnavailable: 'Host pluginManager service is unavailable; version listing is delegated to the host and cannot run.',
    invalidUpdateAction: 'Unsupported update action: {action}. Expected scan or check.',
    toolUpdateDisabled: 'Plugin updates are disabled for the model tool; use the Security Officer panel so the user can review the pending update list and confirm.',
    configDescription:
        'Inspect or update security-officer own configuration. '
        + 'action=list returns every key with value, default, source and allowed range; '
        + 'action=set writes one key to the plugin config file and applies it in memory. '
        + 'Only this plugin own configuration keys are writable.',
    disabled: 'security-officer is disabled; enable it with security_officer_config action=set key=enabled value=true.',
    unknownKey: 'Unknown configuration key: {key}.',
    invalidValue: 'Invalid value for {key}: {reason}',
    readOnlyDenied: 'Configuration write rejected: {reason}',
    backfillDisabled: 'Security backfill is disabled (backfillEnabled=false).',
    backfillProviderUnavailable: 'No compatible five-dimension scoring linkage is available; /score backfill commands cannot be offered.',
    backfillNoTargets: 'No installed plugin with a repository mapping has five-dimension gaps.',
    backfillSessionUnavailable: 'No live agent is available for the requested session; no /score command was sent.',
    backfillCommandUnavailable: 'Host command channel service is unavailable; no /score command was sent.',
    backfillCommandMissing: 'The score command is not registered for this session; no /score command was sent.',
    backfillSendFailed: 'The command channel did not accept the /score command: {detail}',
    patchToolName: 'security_officer_patch',
    patchInvalidAction: 'Unsupported patch action: {action}. Expected list, validate, save, enable, disable or rollback.',
    patchDescription:
        'Manage declarative local patches for security-officer (Phase 1, no executable code). '
        + 'action=list shows collected patches and their status; '
        + 'action=validate normalizes a patch object and returns its sha256; '
        + 'action=save writes a validated patch (forced disabled) and returns its sha256; '
        + 'action=enable enables a saved patch only when the supplied sha256 matches and patchesEnabled is true; '
        + 'action=disable disables an enabled patch; '
        + 'action=rollback restores the previous saved patch snapshot (disabled). '
        + 'Only declarative JSON sources, manual commands and https links are accepted; patches remain local-only.',
});

/** 渲染一条模型面文案：单次替换全部占位符。 */
export function render(template, values) {
    return template.replace(/\{(\w+)\}/g, (match, key) => (
        Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match
    ));
}
