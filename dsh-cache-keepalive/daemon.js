// daemon.js — 保活状态机。
// 触发链：宿主计时器 → 本模块 tick → `agent.followup()` → 宿主开新轮次。
// 通知类注入（session.append）不推进轮次，故不在此使用（S011「投递与唤醒」）。
// 判定顺序：空闲未达阈值 → 不动；保活请求到来时上下文已越控制线或连续保活用尽 → 收尾；否则保活。

import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { blockTokensOf, windowKey as warmKey } from './readings.js';
import { fieldByKey } from './fields.js';
export const SMOKE_TEXT = 'Warmth check: reply with exactly OK and do not call tools.';
/** 连续多少个错误轮次后停止保活。 */
const PERSIST = process.env.DSH_SESSION_WARMTH_PERSIST !== '0';
export const MAX_TURN_ERRORS = 2;
/** 上下文压缩判定：压缩多发生于上下文六成以上并回落至两成半以下，故以半数作分界。 */
export const COMPACT_SHRINK_RATIO = 0.5;

export const CLOSEOUT_TEXT = [
    'Closeout requested: the session is about to be archived.',
    'Reply with a handoff brief only, no tool calls, at most 200 words, with four parts:',
    '1 status, 2 what corresponds to which requirement, 3 what is not implemented, 4 next step.'
].join('\n');
/**
 * 过期预警：只发给绝对过期模型。三件事——判定缓存已丢失、要求无视预算立即收尾、限定交付短文语言。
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

/** 单轮未命中缓存：沿用宿主既有口径，用 totalTokens 同一性判别分离式与包含式。 */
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

/** 单轮命中的缓存量：只作展示与诊断，丢失率的分母是会话上下文总量。 */
function cacheReadOf(usage) {
    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    const u = usage || {};
    return num(u.cacheReadTokens) ?? num(u.prompt_cache_hit_tokens) ?? num(u.cache_read_input_tokens) ?? num(u.prompt_tokens_details && u.prompt_tokens_details.cached_tokens) ?? 0;
}
const STATE_FILE = path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'cache-keepalive', 'counters.json');
function loadCounters() { try { const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); return raw && typeof raw === 'object' ? raw : {}; } catch { return {}; } }
function saveCounters(map) { try { fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true }); fs.writeFileSync(STATE_FILE, JSON.stringify(map)); } catch { /* 落盘失败不影响保活 */ } }

export function createDaemon(options) {
    const cfg = options.cfg;
    const log = options.log || (() => {});
    const now = options.now || (() => Date.now());
    /** 阈值与次数都随会话模型变：宿主侧注入解析器，cfg 是活对象，改设置即在下一轮生效。 */
    const profileFor = options.profileFor || (() => ({ ms: Number(cfg.idleBeforeSmokeMs) || 0, maxSmokes: Number(cfg.maxSmokes) || 0, source: 'fallback', pattern: null, totalMs: 0, capped: false }));
    const cooldownFor = options.cooldownFor || (() => null);
    const sessions = new Map();
    const windows = new Map();
    /** 插件自己发出的消息 id：把操作员的请求与自己触发的轮次分开。 */
    const ownIds = new Set();
    const hadHit = new Map();
    const blockTokens = blockTokensOf(options.blockTokens);
    let anon = 0;
    const windowTokens = Number(cfg.contextWindowTokens) > 0 ? Number(cfg.contextWindowTokens) : 200000;
    const counters = PERSIST ? loadCounters() : {};
    /** 宿主联动桥：只读宿主规范化读数；缺省为空，退回插件自累积口径。 */
    const host = options.host || null;
    const saveCountersToDisk = () => {
        if (!PERSIST) return;
        for (const [key, st] of sessions) {
            counters[key] = { cumMiss: st.cumMiss, cached: st.cachedTokens };
            if (st.hostBase !== null) counters[key].hostBase = st.hostBase;
        }
        saveCounters(counters);
    };

    function stateFor(id) {
        let st = sessions.get(id);
        if (st === undefined) {
            const saved = counters[id] || {};
            // 宿主基线：新会话从 0 起算；旧版落盘有累计未命中而无基线时记为 null，首次读到宿主读数时回推。
            const hostBase = Number.isFinite(saved.hostBase) ? Number(saved.hostBase) : (Number.isFinite(saved.cumMiss) ? null : 0);
            st = { id, agent: null, session: null, hostBase, model: '', provider: '', createdAt: now(), lastActivity: now(), smokes: 0, closedOut: false, warmingStopped: false, promptTokens: 0, ratio: 0, windowTokens: 0, lastDecision: null, cumMiss: Number(saved.cumMiss) || 0, cachedTokens: Number(saved.cached) || 0, contextTokens: 0, cooldownStart: null, cooldownFired: false, cooldownFiredFor: null, epoch: 0, epochStartedAt: null };
            sessions.set(id, st);
            st.cooldownArmed = true;
            st.selfTurn = false;
        }
        return st;
    }

    function noteAgent(id, agent) {
        if (!agent) return null;
        const key = id !== null ? id : 'agent-' + (++anon);
        const st = stateFor(key);
        st.agent = agent;
        if (agent.session) st.session = agent.session;
        st.lastActivity = now();
        return st;
    }
    /** 记住宿主 Session 引用：面板快照与宿主读数都按它取数。 */
    function noteSession(session, id) {
        const key = id !== undefined ? id : safeSessionId(session && session.id);
        if (key === null) return null;
        const st = stateFor(key);
        st.session = session || null;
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
            if (cooldownFor(value) !== null && st.cooldownStart === null && st.cooldownArmed !== false) st.cooldownStart = st.createdAt;
        }
    }

    function noteActivity(id) {
        if (id === null) return;
        const st = stateFor(id);
        st.lastActivity = now();
        st.smokes = 0;
        st.closedOut = false;
        st.warmingStopped = false;
        st.turnErrors = 0;
    }
    /** 操作员消息：解除自动重入的静默、警告回到正常态；插件自己发出的消息不算。 */
    function noteOperatorRequest(id, messageId) {
        if (id === null) return;
        const st = stateFor(id);
        if (typeof messageId === 'string' && ownIds.has(messageId)) { ownIds.delete(messageId); return; }
        if (st.selfTurn === true) return;
        st.warmingStopped = false;
        const w = windows.get(warmKey(st.provider, st.model));
        if (w !== undefined) w.auto = false;
    }

    function noteUsage(id, promptTokens, raw) {
        if (id === null) return;
        const st = stateFor(id);
        if (Number.isFinite(promptTokens) && promptTokens >= 0) {
            // 无宿主联动时，上下文压缩近似于自动重开会话：累计未命中与命中读数归零，丢失率按新世代重计。
            // 压缩后的首轮本身即新世代的冷启动或继承，照常计入新世代。
            if (host === null && st.contextTokens > 0 && promptTokens < st.contextTokens * COMPACT_SHRINK_RATIO) {
                st.epoch += 1;
                st.epochStartedAt = now();
                st.cumMiss = 0;
                st.cachedTokens = 0;
            }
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

    function readHost(st) {
        if (host === null || st.session === null) return null;
        try {
            const m = host.read(st.session);
            return m && typeof m === 'object' ? m : null;
        } catch { return null; }
    }

    /**
     * 宿主口径的会话级丢失率：分子＝宿主全日志累计未命中减本世代基线，分母＝宿主最近一次上报的提示大小。
     * 口径见〈S021〉4.6、5.6：无损会话使自付未命中等于上下文总量，读数恒为零；转正为重付，转负为继承。
     */
    function syncHost(st) {
        const m = readHost(st);
        if (m === null) return null;
        const total = Number(m.uncachedInputTokens);
        const contextTotal = Number(m.pressureTokens);
        if (!Number.isFinite(contextTotal) || contextTotal <= 0 || !Number.isFinite(total)) return null;
        if (st.hostBase === null) {
            // 旧版落盘没有宿主基线：按旧纪元累计未命中回推，升级前后读数保持连续。
            st.hostBase = Math.max(0, total - Math.max(0, st.cumMiss || 0));
            saveCountersToDisk();
        }
        st.promptTokens = contextTotal;
        st.contextTokens = contextTotal;
        if (Number.isFinite(Number(m.contextWindow)) && Number(m.contextWindow) > 0) st.windowTokens = Number(m.contextWindow);
        const window = st.windowTokens > 0 ? st.windowTokens : windowTokens;
        st.ratio = Math.min(1, contextTotal / window);
        const missTokens = Math.max(0, total - st.hostBase);
        const lossTokens = missTokens - contextTotal;
        return { missTokens, contextTotal, lossTokens, lossRate: lossTokens / contextTotal };
    }

    /** 宿主压缩事实（compaction/summary、compaction/prune）：上下文进入新世代，基线取当前累计未命中。 */
    function noteCompaction(id) {
        if (id === null) return;
        const st = stateFor(id);
        st.epoch += 1;
        st.epochStartedAt = now();
        st.cumMiss = 0;
        st.cachedTokens = 0;
        const m = readHost(st);
        if (m !== null && Number.isFinite(Number(m.uncachedInputTokens))) st.hostBase = Math.max(0, Number(m.uncachedInputTokens));
        saveCountersToDisk();
    }

    /** 单步命中率下限：0 关闭；默认值只在字段表声明一处（〈插件手册〉4.7.2）。 */
    function hitFloorOf(value) {
        const field = fieldByKey('cooldownHitFloor');
        const fallback = field !== undefined && Number.isFinite(Number(field.default)) ? Number(field.default) : 0;
        const n = Number(value);
        if (!Number.isFinite(n)) return fallback;
        const min = field !== undefined && field.min !== undefined ? field.min : 0;
        const max = field !== undefined && field.max !== undefined ? field.max : 1;
        return Math.min(max, Math.max(min, n));
    }
    /**
     * 缓存窗口：按「供应商|模型」聚合首块写入时刻，供过期计时共用。
     * 命中过首块后又跌破 blockTokens，判首块丢失：从此刻重开窗口，旧窗口不再计时。
     */
    function noteCacheReading(id, provider, model, cacheRead, tokens, promptTokens) {
        if (id === null) return null;
        const st = stateFor(id);
        if (provider !== '') st.provider = String(provider);
        const name = model !== '' ? String(model) : st.model;
        if (name === '') return null;
        const block = Number(tokens) > 0 ? Number(tokens) : blockTokens;
        const key = warmKey(st.provider, name);
        const hit = Number(cacheRead) >= block;
        // 单步命中率＝本步缓存命中量／本步输入总量；口径见〈S021 供应商缓存与保活可行性〉5.4。
        const floor = hitFloorOf(cfg.cooldownHitFloor);
        const prompt = Number(promptTokens);
        const lowStep = floor > 0 && Number.isFinite(prompt) && prompt > 0 && cooldownFor(name) !== null && Number(cacheRead) / prompt < floor;
        let w = windows.get(key);
        const last = hadHit.get(id);
        if (w !== undefined && last !== undefined && last.key === key && last.hit === true && hit === false) {
            for (const mark of hadHit.values()) if (mark.key === key) mark.hit = false;
            w = undefined;
        }
        // 单步命中率跌破下限：过期模式下等价于缓存重入，旧窗口作废，计时从此刻重开（见 fields.cooldownHitFloor）。
        if (lowStep && w !== undefined) { windows.delete(w.key); w = undefined; }
        const auto = st.selfTurn === true;
        // 清零后第一次读数即缓存重入：旧窗口作废，计时从此刻重开。
        if (st.cooldownArmed === false && w !== undefined) { windows.delete(w.key); w = undefined; }
        if (w === undefined) {
            w = { key, startAt: now(), holders: new Set(), auto };
            windows.set(key, w);
            st.cooldownStart = w.startAt;
        }
        st.cooldownArmed = true;
        st.selfTurn = false;
        w.holders.add(id);
        hadHit.set(id, { key, hit });
        return w;
    }
    /** 连续失败即停：保活注入若反复触发错误轮次，继续发只会把会话按在错误里。 */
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
        ownIds.add(message.id);
        if (ownIds.size > 32) ownIds.delete(ownIds.values().next().value);
        if (typeof agent.followup === 'function') {
            try {
                const out = agent.followup(message);
                if (out && typeof out.then === 'function') out.then(() => { log(`${label} sent session=${st.id} ratio=${st.ratio.toFixed(3)} smokes=${st.smokes}`); }, (error) => rejectTo(error));
                else log(`${label} sent session=${st.id} ratio=${st.ratio.toFixed(3)} smokes=${st.smokes}`);
                st.selfTurn = true;
                return 'sent';
            } catch (error) { rejectTo(error); }
        } else {
            log(`${label} no followup on agent session=${st.id}`);
        }
        // 唤醒通道不可用（典型：会话不在前台）时退到投递通道：消息进收件箱但不唤醒，回来即见。
        if (typeof agent.inject === 'function') {
                    try { st.selfTurn = true; agent.inject(message); log(`${label} injected (followup unavailable) session=${st.id}`); return 'injected'; }
            catch (error) { log(`${label} inject threw session=${st.id}: ${error && error.message}`); }
        }
        return 'failed';
    }
    function rejectTo(error) { log(`followup rejected: ${error && error.message}`); }
    /** 清零：窗口作废，会话回到「等下一次缓存重入」的静默态；计时与渲染留给下一次开窗。 */
    function disarm(st) {
        st.cooldownArmed = false;
        st.cooldownStart = null;
        st.cooldownFired = false;
        st.cooldownFiredFor = null;
    }
    function reclaim(st, w) {
        if (w === undefined) { disarm(st); return; }
        windows.delete(w.key);
        for (const id of w.holders) { const item = sessions.get(id); if (item !== undefined) disarm(item); }
    }
    function tick() {
        if (cfg.enabled !== true) return [];
        const ratioLine = Number(cfg.closeoutRatio);
        const decisions = [];
        const fired = [];
        for (const st of sessions.values()) {
            if (st.closedOut) continue;
            syncHost(st);
            const cd = cooldownFor(st.model === '' ? null : st.model);
            if (cd !== null) {
                const cdWin = windows.get(warmKey(st.provider, st.model));
                const w = cfg.cooldownShared === true ? cdWin : undefined;
                // 清零后尚未重入：不计时、不告警，等下一次缓存重入开窗。
                if (st.cooldownArmed === false && w === undefined) continue;
                const startAt = w === undefined ? st.cooldownStart : w.startAt;
                if (startAt === null) { disarm(st); continue; }
                const elapsed = now() - startAt;
                if (elapsed >= cd.dangerMs) { reclaim(st, w); continue; }
                // 控制区 [警告线, 危险线)：对共享窗口内的会话各发一次；自动重入的窗口只计时、不自动收尾。
                const auto = cdWin !== undefined && cdWin.auto === true;
                if (elapsed >= cd.ms && auto !== true && st.cooldownFiredFor !== startAt) {
                    const outcome = fire(st, COOLDOWN_TEXT, 'cooldown');
                    if (outcome !== 'unavailable') { st.cooldownFired = true; st.cooldownFiredFor = startAt; }
                    st.lastDecision = { action: 'cooldown', outcome, at: now(), idleMs: cd.ms, dangerMs: cd.dangerMs, source: 'cooldown', pattern: cd.pattern, shared: w !== undefined, auto };
                    decisions.push({ session: st.id, action: 'cooldown', outcome, ratio: st.ratio, smokes: st.smokes, idleMs: cd.ms, dangerMs: cd.dangerMs, source: 'cooldown', shared: w !== undefined, auto });
                    fired.push({ st, w });
                    // 过期收尾优先：混合模式下本会话不再计入保活循环，直到操作员再来请求。
                    if (cd.mixed === true && outcome !== 'unavailable') st.warmingStopped = true;
                }
                // 纯过期模式到此为止；混合模式在过期未告警时继续走本会话的保活分支。
                if (cd.mixed !== true) continue;
                if (st.warmingStopped === true) continue;
                if (st.cooldownFired === true && st.cooldownFiredFor === startAt) continue;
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
        if (fired.length > 0) for (const item of fired) reclaim(item.st, item.w);
        return decisions;
    }

    /** 面板读数：计时（空闲多久、距下一次保活还有多久）与活跃情况（模型、阈值来源、覆盖时长、已发轮次）。 */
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
        // 丢失率＝（自付累计未命中 − 上下文总量）／上下文总量。上下文只追加不收缩，
        // 无损时每个 token 只在首次进入付一次未命中，故 cumMiss 与上下文总量相等、读数恒为 0；
        // 转正表示同一段前缀被重付，转负表示继承了他人前缀（cumMiss 为零即 −1，越接近 −1 继承越彻底）。
        // 上下文压缩后按新世代重计。口径见〈S021 供应商缓存与保活可行性〉4.6、5.6。
        // 宿主联动时分子、分母与世代边界都取宿主规范化读数（tokenUsage 投影、contextPressure、压缩事件）。
        const hostLoss = syncHost(st);
        const contextTotal = hostLoss !== null ? hostLoss.contextTotal : (st.contextTokens > 0 ? st.contextTokens : 0);
        const missTokens = hostLoss !== null ? hostLoss.missTokens : st.cumMiss;
        const lossTokens = hostLoss !== null ? hostLoss.lossTokens : (contextTotal > 0 ? st.cumMiss - contextTotal : 0);
        const lossRate = hostLoss !== null ? hostLoss.lossRate : (contextTotal > 0 ? lossTokens / contextTotal : null);
        return {
            session: st.id,
            model: st.model === '' ? null : st.model,
            mode: st.model === '' ? null : (cd === null ? 'warmth' : cd.mixed === true ? 'mixed' : 'cooldown'),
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
            cacheMissTokens: missTokens,
            contextTokens: st.contextTokens,
            cachedTokens: st.cachedTokens,
            cacheLossTokens: lossTokens,
            cacheLossRate: lossRate,
            lossSource: hostLoss !== null ? 'host' : 'plugin',
            epoch: st.epoch,
            cooldown: cd === null ? null : {
                totalMs: cdTotal,
                elapsedMs: cdElapsed,
                remainingMs: Math.max(0, cdTotal - cdElapsed),
                fired: st.cooldownFired === true,
                shared: cdWindow !== undefined,
                holders: cdWindow === undefined ? 0 : cdWindow.holders.size,
                pattern: cd.pattern,
                source: cd.source,
                dangerMs: cd.dangerMs,
                auto: (windows.get(warmKey(st.provider, st.model)) || {}).auto === true,
                waiting: cdStart === null,
                mixed: cd.mixed === true,
                warmingStopped: st.warmingStopped === true,
            },
        };
    }

    /** 最近活跃的会话 id，最新的在前：面板认不出会话时据此判「多会话，无法确定示数」。 */
    function recentIds(limit) {
        const all = [...sessions.values()].sort((a, b) => b.lastActivity - a.lastActivity);
        const ids = all.map((st) => st.id);
        return typeof limit === 'number' ? ids.slice(0, limit) : ids;
    }
    return { sessions, stateFor, noteAgent, noteSession, noteCompaction, noteActivity, noteOperatorRequest, noteModel, noteUsage, noteWindow, noteCacheReading, noteError, tick, snapshot, recentIds, pickSessionId, safeSessionId, cooldownFor, windows, hadHit, blockTokens };
}
