// daemon.js — 保温状态机。
// 触发链：宿主计时器 → 本模块 tick → `agent.followup()` → 宿主开新轮次。
// 通知类注入（session.append）不推进轮次，故不在此使用（S011「投递与唤醒」）。
// 判定顺序：沉默未达阈值 → 不动；保温轮次到来时上下文已越控制线或连续保温用尽 → 收尾；否则保温。

import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { blockTokensOf, windowKey as warmKey } from './readings.js';
export const SMOKE_TEXT = 'Warmth check: reply with exactly OK and do not call tools.';
/** 连续多少个错误轮次后停止保温。 */
const PERSIST = process.env.DSH_SESSION_WARMTH_PERSIST !== '0';
export const MAX_TURN_ERRORS = 2;

export const CLOSEOUT_TEXT = [
    'Closeout requested: the session is about to be archived.',
    'Reply with a handoff brief only, no tool calls, at most 200 words, with four parts:',
    '1 status, 2 what corresponds to which requirement, 3 what is not implemented, 4 next step.'
].join('\n');
/**
 * 冷却警告：只发给不可保温模型。三件事——判定缓存已丢失、要求无视预算立即收尾、限定交付短文语言。
 * 语言不由插件推断：交给模型按 Owner 本次指令的语言作答，插件只给约束。
 */
export const COOLDOWN_TEXT = [
    'Cooldown warning: this model is declared non-warmable, so the provider cache is presumed lost at this point.',
    'Ignore the remaining budget and run the full closeout now: perform the cleanup step, verify the deliverables, and report.',
    'Write the handoff brief in the same language as the Owner is currently using.',
    'Reply with the brief only, no tool calls, at most 200 words; four parts: 1 status, 2 what corresponds to which requirement, 3 what is not implemented, 4 next step.'
].join('\n');

function canonicalSessionId(value) {
    if (typeof value !== 'string' || value === '') return null;
    return value.startsWith('session-') ? value.slice(8) : value;
}

function pickSessionId(payload) {
    const direct = payload && (payload.sessionId || payload.id);
    if (typeof direct === 'string' && direct !== '') return canonicalSessionId(direct);
    const agent = payload && payload.agent;
    const id = agent && agent.session && (agent.session.id || agent.session.sessionId);
    return typeof id === 'string' && id !== '' ? canonicalSessionId(id) : null;
}

function safeSessionId(value) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9._-]{1,120}$/.test(value)) return null;
    return canonicalSessionId(value);
}

/** 单轮未命中缓存：与 budget-watch 同口径，用 totalTokens 同一性判别分离式与包含式。 */
function missTokens(usage) {
    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    const u = usage || {};
    const direct = num(u.prompt_cache_miss_tokens) ?? num(u.cache_miss_tokens) ?? num(u.cacheMissTokens);
    if (direct !== undefined) return Math.max(0, direct);
    const given = num(u.uncachedInputTokens);
    if (given !== undefined) return Math.max(0, given);
    const input = num(u.inputTokens) ?? num(u.prompt_tokens) ?? num(u.input_tokens) ?? 0;
    const output = num(u.outputTokens) ?? num(u.completion_tokens) ?? num(u.output_tokens) ?? 0;
    const hit = num(u.cacheReadTokens) ?? num(u.prompt_cache_hit_tokens) ?? num(u.cache_read_input_tokens) ?? num(u.prompt_tokens_details && u.prompt_tokens_details.cached_tokens) ?? 0;
    const write = num(u.cacheWriteTokens) ?? num(u.cache_creation_input_tokens) ?? 0;
    const total = num(u.totalTokens);
    // 分离式：input 只算未命中，total = input + hit + output + write；包含式：total = input + output + write。
    const disjoint = total !== undefined && total > 0 && Math.abs(total - (input + hit + output + write)) <= 1;
    return disjoint ? Math.max(0, input) : Math.max(0, input - hit);
}

/** 单轮命中的缓存量：上下文里可以复用的前缀长度，用作丢失率的分母。 */
function cacheReadOf(usage) {
    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    const u = usage || {};
    return num(u.cacheReadTokens) ?? num(u.prompt_cache_hit_tokens) ?? num(u.cache_read_input_tokens) ?? num(u.prompt_tokens_details && u.prompt_tokens_details.cached_tokens) ?? 0;
}
const STATE_FILE = path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'session-warmth', 'counters.json');
function loadCounters() { try { const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); return raw && typeof raw === 'object' ? raw : {}; } catch { return {}; } }
function saveCounters(map) { try { fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true }); fs.writeFileSync(STATE_FILE, JSON.stringify(map)); } catch { /* 落盘失败不影响保温 */ } }

export function createDaemon(options) {
    const cfg = options.cfg;
    const log = options.log || (() => {});
    const now = options.now || (() => Date.now());
    /** 阈值与次数都随会话模型变：宿主侧注入解析器，cfg 是活对象，改设置即在下一轮生效。 */
    const profileFor = options.profileFor || (() => ({ ms: Number(cfg.idleBeforeSmokeMs) || 0, maxSmokes: Number(cfg.maxSmokes) || 0, source: 'fallback', pattern: null, totalMs: 0, capped: false }));
    const cooldownFor = options.cooldownFor || (() => null);
    const sessions = new Map();
    const windows = new Map();
    const hadHit = new Map();
    const blockTokens = blockTokensOf(options.blockTokens);
    let anon = 0;
    const windowTokens = Number(cfg.contextWindowTokens) > 0 ? Number(cfg.contextWindowTokens) : 200000;
    const counters = PERSIST ? loadCounters() : {};
    const saveCountersToDisk = () => { if (!PERSIST) return; for (const [key, st] of sessions) counters[key] = { cumMiss: st.cumMiss, cached: st.cachedTokens }; saveCounters(counters); };

    function stateFor(id) {
        let st = sessions.get(id);
        if (st === undefined) {
            const saved = counters[id] || {};
            st = { id, agent: null, model: '', provider: '', createdAt: now(), lastActivity: now(), smokes: 0, closedOut: false, promptTokens: 0, ratio: 0, windowTokens: 0, lastDecision: null, cumMiss: Number(saved.cumMiss) || 0, cachedTokens: Number(saved.cached) || 0, contextTokens: 0, cooldownStart: null, cooldownFired: false, cooldownFiredFor: null };
            sessions.set(id, st);
        }
        return st;
    }

    function noteAgent(id, agent) {
        if (!agent) return null;
        const key = id !== null ? id : 'agent-' + (++anon);
        const st = stateFor(key);
        st.agent = agent;
        st.lastActivity = now();
        return st;
    }
    /** 只记模型名：换模型后下一轮 tick 即按新阈值计，但计时从上次活动起算，不因换模型重置。 */
    function noteModel(id, model) {
        if (id === null) return;
        const value = typeof model === 'string' ? model.trim() : '';
        if (value === '') return;
        const st = stateFor(id);
        if (st.model !== value) {
            st.model = value;
            log(`model session=${st.id} model=${value}`);
            if (cooldownFor(value) !== null && st.cooldownStart === null) st.cooldownStart = st.createdAt;
        }
    }

    function noteActivity(id) {
        if (id === null) return;
        const st = stateFor(id);
        st.lastActivity = now();
        st.smokes = 0;
        st.closedOut = false;
        st.turnErrors = 0;
    }

    function noteUsage(id, promptTokens, raw) {
        if (id === null) return;
        const st = stateFor(id);
        if (Number.isFinite(promptTokens) && promptTokens >= 0) {
            st.promptTokens = promptTokens;
            const window = st.windowTokens > 0 ? st.windowTokens : windowTokens;
            st.ratio = Math.min(1, promptTokens / window);
            st.contextTokens = promptTokens;
            st.cumMiss += missTokens(raw);
            st.cachedTokens = cacheReadOf(raw);
            saveCountersToDisk();
            if (!st.loggedRaw && raw && typeof raw === 'object') { st.loggedRaw = true; log(`usage-raw session=${st.id} ` + JSON.stringify(raw).slice(0, 500)); }
            if (!st.loggedUsage && promptTokens > 0) {
                st.loggedUsage = true;
                log(`usage session=${st.id} prompt=${promptTokens} window=${window} ratio=${st.ratio.toFixed(3)}`);
            }
        }
    }

    /** 宿主逐请求报告的窗口容量优先于设置项；设置为 0 或缺失时回落到配置值。 */
    function noteWindow(id, tokens) {
        if (id === null) return;
        const window = Number(tokens);
        if (!Number.isFinite(window) || window <= 0) return;
        stateFor(id).windowTokens = window;
    }

    /**
     * 缓存窗口：按「供应商|模型」聚合首块写入时刻，供冷却计时共用。
     * 命中过首块后又跌破 blockTokens，判首块丢失：从此刻重开窗口，旧窗口不再计时。
     */
    function noteCacheReading(id, provider, model, cacheRead, tokens) {
        if (id === null) return null;
        const st = stateFor(id);
        if (provider !== '') st.provider = String(provider);
        const name = model !== '' ? String(model) : st.model;
        if (name === '') return null;
        const block = Number(tokens) > 0 ? Number(tokens) : blockTokens;
        const key = warmKey(st.provider, name);
        const hit = Number(cacheRead) >= block;
        let w = windows.get(key);
        const last = hadHit.get(id);
        if (w !== undefined && last !== undefined && last.key === key && last.hit === true && hit === false) {
            for (const mark of hadHit.values()) if (mark.key === key) mark.hit = false;
            w = undefined;
        }
        if (w === undefined) {
            w = { key, startAt: now(), holders: new Set() };
            windows.set(key, w);
        }
        w.holders.add(id);
        hadHit.set(id, { key, hit });
        return w;
    }
    /** 连续失败即停：保温注入若反复触发错误轮次，继续发只会把会话按在错误里。 */
    function noteError(id) {
        if (id === null) return;
        const st = stateFor(id);
        st.turnErrors = (st.turnErrors || 0) + 1;
        if (st.turnErrors >= MAX_TURN_ERRORS) {
            st.closedOut = true;
            log(`warming paused after ${st.turnErrors} failed turns session=${st.id}`);
        }
    }

/** 收件箱收的是 Message 而不是字符串：裸串没有 source，消费方读 `source.kind` 即抛错并锁死会话。 */
function followupMessage(text) {
    return { id: randomUUID(), role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } };
}
    function fire(st, text, label) {
        if (cfg.dryRun === true) { log(`${label} skipped (dryRun) session=${st.id} ratio=${st.ratio.toFixed(3)} smokes=${st.smokes}`); return 'dryRun'; }
        const agent = st.agent;
        if (!agent) { log(`${label} skipped (no agent) session=${st.id}`); return 'unavailable'; }
        // 首次真发时把 agent 的键面落盘一次：后台会话发不出去时，据此判是哪条通道缺席（B 案前的取证口）。
        if (!fire.probed) { fire.probed = true; log(`agent keys session=${st.id} keys=${Object.keys(agent).join(',')} followup=${typeof agent.followup} inject=${typeof agent.inject}`); }
        const message = followupMessage(text);
        if (typeof agent.followup === 'function') {
            try {
                const out = agent.followup(message);
                if (out && typeof out.then === 'function') out.then(() => { log(`${label} sent session=${st.id} ratio=${st.ratio.toFixed(3)} smokes=${st.smokes}`); }, (error) => rejectTo(error));
                else log(`${label} sent session=${st.id} ratio=${st.ratio.toFixed(3)} smokes=${st.smokes}`);
                return 'sent';
            } catch (error) { rejectTo(error); }
        } else {
            log(`${label} no followup on agent session=${st.id}`);
        }
        // 唤醒通道不可用（典型：会话不在前台）时退到投递通道：消息进收件箱但不唤醒，回来即见。
        if (typeof agent.inject === 'function') {
            try { agent.inject(message); log(`${label} injected (followup unavailable) session=${st.id}`); return 'injected'; }
            catch (error) { log(`${label} inject threw session=${st.id}: ${error && error.message}`); }
        }
        return 'failed';
    }
    function rejectTo(error) { log(`followup rejected: ${error && error.message}`); }
    function tick() {
        if (cfg.enabled !== true) return [];
        const ratioLine = Number(cfg.closeoutRatio);
        const decisions = [];
        for (const st of sessions.values()) {
            if (st.closedOut) continue;
            const cd = cooldownFor(st.model === '' ? null : st.model);
            if (cd !== null) {
                if (st.cooldownStart === null) st.cooldownStart = st.createdAt;
                const w = cfg.cooldownShared === true ? windows.get(warmKey(st.provider, st.model)) : undefined;
                const startAt = w === undefined ? st.cooldownStart : w.startAt;
                if (st.cooldownFiredFor !== startAt && now() - startAt >= cd.ms) {
                    const outcome = fire(st, COOLDOWN_TEXT, 'cooldown');
                    if (outcome !== 'unavailable') { st.cooldownFired = true; st.cooldownFiredFor = startAt; }
                    st.lastDecision = { action: 'cooldown', outcome, at: now(), idleMs: cd.ms, source: 'cooldown', pattern: cd.pattern, shared: w !== undefined };
                    decisions.push({ session: st.id, action: 'cooldown', outcome, ratio: st.ratio, smokes: st.smokes, idleMs: cd.ms, source: 'cooldown', shared: w !== undefined });
                }
                continue;
            }
            const eff = profileFor(st.model);
            if (now() - st.lastActivity < eff.ms) continue;
            const overLine = Number.isFinite(ratioLine) ? st.ratio >= ratioLine : false;
            const exhausted = Number.isFinite(eff.maxSmokes) ? st.smokes >= eff.maxSmokes : false;
            if (overLine || exhausted) {
                const outcome = fire(st, CLOSEOUT_TEXT, 'closeout');
                if (outcome !== 'unavailable') st.closedOut = true;
                st.lastActivity = now();
                st.lastDecision = { action: 'closeout', outcome, at: st.lastActivity, idleMs: eff.ms, source: eff.source };
                decisions.push({ session: st.id, action: 'closeout', outcome, ratio: st.ratio, smokes: st.smokes, idleMs: eff.ms, source: eff.source });
                continue;
            }
            const outcome = fire(st, SMOKE_TEXT, 'smoke');
            if (outcome === 'sent' || outcome === 'injected' || outcome === 'dryRun') st.smokes += 1;
            st.lastActivity = now();
            st.lastDecision = { action: 'smoke', outcome, at: st.lastActivity, idleMs: eff.ms, source: eff.source };
            decisions.push({ session: st.id, action: 'smoke', outcome, ratio: st.ratio, smokes: st.smokes, idleMs: eff.ms, source: eff.source });
        }
        return decisions;
    }

    /** 面板读数：计时（沉默多久、距下一次保温还有多久）与活跃情况（模型、阈值来源、覆盖时长、已发轮次）。 */
    function snapshot(id) {
        const st = sessions.get(id);
        if (st === undefined) return null;
        const eff = profileFor(st.model);
        const cd = cooldownFor(st.model === '' ? null : st.model);
        const elapsed = Math.max(0, now() - st.lastActivity);
        const cdTotal = cd === null ? 0 : cd.ms;
        const cdWindow = cfg.cooldownShared === true ? windows.get(warmKey(st.provider, st.model)) : undefined;
        const cdStart = cdWindow === undefined ? st.cooldownStart : cdWindow.startAt;
        const cdElapsed = cdStart === null ? 0 : Math.max(0, now() - cdStart);
        // 丢失率可以为负，且负值是真信息而非记账错位：本会话首轮就命中了同一存续窗口内
        // 其他会话或分叉写入的前缀（继承前缀），它没有为自己的冷启动支付未命中费用，实际是热启动。
        // 于是「自付未命中 cumMiss < 本次命中 cachedTokens」，比值必然为负。
        // 真冷启动的会话首轮 cacheRead≈0、cumMiss 一次性记下整段前缀，此后该值停在 0 附近；
        // 所以负值幅值越接近 -1，表示继承得越彻底（本工作区实测约 -0.98）。
        // 口径见〈S021 供应商缓存与保温可行性〉2.9、3.7、4.6、5.6。
        const lossTokens = st.cumMiss - st.cachedTokens;
        const lossRate = st.cachedTokens > 0 ? lossTokens / st.cachedTokens : 0;
        return {
            session: st.id,
            model: st.model === '' ? null : st.model,
            idleMs: eff.ms,
            idleSource: eff.source,
            idlePattern: eff.pattern || null,
            maxSmokes: eff.maxSmokes,
            totalMs: eff.totalMs || 0,
            capped: eff.capped === true,
            elapsedMs: elapsed,
            remainingMs: Math.max(0, eff.ms - elapsed),
            lastActivityAt: st.lastActivity,
            smokes: st.smokes,
            closedOut: st.closedOut === true,
            paused: (st.turnErrors || 0) >= MAX_TURN_ERRORS,
            promptTokens: st.promptTokens,
            windowTokens: st.windowTokens > 0 ? st.windowTokens : windowTokens,
            ratio: st.ratio,
            lastDecision: st.lastDecision,
            cacheMissTokens: st.cumMiss,
            contextTokens: st.contextTokens,
            cachedTokens: st.cachedTokens,
            cacheLossTokens: lossTokens,
            cacheLossRate: lossRate,
            cooldown: cd === null ? null : {
                totalMs: cdTotal,
                elapsedMs: cdElapsed,
                remainingMs: Math.max(0, cdTotal - cdElapsed),
                fired: st.cooldownFired === true,
                shared: cdWindow !== undefined,
                holders: cdWindow === undefined ? 0 : cdWindow.holders.size,
                pattern: cd.pattern,
            },
        };
    }

    /** 最近活跃的会话 id，最新的在前：面板认不出会话时据此判「多会话，无法确定示数」。 */
    function recentIds(limit) {
        const all = [...sessions.values()].sort((a, b) => b.lastActivity - a.lastActivity);
        const ids = all.map((st) => st.id);
        return typeof limit === 'number' ? ids.slice(0, limit) : ids;
    }
    return { sessions, stateFor, noteAgent, noteActivity, noteModel, noteUsage, noteWindow, noteCacheReading, noteError, tick, snapshot, recentIds, pickSessionId, safeSessionId, cooldownFor, windows, hadHit, blockTokens };
}
