import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 夹具隔离：DSH_HOME 必须在 import 之前设定，否则读到真实配置（S005 夹具隔离顺序）。
process.env.DSH_SESSION_WARMTH_PERSIST = '0';
process.env.DSH_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-cache-keepalive-'));
const { parseDuration, formatDuration } = await import('../duration.js');
const { FIELDS, fieldByKey, defaults } = await import('../fields.js');
const { coerce } = await import('../settings.js');
const { durationMs, createConfig, inputTokens, meter, hostBridge } = await import('../index.js');

let pass = 0;
let fail = 0;
function check(name, fn) {
    try { fn(); pass += 1; console.log('PASS ' + name); }
    catch (error) { fail += 1; console.log('FAIL ' + name + ' :: ' + (error && error.message)); }
}

check('duration: minutes', () => assert.equal(parseDuration('90m'), 5400000));
check('duration: mixed units', () => assert.equal(parseDuration('1h30m'), 5400000));
check('duration: spaces between parts', () => assert.equal(parseDuration('1h 30m'), 5400000));
check('duration: days', () => assert.equal(parseDuration('2d'), 172800000));
check('duration: standalone ms', () => assert.equal(parseDuration('500ms'), 500));
check('duration: fractional hours', () => assert.equal(parseDuration('1.5h'), 5400000));
check('duration: four units', () => assert.equal(parseDuration('1d2h3m4s'), 93784000));
check('duration: rejects unitless', () => assert.throws(() => parseDuration('90'), /cannot parse/));
check('duration: rejects trailing number', () => assert.throws(() => parseDuration('1h30'), /cannot parse/));
check('duration: rejects ms mixing', () => assert.throws(() => parseDuration('1s500ms'), /ms cannot be combined/));
check('duration: rejects negative', () => assert.throws(() => parseDuration('-5m'), /negative/));
check('duration: rejects unknown unit', () => assert.throws(() => parseDuration('1h30x'), /unexpected character/));
check('duration: rejects empty', () => assert.throws(() => parseDuration('  '), /empty/));
check('duration: format hours', () => assert.equal(formatDuration(5400000), '1h30m'));
check('duration: format ms', () => assert.equal(formatDuration(500), '500ms'));
check('duration: format sub-second remainder', () => assert.equal(formatDuration(1500), '1s500ms'));
check('duration: format days', () => assert.equal(formatDuration(86400000), '1d'));
check('duration: round trip', () => {
    for (const ms of [500, 45000, 5400000, 172800000, 93784000]) {
        assert.equal(parseDuration(formatDuration(ms)), ms);
    }
});
check('field: idleBeforeSmoke is duration', () => assert.equal(fieldByKey('idleBeforeSmoke').type, 'duration'));
check('field: defaults cover every key', () => {
    const d = defaults();
    assert.equal(d.idleBeforeSmoke, '90m');
    assert.equal(d.closeoutRatio, 0.3);
});
check('coerce: duration canonicalised', () => assert.equal(coerce(fieldByKey('idleBeforeSmoke'), ' 1h 30m '), '1h30m'));
check('coerce: duration above max rejected', () => assert.throws(() => coerce(fieldByKey('idleBeforeSmoke'), '3h'), /above 2h/));
check('coerce: duration below min rejected', () => assert.throws(() => coerce(fieldByKey('idleBeforeSmoke'), '2s'), /below 5s/));
check('coerce: ratio keeps fraction', () => assert.equal(coerce(fieldByKey('closeoutRatio'), 0.35), 0.35));
check('coerce: integer field truncates', () => assert.equal(coerce(fieldByKey('maxSmokes'), 2.7), 2));
check('fields: no notice-only channel option', () => assert.equal(fieldByKey('channel'), undefined));
check('coerce: enum rejects unknown', () => assert.throws(() => coerce({ key: 'probe', type: 'enum', options: [{ value: 'a' }] }, 'b'), /not one of/));
check('config: durationMs reads live value', () => {
    const cfg = createConfig({ idleBeforeSmoke: '1h' });
    assert.equal(durationMs(cfg, 'idleBeforeSmoke'), 3600000);
});
check('config: stored value overlays defaults', () => {
    const dir = path.join(process.env.DSH_HOME, 'cache-keepalive');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ idleBeforeSmoke: '45m' }), 'utf8');
    assert.equal(durationMs(createConfig({}), 'idleBeforeSmoke'), 2700000);
    fs.rmSync(path.join(dir, 'config.json'));
});


// —— 保活状态机夹具 ——
const { createDaemon, SMOKE_TEXT, CLOSEOUT_TEXT, COOLDOWN_TEXT } = await import('../daemon.js');

function makeDaemon(overrides) {
    const calls = [];
    let clock = 0;
    const cfg = { enabled: true, idleBeforeSmokeMs: 90000, closeoutRatio: 0.3, maxSmokes: 2, contextWindowTokens: 200000, dryRun: false, ...(overrides || {}) };
    const agent = { followup: (text) => { calls.push(text); } };
    const daemon = createDaemon({ cfg, log: () => {}, now: () => clock });
    daemon.noteAgent('s1', agent);
    return { daemon, calls, advance: (ms) => { clock += ms; }, cfg };
}

check('daemon: silent before idle threshold', () => {
    const d = makeDaemon();
    d.advance(89000);
    assert.equal(d.daemon.tick().length, 0);
    assert.equal(d.calls.length, 0);
});
check('daemon: first idle fires one smoke', () => {
    const d = makeDaemon();
    d.advance(91000);
    const out = d.daemon.tick();
    assert.equal(out.length, 1);
    assert.equal(out[0].action, 'smoke');
assert.equal(d.calls[0].content[0].text, SMOKE_TEXT);
check('daemon: followup carries a user message, not a bare string', () => {
    const d = makeDaemon();
    d.advance(90000);
    d.daemon.tick();
    const m = d.calls[0];
    assert.equal(m.role, 'user');
    assert.equal(m.source.kind, 'user');
    assert.equal(m.content[0].type, 'text');
});
});
check('daemon: second idle fires second smoke', () => {
    const d = makeDaemon();
    d.advance(91000); d.daemon.tick();
    d.advance(91000); const out = d.daemon.tick();
    assert.equal(out[0].action, 'smoke');
    assert.equal(d.calls.length, 2);
});
check('daemon: smokes exhausted turns into closeout', () => {
    const d = makeDaemon();
    d.advance(91000); d.daemon.tick();
    d.advance(91000); d.daemon.tick();
    d.advance(91000); const out = d.daemon.tick();
    assert.equal(out[0].action, 'closeout');
assert.equal(d.calls[2].content[0].text, CLOSEOUT_TEXT);
    assert.equal(d.daemon.stateFor('s1').closedOut, true);
});
check('daemon: ratio over line closes out at the first idle', () => {
    const d = makeDaemon();
    d.daemon.noteUsage('s1', 120000);
    d.advance(91000); const out = d.daemon.tick();
    assert.equal(out[0].action, 'closeout');
assert.equal(d.calls[0].content[0].text, CLOSEOUT_TEXT);
});
check('daemon: activity resets smoke count and closeout', () => {
    const d = makeDaemon();
    d.advance(91000); d.daemon.tick();
    d.daemon.noteActivity('s1');
    assert.equal(d.daemon.stateFor('s1').smokes, 0);
    assert.equal(d.daemon.stateFor('s1').closedOut, false);
});
check('daemon: closed out session stays quiet', () => {
    const d = makeDaemon();
    d.daemon.noteUsage('s1', 150000);
    d.advance(91000); d.daemon.tick();
    d.advance(910000); const out = d.daemon.tick();
    assert.equal(out.length, 0);
    assert.equal(d.calls.length, 1);
});
check('daemon: dryRun records intent without calling followup', () => {
    const d = makeDaemon({ dryRun: true });
    d.advance(91000); const out = d.daemon.tick();
    assert.equal(out[0].outcome, 'dryRun');
    assert.equal(d.calls.length, 0);
});
check('daemon: disabled does nothing', () => {
    const d = makeDaemon({ enabled: false });
    d.advance(600000);
    assert.equal(d.daemon.tick().length, 0);
    assert.equal(d.calls.length, 0);
});
check('daemon: tracks an agent even without a session id', () => {
    const calls = [];
    let clock = 0;
    const cfg = { enabled: true, idleBeforeSmokeMs: 90000, closeoutRatio: 0.3, maxSmokes: 2, contextWindowTokens: 200000, dryRun: false };
    const daemon = createDaemon({ cfg, now: () => clock });
    daemon.noteAgent(null, { followup: (text) => calls.push(text) });
    clock += 91000;
    assert.equal(daemon.tick()[0].action, 'smoke');
    assert.equal(calls.length, 1);
});
check('daemon: two failed turns stop warming', () => {
    const d = makeDaemon();
    d.daemon.noteError('s1');
    d.daemon.noteError('s1');
    d.advance(90000);
    assert.equal(d.daemon.tick().length, 0);
});
check('daemon: user activity clears the failure counter', () => {
    const d = makeDaemon();
    d.daemon.noteError('s1');
    d.daemon.noteActivity('s1');
    d.daemon.noteError('s1');
    d.advance(90000);
    assert.equal(d.daemon.tick().length, 1);
});
check('daemon: host-reported window wins over config', () => {
    const d = makeDaemon();
    d.daemon.noteWindow('s1', 1000);
    d.daemon.noteUsage('s1', 400);
    assert.equal(d.daemon.stateFor('s1').ratio, 0.4);
});
check('daemon: falls back to config window when host is silent', () => {
    const d = makeDaemon();
    d.daemon.noteUsage('s1', 60000);
    assert.equal(d.daemon.stateFor('s1').ratio, 0.3);
});
check('meter: provider token aliases', () => {
    assert.equal(inputTokens({ prompt_tokens: 120 }), 120);
    assert.equal(inputTokens({ input_tokens: 80 }), 80);
    assert.equal(inputTokens({ inputTokens: 5 }), 5);
    assert.equal(inputTokens({ prompt_cache_hit_tokens: 10, prompt_cache_miss_tokens: 5 }), 15);
    assert.equal(inputTokens({ prompt_tokens_details: { cached_tokens: 7 }, cache_miss_tokens: 3 }), 10);
    assert.equal(inputTokens({}), 0);
});

// 业务功能：meter 从 llm/stream 取 usage → 喂 daemon → 越线即发收尾而不是保活
async function businessCheck() {
    const cfg = { enabled: true, idleBeforeSmokeMs: 1000, closeoutRatio: 0.3, maxSmokes: 5, contextWindowTokens: 1000, dryRun: false };
    let clock = 0;
    const calls = [];
    const daemon = createDaemon({ cfg, now: () => clock, log: () => {} });
    const agent = { followup: (m) => calls.push(m) };
    daemon.noteAgent('s1', agent);
    async function* upstream() { yield { type: 'text', text: 'x' }; yield { type: 'usage', usage: { prompt_tokens: 400 } }; }
    for await (const _ of meter({ sessionId: 's1' }, upstream(), daemon)) { /* drain */ }
    clock += 2000;
    const decisions = daemon.tick();
    assert.equal(decisions[0].action, 'closeout');
    assert.equal(calls[0].content[0].text.startsWith('Closeout requested'), true);
}
try { await businessCheck(); pass += 1; console.log('PASS business: usage drives the closeout line'); }
catch (error) { fail += 1; console.log('FAIL business: usage drives the closeout line :: ' + (error && error.message)); }
check('daemon: both session id forms resolve to one bucket', () => {
    const d = makeDaemon();
    assert.equal(d.daemon.safeSessionId('session-abc'), d.daemon.pickSessionId({ sessionId: 'abc' }));
    const id = d.daemon.safeSessionId('session-abc');
    d.daemon.noteWindow('abc', 1000);
    d.daemon.noteUsage(id, 400);
    assert.equal(d.daemon.stateFor('abc').ratio, 0.4);
});
check('meter: separated semantics adds cache read', () => {
    assert.equal(inputTokens({ inputTokens: 626, cacheReadTokens: 279552 }), 280178);
    assert.equal(inputTokens({ input_tokens: 80, cache_read_input_tokens: 20 }), 100);
});

// —— 模型分档与面板夹具 ——
const { parseModelIdle, formatModelIdle, resolveIdleMs, resolveProfile, modelOf } = await import('../models.js');
const { panelPayload, resolvePanelTarget } = await import('../index.js');
const profileOf = (cfg) => (model) => resolveProfile({ model, modelIdle: cfg.modelIdle, idleBeforeSmokeMs: cfg.idleBeforeSmokeMs, maxSmokes: cfg.maxSmokes, maxSmokesCap: cfg.maxSmokesCap, envText: '' });
function makeModelDaemon(overrides) {
    const calls = [];
    let clock = 0;
    const cfg = { enabled: true, idleBeforeSmokeMs: 7200000, modelIdle: '', closeoutRatio: 0.3, maxSmokes: 2, maxSmokesCap: 240, contextWindowTokens: 200000, dryRun: false, ...(overrides || {}) };
    const daemon = createDaemon({ cfg, profileFor: profileOf(cfg), now: () => clock, log: () => {} });
    daemon.noteAgent('s1', { followup: (m) => calls.push(m) });
    return { cfg, daemon, calls, advance: (ms) => { clock += ms; } };
}
check('models: default table maps gemini to 3m', () => {
    const hit = resolveIdleMs({ model: 'gemini-3.8-flash', idleBeforeSmokeMs: 7200000 });
    assert.equal(hit.ms, 180000);
    assert.equal(hit.source, 'default');
    assert.equal(hit.pattern, 'gemini');
});
check('models: unknown model falls back to the configured idle', () => {
    const hit = resolveIdleMs({ model: 'qwen3.8-max', idleBeforeSmokeMs: 7200000 });
    assert.equal(hit.ms, 7200000);
    assert.equal(hit.source, 'fallback');
});
check('models: empty model name falls back instead of using a table hit', () => {
    assert.equal(resolveIdleMs({ model: '', idleBeforeSmokeMs: 5400000 }).source, 'fallback');
});
check('models: config entry overrides the default table', () => {
    const hit = resolveIdleMs({ model: 'gemini-3.8-flash', modelIdle: 'gemini=90s', idleBeforeSmokeMs: 7200000 });
    assert.equal(hit.ms, 90000);
    assert.equal(hit.source, 'config');
});
check('models: env entry wins over config', () => {
    const hit = resolveIdleMs({ model: 'gemini-3.8-flash', modelIdle: 'gemini=90s', envText: 'Gemini=20s', idleBeforeSmokeMs: 7200000 });
    assert.equal(hit.ms, 20000);
    assert.equal(hit.source, 'env');
});
check('models: bad env line is skipped, good line kept', () => {
    const hit = resolveIdleMs({ model: 'gemini-3.8-flash', envText: 'nonsense; gemini=45s', idleBeforeSmokeMs: 7200000 });
    assert.equal(hit.ms, 45000);
});
check('models: strict parse rejects a pair without equals', () => assert.throws(() => parseModelIdle('gemini'), /pattern=duration/));
check('models: strict parse rejects a missing pattern', () => assert.throws(() => parseModelIdle('=3m'), /pattern=duration/));
check('models: strict parse rejects a too-small duration', () => assert.throws(() => parseModelIdle('gemini=1s'), /below 5s/));
check('models: format canonicalises case and units', () => assert.equal(formatModelIdle(parseModelIdle('Gemini=180s; claude=5m')), 'gemini=3m, claude=5m'));
check('coerce: durationMap canonicalised', () => assert.equal(coerce(fieldByKey('modelIdle'), 'Gemini=180s, claude=5m'), 'gemini=3m, claude=5m'));
check('coerce: durationMap rejects a bad pair', () => assert.throws(() => coerce(fieldByKey('modelIdle'), 'gemini'), /pattern=duration/));
check('field: modelIdle defaults to empty so the default table applies', () => assert.equal(defaults().modelIdle, ''));
check('fields: every key is unique', () => {
    const keys = FIELDS.map((field) => field.key);
    assert.equal(new Set(keys).size, keys.length);
});
check('models: modelOf reads the option shapes already in use', () => {
    assert.equal(modelOf({ model: 'a' }), 'a');
    assert.equal(modelOf({ modelId: 'b' }), 'b');
    assert.equal(modelOf({ request: { model: 'c' } }), 'c');
    assert.equal(modelOf({ provider: { model: 'd' } }), 'd');
    assert.equal(modelOf({}), '');
});
check('daemon: gemini session warms at its own 3m threshold', () => {
    const d = makeModelDaemon();
    d.daemon.noteModel('s1', 'gemini-3.8-flash');
    d.advance(181000);
    assert.equal(d.daemon.tick()[0].action, 'smoke');
    assert.equal(d.calls.length, 1);
});
check('daemon: a model outside the table keeps the 2h threshold', () => {
    const d = makeModelDaemon();
    d.daemon.noteModel('s1', 'qwen3.8-max');
    d.advance(181000);
    assert.equal(d.daemon.tick().length, 0);
    d.advance(7200000 - 181000);
    assert.equal(d.daemon.tick()[0].action, 'smoke');
});
check('daemon: editing modelIdle changes behaviour', () => {
    const d = makeModelDaemon();
    d.daemon.noteModel('s1', 'gemini-3.8-flash');
    d.advance(181000);
    d.cfg.modelIdle = 'gemini=10m';
    assert.equal(d.daemon.tick().length, 0);
});
check('daemon: snapshot reports timer and model source', () => {
    const d = makeModelDaemon();
    d.daemon.noteModel('s1', 'gemini-3.8-flash');
    d.advance(60000);
    const s = d.daemon.snapshot('s1');
    assert.equal(s.model, 'gemini-3.8-flash');
    assert.equal(s.idleMs, 180000);
    assert.equal(s.idleSource, 'default');
    assert.equal(s.elapsedMs, 60000);
    assert.equal(s.remainingMs, 120000);
    assert.equal(s.closedOut, false);
});
check('daemon: snapshot records the last decision', () => {
    const d = makeModelDaemon();
    d.daemon.noteModel('s1', 'gemini-3.8-flash');
    d.advance(181000);
    d.daemon.tick();
    const s = d.daemon.snapshot('s1');
    assert.equal(s.smokes, 1);
    assert.equal(s.lastDecision.action, 'smoke');
});
check('panel: payload reports the toggle and a null session for an unknown id', () => {
    const d = makeModelDaemon();
    const payload = panelPayload(d.cfg, d.daemon, profileOf(d.cfg), 'nope');
    assert.equal(payload.ok, true);
    assert.equal(payload.enabled, true);
    assert.equal(payload.dryRun, false);
    assert.equal(payload.session, null);
    assert.equal(payload.idleDefaultMs, 7200000);
});
check('panel: payload carries the live session readout', () => {
    const d = makeModelDaemon();
    d.daemon.noteModel('s1', 'gemini-3.8-flash');
    d.advance(1000);
    const payload = panelPayload(d.cfg, d.daemon, profileOf(d.cfg), 's1');
    assert.equal(payload.session.model, 'gemini-3.8-flash');
    assert.equal(payload.session.idleMs, 180000);
});
check('panel: a single tracked session resolves without ambiguity', () => {
    const d = makeModelDaemon();
    const target = resolvePanelTarget(d.daemon, { url: '/api/cache-keepalive/panel', headers: {} });
    assert.equal(target.ambiguous, false);
    assert.equal(target.sessionId, 's1');
});
check('panel: two sessions without a hint are ambiguous', () => {
    const d = makeModelDaemon();
    d.daemon.noteAgent('s2', { followup: () => {} });
    const target = resolvePanelTarget(d.daemon, { url: '/api/cache-keepalive/panel', headers: {} });
    assert.equal(target.ambiguous, true);
    assert.equal(target.candidates.length, 2);
});
check('panel: explicit session beats ambiguity', () => {
    const d = makeModelDaemon();
    d.daemon.noteAgent('s2', { followup: () => {} });
    const target = resolvePanelTarget(d.daemon, { url: '/api/cache-keepalive/panel?session=s1', headers: {} });
    assert.equal(target.sessionId, 's1');
});
check('panel: referer hint resolves the session', () => {
    const d = makeModelDaemon();
    d.daemon.noteAgent('s2', { followup: () => {} });
    const target = resolvePanelTarget(d.daemon, { url: '/api/cache-keepalive/panel', headers: { referer: 'http://127.0.0.1:64486/session/s1' } });
    assert.equal(target.sessionId, 's1');
});
check('profile: gemini keeps the same coverage as the global threshold', () => {
    const p = resolveProfile({ model: 'gemini-4-hydrogen', idleBeforeSmokeMs: 7200000, maxSmokes: 2, maxSmokesCap: 240 });
    assert.equal(p.ms, 180000);
    assert.equal(p.maxSmokes, 80);
    assert.equal(p.totalMs, 14400000);
});
check('profile: an unlisted model keeps the configured smoke count', () => {
    const p = resolveProfile({ model: 'qwen3.8-max', idleBeforeSmokeMs: 7200000, maxSmokes: 2 });
    assert.equal(p.maxSmokes, 2);
    assert.equal(p.source, 'fallback');
});
check('profile: the cap truncates the derived count and reports it', () => {
    const p = resolveProfile({ model: 'gemini-4-hydrogen', idleBeforeSmokeMs: 7200000, maxSmokes: 2, maxSmokesCap: 10 });
    assert.equal(p.maxSmokes, 10);
    assert.equal(p.capped, true);
});
check('daemon: gemini warms past the default two rounds instead of closing out', () => {
    const d = makeModelDaemon();
    d.daemon.noteModel('s1', 'gemini-4-hydrogen');
    for (let i = 0; i < 3; i += 1) { d.advance(181000); d.daemon.tick(); }
    assert.equal(d.calls.length, 3);
    assert.equal(d.daemon.snapshot('s1').closedOut, false);
});
check('daemon: snapshot exposes the derived allowance and coverage', () => {
    const d = makeModelDaemon();
    d.daemon.noteModel('s1', 'gemini-4-hydrogen');
    const s = d.daemon.snapshot('s1');
    assert.equal(s.maxSmokes, 80);
    assert.equal(s.totalMs, 14400000);
});
check('daemon: followup throwing falls back to inject', () => {
    const injected = [];
    const agent = { followup: () => { throw new Error('not foreground'); }, inject: (m) => injected.push(m) };
    const cfg = { enabled: true, idleBeforeSmokeMs: 1000, closeoutRatio: 0.3, maxSmokes: 2, dryRun: false };
    let clock = 0;
    const daemon = createDaemon({ cfg, now: () => clock, log: () => {} });
    daemon.noteAgent('s1', agent);
    clock += 2000;
    assert.equal(daemon.tick()[0].outcome, 'injected');
    assert.equal(injected.length, 1);
});
check('daemon: an agent without followup still injects', () => {
    const injected = [];
    const cfg = { enabled: true, idleBeforeSmokeMs: 1000, closeoutRatio: 0.3, maxSmokes: 2, dryRun: false };
    let clock = 0;
    const daemon = createDaemon({ cfg, now: () => clock, log: () => {} });
    daemon.noteAgent('s1', { inject: (m) => injected.push(m) });
    clock += 2000;
    assert.equal(daemon.tick()[0].outcome, 'injected');
    assert.equal(injected.length, 1);
});
// —— 客户端半边渲染夹具：求值 client.js，调用每个槽位的渲染函数 ——
function loadClient(seeded = []) {
    const file = new URL('../client.js', import.meta.url);
    const source = fs.readFileSync(file, 'utf8');
    const stubReact = {
        createElement: (type, props, ...children) => ({ type, props, children }),
        useState: (initial) => [seeded.length > 0 ? seeded.shift() : initial, () => {}],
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
    return { regs: registrations, mod };
}
check('client: every slot renders without throwing', () => {
    const { regs } = loadClient();
    assert.equal(regs.length, 2);
    for (const reg of regs) {
        const first = reg.render({ sessionId: 'session-x' });
        const node = typeof first === 'function' ? first({ sessionId: 'session-x' }) : typeof first.type === 'function' ? first.type(first.props) : first;
        assert.equal(typeof node.type, 'string');
    }
});
check('client: the chip renders a placeholder instead of vanishing', () => {
    const chip = loadClient().regs.find((reg) => reg.entry.name === 'conversation.session.header.actions');
    const element = chip.render({});
    const node = element.type(element.props);
    assert.equal(node.props.className, 'sw-chip');
});
check('client: the chip keeps rendering once it holds a live session payload', () => {
    const payload = {
        ok: true, enabled: true, dryRun: false, maxSmokes: 2, closeoutRatio: 0.3,
        session: { session: 's1', model: 'deepseek-v4.1-flash-1017', idleMs: 60000, idleSource: 'config', maxSmokes: 2, totalMs: 180000, elapsedMs: 30000, remainingMs: 10000, smokes: 1, closedOut: false, paused: false, ratio: 0.12, lastDecision: { action: 'smoke', outcome: 'sent' } },
    };
    const chip = loadClient([payload]).regs.find((reg) => reg.entry.name === 'conversation.session.header.actions');
    const element = chip.render({});
    const node = element.type(element.props);
    assert.equal(node.props.className, 'sw-chip');
    assert.equal(node.props['data-tone'], 'warn');
    assert.ok(String(node.props.title).includes('deepseek-v4.1-flash-1017'));
});

check('client: timer-state view covers a live session payload', () => {
    const { mod } = loadClient();
    const payload = {
        ok: true, enabled: true, dryRun: false, maxSmokes: 2, closeoutRatio: 0.3,
        session: {
            session: 's1', model: 'deepseek-v4.1-flash-1017', idleMs: 60000, idleSource: 'config', idlePattern: 'gemini=3m',
            maxSmokes: 2, totalMs: 180000, capped: false, elapsedMs: 30000, remainingMs: 10000, smokes: 1,
            closedOut: false, paused: false, ratio: 0.12, lastDecision: { action: 'smoke', outcome: 'sent' },
        },
    };
    const view = mod.chipView(payload);
    assert.equal(view.tone, 'warn');
    assert.equal(view.tail, '已发 1/2');
    assert.equal(view.elapsedText, '30s');
    assert.equal(view.idleText, '1m');
    assert.equal(view.pct, 50);
    assert.ok(view.title.includes('deepseek-v4.1-flash-1017'), 'title names the model');
});
check('client: timer-state view survives a payload with missing fields', () => {
    const { mod } = loadClient();
    const view = mod.chipView({ ok: true, enabled: true, session: { session: 's2' } });
    assert.equal(view.tone, 'ok');
    assert.equal(view.pct, 0);
    assert.equal(view.tail, '');
    assert.equal(view.idleText, '0s');
    assert.ok(view.title.includes('未取到'));
});
check('client: mixed mode keeps the bar on session time and labels the shared cooldown', () => {
    const { mod } = loadClient();
    const view = mod.chipView({ ok: true, enabled: true, closeoutRatio: 0.3, session: {
        session: 's1', model: 'deepseek-x', mode: 'mixed', idleMs: 60000, elapsedMs: 30000, remainingMs: 30000, maxSmokes: 3, smokes: 0,
        cooldown: { totalMs: 6300000, elapsedMs: 6000000, remainingMs: 300000, fired: false, shared: true, holders: 2, dangerMs: 7200000, source: 'config', auto: false, waiting: false, mixed: true, warmingStopped: false },
    } });
    assert.equal(view.label, '混合');
    assert.equal(view.elapsedText, '30s');
    assert.equal(view.idleText, '1m');
    assert.ok(Math.abs(view.pct - 50) < 1e-9, 'bar follows the session clock, not the shared cooldown');
    assert.ok(view.tail.includes('共享'), 'tail names the shared cooldown');
    assert.ok(view.title.includes('距下次'), 'title keeps the session countdown');
    assert.ok(view.title.includes('共享过期预警'), 'title labels the shared cooldown');
});
check('fields: dryRun and maxSmokesCap are editable settings', () => {
    assert.equal(fieldByKey('dryRun').type, 'boolean');
    assert.equal(fieldByKey('maxSmokesCap').type, 'number');
    assert.equal(coerce(fieldByKey('dryRun'), false), false);
});
// —— 过期预警与缓存丢失率 ——
const { resolveCooldown } = await import('../models.js');
check('daemon: disjoint usage counts uncached input as-is', () => {
    const d = makeColdDaemon();
    d.daemon.noteUsage('s1', 280188, { inputTokens: 626, outputTokens: 10, cacheReadTokens: 279552, cacheWriteTokens: 0, totalTokens: 280188 });
    assert.equal(d.daemon.snapshot('s1').cacheMissTokens, 626);
});
function makeColdDaemon(overrides) {
    const calls = [];
    let clock = 0;
    const cfg = { enabled: true, idleBeforeSmokeMs: 90000, modelIdle: '', closeoutRatio: 0.3, maxSmokes: 2, maxSmokesCap: 240, contextWindowTokens: 200000, dryRun: false, cooldownModels: 'deepseek=105m', ...(overrides || {}) };
    const daemon = createDaemon({ cfg, profileFor: profileOf(cfg), cooldownFor: (model) => resolveCooldown({ model, cooldownModels: cfg.cooldownModels }), now: () => clock, log: () => {} });
    return { cfg, daemon, calls, advance: (ms) => { clock += ms; } };
}
check('daemon: non-warmable model sends no smoke before the cooldown', () => {
    const d = makeColdDaemon();
    d.daemon.noteAgent('s1', { followup: (m) => d.calls.push(m) });
    d.daemon.noteModel('s1', 'deepseek-v4.1-flash-1017');
    d.advance(120000);
    assert.equal(d.daemon.tick().length, 0);
    assert.equal(d.calls.length, 0);
});
check('daemon: cooldown clock is not refreshed by activity', () => {
    const d = makeColdDaemon();
    d.daemon.noteAgent('s1', { followup: (m) => d.calls.push(m) });
    d.daemon.noteModel('s1', 'deepseek-v4.1-flash-1017');
    d.advance(6200000);
    d.daemon.noteActivity('s1');
    d.advance(100000);
    assert.equal(d.daemon.tick()[0].action, 'cooldown');
    assert.equal(d.calls.length, 1);
    assert.ok(d.calls[0].content[0].text.includes('non-warmable'));
});
check('daemon: cooldown fires once only', () => {
    const d = makeColdDaemon();
    d.daemon.noteAgent('s1', { followup: (m) => d.calls.push(m) });
    d.daemon.noteModel('s1', 'deepseek-v4.1-flash-1017');
    d.advance(6400000);
    d.daemon.tick();
    d.advance(6400000);
    assert.equal(d.daemon.tick().length, 0);
    assert.equal(d.calls.length, 1);
});
check('daemon: cache loss subtracts current context from cumulative misses', () => {
    const d = makeColdDaemon();
    d.daemon.noteUsage('s1', 1000, { prompt_tokens: 1000, prompt_cache_hit_tokens: 600, prompt_cache_miss_tokens: 400 });
    d.daemon.noteUsage('s1', 1200, { prompt_tokens: 1200, prompt_cache_hit_tokens: 200, prompt_cache_miss_tokens: 1000 });
    const snap = d.daemon.snapshot('s1');
    assert.equal(snap.cacheMissTokens, 1400);
    assert.equal(snap.cachedTokens, 200);
    assert.equal(snap.contextTokens, 1200);
    assert.equal(snap.cacheLossTokens, 200);
    assert.ok(Math.abs(snap.cacheLossRate - 200 / 1200) < 1e-9);
});
check('daemon: cache loss goes negative before any re-entry', () => {
    const d = makeColdDaemon();
    d.daemon.noteUsage('s1', 500, { prompt_tokens: 500, prompt_cache_hit_tokens: 400, prompt_cache_miss_tokens: 100 });
    const snap = d.daemon.snapshot('s1');
    assert.equal(snap.cacheLossTokens, -400);
    assert.ok(Math.abs(snap.cacheLossRate + 0.8) < 1e-9);
});
check('daemon: context compression restarts the loss accounting', () => {
    const d = makeColdDaemon();
    d.daemon.noteUsage('s1', 200000, { prompt_tokens: 200000, prompt_cache_hit_tokens: 198000, prompt_cache_miss_tokens: 2000 });
    assert.ok(d.daemon.snapshot('s1').cacheLossRate < -0.9);
    d.daemon.noteUsage('s1', 50000, { prompt_tokens: 50000, prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 50000 });
    const snap = d.daemon.snapshot('s1');
    assert.equal(snap.epoch, 1);
    assert.equal(snap.cacheMissTokens, 50000);
    assert.equal(snap.cacheLossTokens, 0);
    assert.equal(snap.cacheLossRate, 0);
});
check('daemon: snapshot exposes the cooldown countdown', () => {
    const d = makeColdDaemon();
    d.daemon.noteAgent('s1', { followup: () => {} });
    d.daemon.noteModel('s1', 'deepseek-v4.1-flash-1017');
    d.advance(60000);
    const snap = d.daemon.snapshot('s1');
    assert.equal(snap.cooldown.totalMs, 6300000);
    assert.equal(snap.cooldown.fired, false);
});
check('daemon: separated usage counts uncached input only', () => {
    const d = makeColdDaemon();
    d.daemon.noteUsage('s1', 280188, { inputTokens: 626, outputTokens: 10, cacheReadTokens: 279552, totalTokens: 280188 });
    assert.equal(d.daemon.snapshot('s1').cacheMissTokens, 626);
});
check('daemon: inclusive usage subtracts the cache hit', () => {
    const d = makeColdDaemon();
    d.daemon.noteUsage('s1', 1010, { inputTokens: 1000, outputTokens: 10, cacheReadTokens: 900, totalTokens: 1010 });
    assert.equal(d.daemon.snapshot('s1').cacheMissTokens, 100);
});
// —— 宿主口径丢失率：分子取 tokenUsage 投影，分母与窗口取 contextPressure，世代边界取压缩事件 ——
function makeHostedDaemon(initial, overrides) {
    let clock = 0;
    const cfg = { enabled: true, idleBeforeSmokeMs: 90000, closeoutRatio: 0.3, maxSmokes: 2, contextWindowTokens: 200000, dryRun: false, ...(overrides || {}) };
    let reading = { ...(initial || {}) };
    const host = { available: () => true, read: () => ({ ...reading }) };
    const daemon = createDaemon({ cfg, host, now: () => clock, log: () => {} });
    daemon.noteSession({ id: 's1' }, 's1');
    return { daemon, cfg, host, advance: (ms) => { clock += ms; }, set: (next) => { reading = { ...reading, ...next }; } };
}
check('host bridge: reads tokenUsage projection and contextPressure', () => {
    const services = {
        tokenMeter: { contextPressure: () => ({ pressureTokens: 1200, contextWindow: 64000 }) },
        sessionProjections: { getProjections: () => ({ values: { tokenUsage: { uncachedInputTokens: 1400, outputTokens: 10, cacheReadTokens: 200, cacheWriteTokens: 0 } } }) },
    };
    const bridge = hostBridge({ get: (name) => services[name] });
    assert.equal(bridge.available(), true);
    assert.deepEqual(bridge.read({ id: 's1' }), { uncachedInputTokens: 1400, cacheReadTokens: 200, pressureTokens: 1200, contextWindow: 64000 });
});
check('host bridge: absent host services report unavailable', () => {
    assert.equal(hostBridge({ get: () => undefined }).available(), false);
    assert.equal(hostBridge({ get: () => undefined }).read({ id: 's1' }), null);
});
check('daemon: host loss rate uses host uncached input and context pressure', () => {
    const d = makeHostedDaemon({ uncachedInputTokens: 1400, cacheReadTokens: 200, pressureTokens: 1200, contextWindow: 200000 });
    const snap = d.daemon.snapshot('s1');
    assert.equal(snap.lossSource, 'host');
    assert.equal(snap.cacheMissTokens, 1400);
    assert.equal(snap.contextTokens, 1200);
    assert.equal(snap.cacheLossTokens, 200);
    assert.ok(Math.abs(snap.cacheLossRate - 200 / 1200) < 1e-9);
});
check('daemon: host context window overrides the configured fallback', () => {
    const d = makeHostedDaemon({ uncachedInputTokens: 1000, pressureTokens: 1000, contextWindow: 100000 });
    const snap = d.daemon.snapshot('s1');
    assert.equal(snap.windowTokens, 100000);
    assert.ok(Math.abs(snap.ratio - 0.01) < 1e-9);
    assert.equal(snap.cacheLossRate, 0);
});
check('daemon: host compaction event restarts the loss epoch', () => {
    const d = makeHostedDaemon({ uncachedInputTokens: 1400, pressureTokens: 1200 });
    assert.ok(d.daemon.snapshot('s1').cacheLossRate > 0);
    d.daemon.noteCompaction('s1');
    d.set({ uncachedInputTokens: 1900, pressureTokens: 500 });
    const snap = d.daemon.snapshot('s1');
    assert.equal(snap.epoch, 1);
    assert.equal(snap.cacheMissTokens, 500);
    assert.equal(snap.cacheLossTokens, 0);
    assert.equal(snap.cacheLossRate, 0);
});
check('daemon: legacy counters adopt the host baseline from the previous cumulative misses', () => {
    const d = makeHostedDaemon({ uncachedInputTokens: 1000, pressureTokens: 1200 });
    d.daemon.noteUsage('s1', 1200, { inputTokens: 200, outputTokens: 10, cacheReadTokens: 1000, cacheWriteTokens: 0, totalTokens: 1210 });
    d.daemon.stateFor('s1').hostBase = null; // 模拟旧版 counters.json 没有宿主基线
    const snap = d.daemon.snapshot('s1');
    assert.equal(snap.cacheMissTokens, 200);
    assert.equal(snap.cacheLossTokens, -1000);
});
check('daemon: without host readings the plugin accounting stays in force', () => {
    const d = makeColdDaemon();
    d.daemon.noteUsage('s1', 1000, { prompt_tokens: 1000, prompt_cache_hit_tokens: 600, prompt_cache_miss_tokens: 400 });
    const snap = d.daemon.snapshot('s1');
    assert.equal(snap.lossSource, 'plugin');
    assert.equal(snap.cacheLossTokens, -600);
});
// —— 缓存读数观测层夹具（离线：不发请求、不产生 token，只验代码照模型办事）——
const { DEFAULT_BLOCK_TOKENS, windowKey, readingOf, appendReading, readReadings, replayWindows, windowAt, blockTokensOf, readingsPath } = await import('../readings.js');

check('readings: window key folds provider and model', () => {
    assert.equal(windowKey('Token-Plan', 'DeepSeek-V4.1'), 'token-plan|deepseek-v4.1');
    assert.equal(windowKey('', ''), 'unknown|unknown');
});
check('readings: record without session is dropped', () => {
    assert.equal(readingOf({ at: 1, provider: 'p', model: 'm' }), null);
    const rec = readingOf({ at: 5, session: 's1', provider: 'p', model: 'm', promptTokens: 10, cacheRead: 2048 });
    assert.equal(rec.key, 'p|m');
    assert.equal(rec.cacheRead, 2048);
    assert.equal(rec.cacheWrite, 0);
});
check('readings: append then read back one line', () => {
    const file = path.join(process.env.DSH_HOME, 'readings-fixture', 'r.jsonl');
    assert.equal(appendReading(file, readingOf({ at: 1, session: 's1', provider: 'p', model: 'm', cacheRead: 2048 })), true);
    const rows = readReadings(file);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].session, 's1');
    assert.equal(appendReading(file, null), false);
});
check('readings: first write opens a window, later hits do not move it', () => {
    const rows = [
        { at: 1000, session: 'a', key: 'p|m', cacheRead: 0 },
        { at: 2000, session: 'a', key: 'p|m', cacheRead: 5000 }
    ];
    const w = replayWindows(rows, { blockTokens: 1024 });
    assert.equal(w.length, 1);
    assert.equal(w[0].startAt, 1000);
    assert.equal(w[0].lostAt, null);
});
check('readings: a forked session joins without resetting the window', () => {
    const rows = [
        { at: 1000, session: 'a', key: 'p|m', cacheRead: 0 },
        { at: 2000, session: 'a', key: 'p|m', cacheRead: 5000 },
        { at: 3000, session: 'b', key: 'p|m', cacheRead: 5000 }
    ];
    const w = replayWindows(rows, { blockTokens: DEFAULT_BLOCK_TOKENS });
    assert.equal(w.length, 1);
    assert.equal(w[0].startAt, 1000);
    assert.deepEqual(w[0].sessions, ['a', 'b']);
});
check('readings: block loss closes the window and opens a new one', () => {
    const rows = [
        { at: 1000, session: 'a', key: 'p|m', cacheRead: 0 },
        { at: 2000, session: 'a', key: 'p|m', cacheRead: 6000 },
        { at: 3000, session: 'a', key: 'p|m', cacheRead: 300 }
    ];
    const w = replayWindows(rows, { blockTokens: 1024 });
    assert.equal(w.length, 2);
    assert.equal(w[0].lostAt, 3000);
    assert.equal(w[0].lostBy, 'a');
    assert.equal(w[1].startAt, 3000);
    assert.equal(windowAt(rows, 'p|m', 2500).startAt, 1000);
});
check('readings: different providers never share a window', () => {
    const rows = [
        { at: 1000, session: 'a', key: 'p1|m', cacheRead: 0 },
        { at: 1500, session: 'b', key: 'p2|m', cacheRead: 0 }
    ];
    assert.equal(replayWindows(rows, {}).length, 2);
});
check('readings: blockTokens clamps to the safe range', () => {
    assert.equal(blockTokensOf(0), DEFAULT_BLOCK_TOKENS);
    assert.equal(blockTokensOf(16), 128);
    assert.equal(blockTokensOf(4096), 4096);
});

const meterReadingsCheck = async () => {
    const cfg = { enabled: true, idleBeforeSmokeMs: 90000, closeoutRatio: 0.3, maxSmokes: 2, contextWindowTokens: 200000, dryRun: false, readings: true };
    const daemon = createDaemon({ cfg, log: () => {} });
    daemon.noteAgent('rw1', { followup: () => {} });
    const file = readingsPath(process.env.DSH_HOME);
    try { fs.rmSync(file); } catch { /* 首次运行没有旧文件 */ }
    async function* first() { yield { type: 'usage', usage: { prompt_tokens: 5000, prompt_cache_hit_tokens: 4096, prompt_cache_miss_tokens: 904 } }; }
    for await (const _ of meter({ sessionId: 'rw1', provider: 'token-plan', model: 'deepseek-v4.1' }, first(), daemon, cfg)) { /* drain */ }
    const rows = readReadings(file);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].session, 'rw1');
    assert.equal(rows[0].key, 'token-plan|deepseek-v4.1');
    assert.equal(rows[0].cacheRead, 4096);
    async function* second() { yield { type: 'usage', usage: { prompt_tokens: 6000 } }; }
    for await (const _ of meter({ sessionId: 'rw1' }, second(), daemon, { ...cfg, readings: false })) { /* drain */ }
    assert.equal(readReadings(file).length, 1);
};
try { await meterReadingsCheck(); pass += 1; console.log('PASS readings: meter writes only when the switch is on'); }
catch (error) { fail += 1; console.log('FAIL readings: meter writes only when the switch is on :: ' + (error && error.message)); }
check('readings: writer rotates past the size cap', () => {
    const file = path.join(process.env.DSH_HOME, 'readings-fixture', 'cap.jsonl');
    try { fs.rmSync(file); } catch { /* 没有旧文件 */ }
    try { fs.rmSync(file + '.1'); } catch { /* 没有旧轮转 */ }
    const rec = readingOf({ at: 1, session: 's1', provider: 'p', model: 'm', cacheRead: 2048 });
    assert.equal(appendReading(file, rec, 10), true);
    assert.equal(fs.existsSync(file + '.1'), false);
    assert.equal(appendReading(file, rec, 10), true);
    assert.equal(fs.existsSync(file + '.1'), true);
    assert.equal(readReadings(file).length, 1);
});
// —— 跨会话共享过期预警窗口（构造读数；不发请求）——
const COLD_MODEL = 'deepseek-v4.1-flash-1017';
function sharedDaemon(overrides) {
    const d = makeColdDaemon({ cooldownShared: true, ...(overrides || {}) });
    d.daemon.noteAgent('s1', { followup: (m) => d.calls.push({ id: 's1', m }) });
    d.daemon.noteModel('s1', COLD_MODEL);
    return d;
}
function joinSession(d, id, provider, cacheRead) {
    d.daemon.noteAgent(id, { followup: (m) => d.calls.push({ id, m }) });
    d.daemon.noteModel(id, COLD_MODEL);
    d.daemon.noteCacheReading(id, provider, COLD_MODEL, cacheRead, 1024);
}
check('fields: shared cooldown window is on by default', () => {
    assert.equal(fieldByKey('cooldownShared').type, 'boolean');
    assert.equal(defaults().cooldownShared, true);
});
check('daemon: shared window fires the later session at the first deadline', () => {
    const d = sharedDaemon();
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 0, 1024);
    d.advance(600000);
    joinSession(d, 's2', 'token-plan', 8000);
    d.advance(5700000);
    const decisions = d.daemon.tick();
    assert.deepEqual(decisions.map((x) => x.session).sort(), ['s1', 's2']);
    assert.equal(decisions[0].shared, true);
    assert.equal(d.calls.length, 2);
});
check('daemon: a late session does not extend the shared window', () => {
    const d = sharedDaemon();
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 0, 1024);
    d.advance(6000000);
    joinSession(d, 's2', 'token-plan', 6000);
    d.advance(300000);
    const decisions = d.daemon.tick();
    assert.equal(decisions.filter((x) => x.session === 's2').length, 1);
});
check('daemon: block-one loss restarts the shared window', () => {
    const d = sharedDaemon();
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 8000, 1024);
    d.advance(6000000);
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 100, 1024);
    d.advance(600000);
    assert.equal(d.daemon.tick().length, 0);
    d.advance(5700000);
    assert.equal(d.daemon.tick()[0].action, 'cooldown');
});
check('fields: cache re-entry floor defaults to 40%', () => {
    assert.equal(fieldByKey('cooldownHitFloor').type, 'number');
    assert.equal(defaults().cooldownHitFloor, 0.4);
});
check('daemon: a sub-40% step restarts the shared window', () => {
    const d = sharedDaemon({ cooldownHitFloor: 0.4 });
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 8000, 1024, 10000);
    d.advance(6000000);
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 3000, 1024, 10000);
    assert.equal(d.daemon.snapshot('s1').cooldown.elapsedMs, 0);
    d.advance(600000);
    assert.equal(d.daemon.tick().length, 0);
    d.advance(5700000);
    assert.equal(d.daemon.tick()[0].action, 'cooldown');
});
check('daemon: a healthy step keeps the shared window', () => {
    const d = sharedDaemon({ cooldownHitFloor: 0.4 });
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 8000, 1024, 10000);
    d.advance(6000000);
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 4000, 1024, 10000);
    assert.equal(d.daemon.snapshot('s1').cooldown.elapsedMs, 6000000);
    d.advance(300000);
    assert.equal(d.daemon.tick()[0].action, 'cooldown');
});
check('daemon: floor 0 disables the hit-ratio restart', () => {
    const d = sharedDaemon({ cooldownHitFloor: 0 });
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 8000, 1024, 10000);
    d.advance(6000000);
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 1200, 1024, 10000);
    assert.equal(d.daemon.snapshot('s1').cooldown.elapsedMs, 6000000);
});
check('daemon: a different provider keeps its own window', () => {
    const d = sharedDaemon();
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 0, 1024);
    d.advance(6000000);
    joinSession(d, 's2', 'bailian', 6000);
    d.advance(300000);
    assert.deepEqual(d.daemon.tick().map((x) => x.session), ['s1']);
});
check('daemon: cooldownShared off falls back to the session clock', () => {
    const d = sharedDaemon({ cooldownShared: false });
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 0, 1024);
    d.advance(6000000);
    joinSession(d, 's2', 'token-plan', 6000);
    d.advance(300000);
    assert.deepEqual(d.daemon.tick().map((x) => x.session), ['s1']);
});
check('daemon: snapshot reports the shared window and its holders', () => {
    const d = sharedDaemon();
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 0, 1024);
    d.advance(600000);
    joinSession(d, 's2', 'token-plan', 8000);
    const snap = d.daemon.snapshot('s2');
    assert.equal(snap.cooldown.shared, true);
    assert.equal(snap.cooldown.holders, 2);
    assert.equal(snap.cooldown.elapsedMs, 600000);
});
// —— 默认保活模式（defaultMode）：只接管没人认领的模型 ——
const cooldownOf = (cfg, model) => resolveCooldown({ model, cooldownModels: cfg.cooldownModels, defaultMode: cfg.defaultMode, cooldownDefaultMs: parseDuration(String(cfg.cooldownDefault)), claimedSource: profileOf(cfg)(model).source });
check('field: defaultMode is an enum defaulting to warmth', () => {
    const f = fieldByKey('defaultMode');
    assert.equal(f.type, 'enum');
    assert.equal(defaults().defaultMode, 'warmth');
    assert.deepEqual(f.options.map((o) => o.value), ['warmth', 'cooldown']);
});
check('field: cooldownDefault is a duration defaulting to 105m', () => {
    assert.equal(fieldByKey('cooldownDefault').type, 'duration');
    assert.equal(defaults().cooldownDefault, '105m');
});
check('coerce: defaultMode rejects an unknown value', () => assert.throws(() => coerce(fieldByKey('defaultMode'), 'loud'), /not one of/));
check('cooldown: the explicit list wins over the default mode', () => {
    const cfg = { cooldownModels: 'deepseek=105m', defaultMode: 'cooldown', cooldownDefault: '200m', modelIdle: '' };
    const hit = cooldownOf(cfg, 'deepseek-v4.1-flash-1017');
    assert.equal(hit.ms, 6300000);
    assert.equal(hit.source, 'config');
    assert.equal(hit.pattern, 'deepseek');
});
check('cooldown: an unlisted model follows a cooldown default', () => {
    const cfg = { cooldownModels: '', defaultMode: 'cooldown', cooldownDefault: '200m', modelIdle: '' };
    const hit = cooldownOf(cfg, 'qwen3.8-max');
    assert.equal(hit.ms, 12000000);
    assert.equal(hit.source, 'default');
    assert.equal(hit.pattern, null);
});
check('cooldown: a warmth default leaves the unlisted model on warmth', () => {
    const cfg = { cooldownModels: '', defaultMode: 'warmth', cooldownDefault: '105m', modelIdle: '' };
    assert.equal(cooldownOf(cfg, 'qwen3.8-max'), null);
});
check('cooldown: an explicit warmth threshold beats a cooldown default', () => {
    const cfg = { cooldownModels: '', defaultMode: 'cooldown', cooldownDefault: '105m', modelIdle: 'qwen=2m' };
    assert.equal(cooldownOf(cfg, 'qwen3.8-max'), null);
    assert.equal(cooldownOf(cfg, 'gemini-3.8-flash'), null);
});
check('cooldown: an unknown model name is never given the default mode', () => {
    const cfg = { cooldownModels: '', defaultMode: 'cooldown', cooldownDefault: '105m', modelIdle: '' };
    assert.equal(cooldownOf(cfg, ''), null);
});
function modeDaemon(defaultMode) {
    const calls = [];
    let clock = 0;
    const cfg = { enabled: true, idleBeforeSmokeMs: 7200000, modelIdle: '', cooldownModels: 'deepseek=105m', defaultMode, cooldownDefault: '30m', maxSmokes: 2, maxSmokesCap: 240, closeoutRatio: 0.3, contextWindowTokens: 200000, dryRun: false };
    const daemon = createDaemon({ cfg, profileFor: profileOf(cfg), cooldownFor: (m) => cooldownOf(cfg, m), now: () => clock, log: () => {} });
    daemon.noteAgent('s1', { followup: (m) => calls.push(m) });
    return { cfg, daemon, calls, advance: (ms) => { clock += ms; } };
}
check('daemon: a cooldown default arms an unlisted model without a list entry', () => {
    const d = modeDaemon('cooldown');
    d.daemon.noteModel('s1', 'qwen3.8-max');
    d.advance(29 * 60000);
    assert.equal(d.daemon.tick().length, 0);
    d.advance(60000);
    const out = d.daemon.tick();
    assert.equal(out[0].action, 'cooldown');
    assert.equal(d.calls[0].content[0].text, COOLDOWN_TEXT);
});
check('daemon: the same model stays on warmth when the default is warmth', () => {
    const d = modeDaemon('warmth');
    d.daemon.noteModel('s1', 'qwen3.8-max');
    d.advance(30 * 60000);
    assert.equal(d.daemon.tick().length, 0);
    d.advance(7200000 - 30 * 60000);
    assert.equal(d.daemon.tick()[0].action, 'smoke');
});
check('daemon: a model claimed by the default table keeps warming under a cooldown default', () => {
    const d = modeDaemon('cooldown');
    d.daemon.noteModel('s1', 'gemini-3.8-flash');
    d.advance(181000);
    assert.equal(d.daemon.tick()[0].action, 'smoke');
});
check('daemon: the snapshot names the mode in force and where the cooldown came from', () => {
    const d = modeDaemon('cooldown');
    d.daemon.noteModel('s1', 'qwen3.8-max');
    d.daemon.noteCacheReading('s1', 'token-plan', 'qwen3.8-max', 0, 1024);
    const snap = d.daemon.snapshot('s1');
    assert.equal(snap.mode, 'cooldown');
    assert.equal(snap.cooldown.source, 'default');
});
check('daemon: a model with no name yet has no mode', () => {
    const d = modeDaemon('cooldown');
    const snap = d.daemon.snapshot('s1');
    assert.equal(snap.mode, null);
});
// —— 过期危险线与自动重入静默 ——
const { parseCooldown, formatCooldown, dangerOf } = await import('../models.js');
check('models: cooldown list takes an explicit danger line', () => {
    const [[pattern, warn, danger]] = parseCooldown('deepseek=105m/120m');
    assert.equal(pattern, 'deepseek');
    assert.equal(warn, 6300000);
    assert.equal(danger, 7200000);
});
check('models: a single value derives the danger line', () => {
    const [[, warn, danger]] = parseCooldown('deepseek=105m');
    assert.equal(danger, dangerOf(warn));
    assert.equal(danger, 7245000);
});
check('models: a danger line below the warning line is rejected', () => assert.throws(() => parseCooldown('deepseek=120m/105m'), /below the warning line/));
check('models: cooldown format round trips', () => assert.equal(formatCooldown(parseCooldown('deepseek=105m/120m')), 'deepseek=1h45m/2h'));
check('coerce: cooldownMap canonicalises both lines', () => assert.equal(coerce(fieldByKey('cooldownModels'), 'Deepseek=6300s/2h'), 'deepseek=1h45m/2h'));
check('coerce: cooldownMap rejects a bad danger line', () => assert.throws(() => coerce(fieldByKey('cooldownModels'), 'deepseek=105m/1m'), /below the warning line/));
check('field: cooldownDangerDefault defaults to 120m', () => {
    assert.equal(fieldByKey('cooldownDangerDefault').type, 'duration');
    assert.equal(defaults().cooldownDangerDefault, '120m');
});
check('daemon: a window past the danger line is cleared without a warning', () => {
    const d = makeColdDaemon();
    d.daemon.noteAgent('s1', { followup: (m) => d.calls.push(m) });
    d.daemon.noteModel('s1', 'deepseek-v4.1-flash-1017');
    d.advance(7300000);
    assert.equal(d.daemon.tick().length, 0);
    assert.equal(d.calls.length, 0);
    assert.equal(d.daemon.snapshot('s1').cooldown.waiting, true);
    d.advance(1000000);
    assert.equal(d.daemon.tick().length, 0);
});
check('daemon: a fire clears the window and waits for a re-entry', () => {
    const d = makeColdDaemon();
    d.daemon.noteAgent('s1', { followup: (m) => d.calls.push(m) });
    d.daemon.noteModel('s1', 'deepseek-v4.1-flash-1017');
    d.advance(6400000);
    assert.equal(d.daemon.tick()[0].action, 'cooldown');
    assert.equal(d.daemon.snapshot('s1').cooldown.waiting, true);
    d.advance(6400000);
    assert.equal(d.daemon.tick().length, 0);
    assert.equal(d.calls.length, 1);
});
check('daemon: timing restarts only when the cache re-enters', () => {
    const d = makeColdDaemon();
    d.daemon.noteAgent('s1', { followup: (m) => d.calls.push(m) });
    d.daemon.noteModel('s1', 'deepseek-v4.1-flash-1017');
    d.advance(6400000);
    d.daemon.tick();
    d.advance(6400000);
    assert.equal(d.daemon.tick().length, 0);
    d.daemon.noteCacheReading('s1', 'token-plan', 'deepseek-v4.1-flash-1017', 0, 1024);
    const restarted = d.daemon.snapshot('s1');
    assert.equal(restarted.cooldown.waiting, false);
    assert.equal(restarted.cooldown.elapsedMs, 0);
    assert.equal(restarted.cooldown.auto, true);
    d.advance(1000000);
    assert.equal(d.daemon.snapshot('s1').cooldown.elapsedMs, 1000000);
});
check('daemon: an automatic re-entry times and renders but never auto-closes out', () => {
    const d = makeColdDaemon();
    d.daemon.noteAgent('s1', { followup: (m) => d.calls.push(m) });
    d.daemon.noteModel('s1', 'deepseek-v4.1-flash-1017');
    d.advance(6400000);
    d.daemon.tick();
    d.daemon.noteCacheReading('s1', 'token-plan', 'deepseek-v4.1-flash-1017', 0, 1024);
    const opened = d.daemon.snapshot('s1');
    assert.equal(opened.cooldown.auto, true);
    assert.equal(opened.cooldown.waiting, false);
    d.advance(6400000);
    assert.equal(d.daemon.tick().length, 0);
    assert.equal(d.calls.length, 1);
    assert.equal(d.daemon.snapshot('s1').cooldown.elapsedMs, 6400000);
    d.advance(1000000);
    assert.equal(d.daemon.tick().length, 0);
    assert.equal(d.daemon.snapshot('s1').cooldown.waiting, true);
    assert.equal(d.calls.length, 1);
});
check('daemon: a human re-entry after the danger line warns again', () => {
    const d = makeColdDaemon();
    d.daemon.noteAgent('s1', { followup: (m) => d.calls.push(m) });
    d.daemon.noteModel('s1', 'deepseek-v4.1-flash-1017');
    d.advance(6400000);
    d.daemon.tick();
    d.daemon.noteCacheReading('s1', 'token-plan', 'deepseek-v4.1-flash-1017', 0, 1024);
    d.advance(7300000);
    d.daemon.tick();
    d.daemon.noteCacheReading('s1', 'token-plan', 'deepseek-v4.1-flash-1017', 0, 1024);
    d.advance(6400000);
    assert.equal(d.daemon.tick()[0].action, 'cooldown');
    assert.equal(d.calls.length, 2);
});
check('daemon: a late session past the danger line is cleared, not warned', () => {
    const d = sharedDaemon();
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 0, 1024);
    d.advance(7300000);
    joinSession(d, 's2', 'token-plan', 8000);
    assert.equal(d.daemon.tick().length, 0);
    assert.equal(d.calls.length, 0);
});
check('daemon: the snapshot exposes the danger line', () => {
    const d = makeColdDaemon();
    d.daemon.noteAgent('s1', { followup: () => {} });
    d.daemon.noteModel('s1', 'deepseek-v4.1-flash-1017');
    const snap = d.daemon.snapshot('s1');
    assert.equal(snap.cooldown.totalMs, 6300000);
    assert.equal(snap.cooldown.dangerMs, 7245000);
});
// —— 操作员消息解除自动重入静默 ——
check('daemon: an operator message restores warnings inside the control region', () => {
    const d = makeColdDaemon();
    d.daemon.noteAgent('s1', { followup: (m) => d.calls.push(m) });
    d.daemon.noteModel('s1', 'deepseek-v4.1-flash-1017');
    d.advance(6400000);
    d.daemon.tick();
    d.daemon.noteCacheReading('s1', 'token-plan', 'deepseek-v4.1-flash-1017', 0, 1024);
    d.advance(6400000);
    assert.equal(d.daemon.tick().length, 0);
    d.daemon.noteOperatorRequest('s1', 'msg-operator-1');
    assert.equal(d.daemon.snapshot('s1').cooldown.auto, false);
    assert.equal(d.daemon.tick()[0].action, 'cooldown');
    assert.equal(d.calls.length, 2);
});
check('daemon: the plugin message itself does not restore warnings', () => {
    const d = makeColdDaemon();
    d.daemon.noteAgent('s1', { followup: (m) => d.calls.push(m) });
    d.daemon.noteModel('s1', 'deepseek-v4.1-flash-1017');
    d.advance(6400000);
    d.daemon.tick();
    d.daemon.noteCacheReading('s1', 'token-plan', 'deepseek-v4.1-flash-1017', 0, 1024);
    d.advance(6400000);
    d.daemon.noteOperatorRequest('s1', d.calls[0].id);
    assert.equal(d.daemon.tick().length, 0);
    assert.equal(d.calls.length, 1);
});
check('daemon: an operator request that causes a re-entry restarts the timer', () => {
    const d = makeColdDaemon();
    d.daemon.noteAgent('s1', { followup: (m) => d.calls.push(m) });
    d.daemon.noteModel('s1', 'deepseek-v4.1-flash-1017');
    d.advance(6400000);
    d.daemon.tick();
    d.daemon.noteCacheReading('s1', 'token-plan', 'deepseek-v4.1-flash-1017', 8000, 1024);
    d.advance(6400000);
    d.daemon.noteOperatorRequest('s1', 'msg-operator-2');
    d.daemon.noteCacheReading('s1', 'token-plan', 'deepseek-v4.1-flash-1017', 100, 1024);
    const snap = d.daemon.snapshot('s1');
    assert.equal(snap.cooldown.elapsedMs, 0);
    assert.equal(snap.cooldown.auto, false);
    assert.equal(d.daemon.tick().length, 0);
});
// —— 混合模式：保活与过期并行（同一模型两项都配）——
function mixedDaemon(overrides) {
    const calls = [];
    let clock = 0;
    const cfg = { enabled: true, idleBeforeSmokeMs: 90000, modelIdle: 'deepseek=1m', closeoutRatio: 0.3, maxSmokes: 2, maxSmokesCap: 240, contextWindowTokens: 200000, dryRun: false, cooldownModels: 'deepseek=105m', cooldownShared: true, cooldownHitFloor: 0.4, ...(overrides || {}) };
    const profileFor = profileOf(cfg);
    const daemon = createDaemon({ cfg, profileFor, cooldownFor: (model) => resolveCooldown({ model, cooldownModels: cfg.cooldownModels, claimedSource: profileFor(model).source }), now: () => clock, log: () => {} });
    return { cfg, daemon, calls, advance: (ms) => { clock += ms; } };
}
check('models: mixed needs the model configured for both warmth and cooldown', () => {
    assert.equal(resolveCooldown({ model: 'deepseek-x', cooldownModels: 'deepseek=105m', claimedSource: 'config' }).mixed, true);
    assert.equal(resolveCooldown({ model: 'deepseek-x', cooldownModels: 'deepseek=105m', claimedSource: 'env' }).mixed, true);
    assert.equal(resolveCooldown({ model: 'deepseek-x', cooldownModels: 'deepseek=105m', claimedSource: 'default' }).mixed, false);
    assert.equal(resolveCooldown({ model: 'deepseek-x', cooldownModels: 'deepseek=105m', claimedSource: 'fallback' }).mixed, false);
});
check('daemon: mixed mode warms a session before the cooldown line', () => {
    const d = mixedDaemon();
    d.daemon.noteAgent('s1', { followup: (m) => d.calls.push(m) });
    d.daemon.noteModel('s1', COLD_MODEL);
    d.advance(61000);
    assert.equal(d.daemon.tick()[0].action, 'smoke');
    assert.equal(d.daemon.snapshot('s1').mode, 'mixed');
    assert.equal(d.calls.length, 1);
});
check('daemon: mixed mode stops warming once the cooldown fires', () => {
    const d = mixedDaemon();
    d.daemon.noteAgent('s1', { followup: (m) => d.calls.push(m) });
    d.daemon.noteModel('s1', COLD_MODEL);
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 8000, 1024, 10000);
    d.advance(6300001);
    assert.equal(d.daemon.tick()[0].action, 'cooldown');
    assert.equal(d.daemon.snapshot('s1').cooldown.warmingStopped, true);
    d.advance(300000);
    assert.equal(d.daemon.tick().length, 0);
    assert.equal(d.calls.length, 1);
});
check('daemon: mixed mode resumes warming after an operator request', () => {
    const d = mixedDaemon();
    d.daemon.noteAgent('s1', { followup: (m) => d.calls.push(m) });
    d.daemon.noteModel('s1', COLD_MODEL);
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 8000, 1024, 10000);
    d.advance(6300001);
    d.daemon.tick();
    d.daemon.noteOperatorRequest('s1', 'msg-operator-3');
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 8000, 1024, 10000);
    d.daemon.noteActivity('s1');
    d.advance(61000);
    assert.equal(d.daemon.tick()[0].action, 'smoke');
});
check('daemon: mixed warmth only refreshes the count on a major loss', () => {
    const d = mixedDaemon();
    d.daemon.noteAgent('s1', { followup: (m) => d.calls.push(m) });
    d.daemon.noteModel('s1', COLD_MODEL);
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 8000, 1024, 10000);
    d.advance(3000000);
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 9000, 1024, 10000);
    assert.equal(d.daemon.snapshot('s1').cooldown.elapsedMs, 3000000);
    d.advance(3000000);
    d.daemon.noteCacheReading('s1', 'token-plan', COLD_MODEL, 3000, 1024, 10000);
    assert.equal(d.daemon.snapshot('s1').cooldown.elapsedMs, 0);
});
console.log('RESULT cache-keepalive fixtures: pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
