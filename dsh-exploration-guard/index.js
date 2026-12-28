// dsh-exploration-guard — 按「任务进展」而不是「调用重复」熔断探索黑洞。
//
// 计数：agent-loop 的 step（agent/pre-step 每次 +1）。
// 进展：todo_write 的 completed 计数增加（首次建表也算）/ update_goal 终结 / create_goal。
// soft 步数起否决非进度工具；hard 步数起只放行 allowAlways（记录任务、求助）。
// 否决走 ctx.tools.guard（同步、单调）；PTC 软阈值告警走 agent/request 的 developer/message
// 注入（独立内容，不追加在工具输出后面，也不占用户发言位）。
//
// 设置：宿主暴露 /exploration-guard/api/config（GET/POST），值持久化在
// $DSH_HOME/exploration-guard/config.json；文件值覆盖 patch 里的初始 config，
// POST 后即时生效（守卫每次调用读同一份可变 cfg）。
//
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MESSAGES, render } from './messages.js';
import { overlayStored, handleSettings } from './settings.js';

export const name = 'exploration-guard';
export const inject = ['tools', 'webServer'];

const DEFAULTS = Object.freeze({
    enabled: true,
    softSteps: 15,
    hardSteps: 25,
    ptcSoftSteps: 15,
    ptcHardSteps: 25,
    hardAbortTolerance: 2,
    resumeAfterAbort: true,
    progressTools: Object.freeze(['todo_write', 'update_goal', 'timeline_tasks', 'timeline_tree', 'create_goal', 'timeline_reply']),
    allowAlways: Object.freeze(['todo_write', 'get_goal', 'create_goal', 'update_goal', 'timeline_read', 'timeline_pull', 'ask_user_question', 'meta_route', 'meta_sign', 'run_code', 'send_message']),
    noTaskMode: 'count',
    resetOnIdle: true,
});

const CONFIG_LOCATION = '$DSH_HOME/exploration-guard/config.json';


// 文案集中在 messages.js：softBlock / hardBlock 管拦截，ultimatum 管软阈值前一步的注入提醒。

function homeDir() {
    const env = process.env.DSH_HOME;
    if (typeof env === 'string' && env.length > 0) return env;
    return path.join(os.homedir(), '.dsh');
}

function configFile() {
    return path.join(homeDir(), 'exploration-guard', 'config.json');
}

function readPersisted() {
    try {
        const parsed = JSON.parse(fs.readFileSync(configFile(), 'utf8'));
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

function writePersisted(values) {
    const file = configFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(values, null, 2), 'utf8');
}

/** 单字段校验：不可用的值返回 undefined（保持原值）。 */
export function normalizeField(key, value) {
    switch (key) {
        case 'enabled':
        case 'resetOnIdle':
        case 'resumeAfterAbort':
            return typeof value === 'boolean' ? value : undefined;
        case 'softSteps':
        case 'hardSteps':
        case 'ptcSoftSteps':
        case 'ptcHardSteps':
            return clampInt(value, 1, 500);
        case 'hardAbortTolerance':
            return clampInt(value, 0, 50);
        case 'noTaskMode':
            return value === 'count' || value === 'skip' ? value : undefined;
        // 提醒通道（Owner 2026-11-18）：只认 context 与 user。system 会改写系统提示，
        // 使前缀缓存整体失效，因此不是可选值——写错即忽略，保持原值。
        case 'noticeChannel':
            return value === 'user' || value === 'context' ? value : undefined;
        default:
            return undefined;
    }
}

/** 取整并夹在 [min, max]；非数字返回 undefined（保持原值）。 */
function clampInt(value, min, max) {
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n)) return undefined;
    const rounded = Math.round(n);
    if (rounded < min || rounded > max) return undefined;
    return rounded;
}

export const SETTINGS_FIELDS = Object.freeze([
    { key: 'enabled', type: 'boolean', label: '总开关', hint: '关掉后不再计步、不再提醒。' },
    { key: 'softSteps', type: 'number', min: 1, max: 200, label: '软阈值步数', hint: '到达即提醒合并调用。' },
    { key: 'hardSteps', type: 'number', min: 1, max: 500, label: '硬阈值步数', hint: '到达即要求换策略。' },
    { key: 'ptcSoftSteps', type: 'number', min: 1, max: 200, label: 'PTC 软阈值（run_code 调用次数）', hint: 'PTC 模式按 run_code 调用次数单独计数。' },
    { key: 'ptcHardSteps', type: 'number', min: 1, max: 500, label: 'PTC 硬阈值（run_code 调用次数）', hint: '低于 PTC 软阈值时自动抬到软阈值。' },
    { key: 'hardAbortTolerance', type: 'number', min: 0, max: 50, label: '异常防护容差', hint: '硬阈值后仍继续尝试调用工具的次数上限，超过才强制中止；默认 2，0 表示首次重试即中止。' },
    { key: 'resumeAfterAbort', type: 'boolean', label: '强停后自动续跑', hint: '强制中止后以用户消息唤醒模型继续汇报；默认开。' },
    { key: 'resetOnIdle', type: 'boolean', label: '空闲重置', hint: '一轮结束即清零计数。' },
    { key: 'noTaskMode', type: 'enum', options: [{ value: 'count', label: '照常计数' }, { value: 'skip', label: '无任务时跳过' }], label: '无任务模式' },
    {
        key: 'noticeChannel',
        type: 'enum',
        label: '提醒通道',
        hint: 'context=上下文注入行（developer）；user=用户消息。两者都追加在历史末尾、不破坏前缀缓存；system 不开放。',
        options: [
            { value: 'context', label: '上下文注入（developer）' },
            { value: 'user', label: '用户消息（user）' },
        ],
    },
    { key: 'progressTools', type: 'stringList', label: '进度工具', hint: '命中即视为有进展的工具名。' },
    { key: 'allowAlways', type: 'stringList', label: '永不熔断（始终放行）', hint: '软阈值时仍放行的工具名；建议保留 run_code 与 send_message。' },
]);

export function apply(ctx, config = {}) {
    const cfg = {
        enabled: config.enabled !== false,
        softSteps: Number.isInteger(config.softSteps) && config.softSteps > 0 ? config.softSteps : DEFAULTS.softSteps,
        hardSteps: Number.isInteger(config.hardSteps) && config.hardSteps > 0 ? config.hardSteps : DEFAULTS.hardSteps,
        ptcSoftSteps: Number.isInteger(config.ptcSoftSteps) && config.ptcSoftSteps > 0 ? config.ptcSoftSteps : DEFAULTS.ptcSoftSteps,
        ptcHardSteps: Number.isInteger(config.ptcHardSteps) && config.ptcHardSteps > 0 ? config.ptcHardSteps : DEFAULTS.ptcHardSteps,
        hardAbortTolerance: Number.isInteger(config.hardAbortTolerance) && config.hardAbortTolerance >= 0 ? config.hardAbortTolerance : DEFAULTS.hardAbortTolerance,
        resumeAfterAbort: config.resumeAfterAbort !== false,
        progressTools: Array.isArray(config.progressTools) ? config.progressTools.map(String) : [...DEFAULTS.progressTools],
        allowAlways: Array.isArray(config.allowAlways) ? config.allowAlways.map(String) : [...DEFAULTS.allowAlways],
        noTaskMode: config.noTaskMode === 'skip' ? 'skip' : 'count',
        resetOnIdle: config.resetOnIdle !== false,
        // 提醒通道：context = developer/message 注入行；user = user/message。
        // 两者都追加在既有历史之后，前缀缓存不受影响；system 不开放（改写系统提示会破坏缓存）。
        noticeChannel: config.noticeChannel === 'user' ? 'user' : 'context',
    };

    // 文件值覆盖 patch 初始值（设置界面的写入落在这里）。
    const persisted = {};
    for (const [key, value] of Object.entries(readPersisted())) {
        const normalized = normalizeField(key, value);
        if (normalized !== undefined) {
            cfg[key] = normalized;
            persisted[key] = normalized;
        }
    }
    if (cfg.hardSteps < cfg.softSteps) cfg.hardSteps = cfg.softSteps;
    if (cfg.ptcHardSteps < cfg.ptcSoftSteps) cfg.ptcHardSteps = cfg.ptcSoftSteps;

    const states = new WeakMap();

    ctx.on('agent/pre-step', async (payload, next) => {
        const decision = await next();
        try {
            if (!cfg.enabled) return decision;
            const agent = payload?.agent;
            const state = stateFor(states, agent);
            if (state === undefined) return decision;
            const sessionId = agent?.session?.id;
            if (typeof sessionId === 'string') {
                if (state.sessionId === undefined) state.sessionId = sessionId;
                else if (sessionId !== state.sessionId) {
                    state.sessionId = sessionId;
                    state.steps = 0;
                    state.lastProgress = 0;
                    state.calls = 0;
                    state.lastProgressCall = 0;
                    state.completed = -1;
                    state.hasTaskList = false;
                    state.denied = 0;
                    state.completedKeys = new Set();
                    state.timelineDone = new Set();
                    state.ultimatumSent = false;
                    state.ptcCalls = 0;
                    state.ptcRunBlocked = false;
                    state.ptcBatchFirst = false;
                    state.hardReached = false;
                    state.hardAbortSent = false;
                    state.hardStep = 0;
                    state.loopSteps = 0;
                    state.hardRetries = 0;
                }
            }
            state.loopSteps += 1;
            if (!isPtcMode(ctx, agent)) state.steps += 1;
        } catch {
            // 计数失败绝不影响主流程。
        }
        return decision;
    });

    ctx.on('agent/status', (payload) => {
        try {
            if (!cfg.enabled || !cfg.resetOnIdle) return;
            if (payload?.status !== 'idle') return;
            const state = stateFor(states, payload?.agent);
            if (state === undefined) return;
            state.steps = 0;
            state.lastProgress = 0;
            state.calls = 0;
            state.lastProgressCall = 0;
            state.ultimatumSent = false;
            state.timelineDone = new Set();
            state.ptcCalls = 0;
            state.ptcRunBlocked = false;
            state.ptcBatchFirst = false;
            state.hardReached = false;
            state.hardAbortSent = false;
            state.hardStep = 0;
            state.loopSteps = 0;
            state.hardRetries = 0;
        } catch {
            // ignore
        }
    });

    ctx.tools.guard((exec) => {
        try {
            if (!cfg.enabled) return undefined;
            const toolName = typeof exec?.name === 'string' ? exec.name : '';
            if (toolName.length === 0) return undefined;
            const state = stateFor(states, exec?.agent);
            if (state === undefined) return undefined;

            state.calls += 1;
            if (cfg.noTaskMode === 'skip' && !state.hasTaskList) return undefined;
            // 异常保护：硬阈值后的下一步仍尝试调用工具（而不是回复收尾），判定 loops 无法停止并强制中止。
            if (state.hardReached && !state.hardAbortSent && state.loopSteps > state.hardStep) {
                state.hardRetries += 1;
                if (state.hardRetries > cfg.hardAbortTolerance) {
                    state.hardAbortSent = true;
                    const abortedAgent = exec?.agent;
                    try {
                        if (typeof abortedAgent?.cancel === 'function') {
                            abortedAgent.cancel({ kind: 'hook', reason: 'exploration-guard: hard threshold reached and the loop kept calling tools' }, { keepInbox: true });
                        }
                    } catch {
                        // 中止失败不影响其余流程。
                    }
                    if (cfg.resumeAfterAbort && abortedAgent !== undefined && abortedAgent !== null) {
                        try {
                            const resumeMessage = {
                                id: crypto.randomUUID(),
                                role: 'user',
                                content: [{ type: 'text', text: MESSAGES.abortResume }],
                                source: { kind: 'user' },
                            };
                            if (typeof abortedAgent.followup === 'function') abortedAgent.followup(resumeMessage);
                            else if (typeof abortedAgent.inject === 'function') abortedAgent.inject(resumeMessage);
                        } catch {
                            // 续跑唤醒失败不影响主流程。
                        }
                    }
                }
            }
            const ptcMode = isPtcMode(ctx, exec?.agent);
            const nested = exec?.parent !== undefined;
            const subagent = isSubagentAgent(exec?.agent);

            if (ptcMode) {
                if (!nested && toolName === 'run_code') {
                    state.ptcCalls += 1;
                    state.ptcRunBlocked = false;
                    const ptcValues = {
                        steps: state.ptcCalls,
                        calls: state.ptcCalls,
                        soft: cfg.ptcSoftSteps,
                        hard: cfg.ptcHardSteps,
                        done: Math.max(0, state.completed),
                    };
                    if (!subagent && state.ptcCalls >= cfg.ptcHardSteps) {
                        if (!state.hardReached) {
                            state.hardReached = true;
                            state.hardStep = state.loopSteps;
                            state.hardRetries = 0;
                        }
                        state.denied += 1;
                        return render(MESSAGES.hardBlockPtc, ptcValues);
                    }
                    const overSoft = state.ptcCalls >= cfg.ptcSoftSteps;
                    if (overSoft && !cfg.allowAlways.includes('run_code')) {
                        state.denied += 1;
                        return render(MESSAGES.softBlockPtc, { ...ptcValues, unlock: unlockHint(ctx, exec?.agent, cfg) });
                    }
                    // 一次 run_code 内统一裁决：被拦截工具全部失败或全部执行；allowAlways 永不拦截。
                    state.ptcRunBlocked = overSoft;
                    state.ptcBatchFirst = true;
                    return undefined;
                }
                const firstInBatch = state.ptcBatchFirst;
                state.ptcBatchFirst = false;
                const advanced = isProgress(state, toolName, exec?.arguments, cfg);
                if (state.ptcRunBlocked && !cfg.allowAlways.includes(toolName) && !advanced) {
                    state.denied += 1;
                    return render(MESSAGES.softBlockPtc, {
                        steps: state.ptcCalls,
                        calls: state.ptcCalls,
                        soft: cfg.ptcSoftSteps,
                        hard: cfg.ptcHardSteps,
                        done: Math.max(0, state.completed),
                        unlock: unlockHint(ctx, exec?.agent, cfg),
                    });
                }
                if (advanced) {
                    // 只有批量首项是进度工具时才立即解锁本段；中途解锁不改变本段裁决。
                    if (firstInBatch) state.ptcRunBlocked = false;
                    state.lastProgress = state.steps;
                    state.lastProgressCall = state.calls;
                    state.ptcCalls = 0;
                    state.ultimatumSent = false;
                    state.hardReached = false;
                    state.hardStep = 0;
                    state.hardRetries = 0;
                }
                return undefined;
            }

            // 计数按 **步**：一段程序算一步，程序内多少次嵌套调用都不推进熔断（Owner 2026-10-31）。
            const since = state.steps - state.lastProgress;
            const values = {
                steps: since,
                soft: cfg.softSteps,
                hard: cfg.hardSteps,
                done: Math.max(0, state.completed),
            };

            // 硬阈值只对父模型停用全部工具；子模型不受硬阈值影响，仍保留通信与停止通道。
            if (!subagent && since >= cfg.hardSteps) {
                if (!state.hardReached) {
                    state.hardReached = true;
                    state.hardStep = state.loopSteps;
                    state.hardRetries = 0;
                }
                state.denied += 1;
                return render(MESSAGES.hardBlock, values);
            }
            if (isProgress(state, toolName, exec?.arguments, cfg)) {
                state.lastProgress = state.steps;
                state.lastProgressCall = state.calls;
                state.ultimatumSent = false;
                state.hardReached = false;
                state.hardStep = 0;
                state.hardRetries = 0;
                return undefined;
            }
            if (since < cfg.softSteps) return undefined;
            if (cfg.allowAlways.includes(toolName)) return undefined;
            state.denied += 1;
            return render(MESSAGES.softBlock, { ...values, unlock: unlockHint(ctx, exec?.agent, cfg) });
        } catch {
            return undefined;
        }
    });

    // 最后通牒：到达软阈值的前一步开头注入，不追加在工具输出末尾。
    // 写入时机是硬约束：必须是 agent/request——agent loop 在 step() 内触发，此刻 step/start 已落盘，
    // turn/step 坐标由 payload 给出。写在 agent/pre-step 或 post-execute 都排在 step/start 之前，
    // 运行时不校验、当场无感，重启加载历史时报「developer/message does not match an open turn and step」。
    ctx.on('agent/request', (payload, next) => {
        try {
            if (cfg.enabled) {
                const agent = payload?.agent;
                const reqState = stateFor(states, agent);
                if (reqState !== undefined && !reqState.ultimatumSent) {
                    if (cfg.noTaskMode === 'skip' && !reqState.hasTaskList) return next();
                    if (isPtcMode(ctx, agent)) {
                        const nextCall = reqState.ptcCalls + 1;
                        if (nextCall >= cfg.ptcSoftSteps - 1 && nextCall < cfg.ptcSoftSteps) {
                            const values = {
                                calls: reqState.ptcCalls,
                                soft: cfg.ptcSoftSteps,
                                hard: cfg.ptcHardSteps,
                                done: Math.max(0, reqState.completed),
                            };
                            if (emitNotice(agent, payload?.turn, payload?.step, render(MESSAGES.ultimatumPtc, values), cfg.noticeChannel)) {
                                reqState.ultimatumSent = true;
                            }
                        }
                    } else {
                        const since = reqState.steps - reqState.lastProgress;
                        if (since >= cfg.softSteps - 1) {
                            const values = {
                                steps: since,
                                soft: cfg.softSteps,
                                hard: cfg.hardSteps,
                                done: Math.max(0, reqState.completed),
                            };
                            if (emitNotice(agent, payload?.turn, payload?.step, render(MESSAGES.ultimatum, values), cfg.noticeChannel)) {
                                reqState.ultimatumSent = true;
                            }
                        }
                    }
                }
            }
        } catch {
            // 提醒失败绝不影响 agent 流程。
        }
        return next();
    });

    // read shaping：只改 write/read 的结果形状，不改任何任务计数。
    // 设置界面后端：GET 读当前值；POST 局部更新并落盘，即时生效。
    ctx.effect(() => {
        const handler = async (req, res) => {
            try {
                const url = String(req.url ?? '').split('?')[0].replace(/\/+$/, '');
                if (req.method === 'GET' && url.endsWith('/api/config')) {
                    sendJson(res, 200, { ok: true, config: snapshot(cfg), defaults: { ...DEFAULTS }, file: CONFIG_LOCATION });
                    return;
                }
                if (req.method === 'POST' && url.endsWith('/api/config')) {
                    let body = {};
                    try {
                        const chunks = [];
                        for await (const chunk of req) chunks.push(chunk);
                        const raw = Buffer.concat(chunks).toString('utf8');
                        if (raw.length > 0) body = JSON.parse(raw);
                    } catch {
                        body = {};
                    }
                    const applied = {};
                    for (const [key, value] of Object.entries(body ?? {})) {
                        const normalized = normalizeField(key, value);
                        if (normalized !== undefined) {
                            cfg[key] = normalized;
                            persisted[key] = normalized;
                            applied[key] = normalized;
                        }
                    }
                    if (cfg.hardSteps < cfg.softSteps) {
                        cfg.hardSteps = cfg.softSteps;
                        persisted.hardSteps = cfg.hardSteps;
                        applied.hardSteps = cfg.hardSteps;
                    }
                    if (cfg.ptcHardSteps < cfg.ptcSoftSteps) {
                        cfg.ptcHardSteps = cfg.ptcSoftSteps;
                        persisted.ptcHardSteps = cfg.ptcHardSteps;
                        applied.ptcHardSteps = cfg.ptcHardSteps;
                    }
                    writePersisted(persisted);
                    sendJson(res, 200, { ok: true, applied, config: snapshot(cfg), file: CONFIG_LOCATION });
                    return;
                }
                sendJson(res, 404, { ok: false, error: 'unknown exploration-guard endpoint' });
            } catch (error) {
                // 不回显异常正文：fs 错误里常带绝对路径。详情只进宿主日志。
                console.warn('[exploration-guard] settings API failed:', error);
                sendJson(res, 500, { ok: false, error: 'settings request failed' });
            }
        };
        overlayStored('exploration-guard', SETTINGS_FIELDS, cfg);
        return ctx.webServer.register({ kind: 'prefix', auth: 'required', path: '/exploration-guard', handler });
    }, 'exploration-guard: settings API');

    ctx.effect(() => ctx.webServer.register({ kind: 'exact', auth: 'required', path: '/api/exploration-guard/config', handler: (req, res) => handleSettings('exploration-guard', SETTINGS_FIELDS, cfg, req, res) }), 'exploration-guard: settings');
}

function snapshot(cfg) {
    return {
        enabled: cfg.enabled,
        softSteps: cfg.softSteps,
        hardSteps: cfg.hardSteps,
        ptcSoftSteps: cfg.ptcSoftSteps,
        ptcHardSteps: cfg.ptcHardSteps,
        hardAbortTolerance: cfg.hardAbortTolerance,
        resumeAfterAbort: cfg.resumeAfterAbort !== false,
        noTaskMode: cfg.noTaskMode,
        resetOnIdle: cfg.resetOnIdle,
    };
}

function sendJson(res, status, payload) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(payload));
}

function stateFor(states, agent) {
    if (agent === undefined || agent === null) return undefined;
    let state = states.get(agent);
    if (state === undefined) {
        state = {
            sessionId: undefined, steps: 0, lastProgress: 0, calls: 0, lastProgressCall: 0, completed: -1,
            completedKeys: new Set(), timelineDone: new Set(), hasTaskList: false, denied: 0, edits: new Map(), ultimatumSent: false,
            ptcCalls: 0, ptcRunBlocked: false, ptcBatchFirst: false, hardReached: false, hardAbortSent: false,
            hardStep: 0, loopSteps: 0, hardRetries: 0,
        };
        states.set(agent, state);
    }
    return state;
}

/** 注入内容本体：role=developer 是会话里的 inject 行，不是 Owner 的发言。 */
function developerNotice(text) {
    return {
        role: 'developer',
        id: crypto.randomUUID(),
        content: [{ type: 'text', text }],
        source: { kind: 'cordis-host-runner' },
    };
}

/**
 * 把一条提示写进当前已打开的 step。坐标未知或非法就不写（宁可这一步不提醒，也不伪造 turn/step
 * 制造格式违规）；写入失败同样返回 false，由调用方保留告警重试。
 */
/** 用户消息通道：role=user，source.kind 标明来自插件，不冒充 Owner。 */
function userNotice(text) {
    return {
        role: 'user',
        id: crypto.randomUUID(),
        content: [{ type: 'text', text }],
        source: { kind: 'exploration-guard', form: 'notice' },
    };
}

/**
 * 注入一条提醒。通道由 cfg.noticeChannel 决定：context 写 developer/message，user 写 user/message。
 * 两者都是追加在先有历史之后，前缀缓存不受影响；system 通道会改写系统提示、破坏缓存，故不提供。
 */
function emitNotice(agent, turn, step, text, channel = 'context') {
    const session = agent?.session;
    if (!session || typeof session.append !== 'function') return false;
    if (!Number.isInteger(turn) || !Number.isInteger(step) || turn < 1 || step < 1) return false;
    try {
        if (channel === 'user') {
            // user/message 的 data 就是消息本体（该事件无 turn/step 字段）。
            session.append('user/message', userNotice(text), { surfaceOp: 'append' });
        } else {
            session.append('developer/message', {
                turn,
                step,
                message: developerNotice(text),
            }, { surfaceOp: 'append' });
        }
        return true;
    } catch {
        return false;
    }
}

function completedCount(todos) {
    if (!Array.isArray(todos)) return undefined;
    let completed = 0;
    for (const item of todos) {
        if (item && typeof item === 'object' && item.status === 'completed') completed += 1;
    }
    return completed;
}

/** 子代理判定：会话头 origin=subagent 或 delegationDepth>0。 */
function isSubagentAgent(agent) {
    const header = agent?.session?.header;
    if (!header || typeof header !== 'object') return false;
    if (header.origin === 'subagent') return true;
    const depth = Number(header.delegationDepth);
    return Number.isFinite(depth) && depth > 0;
}

/** PTC 模式判定：该 agent 的根工具注册表只声明 run_code 入口。 */
function isPtcMode(ctx, agent) {
    try {
        if (typeof ctx?.tools?.getAll !== 'function') return false;
        const entries = ctx.tools.getAll(agent);
        if (!Array.isArray(entries) || entries.length === 0) return false;
        return entries.every((entry) => (typeof entry === 'string' ? entry : entry?.name) === 'run_code');
    } catch {
        return false;
    }
}

/** 已完成项的身份集：重写清单会删掉旧完成项，只比计数会永远"没进展"。 */
function completedKeys(todos) {
    const keys = [];
    if (!Array.isArray(todos)) return keys;
    todos.forEach((item, index) => {
        if (!item || typeof item !== 'object' || item.status !== 'completed') return;
        const label = typeof item.content === 'string' && item.content.length > 0
            ? item.content
            : typeof item.text === 'string' && item.text.length > 0 ? item.text : '#' + String(index);
        keys.push(label);
    });
    return keys;
}

/** @returns {boolean} whether this call actually advanced a task node. */
function isProgress(state, toolName, args, config) {
    if (!config.progressTools.includes(toolName)) return false;
    try {
        if (toolName === 'todo_write') {
            const completed = completedCount(args?.todos);
            if (completed === undefined) return false;
            state.hasTaskList = true;
            const keys = completedKeys(args?.todos);
            // 只比计数会被"重写清单时删掉旧完成项"骗死：比较**新增的完成项身份**。
            const first = state.completed < 0;
            const advanced = first || keys.some((key) => !state.completedKeys.has(key));
            state.completed = completed;
            state.completedKeys = new Set(keys);
            return advanced;
        }
        if (toolName === 'timeline_tree') {
            const action = String(args?.action ?? '');
            if (action === 'start') {
                state.hasTaskList = true;
                return true;
            }
            if (action === 'select') state.hasTaskList = true;
            return false;
        }
        if (toolName === 'timeline_tasks') {
            const tasks = Array.isArray(args?.tasks) ? args.tasks : [];
            if (tasks.length === 0) return false;
            state.hasTaskList = true;
            if (!(state.timelineDone instanceof Set)) state.timelineDone = new Set();
            let advanced = false;
            for (const task of tasks) {
                if (!task || typeof task !== 'object' || typeof task.id !== 'string' || task.id.length === 0) continue;
                const done = Array.isArray(task.done) && task.done.length >= 2 && Number(task.done[1]) > 0 && Number(task.done[0]) >= Number(task.done[1]);
                const finished = task.status === 'done' || (task.status === undefined && done);
                if (finished && !state.timelineDone.has(task.id)) {
                    state.timelineDone.add(task.id);
                    advanced = true;
                }
                if (task.status !== undefined && task.status !== 'done') state.timelineDone.delete(task.id);
            }
            return advanced;
        }
        if (toolName === 'timeline_reply') {
            return typeof args?.id === 'string' && args.id.length > 0 && typeof args?.text === 'string' && args.text.length > 0;
        }
        if (toolName === 'create_goal') return true;
        if (toolName === 'update_goal') {
            const action = String(args?.action ?? '');
            return action === 'complete' || action === 'blocked';
        }
        // A user-declared progress tool without built-in semantics refreshes on every call.
        return true;
    } catch {
        return false;
    }
}

const PROGRESS_ACTIONS = Object.freeze({
    todo_write: 'mark a genuinely finished item completed with todo_write',
    update_goal: 'set update_goal complete or blocked',
    create_goal: 'create a goal with create_goal',
    timeline_tasks: 'mark a finished timeline task done with timeline_tasks',
    timeline_tree: 'start a timeline tree with timeline_tree(action="start")',
    timeline_reply: 'reply to a resolved discussion with timeline_reply',
});

/** Tools declared to this agent that can actually unlock a soft block, in declaration order. */
function declaredProgressTools(ctx, agent, config) {
    if (typeof ctx?.tools?.getAll !== 'function') return config.progressTools.slice(0, 3);
    let declared = [];
    try {
        const entries = ctx.tools.getAll(agent);
        if (Array.isArray(entries)) {
            declared = entries.map((entry) => (typeof entry === 'string' ? entry : entry?.name)).filter((name) => typeof name === 'string' && name.length > 0);
        }
    } catch {
        declared = [];
    }
    const matched = declared.filter((name) => config.progressTools.includes(name));
    if (matched.length > 0) return matched.slice(0, 3);
    // PTC root declares only run_code; nested progress tools are still callable inside the program.
    if (declared.length > 0 && declared.every((name) => name === 'run_code')) return config.progressTools.slice(0, 3);
    return [];
}

/** Model-facing unlock instruction built only from declared, actually available progress tools. */
function unlockHint(ctx, agent, config) {
    const names = declaredProgressTools(ctx, agent, config);
    if (names.length === 0) return 'no declared progress tool is available — stop the loop and report to the Owner';
    return names.map((name) => PROGRESS_ACTIONS[name] ?? `call ${name} to refresh progress`).join('; ');
}

export { isProgress, completedCount, completedKeys, declaredProgressTools, unlockHint, DEFAULTS };
