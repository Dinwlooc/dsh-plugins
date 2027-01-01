// dsh-cache-keepalive — 宿主半边：设置存储、用量取样与保活状态机装配。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FIELDS, defaults, fieldByKey } from './fields.js';
import { overlayStored, handleSettings } from './settings.js';
import { parseDuration } from './duration.js';
import { createDaemon } from './daemon.js';
import { appendReading, blockTokensOf, cacheReadOf, cacheWriteOf, readingsPath, readingOf } from './readings.js';
import { IDLE_ENV, modelOf, resolveProfile, resolveCooldown } from './models.js';

export const name = 'cache-keepalive';
export const inject = ['webServer'];

const PLUGIN = 'cache-keepalive';
const ROUTE = '/api/cache-keepalive/config';
const PANEL = '/api/cache-keepalive/panel';
const TICK_MS = 5000;
const HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');

export function durationMs(cfg, key) {
    const field = fieldByKey(key);
    if (field === undefined || field.type !== 'duration') throw new Error(key + ': not a duration field');
    return parseDuration(String(cfg[key]));
}

export function createConfig(config) {
    const cfg = { ...defaults(), ...(config || {}) };
    return overlayStored(PLUGIN, FIELDS, cfg);
}

function makeLog() {
    const file = path.join(HOME, PLUGIN, 'warmth.log');
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); } catch { /* 目录已存在或不可写 */ }
    return (line) => { try { fs.appendFileSync(file, `[${new Date().toISOString()}] ${line}\n`, 'utf8'); } catch { /* 日志失败不影响会话 */ } };
}

export function inputTokens(usage) {
    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    const details = usage.prompt_tokens_details;
    const cacheRead = num(usage.cacheReadTokens) ?? num(usage.prompt_cache_hit_tokens) ?? num(usage.cache_read_input_tokens) ?? num(details && details.cached_tokens) ?? 0;
    const cacheWrite = num(usage.cacheWriteTokens) ?? num(usage.cache_creation_input_tokens) ?? 0;
    const separated = num(usage.inputTokens) ?? num(usage.input_tokens);
    if (separated !== undefined) return separated + cacheRead + cacheWrite;
    const direct = num(usage.prompt_tokens);
    if (direct !== undefined) return direct;
    const miss = num(usage.prompt_cache_miss_tokens) ?? num(usage.cache_miss_tokens) ?? num(usage.cacheMissTokens) ?? 0;
    return cacheRead + cacheWrite + miss;
}
function providerOf(options) {
    const p = options && options.provider;
    if (typeof p === 'string') return p.trim();
    if (p && typeof p === 'object') return String(p.name || p.id || '').trim();
    return '';
}

/** 宿主联动桥：只读宿主规范化读数（tokenMeter.contextPressure 与 sessionProjections 的 tokenUsage 投影）。 */
export function hostBridge(ctx) {
    const lookup = (name) => (typeof ctx.get === 'function' ? ctx.get(name) : ctx[name]);
    return {
        available() { return !!lookup('tokenMeter') && !!lookup('sessionProjections'); },
        read(session) {
            if (!session) return null;
            const tokenMeter = lookup('tokenMeter');
            const projections = lookup('sessionProjections');
            if (!tokenMeter || !projections) return null;
            const pressure = typeof tokenMeter.contextPressure === 'function' ? tokenMeter.contextPressure(session) || {} : {};
            const snap = typeof projections.getProjections === 'function' ? projections.getProjections(session, ['tokenUsage']) : null;
            const usage = snap && snap.values ? snap.values.tokenUsage : undefined;
            const out = {};
            if (usage && Number.isFinite(usage.uncachedInputTokens)) out.uncachedInputTokens = usage.uncachedInputTokens;
            if (usage && Number.isFinite(usage.cacheReadTokens)) out.cacheReadTokens = usage.cacheReadTokens;
            if (Number.isFinite(pressure.pressureTokens)) out.pressureTokens = pressure.pressureTokens;
            if (Number.isFinite(pressure.contextWindow)) out.contextWindow = pressure.contextWindow;
            return out;
        },
    };
}

function noteChunk(daemon, sink, id, provider, model, usage, blockTokens) {
    let tokens = 0;
    try { tokens = inputTokens(usage); daemon.noteUsage(id, tokens, usage); } catch { /* 取样失败不影响流 */ }
    try { daemon.noteCacheReading(id, provider, model, cacheReadOf(usage), blockTokens, tokens); } catch { /* 窗口取样失败不影响流 */ }
    if (sink !== null) appendReading(sink, readingOf({ at: Date.now(), session: id, provider, model, promptTokens: tokens, cacheRead: cacheReadOf(usage), cacheWrite: cacheWriteOf(usage) }));
}
export async function* meter(options, upstream, daemon, cfg) {
    const id = daemon.safeSessionId(options && options.sessionId);
    const model = modelOf(options);
    const provider = providerOf(options);
    if (id !== null) {
        try { daemon.noteModel(id, model); } catch { /* 模型取样失败不影响流 */ }
    }
    const sink = cfg && cfg.readings === true && id !== null ? readingsPath(HOME) : null;
    const blockTokens = blockTokensOf(cfg && cfg.blockTokens);
    for await (const chunk of upstream) {
        if (id !== null && chunk && chunk.type === 'usage' && chunk.usage) noteChunk(daemon, sink, id, provider, model, chunk.usage, blockTokens);
        yield chunk;
    }
}

export function apply(ctx, config) {
    const cfg = createConfig(config);
    const log = makeLog();
    /** 每个会话按自己的当前模型取阈值；cfg 是活对象，改设置或换模型都在下一轮生效。 */
    const profileFor = (model) => resolveProfile({ model, modelIdle: cfg.modelIdle, idleBeforeSmokeMs: Number(cfg.idleBeforeSmokeMs) || 0, maxSmokes: cfg.maxSmokes, maxSmokesCap: cfg.maxSmokesCap, envText: process.env[IDLE_ENV] });
    const cooldownFor = (model) => resolveCooldown({
        model,
        cooldownModels: cfg.cooldownModels,
        defaultMode: cfg.defaultMode,
        cooldownDefaultMs: cfg.cooldownDefaultMs,
        cooldownDangerDefaultMs: cfg.cooldownDangerDefaultMs,
        claimedSource: profileFor(model).source,
    });
    const daemon = createDaemon({ cfg, log, profileFor, cooldownFor, host: hostBridge(ctx) });
    const refresh = () => {
        cfg.idleBeforeSmokeMs = durationMs(cfg, 'idleBeforeSmoke');
        // 坏值不得把过期判定整条打断：折算失败按 0 处理，resolveCooldown 会判为不启用。
        try { cfg.cooldownDefaultMs = parseDuration(String(cfg.cooldownDefault)); } catch { cfg.cooldownDefaultMs = 0; }
        try { cfg.cooldownDangerDefaultMs = parseDuration(String(cfg.cooldownDangerDefault)); } catch { cfg.cooldownDangerDefaultMs = 0; }
    };
    refresh();

    ctx.on('agent/request', (payload, next) => {
        try {
            const id = daemon.pickSessionId(payload);
            daemon.noteAgent(id, payload && payload.agent);
            const window = payload && payload.agent && payload.agent.session && payload.agent.session.requestContext && payload.agent.session.requestContext();
            daemon.noteWindow(id, window && window.contextWindow);
        }
        catch (error) { log('agent/request hook failed: ' + (error && error.message)); }
        return next();
    });

    ctx.on('llm/stream', (options, next) => meter(options, next(), daemon, cfg));

    // 注入导致错误轮次时自保：连续失败即停保活，避免把会话按在错误循环里。
    ctx.on('session/event', (session, event) => {
        try {
            const sid = daemon.safeSessionId(session && session.id);
            if (session) daemon.noteSession(session, sid);
            // 宿主压缩事实：上下文进入新世代，丢失率分子基线在此重设。
            if (event && (event.type === 'compaction/summary' || event.type === 'compaction/prune')) daemon.noteCompaction(sid);
            const reason = event && event.data && event.data.reason;
            const data = event && event.data;
            if (event && event.type === 'request/context' && data && typeof data.contextWindow === 'number')
                daemon.noteWindow(sid, data.contextWindow);
            if (event && event.type === 'turn/end' && reason && reason.kind === 'error')
                daemon.noteError(sid);
            if (event && event.type === 'user/message') daemon.noteOperatorRequest(sid, data && data.id);
        } catch (error) { log('session/event hook failed: ' + (error && error.message)); }
    });

    function panelHandler(req, res) {
        const send = (status, body) => {
            res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
            res.end(JSON.stringify(body));
        };
        try {
            const target = resolvePanelTarget(daemon, req);
            if (target.ambiguous === true) {
                return send(200, { ok: false, reason: 'ambiguous-session', candidates: target.candidates });
            }
            send(200, panelPayload(cfg, daemon, profileFor, target.sessionId));
        } catch (error) {
            log('panel failed: ' + String(error && error.message ? error.message : error));
        }
    }
    const register = () => {
        const stops = [
            ctx.webServer.register({ kind: 'exact', auth: 'required', path: ROUTE, handler: (req, res) => handleSettings(PLUGIN, FIELDS, cfg, req, res) }),
            ctx.webServer.register({ kind: 'exact', auth: 'required', path: PANEL, handler: panelHandler }),
        ];
        return () => { for (const stop of stops) { if (typeof stop === 'function') stop(); } };
    };
    if (typeof ctx.effect === 'function') ctx.effect(() => register());
    else register();

    const startTimer = () => {
        const timer = setInterval(() => {
            try { refresh(); daemon.tick(); }
            catch (error) { log('tick failed: ' + (error && error.message)); }
        }, TICK_MS);
        if (typeof timer.unref === 'function') timer.unref();
        return () => clearInterval(timer);
    };
    if (typeof ctx.effect === 'function') ctx.effect(() => startTimer());
    else startTimer();
}

/** 面板读数：顶端 chip 与调试共用这一份。入参全部显式给出，便于夹具直呼。 */
export function panelPayload(cfg, daemon, profileFor, sessionId) {
    const fallback = profileFor('');
    return {
        ok: true,
        enabled: cfg.enabled === true,
        defaultMode: cfg.defaultMode === 'cooldown' ? 'cooldown' : 'warmth',
        dryRun: cfg.dryRun === true,
        maxSmokes: fallback.maxSmokes,
        closeoutRatio: Number(cfg.closeoutRatio),
        idleDefaultMs: fallback.ms,
        idleDefaultSource: fallback.source,
        idleDefaultTotalMs: fallback.totalMs || 0,
        idleEnv: process.env[IDLE_ENV] || '',
        session: sessionId === null || sessionId === undefined ? null : daemon.snapshot(sessionId),
    };
}

/** 浏览器不带 session 参数时从 referer/cookie 认：只认内存里已有的会话 id，认不出返回 null。 */
export function sessionFromRequest(daemon, req) {
    const headers = (req && req.headers) || {};
    const hay = [headers.referer, headers.cookie, headers.origin]
        .filter((value) => typeof value === 'string' && value !== '').join(' ');
    if (hay === '') return null;
    for (const id of daemon.recentIds()) {
        if (id !== '' && hay.indexOf(id) >= 0) return id;
    }
    return null;
}

/** 认会话：显式参数优先；否则从 referer/cookie 认；多会话且认不出即判 ambiguous，不拿别的会话计时冒充。 */
export function resolvePanelTarget(daemon, req) {
    const url = new URL(String((req && req.url) || '/'), 'http://localhost');
    const explicit = url.searchParams.get('session');
    const sessionId = explicit !== null && explicit !== '' ? daemon.safeSessionId(explicit) : sessionFromRequest(daemon, req);
    const known = daemon.recentIds();
    // 只跟一个会话时不叫冒充：认得出就认；两个以上且认不出才判 ambiguous。
    if (sessionId === null && known.length === 1) return { sessionId: known[0], ambiguous: false, candidates: [] };
    if (sessionId === null && known.length > 1) return { sessionId: null, ambiguous: true, candidates: known.slice(0, 8) };
    return { sessionId, ambiguous: false, candidates: [] };
}
