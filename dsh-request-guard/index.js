// dsh-request-guard — one integrated guard for malformed model output, poisoned
// history and stuck sessions.
//
// Layers:
//   A (write side, llm/stream): fill empty tool-call ids with a stable synthetic id.
//   B (request side, wrapped llm service streamWithRegistration): repair the
//     outbound message array (nameless calls, orphan/stranded results, missing
//     results, bad arguments) on a NEW options object.
//   C (error side, agent/request-error): retry a repairable failure once.
//   D (rollback): when repair has no plan or still fails, replace the last
//     completed assistant step on the session surface with a warning message
//     (developer/message or user/message, configurable) and return retry. The
//     surface prefix before the cut stays in place, so the cacheable prefix is
//     preserved. Consecutive rollbacks stop the loop and block the active goal.
//   E (session-repair engine): vendored dsh-session-repair diagnostics/repair
//     helpers are used for live repair planning and exposed on a configurable
//     request-guard HTTP endpoint.
//
// Every layer fails open except the explicit rollback surface append, whose
// failure is reported and escalates to Owner instead of guessing.

import { randomUUID } from 'node:crypto';
import { repairMessages } from './lib/repair.js';
import { overlayStored, handleSettings } from './settings.js';
import { applyRollback, buildReplacement, buildWarningText, planRollback } from './lib/rollback.js';
import { MESSAGES, render } from './messages.js';
import { createHandler as createSessionRepairHandler } from './lib/session-repair/index.js';
import { findEmptyToolChains } from './lib/session-repair/repair.js';
import { installSessionAutoRepair } from './lib/session-repair/auto-repair.js';

export const name = 'request-guard';
export const inject = ['webServer'];

const DEFAULTS = Object.freeze({
    enabled: true,
    idPrefix: 'call-synth',
    repairRequests: true,
    healOnRetry: true,
    maxHealsPerTurn: 1,
    rollbackOnError: true,
    maxConsecutiveRollbacks: 2,
    noticeChannel: 'context',
    includeToolCallSnippet: true,
    toolCallSnippetMaxChars: 800,
    failureMessageMaxChars: 400,
    sessionRepair: true,
    sessionAutoRepair: true,
    messageFormat: 'auto',
});

/** pairing/adjacency failure texts that stage B can actually fix. */
const PAIRING_FAILURE = /tool[_ ]?calls?|tool_use|tool_result|toolCallId|tool messages?/i;

export const SETTINGS_FIELDS = Object.freeze([
    { key: 'enabled', type: 'boolean', label: '总开关', hint: '关掉后各层防护全部直通：不改请求、不改流、不回退、不重试。' },
    { key: 'repairRequests', type: 'boolean', label: '修复请求', hint: 'B 层：发送前修复工具调用 id、相邻性与参数形状。' },
    { key: 'healOnRetry', type: 'boolean', label: '重试自愈', hint: 'C 层：对可修复或已修复出站消息的失败自动重试一次。' },
    { key: 'maxHealsPerTurn', type: 'number', min: 0, max: 10, label: '每轮自愈上限', hint: '0 = 不自动重试。' },
    { key: 'idPrefix', type: 'string', maxLength: 40, label: 'id 前缀', hint: '修复出来的 tool_call id 统一前缀。' },
    { key: 'rollbackOnError', type: 'boolean', label: '小步回退', hint: 'D 层：请求报错且无法修复时，回退到上一步并把警告注入上下文。' },
    { key: 'maxConsecutiveRollbacks', type: 'number', min: 1, max: 20, label: '连续回退上限', hint: '连续回退达到该次数后中止当前 loop，阻止/暂停 goal，等待 Owner 介入。' },
    { key: 'noticeChannel', type: 'string', enum: ['context', 'user'], label: '警告通道', hint: 'context = developer/message 上下文行；user = user/message。' },
    { key: 'includeToolCallSnippet', type: 'boolean', label: '携带工具调用片段', hint: '回退警告中附带诱发警告的工具调用片段，默认开。' },
    { key: 'toolCallSnippetMaxChars', type: 'number', min: 0, max: 4000, label: '片段字符上限', hint: '工具调用片段截断长度（0 表示不截断）。' },
    { key: 'failureMessageMaxChars', type: 'number', min: 0, max: 2000, label: '失败文案上限', hint: '警告里失败信息的截断长度（0 表示不截断）。' },
    { key: 'sessionRepair', type: 'boolean', label: '会话修复引擎', hint: '启用内置 dsh-session-repair 诊断/修复端点与活会话修复计划检查。' },
    { key: 'sessionAutoRepair', type: 'boolean', label: '会话加载自动修复', hint: '会话日志加载因可确定的孤立 PTC dispatch 事件失败时，先备份原文件并自动修复后重试加载。' },
    { key: 'messageFormat', type: 'string', enum: ['auto', 'modern', 'legacy'], label: '消息协议判定', hint: 'auto = 按结果消息判定，唯一标记时才合成（无标记或混合标记不合成）；modern = DSH 0.4 role=tool；legacy = 旧 role=toolResult。' },
]);

function normalizeConfig(config = {}) {
    const finite = (value, fallback) => Number.isFinite(value) ? Math.trunc(value) : fallback;
    return {
        enabled: config.enabled !== false,
        idPrefix: typeof config.idPrefix === 'string' && config.idPrefix.length > 0 ? config.idPrefix : DEFAULTS.idPrefix,
        repairRequests: config.repairRequests !== false,
        healOnRetry: config.healOnRetry !== false,
        maxHealsPerTurn: Math.max(0, finite(config.maxHealsPerTurn, DEFAULTS.maxHealsPerTurn)),
        rollbackOnError: config.rollbackOnError !== false,
        maxConsecutiveRollbacks: Math.max(1, finite(config.maxConsecutiveRollbacks, DEFAULTS.maxConsecutiveRollbacks)),
        noticeChannel: config.noticeChannel === 'user' ? 'user' : 'context',
        includeToolCallSnippet: config.includeToolCallSnippet !== false,
        toolCallSnippetMaxChars: Math.max(0, finite(config.toolCallSnippetMaxChars, DEFAULTS.toolCallSnippetMaxChars)),
        failureMessageMaxChars: Math.max(0, finite(config.failureMessageMaxChars, DEFAULTS.failureMessageMaxChars)),
        sessionRepair: config.sessionRepair !== false,
        sessionAutoRepair: config.sessionAutoRepair !== false,
        messageFormat: ['auto', 'modern', 'legacy'].includes(config.messageFormat) ? config.messageFormat : DEFAULTS.messageFormat,
    };
}

function liveEvents(session) {
    if (!session || typeof session.eventAt !== 'function') return [];
    const total = Number.isInteger(session.seq) ? session.seq : 0;
    const events = [];
    for (let seq = 0; seq < total; seq += 1) {
        try { const event = session.eventAt(seq); if (event !== undefined) events.push(event); } catch { /* ignore invalid position */ }
    }
    return events;
}

function stateFor(map, key) {
    let value = map.get(key);
    if (value === undefined) { value = { count: 0 }; map.set(key, value); }
    return value;
}

function stopForOwner(ctx, agent, stats, count) {
    const goals = typeof ctx.get === 'function' ? ctx.get('goals') : undefined;
    if (!goals || typeof goals.get !== 'function' || !agent) return false;
    try {
        const goal = goals.get(agent);
        if (goal === undefined || goal === null) return false;
        const reason = { code: 'REQUEST_GUARD_CONSECUTIVE_ROLLBACKS', message: render(MESSAGES.goalBlockMessage, { count }) };
        if (goal.phase === 'active' && typeof goals.block === 'function') {
            goals.block(agent, { id: goal.id, revision: goal.revision }, reason);
            stats.goalsStopped += 1;
            return true;
        }
        if (goal.phase === 'paused' && typeof goals.disarm === 'function') {
            goals.disarm(agent);
            stats.goalsStopped += 1;
            return true;
        }
    } catch (error) {
        stats.lastError = String(error && error.message ? error.message : error);
    }
    return false;
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on('data', (chunk) => {
            size += chunk.length;
            if (size > 256 * 1024) { reject(new Error('body too large')); req.destroy(); return; }
            chunks.push(chunk);
        });
        req.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8').trim();
            if (text === '') { resolve({}); return; }
            try { resolve(JSON.parse(text)); } catch { reject(new Error('invalid JSON body')); }
        });
        req.on('error', reject);
    });
}

export function apply(ctx, config = {}) {
    const cfg = normalizeConfig(config);
    overlayStored('request-guard', SETTINGS_FIELDS, cfg);
    const stats = {
        filledIds: 0,
        repairedRequests: 0,
        droppedNamelessCalls: 0,
        droppedOrphanResults: 0,
        droppedStrandedResults: 0,
        synthesizedResults: 0,
        normalizedArguments: 0,
        droppedAssistants: 0,
        retries: 0,
        streams: 0,
        rollbacks: 0,
        warningsInjected: 0,
        rollbackFailures: 0,
        circuitBreakerTrips: 0,
        loopsAborted: 0,
        goalsStopped: 0,
        sessionRepairPlans: 0,
        sessionsRepaired: 0,
        lastSessionRepairAt: null,
        lastSessionRepair: null,
        lastRepairAt: null,
        lastRollbackAt: null,
        lastRollback: null,
        lastRollbackError: null,
        lastError: null,
    };
    let counter = 0;
    const synthId = (index) => {
        counter += 1;
        return `${cfg.idPrefix}-${Date.now().toString(36)}-${index}-${counter}`;
    };
    const consecutiveRollbacks = new Map();
    const healedTurns = new Map();
    const repairedOutboundSessions = new Set();
    const resetRollbacks = (sessionId) => { if (typeof sessionId === 'string') consecutiveRollbacks.delete(sessionId); };

    const repairOutbound = (options) => {
        if (!options || !Array.isArray(options.messages)) return options;
        const { messages, report, changed } = repairMessages(options.messages, { format: cfg.messageFormat });
        if (!changed) return options;
        stats.repairedRequests += 1;
        stats.droppedNamelessCalls += report.droppedNamelessCalls;
        stats.droppedOrphanResults += report.droppedOrphanResults + report.droppedStrandedResults;
        stats.synthesizedResults += report.synthesizedResults;
        stats.normalizedArguments += report.normalizedArguments;
        stats.droppedAssistants += report.droppedAssistants;
        stats.lastRepairAt = Date.now();
        if (typeof options.sessionId === 'string' && options.sessionId.length > 0) repairedOutboundSessions.add(options.sessionId);
        return { ...options, messages };
    };

    // ---- A: write side ------------------------------------------------------
    ctx.on('llm/stream', (options, next) => {
        const upstream = next();
        if (!cfg.enabled || !upstream || typeof upstream[Symbol.asyncIterator] !== 'function') return upstream;
        const sessionId = typeof options?.sessionId === 'string' ? options.sessionId : undefined;
        return sanitizeStream(upstream, synthId, stats, () => resetRollbacks(sessionId));
    });

    // ---- B: request side (wrap the live llm service, including prepared calls) ---
    if (cfg.repairRequests) {
        ctx.inject(['llm'], (sub) => {
            sub.effect(() => {
                let service;
                try { service = sub.get('llm'); } catch { return () => {}; }
                const proto = service && Object.getPrototypeOf(service);
                if (!proto) return () => {};
                const methodName = typeof proto.streamWithRegistration === 'function' ? 'streamWithRegistration'
                    : typeof proto.stream === 'function' ? 'stream' : null;
                if (methodName === null || proto[WRAPPED]) return () => {};
                const original = proto[methodName];
                proto[methodName] = function guardedCall(options, ...rest) {
                    let nextOptions = options;
                    try {
                        if (cfg.enabled && cfg.repairRequests) nextOptions = repairOutbound(options);
                    } catch (error) {
                        stats.lastError = String(error && error.message ? error.message : error);
                    }
                    return original.call(this, nextOptions, ...rest);
                };
                Object.defineProperty(proto, WRAPPED, { value: true, enumerable: false, configurable: true });
                return () => {
                    proto[methodName] = original;
                    delete proto[WRAPPED];
                };
            }, 'request-guard: outbound repair');
        });
    }

    // ---- C + D: repair first, otherwise small-step rollback -----------------
    ctx.on('agent/pre-step', (payload, next) => {
        const sessionId = payload?.agent?.session?.id ?? payload?.agent?.session?.header?.id;
        resetRollbacks(sessionId);
        return next();
    });
    ctx.on('agent/request-error', async (payload, next) => {
        if (!cfg.enabled) return next();
        const downstream = await next();
        if (downstream?.kind === 'retry') return downstream;
        const failure = payload && payload.failure;
        const agent = payload && payload.agent;
        if (!failure || payload.signal?.aborted || failure.code === 'ABORTED') return downstream;
        const session = agent?.session;
        const sessionId = session?.id ?? session?.header?.id;
        const turn = payload.turn;
        const step = payload.step;
        const rollbackKey = typeof sessionId === 'string' && sessionId.length > 0 ? sessionId : 'turn:' + String(turn);

        let outboundFixed = false;
        if (typeof sessionId === 'string' && repairedOutboundSessions.has(sessionId)) {
            repairedOutboundSessions.delete(sessionId);
            outboundFixed = true;
        }
        let plans = [];
        if (cfg.sessionRepair && session) {
            try {
                plans = findEmptyToolChains(liveEvents(session));
                if (plans.length > 0) stats.sessionRepairPlans += plans.length;
            } catch (error) {
                stats.lastError = String(error && error.message ? error.message : error);
            }
        }
        const repairable = failure.code === 'INVALID_REQUEST' && typeof failure.message === 'string'
            && (PAIRING_FAILURE.test(failure.message) || outboundFixed || plans.length > 0);
        if (cfg.healOnRetry && repairable) {
            const healKey = typeof sessionId === 'string' && sessionId.length > 0 ? sessionId + ':turn:' + String(turn) : 'turn:' + String(turn);
            const state = stateFor(healedTurns, healKey);
            if (state.count < cfg.maxHealsPerTurn) {
                state.count += 1;
                stats.retries += 1;
                return { kind: 'retry' };
            }
        }

        if (!cfg.rollbackOnError) return downstream;
        const rollbackState = stateFor(consecutiveRollbacks, rollbackKey);
        if (rollbackState.count >= cfg.maxConsecutiveRollbacks) {
            stats.circuitBreakerTrips += 1;
            stats.loopsAborted += 1;
            stats.lastRollbackError = 'consecutive-rollback-limit';
            stopForOwner(ctx, agent, stats, rollbackState.count);
            return downstream;
        }
        const plan = planRollback(session);
        if (!plan.ok) {
            stats.rollbackFailures += 1;
            stats.loopsAborted += 1;
            stats.lastRollbackError = plan.reason;
            stopForOwner(ctx, agent, stats, rollbackState.count);
            return downstream;
        }
        const attempt = rollbackState.count + 1;
        const warningText = buildWarningText({ failure, plan, cfg, consecutive: attempt, max: cfg.maxConsecutiveRollbacks });
        const replacement = buildReplacement({ channel: cfg.noticeChannel, warningText, plan, turn, step });
        if (replacement === null) {
            stats.rollbackFailures += 1;
            stats.loopsAborted += 1;
            stats.lastRollbackError = 'invalid-turn-step';
            stopForOwner(ctx, agent, stats, rollbackState.count);
            return downstream;
        }
        try {
            applyRollback(session, replacement);
        } catch (error) {
            stats.rollbackFailures += 1;
            stats.loopsAborted += 1;
            stats.lastRollbackError = String(error && error.message ? error.message : error);
            stopForOwner(ctx, agent, stats, rollbackState.count);
            return downstream;
        }
        rollbackState.count = attempt;
        stats.rollbacks += 1;
        stats.warningsInjected += 1;
        stats.lastRollbackAt = Date.now();
        stats.lastRollback = {
            sessionId: typeof sessionId === 'string' ? sessionId : rollbackKey,
            turn, step,
            startSeq: plan.startSeq, endSeq: plan.endSeq,
            removedNodes: plan.shadowedSeqs.length,
            toolCalls: plan.toolCalls.length,
            consecutive: attempt,
            channel: cfg.noticeChannel,
        };
        return { kind: 'retry' };
    });

    if (cfg.sessionRepair) {
        installSessionAutoRepair(ctx, {
            isEnabled: () => cfg.enabled && cfg.sessionRepair && cfg.sessionAutoRepair,
            onRepaired: (info) => {
                stats.sessionsRepaired += 1;
                stats.lastSessionRepairAt = Date.now();
                stats.lastSessionRepair = info;
            },
            onError: (error) => { stats.lastError = String(error && error.message ? error.message : error); },
            logger: ctx.logger,
        });
    }
    // ---- E: vendored session-repair endpoint (no conflict with the old plugin) ---
    if (cfg.sessionRepair) {
        const sessionRepair = createSessionRepairHandler(ctx);
        ctx.effect(() => ctx.webServer.register({
            kind: 'prefix',
            auth: 'required',
            path: '/request-guard/session-repair',
            handler: async (req, res) => {
                try {
                    if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: 'method not allowed' }); return; }
                    const body = await readJsonBody(req);
                    const endpoint = typeof body?.endpoint === 'string' ? body.endpoint : '';
                    const payload = body?.payload && typeof body.payload === 'object' && !Array.isArray(body.payload) ? body.payload : {};
                    if (endpoint === '') { sendJson(res, 400, { ok: false, error: 'endpoint is required' }); return; }
                    sendJson(res, 200, await sessionRepair(endpoint, payload));
                } catch (error) {
                    sendJson(res, 400, { ok: false, error: String(error && error.message ? error.message : error) });
                }
            },
        }), 'request-guard: session-repair endpoint');
    }

    // ---- F: stats + settings API -------------------------------------------
    ctx.effect(() => {
        const handler = async (req, res) => {
            try {
                const url = String(req.url ?? '').split('?')[0].replace(/\/+$/, '');
                if (req.method === 'GET' && url.endsWith('/api/stats')) {
                    sendJson(res, 200, {
                        ok: true,
                        enabled: cfg.enabled,
                        repairRequests: cfg.repairRequests,
                        healOnRetry: cfg.healOnRetry,
                        rollbackOnError: cfg.rollbackOnError,
                        maxConsecutiveRollbacks: cfg.maxConsecutiveRollbacks,
                        noticeChannel: cfg.noticeChannel,
                        includeToolCallSnippet: cfg.includeToolCallSnippet,
                        sessionRepair: cfg.sessionRepair,
                        stats,
                    });
                    return;
                }
                sendJson(res, 404, { ok: false, error: 'unknown request-guard endpoint' });
            } catch {
                sendJson(res, 500, { ok: false, error: 'stats request failed' });
            }
        };
        ctx.effect(() => ctx.webServer.register({
            kind: 'exact',
            auth: 'required',
            path: '/api/request-guard/config',
            handler: (req, res) => handleSettings('request-guard', SETTINGS_FIELDS, cfg, req, res),
        }), 'request-guard: settings');
        return ctx.webServer.register({ kind: 'prefix', auth: 'required', path: '/request-guard', handler });
    }, 'request-guard: stats API');
}

const WRAPPED = Symbol.for('dsh-request-guard:wrapped');

/** Pure stream transform: feed chunks in, get chunks out. Unit-testable. */
export async function* sanitizeStream(upstream, makeId, stats, onSuccess) {
    const ids = new Map();
    const idFor = (index) => {
        let id = ids.get(index);
        if (id === undefined) {
            id = makeId(index);
            ids.set(index, id);
        }
        return id;
    };
    if (stats) stats.streams += 1;
    for await (const chunk of upstream) {
        try {
            if (chunk === null || typeof chunk !== 'object') {
                yield chunk;
                continue;
            }
            if (chunk.type === 'finish' && typeof onSuccess === 'function') {
                const kind = chunk.reason?.kind;
                if (kind !== 'error' && kind !== 'aborted') onSuccess();
            }
            const hasEmptyId = chunk.id === undefined || chunk.id === null || chunk.id === '';
            if (chunk.type === 'tool-call-delta' && hasEmptyId) {
                yield { ...chunk, id: idFor(chunk.index) };
                if (stats) stats.filledIds += 1;
                continue;
            }
            if (chunk.type === 'block-end' && chunk.block && chunk.block.type === 'tool-call') {
                const blockId = chunk.block.id;
                if (blockId === undefined || blockId === null || blockId === '') {
                    yield { ...chunk, block: { ...chunk.block, id: idFor(chunk.index) } };
                    if (stats) stats.filledIds += 1;
                    continue;
                }
            }
            yield chunk;
        } catch {
            yield chunk;
        }
    }
}

function sendJson(res, status, payload) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(payload));
}

export { repairMessages, toolCallIds, resultIds } from './lib/repair.js';
export { findOrphanPtcDispatchPlan, applyOrphanPtcDispatchPlan, encodeJsonlEvents, isRepairableSessionCorruption } from './lib/session-repair/auto-repair.js';
export { DEFAULTS };
