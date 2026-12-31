// 回归：按任务进展熔断的 8 条夹具。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// 隔离持久化：设置界面写的 config.json 会覆盖 patch 值，夹具必须在空目录里跑。
// 顺序是判据：settings.js 在模块顶层读 DSH_HOME，导入插件前必须先把隔离目录设好；
// 否则夹具读的是真实 ~/.dsh，真配置（如 softSteps=12）会把夹具的 softSteps=3 覆盖掉。
const TEST_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'eg-test-'));
process.env.DSH_HOME = TEST_HOME;
const { apply, DEFAULTS } = await import('../index.js');

function mount(config = {}, services = {}) {
    const guards = [];
    const listeners = new Map();
    const routes = [];
    const ctx = {
        tools: {
            guard: (fn) => guards.push(fn),
            getAll: (scope) => (typeof services.toolsAll === 'function' ? services.toolsAll(scope) : undefined),
        },
        on: (event, fn) => {
            if (!listeners.has(event)) listeners.set(event, []);
            listeners.get(event).push(fn);
        },
        effect: (fn) => fn(),
        get: (name) => services[name],
        webServer: { register: (route) => { routes.push(route); return () => {}; } },
    };
    apply(ctx, config);
    assert.equal(guards.length, 1, 'exactly one guard');
    // 锚定：设置端点的存在与行为（settings.js 契约）；路由条数是实现形状，新增端点不算需求变化。
    const settingsRoute = routes.find((r) => r.path === '/exploration-guard');
    assert.ok(settingsRoute, 'settings route registered at /exploration-guard');
    assert.equal(settingsRoute.auth, 'required', 'settings route requires host authentication');
    assert.ok(routes.every((r) => r.auth === 'required'), 'every route requires host authentication');
    const step = async (agent) => {
        for (const fn of listeners.get('agent/pre-step') ?? []) {
            await fn({ agent }, async () => ({ kind: 'enter', messages: [] }));
        }
    };
    const idle = (agent) => {
        for (const fn of listeners.get('agent/status') ?? []) fn({ agent, status: 'idle' });
    };
    const call = (name, args, agent, extra) => guards[0]({ name, arguments: args, agent, ...(extra || {}) });
    // tools/post-execute：调用方（harness）用 defaultDecision 模拟"原样结果"。
    const post = async (exec, defaultDecision, result = {}) => {
        const fns = listeners.get('tools/post-execute') ?? [];
        let out;
        for (const fn of fns) {
            const current = out;
            const next = async () => (current === undefined ? defaultDecision : current);
            out = await fn(exec, result, next);
        }
        return out === undefined ? defaultDecision : out;
    };
    // agent/request：注入通道的写入时机（step 已打开）。next 默认放行。
    const request = async (agent, turn, step) => {
        let out;
        for (const fn of listeners.get('agent/request') ?? []) {
            const current = out;
            const next = async () => (current === undefined ? { kind: 'enter' } : current);
            out = await fn({ agent, turn, step }, next);
        }
        return out;
    };
    return { step, idle, call, post, request };
}

/** 带 session.append 探针的 agent：developer/message 走这条通道。 */
const mkAgent = (id = 's1') => {
    const notices = [];
    return { session: { id, append: (type, data, opts) => { notices.push({ type, data, opts }); return { seq: notices.length }; } }, notices };
};

const A = { session: { id: 's1' } };
const B = { session: { id: 's2' } };
const tick = async (h, n, agent = A) => {
    for (let i = 0; i < n; i++) await h.step(agent);
};

// 1) 阈值以下全部放行
{
    const h = mount({ softSteps: 3 });
    await tick(h, 2);
    assert.equal(h.call('read', { p: 1 }, A), undefined);
    assert.equal(h.call('grep', { q: 'x' }, A), undefined);
}

// 2) 到达 soft：非进度工具被否决，allowAlways 仍放行；理由含步数
{
    const h = mount({ softSteps: 3, hardSteps: 6 }, { toolsAll: () => [{ name: 'read' }, { name: 'todo_write' }, { name: 'update_goal' }] });
    await tick(h, 3);
    const reason = h.call('read', { p: 1 }, A);
    assert.equal(typeof reason, 'string');
    assert.match(reason, /3 step\(s\)/);
    // 受限期间必须说清：什么有用（补一个 completed / update_goal / 问 Owner）、什么无用（重写清单、读写 shell）
    assert.match(reason, /completed=/, 'shows the completed baseline');
    assert.match(reason, /Rewriting the list does not count/);
    assert.match(reason, /update_goal/);
    assert.match(reason, /genuinely finished/, "no invitation to fake completion");
    assert.match(reason, /report to the Owner directly/, 'no effective exploration should report to the Owner');
    assert.match(reason, /faking progress/, 'forbids faking progress to unlock');
    assert.ok(reason.length < 400, `message stays short (${reason.length})`);
    assert.equal(h.call('todo_write', { todos: [] }, A), undefined);
    assert.equal(h.call('ask_user_question', { question: 'q' }, A), undefined);
}

// 3) todo_write 首次建表算进展，计数清零
{
    const h = mount({ softSteps: 3, hardSteps: 6 });
    await tick(h, 3);
    assert.equal(typeof h.call('read', { p: 1 }, A), 'string');
    h.call('todo_write', { todos: [{ content: 'x', status: 'pending' }] }, A);
    assert.equal(h.call('read', { p: 1 }, A), undefined);
}

// 4) 完成数增加才算进展；原样重写不算
{
    const h = mount({ softSteps: 2, hardSteps: 9 });
    h.call('todo_write', { todos: [{ content: 'x', status: 'pending' }] }, A); // 首次 = 进展
    await tick(h, 2);
    assert.equal(typeof h.call('read', { p: 1 }, A), 'string'); // 无进展 → 否决
    h.call('todo_write', { todos: [{ content: 'x', status: 'pending' }] }, A); // 原样重写 → 不算
    assert.equal(typeof h.call('read', { p: 1 }, A), 'string');
    h.call('todo_write', { todos: [{ content: 'x', status: 'completed' }] }, A); // 完成 1 项 → 进展
    assert.equal(h.call('read', { p: 1 }, A), undefined);
}

// 5) hard 档：父模型全部工具停用（含 allowAlways 与进度工具）
{
    const h = mount({ softSteps: 2, hardSteps: 4 });
    await tick(h, 4);
    const reason = h.call('read', { p: 1 }, A);
    assert.match(reason, /The hard limit \(4 step\(s\)\) is reached\./);
    assert.match(reason, /All tools are disabled/);
    assert.match(reason, /Owner/);
    assert.equal(typeof h.call('run_code', { code: 'x' }, A), 'string', 'parent hard disables run_code');
    assert.equal(typeof h.call('send_message', { text: 'x' }, A), 'string', 'parent hard disables every tool');
    assert.equal(typeof h.call('update_goal', { action: 'complete' }, A), 'string', 'parent hard disables progress tools too');
    assert.equal(typeof h.call('read', { p: 1 }, A, { parent: { t: 1 } }), 'string', 'nested calls are disabled too');
}

// 6) idle 清零：等待 Owner 不算无进展
{
    const h = mount({ softSteps: 2, hardSteps: 5 });
    await tick(h, 3);
    assert.equal(typeof h.call('read', { p: 1 }, A), 'string');
    h.idle(A);
    assert.equal(h.call('read', { p: 1 }, A), undefined);
}

// 7) noTaskMode=skip：没建过任务表就不计时
{
    const h = mount({ softSteps: 1, hardSteps: 2, noTaskMode: 'skip' });
    await tick(h, 5);
    assert.equal(h.call('read', { p: 1 }, A), undefined);
}

// 8) 开关关闭 / 无 agent / 跨 agent 隔离
{
    const off = mount({ enabled: false, softSteps: 1 });
    await tick(off, 5);
    assert.equal(off.call('read', { p: 1 }, A), undefined);

    const h = mount({ softSteps: 2, hardSteps: 4 });
    await tick(h, 3, A);
    assert.equal(h.call('read', { p: 1 }, undefined), undefined, 'no agent → allow');
    assert.equal(h.call('read', { p: 1 }, B), undefined, 'other agent unaffected');
    assert.equal(typeof h.call('read', { p: 1 }, A), 'string');
}

// 9) 设置 API：GET 读值、POST 落盘并即时生效、非法值被拒
{
    const routes = [];
    const ctx = {
        tools: { guard: () => {} },
        on: () => {},
        effect: (fn) => fn(),
        webServer: { register: (route) => { routes.push(route); return () => {}; } },
    };
    apply(ctx, { softSteps: 7, hardSteps: 9 });
    const settingsRoute = routes.find((r) => r.path === '/exploration-guard');

    const mkRes = () => ({ status: 0, body: '', writeHead(s) { this.status = s; }, end(t) { this.body = t; } });
    const mkReq = (method, url, payload) => {
        const chunks = payload === undefined ? [] : [Buffer.from(JSON.stringify(payload), 'utf8')];
        return {
            method,
            url,
            async *[Symbol.asyncIterator]() { for (const c of chunks) yield c; },
        };
    };

    const res1 = mkRes();
    await settingsRoute.handler(mkReq('GET', '/exploration-guard/api/config'), res1);
    const got1 = JSON.parse(res1.body);
    assert.equal(res1.status, 200);
    assert.equal(got1.config.softSteps, 7);
    // 隐私回归：响应里不得出现绝对路径/用户名，只给 \ 相对位置。
    assert.equal(got1.file, '$DSH_HOME/exploration-guard/config.json');
    assert.ok(!res1.body.includes(TEST_HOME), 'no absolute home path in response');
    assert.ok(!res1.body.includes('Users'), 'no user directory in response');

    const res2 = mkRes();
    await settingsRoute.handler(mkReq('POST', '/exploration-guard/api/config', { softSteps: 12, hardSteps: 3, noTaskMode: 'skip' }), res2);
    const got2 = JSON.parse(res2.body);
    assert.equal(res2.status, 200);
    assert.equal(got2.config.softSteps, 12);
    assert.equal(got2.config.hardSteps, 12, 'hardSteps 被抬到 softSteps');
    assert.equal(got2.config.noTaskMode, 'skip');

    const persisted = JSON.parse(fs.readFileSync(path.join(TEST_HOME, 'exploration-guard', 'config.json'), 'utf8'));
    assert.equal(persisted.softSteps, 12);
    assert.equal(persisted.noTaskMode, 'skip');

    const res3 = mkRes();
    await settingsRoute.handler(mkReq('POST', '/exploration-guard/api/config', { softSteps: 'abc', enabled: true }), res3);
    const got3 = JSON.parse(res3.body);
    assert.equal(got3.config.softSteps, 12, '非法值被忽略');
    assert.equal(got3.config.enabled, true);
}

// 10) PTC 与非 PTC 对齐：软阈值统一停用具体内部工具；run_code/send_message 默认永不熔断
{
    // 夹具 9 把 softSteps/noTaskMode 落了盘，而落盘值优先于 patch：先清掉它。
    fs.rmSync(path.join(TEST_HOME, 'exploration-guard', 'config.json'), { force: true });
    const h = mount({ softSteps: 3, hardSteps: 9 });
    const ag = mkAgent();
    await tick(h, 3, ag);
    assert.equal(h.call('run_code', { code: 'x' }, ag), undefined, 'run_code stays open at soft');
    assert.equal(h.call('send_message', { text: 'x' }, ag), undefined, 'send_message stays open at soft');
    assert.equal(typeof h.call('read', { p: 1 }, ag, { parent: { token: 'p1' } }), 'string', 'nested internal tools are blocked at soft in PTC');
    assert.equal(typeof h.call('read', { p: 1 }, ag), 'string', 'native internal tools are blocked at soft too');
    assert.equal(h.call('todo_write', { todos: [] }, ag), undefined, 'progress tools stay open');
    const original = { kind: 'accept', content: [{ type: 'text', text: 'program output' }] };
    const decision = await h.post({ name: 'run_code', agent: ag }, original);
    assert.deepEqual(decision, original, 'tool result is never rewritten');
}

// 10d) 最后通牒：软阈值前一步开头注入，每节点一次；进展后新节点重新给
{
    const h = mount({ softSteps: 3, hardSteps: 9 });
    const ag = mkAgent();
    await tick(h, 1, ag);
    await h.request(ag, 1, 1);
    assert.equal(ag.notices.length, 0, 'no ultimatum before the step just before soft');
    await tick(h, 1, ag);
    await h.request(ag, 1, 2);
    assert.equal(ag.notices.length, 1, 'ultimatum arrives at the start of the step before soft');
    const sent = ag.notices[0];
    assert.equal(sent.type, 'developer/message');
    assert.equal(sent.opts.surfaceOp, 'append');
    assert.equal(sent.data.turn, 1);
    assert.equal(sent.data.step, 2);
    assert.equal(sent.data.message.role, 'developer');
    const text = sent.data.message.content[0].text;
    assert.match(text, /^\[Warning\] \[exploration-guard\] 2 step\(s\) since the last completed todo; the soft limit is 3\./);
    assert.match(text, /next step disables non-essential tools/);
    assert.equal(h.call('read', { p: 1 }, ag), undefined, 'tools still open on the ultimatum step');
    await tick(h, 1, ag);
    await h.request(ag, 1, 3);
    assert.equal(ag.notices.length, 1, 'ultimatum is not repeated on the braked step');
    assert.equal(typeof h.call('read', { p: 1 }, ag), 'string', 'soft brake applies on the following step');
    assert.equal(h.call('todo_write', { todos: [{ content: 'done-1', status: 'completed' }] }, ag), undefined);
    await tick(h, 2, ag);
    await h.request(ag, 1, 5);
    assert.equal(ag.notices.length, 2, 'a fresh progress node fires a fresh ultimatum');
    assert.match(ag.notices[1].data.message.content[0].text, /the soft limit is 3/);
}

// 10c) 坐标不可用就不写、不伪造：最后通牒在满足条件时重试
{
    fs.rmSync(path.join(TEST_HOME, 'exploration-guard', 'config.json'), { force: true });
    const h = mount({ softSteps: 2, hardSteps: 9 });
    const ag = mkAgent();
    await tick(h, 1, ag);
    await h.request(ag, undefined, undefined);
    assert.equal(ag.notices.length, 0, 'no forged turn/step: nothing is written');
    await h.request(ag, 1, 2);
    assert.equal(ag.notices.length, 1, 'the unsent ultimatum is retried on the next request');
    assert.match(ag.notices[0].data.message.content[0].text, /the soft limit is 2/, 'retry keeps the ultimatum text');
}

// 10e) 提醒通道开关：user 时写 user/message 且标记来源；system 不是可选值
{
    fs.rmSync(path.join(TEST_HOME, 'exploration-guard', 'config.json'), { force: true });
    const h = mount({ softSteps: 2, hardSteps: 9, noticeChannel: 'user' });
    const ag = mkAgent();
    await tick(h, 1, ag);
    await h.request(ag, 1, 2);
    assert.equal(ag.notices.length, 1);
    assert.equal(ag.notices[0].type, 'user/message', 'user channel writes user/message');
    assert.equal(ag.notices[0].data.role, 'user');
    assert.equal(ag.notices[0].data.source.kind, 'exploration-guard', 'the plugin is the source, not the Owner');
    assert.equal(ag.notices[0].opts.surfaceOp, 'append');
    assert.match(ag.notices[0].data.content[0].text, /the soft limit is 2/);
}
{
    fs.rmSync(path.join(TEST_HOME, 'exploration-guard', 'config.json'), { force: true });
    const h = mount({ softSteps: 2, hardSteps: 9, noticeChannel: 'system' });
    const ag = mkAgent();
    await tick(h, 1, ag);
    await h.request(ag, 1, 2);
    assert.equal(ag.notices.length, 1);
    assert.equal(ag.notices[0].type, 'developer/message', 'system is refused, falls back to developer');
}



// 10b) 软档下 run_code 照常开跑，但程序内具体内部工具与原生一样被停用
{
    const h = mount({ softSteps: 2, hardSteps: 4 });
    await tick(h, 3);
    assert.equal(h.call('run_code', { code: 'x' }, A), undefined, 'run_code opens at soft');
    assert.equal(typeof h.call('read', { p: 1 }, A, { parent: { token: 'q' } }), 'string', 'nested internal tools are disabled at soft');
}

// 11) 单步内多次调用不推进熔断（按步计）；程序内的 todo_write 完成项照样清零
{
    const h = mount({ softSteps: 3, hardSteps: 6 });
    await tick(h, 1);
    for (let i = 0; i < 5; i++) assert.equal(h.call('read', { p: i }, A), undefined, 'calls inside one step are free');
    await tick(h, 2);
    assert.equal(typeof h.call('read', { p: 9 }, A), 'string', 'three steps trip soft');
    h.call('todo_write', { todos: [{ content: 'x', status: 'completed' }] }, A);
    assert.equal(h.call('read', { p: 10 }, A), undefined, 'progress resets the step counter');
}

// 12) hard 档对父模型停用所有工具
{
    const h = mount({ softSteps: 2, hardSteps: 4 });
    await tick(h, 6);
    const reason = h.call('run_code', { code: 'x' }, A);
    assert.equal(typeof reason, 'string', 'run_code is closed at hard');
    assert.match(reason, /^\[exploration-guard\] The hard limit \(4 step\(s\)\) is reached\./);
    assert.match(reason, /All tools are disabled/);
    assert.match(reason, /report to the Owner in a short message/);
    assert.match(reason, /count resets on the next round and tool calls resume/);
    assert.equal(typeof h.call('todo_write', { todos: [] }, A), 'string', 'progress tools are disabled too at parent hard');
}

// 13) 计数按步：同一 step 内连开多段程序、上百次嵌套调用都不推进熔断
{
    const h = mount({ softSteps: 3, hardSteps: 9 });
    await tick(h, 1);
    for (let i = 0; i < 6; i++) assert.equal(h.call('run_code', { code: 'x' + i }, A), undefined, 'many programs in one step');
    for (let i = 0; i < 30; i++) assert.equal(h.call('read', { p: i }, A, { parent: { t: 1 } }), undefined, 'nested calls are free');
    await tick(h, 2);
    assert.equal(typeof h.call('read', { p: 99 }, A), 'string', 'steps are the unit that trips it');
    assert.match(h.call('read', { p: 98 }, A), /3 step\(s\)/);
}

// 14) 清单重写删掉旧完成项、同时新增完成项：completed 计数不变也必须算进展
{
    const h = mount({ softSteps: 2, hardSteps: 9 });
    h.call('todo_write', { todos: [{ content: 'a', status: 'completed' }, { content: 'b', status: 'pending' }] }, A);
    await tick(h, 2);
    assert.equal(typeof h.call('read', { p: 1 }, A), 'string', 'no progress yet');
    h.call('todo_write', { todos: [{ content: 'c', status: 'completed' }, { content: 'b', status: 'pending' }] }, A);
    assert.equal(h.call('read', { p: 2 }, A), undefined, 'a newly completed item unlocks even at equal count');
}

// 15) 原样重写（旧完成项也留着）仍然不算进展
{
    const h = mount({ softSteps: 2, hardSteps: 9 });
    const list = [{ content: 'a', status: 'completed' }, { content: 'b', status: 'pending' }];
    h.call('todo_write', { todos: list }, A);
    await tick(h, 2);
    assert.equal(typeof h.call('read', { p: 1 }, A), 'string');
    h.call('todo_write', { todos: list }, A);
    assert.equal(typeof h.call('read', { p: 2 }, A), 'string', 'rewriting the same list does not count');
}

// 16) 子代理不受硬阈值影响：保留 run_code 与 send_message，软阈值仍停用其他具体工具
{
    const h = mount({ softSteps: 2, hardSteps: 4 });
    const child = { session: { id: 'child1', header: { origin: 'subagent', parentSession: 'p1', delegationDepth: 1 }, append() {} } };
    await tick(h, 6, child);
    assert.equal(h.call('run_code', { code: 'x' }, child), undefined, 'subagent keeps run_code past hard');
    assert.equal(h.call('send_message', { text: 'done' }, child), undefined, 'subagent keeps send_message past hard');
    assert.equal(typeof h.call('read', { p: 1 }, child), 'string', 'other internal tools stay blocked at soft for the subagent');
    const parent = { session: { id: 'p1' } };
    await tick(h, 4, parent);
    assert.equal(typeof h.call('read', { p: 1 }, parent), 'string', 'parent hard still disables all tools');
}

// 17) 客户端：永不熔断列表缺少 run_code/send_message 时显示风险警告与修复按钮
// 18) PTC 独立阈值：只按顶层 run_code 调用次数计数，程序内统一裁决
{
    const h = mount({ softSteps: 99, hardSteps: 99, ptcSoftSteps: 2, ptcHardSteps: 5 }, { toolsAll: () => [{ name: 'run_code' }] });
    const ag = mkAgent('ptc1');
    await tick(h, 10, ag);
    assert.equal(h.call('run_code', { code: '1' }, ag), undefined, 'first run_code allowed; steps do not trip PTC');
    assert.equal(h.call('read', { p: 1 }, ag, { parent: {} }), undefined, 'below PTC soft all nested tools execute');
    assert.equal(h.call('run_code', { code: '2' }, ag), undefined, 'second run_code reaches soft; transport stays open');
    assert.equal(typeof h.call('read', { p: 1 }, ag, { parent: {} }), 'string', 'blocked program fails intercepted tool 1');
    assert.equal(typeof h.call('grep', { q: 'x' }, ag, { parent: {} }), 'string', 'blocked program fails intercepted tool 2 uniformly');
    assert.equal(h.call('send_message', { text: 'x' }, ag, { parent: {} }), undefined, 'allowAlways tool still passes in a blocked program');
    assert.equal(h.call('todo_write', { todos: [{ content: 'ptc-done', status: 'completed' }] }, ag, { parent: {} }), undefined, 'progress tool allowed');
    assert.equal(typeof h.call('read', { p: 2 }, ag, { parent: {} }), 'string', 'the current program stays uniformly blocked after progress');
    assert.equal(h.call('run_code', { code: '3' }, ag), undefined, 'next run_code sees the reset count');
    assert.equal(h.call('read', { p: 3 }, ag, { parent: {} }), undefined, 'next program executes without partial blocking');
}

// 19) PTC 最后通牒按 run_code 调用次数在前一调用开头给出
{
    const h = mount({ ptcSoftSteps: 3, ptcHardSteps: 5, softSteps: 99, hardSteps: 99 }, { toolsAll: () => [{ name: 'run_code' }] });
    const ag = mkAgent('ptc-u');
    await tick(h, 1, ag);
    await h.request(ag, 1, 1);
    assert.equal(ag.notices.length, 0, 'no PTC ultimatum before the call-before-limit');
    assert.equal(h.call('run_code', { code: '1' }, ag), undefined);
    await h.request(ag, 1, 2);
    assert.equal(ag.notices.length, 1, 'PTC ultimatum arrives before the last allowed call');
    const text = ag.notices[0].data.message.content[0].text;
    assert.match(text, /1 run_code call\(s\) since the last completed todo; the PTC soft limit is 3\./);
    assert.match(text, /last before the limit/);
    await h.request(ag, 1, 3);
    assert.equal(ag.notices.length, 1, 'PTC ultimatum is not repeated');
}

// 21) PTC 软阈值下进度工具始终放行（即使不在 allowAlways），且不改变当前程序的统一裁决
{
    const h = mount({ softSteps: 99, hardSteps: 99, ptcSoftSteps: 2, ptcHardSteps: 5, allowAlways: ['run_code', 'send_message'] }, { toolsAll: () => [{ name: 'run_code' }] });
    const ag = mkAgent('ptc-progress');
    assert.equal(h.call('run_code', { code: '0' }, ag), undefined, 'first run_code below soft');
    assert.equal(h.call('read', { p: 0 }, ag, { parent: {} }), undefined, 'below soft nested tool passes');
    assert.equal(h.call('run_code', { code: '1' }, ag), undefined, 'second run_code reaches soft; transport still executes');
    assert.equal(typeof h.call('read', { p: 1 }, ag, { parent: {} }), 'string', 'non-allowAlways tool blocked');
    assert.equal(h.call('todo_write', { todos: [{ content: 'explicit-progress', status: 'completed' }] }, ag, { parent: {} }), undefined, 'progress tool passes even when absent from allowAlways');
    assert.equal(typeof h.call('read', { p: 2 }, ag, { parent: {} }), 'string', 'current program stays uniformly blocked after progress');
    assert.equal(h.call('run_code', { code: '2' }, ag), undefined, 'next program sees the reset count');
    assert.equal(h.call('read', { p: 3 }, ag, { parent: {} }), undefined, 'next program executes below soft');
}
// 22) PTC 解锁只在批量首项生效：首项为进度工具立即解锁本段后续工具；中途进度不解锁本段
{
    const h = mount({ softSteps: 99, hardSteps: 99, ptcSoftSteps: 2, ptcHardSteps: 5 }, { toolsAll: () => [{ name: 'run_code' }] });
    const ag = mkAgent('ptc-first-unlock');
    assert.equal(h.call('run_code', { code: '0' }, ag), undefined);
    assert.equal(h.call('run_code', { code: '1' }, ag), undefined, 'second run_code reaches soft');
    assert.equal(h.call('todo_write', { todos: [{ content: 'first-done', status: 'completed' }] }, ag, { parent: {} }), undefined, 'first nested progress passes');
    assert.equal(h.call('read', { p: 1 }, ag, { parent: {} }), undefined, 'first-item progress unlocks later tools in the same batch');
    assert.equal(h.call('grep', { q: 'x' }, ag, { parent: {} }), undefined, 'unlocked batch has no interception');

    const h2 = mount({ softSteps: 99, hardSteps: 99, ptcSoftSteps: 2, ptcHardSteps: 5 }, { toolsAll: () => [{ name: 'run_code' }] });
    const ag2 = mkAgent('ptc-mid-unlock');
    assert.equal(h2.call('run_code', { code: '0' }, ag2), undefined);
    assert.equal(h2.call('run_code', { code: '1' }, ag2), undefined, 'second run_code reaches soft');
    assert.equal(typeof h2.call('read', { p: 1 }, ag2, { parent: {} }), 'string', 'first item is non-progress and gets blocked');
    assert.equal(h2.call('todo_write', { todos: [{ content: 'mid-done', status: 'completed' }] }, ag2, { parent: {} }), undefined, 'mid-batch progress tool still passes');
    assert.equal(typeof h2.call('read', { p: 2 }, ag2, { parent: {} }), 'string', 'mid-batch unlock does not unlock the rest of the batch');
    assert.equal(h2.call('run_code', { code: '2' }, ag2), undefined, 'next run_code sees the reset count');
    assert.equal(h2.call('read', { p: 3 }, ag2, { parent: {} }), undefined, 'next batch executes below soft');
}
// 20) 异常保护：父模型硬阈值后推进到下一步即强制中止；子代理不受硬阈值与中止影响
{
    let canceled = null;
    const h = mount({ ptcSoftSteps: 2, ptcHardSteps: 3, softSteps: 99, hardSteps: 99, hardAbortTolerance: 0 }, { toolsAll: () => [{ name: 'run_code' }] });
    const ag = mkAgent('ptc-abort');
    ag.cancel = (cause, opts) => { canceled = { cause, opts }; };
    assert.equal(h.call('run_code', { code: '1' }, ag), undefined);
    assert.equal(h.call('run_code', { code: '2' }, ag), undefined);
    assert.equal(typeof h.call('run_code', { code: '3' }, ag), 'string', 'PTC hard blocks run_code for parent');
    assert.equal(canceled, null, 'no cancel at the hard block itself');
    await tick(h, 1, ag);
    assert.equal(canceled, null, 'the next step is still open so the model can reply and stop');
    assert.equal(typeof h.call('run_code', { code: '4' }, ag), 'string', 'calling a tool again is blocked');
    assert.ok(canceled !== null, 'trying a tool in the next step after hard threshold cancels the loop');
    assert.equal(canceled.cause.kind, 'hook');
    assert.match(canceled.cause.reason, /hard threshold reached/);
    assert.equal(canceled.opts.keepInbox, true);
    const callsAfter = canceled;
    assert.equal(typeof h.call('run_code', { code: '5' }, ag), 'string');
    assert.equal(canceled, callsAfter, 'cancel is sent only once per hard trip');

    let nativeCanceled = null;
    const nh = mount({ softSteps: 2, hardSteps: 3, hardAbortTolerance: 0 }, {});
    const na = mkAgent('native-abort');
    na.cancel = (cause, opts) => { nativeCanceled = { cause, opts }; };
    await tick(nh, 3, na);
    assert.equal(typeof nh.call('read', { p: 1 }, na), 'string');
    assert.equal(nativeCanceled, null, 'native model may still reply on the next step');
    await tick(nh, 1, na);
    assert.equal(nativeCanceled, null, 'native does not cancel merely by entering the next step');
    assert.equal(typeof nh.call('read', { p: 2 }, na), 'string');
    assert.ok(nativeCanceled !== null, 'native parent cancels when it calls a tool again after hard threshold');

    const pc = mount({ ptcSoftSteps: 2, ptcHardSteps: 3 }, { toolsAll: () => [{ name: 'run_code' }] });
    const child = mkAgent('ptc-child');
    child.session.header = { origin: 'subagent', parentSession: 'p', delegationDepth: 1 };
    let childCanceled = false;
    child.cancel = () => { childCanceled = true; };
    for (let i = 0; i < 4; i++) {
        assert.equal(pc.call('run_code', { code: String(i) }, child), undefined, 'subagent keeps run_code past PTC hard');
    }
    assert.equal(typeof pc.call('read', { p: 1 }, child, { parent: {} }), 'string', 'subagent still has intercepted tools blocked at soft');
    assert.equal(pc.call('send_message', { text: 'done' }, child, { parent: {} }), undefined, 'subagent keeps send_message');
    await tick(pc, 1, child);
    assert.equal(childCanceled, false, 'subagent is never force-cancelled by hard threshold');
}

// 22) 异常防护容差：硬阈值后允许若干次工具重试才强制中止
{
    assert.equal(DEFAULTS.hardAbortTolerance, 2, 'default tolerance is 2 tool retries');
    const h = mount({ softSteps: 99, hardSteps: 99, ptcSoftSteps: 1, ptcHardSteps: 1, hardAbortTolerance: 2 }, { toolsAll: () => [{ name: 'run_code' }] });
    const ag = mkAgent('ptc-tol');
    let canceled = null;
    ag.cancel = (cause, opts) => { canceled = { cause, opts }; };
    const followups = [];
    ag.followup = (message) => followups.push(message);
    assert.equal(typeof h.call('run_code', { code: '1' }, ag), 'string', 'hard threshold hits at first call');
    await tick(h, 1, ag);
    assert.equal(typeof h.call('run_code', { code: '2' }, ag), 'string');
    assert.equal(canceled, null, 'first retry is within tolerance');
    await tick(h, 1, ag);
    assert.equal(typeof h.call('run_code', { code: '3' }, ag), 'string');
    assert.equal(canceled, null, 'second retry is within tolerance');
    await tick(h, 1, ag);
    assert.equal(typeof h.call('run_code', { code: '4' }, ag), 'string');
    assert.ok(canceled !== null, 'third retry exceeds tolerance and cancels');
    assert.equal(canceled.cause.kind, 'hook');
    assert.equal(followups.length, 1, 'resume followup is queued after force cancel');
    assert.equal(followups[0].role, 'user');
    assert.equal(followups[0].source.kind, 'user');
    assert.match(followups[0].content[0].text, /force-aborted at the hard threshold/);
}

// 23) 强停后自动续跑可关闭
{
    const h = mount({ softSteps: 99, hardSteps: 99, ptcSoftSteps: 1, ptcHardSteps: 1, hardAbortTolerance: 0, resumeAfterAbort: false }, { toolsAll: () => [{ name: 'run_code' }] });
    const ag = mkAgent('ptc-noresume');
    let canceled = null;
    const followups = [];
    ag.cancel = (cause, opts) => { canceled = { cause, opts }; };
    ag.followup = (message) => followups.push(message);
    assert.equal(typeof h.call('run_code', { code: '1' }, ag), 'string');
    await tick(h, 1, ag);
    assert.equal(typeof h.call('run_code', { code: '2' }, ag), 'string');
    assert.ok(canceled !== null);
    assert.equal(followups.length, 0, 'resumeAfterAbort=false sends no wake message');
}

// 17) 客户端：永不熔断列表缺少 run_code/send_message 时显示风险警告与修复按钮
async function loadGuardClient(payload) {
    const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8');
    let hookIndex = 0;
    const hookValues = [payload, null, false];
    const react = {
        createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
        useState: () => [hookValues[hookIndex++], () => {}],
        useEffect: () => {},
    };
    const registrations = [];
    const ctx = {
        effect: (fn) => fn(),
        slots: { inject: (name, fn) => fn(), register: (entry, render) => { registrations.push({ entry, render }); } },
    };
    let mod = null;
    const doc = { getElementById: () => null, createElement: () => ({ set id(v) {}, set textContent(v) {}, style: {}, appendChild() {} }), head: { appendChild() {} } };
    globalThis.window = { __ModuleLoader__: { load: (def) => { mod = def.factory(() => react); } } };
    globalThis.document = doc;
    try {
        new Function('window', 'document', source)(globalThis.window, doc);
    } finally {
        delete globalThis.window;
        delete globalThis.document;
    }
    mod.apply(ctx);
    const element = registrations[0].render({});
    return element.type(element.props);
}
function collectNodes(node, out = []) {
    if (node === null || node === undefined || node === false) return out;
    if (typeof node === 'string' || typeof node === 'number') return out;
    if (Array.isArray(node)) { for (const one of node) collectNodes(one, out); return out; }
    out.push(node);
    for (const child of node.children || []) collectNodes(child, out);
    return out;
}
function textOf(node) {
    if (node === null || node === undefined || node === false) return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(textOf).join('');
    return (node.children || []).map(textOf).join('');
}
{
    const allowField = { key: 'allowAlways', type: 'stringList', label: '永不熔断（始终放行）', hint: '软阈值时仍放行的工具名；建议保留 run_code 与 send_message。' };
    const dirty = await loadGuardClient({ ok: true, values: { allowAlways: ['todo_write'] }, fields: [allowField] });
    const nodes = collectNodes(dirty);
    const allText = nodes.map(textOf).join('\n');
    assert.match(allText, /风险警告/);
    assert.match(allText, /run_code/);
    assert.match(allText, /send_message/);
    const warnNode = nodes.find((n) => n.props && n.props.className === 'st-warn');
    assert.ok(warnNode, 'warning uses the red st-warn box');
    const allowRowIndex = nodes.findIndex((n) => n.props && n.props.field && n.props.field.key === 'allowAlways');
    assert.ok(allowRowIndex >= 0 && nodes.indexOf(warnNode) > allowRowIndex, 'warning is rendered right under the allowAlways row');
    const fix = nodes.find((n) => n.type === 'button' && textOf(n) === '修复');
    assert.ok(fix, 'repair button is rendered');
    let posted = null;
    const oldFetch = globalThis.fetch;
    globalThis.fetch = (url, opts) => {
        posted = { url, body: JSON.parse(opts.body) };
        return Promise.resolve({ json: () => Promise.resolve({ ok: true, values: {}, fields: [] }) });
    };
    try {
        fix.props.onClick();
        await new Promise((r) => setTimeout(r, 0));
    } finally {
        if (oldFetch === undefined) delete globalThis.fetch; else globalThis.fetch = oldFetch;
    }
    assert.ok(posted && posted.url === '/api/exploration-guard/config', 'repair posts to the settings endpoint');
    assert.deepEqual(posted.body.allowAlways, ['todo_write', 'run_code', 'send_message'], 'repair restores the safe pair');
    const clean = await loadGuardClient({ ok: true, values: { allowAlways: ['todo_write', 'run_code', 'send_message'] }, fields: [allowField] });
    assert.ok(!/风险警告/.test(collectNodes(clean).map(textOf).join('\n')), 'no warning when both tools are present');
}

// ---------- v0.4.0：read shaping ----------
const WS = fs.mkdtempSync(path.join(os.tmpdir(), 'eg-ws-'));
const SA = { session: { id: 's-shape', header: { cwd: WS } } };
const NO_CWD = { session: { id: 's-nowcwd' } };

function writeDoc(rel, lines) {
    const abs = path.join(WS, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, lines.join('\n') + '\n', 'utf8');
}

/** 模拟原生 read 的结果：N: 行内容。 */
function fakeRead(lines) {
    return { kind: 'accept', content: [{ type: 'text', text: lines.map((line, i) => `${i + 1}: ${line}`).join('\n') + '\n' }] };
}
const execRead = (rel, agent = SA, extra = {}) => ({ name: 'read', arguments: Object.assign({ file_path: rel }, extra), agent });
/** 模拟宿主 read 的完整结果（content + value）：PTC 下程序读的是 value，整形必须改它。 */
const fakeResult = (rel, lines) => ({
    value: { path: path.join(WS, rel), offset: 1, lines: lines.map((text, i) => ({ number: i + 1, text })), totalLines: lines.length },
    content: [{ type: 'text', text: lines.map((line, i) => `${i + 1}: ${line}`).join('\n') + '\n' }],
});
// ---------- soft-block unlock hint uses only declared progress tools (max 3) ----------
{
    const h = mount({ softSteps: 1, hardSteps: 5 }, { toolsAll: () => [{ name: 'read' }, { name: 'timeline_tasks' }, { name: 'todo_write' }, { name: 'update_goal' }, { name: 'create_goal' }] });
    await tick(h, 1, A);
    const reason = h.call('read', { p: 1 }, A);
    assert.equal(typeof reason, 'string');
    assert.match(reason, /timeline_tasks/);
    assert.match(reason, /todo_write/);
    assert.match(reason, /update_goal/);
    assert.ok(!/create_goal/.test(reason), 'only the first three declared progress tools are listed');
    assert.match(reason, /mark a finished timeline task done with timeline_tasks/);
}
{
    const h = mount({ softSteps: 1, hardSteps: 5 }, { toolsAll: () => [{ name: 'read' }, { name: 'grep' }] });
    await tick(h, 1, A);
    const reason = h.call('read', { p: 1 }, A);
    assert.match(reason, /no declared progress tool is available/);
    const empty = mount({ softSteps: 1, hardSteps: 5 }, { toolsAll: () => [] });
    await tick(empty, 1, A);
    assert.match(empty.call('read', { p: 1 }, A), /no declared progress tool is available/, 'empty declared surface does not fall back to configured tools');
}
{
    const h = mount({ softSteps: 1, hardSteps: 5 }, { toolsAll: () => [{ name: 'timeline_tasks' }, { name: 'timeline_tree' }, { name: 'timeline_reply' }, { name: 'read' }] });
    await tick(h, 1, A);
    assert.equal(typeof h.call('read', { p: 1 }, A), 'string');
    assert.equal(typeof h.call('timeline_tasks', { tasks: [{ id: 't1', title: 'x', status: 'pending' }] }, A), 'string', 'pending timeline task is not progress and stays blocked');
    assert.equal(h.call('timeline_tasks', { tasks: [{ id: 't1', status: 'done', note: 'finished' }] }, A), undefined, 'done timeline task passes as progress');
    assert.equal(h.call('read', { p: 2 }, A), undefined, 'finishing a timeline task unlocks read');
    await tick(h, 1, A);
    assert.equal(typeof h.call('read', { p: 3 }, A), 'string');
    assert.equal(h.call('timeline_tree', { action: 'start', title: 'new goal' }, A), undefined, 'starting a timeline tree unlocks');
    assert.equal(h.call('read', { p: 4 }, A), undefined);
}
{
    const h = mount({ softSteps: 99, hardSteps: 99, ptcSoftSteps: 1, ptcHardSteps: 5 }, { toolsAll: () => [{ name: 'run_code' }] });
    const ag = mkAgent('ptc-hint');
    assert.equal(h.call('run_code', { code: '1' }, ag), undefined);
    const reason = h.call('read', { p: 1 }, ag, { parent: {} });
    assert.match(reason, /Unlock by:/);
    assert.match(reason, /timeline_tasks/);
    assert.match(reason, /report to the Owner directly/);
    assert.match(reason, /faking progress/);
}
{
    const h = mount({ softSteps: 99, hardSteps: 99, ptcSoftSteps: 2, ptcHardSteps: 5, allowAlways: ['send_message'] }, { toolsAll: () => [{ name: 'run_code' }] });
    const ag = mkAgent('ptc-run-block');
    assert.equal(h.call('run_code', { code: '1' }, ag), undefined);
    const reason = h.call('run_code', { code: '2' }, ag);
    assert.equal(typeof reason, 'string', 'run_code itself is blocked at PTC soft when not allowAlways');
    assert.match(reason, /Unlock by:/);
    assert.match(reason, /timeline_tasks/);
}
{
    const h = mount({ softSteps: 3, hardSteps: 9, progressTools: ['todo_write', 'custom_progress', 'absent_progress'] }, { toolsAll: () => [{ name: 'read' }, { name: 'custom_progress' }, { name: 'todo_write' }] });
    await tick(h, 2, A);
    assert.equal(h.call('read', { p: 1 }, A), undefined);
    assert.equal(h.call('custom_progress', { x: 1 }, A), undefined, 'custom declared progress tool passes below threshold');
    await tick(h, 2, A);
    assert.equal(h.call('read', { p: 2 }, A), undefined, 'custom progress refreshed the step count below threshold');
    await tick(h, 1, A);
    const reason = h.call('read', { p: 3 }, A);
    assert.equal(typeof reason, 'string');
    assert.match(reason, /custom_progress/);
    assert.match(reason, /call custom_progress to refresh progress/);
    assert.ok(!/absent_progress/.test(reason), 'unlock hint is the intersection with actually declared tools');
    assert.equal(h.call('custom_progress', { x: 2 }, A), undefined);
    assert.equal(h.call('read', { p: 4 }, A), undefined, 'custom progress unlocks the soft block');
}
{
    const cfg = { softSteps: 99, hardSteps: 99, ptcSoftSteps: 2, ptcHardSteps: 5, progressTools: ['todo_write', 'custom_progress'], allowAlways: ['run_code', 'send_message'] };
    const svc = { toolsAll: () => [{ name: 'run_code' }] };
    const below = mount(cfg, svc);
    const ag0 = mkAgent('ptc-custom-below');
    assert.equal(below.call('run_code', { code: '1' }, ag0), undefined);
    assert.equal(below.call('custom_progress', { x: 1 }, ag0, { parent: {} }), undefined, 'custom progress passes below threshold');
    assert.equal(below.call('run_code', { code: '2' }, ag0), undefined);
    assert.equal(below.call('read', { p: 1 }, ag0, { parent: {} }), undefined, 'custom progress below threshold refreshed the PTC count');
    const h = mount(cfg, svc);
    const ag = mkAgent('ptc-custom');
    assert.equal(h.call('run_code', { code: '1' }, ag), undefined);
    assert.equal(h.call('run_code', { code: '2' }, ag), undefined, 'transport stays open');
    assert.equal(h.call('custom_progress', { x: 1 }, ag, { parent: {} }), undefined, 'first-in-batch declared custom progress passes even when absent from allowAlways');
    assert.equal(h.call('read', { p: 2 }, ag, { parent: {} }), undefined, 'first-in-batch custom progress unlocks the rest of the batch immediately');
}
// 收尾链（check/checks.py --op plugins）读末行 RESULT 判绿，缺行即判红——本文件必须自报计数。
// read/grep 整形（.md 大纲、.gd 成员表、编辑后验窗、grep 索引）已迁至 dsh-file-ops：
// 本插件只剩熔断，整形用例与开关都在那边的夹具里。
console.log('PASS dsh-exploration-guard: 31 guard fixtures');
console.log('RESULT run.mjs: pass=31 fail=0');
