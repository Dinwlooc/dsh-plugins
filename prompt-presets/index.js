// dsh-prompt-presets — 宿主半边：内置指令集 + 模板库读写 + 注册表预设，纯 GUI，不注册模型面工具。
//
// 三份数据：
//   1. 内置指令（BUILTINS）：固定四条，Owner 2026-12-03 定稿，不可由配置增删；
//   2. 用户模板：$DSH_HOME/prompt-presets/templates.json，可手工编辑或由 GUI 写入；
//   3. 注册表预设：任务类型来自 .dsh/meta/tasktypes.json，席位来自 .dsh/meta/seats/*/seat.json。
// 模板只承载文字，不写预算；预算走同一条的拨款控件与 budget-watch 路由。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 工作区根：插件正文里的相对路径不能按 process.cwd() 解析——宿主的 cwd 不是工作区。
 * 优先 config.workspaceRoot，其次从本模块所在目录向上找 .dsh（link 安装时本模块就在工作区内）。
 */
function workspaceRoot(config) {
    const configured = typeof config?.workspaceRoot === 'string' ? config.workspaceRoot.trim() : '';
    if (configured !== '') return path.resolve(configured);
    let dir = path.dirname(fileURLToPath(import.meta.url));
    for (let depth = 0; depth < 6; depth += 1) {
        try {
            if (fs.statSync(path.join(dir, '.dsh')).isDirectory()) return dir;
        } catch { /* 继续上溯 */ }
        const parent = path.dirname(dir);
        if (parent === dir) break;
        dir = parent;
    }
    return process.cwd();
}

/** 相对路径按工作区根解析；绝对路径原样使用（夹具用绝对路径注入临时注册表）。 */
function resolveInRoot(root, value, fallback) {
    const raw = typeof value === 'string' && value !== '' ? value : fallback;
    return path.isAbsolute(raw) ? raw : path.resolve(root, raw);
}

/**
 * 客户端前台所在工作区：路由按会话解析；`workingDirectory.get(session)` 先、`session.header.cwd` 后。
 * 带了会话却解析不到工作区时返回空串（调用方据此不给候选），只有完全没带会话才回落插件自身工作区。
 */
function lookupSession(ctx, sessionId) {
    try {
        const store = ctx?.get ? ctx.get('sessions') : undefined;
        if (!store) return undefined;
        if (typeof store.get === 'function') {
            const found = store.get(sessionId);
            if (found !== undefined && found !== null) return found;
        }
        if (typeof store.list === 'function') {
            const listed = store.list();
            if (Array.isArray(listed)) {
                const hit = listed.find((entry) => entry && (entry.id === sessionId || entry?.header?.id === sessionId));
                if (hit !== undefined) return hit;
            }
        }
    } catch { /* 服务缺席或抛错：按找不到处理 */ }
    return undefined;
}

function sessionDir(ctx, session) {
    try {
        const wd = ctx?.get ? ctx.get('workingDirectory') : undefined;
        const dir = wd && typeof wd.get === 'function' ? wd.get(session) : undefined;
        if (typeof dir === 'string' && dir !== '') return path.resolve(dir);
    } catch { /* 服务缺席：看会话头 */ }
    try {
        const cwd = session?.header?.cwd;
        if (typeof cwd === 'string' && cwd !== '') return path.resolve(cwd);
    } catch { /* 会话头缺席：无从解析 */ }
    return '';
}

function clientWorkspace(ctx, config, sessionId) {
    if (typeof sessionId === 'string' && sessionId !== '') {
        const session = lookupSession(ctx, sessionId);
        if (session === undefined) return '';
        return sessionDir(ctx, session);
    }
    return workspaceRoot(config);
}


export const name = 'prompt-presets';
export const inject = ['webServer'];

export const TEMPLATES_ROUTE = '/api/prompt-presets/templates';
export const PRESETS_ROUTE = '/api/prompt-presets/presets';

const DEFAULTS = Object.freeze({
    enabled: true,
    templates: [],
    storeFile: '',
    taskTypeRegistry: '.dsh/meta/tasktypes.json',
    seatRegistry: '.dsh/meta/seats',
});

/**
 * 内置指令（Owner 2026-12-03）：只有这四条。
 * mode = lead：插到草稿第一行（任务类型在最前，便于模型先定类型）；
 * mode = append：有草稿时另起一行追加，不覆盖手写原文。
 * preset 指明该条由哪个注册表提供候选，prefix/suffix 是候选拼接位置。
 */
export const BUILTINS = Object.freeze([
    { id: 'task-type', title: '任务', mode: 'lead', preset: 'taskType', prefix: '', suffix: '任务：', body: '任务：' },
    { id: 'per-protocol-continue', title: '按规程继续', mode: 'append', preset: null, prefix: '', suffix: '', body: '按规程继续' },
    { id: 'per-protocol-wrapup', title: '按规程收尾', mode: 'append', preset: null, prefix: '', suffix: '', body: '按规程收尾' },
    { id: 'dispatch-subagent', title: '调度子模型', mode: 'append', preset: 'seat', prefix: '按规程调度子模型-', suffix: '', body: '按规程调度子模型-' },
]);

function storeFileFor(config) {
    const configured = typeof config?.storeFile === 'string' ? config.storeFile.trim() : '';
    if (configured !== '') return configured;
    const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
    return path.join(home, 'prompt-presets', 'templates.json');
}

function normalizeTemplate(value) {
    if (!value || typeof value !== 'object') return null;
    const id = typeof value.id === 'string' ? value.id.trim() : '';
    const body = typeof value.body === 'string' ? value.body : '';
    if (id === '' || body === '') return null;
    const title = typeof value.title === 'string' ? value.title.trim() : '';
    return {
        id: id.slice(0, 80),
        title: (title === '' ? id : title).slice(0, 120),
        body: body.slice(0, 20000),
        mode: value.mode === 'lead' ? 'lead' : 'append',
        preset: null,
        prefix: '',
        suffix: '',
        builtin: false,
    };
}

function readStored(file) {
    try {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
        return Array.isArray(raw?.templates) ? raw.templates : [];
    } catch {
        return [];
    }
}

function writeStored(file, templates) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ templates }, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, file);
}

/** 内置在前、用户在后；同 id 由用户覆盖。 */
function listTemplates(config) {
    const builtin = BUILTINS.map((item) => ({ ...item, builtin: true }));
    const stored = readStored(storeFileFor(config)).map(normalizeTemplate).filter(Boolean);
    const order = [];
    const byId = new Map();
    for (const item of [...builtin, ...stored]) {
        if (!byId.has(item.id)) order.push(item.id);
        byId.set(item.id, item);
    }
    return { templates: order.map((id) => byId.get(id)), builtinCount: builtin.length, storedCount: stored.length };
}

/** 任务类型注册表：{version, active:[...], removed:[...]}；缺失即无候选。 */
function readTaskTypes(config, root) {
    const file = resolveInRoot(root, config?.taskTypeRegistry, DEFAULTS.taskTypeRegistry);
    try {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
        return Array.isArray(raw?.active) ? raw.active.filter((v) => typeof v === 'string' && v !== '') : [];
    } catch {
        return [];
    }
}

/** 席位注册表：.dsh/meta/seats/<id>/seat.json；读不到即无候选。 */
function readSeats(config, root) {
    const dir = resolveInRoot(root, config?.seatRegistry, DEFAULTS.seatRegistry);
    let names = [];
    try { names = fs.readdirSync(dir); } catch { return []; }
    const seats = [];
    for (const entry of names.sort()) {
        try {
            const raw = JSON.parse(fs.readFileSync(path.join(dir, entry, 'seat.json'), 'utf8'));
            const id = typeof raw?.id === 'string' && raw.id !== '' ? raw.id : entry;
            seats.push({
                id,
                role: typeof raw?.role === 'string' ? raw.role : '',
                description: typeof raw?.description === 'string' ? raw.description.slice(0, 200) : '',
            });
        } catch {
            // 缺 seat.json 的目录不算席位。
        }
    }
    return seats;
}

function readJson(req) {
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
            if (text === '') return resolve({});
            try { resolve(JSON.parse(text)); } catch { reject(new Error('invalid JSON body')); }
        });
        req.on('error', reject);
    });
}

function send(res, status, body) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
}

function createTemplatesHandler(config) {
    return async (req, res) => {
        try {
            if (req.method === 'GET') return send(res, 200, { ok: true, ...listTemplates(config) });
            if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'method not allowed' });
            const body = await readJson(req);
            if (!Array.isArray(body?.templates)) return send(res, 400, { ok: false, error: 'body needs a templates array' });
            const normalized = body.templates.map(normalizeTemplate).filter(Boolean);
            if (normalized.length !== body.templates.length) {
                return send(res, 400, { ok: false, error: 'every template needs a non-empty id and body' });
            }
            writeStored(storeFileFor(config), normalized);
            return send(res, 200, { ok: true, ...listTemplates(config) });
        } catch (error) {
            return send(res, 500, { ok: false, error: String(error && error.message ? error.message : error) });
        }
    };
}

/**
 * 只读预设：任务类型 + 席位，按请求携带的会话解析其前台工作区；
 * 两者都读不到时 metaTools 为 false，客户端就不给下拉。`workspace` 只作诊断字段。
 */
function createPresetsHandler(ctx, config) {
    return (req, res) => {
        if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'method not allowed' });
        const sessionId = sessionFromUrl(req.url);
        const root = clientWorkspace(ctx, config, sessionId);
        // 携带了会话却解析不到工作区时宁可不给候选，也不拿插件自身工作区的类型冒充前台工作区。
        const taskTypes = root === '' ? [] : readTaskTypes(config, root);
        const seats = root === '' ? [] : readSeats(config, root);
        const body = { ok: true, taskTypes, seats, workspace: root === '' ? null : root, metaTools: taskTypes.length > 0 || seats.length > 0 };
        if (new URLSearchParams(String(req.url || '').split('?')[1] || '').get('debug') === '1') {
            body.debug = workspaceDiagnostics(ctx, sessionId);
        }
        return send(res, 200, body);
    };
}

/** 诊断用：解析链每一步答了什么，只在 `?debug=1` 时回给调用方。 */
function workspaceDiagnostics(ctx, sessionId) {
    const out = { sessionId, hasSessionsService: false, sessionFound: false, sessionKeys: [], hasWorkingDirectory: false, serviceDir: null, headerCwd: null };
    let session;
    try {
        const store = ctx?.get ? ctx.get('sessions') : undefined;
        out.hasSessionsService = store !== undefined && store !== null && typeof store.get === 'function';
        try { out.storeMethods = Object.getOwnPropertyNames(Object.getPrototypeOf(store) || {}).slice(0, 30); } catch { /* ignore */ }
        try { out.storeOwnKeys = Object.keys(store || {}).slice(0, 20); } catch { /* ignore */ }
        if (out.hasSessionsService && sessionId !== '') session = store.get(sessionId);
    } catch (error) { out.sessionsError = String(error && error.message ? error.message : error); }
    out.sessionFound = session !== undefined && session !== null;
    if (out.sessionFound) {
        try { out.sessionKeys = Object.keys(session).slice(0, 12); } catch { /* ignore */ }
        try { out.headerCwd = session?.header?.cwd ?? null; } catch { /* ignore */ }
        try {
            const wd = ctx?.get ? ctx.get('workingDirectory') : undefined;
            out.hasWorkingDirectory = wd !== undefined && wd !== null && typeof wd.get === 'function';
            if (out.hasWorkingDirectory) out.serviceDir = wd.get(session) ?? null;
        } catch (error) { out.workingDirectoryError = String(error && error.message ? error.message : error); }
    }
    return out;
}

/** 请求查询串里的会话 id；缺省返回空串，由调用方回落。 */
function sessionFromUrl(url) {
    try {
        const raw = typeof url === 'string' ? url : '';
        const at = raw.indexOf('?');
        if (at < 0) return '';
        const value = new URLSearchParams(raw.slice(at + 1)).get('session');
        return typeof value === 'string' ? value.trim().slice(0, 200) : '';
    } catch { return ''; }
}

export function apply(ctx, rawConfig) {
    const config = { ...DEFAULTS, ...(rawConfig && typeof rawConfig === 'object' ? rawConfig : {}) };
    if (config.enabled === false) return;
    if (typeof ctx.webServer?.register !== 'function' || typeof ctx.effect !== 'function') return;
    ctx.effect(() => ctx.webServer.register({ kind: 'exact', auth: 'required', path: TEMPLATES_ROUTE, handler: createTemplatesHandler(config) }));
    ctx.effect(() => ctx.webServer.register({ kind: 'exact', auth: 'required', path: PRESETS_ROUTE, handler: createPresetsHandler(ctx, config) }));
}
