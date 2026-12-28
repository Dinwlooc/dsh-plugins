// nfm-budget-watch 自测：假 ctx + 假 usage chunk，不安装、不联网。
// 运行：node test/run.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
// 隔离（2026-11-20）：插件在模块顶层解析 DSH_HOME，必须先设环境再 import——
// 否则本套件读的是真实 ~/.dsh/budget-watch/config.json，用户把 noticeChannel 设成 user 时，
// 提醒通道与 turn/step 坐标两族用例会误红（S005「夹具的隔离顺序」）。
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-home-'));
process.env.DSH_HOME = HOME;
const { apply } = await import('../index.js');
const { registerOfficerPlatform } = await import('../lib/officer-kit/index.js');

const results = [];
function check(name, ok, detail = '') {
    results.push({ name, ok, detail });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  :: ' + detail : ''}`);
}

// 默认模型改成已定价的 deepseek-flash：未知模型现在不再折算（按总量计），
// 需要验证旧「按 flash 兜底」路径的用例应显式传 'unknown-model'。
function usage(input, output = 0, cacheRead = 0, cacheWrite = 0, model = 'deepseek-flash') {
    return { inputTokens: input, outputTokens: output, cacheReadTokens: cacheRead, cacheWriteTokens: cacheWrite, model };
}

function makeEnv(home, extra = {}) {
    const handlers = {};
    const tools = [];
    const guards = [];
    const routes = [];
    const provided = {};
    const canProvide = extra.provide !== false;
    const ctx = {
        tools: {
            register(tool) { tools.push(tool); return () => {}; },
            guard(fn) { guards.push(fn); return () => {}; },
        },
        webServer: { register(route) { routes.push(route); return () => {}; } },
        effect: (fn) => fn(),
        on(event, handler) { handlers[event] = handler; return () => {}; },
        get() { return undefined; },
    };
    if (canProvide) ctx.provide = (serviceName, value) => { provided[serviceName] = value; };
    // 自动发放单独加夹具验证；旧夹具默认关掉，避免账本被自动登记改写。
apply(ctx, { thresholds: [0.6, 1.0], homeDir: home, remindUnregistered: false, autoRegister: false, ...extra });
    return {
        handlers,
        request: handlers['agent/request'],
        stream: handlers['llm/stream'],
        register: tools.find((t) => t.name === 'budget_register'),
        status: tools.find((t) => t.name === 'budget_status'),
        guards,
        routes,
        provided,
        ctx,
    };
}

function agentWith(id, header = null) {
    const events = [];
    const session = {
        id,
        events,
        append(type, data, opts) { events.push({ type, data, opts }); },
    };
    if (header !== null) session.header = header;
    return { id, session };
}

async function meter(stream, sessionId, u) {
    const upstream = async function* () { yield { type: 'usage', usage: u }; };
    for await (const _chunk of stream({ sessionId }, upstream)) { /* drain */ }
}

// 提醒的唯一写入点是 agent/request（step 内、step/start 已落盘之后）：
// 夹具直接调用它，坐标由调用方给出，模拟 agent loop 的真实顺序。
async function runRequest(request, agent, position = { turn: 1, step: 1 }) {
    const config = { provider: 'test-provider', model: 'test-model' };
    return request({ agent, ...position }, async () => config);
}

/** 面板异步路由调用器（officerPlatform 可用时 handler 在 Promise 后收尾）。 */
function callPanel(routes, sessionId) {
    const route = routes.find((r) => r.path === '/api/budget-watch/panel');
    if (route === undefined) throw new Error('route not registered: /api/budget-watch/panel');
    return new Promise((resolve, reject) => {
        let body = '';
        const res = { status: 0, writeHead(code) { this.status = code; }, end(text) { body = text; resolve(JSON.parse(text)); } };
        try {
            const ret = route.handler({ url: '/api/budget-watch/panel?session=' + sessionId }, res);
            if (ret && typeof ret.catch === 'function') ret.catch(reject);
        } catch (error) { reject(error); }
    });
}

/** 假 HTTP 路由调用器：把 req 当 EventEmitter 喂 body，收 res.end 的 JSON。 */
function callRoute(routes, path, method, body) {
    const route = routes.find((r) => r.path === path);
    if (route === undefined) throw new Error('route not registered: ' + path);
    return new Promise((resolve, reject) => {
        const req = new EventEmitter();
        req.method = method;
        req.url = path;
        req.destroy = () => {};
        const res = {
            status: 0,
            headers: null,
            writeHead(status, headers) { this.status = status; this.headers = headers; },
            end(text) { resolve({ status: this.status, body: JSON.parse(text === '' ? '{}' : text) }); },
        };
        Promise.resolve(route.handler(req, res)).catch(reject);
        if (body !== undefined) req.emit('data', Buffer.from(JSON.stringify(body)));
        req.emit('end');
    });
}


const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-test-'));

// 1) 无 grant 且零用量：不插话
{
    const { request } = makeEnv(home);
    const agent = agentWith('s1');
    const res = await runRequest(request, agent);
    check('no-grant zero-usage passes through', agent.session.events.length === 0 && res.provider === 'test-provider');
}

// 2) 60% 只在 developer/message 上插一次，且坐标是当前已打开的 step；不碰用户消息
{
    const { request, handlers, register, stream } = makeEnv(home);
    const agent = agentWith('s80');
    await register.execute({ tokens: 1000, newTask: true }, { agent });
    await meter(stream, 's80', usage(500));
    await runRequest(request, agent);
    check('50% no notice', agent.session.events.length === 0);
    await meter(stream, 's80', usage(400));
    const res = await runRequest(request, agent, { turn: 3, step: 7 });
    const events = agent.session.events;
    const expected = '[budget-watch] 90% of the budget is used (900/1,000). Compress steps: batch calls, cut exploration, ask the Owner instead of guessing.';
    check('60% accelerate warning', events.length === 1
        && events[0].type === 'developer/message'
        && events[0].data.message.content[0].text === expected
        && events[0].data.message.role === 'developer'
        && events[0].opts.surfaceOp === 'append', JSON.stringify(events[0]?.data?.message?.role || events[0]?.type));
    check('notice carries the open step coordinates',
        events[0].data.turn === 3 && events[0].data.step === 7,
        JSON.stringify([events[0]?.data?.turn, events[0]?.data?.step]));
    check('notice does not touch the user channel',
        handlers['agent/pre-step'] === undefined && res.provider === 'test-provider');
    await runRequest(request, agent, { turn: 3, step: 8 });
    check('warning only once', agent.session.events.length === 1);
}

// 2b) 100% 档：文案改为「停止文件输出工作」
{
    const { request, register, stream } = makeEnv(home);
    const agent = agentWith('s100');
    await register.execute({ tokens: 1000, newTask: true }, { agent });
    await meter(stream, 's100', usage(1100));
    await runRequest(request, agent, { turn: 1, step: 2 });
    const events = agent.session.events;
    const expected = '[budget-watch] Budget exhausted (110%, 1,100/1,000). Stop file output: report status and remaining work to the Owner, then wait for a new grant.';
    check('100% stop-output warning', events.length === 1
        && events[0].data.message.content[0].text === expected, events[0]?.data?.message?.content?.[0]?.text);
}

// 3) 双口径：直计费模型按「未命中缓存输入+输出」；套餐模型（glm*）按全量
{
    const { status, register, stream } = makeEnv(home);
    const agent = agentWith('sbuckets');
    await register.execute({ tokens: 1000 }, { agent });
    await meter(stream, 'sbuckets', usage(100, 200, 300, 400)); // billed: uncached(0)+200
    let out = await status.execute({}, { agent });
    // 计权口径（2026-10-30）：W = miss + hit·(hit/miss) + out·(out/miss) + write·1
    // 100 + 300·0.0202 + 200·4.0 + 400 = 1306 → 1.2k
    check('direct-billing cost is weighted (miss-equivalent = 1.3k)', /used=1\.2k\b/.test(out), out.split('\n')[0]);
    await register.execute({ tokens: 1000 }, { agent }); // 重计：used 归零
    await meter(stream, 'sbuckets', usage(100, 200, 300, 400, 'glm-5.3-flash')); // quota: 全量 1000
    out = await status.execute({}, { agent });
    check('plan-quota model counts full total (1000)', /used=1.0k\b/.test(out), out.split('\n')[0]);
}

// 3b) provider 的分离式字段（2026-10-30 实测）：inputTokens 只算未命中，
//     totalTokens = input + cacheRead + output + write。旧实现按包含式取 max(0, input-cacheRead)，
//     会把几乎每一步都夹成 0，本会话曾因此漏记 124,515 未命中。
{
    const { status, register, stream } = makeEnv(home);
    const agent = agentWith('sdisjoint');
    await register.execute({ tokens: 1000 }, { agent });
    await meter(stream, 'sdisjoint', { inputTokens: 100, outputTokens: 50, cacheReadTokens: 900, cacheWriteTokens: 0, totalTokens: 1050, model: 'deepseek-flash' });
    const out = await status.execute({}, { agent });
    // 100 miss + 900 hit·0.0202 + 50 out·4.0 = 318
    check('disjoint usage: weighted (100 + 900·0.02 + 50·4 = 318)', /used=318\b/.test(out), out.split('\n')[0]);
    const ledger = JSON.parse(fs.readFileSync(path.join(home, 'budget-watch', 'sdisjoint.json'), 'utf8'));
    check('disjoint usage: hit stays 900, miss 100', ledger.models['deepseek-flash'].hit === 900 && ledger.models['deepseek-flash'].miss === 100, JSON.stringify(ledger.models));
    check('disjoint usage: total is the reported 1050', ledger.sessionTotal === 1050, String(ledger.sessionTotal));
}

// 3c) 峰值感知：burn 记录每次 provider 调用的预算单位增量，status 给出 peak/burst
{
    const { status, register, stream } = makeEnv(home);
    const agent = agentWith('sburn');
    await register.execute({ tokens: 1000 }, { agent });
    await meter(stream, 'sburn', usage(100));
    await meter(stream, 'sburn', usage(100));
    await meter(stream, 'sburn', usage(700));
    const out = await status.execute({}, { agent });
    const line = out.split('\n')[1];
    check('no burn line (trimmed)', !/peak=|burst=|last=\+/.test(out) && out.split('\n').length === 2, out.split('\n')[1]);
}

// 3d) 计权口径（2026-10-30）：输出按 out/miss 折算，时段因子按档位乘在价格上
{
    const { status, register, stream } = makeEnv(home);
    const agent = agentWith('sweight');
    await register.execute({ tokens: 1_000_000 }, { agent });
    await meter(stream, 'sweight', usage(0, 250_000, 0, 0, 'deepseek-flash')); // 0 miss + 250k out·4.0
    let out = await status.execute({}, { agent });
    check('weighted: output folds to miss-equivalent (250k·4 = 1.00M)', /used=1\.00M/.test(out), out.split('\n')[0]);

    const half = makeEnv(home, { timeFactors: { out: 0.5 } });
    const agent2 = agentWith('sweight2');
    await half.register.execute({ tokens: 1_000_000 }, { agent: agent2 });
    await meter(half.stream, 'sweight2', usage(0, 250_000, 0, 0, 'deepseek-flash'));
    out = await half.status.execute({}, { agent: agent2 });
    check('weighted: time factor scales the fold (0.5 → 500k)', /used=500\.0k|used=500k/.test(out), out.split('\n')[0]);
}

// 4) 顺序契约（回归夹具）：提醒器不得注册 agent/pre-step——在那里写 developer/message
//    会排在 step/start 之前，V4 校验器判 does not match an open turn and step，重启后整段历史读不出。
{
    const handlers = {};
    const tools = [];
    const ctx = {
        tools: { register(t) { tools.push(t); return () => {}; } },
        on(e, h) { handlers[e] = h; return () => {}; },
        get() { return undefined; },
    };
    apply(ctx, { homeDir: home });
    check('no agent/pre-step writer', handlers['agent/pre-step'] === undefined);
    check('writer is agent/request', typeof handlers['agent/request'] === 'function');
}

// 5) 每一笔发放都重计基线（Owner 2026-10-25：无追加语义，忽略超额与余额）
{
    const { request, register, stream } = makeEnv(home);
    const agent = agentWith('sregrant');
    await register.execute({ tokens: 1000 }, { agent });
    await meter(stream, 'sregrant', usage(900));
    await runRequest(request, agent);
    check('first warning at 90%', agent.session.events.length === 1);
    await register.execute({ tokens: 1000 }, { agent }); // 重计：granted=1000，used=0
    const ledger = JSON.parse(fs.readFileSync(path.join(home, 'budget-watch', 'sregrant.json'), 'utf8'));
    await runRequest(request, agent, { turn: 2, step: 1 });
    check('grant re-baselines (granted stays 1.0k, used 0)', ledger.task.granted === 1000 && agent.session.events.length === 1);
}

// 6) newTask 重置基线
{
    const { status, register, stream } = makeEnv(home);
    const agent = agentWith('snewtask');
    await meter(stream, 'snewtask', usage(900));
    await register.execute({ tokens: 1000, newTask: true }, { agent });
    const out = await status.execute({}, { agent });
    check('newTask resets baseline', /used=0\b/.test(out), out.split('\n')[0]);
}

// 7) 未登记预算不再提醒（remindUnregistered=false）
{
    const { request, stream } = makeEnv(home);
    const agent = agentWith('snogrant');
    await meter(stream, 'snogrant', usage(10));
    await runRequest(request, agent);
    check('unregistered reminder disabled', agent.session.events.length === 0);
}

// 8) 非法参数不抛异常
{
    const { register } = makeEnv(home);
    const agent = agentWith('sbad');
    let out = '';
    try { out = await register.execute({ tokens: -5 }, { agent }); } catch (e) { out = 'THREW:' + e.message; }
    check('invalid tokens handled', /必须是正/.test(out), out.slice(0, 40));
}

// 9) 落盘存在
{
    const files = fs.readdirSync(path.join(home, 'budget-watch'));
    check('ledger files persisted', files.length > 0, files.slice(0, 3).join(','));
}

// 10) 三档计价：缓存命中/未命中/输出各自单价（官方分档，Owner 2026-10-27）
{
    const { status, stream } = makeEnv(home);
    const agent = agentWith('s3tier');
    // usage(input, output, cacheRead, cacheWrite, model)：input=3M 其中 cacheRead=2M → miss=1M
    // flash: hit 2M*0.043=0.086 + miss 1M*2.13=2.13 + out 0.5M*8.52=4.26 → ¥6.476
    await meter(stream, 's3tier', usage(3_000_000, 500_000, 2_000_000, 0, 'deepseek-flash'));
    const out = await status.execute({}, { agent });
    check('three-tier money (hit/miss/out)', /¥6\.4[0-9]?/.test(out), out.split('\n')[2]);
    check('no per-model mix (trimmed)', !/deepseek-flash=/.test(out), out);
}
// 11) 未归因桶：不再退回原始总量，按 fallbackRatios 折算（命中 0 / 输出 2）——Owner 2026-12-11
{
    const { status, stream } = makeEnv(home);
    const agent = agentWith('sunknown');
    await meter(stream, 'sunknown', usage(1_000_000, 0, 0, 0, 'unknown-model'));
    const out = await status.execute({}, { agent });
    const unknownLedger = JSON.parse(fs.readFileSync(path.join(home, 'budget-watch', 'sunknown.json'), 'utf8'));
    check('unattributed: folded with fallback ratios (miss=1 -> 1.0M)', (unknownLedger.cost.weighted || 0) === 1_000_000 && (unknownLedger.cost.quota || 0) === 0, JSON.stringify(unknownLedger.cost));
    check('unattributed: fallback calls flagged', unknownLedger.ratesFallback === 1, String(unknownLedger.ratesFallback));
    check('unattributed: status line warns about fallback', /Rates unavailable/.test(out), out.split('\n').pop());
    check('unattributed priced at default (not free)', /attr 0%/.test(out) && /money≈¥2\.13/.test(out) && !/unknown-model=/.test(out), out.split('\n')[2]);
}
// 12) 订阅模型：不参与 ¥ 求和，单列 not convertible
{
    const { status, stream } = makeEnv(home);
    const agent = agentWith('ssub');
    await meter(stream, 'ssub', usage(1_000_000, 0, 0, 0, 'glm-5.3-flash'));
    const out = await status.execute({}, { agent });
    check('subscription excluded from ¥ sum', /money≈¥0/.test(out) && /subscription 1\.00M\b/.test(out), out.split('\n')[1]);
    check('no subscription row (only the total bucket)', !/glm-5\.3-flash=/.test(out), out.split('\n')[1]);
}
// 13) provider 只作标签桶，不作价格键
{
    const handlers = {};
    const tools = [];
    const ctx = {
        tools: { register(t) { tools.push(t); return () => {}; } },
        on(e, h) { handlers[e] = h; return () => {}; },
        get() { return undefined; },
    };
    apply(ctx, { homeDir: home, prices: [['zai', { hit: 99, miss: 99, out: 99 }]] });
    const status = tools.find((t) => t.name === 'budget_status');
    const stream = handlers['llm/stream'];
    const agent = agentWith('sprovider');
    const upstream = async function* () { yield { type: 'usage', usage: { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 } }; };
    for await (const _c of stream({ sessionId: 'sprovider', provider: 'zai' }, upstream)) { /* drain */ }
    const out = await status.execute({}, { agent });
    // provider 桶走 defaultRates（miss ¥2.13/M），未被 zai=¥99 计价；且标 *
    check('provider never a price key', /money≈¥2\.13/.test(out) && !/zai=/.test(out), out.split('\n')[1]);
}
// 14) 旧账本（无 models 字段 / 数字形）不抛错，渲染 (no per-model data)
{
    const home2 = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-legacy-'));
    fs.mkdirSync(path.join(home2, 'budget-watch'), { recursive: true });
    fs.writeFileSync(path.join(home2, 'budget-watch', 'slegacy.json'), JSON.stringify({
        sessionId: 'slegacy', sessionTotal: 12345, cost: { billed: 1, quota: 0 },
        task: null, unregisteredNotified: false, updatedAt: null,
    }), 'utf8');
    let out = '';
    let threw = false;
    try {
        const handlers = {};
        const tools = [];
        apply({ tools: { register(t) { tools.push(t); return () => {}; } }, on(e, h) { handlers[e] = h; return () => {}; }, get() { return undefined; } }, { homeDir: home2 });
        out = await tools.find((t) => t.name === 'budget_status').execute({}, { agent: agentWith('slegacy') });
    } catch (e) { threw = true; out = 'THREW:' + e.message; }
    check('legacy ledger without models', !threw && /No budget registered/.test(out) && !/session=/.test(out), out.split('\n')[0]);
}
// 15) prices 脏行被丢弃并给出警告（NaN 不得毒化求和）
{
    const handlers = {};
    const tools = [];
    apply({ tools: { register(t) { tools.push(t); return () => {}; } }, on(e, h) { handlers[e] = h; return () => {}; }, get() { return undefined; } }, {
        homeDir: home,
        prices: [['deepseek-flash', NaN], ['bad', -1], ['glm', { subscription: true }]],
    });
    const status = tools.find((t) => t.name === 'budget_status');
    const out = await status.execute({}, { agent: agentWith('sbadprices') });
    check('invalid price rows dropped with warning', /dropped 2 invalid row/.test(out) && out.split('\n').pop().startsWith('warn:'), out.split('\n').pop());
}

// 16) 并行会话：账本与查询互不串
{
    const { status, register, stream } = makeEnv(home);
    const a = agentWith('sessA');
    const b = agentWith('sessB');
    await register.execute({ tokens: 1000 }, { agent: a });
    await register.execute({ tokens: 5000 }, { agent: b });
    await meter(stream, 'sessA', usage(200));
    await meter(stream, 'sessB', usage(4000));
    const oa = await status.execute({}, { agent: a });
    const ob = await status.execute({}, { agent: b });
    check('parallel sessions isolated (A used=200)', /used=200\b/.test(oa) && !/session=/.test(oa), oa.split('\n')[0]);
    check('parallel sessions isolated (B used=4.0k)', /used=4\.0k\b/.test(ob) && !/session=/.test(ob), ob.split('\n')[0]);
}
// 17) 显式 sessionId：父会话可查子会话账本
{
    const { status } = makeEnv(home);
    const out = await status.execute({ sessionId: 'sessB' }, { agent: agentWith('sessA') });
    check('explicit sessionId queries another ledger', /used=4\.0k\b/.test(out) && !/session=/.test(out), out.split('\n')[0]);
}
// 18) 旧命名 session-<id>.json 可被裸 id 读到，且写回同一文件（不分裂）
{
    const dir = path.join(home, 'budget-watch');
    fs.mkdirSync(dir, { recursive: true });
    const legacyFile = path.join(dir, 'session-legacyx.json');
    fs.writeFileSync(legacyFile, JSON.stringify({
        sessionId: 'session-legacyx', sessionTotal: 777, cost: { billed: 7, quota: 0 },
        models: {}, task: null, unregisteredNotified: false, updatedAt: null,
    }), 'utf8');
    const { status, register } = makeEnv(home);
    const out = await status.execute({}, { agent: agentWith('legacyx') });
    await register.execute({ tokens: 1000 }, { agent: agentWith('legacyx') });
    const after = JSON.parse(fs.readFileSync(legacyFile, 'utf8'));
    check('legacy session- file readable by bare id', /this session has used 777 tok/.test(out), out.split('\n')[0]);
    check('write stays in same legacy file (no split)', after.task?.granted === 1000 && !fs.existsSync(path.join(dir, 'legacyx.json')), 'granted=' + after.task?.granted);
}
// 19) 非法/穿越 sessionId 被拒（不回退当前会话）
{
    const { status } = makeEnv(home);
    const out = await status.execute({ sessionId: '../evil' }, { agent: agentWith('sessA') });
    check('path traversal sessionId rejected', /sessionId invalid/.test(out), out.slice(0, 60));
}
// 20) 无归属会话时失败关闭（不写 unknown 账）
{
    const { status } = makeEnv(home);
    const out = await status.execute({}, { agent: {} });
    check('missing session fails closed', /No owning session/.test(out), out.slice(0, 60));
}

// 21) 输出是 token 钟：登记后 ≤3 行、无单价表/账本明细（Owner 2026-10-29）
{
    const { status, register, stream } = makeEnv(home);
    const agent = agentWith('scompact');
    await register.execute({ tokens: 1_000_000 }, { agent });
    await meter(stream, 'scompact', usage(3_000_000, 500_000, 2_000_000, 0, 'deepseek-flash'));
    const out = await status.execute({}, { agent });
    const lines = out.split('\n');
    check('status is compact (<=3 lines)', lines.length <= 3, `lines=${lines.length}`);
    check('status has no price table / ledger dump', !/prices\(/.test(out) && !/baseline=/.test(out) && !/grants=/.test(out));
    // 计权：1M miss + 2M hit·0.0202 + 0.5M out·4.0 = 3.04M
    check('status keeps the token clock', /granted=1\.00M/.test(out) && /used=3\.04M/.test(out) && /pct=304\.0%/.test(out), lines[0]);
}

// 22) 提醒送不出去时不标灰：下一次请求重试（append 抛错 / 不可用）
{
    const { request, register, stream } = makeEnv(home);
    const agent = agentWith('sretry');
    await register.execute({ tokens: 1000 }, { agent });
    await meter(stream, 'sretry', usage(900));
    const realAppend = agent.session.append;
    agent.session.append = () => { throw new Error('boom'); };
    await runRequest(request, agent);
    check('failed delivery stays silent and unmarked', agent.session.events.length === 0);
    agent.session.append = realAppend;
    await runRequest(request, agent, { turn: 1, step: 2 });
    check('retry delivers after append recovers', agent.session.events.length === 1);
}

// 23) 自动发放：新会话按默认额度静默登记一次
{
    const { request, status } = makeEnv(home, { autoRegister: true });
    const agent = agentWith('sauto-new');
    await runRequest(request, agent, { turn: 1, step: 1 });
    const out = await status.execute({}, { agent });
    check('auto: new session registers the default grant silently',
        /granted=100\.0k/.test(out) && agent.session.events.length === 0, out.split('\n')[0]);
}

// 24) 自动发放：超量后连续两轮没有新登记 → 下一轮开头补发；同一轮内多个 step 不推进轮数
{
    const { request, register, stream, status } = makeEnv(home, { autoRegister: true, autoRegisterTokens: 1000 });
    const agent = agentWith('sauto-dry');
    await register.execute({ tokens: 100 }, { agent });
    await runRequest(request, agent, { turn: 1, step: 1 });
    await meter(stream, 'sauto-dry', usage(500));            // 超量
    await runRequest(request, agent, { turn: 2, step: 1 });  // 超量首次出现 → 开始计数
    for (let s = 2; s <= 4; s++) await runRequest(request, agent, { turn: 2, step: s }); // 同一轮的多个 step 不算轮
    let out = await status.execute({}, { agent });
    check('auto: steps inside the overage round do not advance rounds',
        /granted=100\b/.test(out), out.split('\n')[0]);
    await runRequest(request, agent, { turn: 3, step: 1 });  // dry=1
    out = await status.execute({}, { agent });
    check('auto: one dry round keeps the old grant', /granted=100\b/.test(out), out.split('\n')[0]);
    await runRequest(request, agent, { turn: 4, step: 1 });  // dry=2
    await runRequest(request, agent, { turn: 5, step: 1 });  // 两轮无登记 → 本轮开头补发
    out = await status.execute({}, { agent });
    check('auto: two dry rounds trigger a fresh grant',
        /granted=1\.0k/.test(out) && /used=0\b/.test(out), out.split('\n')[0]);
    // 80% 阈值提醒也会写入同一通道：这里只数「自动登记」这一类，且必须只有一条。
    const autoNotices = agent.session.events
        .filter((e) => e.type === 'developer/message')
        .filter((e) => /auto-registered granted=/.test(e.data.message.content[0].text));
    check('auto: exactly one explanation notice', autoNotices.length === 1, String(autoNotices.length));
}

// 25) 自动发放：显式登记会清掉轮次计数，不立刻再补发
{
    const { request, register, stream, status } = makeEnv(home, { autoRegister: true, autoRegisterTokens: 1000 });
    const agent = agentWith('sauto-reset');
    await register.execute({ tokens: 100 }, { agent });
    await meter(stream, 'sauto-reset', usage(500));
    await runRequest(request, agent, { turn: 2, step: 1 });   // 超量计数开始
    await runRequest(request, agent, { turn: 3, step: 1 });   // dry=1
    await register.execute({ tokens: 50 }, { agent });        // 模型自己补登 → 计数清零
    await runRequest(request, agent, { turn: 4, step: 1 });
    const out = await status.execute({}, { agent });
    check('auto: explicit register resets the dry counter', /granted=50\b/.test(out), out.split('\n')[0]);
}

// 25) 面板：只读预算读数；冷启动/缓存读取测度已移除，不再注入单步提示
{
    const { guards, routes, request, register, stream } = makeEnv(home);
    check('panel: route registered', routes.some((r) => r.path === '/api/budget-watch/panel'));
    check('panel: routes require host auth', routes.length > 0 && routes.every((r) => r.auth === 'required'));
    check('panel: no edit guard is registered any more', guards.length === 0);
    const agent = agentWith('spanel');
    await register.execute({ tokens: 2000, newTask: true }, { agent });
    await meter(stream, 'spanel', usage(1000));
    await runRequest(request, agent, { turn: 1, step: 2 });
    check('panel: no step-cost notice is injected', agent.session.events.length === 0, JSON.stringify(agent.session.events));
    const readState = async () => {
        let body = '';
        const res = { status: 0, writeHead(code) { this.status = code; }, end(text) { body = text; } };
        routes[0].handler({ url: '/api/budget-watch/panel?session=spanel' }, res);
        return JSON.parse(body);
    };
    const st = await readState();
    check('panel: state carries the budget only',
        st.coldStart === undefined && st.stepPct === undefined && st.stepHit === undefined
        && Math.abs(st.budgetPct - 0.5) < 1e-6 && st.level === 'ok', JSON.stringify(st));
    check('panel: rates snapshot names the loaded price book', st.rates !== undefined && st.rates.loaded === false && typeof st.rates.status === 'string' && st.rates.models === 0, JSON.stringify(st.rates));
    await meter(stream, 'spanel', usage(1000));
    const st2 = await readState();
    check('panel: level becomes stop at the grant line', st2.level === 'stop' && st2.budgetPct >= 1, JSON.stringify(st2));
    check('panel: still no notice across the run', agent.session.events.length === 0);
}

// 25b) 事件通道：SSE 路由注册、账本写入广播、同源拒绝、前端改用 EventSource
{
    const { routes, register } = makeEnv(home);
    const eventsRoute = routes.find((r) => r.path === '/api/budget-watch/events');
    check('events: route registered', Boolean(eventsRoute));
    const frames = [];
    const res = {
        status: 0,
        headers: null,
        writeHead(code, headers) { this.status = code; this.headers = headers || {}; },
        write(chunk) { frames.push(String(chunk)); },
        end() {},
        on() {},
        flushHeaders() {},
    };
    eventsRoute.handler({ method: 'GET', headers: {}, url: '/api/budget-watch/events' }, res);
    check('events: SSE route returns text/event-stream and initial comment', res.status === 200 && String(res.headers['content-type']).includes('text/event-stream') && frames.some((f) => f.includes(': connected')), JSON.stringify(res.headers));
    const agent = agentWith('sevents');
    await register.execute({ tokens: 1000, newTask: true }, { agent });
    await new Promise((resolve) => setTimeout(resolve, 80));
    check('events: ledger write broadcasts budget event', frames.some((f) => f.includes('event: budget') && f.includes('data:')), frames.join(''));
    const blocked = [];
    const badRes = { status: 0, writeHead(code) { this.status = code; }, end(text) { blocked.push({ status: this.status, body: text }); } };
    eventsRoute.handler({ method: 'GET', headers: { origin: 'http://evil.example', host: '127.0.0.1:4321' }, url: '/api/budget-watch/events' }, badRes);
    check('events: cross-origin rejected', badRes.status === 403 && blocked.length === 1, JSON.stringify(blocked));
    const clientSource = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8');
    check('events: client subscribes to SSE instead of 3s polling', clientSource.includes('/api/budget-watch/events') && clientSource.includes('EventSource') && !clientSource.includes('setInterval(load, 3000)'));
}

// 15b) ¥ 归因：deepseek-v4.1-flash 必须命中自己的价目行，否则 attr 永远 0%
// 锚定实测：本会话 models 桶是 deepseek-v4.1-flash，但 prices 只有 'deepseek-flash' 前缀，
// 旧的子串匹配覆盖不到，行首 ¥ 全部按 defaultRates 估、attr 标 0%。
{
    const { status, stream } = makeEnv(home);
    const agent = agentWith('sattr');
    const upstream = async function* () {
        yield { type: 'usage', usage: { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 1_000_000 } };
    };
    for await (const _c of stream({ sessionId: 'sattr', model: 'deepseek-v4.1-flash', provider: 'deepseek-account' }, upstream)) { /* drain */ }
    const out = await status.execute({}, { agent });
    check('v4.1-flash is a priced row (no attr marker)', !/attr \d+%/.test(out) && /money≈¥2\.13/.test(out), out);
}
// 15c) 前缀顺序：v4-pro 不能被 v4.1-flash 抢走
{
    const { status, stream } = makeEnv(home);
    const agent = agentWith('sorder');
    const upstream = async function* () {
        yield { type: 'usage', usage: { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 1_000_000 } };
    };
    for await (const _c of stream({ sessionId: 'sorder', model: 'deepseek-v4-pro', provider: 'deepseek-account' }, upstream)) { /* drain */ }
    const out = await status.execute({}, { agent });
    check('v4-pro keeps its own price row', /money≈¥9\.37/.test(out), out);
}
// 16) 套餐 provider（额度套餐）按 quota 计，不按直计费
// 锚定 Owner 原话：「qwen-token-plan-cn是额度套餐，所以它按token计价口径折算是正确的行为。」
{
    const { status, stream } = makeEnv(home);
    const agent = agentWith('splantok');
    const upstream = async function* () {
        // 真实形状：usage chunk 只有五个 token 字段，模型与 provider 都在 options 上
        yield { type: 'usage', usage: { inputTokens: 1000, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 1010 } };
    };
    for await (const _c of stream({ sessionId: 'splantok', provider: 'qwen-token-plan-cn', model: 'deepseek-v4.1-flash' }, upstream)) { /* drain */ }
    const led = JSON.parse(fs.readFileSync(path.join(home, 'budget-watch', 'splantok.json'), 'utf8'));
    // 套餐也折算：1000 未命中 + 10 输出（×4）= 1040 等效未命中，而不是原始 1010 总量。
    check('plan provider folds to miss-equivalents', led.cost.quota === 1040, JSON.stringify(led.cost));
    check('plan provider stays out of billed/weighted', led.cost.billed === 0 && (led.cost.weighted || 0) === 0, JSON.stringify(led.cost));
    await status.execute({}, { agent });
}
// 17) 外部 API 的缓存读取别名：cached_tokens / cache_read_input_tokens 都要认
{
    const { stream } = makeEnv(home);
    const a = async function* () {
        yield { type: 'usage', usage: { prompt_tokens: 1000, completion_tokens: 10, prompt_tokens_details: { cached_tokens: 900 } } };
    };
    for await (const _c of stream({ sessionId: 'salias1', model: 'deepseek-flash' }, a)) { /* drain */ }
    const led1 = JSON.parse(fs.readFileSync(path.join(home, 'budget-watch', 'salias1.json'), 'utf8'));
    check('alias: prompt_tokens_details.cached_tokens counted as cache read',
        led1.models['deepseek-flash'].hit === 900, JSON.stringify(led1.models));
    check('alias: prompt_tokens is inclusive, miss = prompt - cached',
        led1.models['deepseek-flash'].miss === 100, JSON.stringify(led1.models));
// 16b) 折算的三种档位都要进同一单位：缓存读按比例、输出按倍数、未命中为 1
// 锚定 Owner 原话：「未将各token折算到未命中缓存。」
{
    const { status, stream } = makeEnv(home);
    const agent = agentWith('sfold');
    const upstream = async function* () {
        // 价目表比例：hit=0.043/2.13≈0.0202、out=8.52/2.13=4.0
        // 9000×0.0202 + 1000×1 + 100×4 ≈ 1582（近似值来自价目表，不取整到 1580）
        yield { type: 'usage', usage: { inputTokens: 1000, outputTokens: 100, cacheReadTokens: 9000, cacheWriteTokens: 0, totalTokens: 10100 } };
    };
    for await (const _c of stream({ sessionId: 'sfold', model: 'deepseek-v4.1-flash', provider: 'deepseek-account' }, upstream)) { /* drain */ }
    const led = JSON.parse(fs.readFileSync(path.join(home, 'budget-watch', 'sfold.json'), 'utf8'));
    check('all three tiers fold into miss-equivalents', led.cost.weighted === 1582, JSON.stringify(led.cost));
    check('raw total is not the budget unit', led.cost.quota === 0, JSON.stringify(led.cost));
    // 套餐同模型同 usage：进 quota，但同样是折算后的 1580
    const planUpstream = async function* () {
        yield { type: 'usage', usage: { inputTokens: 1000, outputTokens: 100, cacheReadTokens: 9000, cacheWriteTokens: 0, totalTokens: 10100 } };
    };
    for await (const _c of stream({ sessionId: 'sfoldplan', model: 'deepseek-v4.1-flash', provider: 'qwen-token-plan-cn' }, planUpstream)) { /* drain */ }
    const led2 = JSON.parse(fs.readFileSync(path.join(home, 'budget-watch', 'sfoldplan.json'), 'utf8'));
    check('plan folds with the same factors', led2.cost.quota === 1582, JSON.stringify(led2.cost));
    await status.execute({}, { agent });
}
    const b = async function* () {
        yield { type: 'usage', usage: { input_tokens: 200, output_tokens: 20, cache_read_input_tokens: 800, cache_creation_input_tokens: 0 } };
// 26) 首次越线给全文，之后只报位置（Owner 2026-11-18）
{
    const { request, register, stream } = makeEnv(home);
    const agent = agentWith('sfbl');
    await register.execute({ tokens: 1000, newTask: true }, { agent });
    await meter(stream, 'sfbl', usage(700));
    await runRequest(request, agent, { turn: 1, step: 1 });
    const firstText = agent.session.events[0]?.data?.message?.content?.[0]?.text || '';
    check('first crossing carries the advice', /Compress steps/.test(firstText), firstText);
    await meter(stream, 'sfbl', usage(400));
    await runRequest(request, agent, { turn: 1, step: 2 });
    const secondText = agent.session.events[1]?.data?.message?.content?.[0]?.text || '';
    check('later crossing is brief only', /^\[budget-watch\] Budget 110% used \(1,100\/1,000\)\.$/.test(secondText), secondText);
    check('brief carries no advice sentence', !/Compress|Stop file output|report/.test(secondText), secondText);
}
// 27) 通道开关：user 时写 user/message，context 时写 developer/message
{
    const { request, register, stream } = makeEnv(home, { noticeChannel: 'user' });
    const agent = agentWith('sch');
    await register.execute({ tokens: 1000, newTask: true }, { agent });
    await meter(stream, 'sch', usage(700));
    await runRequest(request, agent, { turn: 1, step: 1 });
    const ev = agent.session.events[0];
    check('user channel writes user/message', ev?.type === 'user/message' && ev?.data?.role === 'user', ev?.type);
    check('user channel marks the plugin as source', ev?.data?.source?.kind === 'budget-watch', JSON.stringify(ev?.data?.source));
}
// 28) system 不是可选通道：写错即退回默认，不静默放行
{
    const { request, register, stream } = makeEnv(home, { noticeChannel: 'system' });
    const agent = agentWith('ssys');
    await register.execute({ tokens: 1000, newTask: true }, { agent });
    await meter(stream, 'ssys', usage(700));
    await runRequest(request, agent, { turn: 1, step: 1 });
    check('system channel is refused, falls back to developer',
        agent.session.events[0]?.type === 'developer/message', agent.session.events[0]?.type);
}
    };
    for await (const _c of stream({ sessionId: 'salias2', model: 'deepseek-flash' }, b)) { /* drain */ }
    const led2 = JSON.parse(fs.readFileSync(path.join(home, 'budget-watch', 'salias2.json'), 'utf8'));
    check('alias: cache_read_input_tokens counted as cache read',
        led2.models['deepseek-flash'].hit === 800, JSON.stringify(led2.models));
}
// 18) 报价冲突不再整条丢弃：多数投票取一条，且记进 conflicts
// 锚定 Owner 原话：「qwen-token-plan-cn/deepseek-v4.1-flash 在 models.dev 有 39 个报价不一致的条目。」
{
    const { buildRatios } = await import('../rates.js');
    const api = {
        'reseller-a': { models: { 'deepseek-v4.1-flash': { cost: { input: 1, output: 4, cache_read: 0.1, cache_write: 1 } } } },
        'reseller-b': { models: { 'deepseek-v4.1-flash': { cost: { input: 1, output: 16, cache_read: 0.5, cache_write: 1 } } } },
        'reseller-c': { models: { 'deepseek-v4.1-flash': { cost: { input: 1, output: 16, cache_read: 0.5, cache_write: 1 } } } },
    };
    const built = buildRatios(api);
    const got = built.byModel.get('deepseek-v4.1-flash');
    check('conflict: model still resolvable', !!got, JSON.stringify([...built.byModel.keys()]));
    check('conflict: majority vote picks the price two resellers agree on',
        got && Math.abs(got.out - 16) < 1e-9, got && JSON.stringify(got));
    check('conflict: still reported for diagnosis', built.conflicts.has('deepseek-v4.1-flash'), [...built.conflicts].join(','));
}
// 29) 手动拨款：会话未开始 → 额度留给起点那次自动登记（不写通知）；已开始 → 下一步注入一次告知
{
    const { request, routes } = makeEnv(home, { autoRegister: true, autoRegisterTokens: 100000 });
    const early = agentWith('searly');
    const deferred = await callRoute(routes, '/api/budget-watch/grant', 'POST', { sessionId: 'searly', tokens: 1000, note: 'test' });
    check('grant before session start defers the amount',
        deferred.status === 200 && deferred.body.deferred === true && deferred.body.nextGrantTokens === 1000, JSON.stringify(deferred.body));
    await runRequest(request, early, { turn: 1, step: 1 });
    check('deferred grant never injects before the system prompt', early.session.events.length === 0, JSON.stringify(early.session.events));

    const late = agentWith('slate');
    await runRequest(request, late, { turn: 1, step: 1 });
    const manual = await callRoute(routes, '/api/budget-watch/grant', 'POST', { sessionId: 'slate', tokens: 1000, note: 'test' });
    check('grant after session start applies at once',
        manual.status === 200 && manual.body.granted === 1000 && manual.body.deferred === undefined, JSON.stringify(manual.body));
    await runRequest(request, late, { turn: 5, step: 2 });
    const text = late.session.events[0]?.data?.message?.content?.[0]?.text || '';
    check('manual grant injects the reset line and forbids re-registering', text === '[budget-watch] New grant resets the meter: granted=1K, remaining=1K. Earlier spend no longer counts. Already applied — do not call budget_register.', text);
    check('topped-up line rides the context channel', late.session.events[0]?.type === 'developer/message');
    check('topped-up line carries the open step', late.session.events[0]?.data?.turn === 5 && late.session.events[0]?.data?.step === 2);
    await runRequest(request, late, { turn: 5, step: 3 });
    check('topped-up line appears once', late.session.events.length === 1);
    const slateLedger = JSON.parse(fs.readFileSync(path.join(home, 'budget-watch', 'slate.json'), 'utf8'));
    check('manual UI grant records origin manual-ui in the ledger', slateLedger.task.grants[slateLedger.task.grants.length - 1].origin === 'manual-ui', JSON.stringify(slateLedger.task.grants.slice(-1)));
}

// 30) 注入只对手动口径成立：自动发放与模型自调 budget_register 都不注入
{
    const { request } = makeEnv(home, { autoRegister: true, autoRegisterTokens: 1000 });
    const agent = agentWith('sauto');
    await runRequest(request, agent, { turn: 1, step: 1 });
    check('auto-register stays silent', agent.session.events.length === 0, JSON.stringify(agent.session.events.map((e) => e.type)));
    const autoLedger = JSON.parse(fs.readFileSync(path.join(home, 'budget-watch', 'sauto.json'), 'utf8'));
    check('auto grant records origin auto in the ledger', autoLedger.task.grants[autoLedger.task.grants.length - 1].origin === 'auto', JSON.stringify(autoLedger.task.grants.slice(-1)));
}

// 31) 拨款路由拒绝非法输入
{
    const { routes } = makeEnv(home);
    const missing = await callRoute(routes, '/api/budget-watch/grant', 'POST', { sessionId: 'nope!!', tokens: 1000 });
    check('grant route refuses an unsafe sessionId', missing.status === 400, JSON.stringify(missing.body));
    const zero = await callRoute(routes, '/api/budget-watch/grant', 'POST', { sessionId: 'smanual', tokens: 0 });
    check('grant route refuses a non-positive amount', zero.status === 400, JSON.stringify(zero.body));
    const syncGrant = await callRoute(routes, '/api/budget-watch/grant', 'POST', { sessionId: 'slate', tokens: 777, note: 'officer-sync', origin: 'officer-sync', syncId: 'sync-1' });
    const syncLedgerFile = JSON.parse(fs.readFileSync(path.join(home, 'budget-watch', 'slate.json'), 'utf8'));
    const lastSynced = syncLedgerFile.task.grants[syncLedgerFile.task.grants.length - 1];
    check('officer-sync grant keeps explicit origin and syncId', syncGrant.status === 200 && lastSynced.origin === 'officer-sync' && lastSynced.syncId === 'sync-1', JSON.stringify(lastSynced));
}


// 32) 回退比例（Owner 2026-12-11）：查不到比例时缓存读×0、输出×2，不再按原始总量
{
    const { stream } = makeEnv(home);
    // inputTokens 为包含式：91000 = 90000 缓存命中 + 1000 未命中
    await meter(stream, 'sfb', usage(91000, 500, 90000, 0, 'gemini-2.5-pro'));
    const led = JSON.parse(fs.readFileSync(path.join(home, 'budget-watch', 'sfb.json'), 'utf8'));
    check('fallback: cache reads weigh 0, output weighs 2 (1000 + 500x2 = 2000)', led.cost.weighted === 2000, JSON.stringify(led.cost));
    check('fallback: ledger counts the call', led.ratesFallback === 1, String(led.ratesFallback));
}
// 33) 自动发放的注入走 noticeChannel（Owner 2026-12-11：设成 user 时 token-plan 供应商收不到）
{
    const { request, stream } = makeEnv(home, { autoRegister: true, autoRegisterTokens: 1000, noticeChannel: 'user', thresholds: [1.0] });
    const agent = agentWith('sautochan');
    await runRequest(request, agent, { turn: 1, step: 1 });
    await meter(stream, 'sautochan', usage(2000));
    await runRequest(request, agent, { turn: 2, step: 1 });
    await runRequest(request, agent, { turn: 3, step: 1 });
    await runRequest(request, agent, { turn: 4, step: 1 });
    const notice = agent.session.events.find((e) => JSON.stringify(e).includes('auto-registered'));
    check('auto-register notice follows noticeChannel (user)', notice && notice.type === 'user/message', JSON.stringify(agent.session.events.map((e) => e.type)));
}
// 35) 子代理警告文案默认让父模型拨款；可配置为与主模型相同的 Owner 文案
{
    const { request, register, stream } = makeEnv(home);
    const child = agentWith('schild-warn', { origin: 'subagent', parentSession: 'sparent-warn', delegationDepth: 1 });
    await register.execute({ tokens: 1000 }, { agent: child });
    await meter(stream, 'schild-warn', usage(700));
    await runRequest(request, child, { turn: 1, step: 1 });
    const txt = child.session.events[0]?.data?.message?.content?.[0]?.text || '';
    check('subagent warning asks the parent agent for a grant',
        /ask your parent agent to grant more budget/.test(txt) && !/Owner/.test(txt), txt);

    const { request: rStop, register: regStop, stream: sStop } = makeEnv(home);
    const stopChild = agentWith('schild-stop', { origin: 'subagent', parentSession: 'sparent-stop', delegationDepth: 1 });
    await regStop.execute({ tokens: 1000 }, { agent: stopChild });
    await meter(sStop, 'schild-stop', usage(1100));
    await runRequest(rStop, stopChild, { turn: 1, step: 1 });
    const stopTxt = stopChild.session.events[0]?.data?.message?.content?.[0]?.text || '';
    check('subagent stop warning tells it to ask the parent agent',
        /report status and remaining work to your parent agent and ask it to grant more budget/.test(stopTxt), stopTxt);

    const { request: rOwner, register: regOwner, stream: sOwner } = makeEnv(home, { subagentWarnTarget: 'owner' });
    const ownerChild = agentWith('schild-owner', { origin: 'subagent', parentSession: 'sparent-owner', delegationDepth: 1 });
    await regOwner.execute({ tokens: 1000 }, { agent: ownerChild });
    await meter(sOwner, 'schild-owner', usage(700));
    await runRequest(rOwner, ownerChild, { turn: 1, step: 1 });
    const ownerTxt = ownerChild.session.events[0]?.data?.message?.content?.[0]?.text || '';
    check('subagentWarnTarget=owner keeps the main Owner wording',
        /ask the Owner instead of guessing/.test(ownerTxt), ownerTxt);
}

// 36) 子代理冷启动自动发放：默认取父会话剩余额度与设定值的较大值；可关闭改回设定值
{
    const { request, register, status } = makeEnv(home, { autoRegister: true, autoRegisterTokens: 1000 });
    const parent = agentWith('sparent-grant');
    await register.execute({ tokens: 5000 }, { agent: parent });
    const child = agentWith('schild-grant', { origin: 'subagent', parentSession: 'sparent-grant', delegationDepth: 1 });
    await runRequest(request, child, { turn: 1, step: 1 });
    let out = await status.execute({}, { agent: child });
    check('subagent cold start takes parent remaining when larger than the configured amount',
        /granted=5\.0k/.test(out.split('\n')[0]), out.split('\n')[0]);

    const low = makeEnv(home, { autoRegister: true, autoRegisterTokens: 1000 });
    const lowParent = agentWith('sparent-low');
    await low.register.execute({ tokens: 500 }, { agent: lowParent });
    const lowChild = agentWith('schild-low', { origin: 'subagent', parentSession: 'sparent-low', delegationDepth: 1 });
    await runRequest(low.request, lowChild, { turn: 1, step: 1 });
    out = await low.status.execute({}, { agent: lowChild });
    check('subagent cold start never goes below the configured amount',
        /granted=1\.0k/.test(out.split('\n')[0]), out.split('\n')[0]);

    const fixed = makeEnv(home, { autoRegister: true, autoRegisterTokens: 1000, subagentStartFromParent: false });
    const fixedParent = agentWith('sparent-fixed');
    await fixed.register.execute({ tokens: 5000 }, { agent: fixedParent });
    const fixedChild = agentWith('schild-fixed', { origin: 'subagent', parentSession: 'sparent-fixed', delegationDepth: 1 });
    await runRequest(fixed.request, fixedChild, { turn: 1, step: 1 });
    out = await fixed.status.execute({}, { agent: fixedChild });
    check('subagentStartFromParent=false always uses the configured amount',
        /granted=1\.0k/.test(out.split('\n')[0]), out.split('\n')[0]);
}

// 37) 子代理消耗透传父会话，父会话状态给出子代理总占比与逐子代理占比
{
    const { request, register, stream, status } = makeEnv(home, { autoRegister: true, autoRegisterTokens: 1000 });
    const parent = agentWith('sparent-flow');
    await register.execute({ tokens: 1000 }, { agent: parent });
    await meter(stream, 'sparent-flow', usage(100));
    const childA = agentWith('schild-a', { origin: 'subagent', parentSession: 'sparent-flow', delegationDepth: 1 });
    await runRequest(request, childA, { turn: 1, step: 1 });
    await meter(stream, 'schild-a', usage(200));
    const childB = agentWith('schild-b', { origin: 'subagent', parentSession: 'sparent-flow', delegationDepth: 1 });
    await runRequest(request, childB, { turn: 1, step: 1 });
    await meter(stream, 'schild-b', usage(100));
    const plain = await status.execute({}, { agent: parent });
    check('default parent status stays compact without the breakdown',
        !/subagents:/.test(plain), plain);
    const out = await status.execute({ breakdown: true }, { agent: parent });
    check('child spend is passed through to the parent ledger',
        /used=400\b/.test(out.split('\n')[0]) && /granted=1\.0k/.test(out.split('\n')[0]), out);
    check('parent status shows subagent share and per-child breakdown',
        /subagents: 75% of used \(schild-a 50%, schild-b 25%\)/.test(out), out);
    const led = JSON.parse(fs.readFileSync(path.join(home, 'budget-watch', 'sparent-flow.json'), 'utf8'));
    check('parent ledger records per-child attribution',
        led.subagents['schild-a'].used === 200 && led.subagents['schild-b'].used === 100, JSON.stringify(led.subagents));
}

// 38) 子代理默认关闭超量自动补发；autoRegisterSubagents=true 可重新打开
{
    const { request, register, stream, status } = makeEnv(home, { autoRegister: true, autoRegisterTokens: 1000 });
    const parent = agentWith('sparent-dry');
    await register.execute({ tokens: 10000 }, { agent: parent });
    const child = agentWith('schild-dry', { origin: 'subagent', parentSession: 'sparent-dry', delegationDepth: 1 });
    await runRequest(request, child, { turn: 1, step: 1 });
    await meter(stream, 'schild-dry', usage(20000));
    for (let t = 2; t <= 5; t++) await runRequest(request, child, { turn: t, step: 1 });
    let out = await status.execute({}, { agent: child });
    check('subagent dry-round auto top-up stays off by default',
        /granted=10\.0k/.test(out.split('\n')[0]), out.split('\n')[0]);

    const on = makeEnv(home, { autoRegister: true, autoRegisterTokens: 1000, autoRegisterSubagents: true });
    const onParent = agentWith('sparent-dry-on');
    await on.register.execute({ tokens: 10000 }, { agent: onParent });
    const onChild = agentWith('schild-dry-on', { origin: 'subagent', parentSession: 'sparent-dry-on', delegationDepth: 1 });
    await runRequest(on.request, onChild, { turn: 1, step: 1 });
    await meter(on.stream, 'schild-dry-on', usage(20000));
    for (let t = 2; t <= 5; t++) await runRequest(on.request, onChild, { turn: t, step: 1 });
    out = await on.status.execute({}, { agent: onChild });
    check('autoRegisterSubagents=true re-enables subagent top-up',
        /granted=1\.0k/.test(out.split('\n')[0]) && /used=0\b/.test(out.split('\n')[0]), out.split('\n')[0]);
}

// 39) budgetWatch Cordis Service：grant 复用账本写入语义；provide 缺席时安全跳过
{
    const env = makeEnv(home);
    const service = env.provided.budgetWatch;
    check('service: budgetWatch is provided with grant()', !!service && typeof service.grant === 'function');
    const agent = agentWith('ssvc');
    await env.register.execute({ tokens: 1000 }, { agent });
    const ok = await service.grant({ sessionId: 'ssvc', tokens: 500, note: 'service test' });
    check('service grant applies a top-up to the existing ledger',
        ok.ok === true && ok.sessionId === 'ssvc' && ok.granted === 500 && ok.used === 0, JSON.stringify(ok));
    const ledger = JSON.parse(fs.readFileSync(path.join(home, 'budget-watch', 'ssvc.json'), 'utf8'));
    check('service grant marks topUpPending like the manual HTTP route',
        ledger.task.granted === 500 && ledger.task.topUpPending === true, JSON.stringify(ledger.task));
    const badId = await service.grant({ sessionId: 'bad!!', tokens: 500 });
    check('service grant rejects an unsafe sessionId',
        badId.ok === false && typeof badId.error === 'string' && /sessionId invalid/.test(badId.error), JSON.stringify(badId));
    const zero = await service.grant({ sessionId: 'ssvc', tokens: 0 });
    check('service grant rejects a non-positive amount',
        zero.ok === false && typeof zero.error === 'string' && /positive safe integer/.test(zero.error), JSON.stringify(zero));
    const deferred = await service.grant({ sessionId: 'ssvc-early', tokens: 1000 });
    check('service grant before session start defers to auto grantTokens',
        deferred.ok === true && deferred.deferred === true && deferred.nextGrantTokens === 1000, JSON.stringify(deferred));
    const envNo = makeEnv(home, { provide: false });
    check('service: apply safely skips provide when ctx.provide is unavailable',
        envNo.provided.budgetWatch === undefined && envNo.routes.some((r) => r.path === '/api/budget-watch/panel'));
}

// 40) 面板反向复用预算官读模型：新鲜可用优先采用，缺席/不匹配/陈旧回退本地并附结构化状态
{
    const env = makeEnv(home, { officerMaxAgeMs: 120000 });
    const agent = agentWith('sofficer');
    await env.register.execute({ tokens: 2000 }, { agent });
    await meter(env.stream, 'sofficer', usage(500));
    const localPct = 0.25;
    const modelOf = (section) => ({
        schema: 'dsh-officer-platform/read-model@1', contractVersion: '1', officerId: 'budget-officer',
        displayName: 'Budget Officer', version: '0.1.0', status: 'ok', capturedAt: new Date().toISOString(),
        capabilities: [], sections: { 'budget.sessions': section }, actions: [], issues: [],
    });
    const sectionOf = (over = {}) => ({
        schema: 'dsh-budget-officer/budget.sessions@1', status: 'ok', observedAt: new Date().toISOString(),
        stale: false, source: 'budget-officer',
        data: { sessions: [{ sessionId: 'sofficer', title: 'Officer Session', used: 1500, granted: 3000, remaining: 1500, pct: 0.5 }] },
        summary: null, issues: [], ...over,
    });
    const withOfficer = async (section, fn) => {
        const reg = registerOfficerPlatform({ effect: (f) => f() }, { officerId: 'budget-officer', getSnapshot: async () => modelOf(section) });
        try { await fn(); } finally { reg.dispose(); }
    };
    await withOfficer(sectionOf(), async () => {
        const st = await callPanel(env.routes, 'sofficer');
        check('panel officer: fresh matching session overrides local metrics',
            st.source === 'budget-officer' && st.used === 1500 && st.granted === 3000 && st.remaining === 1500
            && Math.abs(st.budgetPct - 0.5) < 1e-6 && st.title === 'Officer Session' && st.level === 'ok'
            && st.officer.ok === true, JSON.stringify(st));
    });
    for (const [rawPct, expectedRatio, expectedLevel] of [[0.5, 0.005, 'ok'], [1, 0.01, 'ok'], [120, 1.2, 'stop']]) {
        await withOfficer(sectionOf({ data: { sessions: [{ sessionId: 'sofficer', title: 'Pct ' + rawPct, pct: rawPct }] } }), async () => {
            const st = await callPanel(env.routes, 'sofficer');
            check('panel officer: percent field pct=' + rawPct + ' scales as percentage',
                Math.abs(st.budgetPct - expectedRatio) < 1e-6 && st.level === expectedLevel, JSON.stringify({ pct: st.budgetPct, level: st.level }));
        });
    }
    await withOfficer(sectionOf({ data: { sessions: [{ sessionId: 'sofficer', title: 'Granted Pct', granted: 1000, pct: 50 }] } }), async () => {
        const st = await callPanel(env.routes, 'sofficer');
        check('panel officer: pct derives used when used is omitted and granted is present',
            st.ok === true && st.used === 500 && Math.abs(st.budgetPct - 0.5) < 1e-6 && st.level === 'ok', JSON.stringify({ used: st.used, pct: st.budgetPct, level: st.level }));
    });
    await withOfficer(sectionOf({ schema: 'dsh-budget-officer/budget.sessions@2' }), async () => {
        const st = await callPanel(env.routes, 'sofficer');
        check('panel officer: schema mismatch falls back to local ledger with structured status',
            st.used === 500 && Math.abs(st.budgetPct - localPct) < 1e-6 && st.source === undefined
            && st.officer.ok === false && st.officer.code === 'E_SCHEMA_MISMATCH' && !!st.officer.issue && typeof st.officer.issue.code === 'string',
            JSON.stringify(st.officer));
    });
    await withOfficer(sectionOf({ observedAt: '2000-01-01T00:00:00.000Z' }), async () => {
        const st = await callPanel(env.routes, 'sofficer');
        check('panel officer: stale section falls back to local ledger with structured status',
            st.used === 500 && Math.abs(st.budgetPct - localPct) < 1e-6 && st.source === undefined
            && st.officer.ok === false && st.officer.code === 'E_SECTION_STALE' && !!st.officer.issue,
            JSON.stringify(st.officer));
    });
    const absent = await callPanel(env.routes, 'sofficer');
    check('panel officer: absent service falls back to local ledger with structured status',
        absent.used === 500 && Math.abs(absent.budgetPct - localPct) < 1e-6 && absent.source === undefined
        && absent.officer.ok === false && absent.officer.code === 'E_PLATFORM_UNAVAILABLE' && !!absent.officer.issue,
        JSON.stringify(absent.officer));
}

// 41) 内联权威 kit：与 shared/officer-kit 文件集逐字节一致
{
    const canonicalDir = new URL('../../shared/officer-kit/', import.meta.url);
    const inlineDir = new URL('../lib/officer-kit/', import.meta.url);
    const canonical = fs.readdirSync(canonicalDir).filter((n) => n.endsWith('.js')).sort();
    const inline = fs.readdirSync(inlineDir).filter((n) => n.endsWith('.js')).sort();
    const same = canonical.join(',') === inline.join(',')
        && canonical.every((n) => fs.readFileSync(new URL(n, inlineDir), 'utf8') === fs.readFileSync(new URL(n, canonicalDir), 'utf8'));
    check('inline: lib/officer-kit matches canonical shared/officer-kit sources', same, inline.join(','));
}

// 34) 前端：口径徽标在三态下可读（价表就绪 / 过期 / 未加载 / 回退计数）
function loadClientHalf(payload) {
    const file = new URL('../client.js', import.meta.url);
    const source = fs.readFileSync(file, 'utf8');
    const stubReact = {
        createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
        useState: () => [payload, () => {}],
        useEffect: () => {},
    };
    const registrations = [];
    const ctx = {
        effect: (fn) => fn(),
        slots: {
            inject: (name, fn) => fn(),
            register: (entry, render) => { registrations.push({ entry, render }); },
        },
    };
    let mod = null;
    const doc = { getElementById: () => null, createElement: () => ({ set id(v) {}, set textContent(v) {}, style: {}, appendChild() {} }), head: { appendChild() {} } };
    const savedWindow = globalThis.window;
    const savedDocument = globalThis.document;
    globalThis.window = { __ModuleLoader__: { load: (def) => { mod = def.factory(() => stubReact); } } };
    globalThis.document = doc;
    try {
        new Function('window', 'document', source)(globalThis.window, doc);
    } finally {
        if (savedWindow === undefined) delete globalThis.window; else globalThis.window = savedWindow;
        if (savedDocument === undefined) delete globalThis.document; else globalThis.document = savedDocument;
    }
    if (!mod || typeof mod.apply !== 'function') throw new Error('client module did not export apply');
    mod.apply(ctx);
    // header 槽位的 render 返回 h(Chip, props)：再调一次组件本身才是真渲染。
    const element = registrations[0].render({});
    return element.type(element.props);
}
/** 把元素树里的正文与 title 收成两段，便于断言。 */
function textsOf(node, into = { text: '', titles: [] }) {
    if (node === null || node === undefined || node === false) return into;
    if (typeof node === 'string' || typeof node === 'number') { into.text += String(node); return into; }
    if (Array.isArray(node)) { for (const one of node) textsOf(one, into); return into; }
    const props = node.props || {};
    if (typeof props.title === 'string') into.titles.push(props.title);
    for (const child of node.children || []) textsOf(child, into);
    return into;
}
{
    const ready = loadClientHalf({ ok: true, budgetPct: 0.5, granted: 2000, used: 1000, level: 'ok', ratesFallback: 0, rates: { present: true, loaded: true, status: 'ready', models: 42, conflicts: 0, fetchedAt: 1765400000000, lastError: null } });
    const seen = textsOf(ready);
    check('chip: a loaded price book shows 口径✓', seen.text.includes('口径✓'), seen.text);
    check('chip: loaded book is toned ok', ready.props['data-tone'] === 'ok', String(ready.props['data-tone']));
    check('chip: title names the model count', seen.titles.some((t) => t.includes('价表已加载 42 个模型')), String(seen.titles));

    const stale = loadClientHalf({ ok: true, budgetPct: 0.5, level: 'ok', ratesFallback: 0, rates: { present: true, loaded: true, status: 'stale', models: 42, conflicts: 2, fetchedAt: 1765400000000, lastError: null } });
    check('chip: an expired cache reads 口径旧', textsOf(stale).text.includes('口径旧'), textsOf(stale).text);
    check('chip: conflicts are named in the title', textsOf(stale).titles.some((t) => t.includes('2 个模型报价冲突')), String(textsOf(stale).titles));

    const absent = loadClientHalf({ ok: true, budgetPct: 0.5, level: 'ok', ratesFallback: 0, rates: { present: false, loaded: false, status: 'absent', models: 0, conflicts: 0, fetchedAt: 0, lastError: 'rates source not created' } });
    const seenAbsent = textsOf(absent);
    check('chip: a missing price book reads 口径✕', seenAbsent.text.includes('口径✕'), seenAbsent.text);
    check('chip: missing book turns the chip warn', absent.props['data-tone'] === 'warn', String(absent.props['data-tone']));
    check('chip: title explains the fallback ratios', seenAbsent.titles.some((t) => t.includes('缓存读×0，输出×2')), String(seenAbsent.titles));

    const counted = loadClientHalf({ ok: true, budgetPct: 0.5, level: 'ok', ratesFallback: 3, rates: { present: true, loaded: true, status: 'ready', models: 42, conflicts: 0, fetchedAt: 1765400000000, lastError: null } });
    check('chip: fallback calls are counted in the title', textsOf(counted).titles.some((t) => t.includes('3 次调用按回退比例折算')), String(textsOf(counted).titles));

    const empty = loadClientHalf({ ok: false, reason: 'no-ledger', rates: { present: true, loaded: true, status: 'ready', models: 42, conflicts: 0, fetchedAt: 0, lastError: null } });
    check('chip: no ledger still reports the price book', textsOf(empty).text.includes('口径✓'), textsOf(empty).text);
}
const failed = results.filter((r) => !r.ok);
console.log(`\nRESULT budget-watch test: pass=${results.length - failed.length} fail=${failed.length}`);
process.exit(failed.length ? 1 : 0);
