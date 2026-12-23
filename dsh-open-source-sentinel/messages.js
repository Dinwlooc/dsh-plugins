/** Model-visible strings live here. Write notices are English-only. */
export const MESSAGES = Object.freeze({
    scanDescription: 'Scan a local repository or plugin package: detect repository type (single-plugin / multi-plugin / not-a-plugin-repo), resolve the effective license per plugin (package field > local LICENSE > root LICENSE, with overrides and conflicts), parse DSH adaptation (bundle patch, client pairing, engines/peer range, capabilities), and run release and static safety checks. Read-only.',
    publishDescription: 'Run release readiness checks on one local DeepSeek Harness plugin package directory: required manifest fields, files/README/LICENSE coverage, build artifacts, dsh.bundle.patch presence and package membership, client pairing, DSH compatibility declaration, capabilities, license/repository metadata and static safety rules. Read-only.',
    configDescription: 'Inspect or update open-source-sentinel configuration. list/get return every key with current value, source (env/plugin/workspace/default), default, range and apply mode. set writes one validated key to the plugin data directory config file.',
    disabled: 'Open-source sentinel is disabled by configuration (enabled=false).',
    unknownKey: 'Unknown configuration key: {key}.',
    invalidKey: 'Invalid configuration key: {key}.',
    invalidValue: 'Invalid value for {key}; expected {expected}.',
    invalidAction: 'Unsupported action: {action}. Use list, get or set.',
    pathRequired: 'A path argument is required.',
    pathNotFound: 'Path does not exist or is not a readable directory: {path}.',
    writeNoticeHeader: '[open-source-sentinel] Static safety findings in files written by this session:',
    writeNoticeItem: '- {path}:{line} [{severity}] {ruleId}: {message}',
    writeNoticeFooter: 'These are heuristic warnings; fix or justify them before continuing.',
    noticeSkipped: '(line unavailable)',
});

export function render(template, values) {
    return template.replace(/\{(\w+)\}/g, (match, key) => (key in values ? String(values[key]) : match));
}
