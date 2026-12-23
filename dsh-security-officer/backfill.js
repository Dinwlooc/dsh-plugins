// Read-only backfill planner: finds installed plugins with five-dimension gaps and an explicit repository
// mapping, and emits /score fallback commands. It never invokes plugin tools or the plugin manager's write paths.
import { DEFAULTS } from './config.js';
import { SCORE_DIMENSION_IDS } from './integrations/five-dimension.js';
import { officerErrorIssue } from './issues.js';
import { MESSAGES } from './messages.js';

export const BACKFILL_PLAN_SCHEMA = 'dsh-security-officer/backfill-plan@1';

/** Return the first compatible scoring integration that can serve /score commands, or null. */
export function resolveBackfillProvider(integrations = []) {
    for (const item of Array.isArray(integrations) ? integrations : []) {
        const adapter = item && item.adapter && typeof item.adapter === 'object' ? item.adapter : null;
        if (!adapter || adapter.collector !== 'score') continue;
        if (item.installed !== true || item.enabled !== true) continue;
        if (item.compatibility !== 'compatible') continue;
        const probe = item.toolProbe;
        if (probe && (probe.available !== true || (Array.isArray(probe.missingTools) && probe.missingTools.length > 0))) continue;
        return item;
    }
    return null;
}

function catalogIndexes(targetCatalog = []) {
    const byId = new Map();
    const byName = new Map();
    for (const entry of Array.isArray(targetCatalog) ? targetCatalog : []) {
        if (!entry || typeof entry !== 'object' || typeof entry.targetId !== 'string') continue;
        byId.set(entry.targetId, entry);
        const names = [entry.target, ...(Array.isArray(entry.aliases) ? entry.aliases : [])];
        for (const name of names) {
            if (typeof name === 'string' && name !== '' && !byName.has(name)) byName.set(name, entry);
        }
    }
    return { byId, byName };
}

function findDimensionTarget(entry, itemName, fiveDimensionTargets, byId) {
    const direct = byId.get(entry.targetId);
    if (direct) return direct;
    return fiveDimensionTargets.find((target) => target && (
        target.targetId === entry.targetId
        || target.target === entry.target
        || target.target === itemName
        || (Array.isArray(target.aliases) && target.aliases.includes(itemName))
    )) || null;
}

/** Pure read-only gap plan over unifiedChecks output. */
export function buildBackfillPlan({ checks = {}, config = {} } = {}) {
    const capturedAt = typeof checks.capturedAt === 'string' ? checks.capturedAt : null;
    const enabled = config.backfillEnabled !== false;
    const configuredMax = Number.isInteger(config.backfillMaxTargets) && config.backfillMaxTargets > 0
        ? config.backfillMaxTargets
        : DEFAULTS.backfillMaxTargets;
    const provider = resolveBackfillProvider(checks.integrations);
    const providerReady = provider !== null;
    const base = { schema: BACKFILL_PLAN_SCHEMA, capturedAt, enabled, providerReady, maxTargets: configuredMax, totalGaps: 0, targets: [], commands: [] };
    if (!enabled) return base;
    const inventory = Array.isArray(checks.inventory) ? checks.inventory : [];
    const { byName } = catalogIndexes(checks.targetCatalog);
    const fiveDimensionTargets = checks.fiveDimensions && Array.isArray(checks.fiveDimensions.targets) ? checks.fiveDimensions.targets : [];
    const fdById = new Map();
    for (const target of fiveDimensionTargets) {
        if (target && typeof target.targetId === 'string') fdById.set(target.targetId, target);
    }
    const gaps = new Map();
    for (const item of inventory) {
        if (!item || item.installed !== true || typeof item.name !== 'string' || item.name === '') continue;
        const entry = byName.get(item.name);
        if (!entry || typeof entry.repo !== 'string' || entry.repo === '') continue;
        const target = findDimensionTarget(entry, item.name, fiveDimensionTargets, fdById);
        const dimensions = target && target.dimensions && typeof target.dimensions === 'object' ? target.dimensions : {};
        const missingDimensions = SCORE_DIMENSION_IDS.filter((id) => {
            const dimension = dimensions[id];
            return !dimension || typeof dimension !== 'object' || dimension.status === 'no-evidence';
        });
        if (missingDimensions.length === 0) continue;
        if (!gaps.has(entry.targetId)) {
            gaps.set(entry.targetId, {
                targetId: entry.targetId,
                packageName: item.name,
                target: entry.target,
                repo: entry.repo,
                missingDimensions,
            });
        }
    }
    const all = [...gaps.values()].sort((a, b) => a.targetId.localeCompare(b.targetId));
    const targets = all.slice(0, configuredMax);
    return {
        ...base,
        totalGaps: all.length,
        targets,
        commands: targets.map((target) => '/score ' + target.repo),
    };
}

function backfillIssue(message, { code, severity = 'warn', title, summary, nextSteps = [], capturedAt } = {}) {
    return officerErrorIssue(message, {
        code,
        severity,
        capturedAt,
        user: { title, summary, nextSteps },
    });
}

/** Evaluate the action availability and diagnostic issue from the same plan. */
export function evaluateBackfill({ checks = {}, config = {}, managerReady = false, capturedAt = null } = {}) {
    const plan = buildBackfillPlan({ checks, config });
    const at = capturedAt || plan.capturedAt || undefined;
    let disabledIssue;
    if (config.backfillEnabled === false) {
        disabledIssue = backfillIssue(MESSAGES.backfillDisabled, {
            code: 'E_BACKFILL_DISABLED', severity: 'info', capturedAt: at,
            title: { zh: '安全信息补全已停用', en: 'Security backfill disabled' },
            summary: { zh: '配置键 backfillEnabled 为 false，按钮不生成补全命令。', en: 'backfillEnabled is false; the button does not produce backfill commands.' },
        });
    } else if (!managerReady) {
        disabledIssue = backfillIssue(MESSAGES.pluginManagerUnavailable, {
            code: 'E_BACKFILL_HOST_UNAVAILABLE', severity: 'warn', capturedAt: at,
            title: { zh: '宿主服务不可用', en: 'Host service unavailable' },
            summary: { zh: '宿主 pluginManager 不可用，无法列出已安装插件以生成补全命令。', en: 'The host pluginManager is unavailable; installed plugins cannot be listed for backfill commands.' },
        });
    } else if (!plan.providerReady) {
        disabledIssue = backfillIssue(MESSAGES.backfillProviderUnavailable, {
            code: 'E_BACKFILL_PROVIDER_UNAVAILABLE', severity: 'warn', capturedAt: at,
            title: { zh: '缺少评分联动', en: 'Scoring linkage unavailable' },
            summary: { zh: '未检测到可用的五维评分联动，无法提供 /score 补全命令。', en: 'No compatible five-dimension scoring linkage is available; /score backfill commands cannot be offered.' },
            nextSteps: [{ zh: '安装并启用 dsh-score 后重试。', en: 'Install and enable dsh-score, then retry.' }],
        });
    } else if (plan.totalGaps === 0) {
        disabledIssue = backfillIssue(MESSAGES.backfillNoTargets, {
            code: 'E_BACKFILL_NO_TARGETS', severity: 'info', capturedAt: at,
            title: { zh: '没有需要补全的安全信息', en: 'Nothing to backfill' },
            summary: { zh: '所有已安装且可定位仓库的插件都已具备五维信息。', en: 'Every installed plugin with a repository mapping already has five-dimension data.' },
        });
    }
    return { plan, availability: disabledIssue ? 'disabled' : 'ready', disabledIssue, issues: disabledIssue ? [disabledIssue] : [] };
}