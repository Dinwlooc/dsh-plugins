// 模型面文案集中处：工具描述、禁用与错误回执以此为唯一来源。
export const MESSAGES = Object.freeze({
    auditDescription:
        'Read-only static capability audit of installed DSH plugins. '
        + 'Scans plugin source files for network, subprocess/shell, filesystem, environment-variable and dynamic-code touchpoints. '
        + 'Heuristic: a hit means the pattern appears in shipped source, never that the plugin is malicious. '
        + 'Omit paths to scan the active profile dependencies; pass paths to scan explicit package directories.',
    updateDescription:
        'Comprehensive security update for the active DSH profile. ' 
        + 'action=scan asks the host plugin manager for newer compatible versions of updatable bundles; ' 
        + 'action=update scans and then applies those updates through the host plugin manager; ' 
        + 'action=check runs unified local checks without network access; ' 
        + 'action=full (one-call comprehensive security update) scans, updates, then runs unified checks: capability audit, watched security-plugin integration status and host bundle health. ' 
        + 'Version lookup and installation stay with the host plugin manager; this tool never calls package managers directly.',
    pluginManagerUnavailable: 'Host pluginManager service is unavailable; version listing and updates are delegated to the host and cannot run.',
    invalidUpdateAction: 'Unsupported update action: {action}. Expected scan, update, check or full.',
    configDescription:
        'Inspect or update security-officer own configuration. '
        + 'action=list returns every key with value, default, source and allowed range; '
        + 'action=set writes one key to the plugin config file and applies it in memory. '
        + 'Only this plugin own configuration keys are writable.',
    disabled: 'security-officer is disabled; enable it with security_officer_config action=set key=enabled value=true.',
    invalidCategories: 'Invalid categories argument; expected a non-empty subset of network, shell, fs, env, eval.',
    invalidPaths: 'paths must be an array of directory paths.',
    invalidMaxFiles: 'maxFiles must be an integer between 1 and 5000.',
    unknownKey: 'Unknown configuration key: {key}.',
    invalidValue: 'Invalid value for {key}: {reason}',
    readOnlyDenied: 'Configuration write rejected: {reason}',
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
