// readings.js — 缓存窗口观测层：按请求把读数落盘，并在离线重放里还原「首块」窗口。
// 只落盘与复算，不发请求、不判定过期：块大小与寿命属实测参数，由 Owner 给值；本层只保守取默认。
import fs from 'node:fs';
import path from 'node:path';

/** 供应商前缀缓存的分块粒度（token）。默认取供应商文档载明的最小块 1024（见〈S021〉7.3）；配置键 blockTokens 覆盖。 */
export const DEFAULT_BLOCK_TOKENS = 1024;
export const BLOCK_TOKENS_MIN = 128;
export const BLOCK_TOKENS_MAX = 65536;
export const READINGS_MAX_BYTES = 8 * 1024 * 1024;
export const READINGS_FILE = 'readings.jsonl';

export function readingsPath(home) {
    return path.join(home, 'cache-keepalive', READINGS_FILE);
}

function num(v) {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;
}

/** 与 daemon 同口径取缓存命中量：别名顺序一致，取不到才算 0。 */
export function cacheReadOf(usage) {
    const u = usage || {};
    const details = u.prompt_tokens_details;
    return num(u.cacheReadTokens) ?? num(u.prompt_cache_hit_tokens) ?? num(u.cache_read_input_tokens)
        ?? num(details && details.cached_tokens) ?? 0;
}

export function cacheWriteOf(usage) {
    const u = usage || {};
    return num(u.cacheWriteTokens) ?? num(u.cache_creation_input_tokens) ?? 0;
}

/** 窗口键：供应商 + 模型。缺失回落 unknown——不知道归属也要落一个桶，不丢样本。 */
export function windowKey(provider, model) {
    const p = String(provider || '').trim().toLowerCase() || 'unknown';
    const m = String(model || '').trim().toLowerCase() || 'unknown';
    return p + '|' + m;
}

/** 单条读数：字段缺席按 0，不猜；没有会话归属返回 null（无主样本不落盘）。 */
export function readingOf(input) {
    const i = input || {};
    const session = typeof i.session === 'string' && i.session !== '' ? i.session : null;
    if (session === null) return null;
    return {
        at: Number.isFinite(i.at) ? i.at : Date.now(),
        session,
        key: windowKey(i.provider, i.model),
        provider: String(i.provider || ''),
        model: String(i.model || ''),
        promptTokens: num(i.promptTokens) ?? 0,
        cacheRead: num(i.cacheRead) ?? 0,
        cacheWrite: num(i.cacheWrite) ?? 0,
    };
}

/** 落盘失败不影响请求流：样本可以丢，会话不能断。超过上限即换一份，长命安装不会把盘写满。 */
export function appendReading(file, record, maxBytes) {
    if (record === null) return false;
    const cap = Number(maxBytes) > 0 ? Number(maxBytes) : READINGS_MAX_BYTES;
    try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        try { if (fs.statSync(file).size >= cap) fs.renameSync(file, file + '.1'); } catch { /* 首次写入没有旧文件 */ }
        fs.appendFileSync(file, JSON.stringify(record) + '\n', 'utf8');
        return true;
    } catch { return false; }
}

export function readReadings(file) {
    try {
        return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((line) => line !== '').map((line) => JSON.parse(line));
    } catch { return []; }
}

/**
 * 离线重放：把读数序列还原成窗口，不判过期、不发任何东西。
 * 窗口起点 = 该键下最早一次首块写入；同键的后来会话只做加入，不重置也不延长。
 * 某会话此前命中过首块（cacheRead >= blockTokens）、本次跌破，判首块丢失：关闭当前窗口并以该时刻开新窗。
 * 返回 [{ key, startAt, lostAt, lostBy, endReason, sessions }]，按 startAt 升序。
 */
export function replayWindows(records, opts) {
    const blockTokens = Number(opts && opts.blockTokens) > 0 ? Number(opts.blockTokens) : DEFAULT_BLOCK_TOKENS;
    const rows = (Array.isArray(records) ? records : [])
        .filter((r) => r && typeof r.key === 'string' && Number.isFinite(r.at))
        .slice().sort((a, b) => a.at - b.at);
    const windows = [];
    const open = new Map();
    const hadHit = new Map();
    for (const r of rows) {
        const hit = Number(r.cacheRead) >= blockTokens;
        let w = open.get(r.key);
        if (w !== undefined && hadHit.get(r.session) === true && hit === false) {
            w.lostAt = r.at;
            w.lostBy = r.session;
            w.endReason = 'block-loss';
            windows.push(w);
            open.delete(r.key);
            w = undefined;
        }
        if (w === undefined) {
            w = { key: r.key, startAt: r.at, lostAt: null, lostBy: null, endReason: null, sessions: [] };
            open.set(r.key, w);
        }
        if (w.sessions.indexOf(r.session) < 0) w.sessions.push(r.session);
        if (hit) hadHit.set(r.session, true);
    }
    for (const w of open.values()) windows.push(w);
    return windows.sort((a, b) => a.startAt - b.startAt);
}

/** 某键在 at 时刻所属的窗口（最近一次开窗且不晚于 at）；没有返回 null。 */
export function windowAt(records, key, at, opts) {
    let found = null;
    for (const w of replayWindows(records, opts)) {
        if (w.key === key && w.startAt <= at) found = w;
    }
    return found;
}

export function blockTokensOf(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return DEFAULT_BLOCK_TOKENS;
    return Math.min(BLOCK_TOKENS_MAX, Math.max(BLOCK_TOKENS_MIN, Math.trunc(n)));
}
