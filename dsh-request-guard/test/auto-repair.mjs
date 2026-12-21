/**
 * Fixtures for session-level auto repair of corrupt stored logs.
 * Run: node dsh-plugins/dsh-request-guard/test/auto-repair.mjs
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import {
    applyOrphanPtcDispatchPlan, attemptAutoRepair, encodeJsonlEvents, findOrphanPtcDispatchPlan,
    installSessionAutoRepair, isRepairableSessionCorruption,
} from '../lib/session-repair/auto-repair.js';
import { decodeJsonl } from '../lib/session-repair/raw-storage.js';

let pass = 0;
let failCount = 0;
function check(name, fn) {
    return Promise.resolve().then(fn).then(() => { pass++; console.log('PASS ' + name); }).catch((e) => { failCount++; console.log('FAIL ' + name + ': ' + (e && e.stack ? e.stack : e)); });
}

const header = (id = 'session-test', cwd = 'C:/tmp/proj') => ({ type: 'session', version: 4, id, cwd, createdAt: 1 });
const event = (seq, type, data = {}, extra = {}) => ({ type, seq, time: 1000 + seq, data, ...extra });
const dispatchStart = (seq, rootCallId) => event(seq, 'tool/ptc-dispatch-start', { rootCallId, parentCallId: rootCallId, subCallId: rootCallId + ':ptc:1', name: 'terminal_open', arguments: { type: 'shell' } });
const dispatchEnd = (seq, rootCallId) => event(seq, 'tool/ptc-dispatch', { rootCallId, parentCallId: rootCallId, subCallId: rootCallId + ':ptc:1', name: 'terminal_open', arguments: { type: 'shell' } });

function sampleEvents() {
    return [
        header(),
        event(0, 'turn/start', { turn: 1 }),
        event(1, 'step/start', { turn: 1, step: 1 }),
        event(2, 'assistant/message', { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'tool-call', id: 'call_real', name: 'run_code', arguments: '{}' }] } }),
        dispatchStart(3, 'call_real'),
        dispatchEnd(4, 'call_real'),
        event(5, 'tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'call_real', source: { kind: 'tool', callId: 'call_real' }, content: [] } }),
        event(6, 'step/end', { turn: 1, step: 1 }),
        event(7, 'turn/end', { turn: 1, reason: { kind: 'completed' } }),
        dispatchStart(8, 'budget-officer-cli-1'),
        dispatchEnd(9, 'budget-officer-cli-1'),
        event(10, 'turn/start', { turn: 2 }),
        event(11, 'user/message', { role: 'user', content: [{ type: 'text', text: 'next' }], source: { kind: 'user' } }, { surfaceOp: 'append' }),
        event(12, 'developer/message', { turn: 2, step: 1, message: { role: 'developer', content: [{ type: 'text', text: 'w' }] } }, { surfaceOp: { op: 'replace', startSeq: 11, endSeq: 11 }, sourceEventSeqs: [11] }),
        event(13, 'turn/end', { turn: 2, reason: { kind: 'completed' } }),
        event(14, 'session/title', { messageSeqs: [11], title: 't', source: { kind: 'user' } }),
    ];
}

await check('orphan PTC dispatch pair outside a turn is removed, seq renumbered, references remapped', () => {
    const events = sampleEvents();
    const plan = findOrphanPtcDispatchPlan(events);
    assert.ok(plan, 'plan exists');
    assert.deepEqual(plan.droppedSeqs, [8, 9]);
    const applied = applyOrphanPtcDispatchPlan(events, plan);
    assert.equal(applied.events.length, events.length - 2);
    const body = applied.events.slice(1);
    assert.deepEqual(body.map(e => e.seq), body.map((_, i) => i));
    const replaced = body[10];
    assert.equal(replaced.type, 'developer/message');
    assert.equal(replaced.seq, 10);
    assert.deepEqual(replaced.surfaceOp, { op: 'replace', startSeq: 9, endSeq: 9 });
    assert.deepEqual(replaced.sourceEventSeqs, [9]);
    assert.deepEqual(body[12].data.messageSeqs, [9]);
    assert.equal(body.filter(e => e.type.startsWith('tool/ptc-dispatch')).length, 2, 'in-turn dispatch pair preserved');
});

await check('bad sample: orphan dispatch tied to an advertised tool call is refused', () => {
    const events = sampleEvents();
    events[9] = dispatchStart(8, 'call_real');
    events[10] = dispatchEnd(9, 'call_real');
    assert.equal(findOrphanPtcDispatchPlan(events), null);
});

await check('bad sample: a kept event referencing a dropped seq is refused', () => {
    const events = sampleEvents();
    events[14].sourceEventSeqs = [8];
    assert.equal(findOrphanPtcDispatchPlan(events), null);
});

await check('error classifier recognises the PTC outside-open-turn corruption only', () => {
    const err = new Error('session "s": stored log is corrupt: SessionFormatError: tool/ptc-dispatch-start is outside an open turn (raw log: C:/x.jsonl.zstd)');
    assert.equal(isRepairableSessionCorruption(err), true);
    assert.equal(isRepairableSessionCorruption(new Error('session "s": stored log is corrupt: something else')), false);
    assert.equal(isRepairableSessionCorruption(new Error('tool/ptc-dispatch-start is outside an open turn', { cause: new Error('wrap') })), true);
});

async function makeFixture() {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-request-guard-auto-'));
    const path = join(dir, 'sessions', '--proj--', 'session-test', 'session.v4.jsonl.zstd');
    const backupRoot = join(dir, 'backups');
    const { mkdir } = await import('node:fs/promises');
    await mkdir(join(path, '..'), { recursive: true });
    const bytes = encodeJsonlEvents(sampleEvents());
    await writeFile(path, bytes);
    return { dir, path, backupRoot, bytes };
}

await check('attemptAutoRepair backs up, rewrites a valid v4 log and verifies through caller', async () => {
    const f = await makeFixture();
    try {
        let verifiedHandle = null;
        const result = await attemptAutoRepair({ path: f.path, sessionId: 'session-test', backupRoot: f.backupRoot, verify: async () => { verifiedHandle = { ok: true }; return verifiedHandle; } });
        assert.equal(result.repaired, true);
        assert.deepEqual(result.droppedSeqs, [8, 9]);
        assert.equal(result.result, verifiedHandle);
        const decoded = decodeJsonl(await readFile(f.path));
        assert.equal(findOrphanPtcDispatchPlan(decoded.events), null);
        const backupFiles = await readdir(join(f.backupRoot, 'backups', '--proj--', 'session-test'));
        assert.ok(backupFiles.some(name => name.startsWith('pre-repair-') && name.endsWith('.manifest.json')), 'pre-repair manifest exists');
        assert.ok(backupFiles.some(name => name.startsWith('pre-repair-') && name.endsWith('.jsonl.zstd')), 'pre-repair artifact exists');
    } finally { await rm(f.dir, { recursive: true, force: true }); }
});

await check('attemptAutoRepair restores original bytes when verification fails', async () => {
    const f = await makeFixture();
    try {
        await assert.rejects(
            () => attemptAutoRepair({ path: f.path, sessionId: 'session-test', backupRoot: f.backupRoot, verify: async () => { throw new Error('host validation still fails'); } }),
            (e) => e.restored === true && /restored/.test(e.message),
        );
        assert.deepEqual(await readFile(f.path), f.bytes, 'original artifact bytes restored');
    } finally { await rm(f.dir, { recursive: true, force: true }); }
});

await check('installSessionAutoRepair wraps sessionPersistence.open, repairs on corruption and retries', async () => {
    const f = await makeFixture();
    try {
        const proto = {
            async open(id, access) {
                const decoded = decodeJsonl(await readFile(f.path));
                if (findOrphanPtcDispatchPlan(decoded.events) !== null) {
                    const error = new Error('session "' + id + '": stored log is corrupt: SessionFormatError: tool/ptc-dispatch-start is outside an open turn (raw log: ' + f.path + ')');
                    error.name = 'SessionPersistenceCorruptionError';
                    throw error;
                }
                return { ok: true, id, access, count: decoded.events.length };
            },
        };
        const service = Object.create(proto);
        const disposers = [];
        const ctx = { inject(deps, cb) { cb({ effect(fn) { disposers.push(fn()); }, get(name) { return name === 'sessionPersistence' ? service : undefined; } }); } };
        let repaired = null; const errors = [];
        installSessionAutoRepair(ctx, { isEnabled: () => true, backupRoot: f.backupRoot, onRepaired: info => { repaired = info; }, onError: error => errors.push(error) });
        const wrappedOpen = service.open;
        const handle = await service.open('session-test', 'read', {});
        assert.equal(handle.ok, true);
        assert.equal(handle.count, sampleEvents().length - 2);
        assert.ok(repaired && repaired.droppedSeqs.length === 2, 'onRepaired called with dropped seqs');
        assert.deepEqual(errors, []);
        for (const dispose of disposers) if (typeof dispose === 'function') dispose();
        assert.equal(service.open !== wrappedOpen, true, 'dispose restores unwrapped open');
    } finally { await rm(f.dir, { recursive: true, force: true }); }
});

await check('encodeJsonlEvents writes an independently decodable header-only first frame', async () => {
    const bytes = encodeJsonlEvents(sampleEvents());
    const decoded = decodeJsonl(bytes);
    assert.equal(decoded.frames.length >= 2, true, 'header and events use separate frames');
    assert.equal(decoded.frameEvents[0].length, 1, 'first frame holds exactly the header line');
    assert.equal(decoded.frameEvents[0][0].type, 'session');
    const compressedHeader = (await import('node:zlib')).zstdDecompressSync(bytes.subarray(decoded.frames[0].start, decoded.frames[0].end)).toString('utf8');
    assert.equal(compressedHeader.indexOf('\n'), compressedHeader.length - 1, 'first frame plaintext is exactly one line');
    assert.equal(decoded.events.length, sampleEvents().length);
});

await check('system/message after a leading user surface node is relocated to the protected head', () => {
    const events = [
        header(),
        event(0, 'turn/start', { turn: 1 }),
        event(1, 'step/start', { turn: 1, step: 1 }),
        event(2, 'user/message', { role: 'user', content: [{ type: 'text', text: 'notice' }], source: { kind: 'budget-watch' } }, { surfaceOp: 'append' }),
        event(3, 'system/message', { turn: 1, step: 1, message: { role: 'system', content: [{ type: 'text', text: 'sys' }] } }, { surfaceOp: 'append' }),
        event(4, 'user/message', { role: 'user', content: [{ type: 'text', text: 'hi' }], source: { kind: 'user' } }, { surfaceOp: 'append' }),
        event(5, 'step/end', { turn: 1, step: 1 }),
        event(6, 'turn/end', { turn: 1, reason: { kind: 'completed' } }),
    ];
    const plan = findOrphanPtcDispatchPlan(events);
    assert.ok(plan);
    assert.equal(plan.kind, 'system-message-protected-head');
    assert.deepEqual(plan.droppedSeqs, []);
    assert.deepEqual(plan.moved, { type: 'system/message', fromSeq: 3, toSeq: 2 });
    const applied = applyOrphanPtcDispatchPlan(events, plan);
    const body = applied.events.slice(1);
    assert.deepEqual(body.map(e => e.type), ['turn/start', 'step/start', 'system/message', 'user/message', 'user/message', 'step/end', 'turn/end']);
    assert.deepEqual(body.map(e => e.seq), body.map((_, i) => i));
});

await check('bad sample: system head relocation crossing a step boundary is refused', () => {
    const events = [
        header(),
        event(0, 'turn/start', { turn: 1 }),
        event(1, 'user/message', { role: 'user', content: [], source: { kind: 'user' } }, { surfaceOp: 'append' }),
        event(2, 'turn/end', { turn: 1, reason: { kind: 'completed' } }),
        event(3, 'turn/start', { turn: 2 }),
        event(4, 'step/start', { turn: 2, step: 1 }),
        event(5, 'system/message', { turn: 2, step: 1, message: { role: 'system', content: [] } }, { surfaceOp: 'append' }),
    ];
    assert.equal(findOrphanPtcDispatchPlan(events), null);
});

await check('error classifier recognises the protected-first-surface-head corruption', () => {
    const err = new Error('SessionFormatError: system/message requires a protected first surface head (raw log: C:/x.jsonl.zstd)');
    assert.equal(isRepairableSessionCorruption(err), true);
});

const summary = 'RESULT auto-repair.mjs: pass=' + pass + ' fail=' + failCount;
console.log(summary);
if (failCount > 0) process.exit(1);
