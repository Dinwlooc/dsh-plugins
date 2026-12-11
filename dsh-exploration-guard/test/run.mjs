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
const { apply } = await import('../index.js');

function mount(config = {}, services = {}) {
    const guards = [];
    const listeners = new Map();
    const routes = [];
    const ctx = {
        tools: { guard: (fn) => guards.push(fn) },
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
    const h = mount({ softSteps: 3, hardSteps: 6 });
    await tick(h, 3);
    const reason = h.call('read', { p: 1 }, A);
    assert.equal(typeof reason, 'string');
    assert.match(reason, /3 step\(s\)/);
    // 受限期间必须说清：什么有用（补一个 completed / update_goal / 问 Owner）、什么无用（重写清单、读写 shell）
    assert.match(reason, /completed=/, 'shows the completed baseline');
    assert.match(reason, /Rewriting the list does not count/);
    assert.match(reason, /update_goal/);
    assert.match(reason, /genuinely finished/, "no invitation to fake completion");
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

// 5) hard 档：理由换成"需要 Owner"，allowAlways 仍放行
{
    const h = mount({ softSteps: 2, hardSteps: 4 });
    await tick(h, 4);
    const reason = h.call('read', { p: 1 }, A);
    assert.match(reason, /Owner/);
    assert.match(reason, /never mark work complete just to unblock/, "hard stage forbids gaming");
    assert.equal(h.call('update_goal', { action: 'complete' }, A), undefined);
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

// 10) PTC 批量：soft 不打断正在跑的程序；告警走**独立注入**，不改 run_code 结果
{
    // 夹具 9 把 softSteps/noTaskMode 落了盘，而落盘值优先于 patch：先清掉它。
    fs.rmSync(path.join(TEST_HOME, 'exploration-guard', 'config.json'), { force: true });
    const h = mount({ softSteps: 3, hardSteps: 9 });
    const ag = mkAgent();
    await tick(h, 3, ag);
    for (let i = 0; i < 12; i++) {
        assert.equal(h.call('read', { p: i }, ag, { parent: { token: 'p1' } }), undefined, 'nested call ' + i + ' must not be interrupted');
    }
    const original = { kind: 'accept', content: [{ type: 'text', text: 'program output' }] };
    const decision = await h.post({ name: 'run_code', agent: ag }, original);
    assert.deepEqual(decision, original, 'tool result is never rewritten: the warning is not a tail of the output');
    assert.equal(ag.notices.length, 0, 'post-execute writes nothing by itself');
    await h.request(ag, 1, 4);
    assert.equal(ag.notices.length, 1, 'the warning arrives as its own injected content');
    const sent = ag.notices[0];
    assert.equal(sent.type, 'developer/message');
    assert.equal(sent.opts.surfaceOp, 'append');
    assert.equal(sent.data.turn, 1, 'written into the open turn');
    assert.equal(sent.data.step, 4, 'written into the open step the coordinates name');
    assert.equal(sent.data.message.role, 'developer', 'an inject row, never an Owner turn');
    const text = sent.data.message.content[0].text;
    assert.match(text, /\[exploration-guard\] \d+ step\(s\) since the last completed todo/);
    assert.match(text, /step\(s\)/);
    assert.ok(!/Blocked:/.test(text), 'a warning is not a denial');
    assert.ok(!/program output/.test(text), 'does not echo the program result');
}

// 10c) 坐标不可用就不写、不伪造：告警留在队列里，下一次请求重试
{
    const h = mount({ softSteps: 1, hardSteps: 9 });
    const ag = mkAgent();
    await tick(h, 2, ag);
    assert.equal(h.call('run_code', { code: 'x' }, ag), undefined, 'soft only arms the notice');
    await h.request(ag, undefined, undefined);
    assert.equal(ag.notices.length, 0, 'no forged turn/step: nothing is written');
    await h.request(ag, 1, 2);
    assert.equal(ag.notices.length, 1, 'the unsent warning is retried on the next request');
    assert.match(ag.notices[0].data.message.content[0].text, /Ways to reset the count/, 'unsent warning keeps the one-shot long text');
}

// 10e) 提醒通道开关：user 时写 user/message 且标记来源；system 不是可选值
{
    fs.rmSync(path.join(TEST_HOME, 'exploration-guard', 'config.json'), { force: true });
    const h = mount({ softSteps: 1, hardSteps: 9, noticeChannel: 'user' });
    const ag = mkAgent();
    await tick(h, 2, ag);
    // 与 10c 同构：要先有一次工具调用把告警挂上，request 才有东西可注入。
    assert.equal(h.call('run_code', { code: 'x' }, ag), undefined, 'soft only arms the notice');
    await h.request(ag, 1, 2);
    assert.equal(ag.notices.length, 1);
    assert.equal(ag.notices[0].type, 'user/message', 'user channel writes user/message');
    assert.equal(ag.notices[0].data.role, 'user');
    assert.equal(ag.notices[0].data.source.kind, 'exploration-guard', 'the plugin is the source, not the Owner');
    assert.equal(ag.notices[0].opts.surfaceOp, 'append');
    const text = ag.notices[0].data.content[0].text;
    assert.match(text, /\[exploration-guard\] \d+ step\(s\)/);
}
{
    fs.rmSync(path.join(TEST_HOME, 'exploration-guard', 'config.json'), { force: true });
    const h = mount({ softSteps: 1, hardSteps: 9, noticeChannel: 'system' });
    const ag = mkAgent();
    await tick(h, 2, ag);
    assert.equal(h.call('run_code', { code: 'x' }, ag), undefined, 'soft only arms the notice');
    await h.request(ag, 1, 2);
    assert.equal(ag.notices.length, 1);
    assert.equal(ag.notices[0].type, 'developer/message', 'system is refused, falls back to developer');
}
// 10d) 每会话首次越软线 = 一次长注入；之后每个越线节点只注入一次短提醒，同节点内不重复
{
    const h = mount({ softSteps: 2, hardSteps: 9 });
    const ag = mkAgent();
    await tick(h, 2, ag);
    assert.equal(h.call('run_code', { code: 'x' }, ag), undefined, 'soft only arms the notice');
    await h.request(ag, 1, 3);
    assert.equal(ag.notices.length, 1, 'the first crossing injects exactly once');
    const first = ag.notices[0].data.message.content[0].text;
    // 锚：Owner 2026-11-15 定稿文案——计数口径 + 硬阈值后果 + 三条重置路径，别无旁枝
    assert.match(first, /^\[Warning\] \[exploration-guard\] 2 step\(s\) since the last completed todo\./);
    assert.match(first, /run_code is disabled/);
    assert.match(first, /Ways to reset the count: 1\)/);
    assert.match(first, /content signature has never appeared/);
    assert.match(first, /update the goal to a terminal state \(complete or blocked\)/);
    assert.match(first, /stop the current loop/);
    assert.ok(!/plan before you explore/i.test(first), 'no self-improvement lecture in the notice');
    await tick(h, 1, ag);
    assert.equal(h.call('run_code', { code: 'y' }, ag), undefined, 'second step above soft still opens');
    await h.request(ag, 1, 4);
    assert.equal(ag.notices.length, 1, 'no repeat on the next step: one reminder per crossing');
    // 进展复位（节点移位）后重新越线：这次是短文案
    h.call('todo_write', { todos: [{ content: 'done-1', status: 'completed' }] }, ag);
    await tick(h, 2, ag);
    assert.equal(h.call('run_code', { code: 'z' }, ag), undefined);
    await h.request(ag, 1, 7);
    assert.equal(ag.notices.length, 2, 'a fresh crossing fires again');
    const third = ag.notices[1].data.message.content[0].text;
    assert.match(third, /^\[Warning\] \[exploration-guard\] \d+ step\(s\) since the last completed todo\. Update the todo list\. Act on this now to avoid tools being banned\.$/);
    assert.ok(!/Ways to reset the count/.test(third), 'long text appears once per session');
    assert.ok(third.length < first.length, 'later reminder is the short one');
    assert.equal(ag.notices[1].type, ag.notices[0].type, 'later reminder uses the same channel as the first');
    assert.match(third, /to avoid tools being banned/, 'the consequence rides on every reminder');
}



// 10e) 每个越线节点只注入一次；短提醒点名"把接下来要跑的步骤写成 todo"，具体约束指回首次长提醒
{
    const h = mount({ softSteps: 1, hardSteps: 9 });
    const ag = mkAgent();
    await tick(h, 2, ag);
    assert.equal(h.call('run_code', { code: 'x' }, ag), undefined);
    await h.request(ag, 1, 2); // 消费掉首次长文案
    assert.equal(ag.notices.length, 1);
    for (let i = 0; i < 3; i++) {
        await tick(h, 1, ag);
        assert.equal(h.call('run_code', { code: 'x' }, ag), undefined, 'run_code stays open');
        await h.request(ag, 1, 3 + i);
        assert.equal(ag.notices.length, 1, 'no repeated reminder inside one crossing (' + i + ')');
    }
    // 节点移位（真进展）后再越线：一次短提醒
    h.call('todo_write', { todos: [{ content: 'p1', status: 'completed' }] }, ag);
    await tick(h, 1, ag);
    assert.equal(h.call('run_code', { code: 'x' }, ag), undefined);
    await h.request(ag, 1, 8);
    assert.equal(ag.notices.length, 2, 'one reminder at the new node');
    const short = ag.notices[1].data.message.content[0].text;
    assert.match(short, /^\[Warning\] \[exploration-guard\] \d+ step\(s\) since the last completed todo\. Update the todo list\. Act on this now to avoid tools being banned\.$/, 'short reminder keeps the same warning marker and consequence');
    await tick(h, 1, ag);
    assert.equal(h.call('run_code', { code: 'x' }, ag), undefined);
    await h.request(ag, 1, 9);
    assert.equal(ag.notices.length, 2, 'silent until the next node');
}



// 10b) 软档下 run_code 照常开跑（它是唯一的模型直呼入口）
{
    const h = mount({ softSteps: 2, hardSteps: 4 });
    await tick(h, 3);
    assert.equal(h.call('run_code', { code: 'x' }, A), undefined, 'run_code opens at soft');
    assert.equal(h.call('read', { p: 1 }, A, { parent: { token: 'q' } }), undefined, 'and its nested calls still run');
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

// 12) hard 档只锁 run_code 本身；文案与原生拦截不同（不冒充嵌套拦截图）
{
    const h = mount({ softSteps: 2, hardSteps: 4 });
    await tick(h, 6);
    const reason = h.call('run_code', { code: 'x' }, A);
    assert.equal(typeof reason, 'string', 'run_code is closed at hard');
    // 锚：Owner 2026-11-15 定稿——硬阈值文案只管「已禁用 + 停止 loops + 短回报」，
    // 不再复述"别为解封而假完成"（软档长文案已讲过），也不冒充嵌套拦截图。
    assert.match(reason, /^\[exploration-guard\] The hard limit \(4 step\(s\)\) is reached\./);
    assert.match(reason, /run_code is disabled/);
    assert.match(reason, /report to the Owner in a short message/);
    assert.match(reason, /count resets on the next round and tool calls resume/);
    assert.ok(!/Nested calls are refused/.test(reason), 'PTC 文案不复用原生拦截措辞');
    assert.equal(h.call('todo_write', { todos: [] }, A), undefined, 'progress tools stay open');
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
// 收尾链（check/checks.py --op plugins）读末行 RESULT 判绿，缺行即判红——本文件必须自报计数。
// read/grep 整形（.md 大纲、.gd 成员表、编辑后验窗、grep 索引）已迁至 dsh-file-ops：
// 本插件只剩熔断，整形用例与开关都在那边的夹具里。
console.log('PASS dsh-exploration-guard: 15 guard fixtures');
console.log('RESULT run.mjs: pass=15 fail=0');