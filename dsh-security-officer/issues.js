// Unified tri-party DiagnosticIssue builders (officer-kit schema), shared by tools, overview and read model.
import { createDiagnosticIssue, normalizeIssues, redactSecrets } from './lib/officer-kit/index.js';

function issue(input) {
    return createDiagnosticIssue({
        source: 'security-officer',
        ...input,
    });
}

function safeText(value, maxLength = 400) {
    return redactSecrets(value === undefined || value === null ? '' : (typeof value === 'string' ? value : JSON.stringify(value)), maxLength);
}

export { issue as createOfficerIssue };

/** One model-tool error/notice as a strict DiagnosticIssue. */
export function officerErrorIssue(error, { code = 'E_OFFICER_ERROR', severity = 'error', layer = 'officer', user, llm, facts, capturedAt } = {}) {
    const message = safeText(error && error.message ? error.message : error);
    return issue({
        code,
        severity,
        layer,
        capturedAt,
        user: user || {
            title: { zh: '安全官请求失败', en: 'Security Officer request failed' },
            summary: { zh: message, en: message },
            nextSteps: [],
        },
        developer: { channels: { officer: message }, observed: message },
        llm: { summary: llm || message, facts: { ...(facts || {}), error: message } },
    });
}

/** Host bundle / plugin-manager errors. */
export function hostErrorIssue(entry, capturedAt) {
    const name = entry && typeof entry.name === 'string' ? entry.name : 'host';
    const raw = entry && entry.error !== undefined ? safeText(entry.error) : 'host bundle error';
    return issue({
        code: 'E_HOST_BUNDLE_ERROR',
        severity: 'warn',
        layer: 'host',
        capturedAt,
        user: {
            title: { zh: '宿主插件清单异常', en: 'Host bundle error' },
            summary: { zh: '宿主报告插件 ' + name + ' 存在错误，相关检查可能不完整。', en: 'The host reported an error for bundle ' + name + '; related checks may be incomplete.' },
            nextSteps: [],
        },
        developer: { channels: { host: raw }, observed: 'bundle ' + name + ': ' + raw },
        llm: { summary: 'host bundle error: ' + name, facts: { name } },
    });
}

export function hostUnavailableIssue(message, capturedAt) {
    const text = safeText(message || 'host pluginManager unavailable');
    return issue({
        code: 'E_HOST_PLUGIN_MANAGER_UNAVAILABLE',
        severity: 'warn',
        layer: 'host',
        capturedAt,
        user: {
            title: { zh: '宿主服务不可用', en: 'Host service unavailable' },
            summary: { zh: '宿主 pluginManager 服务不可用，版本扫描与更新已跳过。', en: 'The host pluginManager service is unavailable; version scanning and updates were skipped.' },
            nextSteps: [],
        },
        developer: { channels: { host: text }, observed: text },
        llm: { summary: 'host pluginManager unavailable: ' + text, facts: { service: 'pluginManager' } },
    });
}

/** Watched integration compatibility problems (missing methods/tools or changed data contracts). */
export function integrationIssue(item, capturedAt) {
    const name = item && typeof item.name === 'string' ? item.name : 'integration';
    const compatibility = item && typeof item.compatibility === 'string' ? item.compatibility : 'mismatch';
    const observed = safeText({
        compatibility,
        mode: item && item.mode ? item.mode : null,
        probe: item && item.probe ? item.probe : null,
        toolProbe: item && item.toolProbe ? item.toolProbe : null,
        dataIncompatible: Boolean(item && item.data && item.data.incompatible === true),
        reason: item && item.data && item.data.reason ? item.data.reason : null,
    });
    return issue({
        code: 'E_INTEGRATION_MISMATCH',
        severity: 'warn',
        layer: 'adapter',
        capturedAt,
        user: {
            title: { zh: '集成契约不匹配', en: 'Integration contract mismatch' },
            summary: { zh: '被观察插件 ' + name + ' 的接口或数据契约与安全官适配器不一致（' + compatibility + '）。', en: 'Watched plugin ' + name + ' differs from the Security Officer adapter contract (' + compatibility + ').' },
            nextSteps: [],
        },
        developer: { channels: { integration: observed }, expectedContract: 'dsh-security-officer/integration-adapter@1', observed, versions: item && typeof item.version === 'string' ? { installed: item.version } : {} },
        llm: { summary: 'integration mismatch: ' + name + ' (' + compatibility + ')', facts: { name, compatibility } },
    });
}

/** Scoring integration CLI missing or unusable: surface repair guidance instead of silent no-evidence. */
export function integrationCliIssue(item, capturedAt) {
    const name = item && typeof item.name === 'string' ? item.name : 'integration';
    const cli = item && item.data && item.data.cli ? item.data.cli : {};
    const missing = Array.isArray(cli.missing) ? cli.missing.map(String) : [];
    const invalid = Array.isArray(cli.invalid) ? cli.invalid.map(String) : [];
    const tools = [...new Set([...missing, ...invalid])];
    const auth = cli && cli.auth && typeof cli.auth === 'object' ? cli.auth : null;
    const authProblem = Boolean(auth && (auth.status === 'required' || auth.status === 'failed'));
    const toolLabel = tools.length > 0 ? tools.join(', ') : (authProblem ? 'gh auth' : 'gh/npm');
    const observed = safeText({ cli });
    return issue({
        code: 'E_INTEGRATION_CLI_MISSING',
        severity: 'warn',
        layer: 'adapter',
        capturedAt,
        user: {
            title: { zh: '评分工具 CLI 缺失', en: 'Scoring CLI missing' },
            summary: {
                zh: authProblem && tools.length === 0
                    ? '评分插件 ' + name + ' 无法取证：GitHub CLI 未登录或登录已失效（' + toolLabel + '），五维评分因此显示为 no-evidence。请运行 gh auth login 重新登录；修复后重新评分。'
                    : '评分插件 ' + name + ' 无法取证：本机缺少或不可用的命令行工具 ' + toolLabel + '，五维评分因此显示为 no-evidence。请安装 GitHub CLI 并登录（gh auth login），并确认 npm 原生命令可用；修复后重新评分。',
                en: authProblem && tools.length === 0
                    ? 'Scoring plugin ' + name + ' cannot gather evidence: GitHub CLI is not signed in or its login is invalid (' + toolLabel + '), so five-dimension scoring shows no-evidence. Run gh auth login, then re-score.'
                    : 'Scoring plugin ' + name + ' cannot gather evidence: required local CLI tool(s) ' + toolLabel + ' are missing or unusable, so five-dimension scoring shows no-evidence. Install GitHub CLI and sign in (gh auth login), ensure a native npm CLI is available, then re-score.',
            },
            nextSteps: [
                { zh: '安装 GitHub CLI 并登录：winget install --id GitHub.cli -e，然后运行 gh auth login', en: 'Install GitHub CLI and sign in: winget install --id GitHub.cli -e, then run gh auth login' },
                { zh: '确认 npm 原生命令可用（不要只解析到 PowerShell .ps1 shim）', en: 'Ensure a native npm CLI is available (not only a PowerShell .ps1 shim)' },
                { zh: '修复后重新运行 dsh-score 评分并刷新安全检查', en: 'Re-run dsh-score scoring and refresh security checks after fixing the CLI' },
            ],
            copyableCommands: ['winget install --id GitHub.cli -e', 'gh auth login', 'npm --version'],
        },
        developer: { channels: { integration: observed }, observed, expectedContract: 'dsh-security-officer/integration-adapter@1', versions: item && typeof item.version === 'string' ? { installed: item.version } : {} },
        llm: { summary: 'integration CLI unusable: ' + name + ' (' + toolLabel + ')', facts: { name, missing, invalid, auth: auth ? auth.status : null } },
    });
}

/** Enabled Airlock report still flagged as abnormal. */
export function anomalyIssue(anomaly, capturedAt) {
    const packageName = anomaly && typeof anomaly.packageName === 'string' ? anomaly.packageName : 'unknown';
    const reasons = anomaly && Array.isArray(anomaly.reasons) ? anomaly.reasons.map((r) => String(r)) : [];
    const observed = safeText({ packageName, level: anomaly && anomaly.level, score: anomaly && anomaly.score, provider: anomaly && anomaly.provider, reasons });
    return issue({
        code: 'E_INTEGRATION_ANOMALY',
        severity: 'warn',
        layer: 'downstream',
        capturedAt,
        user: {
            title: { zh: '集成异常工况', en: 'Integration anomaly' },
            summary: { zh: '插件 ' + packageName + ' 被下游扫描器标记为异常（' + (anomaly && anomaly.level ? anomaly.level : 'unknown') + '）。', en: 'Plugin ' + packageName + ' is flagged by a downstream scanner (' + (anomaly && anomaly.level ? anomaly.level : 'unknown') + ').' },
            nextSteps: [],
        },
        developer: { channels: { [(anomaly && anomaly.provider) || 'integration']: observed }, observed },
        llm: { summary: 'integration anomaly: ' + packageName + ' level=' + String(anomaly && anomaly.level), facts: { packageName, provider: anomaly && anomaly.provider || null, level: anomaly && anomaly.level || null } },
    });
}

/** Host runtime fibers in FAILED/error state. */
export function runtimeIssue(entry, capturedAt) {
    const name = entry && typeof entry.name === 'string' ? entry.name : 'plugin';
    const observed = safeText({ name, fibers: entry && entry.fibers ? entry.fibers : [] });
    return issue({
        code: 'E_RUNTIME_UNHEALTHY',
        severity: 'warn',
        layer: 'host',
        capturedAt,
        user: {
            title: { zh: '宿主运行时不健康', en: 'Host runtime unhealthy' },
            summary: { zh: '宿主插件 ' + name + ' 的运行纤维处于失败或错误状态。', en: 'Host plugin ' + name + ' has a failed or errored fiber.' },
            nextSteps: [],
        },
        developer: { channels: { runtime: observed }, observed },
        llm: { summary: 'runtime unhealthy: ' + name, facts: { name } },
    });
}

/** Aggregate issues for unified checks / overview / read model. */
export function collectChecksIssues({ host, integrations = [], anomalies = [], runtime, capturedAt } = {}) {
    const out = [];
    if (host && host.ok !== true && host.error) out.push(hostUnavailableIssue(host.error, capturedAt));
    for (const entry of host && Array.isArray(host.errors) ? host.errors : []) out.push(hostErrorIssue(entry, capturedAt));
    for (const item of integrations) {
        if (!item) continue;
        if (item.compatibility === 'mismatch' || item.compatibility === 'unhealthy' || (item.data && item.data.incompatible === true)) {
            out.push(integrationIssue(item, capturedAt));
        }
        if (item.data && item.data.cli && item.data.cli.ok === false) {
            out.push(integrationCliIssue(item, capturedAt));
        }
    }
    for (const anomaly of anomalies) out.push(anomalyIssue(anomaly, capturedAt));
    if (runtime && Array.isArray(runtime.unhealthy)) {
        for (const entry of runtime.unhealthy) out.push(runtimeIssue(entry, capturedAt));
    }
    return normalizeIssues(out);
}

export function mergeIssues(...lists) {
    const all = [];
    for (const list of lists) {
        if (Array.isArray(list)) all.push(...list);
        else if (list) all.push(list);
    }
    return normalizeIssues(all);
}
