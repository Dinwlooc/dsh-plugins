// models.js — 按会话当前模型解析保温阈值（沉默多久发一次保温轮次）。
// 解析顺序（〈插件手册〉4.7.1）：环境变量 → 设置项 modelIdle → 默认表 → 设置项 idleBeforeSmoke。
// 分档表文法：`模式=时长`，逗号或分号分隔；模式按模型名子串匹配（小写），表内顺序即优先级。
import { parseDuration, formatDuration } from './duration.js';

export const IDLE_ENV = 'DSH_SESSION_WARMTH_MODEL_IDLE';
export const MODEL_IDLE_MIN = 5000;
export const MODEL_IDLE_MAX = 43200000;

/** 默认分档表：命中模型名才生效，未命中一律回落设置项 idleBeforeSmoke。长子串写在短子串之前。 */
export const DEFAULT_MODEL_IDLE = Object.freeze([
    // Owner 观测：高峰时段 Gemini 约三到四分钟即丢前缀缓存，取窗口下沿。
    ['gemini', '3m'],
    // Anthropic 前缀缓存 TTL 为五分钟（供应商文档口径）。
    ['claude', '5m'],
]);

function checkBounds(ms, label) {
    if (!Number.isFinite(ms)) throw new Error('modelIdle: ' + label + ' is not a duration');
    if (ms < MODEL_IDLE_MIN) throw new Error('modelIdle: ' + label + ' below ' + formatDuration(MODEL_IDLE_MIN));
    if (ms > MODEL_IDLE_MAX) throw new Error('modelIdle: ' + label + ' above ' + formatDuration(MODEL_IDLE_MAX));
    return ms;
}

/** 严格解析：任何一行不合法即抛错（设置面保存走这条）。返回 [[pattern, ms], ...]。 */
export function parseModelIdle(text) {
    if (typeof text !== 'string') throw new Error('modelIdle: expected string');
    const out = [];
    for (const raw of text.split(/[,;]/)) {
        const item = raw.trim();
        if (item === '') continue;
        const at = item.indexOf('=');
        if (at <= 0 || at === item.length - 1) throw new Error('modelIdle: expected pattern=duration in "' + item + '"');
        const pattern = item.slice(0, at).trim().toLowerCase();
        if (pattern === '') throw new Error('modelIdle: empty pattern in "' + item + '"');
        out.push([pattern, checkBounds(parseDuration(item.slice(at + 1).trim()), item)]);
    }
    return out;
}

/** 宽松解析：坏行跳过并计数（环境变量与已存盘值走这条，坏值不得阻塞保温）。 */
export function parseModelIdleLoose(text) {
    if (typeof text !== 'string' || text.trim() === '') return { entries: [], dropped: 0 };
    const entries = [];
    let dropped = 0;
    for (const raw of text.split(/[,;]/)) {
        const item = raw.trim();
        if (item === '') continue;
        try { entries.push(...parseModelIdle(item)); } catch { dropped += 1; }
    }
    return { entries, dropped };
}

export function formatModelIdle(entries) {
    return entries.map(([pattern, ms]) => pattern + '=' + formatDuration(ms)).join(', ');
}

function match(entries, model) {
    if (entries.length === 0) return null;
    const name = String(model || '').toLowerCase();
    if (name === '') return null;
    for (const [pattern, ms] of entries) {
        if (name.indexOf(pattern) >= 0) return { ms, pattern, source: null };
    }
    return null;
}

/**
 * 解析本次会话该用的保温阈值。
 * 返回 { ms, source, pattern }：source ∈ env | config | default | fallback。
 * 模型名为空时不查分档表，直接用 fallback，避免把「还不知道模型」当成某档命中。
 */
export function resolveIdleMs(input) {
    const opts = input || {};
    const fallback = Number.isFinite(Number(opts.idleBeforeSmokeMs)) ? Number(opts.idleBeforeSmokeMs) : 0;
    const env = parseModelIdleLoose(opts.envText);
    const envHit = match(env.entries, opts.model);
    if (envHit !== null) return { ms: envHit.ms, source: 'env', pattern: envHit.pattern };
    // 设置项留空 = 用默认表；显式写了才覆盖默认表。
    const configEntries = typeof opts.modelIdle === 'string' ? parseModelIdleLoose(opts.modelIdle).entries : [];

    const configHit = match(configEntries, opts.model);
    if (configHit !== null) return { ms: configHit.ms, source: 'config', pattern: configHit.pattern };
    const defaultHit = match(DEFAULT_MODEL_IDLE.map(([p, d]) => [p, parseDuration(d)]), opts.model);
    if (defaultHit !== null) return { ms: defaultHit.ms, source: 'default', pattern: defaultHit.pattern };
    return { ms: fallback, source: 'fallback', pattern: null };
}

/** 从 llm/stream 的 options 里取模型名：字段名照抄已上线插件 budget-watch，不另造。 */
export function modelOf(options) {
    const o = options || {};
    return String(
        o.model || o.modelId || o.model_id
        || (o.request && (o.request.model || o.request.modelId))
        || (o.provider && o.provider.model) || ''
    ).trim();
}

export function sourceLabel(source) {
    return source === 'env' ? '环境变量' : source === 'config' ? '设置项分档' : source === 'default' ? '默认表' : '全局阈值';
}

/** 分档模型的保温次数上限：折算值超过本数即截断，避免极短阈值把会话按在高频轮次里。 */
export const DEFAULT_MAX_SMOKES_CAP = 240;

/**
 * 保温预算与分档次数：默认「沉默阈值 × 连续保温次数」是本次保温要覆盖的总时长；
 * 命中分档表（阈值更短）时，次数按同一总时长自动折算并向上取整——否则 3m×2 只覆盖 6 分钟。
 * 返回 { ms, source, pattern, maxSmokes, baseSmokes, totalMs, budgetMs, capped }。
 */
export function resolveProfile(input) {
    const opts = input || {};
    const idle = resolveIdleMs(opts);
    const baseIdle = Number(opts.idleBeforeSmokeMs) > 0 ? Number(opts.idleBeforeSmokeMs) : 0;
    const baseSmokes = Number(opts.maxSmokes) > 0 ? Math.trunc(Number(opts.maxSmokes)) : 0;
    const cap = Number(opts.maxSmokesCap) > 0 ? Math.trunc(Number(opts.maxSmokesCap)) : DEFAULT_MAX_SMOKES_CAP;
    const budgetMs = baseIdle * baseSmokes;
    let maxSmokes = baseSmokes;
    let capped = false;
    if (idle.source !== 'fallback' && idle.ms > 0 && budgetMs > 0) {
        const need = Math.ceil(budgetMs / idle.ms);
        maxSmokes = Math.max(baseSmokes, need);
        if (maxSmokes > cap) { maxSmokes = cap; capped = true; }
    }
    return { ms: idle.ms, source: idle.source, pattern: idle.pattern, maxSmokes, baseSmokes, totalMs: idle.ms * maxSmokes, budgetMs, capped };
}

/** 不可保温模型的冷却时长边界：低于 5 秒无意义，高于 12 小时等同不启用。 */
export const COOLDOWN_MIN = 5000;
export const COOLDOWN_MAX = 43200000;

/**
 * 冷却保险：模型命中不可保温清单时返回 { ms, pattern }，未命中返回 null。
 * 清单文法与保温分档一致（模式=时长，逗号或分号分隔），命中即改走冷却计时、不再发保温轮次。
 */
export function resolveCooldown(input) {
    const opts = input || {};
    const entries = parseModelIdleLoose(opts.cooldownModels).entries;
    const hit = match(entries, opts.model);
    if (hit === null) return null;
    const ms = Math.min(COOLDOWN_MAX, Math.max(COOLDOWN_MIN, hit.ms));
    return { ms, pattern: hit.pattern };
}
