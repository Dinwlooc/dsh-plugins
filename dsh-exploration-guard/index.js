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
    progressTools: Object.freeze(['todo_write', 'create_goal', 'update_goal']),
    allowAlways: Object.freeze(['todo_write', 'get_goal', 'create_goal', 'update_goal', 'ask_user_question', 'meta_route', 'meta_sign']),
    noTaskMode: 'count',
    resetOnIdle: true,
});

const CONFIG_LOCATION = '$DSH_HOME/exploration-guard/config.json';


// 传输工具：PTC 下 run_code 是唯一的模型直呼入口，否决它等于锁死整个会话
// （连 allowAlways 里的 todo_write 也进不去）。它照常计一次工作量，但永远放行；
// 受限只作用在程序内的嵌套调用上。
const TRANSPORT_TOOLS = Object.freeze(['run_code']);

// 文案集中在 messages.js：softBlock / hardBlock 管原生拦截，ptcSoftNotice / ptcHardBlock 管 PTC 档。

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
            return typeof value === 'boolean' ? value : undefined;
        case 'softSteps':
        case 'hardSteps':
            return clampInt(value, 1, 500);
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
    { key: 'allowAlways', type: 'stringList', label: '始终放行', hint: '永不熔断的工具名。' },
]);

export function apply(ctx, config = {}) {
    const cfg = {
        enabled: config.enabled !== false,
        softSteps: Number.isInteger(config.softSteps) && config.softSteps > 0 ? config.softSteps : DEFAULTS.softSteps,
        hardSteps: Number.isInteger(config.hardSteps) && config.hardSteps > 0 ? config.hardSteps : DEFAULTS.hardSteps,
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
                    state.notice = null;
                    state.softWarned = false;
                    state.noticeArmed = false;
                }
            }
            state.steps += 1;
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
            state.noticeArmed = false;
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
            if (isProgress(state, toolName, exec?.arguments, cfg)) {
                state.lastProgress = state.steps;
                state.lastProgressCall = state.calls;
                state.noticeArmed = false;
                return undefined;
            }
            if (cfg.noTaskMode === 'skip' && !state.hasTaskList) return undefined;

            // 计数按 **步**：一段程序算一步，程序内多少次嵌套调用都不推进熔断（Owner 2026-10-31）。
            const since = state.steps - state.lastProgress;
            const nested = exec?.parent !== undefined;
            const values = {
                steps: since,
                soft: cfg.softSteps,
                hard: cfg.hardSteps,
                done: Math.max(0, state.completed),
            };

            // PTC 程序内部（exec.parent 存在）：软阈值只挂"返回后告警"，绝不打断正在跑的批量程序。
            if (nested) {
                if (since >= cfg.softSteps && state.notice === null && !state.noticeArmed) { state.noticeArmed = true; state.notice = values; }
                return undefined;
            }
            // 传输工具：软阈值照开（只武装告警），硬阈值才锁；文案与原生拦截不同。
            if (TRANSPORT_TOOLS.includes(toolName)) {
                if (since >= cfg.hardSteps) {
                    state.denied += 1;
                    return render(MESSAGES.ptcHardBlock, values);
                }
                if (since >= cfg.softSteps && state.notice === null && !state.noticeArmed) { state.noticeArmed = true; state.notice = values; }
                return undefined;
            }
            if (since < cfg.softSteps) return undefined;
            if (cfg.allowAlways.includes(toolName)) return undefined;

            state.denied += 1;
            return render(since >= cfg.hardSteps ? MESSAGES.hardBlock : MESSAGES.softBlock, values);
        } catch {
            return undefined;
        }
    });

    // PTC 软阈值告警走**独立注入**，不追加在 run_code 结果末尾：
    // 跟在工具输出后面的提醒会被当成输出的尾巴一并略过，写成 developer/message 才是模型下一步
    // 请求前单独到达的一条内容（GUI 里是 inject 行，不占用户发言位）。
    // 写入时机是硬约束：必须是 agent/request——agent loop 在 step() 内触发，此刻 step/start 已落盘，
    // turn/step 坐标由 payload 给出。写在 agent/pre-step 或 post-execute 都排在 step/start 之前，
    // 运行时不校验、当场无感，重启加载历史时报「developer/message does not match an open turn and step」。
    ctx.on('agent/request', (payload, next) => {
        try {
            if (cfg.enabled) {
                const agent = payload?.agent;
                const reqState = stateFor(states, agent);
                const pending = reqState === undefined ? null : reqState.notice;
                if (pending !== null) {
                    // 会话内首次越软线：长告警一次（软加载插件提示词库）；之后每个越线节点只出一条短提醒。
                    const values = pending;
                    const template = reqState.softWarned ? MESSAGES.ptcSoftNotice : MESSAGES.ptcFirstSoftNotice;
                    // 只有真的送出去才消费：坐标不合法或写入失败，告警留到下一次请求重试。
                    if (emitNotice(agent, payload?.turn, payload?.step, render(template, values), cfg.noticeChannel)) {
                        reqState.notice = null;
                        reqState.softWarned = true;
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
        return ctx.webServer.register({ kind: 'prefix', path: '/exploration-guard', handler });
    }, 'exploration-guard: settings API');

    ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: '/api/exploration-guard/config', handler: (req, res) => handleSettings('exploration-guard', SETTINGS_FIELDS, cfg, req, res) }), 'exploration-guard: settings');
}

function snapshot(cfg) {
    return {
        enabled: cfg.enabled,
        softSteps: cfg.softSteps,
        hardSteps: cfg.hardSteps,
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
        state = { sessionId: undefined, steps: 0, lastProgress: 0, calls: 0, lastProgressCall: 0, completed: -1, completedKeys: new Set(), hasTaskList: false, denied: 0, edits: new Map(), notice: null, softWarned: false, noticeArmed: false };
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
        if (toolName === 'create_goal') return true;
        if (toolName === 'update_goal') {
            const action = String(args?.action ?? '');
            return action === 'complete' || action === 'blocked';
        }
        return false;
    } catch {
        return false;
    }
}

export { isProgress, completedCount, completedKeys, DEFAULTS };
