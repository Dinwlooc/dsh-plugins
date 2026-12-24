/**
 * Regression for dsh-request-guard pure logic (no harness needed).
 * Run: node dsh-plugins/dsh-request-guard/test/run.mjs
 */
import assert from 'node:assert/strict';
import { repairMessages, resultIds, sanitizeStream, toolCallIds } from '../index.js';

let pass = 0;
let failCount = 0;
function check(name, fn) {
    return Promise.resolve()
        .then(fn)
        .then(() => { pass++; console.log(`PASS ${name}`); })
        .catch((e) => { failCount++; console.log(`FAIL ${name}: ${e.message}`); });
}

const assistant = (blocks) => ({ role: 'assistant', content: blocks });
const call = (id, name, args = {}) => ({ type: 'tool-call', id, name, arguments: JSON.stringify(args) });
const result = (callId) => ({ role: 'toolResult', content: [{ type: 'tool-result', toolCallId: callId, content: [] }] });

await check('clean history is returned untouched (same identity)', () => {
    const messages = [assistant([call('c1', 'read')]), result('c1'), { role: 'user', content: 'hi' }];
    const out = repairMessages(messages, { format: 'legacy' });
    assert.equal(out.changed, false);
    assert.equal(out.messages, messages, 'no copy for a clean history');
    assert.deepEqual(out.report, {
        droppedNamelessCalls: 0, droppedOrphanResults: 0, droppedStrandedResults: 0,
        synthesizedResults: 0, normalizedArguments: 0, droppedAssistants: 0,
    });
});

await check('R1: nameless tool-call block is dropped, its result becomes an orphan (R2)', () => {
    const messages = [
        assistant([call('c1', 'read'), call('c2', '')]),
        result('c1'),
        result('c2'),
    ];
    const out = repairMessages(messages);
    assert.equal(out.changed, true);
    assert.equal(out.report.droppedNamelessCalls, 1);
    assert.deepEqual(toolCallIds(out.messages[0]), ['c1']);
    assert.equal(out.report.synthesizedResults, 0, 'c1 keeps its real result');
    const allResults = out.messages.flatMap((m) => resultIds(m));
    assert.deepEqual(allResults, ['c1'], 'result of the dropped nameless call is gone');
    assert.equal(out.report.droppedOrphanResults, 1);
});

await check('R3: a call whose result disappeared gets a synthetic error result right after', () => {
    const messages = [assistant([call('c1', 'read')]), { role: 'user', content: 'next' }];
    const out = repairMessages(messages, { format: 'legacy' });
    assert.equal(out.report.synthesizedResults, 1);
    assert.equal(out.messages[1].role, 'toolResult');
    assert.equal(out.messages[1].content[0].toolCallId, 'c1');
    assert.equal(out.messages[1].content[0].isError, true);
    assert.equal(out.messages[2].role, 'user', 'inserted before the next message');
});

await check('R3: two calls in one message -> two synthetics when both results are gone', () => {
    const out = repairMessages([assistant([call('a', 'read'), call('b', 'grep')])], { format: 'legacy' });
    assert.equal(out.report.synthesizedResults, 2);
    assert.deepEqual(out.messages.slice(1).map((m) => m.content[0].toolCallId), ['a', 'b']);
});

await check('R4: result stranded after a later assistant message is dropped', () => {
    const messages = [
        assistant([call('a', 'read')]),
        result('a'),
        assistant([call('b', 'read')]),
        result('b'),
        result('a'), // stranded re-play of an older result
    ];
    const out = repairMessages(messages);
    assert.equal(out.report.droppedStrandedResults, 1, 'stranded duplicate is dropped');
    assert.equal(out.report.droppedOrphanResults, 0);
    assert.deepEqual(out.messages.flatMap((m) => resultIds(m)), ['a', 'b']);
});

await check('R5: all-string host-shaped history is unchanged (same identity, zero normalization)', () => {
    const messages = [
        assistant([{ type: 'tool-call', id: 'c1', name: 'run_code', arguments: '{"code":"inspect(1)","description":"x"}' }]),
        result('c1'),
        assistant([{ type: 'tool-call', id: 'c2', name: 'read', arguments: '' }]),
        result('c2'),
        assistant([{ type: 'tool-call', id: 'c3', name: 'read', arguments: '{not json' }]),
        result('c3'),
    ];
    const out = repairMessages(messages);
    assert.equal(out.changed, false);
    assert.equal(out.messages, messages);
    assert.equal(out.report.normalizedArguments, 0);
    assert.equal(out.messages[0].content[0].arguments, '{"code":"inspect(1)","description":"x"}');
    assert.equal(out.messages[2].content[0].arguments, '', 'empty raw string kept');
    assert.equal(out.messages[4].content[0].arguments, '{not json', 'malformed raw string kept conservatively');
});

await check('R5: invalid non-string arguments normalized to legal JSON strings', () => {
    const cases = [
        [{ path: 'x' }, '{"path":"x"}'],
        [null, '{}'],
        [undefined, '{}'],
        [42, '{}'],
        [true, '{}'],
        [[1, 2], '{}'],
    ];
    const messages = [];
    cases.forEach(([value], index) => {
        messages.push(assistant([{ type: 'tool-call', id: 'c' + index, name: 'read', arguments: value }]));
        messages.push(result('c' + index));
    });
    const out = repairMessages(messages);
    assert.equal(out.report.normalizedArguments, cases.length);
    cases.forEach(([, expected], index) => {
        assert.equal(out.messages[index * 2].content[0].arguments, expected);
    });
});

await check('assistant whose only block was a nameless call is removed entirely', () => {
    const out = repairMessages([{ role: 'user', content: 'hi' }, assistant([call('', '')]), { role: 'user', content: 'again' }]);
    assert.equal(out.report.droppedAssistants, 1);
    assert.deepEqual(out.messages.map((m) => m.role), ['user', 'user']);
});

await check('mixed result message keeps only blocks whose call survives', () => {
    const mixed = { role: 'toolResult', content: [
        { type: 'tool-result', toolCallId: 'known', content: [] },
        { type: 'tool-result', toolCallId: 'ghost', content: [] },
    ] };
    const out = repairMessages([assistant([call('known', 'read')]), mixed]);
    assert.deepEqual(resultIds(out.messages[1]), ['known']);
    assert.equal(out.report.droppedOrphanResults, 1);
});

await check('stage A: empty tool-call ids are filled, stable per block index', async () => {
    let n = 0;
    const makeId = (index) => `synth-${index}-${++n}`;
    const stats = { filledIds: 0, streams: 0 };
    const chunks = [
        { type: 'tool-call-delta', index: 0, id: '', name: 'read' },
        { type: 'tool-call-delta', index: 0, id: '', name: 'read' },
        { type: 'block-end', index: 0, block: { type: 'tool-call', id: '', name: 'read' } },
        { type: 'text-delta', text: 'x' },
    ];
    const out = [];
    for await (const c of sanitizeStream(chunks, makeId, stats)) out.push(c);
    assert.equal(out[0].id, 'synth-0-1');
    assert.equal(out[1].id, 'synth-0-1', 'same index -> same synthetic id');
    assert.equal(out[2].block.id, 'synth-0-1', 'block-end reuses it');
    assert.equal(out[3].type, 'text-delta', 'other chunks pass through');
    assert.equal(stats.filledIds, 3);
    assert.equal(stats.streams, 1);
});

await check('stage A: a named, intact id is never rewritten', async () => {
    const out = [];
    for await (const c of sanitizeStream([{ type: 'block-end', index: 0, block: { type: 'tool-call', id: 'call_real', name: 'read' } }], () => 'x', {})) out.push(c);
    assert.equal(out[0].block.id, 'call_real');
});

// DSH 0.4 message format: assistant tool-call + role 'tool' result (no tool-result blocks).
const v4result = (callId, text = 'ok') => ({
    role: 'tool',
    source: { kind: 'tool', callId },
    toolCallId: callId,
    content: [{ type: 'text', text }],
});

await check('v4: clean tool-role history is returned untouched', () => {
    const messages = [
        { role: 'user', content: [{ type: 'text', text: 'hi' }] },
        assistant([call('c1', 'read')]),
        v4result('c1'),
    ];
    const out = repairMessages(messages);
    assert.equal(out.changed, false);
    assert.equal(out.messages, messages);
    assert.equal(out.report.synthesizedResults, 0);
    assert.equal(out.messages.some((m) => m.role === 'toolResult'), false);
});

await check('v4: missing result synthesizes a modern tool-role message, never legacy toolResult', () => {
    const out = repairMessages([assistant([call('c1', 'read')]), { role: 'user', content: [{ type: 'text', text: 'next' }] }], { format: 'modern' });
    assert.equal(out.changed, true);
    assert.equal(out.report.synthesizedResults, 1);
    const synthetic = out.messages[1];
    assert.equal(synthetic.role, 'tool');
    assert.equal(synthetic.toolCallId, 'c1');
    assert.equal(synthetic.source.kind, 'tool');
    assert.equal(synthetic.isError, true);
    assert.deepEqual(synthetic.content.map((b) => b.type), ['text']);
    assert.equal(out.messages.some((m) => m.role === 'toolResult'), false);
    assert.equal(out.messages.some((m) => (m.content ?? []).some((b) => b.type === 'tool-result')), false);
});

await check('v4: assistant call, then user, then late tool-role result -> synthetic inserted early and late result dropped', () => {
    const out = repairMessages([
        assistant([call('a', 'read')]),
        { role: 'user', content: [{ type: 'text', text: 'interrupt' }] },
        v4result('a'),
    ], { format: 'modern' });
    assert.equal(out.report.synthesizedResults, 1);
    assert.equal(out.report.droppedStrandedResults, 1);
    assert.deepEqual(out.messages.map((m) => m.role), ['assistant', 'tool', 'user']);
    assert.equal(out.messages[1].toolCallId, 'a');
    assert.equal(out.messages[1].isError, true);
});

await check('protocol markers beat user content shape (reverse samples)', () => {
    const legacyArrayUser = repairMessages([
        assistant([call('a', 'read')]),
        result('a'),
        assistant([call('b', 'read')]),
        { role: 'user', content: [{ type: 'text', text: 'next' }] },
    ]);
    assert.equal(legacyArrayUser.messages[3].role, 'toolResult', 'legacy marker wins over array user content');
    const modernStringUser = repairMessages([
        assistant([call('a', 'read')]),
        v4result('a'),
        assistant([call('b', 'read')]),
        { role: 'user', content: 'next' },
    ]);
    assert.equal(modernStringUser.messages[3].role, 'tool', 'modern marker wins over string user content');
    assert.equal(modernStringUser.messages[3].toolCallId, 'b');
});

await check('ambiguous history without result markers fails open (no guessed synthesis)', () => {
    const messages = [assistant([call('c1', 'read')]), { role: 'user', content: [{ type: 'text', text: 'next' }] }];
    const out = repairMessages(messages);
    assert.equal(out.changed, false);
    assert.equal(out.messages, messages);
    assert.equal(out.report.synthesizedResults, 0);
});

await check('mixed result markers fail open for synthesis while cleanup still runs', () => {
    const messages = [
        assistant([call('c1', 'read'), call('c2', 'read')]),
        v4result('c1'),
        result('c2'),
        assistant([call('c3', 'read')]),
        result('ghost'),
        { role: 'user', content: [{ type: 'text', text: 'next' }] },
    ];
    const out = repairMessages(messages);
    assert.equal(out.report.synthesizedResults, 0, 'no synthesis when both markers are present');
    assert.equal(out.report.droppedOrphanResults, 1, 'existing orphan cleanup still runs');
    assert.equal(out.messages.some((m) => m.toolCallId === 'c3' || (m.content ?? []).some((b) => b.toolCallId === 'c3')), false);
});

await check('v4: orphan and stranded tool-role results are dropped; real result counts', () => {
    const out = repairMessages([
        assistant([call('a', 'read')]),
        v4result('a'),
        v4result('ghost'),
        assistant([call('b', 'read')]),
        v4result('b'),
        v4result('a'),
    ]);
    assert.equal(out.report.droppedOrphanResults, 1);
    assert.equal(out.report.droppedStrandedResults, 1);
    assert.equal(out.report.synthesizedResults, 0);
    assert.deepEqual(out.messages.flatMap((m) => resultIds(m)), ['a', 'b']);
});

const summary = `RESULT run.mjs: pass=${pass} fail=${failCount}`;
console.log(summary);
if (failCount > 0) process.exit(1);
