/**
 * Fixtures for integrated dsh-request-guard: repair, rollback, warning channels,
 * circuit breaker and vendored session-repair engine.
 * Run: node dsh-plugins/dsh-request-guard/test/rollback.mjs
 */
import assert from 'node:assert/strict';
import { apply, SETTINGS_FIELDS, DEFAULTS } from '../index.js';
import { planRollback, buildWarningText, buildReplacement, cleanText, describeToolCalls } from '../lib/rollback.js';
import { coerce } from '../settings.js';
import { createHandler as createSessionRepairHandler } from '../lib/session-repair/index.js';
import { findEmptyToolChains } from '../lib/session-repair/repair.js';

let pass = 0;
let failCount = 0;
function check(name, fn) {
    return Promise.resolve().then(fn).then(() => { pass++; console.log('PASS ' + name); }).catch((e) => { failCount++; console.log('FAIL ' + name + ': ' + (e && e.stack ? e.stack : e)); });
}

const assistantEvent = (seq, turn, step, blocks) => ({ seq, type: 'assistant/message', data: { turn, step, message: { role: 'assistant', content: blocks } } });
const toolResultEvent = (seq, turn, step, callId) => ({ seq, type: 'tool/result', data: { turn, step, message: { role: 'toolResult', toolCallId: callId, toolCallId2: callId, content: [{ type: 'tool-result', toolCallId: callId, content: [] }], source: { kind: 'tool', callId } } } });
const userEvent = (seq, text) => ({ seq, type: 'user/message', data: { role: 'user', id: 'u' + seq, content: [{ type: 'text', text }], source: { kind: 'user' } } });
const systemEvent = (seq) => ({ seq, type: 'system/message', data: { turn: 1, step: 1, message: { role: 'system', id: 'sys', content: [{ type: 'text', text: 'sys' }], source: { kind: 'system-prompt' } } } });

class FakeSession {
    constructor(events, id = 'session-test') {
        this.id = id;
        this.events = events.slice();
        this.seq = this.events.length;
        this.nodes = this.events.map((e) => e.seq);
        this.appendCalls = [];
    }
    eventAt(seq) { return this.events[seq]; }
    get surface() { return { nodes: this.nodes.slice() }; }
    append(type, data, opts) {
        const seq = this.events.length;
        const event = { seq, type, data, surfaceOp: opts.surfaceOp, sourceEventSeqs: opts.sourceEventSeqs };
        if (opts.surfaceOp === 'append') this.nodes.push(seq);
        else if (opts.surfaceOp?.op === 'replace') {
            const first = this.nodes.indexOf(opts.surfaceOp.startSeq);
            const last = this.nodes.indexOf(opts.surfaceOp.endSeq);
            if (first < 0 || last < first) throw new Error('replace range not on current surface');
            const removed = this.nodes.slice(first, last + 1);
            for (const shadowed of removed) {
                if (!Array.isArray(opts.sourceEventSeqs) || !opts.sourceEventSeqs.includes(shadowed)) throw new Error('sourceEventSeqs omits ' + shadowed);
            }
            this.nodes.splice(first, removed.length, seq);
        }
        this.events.push(event);
        this.seq = this.events.length;
        this.appendCalls.push({ type, data, opts });
        return event;
    }
}

function fixtureSession() {
    const events = [
        systemEvent(0),
        userEvent(1, 'do the task'),
        assistantEvent(2, 1, 1, [{ type: 'tool-call', id: 'c1', name: 'pwsh', arguments: '{"command":"curl https://user:pass@example.test/api?api_key=SECRET123"}' }]),
        toolResultEvent(3, 1, 1, 'c1'),
        userEvent(4, 'runtime context for next step'),
    ];
    events.forEach((e, i) => { e.seq = i; });
    return new FakeSession(events);
}

function fakeCtx(llmService) {
    const listeners = new Map();
    const routes = [];
    const goals = { current: null, blocked: [], got: 0 };
    const ctx = {
        on(event, fn) { const arr = listeners.get(event) ?? []; arr.push(fn); listeners.set(event, arr); return () => {}; },
        inject(deps, cb) {
            if (deps.includes('llm') && llmService) {
                cb({ effect(fn) { fn(); return () => {}; }, get() { return llmService; } });
            }
        },
        effect(fn) { const d = fn(); return d; },
        webServer: { register(route) { routes.push(route); return () => {}; } },
        get(name) {
            if (name === 'goals') return {
                get(agent) { goals.got += 1; return goals.current; },
                block(agent, ref, reason) { goals.blocked.push({ ref, reason }); goals.current = { ...goals.current, phase: 'blocked' }; return goals.current; },
                disarm() { return goals.current; },
            };
            return undefined;
        },
        _listeners: listeners,
        _routes: routes,
        _goals: goals,
    };
    return ctx;
}

async function fireRequestError(ctx, payload, downstream = async () => undefined) {
    const handlers = ctx._listeners.get('agent/request-error') ?? [];
    let next = downstream;
    for (let i = handlers.length - 1; i >= 0; i -= 1) {
        const handler = handlers[i];
        const prev = next;
        next = () => handler(payload, prev);
    }
    return next();
}

await check('planRollback selects the last completed assistant step unit and keeps the prefix', () => {
    const session = fixtureSession();
    const plan = planRollback(session);
    assert.equal(plan.ok, true, JSON.stringify(plan));
    assert.equal(plan.startSeq, 2);
    assert.equal(plan.endSeq, 3);
    assert.deepEqual(plan.shadowedSeqs, [2, 3]);
    assert.equal(plan.toolCalls.length, 1);
    assert.equal(plan.toolCalls[0].name, 'pwsh');
});

await check('bad sample: unpaired tool-call is refused, never cut between call and result', () => {
    const events = [systemEvent(0), userEvent(1, 'x'), assistantEvent(2, 1, 1, [{ type: 'tool-call', id: 'c1', name: 'pwsh', arguments: '{}' }])];
    events.forEach((e, i) => { e.seq = i; });
    const plan = planRollback(new FakeSession(events));
    assert.equal(plan.ok, false);
    assert.equal(plan.reason, 'tool-pairing-mismatch');
});

await check('bad sample: no previous assistant step -> no-previous-step', () => {
    const events = [systemEvent(0), userEvent(1, 'only user')];
    events.forEach((e, i) => { e.seq = i; });
    const plan = planRollback(new FakeSession(events));
    assert.equal(plan.ok, false);
    assert.equal(plan.reason, 'no-previous-step');
});

await check('warning text includes failure, tool snippet; secrets redacted and bounded', () => {
    const session = fixtureSession();
    const plan = planRollback(session);
    const cfg = { ...DEFAULTS, toolCallSnippetMaxChars: 300, failureMessageMaxChars: 120 };
    const text = buildWarningText({ failure: { code: 'INVALID_REQUEST', message: 'bad request bearer abcSECRET' }, plan, cfg, consecutive: 1, max: 2 });
    assert.match(text, /INVALID_REQUEST/);
    assert.match(text, /Triggering tool call/);
    assert.match(text, /pwsh\(/);
    assert.doesNotMatch(text, /SECRET123/);
    assert.doesNotMatch(text, /abcSECRET/);
    assert.match(text, /rolled back one step/);
    assert.match(text, /1\/2/);
});

await check('cleanText strips control chars; snippet cap actually changes output', () => {
    assert.equal(cleanText('a\u0000b\n c', 100), 'a b c');
    const calls = [{ name: 'pwsh', arguments: 'x'.repeat(200) }];
    const short = describeToolCalls(calls, 20);
    const long = describeToolCalls(calls, 200);
    assert.ok(long.length > short.length);
    assert.ok(short.endsWith('…'));
});

await check('replacement event: context channel is developer/message, user channel is user/message', () => {
    const plan = planRollback(fixtureSession());
    const dev = buildReplacement({ channel: 'context', warningText: 'warn', plan, turn: 1, step: 2, makeId: () => 'id-1' });
    assert.equal(dev.type, 'developer/message');
    assert.equal(dev.data.turn, 1);
    assert.equal(dev.data.step, 2);
    assert.equal(dev.data.message.role, 'developer');
    assert.deepEqual(dev.opts.surfaceOp, { op: 'replace', startSeq: 2, endSeq: 3 });
    assert.deepEqual(dev.opts.sourceEventSeqs, [2, 3]);
    const usr = buildReplacement({ channel: 'user', warningText: 'warn', plan, turn: 1, step: 2, makeId: () => 'id-2' });
    assert.equal(usr.type, 'user/message');
    assert.equal(usr.data.role, 'user');
    assert.equal(usr.data.source.kind, 'request-guard');
    assert.equal(usr.data.turn, undefined);
    const bad = buildReplacement({ channel: 'context', warningText: 'warn', plan, turn: 0, step: 2 });
    assert.equal(bad, null);
});

await check('rollback appends surface replace and retries; prefix and trailing nodes survive', async () => {
    const session = fixtureSession();
    const ctx = fakeCtx();
    apply(ctx, { noticeChannel: 'context', maxConsecutiveRollbacks: 3 });
    const result = await fireRequestError(ctx, {
        agent: { session }, turn: 1, step: 2, failure: { code: 'INVALID_REQUEST', message: 'content rejected' }, signal: { aborted: false },
    });
    assert.deepEqual(result, { kind: 'retry' });
    assert.equal(session.appendCalls.length, 1);
    const call = session.appendCalls[0];
    assert.equal(call.type, 'developer/message');
    assert.equal(call.opts.surfaceOp.op, 'replace');
    assert.deepEqual(call.opts.sourceEventSeqs, [2, 3]);
    assert.deepEqual(session.nodes, [0, 1, session.events.length - 1, 4]);
    assert.match(call.data.message.content[0].text, /Context rolled back one step/);
    assert.equal(JSON.stringify(session.events.slice(0, 2)), JSON.stringify(fixtureSession().events.slice(0, 2)));
});

await check('config noticeChannel=user switches the warning to user/message', async () => {
    const session = fixtureSession();
    const ctx = fakeCtx();
    apply(ctx, { noticeChannel: 'user' });
    await fireRequestError(ctx, { agent: { session }, turn: 1, step: 2, failure: { code: 'UNKNOWN', message: 'x' }, signal: { aborted: false } });
    assert.equal(session.appendCalls[0].type, 'user/message');
    assert.equal(session.appendCalls[0].data.role, 'user');
});

await check('includeToolCallSnippet=false changes warning content', async () => {
    const session = fixtureSession();
    const ctx = fakeCtx();
    apply(ctx, { includeToolCallSnippet: false });
    await fireRequestError(ctx, { agent: { session }, turn: 1, step: 2, failure: { code: 'UNKNOWN', message: 'x' }, signal: { aborted: false } });
    const text = session.appendCalls[0].data.message.content[0].text;
    assert.doesNotMatch(text, /pwsh\(/);
    assert.match(text, /omitted by configuration/);
});

await check('consecutive rollback limit blocks the active goal and stops retrying', async () => {
    const session = fixtureSession();
    const ctx = fakeCtx();
    apply(ctx, { maxConsecutiveRollbacks: 1 });
    ctx._goals.current = { id: 'goal-1', revision: 3, phase: 'active' };
    const first = await fireRequestError(ctx, { agent: { session }, turn: 1, step: 2, failure: { code: 'INVALID_REQUEST', message: 'x' }, signal: { aborted: false } });
    assert.deepEqual(first, { kind: 'retry' });
    const second = await fireRequestError(ctx, { agent: { session }, turn: 1, step: 2, failure: { code: 'INVALID_REQUEST', message: 'x' }, signal: { aborted: false } });
    assert.equal(second, undefined);
    assert.equal(ctx._goals.blocked.length, 1);
    assert.equal(ctx._goals.blocked[0].ref.id, 'goal-1');
    assert.equal(ctx._goals.blocked[0].reason.code, 'REQUEST_GUARD_CONSECUTIVE_ROLLBACKS');
});

await check('pre-step resets the consecutive counter; failed rollback escalates without retry', async () => {
    const session = fixtureSession();
    const ctx = fakeCtx();
    apply(ctx, { maxConsecutiveRollbacks: 2 });
    const first = await fireRequestError(ctx, { agent: { session }, turn: 1, step: 2, failure: { code: 'UNKNOWN', message: 'x' }, signal: { aborted: false } });
    assert.deepEqual(first, { kind: 'retry' });
    const preStep = ctx._listeners.get('agent/pre-step')[0];
    await new Promise((resolve) => preStep({ agent: { session } }, resolve));
    // A new completed assistant step on the same session proves the counter was cleared.
    session.append('assistant/message', { turn: 1, step: 2, message: { role: 'assistant', content: [{ type: 'text', text: 'next' }] } }, { surfaceOp: 'append' });
    const again = await fireRequestError(ctx, { agent: { session }, turn: 1, step: 3, failure: { code: 'UNKNOWN', message: 'x' }, signal: { aborted: false } });
    assert.deepEqual(again, { kind: 'retry' }, 'counter was reset by pre-step');
    // A session with no previous assistant step escalates without retry.
    const noPlanSession = new FakeSession([systemEvent(0), userEvent(1, 'x')], 'session-no-plan');
    const result = await fireRequestError(ctx, { agent: { session: noPlanSession }, turn: 1, step: 2, failure: { code: 'UNKNOWN', message: 'x' }, signal: { aborted: false } });
    assert.equal(result, undefined);
    assert.equal(noPlanSession.appendCalls.length, 0);
});

await check('aborted failures never roll back; disabled guard has no side effects', async () => {
    const session = fixtureSession();
    const ctx = fakeCtx();
    apply(ctx, {});
    const aborted = await fireRequestError(ctx, { agent: { session }, turn: 1, step: 2, failure: { code: 'ABORTED', message: 'stop' }, signal: { aborted: true } });
    assert.equal(aborted, undefined);
    assert.equal(session.appendCalls.length, 0);
    const session2 = fixtureSession();
    const ctx2 = fakeCtx();
    apply(ctx2, { enabled: false });
    const off = await fireRequestError(ctx2, { agent: { session: session2 }, turn: 1, step: 2, failure: { code: 'UNKNOWN', message: 'x' }, signal: { aborted: false } });
    assert.equal(off, undefined);
    assert.equal(session2.appendCalls.length, 0);
});

await check('B layer wraps streamWithRegistration on the prototype and repairs outbound messages', async () => {
    class FakeLlm {
        constructor() { this.seen = []; }
        streamWithRegistration(options) { this.seen.push(options); return (async function* () { yield { type: 'finish', reason: { kind: 'stop' } }; })(); }
        stream(options) { return this.streamWithRegistration(options); }
    }
    const service = new FakeLlm();
    const ctx = fakeCtx(service);
    apply(ctx, {});
    const input = { sessionId: 's-b', messages: [{ role: 'assistant', content: [{ type: 'tool-call', id: 'c1', name: '', arguments: {} }] }, { role: 'user', content: 'x' }] };
    for await (const _chunk of service.streamWithRegistration(input, undefined)) { /* consume */ }
    assert.equal(service.seen.length, 1);
    assert.equal(service.seen[0].messages.length, 1);
    assert.equal(input.messages.length, 2, 'caller array identity/content is untouched');
});

await check('B layer preserves host-shaped raw JSON string arguments across repeated requests', async () => {
    class FakeLlm {
        constructor() { this.seen = []; }
        streamWithRegistration(options) { this.seen.push(options); return (async function* () { yield { type: 'finish', reason: { kind: 'stop' } }; })(); }
        stream(options) { return this.streamWithRegistration(options); }
    }
    const service = new FakeLlm();
    const ctx = fakeCtx(service);
    apply(ctx, {});
    const raw = '{"code":"inspect(1)","description":"x"}';
    const messages = [
        { role: 'assistant', content: [{ type: 'tool-call', id: 'c1', name: 'run_code', arguments: raw }] },
        { role: 'toolResult', content: [{ type: 'tool-result', toolCallId: 'c1', content: [] }] },
        { role: 'user', content: 'next' },
    ];
    const input = { sessionId: 's-host', messages };
    for (let i = 0; i < 3; i += 1) {
        for await (const _chunk of service.streamWithRegistration(input, undefined)) { /* consume */ }
    }
    assert.equal(service.seen.length, 3);
    for (const seen of service.seen) {
        assert.equal(seen, input, 'unchanged options identity');
        assert.equal(seen.messages, messages, 'unchanged message array identity');
        assert.equal(seen.messages[0].content[0].arguments, raw, 'raw JSON string preserved byte-for-byte');
    }
    const route = ctx._routes.find((r) => r.kind === 'prefix' && r.path === '/request-guard');
    let body = '';
    await route.handler({ method: 'GET', url: '/api/stats' }, { writeHead() {}, end(s) { body = String(s); } });
    const stats = JSON.parse(body).stats;
    assert.equal(stats.normalizedArguments, 0);
    assert.equal(stats.repairedRequests, 0);
});

await check('repair attempt precedes rollback: outbound repair marks retry for INVALID_REQUEST', async () => {
    class FakeLlm {
        streamWithRegistration(options) { return (async function* () { yield { type: 'finish', reason: { kind: 'stop' } }; })(); }
        stream(options) { return this.streamWithRegistration(options); }
    }
    const ctx = fakeCtx(new FakeLlm());
    apply(ctx, { maxConsecutiveRollbacks: 3 });
    const session = fixtureSession();
    const input = { sessionId: session.id, messages: [{ role: 'assistant', content: [{ type: 'tool-call', id: 'c1', name: '', arguments: {} }] }, { role: 'user', content: 'x' }] };
    for await (const _chunk of Object.getPrototypeOf(new FakeLlm()).streamWithRegistration.call(new FakeLlm(), input)) { /* noop */ }
    // The real wrapper is on FakeLlm.prototype after apply; invoke it through a fresh instance.
    const instance = new FakeLlm();
    for await (const _chunk of instance.streamWithRegistration(input, undefined)) { /* consume */ }
    const res = await fireRequestError(ctx, { agent: { session }, turn: 1, step: 2, failure: { code: 'INVALID_REQUEST', message: 'provider says no' }, signal: { aborted: false } });
    assert.deepEqual(res, { kind: 'retry' });
    assert.equal(session.appendCalls.length, 0, 'repair retry did not need a rollback');
});

await check('vendored session-repair engine is importable and registered as an endpoint', async () => {
    assert.deepEqual(findEmptyToolChains([]), []);
    const ctx = fakeCtx();
    apply(ctx, {});
    const paths = ctx._routes.map((r) => r.path);
    assert.ok(paths.includes('/request-guard/session-repair'));
    assert.ok(paths.includes('/api/request-guard/config'));
    const handler = createSessionRepairHandler(ctx);
    const res = await handler('inspect', { sessionId: '../bad' });
    assert.equal(res.ok, false);
    assert.equal(res.error.code, 'bad-request');
});

await check('settings enum coercion rejects an invalid noticeChannel and accepts legal values', () => {
    const field = SETTINGS_FIELDS.find((f) => f.key === 'noticeChannel');
    assert.equal(coerce(field, 'user'), 'user');
    assert.equal(coerce(field, 'context'), 'context');
    assert.throws(() => coerce(field, 'system'), /must be one of/);
});
const summary = `RESULT rollback.mjs: pass=${pass} fail=${failCount}`;
console.log(summary);
if (failCount > 0) process.exit(1);
