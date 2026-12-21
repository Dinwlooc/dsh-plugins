// Pure folding engine for per-session budget ledgers. Mode is supplied by the
// compatibility layer (adapters/budget-watch.js); this module never inspects
// plugin names or ledger producers.

export const FOLD_MODES = Object.freeze({
    PASS_THROUGH: 'pass-through',
    INDEPENDENT: 'independent',
});

export function canonicalSessionId(id) {
    const s = String(id || '');
    return s.startsWith('session-') ? s.slice(8) : s;
}

export function detectFoldMode(raws) {
    let sawSubagents = false;
    let sawParent = false;
    for (const raw of Array.isArray(raws) ? raws : []) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
        if (raw.subagents && typeof raw.subagents === 'object' && !Array.isArray(raw.subagents)) sawSubagents = true;
        if (typeof raw.parentSession === 'string' && raw.parentSession) sawParent = true;
    }
    if (sawSubagents) return { mode: FOLD_MODES.PASS_THROUGH, reason: 'ledger-subagents-schema', sawSubagents, sawParent };
    return { mode: FOLD_MODES.INDEPENDENT, reason: sawParent ? 'parent-link-only' : 'no-pass-through-fields', sawSubagents, sawParent };
}

function clampPct(n) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return null;
    return Math.max(0, Math.min(999, n));
}

export function foldBudgetRecords(records = [], { mode = FOLD_MODES.PASS_THROUGH, dropOrphans = true, thresholds = [0.6, 1.0] } = {}) {
    const ratios = Array.isArray(thresholds) ? thresholds.map(Number).filter((v) => Number.isFinite(v) && v > 0 && v <= 1).sort((a, b) => a - b) : [];
    const list = Array.isArray(records) ? records : [];
    const byKey = new Map();
    for (const record of list) {
        if (!record || typeof record !== 'object') continue;
        const key = canonicalSessionId(record.sessionId);
        if (key) byKey.set(key, record);
    }
    const state = new Map();
    const resolve = (key, stack) => {
        if (state.has(key)) return state.get(key);
        if (stack.has(key)) return dropOrphans ? 'drop' : 'keep';
        stack.add(key);
        const record = byKey.get(key);
        const parent = typeof record.parentSession === 'string' && record.parentSession ? canonicalSessionId(record.parentSession) : '';
        let result;
        const rootEligible = String(record.sessionId || '').startsWith('session-');
        if (!parent || parent === key) result = rootEligible ? 'keep' : 'drop';
        else if (!byKey.has(parent)) result = dropOrphans ? 'drop' : 'keep';
        else result = resolve(parent, stack) === 'keep' ? 'keep' : 'drop';
        stack.delete(key);
        state.set(key, result);
        return result;
    };
    const kept = new Map();
    let hiddenOrphans = 0;
    for (const [key, record] of byKey.entries()) {
        if (resolve(key, new Set()) === 'keep') kept.set(key, record);
        else hiddenOrphans += 1;
    }
    const childrenOf = new Map();
    const roots = [];
    for (const [key, record] of kept.entries()) {
        const parent = typeof record.parentSession === 'string' && record.parentSession ? canonicalSessionId(record.parentSession) : '';
        if (parent && parent !== key && kept.has(parent)) {
            if (!childrenOf.has(parent)) childrenOf.set(parent, []);
            childrenOf.get(parent).push(record);
        } else roots.push(record);
    }
    const build = (record) => {
        const key = canonicalSessionId(record.sessionId);
        const children = (childrenOf.get(key) || [])
            .map((child) => build(child))
            .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
        const childTotal = children.reduce((n, child) => n + (Number(child.usedWeighted) || 0), 0);
        const baseUsed = Number(record.usedWeighted) || 0;
        const granted = Number(record.granted) || 0;
        let usedWeighted;
        let ownUsedWeighted;
        if (mode === FOLD_MODES.PASS_THROUGH) {
            usedWeighted = baseUsed;
            ownUsedWeighted = Math.max(0, baseUsed - childTotal);
        } else {
            ownUsedWeighted = baseUsed;
            usedWeighted = baseUsed + childTotal;
        }
        const pct = granted > 0 ? clampPct((usedWeighted / granted) * 100) : null;
        const remaining = granted > 0 ? Math.max(0, granted - usedWeighted) : 0;
        const overage = granted > 0 ? Math.max(0, usedWeighted - granted) : 0;
        const remainingPct = granted > 0 ? clampPct((remaining / granted) * 100) : null;
        const thresholdPoints = ratios.map((ratio) => {
            const atWeighted = granted > 0 ? Math.round(granted * ratio) : null;
            return { ratio, atWeighted, reached: granted > 0 && usedWeighted >= atWeighted };
        });
        return {
            ...record,
            usedWeighted,
            ownUsedWeighted,
            subagentUsedWeighted: childTotal,
            hasSubagents: children.length > 0,
            children,
            pct,
            remaining,
            remainingPct,
            overage,
            thresholds: thresholdPoints,
            overThreshold: thresholdPoints.some((point) => point.ratio < 1 && point.reached),
            overBudget: granted > 0 && usedWeighted >= granted,
        };
    };
    const folded = roots.map(build).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    return { mode, records: folded, hiddenOrphans };
}

export function summarizeFolded(roots = []) {
    const list = Array.isArray(roots) ? roots : [];
    const totalGranted = list.reduce((n, r) => n + (Number(r.granted) || 0), 0);
    const totalUsed = list.reduce((n, r) => n + (Number(r.usedWeighted) || 0), 0);
    return {
        sessions: list.length,
        totalGranted,
        totalUsedWeighted: totalUsed,
        totalWeighted: list.reduce((n, r) => n + (Number(r.weighted) || 0), 0),
        overThreshold: list.filter((r) => r.overThreshold).length,
        overBudget: list.filter((r) => r.overBudget).length,
        usedPct: totalGranted > 0 ? clampPct((totalUsed / totalGranted) * 100) : null,
    };
}