// dsh-prompt-presets 宿主夹具：假 ctx + 临时 DSH_HOME / 注册表，不安装、不联网。
// 运行：node test/run.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-home-'));
process.env.DSH_HOME = HOME;
const { apply, TEMPLATES_ROUTE, PRESETS_ROUTE } = await import('../index.js');

const results = [];
function check(name, ok, detail = '') {
    results.push({ name, ok, detail });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  :: ' + detail : ''}`);
}

function makeEnv(config = {}, services = {}) {
    const routes = [];
    const ctx = {
        webServer: { register(route) { routes.push(route); return () => {}; } },
        effect: (fn) => fn(),
        get: (name) => services[name],
    };
    apply(ctx, config);
    return { routes };
}

function call(routes, routePath, method, body, query = '') {
    const route = routes.find((r) => r.path === routePath);
    if (route === undefined) throw new Error('route not registered: ' + routePath);
    return new Promise((resolve, reject) => {
        const req = new EventEmitter();
        req.method = method;
        req.url = routePath + query;
        req.destroy = () => {};
        const res = {
            status: 0,
            writeHead(status) { this.status = status; },
            end(text) { resolve({ status: this.status, body: JSON.parse(text === '' ? '{}' : text) }); },
        };
        Promise.resolve(route.handler(req, res)).catch(reject);
        if (body !== undefined) req.emit('data', Buffer.from(JSON.stringify(body)));
        req.emit('end');
    });
}

// 1) 内置指令只有四条，且不来自配置（Owner 2026-12-03）
{
    const { routes } = makeEnv({ templates: [{ id: 'ignored', body: 'from-config' }] });
    const res = await call(routes, TEMPLATES_ROUTE, 'GET');
    const ids = res.body.templates.map((t) => t.id);
    check('exactly four builtins', res.body.builtinCount === 4, JSON.stringify(ids));
    check('builtin ids are the agreed set',
        ids.slice(0, 4).join(',') === 'task-type,per-protocol-continue,per-protocol-wrapup,dispatch-subagent', ids.join(','));
    check('config templates are not a builtin source', !ids.includes('ignored'), ids.join(','));
    const taskType = res.body.templates.find((t) => t.id === 'task-type');
    check('task-type chip leads the draft', taskType.mode === 'lead' && taskType.preset === 'taskType' && taskType.suffix === '任务：', JSON.stringify(taskType));
    const dispatch = res.body.templates.find((t) => t.id === 'dispatch-subagent');
    check('dispatch chip appends a seat preset', dispatch.mode === 'append' && dispatch.preset === 'seat' && dispatch.prefix === '按规程调度子模型-', JSON.stringify(dispatch));
    check('no budget wording in builtins', !/预算|budget/i.test(JSON.stringify(res.body.templates)), '');
}

// 2) 用户模板落盘到 DSH_HOME，可与内置并存并覆盖同 id
{
    const { routes } = makeEnv();
    const posted = await call(routes, TEMPLATES_ROUTE, 'POST', { templates: [{ id: 'mine', title: '我的', body: '原文' }] });
    check('user template accepted', posted.status === 200 && posted.body.ok === true, JSON.stringify(posted.body.templates?.map((t) => t.id)));
    check('user template appends by default', posted.body.templates.find((t) => t.id === 'mine').mode === 'append');
    const file = path.join(HOME, 'prompt-presets', 'templates.json');
    check('stored under DSH_HOME', fs.existsSync(file), file);
    const overridden = await call(routes, TEMPLATES_ROUTE, 'POST', { templates: [{ id: 'per-protocol-wrapup', body: '按规程收尾（自定义）' }] });
    const wrap = overridden.body.templates.find((t) => t.id === 'per-protocol-wrapup');
    check('user id overrides the builtin', wrap.body === '按规程收尾（自定义）' && wrap.builtin === false, JSON.stringify(wrap));
}

// 3) 非法输入被拒
{
    const { routes } = makeEnv();
    check('empty id refused', (await call(routes, TEMPLATES_ROUTE, 'POST', { templates: [{ id: '', body: 'x' }] })).status === 400);
    check('non-array refused', (await call(routes, TEMPLATES_ROUTE, 'POST', { templates: 'nope' })).status === 400);
    check('unknown method refused', (await call(routes, TEMPLATES_ROUTE, 'PUT')).status === 405);
    check('enabled:false registers nothing', makeEnv({ enabled: false }).routes.length === 0);
}

// 4) 预设来自注册表；两边都读不到时 metaTools=false
{
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-reg-'));
    fs.writeFileSync(path.join(dir, 'tasktypes.json'), JSON.stringify({ version: 1, active: ['plugin', 'chore'], removed: [] }), 'utf8');
    fs.mkdirSync(path.join(dir, 'seats', 'worker'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'seats', 'worker', 'seat.json'), JSON.stringify({ id: 'worker', role: 'worker', description: '整片开发' }), 'utf8');
    const { routes } = makeEnv({ taskTypeRegistry: path.join(dir, 'tasktypes.json'), seatRegistry: path.join(dir, 'seats') });
    const res = await call(routes, PRESETS_ROUTE, 'GET');
    check('task types read from registry', JSON.stringify(res.body.taskTypes) === '["plugin","chore"]', JSON.stringify(res.body.taskTypes));
    check('seats read from registry', res.body.seats.length === 1 && res.body.seats[0].id === 'worker', JSON.stringify(res.body.seats));
    check('metaTools true when registries exist', res.body.metaTools === true);

    const missing = makeEnv({ taskTypeRegistry: path.join(dir, 'nope.json'), seatRegistry: path.join(dir, 'nope') });
    const empty = await call(missing.routes, PRESETS_ROUTE, 'GET');
    check('metaTools false without registries', empty.body.metaTools === false && empty.body.taskTypes.length === 0);
}

// 5) 预设按客户端会话的前台工作区读取（跨工作区），无会话时回落插件自身工作区
{
    function seed(root, types) {
        fs.mkdirSync(path.join(root, '.dsh', 'meta', 'seats', 'worker'), { recursive: true });
        fs.writeFileSync(path.join(root, '.dsh', 'meta', 'tasktypes.json'),
            JSON.stringify({ version: 1, active: types, removed: [] }), 'utf8');
        fs.writeFileSync(path.join(root, '.dsh', 'meta', 'seats', 'worker', 'seat.json'),
            JSON.stringify({ id: 'worker', role: 'worker', description: root }), 'utf8');
        return root;
    }
    const front = seed(fs.mkdtempSync(path.join(os.tmpdir(), 'pp-front-')), ['front-ws']);
    const other = seed(fs.mkdtempSync(path.join(os.tmpdir(), 'pp-other-')), ['other-ws']);
    const services = {
        sessions: { get: (id) => (id === 's-front' ? { header: { cwd: front } } : undefined) },
        // 服务优先于会话头：两者皆可答时判据只认服务。
        workingDirectory: { get: (session) => (session?.header?.cwd === front ? front : undefined) },
    };
    const { routes } = makeEnv({}, services);
    const mine = await call(routes, PRESETS_ROUTE, 'GET', undefined, '?session=s-front');
    check('task types follow the client session workspace',
        JSON.stringify(mine.body.taskTypes) === '["front-ws"]', JSON.stringify(mine.body.taskTypes));
    check('workspace echoed for diagnosis', path.resolve(mine.body.workspace) === path.resolve(front), String(mine.body.workspace));
    check('seat registry follows the same workspace',
        mine.body.seats.length === 1 && mine.body.seats[0].description === front, JSON.stringify(mine.body.seats));
    const unknown = await call(routes, PRESETS_ROUTE, 'GET', undefined, '?session=nope');
    check('unknown session yields no presets instead of another workspace',
        unknown.body.workspace === null && unknown.body.taskTypes.length === 0 && unknown.body.metaTools === false,
        JSON.stringify({ workspace: unknown.body.workspace, taskTypes: unknown.body.taskTypes }));
    const noSession = await call(routes, PRESETS_ROUTE, 'GET');
    check('no session keeps the plugin workspace fallback',
        typeof noSession.body.workspace === 'string' && noSession.body.workspace !== null,
        String(noSession.body.workspace));
    const headOnly = {
        sessions: { get: (id) => (id === 's-head' ? { header: { cwd: other } } : undefined) },
        workingDirectory: { get: () => undefined },
    };
    const viaHead = await call(makeEnv({}, headOnly).routes, PRESETS_ROUTE, 'GET', undefined, '?session=s-head');
    check('session header cwd used when the service answers nothing',
        JSON.stringify(viaHead.body.taskTypes) === '["other-ws"]', JSON.stringify(viaHead.body.taskTypes));
}

const failed = results.filter((r) => !r.ok);
console.log(`\nRESULT prompt-presets test: pass=${results.length - failed.length} fail=${failed.length}`);
process.exit(failed.length ? 1 : 0);
