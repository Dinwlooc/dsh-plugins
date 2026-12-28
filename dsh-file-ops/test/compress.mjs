// test/compress.mjs — fixtures for the compression arm + restore tool (no host, no network).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const tmpHomeBase = (() => { const c = os.tmpdir(); if (path.isAbsolute(c) && fs.existsSync(c)) return c; const f = path.join(process.cwd(), '.tmp'); fs.mkdirSync(f, { recursive: true }); return f; })();
const TEST_HOME = fs.mkdtempSync(path.join(tmpHomeBase, 'dsh-file-ops-home-'));
const prevDshHome = process.env.DSH_HOME;
process.env.DSH_HOME = TEST_HOME;

const { apply, registerCompressionApi } = await import('../index.js');
const { buildCandidate, collapseTemplatedLines, compressLinesText, effectiveMinBytes, utf8Bytes, windowLinesStrided } = await import('../lib/compress.js');
const { contentId, installCompression, normalizeCompress, restoreOriginal } = await import('../lib/shaping/compress.js');
const { FEATURE_DEFAULTS, FEATURE_IDS, resetStats, snapshot } = await import('../lib/shaping/telemetry.js');
const { configFilePath, readPersistedFeatures, writePersistedFeatures } = await import('../lib/shaping/config-store.js');
const { ENVELOPE_PATTERNS, dedupeWithin, splitEnvelope, tagResult } = await import('../lib/shaping/dedupe.js');
const { clearSessionSkills, findProtectedSkillEnd, rememberSkillBlocks } = await import('../lib/shaping/skill-protect.js');

let checks = 0;
let failed = 0;
function check(label, actual, expected) {
  checks += 1;
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) { failed += 1; console.log('FAIL ' + label + '\n  expected ' + e + '\n  actual   ' + a); }
}

const cfg = normalizeCompress({});
const rows = Array.from({ length: 300 }, (_, i) => ({ id: i, model: 'm' + (i % 7), input: 100 + i, output: 50 + i }));
const bigJson = JSON.stringify(rows, null, 2);
const bigTable = Array.from({ length: 400 }, (_, i) => 'row' + i + ' | value' + i + ' | ' + (i * 3)).join('\n');
const compressedWord = 'restore_tool_output';
const small = 'short output, nothing to gain here';

// --- pure primitives ---
check('small text has no candidate', buildCandidate(small, cfg), null);
const jsonCand = buildCandidate(bigJson, cfg);
check('uniform JSON gets a candidate', jsonCand !== null && jsonCand.text.length < bigJson.length, true);
check('lossless TOON wins for a uniform array', jsonCand !== null && jsonCand.lossless === true, jsonCand && jsonCand.lossless);
const tableCand = buildCandidate(bigTable, cfg);
check('pipe table gets a candidate', tableCand !== null && tableCand.text.length < bigTable.length, true);
check('candidate respects the byte gate', jsonCand !== null && utf8Bytes(jsonCand.text) <= utf8Bytes(bigJson) * cfg.keepRatioMax, true);
check('effective threshold follows the gates', effectiveMinBytes(cfg.minBytes, cfg.minSavingBytes, cfg.keepRatioMax), 1786);
check('content id is stable and hashed', contentId('abc') === contentId('abc') && contentId('abc') !== contentId('abd') && /^[0-9a-f]{12}$/.test(contentId('abc')), true);

// --- host wiring over a fake waterfall ---
const spillCalls = [];
const handlers = {};
const ctx = {
  on(name, fn) { handlers[name] = fn; return () => { delete handlers[name]; }; },
  get(name) {
    if (name === 'spillStore') return {
      async saveText({ content }) { spillCalls.push(content.length); return { locator: 'C:/tmp/spill/result.txt', retrievalHint: 'read it' }; },
    };
    return undefined;
  },
};
const dispose = installCompression(ctx, {});
check('one post-execute handler installed', typeof handlers['tools/post-execute'], 'function');

async function shape(exec, text, isError = false) {
  const decision = { kind: 'accept', content: [{ type: 'text', text }] };
  const out = await handlers['tools/post-execute'](exec, { isError, content: decision.content }, async () => decision);
  return out;
}
const agent = { session: { header: { id: 'sess-1' } } };
const tableDecision = await shape({ name: 'pwsh', arguments: {}, callId: 'c1', agent }, bigTable);
const shapedText = tableDecision.content[0].text;
check('a big result is replaced', shapedText.length < bigTable.length, true);
check('the trailer names the restore tool', shapedText.includes('restore_tool_output'), true);
check('the trailer carries the content id', shapedText.includes(contentId(bigTable)), true);
check('the original was spilled first', spillCalls.length, 1);

const restored = restoreOriginal({ id: contentId(bigTable) });
check('restore finds the original', restored.ok, true);
check('restore reports the full length', restored.totalChars, bigTable.length);
check('restore windows the text', restored.text, bigTable.slice(0, 8000));
check('restore flags the remainder', restored.hasMore, bigTable.length > 8000);
const page = restoreOriginal({ id: contentId(bigTable), offset: 10, limit: 5 });
check('restore pages with offset/limit', page.text === bigTable.slice(10, 15) && page.totalChars === bigTable.length, true);
check('restore reports hasMore', page.hasMore, true);
check('unknown id is explained', restoreOriginal({ id: 'nope' }).code, 'UNKNOWN_ID');

check('read is never compressed but still carries an ordinal', await (async () => { const out = await shape({ name: 'read', arguments: {}, callId: 'r1', agent: { session: { header: { id: 'read-1' } } } }, bigTable); const text = out.content[0].text; return /^⟦\d+⟧/.test(text) && text.endsWith(bigTable) && !text.includes(compressedWord); })(), true);
check('restore_tool_output is exempt', (await shape({ name: 'restore_tool_output', arguments: {}, agent }, bigTable)).content[0].text, bigTable);
check('nested calls are exempt', (await shape({ name: 'grep', arguments: {}, parent: {}, agent }, bigTable)).content[0].text, bigTable);
check('PTC program values are exempt', await (async () => {
  const decision = { kind: 'accept', value: { matches: [] }, content: [{ type: 'text', text: bigTable }] };
  const out = await handlers['tools/post-execute']({ name: 'grep', arguments: {}, agent }, { value: decision.value }, async () => decision);
  return out.value !== undefined;
})(), true);
check('a small output keeps its body and only gains an ordinal', (await (async () => { const out = await shape({ name: 'pwsh', arguments: {}, agent }, small); return out.content[0].text.endsWith(small) && /^⟦\d+⟧/.test(out.content[0].text); })()), true);

const failing = { on(name, fn) { handlers[name] = fn; return () => {}; }, get: () => undefined };
installCompression(failing, {});
check('no spill backend means no compression', (await (async () => { const out = await shape({ name: 'pwsh', arguments: {}, agent: { session: { header: { id: 'nospill-1' } } } }, bigTable); return out.content[0].text.endsWith(bigTable) && !out.content[0].text.includes(compressedWord); })()), true);
// --- PTC sub-dispatch arm: the log copy is never rewritten (program value and log stay identical) ---
installCompression(ctx, {});
const logHandler = handlers['tools/ptc-dispatch-log'];
check('a ptc dispatch-log arm is installed', typeof logHandler, 'function');
const subAgent = { session: { header: { id: 'sess-2' } } };
const logged = await logHandler({ name: 'pwsh', isError: false, agent: subAgent, subCallId: 'c2' }, async () => [{ type: 'text', text: bigTable }]);
check('a big sub-dispatch log is left untouched', logged.length === 1 && logged[0].text === bigTable, true);
check('the log copy carries no restore pointer', logged[0].text.includes('restore_tool_output'), false);
const multi = await logHandler({ name: 'grep', isError: false, agent: subAgent, subCallId: 'c3' }, async () => [{ type: 'text', text: bigTable }, { type: 'text', text: 'second block' }]);
check('a multi-block log is left alone', multi.length, 2);
const exemptLog = await logHandler({ name: 'read', isError: false, agent: subAgent, subCallId: 'c4' }, async () => [{ type: 'text', text: bigTable }]);
check('the log arm adds no ordinal to read', /^⟦/.test(exemptLog[0].text), false);

installCompression(ctx, {});
dispose();

// --- the tool is registered by apply() ---
const registered = new Map();
apply({ fs: {}, tools: { register(d) { registered.set(d.name, d); return () => registered.delete(d.name); } }, get: () => undefined }, {});
check('restore_tool_output is a registered tool', registered.has('restore_tool_output'), true);

// --- the model-visible surface: result.content, all text blocks, not just decision.content ---
installCompression(ctx, {});
const multiTable = Array.from({ length: 300 }, (_, i) => 'm' + i + ' | n' + (i * 5)).join('\n');
const multiAgent = { session: { header: { id: 'multi-1' } } };
const multiDecision = await handlers['tools/post-execute'](
  { name: 'run_code', arguments: {}, agent: multiAgent },
  { isError: false, content: [{ type: 'text', text: 'stdout: 1 line' }, { type: 'text', text: multiTable }] },
  async () => ({ kind: 'accept' }),
);
check('a decision without content still shapes the settled result', multiDecision.content[1].text.length < multiTable.length, true);
check('the small block keeps its body and gains its own ordinal', multiDecision.content[0].text.endsWith('stdout: 1 line') && /^⟦\d+⟧/.test(multiDecision.content[0].text), true);
check('the shaped block carries the restore pointer', multiDecision.content[1].text.includes('restore_tool_output'), true);
const untouchedDecision = { kind: 'accept', value: { ok: true } };
check('a PTC program value is never shaped', await handlers['tools/post-execute']({ name: 'run_code', arguments: {}, agent }, { content: [{ type: 'text', text: bigTable }] }, async () => untouchedDecision), untouchedDecision);

// --- metering: the panel reads exactly this snapshot ---
const snap = snapshot();
check('the snapshot counts adoptions', snap.totals.adopted >= 2, true);
check('the snapshot totals bytes both ways', snap.totals.bytesBefore > snap.totals.bytesAfter, true);
check('the snapshot groups by tool', snap.byTool.some((row) => row.tool === 'pwsh' || row.tool === 'run_code'), true);
check('the snapshot keeps recent adoptions', snap.recent.length >= 1, true);
check('reset clears the counters', resetStats().totals.adopted, 0);

// --- the JSON route the settings panel calls ---
let apiHandler = null;
let apiRoute = null;
const apiCtx = {
  get(name) { return name === 'webServer' ? { register(options) { apiHandler = options.handler; apiRoute = options; return () => {}; } } : undefined; },
  effect(fn) { return fn(); },
};
registerCompressionApi(apiCtx);
check('the panel route is registered', typeof apiHandler, 'function');
check('the panel route requires host auth', apiRoute && apiRoute.auth, 'required');
function apiRes() { const out = { status: 0, body: '' }; return { writeHead(status) { out.status = status; }, end(body) { out.body = body; }, out }; }
async function apiCall(method, payload) {
  const body = payload === undefined ? '' : JSON.stringify(payload);
  const req = { method, url: '/api/file-ops/compression', [Symbol.asyncIterator]: async function* () { if (body !== '') yield Buffer.from(body); } };
  const res = apiRes();
  await apiHandler(req, res);
  return { status: res.out.status, json: JSON.parse(res.out.body) };
}
const getSnap = await apiCall('GET');
check('GET returns the snapshot', getSnap.json.ok === true && getSnap.json.enabled === true, true);
const offSnap = await apiCall('POST', { enabled: false });
check('the switch really stops shaping', (await (async () => { const out = await shape({ name: 'pwsh', arguments: {}, agent: { session: { header: { id: 'off-1' } } } }, bigTable); return out.content[0].text.endsWith(bigTable) && !out.content[0].text.includes(compressedWord); })()), true);
const onSnap = await apiCall('POST', { enabled: true });
check('POST flips it back', onSnap.json.enabled, true);
check('a reset patch clears the meter', (await apiCall('POST', { reset: true })).json.totals.adopted, 0);
check('an unknown method is refused', (await apiCall('DELETE')).status, 405);
// --- S5: the host provides the web server only after this plugin applied (startup order) ---
let lateHandler = null;
let lateRegistrations = 0;
let deferred = null;
const lateCtx = {
  get() { return undefined; },
  effect(fn) { return fn(); },
  inject(names, callback) { deferred = { names, callback }; },
};
registerCompressionApi(lateCtx);
check('an absent web server defers the route instead of dropping it', Boolean(deferred && deferred.names.includes('webServer')), true);
const lateServer = {
  webServer: { register(options) { lateRegistrations += 1; lateHandler = options.handler; return () => {}; } },
  get(name) { return name === 'webServer' ? lateServer.webServer : undefined; },
  effect(fn) { return fn(); },
};
deferred.callback(lateServer);
check('the deferred route registers when the server arrives', typeof lateHandler, 'function');
deferred.callback(lateServer);
check('a second availability event does not register twice', lateRegistrations, 1);
const lateRes = apiRes();
await lateHandler({ method: 'GET' }, lateRes);
check('the late route answers the same snapshot', JSON.parse(lateRes.out.body).ok, true);
// --- S4: ordinal prefix + pointer dedupe ---
installCompression(ctx, {});
const dAgent = { session: { header: { id: 'dedupe-1' } } };
const dedupeBody = Array.from({ length: 60 }, (_, i) => 'row' + i + ' | value' + i + ' | ' + (i * 3)).join('\n');
const firstRun = (await shape({ name: 'pwsh', arguments: {}, agent: dAgent }, dedupeBody)).content[0].text;
check('a result carries an ordinal prefix', /^⟦1⟧/.test(firstRun), true);
const replay = (await shape({ name: 'pwsh', arguments: {}, agent: dAgent }, dedupeBody)).content[0].text;
check('an identical replay becomes a pointer', replay.startsWith('⟦2⟧') && replay.includes('[same as ⟦1⟧'), true);
check('the pointer names the record type and ordinal', replay.includes('same as ⟦1⟧ (tool result'), true);
check('the pointer names the retrieval tool', replay.includes('find_messages needle="⟦1⟧"'), true);
const repeatedHead = dedupeBody.split('\n').slice(0, 30).join('\n');
const spanText = repeatedHead + '\n' + Array.from({ length: 200 }, (_, i) => 'unique' + i + ' | x' + i).join('\n');
const spanOut = (await shape({ name: 'grep', arguments: {}, agent: dAgent }, spanText)).content[0].text;
check('a repeated multi-line block becomes a span pointer', spanOut.includes('same as ⟦') && spanOut.includes('(tool result'), true);
check('the span pointer carries the line range', spanOut.includes('lines 1-30'), true);
// --- pointer chains: a repeat cites the earliest original, never an earlier pointer ---
const chainAgent = { session: { header: { id: 'chain-1' } } };
const chainBody = Array.from({ length: 120 }, (_, i) => 'chain' + i + ' | ' + (i * 5)).join('\n');
const chainFirst = (await shape({ name: 'pwsh', arguments: {}, agent: chainAgent }, chainBody)).content[0].text;
const chainSecond = (await shape({ name: 'pwsh', arguments: {}, agent: chainAgent }, chainBody)).content[0].text;
const chainThird = (await shape({ name: 'pwsh', arguments: {}, agent: chainAgent }, chainBody)).content[0].text;
check('the first delivery keeps the body', chainFirst.includes('chain0 | 0'), true);
check('the repeat cites the original', chainSecond.includes('same as ⟦1⟧'), true);
check('a third repeat cites the original, not the earlier pointer', chainThird.includes('same as ⟦1⟧') && !chainThird.includes('same as ⟦2⟧'), true);
const fmAgent = { session: { header: { id: 'dedupe-2' } } };
await shape({ name: 'pwsh', arguments: {}, agent: fmAgent }, bigTable);
const fmOut = (await shape({ name: 'find_messages', arguments: {}, agent: fmAgent }, bigTable)).content[0].text;
check('find_messages output is never deduped', fmOut.includes('row0 | value0 | 0'), true);
const rcAgent = { session: { header: { id: 'dedupe-3' } } };
await shape({ name: 'pwsh', arguments: {}, agent: rcAgent }, bigTable);
await handlers['tools/ptc-dispatch-log']({ name: 'find_messages', isError: false, agent: rcAgent, subCallId: 'c9', exec: { rootCallId: 'root-9' } }, async () => [{ type: 'text', text: 'one hit' }]);
const rcOut = await handlers['tools/post-execute']({ name: 'run_code', arguments: {}, callId: 'c10', agent: rcAgent, rootCallId: 'root-9' }, { isError: false, content: [{ type: 'text', text: 'stdout: 1 line' }, { type: 'text', text: bigTable }] }, async () => ({ kind: 'accept' }));
check('a run_code that called find_messages is not deduped', rcOut.content[1].text.includes('row0 | value0 | 0'), true);
// A nested call inside run_code is never rewritten: no ordinal, no pointer, no compression.
const nestedBody = Array.from({ length: 200 }, (_, i) => 'nested' + i + ' | value' + i).join('\n');
const nestedOut = await handlers['tools/ptc-dispatch-log']({ name: 'read', isError: false, agent: rcAgent, subCallId: 'c11', exec: { rootCallId: 'root-11' } }, async () => [{ type: 'text', text: nestedBody }]);
check('a nested dispatch log is never rewritten', nestedOut[0].text === nestedBody, true);
const noOrdinalCtx = { on(name, fn) { handlers[name] = fn; return () => {}; }, get: ctx.get };
installCompression(noOrdinalCtx, { ordinalPrefix: false });
check('ordinalPrefix=false stores the body verbatim', (await shape({ name: 'pwsh', arguments: {}, agent: dAgent }, small)).content[0].text, small);
installCompression(noOrdinalCtx, { dedupeEnabled: false });
check('dedupeEnabled=false keeps a replay intact', (await shape({ name: 'pwsh', arguments: {}, agent: dAgent }, bigTable)).content[0].text.includes('same as ⟦'), false);
const tinyAgent = { session: { header: { id: 'tiny-1' } } };
const tiny = 'ok: 1 line changed';
await shape({ name: 'pwsh', arguments: {}, agent: tinyAgent }, tiny);
check('a tiny body never becomes a pointer', (await shape({ name: 'pwsh', arguments: {}, agent: tinyAgent }, tiny)).content[0].text.endsWith(tiny), true);
installCompression(ctx, {});
const noticeAgent = { session: { header: { id: 'notice-2' } } };
const noticeLines = [];
for (const body of ['n1', 'n2', 'n3', 'n4']) noticeLines.push((await shape({ name: 'pwsh', arguments: {}, agent: noticeAgent }, body)).content[0].text.split('\n')[0]);
check('the first three ordinals explain the marker', noticeLines.slice(0, 3).every((line) => line.includes('metadata, not content')), true);
check('the fourth ordinal is bare', noticeLines[3], '⟦4⟧');
check('no Markdown heading character is used', noticeLines.every((line) => !line.startsWith('#')), true);
// --- the spilled original is the PRE-dedupe text, not the pointer-laden残本 ---
installCompression(ctx, {});
const origAgent = { session: { header: { id: 'orig-1' } } };
const seedTable = Array.from({ length: 200 }, (_, i) => 'seed' + i + '|' + (i * 3)).join('\n');
await shape({ name: 'pwsh', arguments: {}, agent: origAgent }, seedTable);
const seedHead = seedTable.split('\n').slice(0, 30).join('\n');
const mixed = seedHead + '\n' + Array.from({ length: 260 }, (_, i) => 'tail' + i + '|' + (i * 7)).join('\n');
const mixedOut = (await shape({ name: 'pwsh', arguments: {}, agent: origAgent }, mixed)).content[0].text;
const mixedId = (mixedOut.match(/\[([0-9a-f]{12}) compressed:/) || [])[1];
check('a deduped-and-compressed result still carries a marker', typeof mixedId, 'string');
check('restore returns the pre-dedupe original', restoreOriginal({ id: mixedId }).text.length, mixed.length);
check('restore does not hand back the pointer copy', restoreOriginal({ id: mixedId }).text.includes('same as ⟦'), false);
// --- a compressed delivery is not a dedupe source (2026-12-13) ---
installCompression(ctx, {});
const compAgent = { session: { header: { id: 'comp-src-1' } } };
const compFirst = (await shape({ name: 'pwsh', arguments: {}, agent: compAgent }, bigTable)).content[0].text;
check('setup: the big body is compressed', compFirst.includes('compressed:'), true);
const compReplay = (await shape({ name: 'pwsh', arguments: {}, agent: compAgent }, bigTable)).content[0].text;
check('a compressed result never becomes a whole-body pointer', compReplay.includes('same as ⟦1⟧'), false);
const compHead = bigTable.split('\n').slice(0, 30).join('\n');
const compMixed = compHead + '\n' + Array.from({ length: 200 }, (_, i) => 'mix' + i + ' | ' + (i * 11)).join('\n');
const compMixedOut = (await shape({ name: 'pwsh', arguments: {}, agent: compAgent }, compMixed)).content[0].text;
check('a compressed result never becomes a span source', compMixedOut.includes('same as ⟦1⟧'), false);
const plainAgent = { session: { header: { id: 'comp-src-2' } } };
const plainBody = Array.from({ length: 120 }, (_, i) => 'plain' + i + ' | ' + (i * 5)).join('\n');
await shape({ name: 'pwsh', arguments: {}, agent: plainAgent }, plainBody);
check('control: an uncompressed replay still cites its original', (await shape({ name: 'pwsh', arguments: {}, agent: plainAgent }, plainBody)).content[0].text.includes('same as ⟦1⟧'), true);
// --- inline dedupe is built for read: the model re-reads the same lines constantly ---
installCompression(ctx, {});
const rereadAgent = { session: { header: { id: 'reread-1' } } };
const fileText = Array.from({ length: 60 }, (_, i) => 'line' + (i + 1) + ': const value' + i + ' = ' + (i * 2)).join('\n');
const firstRead = (await shape({ name: 'read', arguments: {}, callId: 'rd1', agent: rereadAgent }, fileText)).content[0].text;
check('a first read is delivered in full', firstRead.endsWith(fileText), true);
const secondRead = (await shape({ name: 'read', arguments: {}, callId: 'rd2', agent: rereadAgent }, fileText)).content[0].text;
check('re-reading the same lines becomes a pointer', secondRead.includes('same as ⟦1⟧') && secondRead.length < fileText.length, true);
check('the read pointer names the retrieval tool', secondRead.includes('find_messages needle="⟦1⟧"'), true);
const restoreOut = (await shape({ name: 'restore_tool_output', arguments: {}, callId: 'rd3', agent: rereadAgent }, fileText)).content[0].text;
check('restore_tool_output is never rewritten', restoreOut, fileText);
// --- embedded read: a small range, then a larger range that contains it ---
installCompression(ctx, {});
const embedAgent = { session: { header: { id: 'embed-1' } } };
const fileLines = Array.from({ length: 200 }, (_, i) => '  ' + (i + 1) + ': const row' + i + ' = computeValue(' + i + ', "alpha");');
const firstRange = fileLines.slice(29, 49).join('\n');
await shape({ name: 'read', arguments: { offset: 30, limit: 20 }, callId: 'e1', agent: embedAgent }, firstRange);
const widerRange = fileLines.slice(0, 100).join('\n');
const widerOut = (await shape({ name: 'read', arguments: { offset: 1, limit: 100 }, callId: 'e2', agent: embedAgent }, widerRange)).content[0].text;
check('a wider read still returns its own head', widerOut.includes('1: const row0'), true);
check('a wider read cites the earlier range inline', widerOut.includes('same as ⟦1⟧ (tool result'), true);
check('the inline citation carries the absolute line range', /lines 30-49/.test(widerOut), true);
check('the wider read is smaller than the raw range', widerOut.length < widerRange.length, true);
// --- the real read rendering puts a path header before line 1; the citation must still be absolute ---
installCompression(ctx, {});
const renderRead = (from, count) => ['<path>D:/proj/x.js</path>', ''].concat(Array.from({ length: count }, (_, i) => '  ' + (from + i) + ': const field' + (from + i) + ' = computeValue(' + (from + i) + ');')).join('\n');
const headAgent = { session: { header: { id: 'header-1' } } };
await shape({ name: 'read', arguments: { offset: 60, limit: 20 }, callId: 'h1', agent: headAgent }, renderRead(60, 20));
const headerOut = (await shape({ name: 'read', arguments: { offset: 1, limit: 120 }, callId: 'h2', agent: headAgent }, renderRead(1, 120))).content[0].text;
check('a header-prefixed read cites the file line numbers', headerOut.includes('lines 60-79'), true);
installCompression(ctx, {});
// --- meter identity: applies counts installs, live counts the ones still installed ---
const beforeInst = snapshot();
const instCtx = { on(name, fn) { handlers[name] = fn; return () => {}; }, get: ctx.get };
const disposeInst = installCompression(instCtx, {});
const duringInst = snapshot();
check('an install counts one apply', duringInst.applies - beforeInst.applies, 1);
check('an install raises the live count by one', duringInst.live - beforeInst.live, 1);
disposeInst();
check('a dispose drops the live count', snapshot().live, duringInst.live - 1);
disposeInst();
check('a second dispose does not drop it twice', snapshot().live, duringInst.live - 1);
check('the apply count survives the dispose', snapshot().applies, duringInst.applies);
// --- intra-output dedupe: repeated blocks inside ONE run_code output (Owner 2026-12-11) ---
installCompression(ctx, { minBytes: 1000000000 });
const intraAgent = { session: { header: { id: 'intra-1' } } };
const intraBlock = Array.from({ length: 80 }, (_, i) => 'block-row-' + i + ' | payload-' + i + ' | ' + (i * 13));
const intraBody = ['HEAD'].concat(intraBlock, ['MIDDLE']).concat(intraBlock, ['TAIL']).join('\n');
const intraOut = (await shape({ name: 'run_code', arguments: {}, callId: 'i1', agent: intraAgent }, intraBody)).content[0].text;
check('a repeated block inside one run_code output is deduped', intraOut.includes('same as an earlier block in this output') && intraOut.length < intraBody.length, true);
check('the dedupe trailer names the restore tool', intraOut.includes('restore_tool_output id='), true);
const intraId = (intraOut.match(/\[([0-9a-f]{12}) deduplicated:/) || [])[1];
check('the pre-dedupe original is recoverable', intraId !== undefined && restoreOriginal({ id: intraId }).text === intraBody, true);
const pwshSame = (await shape({ name: 'pwsh', arguments: {}, callId: 'i2', agent: { session: { header: { id: 'intra-2' } } } }, intraBody)).content[0].text;
check('intra dedupe is run_code only', pwshSame.includes('same as an earlier block in this output'), false);
check('a small repeated body is left alone', (await shape({ name: 'run_code', arguments: {}, callId: 'i3', agent: { session: { header: { id: 'intra-3' } } } }, 'a\nb\na\nb')).content[0].text.endsWith('a\nb\na\nb'), true);
// --- consecutive identical lines: the common PTC case (one line listed many times) ---
installCompression(ctx, { minBytes: 1000000000 });
const runText = ['HEAD'].concat(Array.from({ length: 300 }, () => 'PASS | same line every time | ok'), ['TAIL']).join('\n');
const runOut = (await shape({ name: 'run_code', arguments: {}, callId: 'r1', agent: { session: { header: { id: 'runs-1' } } } }, runText)).content[0].text;
check('a run of identical lines is collapsed', runOut.includes('same line above, repeated') && runOut.length < runText.length, true);
const runId = (runOut.match(/\[([0-9a-f]{12}) deduplicated:/) || [])[1];
check('the collapsed run is restorable', runId !== undefined && restoreOriginal({ id: runId, limit: 64000 }).text === runText, true);

// --- GET/POST /api/file-ops/compression features contract + persistence + invalid input rejection ---
// Clean persisted config before testing config defaults & persistence lifecycle
fs.rmSync(path.dirname(configFilePath()), { recursive: true, force: true });
const cfgHandlers = {};
let cfgApiHandler = null;
const cfgCtx = {
  fs: {},
  tools: { register() { return () => {}; } },
  on(name, fn) {
    if (!cfgHandlers[name]) cfgHandlers[name] = [];
    cfgHandlers[name].push(fn);
    return () => { cfgHandlers[name] = cfgHandlers[name].filter((h) => h !== fn); };
  },
  get(name) {
    if (name === 'webServer') return { register(options) { cfgApiHandler = options.handler; return () => {}; } };
    if (name === 'spillStore') return ctx.get('spillStore');
    return undefined;
  },
  effect(fn) { return fn(); },
};
const disposeCfgApply = apply(cfgCtx, {
  shaping: { mdOutline: false, gdOutline: 'bad', verifyRegion: true, grepSummary: true },
  compression: { enabled: true, dedupeEnabled: false, intraDedupe: 'invalid' },
});
async function cfgApiCall(method, payload, rawBody) {
  const body = rawBody !== undefined ? rawBody : (payload === undefined ? '' : JSON.stringify(payload));
  const req = { method, url: '/api/file-ops/compression', [Symbol.asyncIterator]: async function* () { if (body !== '') yield Buffer.from(body); } };
  const res = apiRes();
  await cfgApiHandler(req, res);
  return { status: res.out.status, json: JSON.parse(res.out.body) };
}
const initSnap = await cfgApiCall('GET');
check('GET returns features, defaults, source, and configFile', FEATURE_IDS.every((id) => typeof initSnap.json.features[id] === 'boolean' && typeof initSnap.json.defaults[id] === 'boolean' && typeof initSnap.json.source[id] === 'string') && initSnap.json.configFile === '$DSH_HOME/dsh-file-ops/config.json', true);
check('GET defaults match FEATURE_DEFAULTS', initSnap.json.defaults, FEATURE_DEFAULTS);
check('initial features reflect valid config and fall back invalid config', initSnap.json.features, {
  mdOutline: false, gdOutline: true, verifyRegion: true, grepSummary: true,
  compression: true, dedupe: false, intraDedupe: true, ordinalPrefix: true,
});
check('initial source tracks config vs default accurately', initSnap.json.source, {
  mdOutline: 'config', gdOutline: 'default', verifyRegion: 'config', grepSummary: 'config',
  compression: 'config', dedupe: 'config', intraDedupe: 'default', ordinalPrefix: 'default',
});

// Invalid inputs -> HTTP 400 + {ok: false, error}, state untouched
const badUnknown = await cfgApiCall('POST', { features: { unknownKnob: false } });
check('POST rejects unknown feature id with 400', badUnknown.status === 400 && badUnknown.json.ok === false && typeof badUnknown.json.error === 'string', true);
const badType = await cfgApiCall('POST', { features: { mdOutline: 'yes' } });
check('POST rejects non-boolean feature value with 400', badType.status === 400 && badType.json.ok === false && typeof badType.json.error === 'string', true);
const badMixed = await cfgApiCall('POST', { features: { gdOutline: false, unknownKnob: true } });
check('POST rejects mixed valid+invalid atomically without mutation', badMixed.status === 400 && (await cfgApiCall('GET')).json.features.gdOutline === true, true);
const badEnabled = await cfgApiCall('POST', { enabled: 'false' });
check('POST rejects non-boolean enabled with 400', badEnabled.status === 400 && badEnabled.json.ok === false, true);
const badFeaturesShape = await cfgApiCall('POST', { features: ['mdOutline'] });
check('POST rejects non-object features with 400', badFeaturesShape.status === 400 && badFeaturesShape.json.ok === false, true);
const badBodyShape = await cfgApiCall('POST', []);
check('POST rejects array body with 400', badBodyShape.status === 400 && badBodyShape.json.ok === false, true);

// Partial update + atomic persistence + source=persisted + P1-2 partial keys only + boot override
const partialPost = await cfgApiCall('POST', { features: { mdOutline: true, dedupe: true } });
check('POST partial features update succeeds and marks source=persisted', partialPost.status === 200 && partialPost.json.features.mdOutline === true && partialPost.json.features.dedupe === true && partialPost.json.source.mdOutline === 'persisted' && partialPost.json.source.dedupe === 'persisted', true);
check('POST writes $DSH_HOME/dsh-file-ops/config.json without leftover tmp files', fs.existsSync(configFilePath()) && fs.readdirSync(path.dirname(configFilePath())).every((f) => !f.endsWith('.tmp')), true);
const writtenOnDisk = JSON.parse(fs.readFileSync(configFilePath(), 'utf8'));
check('P1-2: config.json persists ONLY explicitly modified keys without shadowing untouched keys', Object.keys(writtenOnDisk.features).sort(), ['dedupe', 'mdOutline']);
check('persisted file holds saved feature booleans', readPersistedFeatures().mdOutline === true && readPersistedFeatures().dedupe === true, true);

const legacyOff = await cfgApiCall('POST', { enabled: false });
check('legacy POST {enabled:false} maps to compression feature', legacyOff.status === 200 && legacyOff.json.enabled === false && legacyOff.json.features.compression === false && legacyOff.json.features.dedupe === true, true);

// Restart simulation: persisted config.json overrides touched keys, while untouched cordis config still takes effect
disposeCfgApply();
const disposeBoot = apply(cfgCtx, { shaping: { mdOutline: false, gdOutline: false }, compression: { enabled: true, dedupeEnabled: false } });
const bootSnap = await cfgApiCall('GET');
check('persisted config.json overrides touched keys while untouched cordis config stays active', bootSnap.json.features.mdOutline === true && bootSnap.json.features.gdOutline === false && bootSnap.json.source.gdOutline === 'config' && bootSnap.json.features.compression === false && bootSnap.json.source.compression === 'persisted', true);
disposeBoot();

// P1-1: POST body > 64KB, Origin/Host same-origin check, and write failure rollback + tmp cleanup
fs.rmSync(path.dirname(configFilePath()), { recursive: true, force: true });
const disposeSec = apply(cfgCtx, {});
const crossOriginRes = apiRes();
await cfgApiHandler({
  method: 'POST',
  url: '/api/file-ops/compression',
  headers: { origin: 'https://evil.example', host: '127.0.0.1:3000' },
  [Symbol.asyncIterator]: async function* () { yield Buffer.from(JSON.stringify({ enabled: false })); },
}, crossOriginRes);
check('P1-1: cross-origin POST is rejected with 403', crossOriginRes.out.status === 403 && JSON.parse(crossOriginRes.out.body).ok === false && (await cfgApiCall('GET')).json.enabled === true, true);
const nullOriginRes = apiRes();
await cfgApiHandler({
  method: 'POST',
  url: '/api/file-ops/compression',
  headers: { origin: 'null', host: '127.0.0.1:3000' },
  [Symbol.asyncIterator]: async function* () { yield Buffer.from(JSON.stringify({ enabled: false })); },
}, nullOriginRes);
check('P1-1: null Origin POST is rejected with 403', nullOriginRes.out.status === 403, true);
const sameOriginRes = apiRes();
await cfgApiHandler({
  method: 'POST',
  url: '/api/file-ops/compression',
  headers: { origin: 'http://127.0.0.1:3000', host: '127.0.0.1:3000' },
  [Symbol.asyncIterator]: async function* () { yield Buffer.from(JSON.stringify({ features: { mdOutline: false } })); },
}, sameOriginRes);
check('P1-1: same-origin POST succeeds with 200', sameOriginRes.out.status === 200 && JSON.parse(sameOriginRes.out.body).features.mdOutline === false, true);

const oversizedRes = apiRes();
let destroyedOnOversize = false;
await cfgApiHandler({
  method: 'POST',
  url: '/api/file-ops/compression',
  destroy() { destroyedOnOversize = true; },
  [Symbol.asyncIterator]: async function* () { yield Buffer.alloc(64 * 1024 + 1, 97); },
}, oversizedRes);
check('P1-1: POST body > 64KB is rejected with 413', oversizedRes.out.status === 413 && JSON.parse(oversizedRes.out.body).ok === false && destroyedOnOversize === true, true);

// Force renameSync failure by replacing config.json path with a directory
fs.rmSync(configFilePath(), { recursive: true, force: true });
fs.mkdirSync(configFilePath(), { recursive: true });
const beforeFailSnap = (await cfgApiCall('GET')).json;
const persistFailRes = await cfgApiCall('POST', { features: { gdOutline: false } });
const afterFailSnap = (await cfgApiCall('GET')).json;
check('P1-1: write failure returns 500, rolls back memory, and leaves no .tmp files',
  persistFailRes.status === 500
  && persistFailRes.json.ok === false
  && afterFailSnap.features.gdOutline === beforeFailSnap.features.gdOutline
  && afterFailSnap.source.gdOutline === beforeFailSnap.source.gdOutline
  && fs.readdirSync(path.dirname(configFilePath())).every((f) => !f.endsWith('.tmp')),
  true);
fs.rmSync(configFilePath(), { recursive: true, force: true });
disposeSec();

// Corrupted / illegal config.json falls back safely to defaults/config without throwing
fs.writeFileSync(configFilePath(), '{not-valid-json', 'utf8');
const disposeCorrupt = apply(cfgCtx, { shaping: { mdOutline: false } });
const corruptSnap = await cfgApiCall('GET');
check('corrupted config.json falls back safely to config/default', corruptSnap.json.features.mdOutline === false && corruptSnap.json.features.compression === true && corruptSnap.json.source.mdOutline === 'config', true);
disposeCorrupt();
fs.writeFileSync(configFilePath(), JSON.stringify({ features: { mdOutline: 'bad', compression: false, extraKey: 123 } }), 'utf8');
const disposeIllegal = apply(cfgCtx, {});
const illegalSnap = await cfgApiCall('GET');
check('illegal value in config.json falls back while valid persisted boolean still applies', illegalSnap.json.features.mdOutline === true && illegalSnap.json.source.mdOutline === 'default' && illegalSnap.json.features.compression === false && illegalSnap.json.source.compression === 'persisted', true);
disposeIllegal();

// Clean persisted config and mount fresh all-true apply for live toggle & skill bypass checks
fs.rmSync(path.dirname(configFilePath()), { recursive: true, force: true });
const disposeLiveApply = apply(cfgCtx, {});

// --- Live independent toggling of compression, dedupe, intraDedupe (no reload) + no dedupe side-effects when off ---
async function cfgPostExec(exec, text) {
  const fns = cfgHandlers['tools/post-execute'] || [];
  let out;
  for (const fn of fns) {
    const current = out;
    out = await fn(exec, { isError: false, content: [{ type: 'text', text }] }, async () => (current === undefined ? { kind: 'accept', content: [{ type: 'text', text }] } : current));
  }
  return out;
}

// Skill bypass through full apply() pipeline (both shaping AND compression installed)
const bigSkillMd = Array.from({ length: 120 }, (_, i) => (i % 15 === 0 ? '## Skill Section ' + i : 'Skill instruction line ' + i + ' with detailed guidance padding.')).join('\n');
const skillSess = { session: { header: { id: 'skill-bypass-sess', cwd: TEST_HOME } } };
const skillOut1 = (await cfgPostExec({ name: 'skill', arguments: { name: 'doc-skill', file_path: 'SKILL.md' }, agent: skillSess }, bigSkillMd)).content[0].text;
const skillOut2 = (await cfgPostExec({ name: 'skill', arguments: { name: 'doc-skill', file_path: 'SKILL.md' }, agent: skillSess }, bigSkillMd)).content[0].text;
check('skill tool output is never outlined, compressed, deduped, or ordinal-prefixed', skillOut1 === bigSkillMd && skillOut2 === bigSkillMd, true);
const pwshBadSample = (await cfgPostExec({ name: 'pwsh', arguments: {}, agent: skillSess }, bigSkillMd)).content[0].text;
check('bad sample: same large .md via pwsh IS compressed/prefixed', pwshBadSample !== bigSkillMd && (pwshBadSample.includes(compressedWord) || /^⟦\d+⟧/.test(pwshBadSample)), true);

// compression=false, dedupe=true, intraDedupe=true
await cfgApiCall('POST', { enabled: false });
const liveSessA = { session: { header: { id: 'live-toggle-a' } } };
const compOffOut = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'lt1', agent: liveSessA }, bigTable)).content[0].text;
check('compression=false stops compression immediately', compOffOut.endsWith(bigTable) && !compOffOut.includes(compressedWord), true);
const dedupeStillFirst = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'lt2', agent: liveSessA }, dedupeBody)).content[0].text;
const dedupeStillSecond = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'lt3', agent: liveSessA }, dedupeBody)).content[0].text;
check('compression=false keeps dedupe active', dedupeStillFirst.includes('row0 | value0') && dedupeStillSecond.includes('same as ⟦'), true);
const intraStillOut = (await cfgPostExec({ name: 'run_code', arguments: {}, callId: 'lt4', agent: liveSessA }, intraBody)).content[0].text;
check('compression=false keeps intraDedupe active', intraStillOut.includes('same as an earlier block in this output'), true);

// compression=true, dedupe=false, intraDedupe=false: NO ⟦n⟧ ordinal and NO caching side effects when dedupe=false
await cfgApiCall('POST', { features: { compression: true, dedupe: false, intraDedupe: false } });
const liveSessB = { session: { header: { id: 'live-toggle-b' } } };
const smallWhenDedupeOff = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'lt4b', agent: liveSessB }, small)).content[0].text;
check('dedupe=false emits no ordinal prefix on small output', smallWhenDedupeOff === small && !/^⟦/.test(smallWhenDedupeOff), true);
const compOnOut = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'lt5', agent: liveSessB }, bigTable)).content[0].text;
check('compression=true re-enables compression immediately without ordinal prefix', compOnOut.includes(compressedWord) && !/^⟦/.test(compOnOut), true);
const uncachedWhileOff = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'lt6', agent: liveSessB }, dedupeBody)).content[0].text;
check('dedupe=false keeps non-compressed body verbatim without ordinal', uncachedWhileOff === dedupeBody, true);
const dedupeOffReplay = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'lt7', agent: liveSessB }, dedupeBody)).content[0].text;
check('dedupe=false stops pointer dedupe immediately', dedupeOffReplay === dedupeBody && !dedupeOffReplay.includes('same as ⟦'), true);
const intraOffOut = (await cfgPostExec({ name: 'run_code', arguments: {}, callId: 'lt8', agent: liveSessB }, intraBody)).content[0].text;
check('intraDedupe=false stops intra-output dedupe immediately', intraOffOut.includes('same as an earlier block in this output'), false);
// Turn dedupe back on: body seen ONLY while dedupe=false must NOT have been cached
await cfgApiCall('POST', { features: { dedupe: true, intraDedupe: true } });
const afterReenable = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'lt9', agent: liveSessB }, dedupeBody)).content[0].text;
check('dedupe=false did not cache body into recent history', !afterReenable.includes('same as ⟦'), true);

// P1-3: compression=false && intraDedupe=true must NOT count non-run_code tools in attempts/skipped
await cfgApiCall('POST', { features: { compression: false, dedupe: false, intraDedupe: true } });
resetStats();
const p13Sess = { session: { header: { id: 'p13-sess' } } };
await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'p13-1', agent: p13Sess }, bigTable);
const p13AfterPwsh = snapshot();
check('P1-3: compression=false + intraDedupe=true does not count pwsh in attempts or skipped', p13AfterPwsh.totals.attempts === 0 && p13AfterPwsh.totals.skipped === 0 && p13AfterPwsh.byTool.length === 0, true);
await cfgPostExec({ name: 'run_code', arguments: {}, callId: 'p13-2', agent: p13Sess }, intraBody);
const p13AfterRunCode = snapshot();
check('P1-3: run_code is still processed when compression=false + intraDedupe=true', p13AfterRunCode.totals.attempts === 1 && p13AfterRunCode.totals.adopted === 1, true);

// P0-2: grepSummary / outline / verifyRead already-shaped text (>1400 bytes) is NEVER re-compressed or re-spilled
await cfgApiCall('POST', { features: { grepSummary: true, mdOutline: true, verifyRegion: true, compression: true, dedupe: true, intraDedupe: true } });
const spillCountBeforeGrep = spillCalls.length;
const largeGrepRaw = ['Found 300 matches', ...Array.from({ length: 15 }, (_, f) => [
  'src/module_' + f + '/long_file_name_for_grep_' + f + '.js',
  ...Array.from({ length: 20 }, (_, m) => 'Line ' + ((m + 1) * 10) + ': const matchVariable_' + f + '_' + m + ' = "payload_padding_for_size_' + f + '_' + m + '";'),
].join('\n'))].join('\n');
const grepSess = { session: { header: { id: 'grep-joint-sess', cwd: TEST_HOME } } };
const grepJointOut = (await cfgPostExec({ name: 'grep', arguments: { pattern: 'const' }, callId: 'gj1', agent: grepSess }, largeGrepRaw)).content[0].text;
check('P0-2: large grepSummary output (>1400 bytes) stays a grepSummary and is NOT compressed',
  grepJointOut.includes('[file-ops grepSummary]') && !grepJointOut.includes(compressedWord) && grepJointOut.length > 1400, true);
check('P0-2: grepSummary is spilled ONLY once (no second compression spill)', spillCalls.length - spillCountBeforeGrep, 1);
const largeOutlineStub = '[file-ops outline] Partial map, NOT file text: 900-line markdown file, 120 sections, sha256:abcdef012345\n'
  + Array.from({ length: 80 }, (_, i) => (i * 10 + 1) + '-' + (i * 10 + 10) + ': ## Section ' + i + ' with detailed title').join('\n')
  + '\nRead one section by its line range (offset/limit) instead of the whole file.';
const outlineDirectOut = (await cfgPostExec({ name: 'read', arguments: {}, callId: 'gj2', agent: grepSess }, largeOutlineStub)).content[0].text;
check('P0-2: [file-ops outline] stub is exempt from compression', !outlineDirectOut.includes(compressedWord), true);
disposeLiveApply();

// P0-1: Initial dedupeEnabled=false in apply(ctx, config) -> hot-enabled to true via POST / config.json -> pointer dedupe works!
fs.rmSync(path.dirname(configFilePath()), { recursive: true, force: true });
const disposeP01 = apply(cfgCtx, { compression: { enabled: true, dedupeEnabled: false, intraDedupe: true } });
const p01Sess = { session: { header: { id: 'p01-sess' } } };
check('P0-1 setup: dedupe starts false from config', (await cfgApiCall('GET')).json.features.dedupe, false);
await cfgApiCall('POST', { features: { dedupe: true } });
const p01First = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'p01-1', agent: p01Sess }, dedupeBody)).content[0].text;
const p01Second = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'p01-2', agent: p01Sess }, dedupeBody)).content[0].text;
check('P0-1: hot-enabling dedupe after initial dedupeEnabled=false activates pointer dedupe immediately', p01First.includes('row0 | value0') && p01Second.includes('same as ⟦'), true);
disposeP01();
// Also verify persisted dedupe=true overrides initial dedupeEnabled=false at boot
const disposeP01Boot = apply(cfgCtx, { compression: { enabled: true, dedupeEnabled: false } });
const p01BootSess = { session: { header: { id: 'p01-boot-sess' } } };
await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'p01-3', agent: p01BootSess }, dedupeBody);
const p01BootSecond = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'p01-4', agent: p01BootSess }, dedupeBody)).content[0].text;
check('P0-1: persisted dedupe=true overrides initial dedupeEnabled=false on startup', p01BootSecond.includes('same as ⟦'), true);
disposeP01Boot();
fs.rmSync(path.dirname(configFilePath()), { recursive: true, force: true });

// --- Eighth atomic feature: ordinalPrefix + Strategy C + trailing sandbox notice normalization ---
const disposeStratC = apply(cfgCtx, { compression: { enabled: false, dedupeEnabled: true, intraDedupe: true, ordinalPrefix: false } });
const initC = (await cfgApiCall('GET')).json;
check('ordinalPrefix=false from config seeds features and source=config', initC.features.ordinalPrefix === false && initC.source.ordinalPrefix === 'config', true);

// Hot toggle ordinalPrefix on -> off without reload
await cfgApiCall('POST', { features: { ordinalPrefix: true } });
const ordToggleSess = { session: { header: { id: 'ord-toggle-sess' } } };
const ordOnFirst = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'ot1', agent: ordToggleSess }, small)).content[0].text;
check('ordinalPrefix=true prepends ⟦n⟧ immediately', /^⟦1⟧/.test(ordOnFirst), true);
await cfgApiCall('POST', { features: { ordinalPrefix: false } });
check('POST persists ordinalPrefix=false to config.json', readPersistedFeatures().ordinalPrefix, false);
const ordOffNext = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'ot2', agent: ordToggleSess }, small)).content[0].text;
check('ordinalPrefix=false stops prepending ⟦n⟧ immediately without reload', ordOffNext === small && !/^⟦/.test(ordOffNext), true);

// Strategy C (ordinalPrefix=false && dedupe=true): adjacent whole-body exact match only
const stratCSess = { session: { header: { id: 'strat-c-sess' } } };
const stratC1 = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'sc1', agent: stratCSess }, dedupeBody)).content[0].text;
check('Strategy C: first output stays verbatim without ⟦n⟧', stratC1 === dedupeBody, true);
const stratC2 = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'sc2', agent: stratCSess }, dedupeBody)).content[0].text;
check('Strategy C: adjacent identical output is replaced by fixed notice without ⟦n⟧', stratC2, '与前步输出全部正文一致');
// Chain prevention: previous output was already deduped (non-pristine) -> 3rd identical output must NOT match
const stratC3 = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'sc3', agent: stratCSess }, dedupeBody)).content[0].text;
check('Strategy C: does not chain onto non-pristine deduped output', stratC3, dedupeBody);
const stratC4 = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'sc4', agent: stratCSess }, dedupeBody)).content[0].text;
check('Strategy C: 4th output matches fresh 3rd pristine output', stratC4, '与前步输出全部正文一致');

// Bad sample: non-adjacent output (A -> B -> A) must NOT dedupe in Strategy C
const nonAdjSess = { session: { header: { id: 'strat-c-nonadj' } } };
const bodyB = dedupeBody.replace('row0', 'other0');
await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'na1', agent: nonAdjSess }, dedupeBody);
await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'na2', agent: nonAdjSess }, bodyB);
const nonAdj3 = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'na3', agent: nonAdjSess }, dedupeBody)).content[0].text;
check('Strategy C bad sample: non-adjacent repeat does not cite earlier result', nonAdj3, dedupeBody);

// Bad sample: partial/span overlap must NOT trigger span dedupe in Strategy C
const spanCSess = { session: { header: { id: 'strat-c-span' } } };
await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'sp1', agent: spanCSess }, dedupeBody);
const partialOverlap = dedupeBody.split('\n').slice(0, 30).join('\n') + '\n' + Array.from({ length: 40 }, (_, i) => 'extra' + i + ' | z').join('\n');
const spanCOut = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'sp2', agent: spanCSess }, partialOverlap)).content[0].text;
check('Strategy C bad sample: partial span overlap is not span-deduped', spanCOut === partialOverlap && !spanCOut.includes('same as ⟦') && spanCOut !== '与前步输出全部正文一致', true);

// Non-pristine compressed previous output must NOT chain in Strategy C
await cfgApiCall('POST', { features: { compression: true, dedupe: true, intraDedupe: true, ordinalPrefix: false } });
const compChainSess = { session: { header: { id: 'strat-c-comp-chain' } } };
const cc1 = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'cc1', agent: compChainSess }, bigTable)).content[0].text;
const cc2 = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'cc2', agent: compChainSess }, bigTable)).content[0].text;
check('Strategy C: compressed output is non-pristine so next identical call does not become adjacent notice', cc1.includes(compressedWord) && cc2.includes(compressedWord) && cc2 !== '与前步输出全部正文一致', true);

// Independent intraDedupe while ordinalPrefix=false & compression=false
await cfgApiCall('POST', { features: { compression: false, dedupe: false, intraDedupe: true, ordinalPrefix: false } });
const noDedupeSess = { session: { header: { id: 'strat-c-nodedupe' } } };
await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'nd1', agent: noDedupeSess }, dedupeBody);
const nd2 = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'nd2', agent: noDedupeSess }, dedupeBody)).content[0].text;
check('ordinalPrefix=false && dedupe=false skips cross-result dedupe', nd2, dedupeBody);
const ndIntra = (await cfgPostExec({ name: 'run_code', arguments: {}, callId: 'nd3', agent: noDedupeSess }, intraBody)).content[0].text;
check('ordinalPrefix=false && dedupe=false keeps intraDedupe active', ndIntra.includes('same as an earlier block in this output'), true);

// --- Unified head/tail envelope splitter + envelope preservation across all dedupe paths ---
const SANDBOX_SENTENCE = 'File sandbox enforcement is partial on this host.';
// Direct splitEnvelope & ENVELOPE_PATTERNS checks
check('ENVELOPE_PATTERNS exposes extensible head and tail rule lists', Array.isArray(ENVELOPE_PATTERNS.head) && Array.isArray(ENVELOPE_PATTERNS.tail) && ENVELOPE_PATTERNS.head.length >= 1 && ENVELOPE_PATTERNS.tail.length >= 1, true);
const envBare = splitEnvelope('⟦12⟧\nbody line 1\nbody line 2\n\n' + SANDBOX_SENTENCE + '\n');
check('splitEnvelope separates bare ordinal head and trailing sandbox tail with separator', envBare, {
  head: '⟦12⟧\n',
  body: 'body line 1\nbody line 2',
  tail: '\n\n' + SANDBOX_SENTENCE + '\n',
});
const envVerbose = splitEnvelope('⟦3⟧ metadata, not content: every tool result carries one\nhello\r\n' + SANDBOX_SENTENCE);
check('splitEnvelope separates verbose ordinal head and CRLF sandbox tail', envVerbose, {
  head: '⟦3⟧ metadata, not content: every tool result carries one\n',
  body: 'hello',
  tail: '\r\n' + SANDBOX_SENTENCE,
});
const envMid = splitEnvelope('first line\n⟦4⟧\n' + SANDBOX_SENTENCE + '\nlast line');
check('splitEnvelope never strips head/tail-like lines inside the middle of body', envMid, {
  head: '',
  body: 'first line\n⟦4⟧\n' + SANDBOX_SENTENCE + '\nlast line',
  tail: '',
});
const envCustom = splitEnvelope('[CUSTOM_HEAD]\nreal body\n[CUSTOM_TAIL]', {
  head: [/^\[CUSTOM_HEAD\]\n/],
  tail: [/\n\[CUSTOM_TAIL\]$/],
});
check('splitEnvelope supports extensible custom head/tail pattern tables', envCustom, {
  head: '[CUSTOM_HEAD]\n',
  body: 'real body',
  tail: '\n[CUSTOM_TAIL]',
});

// 1) Strategy C (ordinalPrefix=false && dedupe=true): envelopes excluded from comparison/savings, tail reattached verbatim
await cfgApiCall('POST', { features: { compression: false, dedupe: true, intraDedupe: true, ordinalPrefix: false } });
const sbCSess = { session: { header: { id: 'sandbox-strat-c' } } };
await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'sbc1', agent: sbCSess }, dedupeBody + '\n\n' + SANDBOX_SENTENCE + '\n  ');
const sbC2 = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'sbc2', agent: sbCSess }, dedupeBody)).content[0].text;
check('Strategy C: body without tail matches prior body with tail', sbC2, '与前步输出全部正文一致');
const sbCSessRev = { session: { header: { id: 'sandbox-strat-c-rev' } } };
await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'sbcr1', agent: sbCSessRev }, dedupeBody + '\n');
const sbCRev2 = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'sbcr2', agent: sbCSessRev }, dedupeBody + '\r\n' + SANDBOX_SENTENCE)).content[0].text;
check('Strategy C: adjacent full-body dedupe preserves original tail envelope and separator verbatim', sbCRev2, '与前步输出全部正文一致\r\n' + SANDBOX_SENTENCE);

// Verify savedBytes excludes head/tail envelope bytes
const envTag1 = tagResult({
  text: '⟦10⟧\n' + dedupeBody + '\n' + SANDBOX_SENTENCE,
  toolName: 'pwsh',
  sessionId: 'env-savings-sess',
  cfg,
  dedupeEnabled: true,
  ordinalPrefix: false,
});
const envTag2 = tagResult({
  text: '⟦20⟧ metadata, not content: info\n' + dedupeBody + '\n\n' + SANDBOX_SENTENCE + '\n',
  toolName: 'pwsh',
  sessionId: 'env-savings-sess',
  cfg,
  dedupeEnabled: true,
  ordinalPrefix: false,
});
check('Strategy C: different head/tail envelopes still match and preserve own envelopes verbatim',
  envTag1.hits === 0 && envTag2.text === '⟦20⟧ metadata, not content: info\n与前步输出全部正文一致\n\n' + SANDBOX_SENTENCE + '\n', true);
check('savedBytes excludes head and tail envelope bytes',
  envTag2.savedBytes,
  Buffer.byteLength(dedupeBody, 'utf8') - Buffer.byteLength('与前步输出全部正文一致', 'utf8'));

// Bad sample: sandbox sentence in the MIDDLE of the body MUST NOT be stripped
const sbMidSess = { session: { header: { id: 'sandbox-mid-bad' } } };
const dedupeLines = dedupeBody.split('\n');
const midSandboxBody = dedupeLines.slice(0, 20).concat([SANDBOX_SENTENCE], dedupeLines.slice(20)).join('\n');
await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'sbm1', agent: sbMidSess }, midSandboxBody);
const sbMid2 = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'sbm2', agent: sbMidSess }, dedupeBody)).content[0].text;
check('envelope bad sample: middle occurrence is NOT ignored in whole-body comparison', sbMid2, dedupeBody);

// 2) Pointer & span dedupe (ordinalPrefix=true && dedupe=true): preserves head/tail envelopes verbatim
await cfgApiCall('POST', { features: { ordinalPrefix: true, dedupe: true, compression: false, intraDedupe: true } });
const sbPtrSess = { session: { header: { id: 'sandbox-ptr' } } };
await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'sbp1', agent: sbPtrSess }, dedupeBody);
const sbPtrWhole = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'sbp2', agent: sbPtrSess }, dedupeBody + '\n\n' + SANDBOX_SENTENCE + '\n')).content[0].text;
check('pointer dedupe ignores tail envelope during comparison and preserves tail verbatim',
  sbPtrWhole.includes('same as ⟦1⟧') && sbPtrWhole.endsWith('\n\n' + SANDBOX_SENTENCE + '\n'), true);

// Direct tagResult pointer dedupe with different head & tail envelopes
tagResult({ text: '⟦5⟧\n' + dedupeBody + '\n' + SANDBOX_SENTENCE, toolName: 'pwsh', sessionId: 'env-ptr-sess', cfg, dedupeEnabled: true, ordinalPrefix: true, ordinal: 5 });
const ptrEnv2 = tagResult({ text: '⟦9⟧ metadata, not content: hint\n' + dedupeBody + '\n\n' + SANDBOX_SENTENCE, toolName: 'pwsh', sessionId: 'env-ptr-sess', cfg, dedupeEnabled: true, ordinalPrefix: true, ordinal: 9 });
check('pointer dedupe preserves both head and tail envelopes on delivery',
  ptrEnv2.text.startsWith('⟦9⟧ metadata, not content: hint\n[same as ⟦5⟧') && ptrEnv2.text.endsWith('\n\n' + SANDBOX_SENTENCE), true);

const sbSpanSess = { session: { header: { id: 'sandbox-span' } } };
const spanBase = Array.from({ length: 30 }, (_, i) => 'span-line-' + i + ' | payload_value_' + i).join('\n');
await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'sbs1', agent: sbSpanSess }, spanBase + '\n' + SANDBOX_SENTENCE);
const sbSpanTail = Array.from({ length: 40 }, (_, i) => 'prefix-line-' + i + ' | uniq_' + i).join('\n') + '\n' + spanBase + '\n\n' + SANDBOX_SENTENCE + '\n';
const sbSpanOut = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'sbs2', agent: sbSpanSess }, sbSpanTail)).content[0].text;
check('span dedupe matches block ignoring tail envelope and preserves tail verbatim',
  sbSpanOut.includes('same as ⟦1⟧') && sbSpanOut.includes('lines 1-30') && sbSpanOut.endsWith('\n\n' + SANDBOX_SENTENCE + '\n'), true);

// 3) Intra-output dedupe (dedupeWithin + run_code): envelopes excluded from matching/savings and reattached verbatim
const sbIntraSess = { session: { header: { id: 'sandbox-intra' } } };
const intraTrailRun = ['HEAD'].concat(Array.from({ length: 300 }, () => 'PASS | same line every time | ok'), ['TAIL']).join('\n') + '\n\n' + SANDBOX_SENTENCE + '  ';
const sbIntraOut = (await cfgPostExec({ name: 'run_code', arguments: {}, callId: 'sbi1', agent: sbIntraSess }, intraTrailRun)).content[0].text;
check('intra-output dedupe ignores tail envelope and preserves tail verbatim at end',
  sbIntraOut.includes('same line above, repeated') && sbIntraOut.endsWith('\n\n' + SANDBOX_SENTENCE + '  '), true);

const intraCore = ['HEAD'].concat(intraBlock, ['MIDDLE'], intraBlock, ['TAIL']).join('\n');
const intraPlainRes = dedupeWithin(intraCore, cfg);
const intraWithEnvRes = dedupeWithin('⟦7⟧ metadata, not content: hint\n' + intraCore + '\n\n' + SANDBOX_SENTENCE + '\n', cfg);
check('dedupeWithin preserves head and tail envelopes and excludes envelopes from saved bytes',
  intraWithEnvRes.text === '⟦7⟧ metadata, not content: hint\n' + intraPlainRes.text + '\n\n' + SANDBOX_SENTENCE + '\n'
  && intraWithEnvRes.saved === intraPlainRes.saved,
  true);

const intraHalf = intraBlock.slice(0, 5);
const intraRest = intraBlock.slice(5, 10);
const intraMidBlock1 = intraHalf.concat([SANDBOX_SENTENCE], intraRest);
const intraMidBlock2 = intraHalf.concat(intraRest);
const intraMidBad = ['HEAD'].concat(intraMidBlock1, ['MID'], intraMidBlock2, ['TAIL']).join('\n');
const sbIntraMidOut = (await cfgPostExec({ name: 'run_code', arguments: {}, callId: 'sbi2', agent: sbIntraSess }, intraMidBad)).content[0].text;
check('envelope bad sample: intra-output dedupe preserves middle sandbox sentence', sbIntraMidOut.includes(SANDBOX_SENTENCE) && sbIntraMidOut.includes('same as an earlier block in this output') === false, true);

// --- SKILL text protection inside run_code outputs ---
await cfgApiCall('POST', { features: { compression: true, dedupe: true, intraDedupe: true, ordinalPrefix: true } });
const skSessId = 'run-code-skill-protect';
const skSess = { session: { header: { id: skSessId, cwd: TEST_HOME } } };
clearSessionSkills(skSessId);

const loadedSkillTop = [
  '# Skill Alpha: Mandatory Checklist',
  '1. Always verify state invariants before mutating workspace files.',
  ...Array.from({ length: 18 }, (_, i) => 'PASS | skill mandatory rule line | keep verbatim'),
  '2. Never skip regression fixtures after editing handlers.',
].join('\n');
const loadedSkillPtc = [
  '# Skill Beta: Nested PTC Guidance',
  ...Array.from({ length: 16 }, (_, i) => '- Mandatory PTC guidance step ' + i + ': preserve exact semantics and verification steps.'),
].join('\n');

// Record Skill Alpha via top-level tools/post-execute (exec.name === 'skill')
await cfgPostExec({ name: 'skill', arguments: { name: 'alpha' }, callId: 'sk-top-1', agent: skSess }, loadedSkillTop);

// Record Skill Beta via PTC nested tools/ptc-dispatch-log
const ptcLogHandlers = cfgHandlers['tools/ptc-dispatch-log'] || [];
for (const fn of ptcLogHandlers) {
  await fn({ name: 'skill', isError: false, agent: skSess, subCallId: 'sk-ptc-1', exec: { rootCallId: 'rk-1', agent: skSess } }, async () => [{ type: 'text', text: loadedSkillPtc }]);
}

// Positive 1: run_code = prefix + loadedSkillTop + hugeSuffix -> prefix + skill preserved byte-for-byte, only suffix compressed
const otherPrefix = 'stdout: loaded skill summary follows\n';
const skHugeOut = (await cfgPostExec(
  { name: 'run_code', arguments: {}, callId: 'sk-rc-1', agent: skSess },
  otherPrefix + loadedSkillTop + '\n' + bigTable,
)).content[0].text;
check('SKILL protect: protected prefix + full SKILL text preserved byte-for-byte',
  skHugeOut.includes(otherPrefix + loadedSkillTop), true);
check('SKILL protect: trailing huge suffix is compressed with restore pointer',
  skHugeOut.includes(compressedWord) && skHugeOut.length < (otherPrefix + loadedSkillTop + '\n' + bigTable).length, true);
const skRestoreId = (skHugeOut.match(/\[([0-9a-f]{12}) compressed:/) || [])[1];
check('SKILL protect: full original including SKILL and suffix is restorable',
  skRestoreId !== undefined && restoreOriginal({ id: skRestoreId, limit: 64000 }).text === otherPrefix + loadedSkillTop + '\n' + bigTable, true);

// Positive 2: PTC nested skill long-prefix match + intraDedupe only on suffix
const ptcPrefixSlice = loadedSkillPtc.slice(0, 220);
const skIntraOut = (await cfgPostExec(
  { name: 'run_code', arguments: {}, callId: 'sk-rc-2', agent: skSess },
  'log-before\n' + ptcPrefixSlice + '\n' + intraBody,
)).content[0].text;
check('SKILL protect: PTC skill long prefix preserved byte-for-byte while intraDedupe collapses suffix',
  skIntraOut.includes('log-before\n' + ptcPrefixSlice) && skIntraOut.includes('same as an earlier block in this output'), true);

// Positive 3: Multiple SKILL occurrences -> protects through the LAST matched SKILL end
const multiSkillBody = 'pre\n' + loadedSkillTop + '\nmiddle-non-skill\n' + loadedSkillPtc + '\n' + bigTable;
const skMultiOut = (await cfgPostExec({ name: 'run_code', arguments: {}, callId: 'sk-rc-3', agent: skSess }, multiSkillBody)).content[0].text;
check('SKILL protect: multiple SKILL hits protect up to end of last SKILL',
  skMultiOut.includes('pre\n' + loadedSkillTop + '\nmiddle-non-skill\n' + loadedSkillPtc) && skMultiOut.includes(compressedWord), true);

// Positive 4: Empty or below-threshold suffix -> untouched (no rewrite, even though total > minBytes and skill has repeated lines!)
const smallTailSkillBody = 'lead\n' + loadedSkillTop + '\nsmall tail below threshold';
const skSmallTailOut = (await cfgPostExec({ name: 'run_code', arguments: {}, callId: 'sk-rc-4', agent: skSess }, smallTailSkillBody)).content[0].text;
check('SKILL protect: small suffix leaves run_code output uncompressed and SKILL intra-lines uncollapsed',
  skSmallTailOut.endsWith(smallTailSkillBody) && !skSmallTailOut.includes(compressedWord) && !skSmallTailOut.includes('same line above, repeated'), true);

// Positive 5: Cross-result dedupe (pointer & Strategy C) NEVER replaces SKILL-containing run_code output
const skSmallTailRepeat = (await cfgPostExec({ name: 'run_code', arguments: {}, callId: 'sk-rc-5', agent: skSess }, smallTailSkillBody)).content[0].text;
check('SKILL protect: ordinalPrefix=true repeat never replaces SKILL output with pointer',
  skSmallTailRepeat.includes(loadedSkillTop) && !skSmallTailRepeat.includes('same as ⟦'), true);

await cfgApiCall('POST', { features: { ordinalPrefix: false, dedupe: true, compression: false, intraDedupe: true } });
const skStratC1 = (await cfgPostExec({ name: 'run_code', arguments: {}, callId: 'sk-rc-6', agent: skSess }, smallTailSkillBody)).content[0].text;
const skStratC2 = (await cfgPostExec({ name: 'run_code', arguments: {}, callId: 'sk-rc-7', agent: skSess }, smallTailSkillBody)).content[0].text;
check('SKILL protect: Strategy C never replaces SKILL output with adjacent fixed notice',
  skStratC1 === smallTailSkillBody && skStratC2 === smallTailSkillBody && skStratC2 !== '与前步输出全部正文一致', true);

// Suffix span dedupe with ordinalPrefix=true keeps SKILL intact while deduping repeated large suffix
await cfgApiCall('POST', { features: { ordinalPrefix: true, dedupe: true, compression: false, intraDedupe: false } });
const skSpanSessId = 'sk-span-sess';
const skSpanSess = { session: { header: { id: skSpanSessId } } };
clearSessionSkills(skSpanSessId);
await cfgPostExec({ name: 'skill', arguments: { name: 'alpha' }, callId: 'sks-0', agent: skSpanSess }, loadedSkillTop);
const skSpanOut1 = (await cfgPostExec({ name: 'run_code', arguments: {}, callId: 'sks-1', agent: skSpanSess }, loadedSkillTop + '\n' + dedupeBody)).content[0].text;
const skSpanOut2 = (await cfgPostExec({ name: 'run_code', arguments: {}, callId: 'sks-2', agent: skSpanSess }, loadedSkillTop + '\n' + dedupeBody)).content[0].text;
check('SKILL protect: span dedupe keeps SKILL verbatim and only dedupes trailing suffix',
  skSpanOut1.includes(loadedSkillTop) && skSpanOut2.includes(loadedSkillTop) && skSpanOut2.includes('same as ⟦'), true);

// Bad samples: (1) run_code without SKILL compresses normally; (2) short accidental snippet does NOT trigger false protection
await cfgApiCall('POST', { features: { compression: true, dedupe: true, intraDedupe: true, ordinalPrefix: true } });
const noSkillRunCode = (await cfgPostExec({ name: 'run_code', arguments: {}, callId: 'sk-bad-1', agent: skSess }, bigTable)).content[0].text;
check('SKILL protect bad sample: run_code without SKILL compresses normally', noSkillRunCode.includes(compressedWord), true);
const shortSnippet = loadedSkillTop.slice(0, 30);
const shortSnippetBody = bigTable.slice(0, 3000) + '\n' + shortSnippet + '\n' + bigTable.slice(3000);
check('SKILL protect bad sample: short accidental snippet (< min prefix) returns 0 protected end',
  findProtectedSkillEnd(shortSnippetBody, skSessId), 0);
const shortSnippetOut = (await cfgPostExec({ name: 'run_code', arguments: {}, callId: 'sk-bad-2', agent: skSess }, shortSnippetBody)).content[0].text;
check('SKILL protect bad sample: short snippet does not block compression', shortSnippetOut.includes(compressedWord), true);

clearSessionSkills(skSessId);
clearSessionSkills(skSpanSessId);
disposeStratC();
fs.rmSync(path.dirname(configFilePath()), { recursive: true, force: true });

// --- Templated long-tail compression (collapseTemplatedLines) ---
// 1) normalizeCompress & invalid config fallback for all 7 template* keys
check('normalizeCompress: default template* keys match spec', {
  templateFold: cfg.templateFold,
  templateMinLines: cfg.templateMinLines,
  templateHeadSamples: cfg.templateHeadSamples,
  templateTailSamples: cfg.templateTailSamples,
  templateMaxSlots: cfg.templateMaxSlots,
  templateMinStaticRatio: cfg.templateMinStaticRatio,
  templateMinSavingBytes: cfg.templateMinSavingBytes,
}, {
  templateFold: true,
  templateMinLines: 12,
  templateHeadSamples: 2,
  templateTailSamples: 1,
  templateMaxSlots: 4,
  templateMinStaticRatio: 0.5,
  templateMinSavingBytes: 300,
});
const invalidTplCfg = normalizeCompress({
  templateFold: 'yes',
  templateMinLines: 1,
  templateHeadSamples: -1,
  templateTailSamples: 'bad',
  templateMaxSlots: 0,
  templateMinStaticRatio: 0,
  templateMinSavingBytes: -5,
});
check('normalizeCompress: invalid template* values fall back to defaults', {
  templateFold: invalidTplCfg.templateFold,
  templateMinLines: invalidTplCfg.templateMinLines,
  templateHeadSamples: invalidTplCfg.templateHeadSamples,
  templateTailSamples: invalidTplCfg.templateTailSamples,
  templateMaxSlots: invalidTplCfg.templateMaxSlots,
  templateMinStaticRatio: invalidTplCfg.templateMinStaticRatio,
  templateMinSavingBytes: invalidTplCfg.templateMinSavingBytes,
}, {
  templateFold: true,
  templateMinLines: 12,
  templateHeadSamples: 2,
  templateTailSamples: 1,
  templateMaxSlots: 4,
  templateMinStaticRatio: 0.5,
  templateMinSavingBytes: 300,
});
check('normalizeCompress: templateMinStaticRatio rejects >= 1 and NaN while keeping (0,1) floats',
  [normalizeCompress({ templateMinStaticRatio: 1 }).templateMinStaticRatio, normalizeCompress({ templateMinStaticRatio: NaN }).templateMinStaticRatio, normalizeCompress({ templateMinStaticRatio: 0.65 }).templateMinStaticRatio],
  [0.5, 0.5, 0.65]);

// Helper to generate repeatable structured templated log lines (<= 4 varying slots, static ratio > 0.5)
const pad2 = (n) => String(n).padStart(2, '0');
const makeTemplatedLog = (count, opts = {}) => Array.from({ length: count }, (_, i) => {
  const hh = pad2(10 + Math.floor(i / 3600));
  const mm = pad2(Math.floor((i % 3600) / 60));
  const ss = pad2(i % 60);
  const worker = i % 4;
  const id = 10000 + i;
  const prefix = opts.constUuid ? 'job=550e8400-e29b-41d4-a716-446655440000 ' : '';
  const constTag = opts.constNum ? 'shard=42 ' : '';
  return '2026-03-15T' + hh + ':' + mm + ':' + ss + 'Z INFO ' + prefix + constTag + 'worker=worker-' + worker + ' processed record_id=' + id + ' batch_ok';
}).join('\n');

// 2) Pure collapseTemplatedLines + compressLinesText + buildCandidate strategy/stats
const tail600 = makeTemplatedLog(600);
const pureFold600 = collapseTemplatedLines(tail600.split('\n'), cfg);
check('collapseTemplatedLines folds 600 templated lines into 4 output lines without fabricated line numbers',
  pureFold600.foldedLines === 597 && pureFold600.foldedRuns === 1 && pureFold600.lines.length === 4 && !/L\d+:/.test(pureFold600.lines[2]) && pureFold600.lines[2].includes('folded 597/600 templated lines'),
  true);
const cand600 = buildCandidate(tail600, cfg);
check('buildCandidate exposes foldedTemplatedLines, foldedTemplatedRuns and lines-templated strategy',
  cand600 !== null && cand600.foldedTemplatedLines === 597 && cand600.foldedTemplatedRuns === 1 && cand600.strategy === 'lines-templated',
  true);

// 3) Sub-240-line templated tail (60 lines) folds cleanly without windowLines truncation
const tail60 = makeTemplatedLog(60);
const cand60 = buildCandidate(tail60, cfg);
check('sub-240-line templated tail folds via lines-templated',
  cand60 !== null && cand60.foldedTemplatedRuns === 1 && cand60.foldedTemplatedLines === 57 && cand60.strategy === 'lines-templated' && cand60.text.split('\n').length === 4,
  true);

// 4) Constant-slot backfill + multi-slot template (const UUID + const shard=42 do not consume varying slot budget!)
const constMultiLog = makeTemplatedLog(30, { constUuid: true, constNum: true });
const constMultiFold = collapseTemplatedLines(constMultiLog.split('\n'), cfg);
const constSummaryLine = constMultiFold.lines[2] || '';
const constTplMatch = constSummaryLine.match(/tpl="([^"]*)"/);
check('constant-slot backfill preserves constant UUID/number in template and folds 4 remaining varying slots',
  constMultiFold.foldedRuns === 1 && constMultiFold.lines.length === 4
    && constSummaryLine.includes('550e8400-e29b-41d4-a716-446655440000')
    && constSummaryLine.includes('shard=42')
    && constTplMatch !== null && constTplMatch[1].length <= 120
    && /step [+-]?\d+/.test(constSummaryLine),
  true);

// 5) Pain-point end-to-end: SKILL + 600-line templated tail + tail envelope on run_code
const tplSessId = 'tpl-pain-sess';
const tplSess = { session: { header: { id: tplSessId } } };
clearSessionSkills(tplSessId);
const disposeTplApply = apply(cfgCtx, { compression: { enabled: true, dedupeEnabled: true, intraDedupe: true, ordinalPrefix: true } });
const tplSkill = [
  '# Skill Gamma: Critical Verification Protocol',
  'Always read the full checklist before acting on tool output.',
  ...Array.from({ length: 14 }, (_, i) => '- Protocol requirement ' + (i + 1) + ': never skip deterministic verification.'),
].join('\n');
await cfgPostExec({ name: 'skill', arguments: { name: 'gamma' }, callId: 'tpl-sk-1', agent: tplSess }, tplSkill);
const painBody = tplSkill + '\n' + tail600;
const painRaw = painBody + '\n\n' + SANDBOX_SENTENCE + '\n';
const painOut = (await cfgPostExec({ name: 'run_code', arguments: {}, callId: 'tpl-rc-1', agent: tplSess }, painRaw)).content[0].text;
const painTailStart = painOut.lastIndexOf('\n\n' + SANDBOX_SENTENCE + '\n');
const painRestoreId = (painOut.match(/\[([0-9a-f]{12}) compressed:/) || [])[1];
const painAfterSkill = painOut.slice(painOut.indexOf(tplSkill) + tplSkill.length, painTailStart);
const painFoldedBody = painAfterSkill.replace(/\n\n\[[0-9a-f]{12} compressed:[\s\S]*$/, '').replace(/^\r?\n/, '');
check('pain-point: SKILL text preserved byte-for-byte in run_code output', painOut.includes(tplSkill), true);
check('pain-point: tail envelope preserved verbatim at end', painTailStart > 0 && painOut.endsWith('\n\n' + SANDBOX_SENTENCE + '\n'), true);
check('pain-point: compressed templated suffix has <= 5 lines', painFoldedBody.split('\n').length <= 5 && painFoldedBody.includes('folded 597/600 templated lines'), true);
check('pain-point: restore_tool_output restores full exact original (SKILL + 600 tail + envelope)',
  painRestoreId !== undefined && restoreOriginal({ id: painRestoreId, limit: 200000 }).text === painRaw,
  true);

// 6) ERROR_LINE_RE breaks run immediately and keeps ERROR line verbatim; all-ERROR lines never fold
const partBefore = makeTemplatedLog(15);
const errorMid = 'ERROR: checkpoint checksum mismatch at record_id=10015 (fatal)';
const partAfter = Array.from({ length: 15 }, (_, i) => '2026-03-15T10:01:' + pad2(i) + 'Z INFO worker=worker-' + (i % 4) + ' processed record_id=' + (20000 + i) + ' batch_ok').join('\n');
const errMixedRes = collapseTemplatedLines((partBefore + '\n' + errorMid + '\n' + partAfter).split('\n'), cfg);
check('ERROR_LINE_RE breaks templated run into two separate runs and preserves ERROR verbatim',
  errMixedRes.foldedRuns === 2 && errMixedRes.lines.includes(errorMid),
  true);
const allErrorTemplated = Array.from({ length: 20 }, (_, i) => 'ERROR: step=' + (1000 + i) + ' failed with code=' + (500 + i) + ' on shard=2026-03-15T10:00:' + pad2(i) + 'Z').join('\n');
check('bad sample: all-ERROR templated lines are NEVER folded', collapseTemplatedLines(allErrorTemplated.split('\n'), cfg).foldedRuns, 0);

// 7) Long line (> 8192 chars) is NOT templated and breaks any surrounding run
const giantTemplated = Array.from({ length: 15 }, (_, i) => '2026-03-15T10:00:' + pad2(i) + 'Z id=' + (100 + i) + ' payload=' + 'x'.repeat(8200));
const giantRes = collapseTemplatedLines(giantTemplated, cfg);
check('lines > 8192 chars are not templated', giantRes.foldedRuns === 0 && giantRes.lines.length === 15, true);

// 8) pwsh heterogeneous mixed output (prose header + templated block + prose footer) folds only templated middle block
const pwshMixedRaw = [
  'Build pipeline started cleanly.',
  'Checking workspace manifests and asset dependencies...',
  makeTemplatedLog(80),
  'Pipeline verification summary completed with 0 warnings.',
  'Artifacts synced to staging directory.',
].join('\n');
const pwshMixedOut = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'tpl-pwsh-1', agent: tplSess }, pwshMixedRaw)).content[0].text;
check('pwsh mixed output preserves prose header/footer and folds middle templated block',
  pwshMixedOut.includes('Build pipeline started cleanly.')
    && pwshMixedOut.includes('Artifacts synced to staging directory.')
    && pwshMixedOut.includes('folded 77/80 templated lines'),
  true);

// 9) templateFold=false & compression=false vs intraDedupe decoupling
check('templateFold=false disables collapseTemplatedLines',
  collapseTemplatedLines(tail600.split('\n'), normalizeCompress({ templateFold: false })).foldedRuns,
  0);
await cfgApiCall('POST', { features: { compression: false, intraDedupe: true, dedupe: false } });
const tplCompOffOut = (await cfgPostExec({ name: 'run_code', arguments: {}, callId: 'tpl-off-1', agent: tplSess }, tail600)).content[0].text;
check('compression=false with intraDedupe=true NEVER triggers template folding',
  !tplCompOffOut.includes('folded ') && !tplCompOffOut.includes(compressedWord) && tplCompOffOut === tail600,
  true);
await cfgApiCall('POST', { features: { compression: true, intraDedupe: false, dedupe: false } });
const tplIntraOffOut = (await cfgPostExec({ name: 'run_code', arguments: {}, callId: 'tpl-on-1', agent: tplSess }, tail600)).content[0].text;
check('compression=true with intraDedupe=false DOES trigger template folding',
  tplIntraOffOut.includes('folded 597/600 templated lines') && tplIntraOffOut.includes(compressedWord),
  true);

// Apply config-level templateFold=false enforcement
disposeTplApply();
clearSessionSkills(tplSessId);
fs.rmSync(path.dirname(configFilePath()), { recursive: true, force: true });
const disposeTplFalse = apply(cfgCtx, { compression: { enabled: true, templateFold: false, dedupeEnabled: false, intraDedupe: false } });
const tplFalseSess = { session: { header: { id: 'tpl-false-sess' } } };
const tplFalseOut = (await cfgPostExec({ name: 'pwsh', arguments: {}, callId: 'tpl-f-1', agent: tplFalseSess }, tail60)).content[0].text;
check('cordis config templateFold=false disables template folding even when compression=true',
  !tplFalseOut.includes('folded '),
  true);
disposeTplFalse();

// 10) Bad samples: prose/source/Markdown, high-entropy matrix/UUID list, short/low-saving run, heterogeneous | table -> windowLinesStrided, spill failure passthrough
const proseLines = [
  '# Project Notes and Design Overview',
  '1. Ensure feedback loops in documentation stay concise and readable.',
  '2. Avoid masking English words such as deadbeef or facade inside prose.',
  '3. Chinese prose checks: 中文正文与标点符号 2026 年版本说明不会被错误模板化折叠。',
  'The parser walks input streams once from left to right.',
  'Each stage validates boundaries before emitting compact output.',
  'Developers inspect release changelogs prior to bumping versions.',
  'Automated fixtures assert both positive matches and rejection gates.',
  'Documentation explains runtime flags using short clear examples.',
  'Configuration defaults remain stable across host restarts.',
  'Diagnostic messages point directly to failing assertions without noise.',
  'Reviewers check naming consistency across sibling plugin modules.',
  'Network timeouts default to strict bounds in sandboxed checks.',
  'Unicode boundaries never split surrogate pairs or CJK tokens.',
  'Memory limits stay bounded via fixed-capacity LRU caches.',
  'Local persistence merges only explicitly toggled feature keys.',
  'Fallback translations cover English and Simplified Chinese labels.',
  'Error branches exit early and pass through uncorrupted text.',
  'Static helper functions isolate pure logic from host adapters.',
  'Clean diff hygiene avoids unrelated formatting churn during releases.',
];
check('bad sample: prose / Markdown / English hex-like words / CJK prose are not folded',
  collapseTemplatedLines(proseLines, cfg).foldedRuns,
  0);

const jsSourceLines = Array.from({ length: 20 }, (_, i) => {
  const ops = ['const a', 'let b', 'return fn', 'if (cond', 'await task', 'export function helper'];
  return '  ' + ops[i % ops.length] + '_' + i + '(arg' + i + ') { return ' + (i * 11) + '; }';
});
check('bad sample: heterogeneous JS source lines are not folded', collapseTemplatedLines(jsSourceLines, cfg).foldedRuns, 0);

const numericMatrix = Array.from({ length: 20 }, (_, i) => (1000 + i) + ' ' + (2000 + i * 3) + ' ' + (3000 + i * 7) + ' ' + (4000 + i * 11));
check('bad sample: high-entropy numeric matrix rejected (staticNonSpaceChars < 6)', collapseTemplatedLines(numericMatrix, cfg).foldedRuns, 0);

const uuidList = Array.from({ length: 20 }, (_, i) => '550e8400-e29b-41d4-a716-' + String(446655440000 + i));
check('bad sample: pure UUID list rejected (staticNonSpaceChars < 6 / staticRatio < 0.5)', collapseTemplatedLines(uuidList, cfg).foldedRuns, 0);

const shortTemplatedRun = makeTemplatedLog(11);
check('bad sample: run shorter than templateMinLines (11 < 12) is not folded', collapseTemplatedLines(shortTemplatedRun.split('\n'), cfg).foldedRuns, 0);

const lowSavingRun = Array.from({ length: 12 }, (_, i) => 'row_' + i + '=ok');
check('bad sample: run with net saving < templateMinSavingBytes (300B) is not folded', collapseTemplatedLines(lowSavingRun, cfg).foldedRuns, 0);

// Heterogeneous | table MUST still route to windowLinesStrided (strategy: 'lines-strided')
const heteroPipeRows = Array.from({ length: 420 }, (_, i) => {
  const kind = ['alpha', 'beta', 'gamma', 'delta', 'epsilon'][i % 5];
  const detail = ['parse_header', 'flush_buffer', 'verify_hash', 'commit_state'][i % 4];
  return kind + '_' + (i % 9) + ' | ' + detail + ' | metric_' + (i % 7) + '=' + (i * 13) + ' | payload_padding_segment_' + kind + '_' + i;
}).join('\n');
const heteroCompressed = compressLinesText(heteroPipeRows, cfg);
const heteroCand = buildCandidate(heteroPipeRows, cfg);
check('heterogeneous pipe table does NOT fold as template and routes to windowLinesStrided (lines-strided)',
  heteroCompressed.foldedTemplatedRuns === 0 && heteroCompressed.strided === true && heteroCompressed.strategy === 'lines-strided' && heteroCand !== null && heteroCand.strategy === 'lines-strided',
  true);

// Spill failure / absent spillStore passes templated output through unmodified (reversibility gate)
const noSpillHandlers = {};
const noSpillDispose = installCompression({
  registerTool() {},
  on(evt, fn) { noSpillHandlers[evt] = fn; return () => {}; },
  webServer: { get() {}, post() {} },
  logger: () => ({ warn() {}, debug() {} }),
  spillStore: null,
}, { enabled: true, dedupeEnabled: false, intraDedupe: false, templateFold: true });
const noSpillDecision = await noSpillHandlers['tools/post-execute'](
  { name: 'pwsh', arguments: {}, callId: 'no-spill-1', agent: { session: { header: { id: 'no-spill-sess' } } } },
  { isError: false, content: [{ type: 'text', text: tail600 }] },
  async () => ({ kind: 'accept', content: [{ type: 'text', text: tail600 }] }),
);
const noSpillOut = noSpillDecision.content[0].text;
check('installCompression without spillStore passes templated output through unmodified without folding or marker',
  noSpillOut === tail600 && !noSpillOut.includes('folded ') && !noSpillOut.includes(compressedWord),
  true);
noSpillDispose();

fs.rmSync(path.dirname(configFilePath()), { recursive: true, force: true });

// --- package.json capability & client inject declarations ---
const testDir = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.resolve(testDir, '../package.json'), 'utf8'));
check('package.json declares DSH_HOME filesystem and env capabilities',
  Array.isArray(pkg.dsh?.capabilities?.filesystem)
  && pkg.dsh.capabilities.filesystem.includes('read:$DSH_HOME')
  && pkg.dsh.capabilities.filesystem.includes('write:$DSH_HOME/dsh-file-ops')
  && Array.isArray(pkg.dsh?.capabilities?.env)
  && pkg.dsh.capabilities.env.includes('DSH_HOME'),
  true);
check('P0-3: package.json dsh.client.inject declares ui-slots and locale',
  Array.isArray(pkg.dsh?.client?.inject)
  && pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-slots')
  && pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-locale'),
  true);

// --- Client UI static assertions + runtime locale fallback, CSS vars, Rule 8.4 meta, inline error, lazy polling ---
const clientPath = path.resolve(testDir, '../client.js');
const clientSrc = fs.readFileSync(clientPath, 'utf8');
check('client keeps settings.section id dsh-file-ops', clientSrc.includes('name: "settings.section"') && clientSrc.includes('id: "dsh-file-ops"'), true);
check('client exposes all 8 atomic feature switches', FEATURE_IDS.every((id) => clientSrc.includes('"' + id + '"')), true);
check('client collapses compression metrics by default', clientSrc.includes('useState(false)') && clientSrc.includes('"aria-expanded": metricsOpen'), true);
check('client uses ctx.locale.register and bind with fallback', clientSrc.includes('svc.register') && clientSrc.includes('svc.bind') && clientSrc.includes('navigator.language'), true);
check('client CSS uses host variables without raw hex colors', !/#[0-9a-fA-F]{3,8}\b/.test(clientSrc.match(/const CSS = \[([\s\S]*?)\]\.join/)?.[1] || '') && clientSrc.includes('--dsw-alias-'), true);

// Execute client.js factory in a minimal mock runtime to test locale priority, fallback, dynamic label, inline error, and lazy polling
let loadedMod = null;
const prevWindowDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');
const prevDocumentDesc = Object.getOwnPropertyDescriptor(globalThis, 'document');
const prevNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const prevFetch = globalThis.fetch;
const prevSetInterval = globalThis.setInterval;
const prevClearInterval = globalThis.clearInterval;
const mockNavigator = { language: 'en-US' };
Object.defineProperty(globalThis, 'window', { value: { __ModuleLoader__: { load(spec) { loadedMod = spec; } } }, configurable: true, writable: true });
Object.defineProperty(globalThis, 'document', {
  value: {
    documentElement: { lang: 'en-US', getAttribute(k) { return k === 'lang' ? this.lang : null; } },
    head: { appendChild() {} },
    getElementById() { return null; },
    createElement() { return { id: '', textContent: '' }; },
  },
  configurable: true,
  writable: true,
});
Object.defineProperty(globalThis, 'navigator', { value: mockNavigator, configurable: true, writable: true });
let fetchCalls = 0;
let activeIntervals = 0;
globalThis.fetch = async () => { fetchCalls += 1; return { ok: true, headers: { get: () => 'application/json' }, text: async () => '{}' }; };
globalThis.setInterval = (fn) => { activeIntervals += 1; return { fn, active: true }; };
globalThis.clearInterval = (handle) => { if (handle && handle.active) { handle.active = false; activeIntervals -= 1; } };

await import('../client.js?v=' + Date.now());
let mockStates = [];
let stateIdx = 0;
let pendingEffects = [];
let cleanups = [];
const mockReact = {
  createElement(type, props, ...children) {
    return { type, props: props || {}, children: children.flat() };
  },
  useState(init) {
    const idx = stateIdx++;
    if (!(idx in mockStates)) mockStates[idx] = init;
    return [mockStates[idx], (updater) => { mockStates[idx] = typeof updater === 'function' ? updater(mockStates[idx]) : updater; }];
  },
  useEffect(fn, deps) {
    pendingEffects.push({ fn, deps });
  },
};
const clientExports = loadedMod.factory((id) => {
  if (id === 'react') return mockReact;
  throw new Error('unexpected require: ' + id);
});

// Dictionary completeness check (Rule 4 / i18n parity)
const { zh, en, Panel } = clientExports.__internals;
check('zh and en dictionaries have identical key sets', Object.keys(zh).sort(), Object.keys(en).sort());
check('zh and en include ordinalPrefix keys', typeof zh['feature.ordinalPrefix.label'] === 'string' && typeof en['feature.ordinalPrefix.label'] === 'string', true);

// 1) Host ctx.locale priority + dynamic settings.section label switching
let activeLang = 'zh';
const registeredDicts = new Map();
const registeredSlots = [];
const localeCtx = {
  locale: {
    register(ns, dicts) { registeredDicts.set(ns, dicts); return () => registeredDicts.delete(ns); },
    bind(ns) {
      return (key) => {
        const d = registeredDicts.get(ns);
        return (d && d[activeLang] && d[activeLang][key]) || key;
      };
    },
  },
  slots: {
    inject(_slot, fn) { fn(); },
    register(meta, render) { registeredSlots.push({ meta, render }); return () => {}; },
  },
  effect(fn) { return fn(); },
};
clientExports.apply(localeCtx);
const regSlot = registeredSlots.find((s) => s.meta.id === 'dsh-file-ops');
check('client registers settings.section via ctx.locale', Boolean(regSlot) && registeredDicts.has('@dinwlooc/dsh-file-ops'), true);
check('settings label resolves Chinese when host locale is zh', regSlot.meta.label(), '文件整形与压缩');
activeLang = 'en';
check('settings label switches to English when host locale switches to en', regSlot.meta.label(), 'File Shaping & Compression');

// 2) Optional locale injection: clientExports.inject does not require locale, mounts without it, and upgrades if locale arrives later
check('P0-3: client inject only requires slots (locale is optional)', clientExports.inject, ['slots']);
const fallbackSlots = [];
const strictFallbackCtx = {
  get locale() { throw new Error('uninjected service locale accessed directly'); },
  get(name) { return name === 'locale' ? undefined : undefined; },
  slots: {
    inject(_slot, fn) { fn(); },
    register(meta, render) { fallbackSlots.push({ meta, render }); return () => {}; },
  },
};
clientExports.apply(strictFallbackCtx);
const fbSlot = fallbackSlots[0];
check('P0-3: panel still mounts when locale service is absent', Boolean(fbSlot) && fbSlot.meta.id === 'dsh-file-ops', true);
globalThis.document.documentElement.lang = 'zh-CN';
mockNavigator.language = 'en-US';
check('fallback uses documentElement.lang zh-CN first', fbSlot.meta.label(), '文件整形与压缩');
globalThis.document.documentElement.lang = 'en-US';
mockNavigator.language = 'zh-CN';
check('fallback uses documentElement.lang en-US over navigator', fbSlot.meta.label(), 'File Shaping & Compression');
globalThis.document.documentElement.lang = '';
mockNavigator.language = 'zh-TW';
check('fallback falls back to navigator.language zh-TW', fbSlot.meta.label(), '文件整形与压缩');
mockNavigator.language = 'ja-JP';
check('fallback defaults non-zh navigator.language to English', fbSlot.meta.label(), 'File Shaping & Compression');

// Deferred locale arrival via ctx.inject(['locale'], cb)
let deferredLocaleCb = null;
const deferredSlots = [];
const deferredCtx = {
  get() { return undefined; },
  inject(names, cb) { if (Array.isArray(names) && names.includes('locale')) deferredLocaleCb = cb; },
  slots: {
    inject(_slot, fn) { fn(); },
    register(meta, render) { deferredSlots.push({ meta, render }); return () => {}; },
  },
};
clientExports.apply(deferredCtx);
check('P0-3: deferred locale mounts first with fallback before locale arrives', deferredSlots[0].meta.label(), 'File Shaping & Compression');
deferredLocaleCb({
  get(name) { return name === 'locale' ? { register() {}, bind() { return (k) => (k === 'section.label' ? '自定义宿主中文' : k); } } : undefined; },
  effect(fn) { return fn(); },
});
check('P0-3: deferred locale arrival upgrades section label dynamically', deferredSlots[0].meta.label(), '自定义宿主中文');

// 3) Panel runtime structure: Rule 8.4 meta, inline error keeps card, collapsed metrics does not poll until expanded
function findNodes(node, pred, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (pred(node)) out.push(node);
  if (Array.isArray(node.children)) for (const c of node.children) findNodes(c, pred, out);
  return out;
}
function textOfTree(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (!node || typeof node !== 'object') return '';
  return Array.isArray(node.children) ? node.children.map(textOfTree).join(' ') : '';
}

const sampleState = {
  ok: true,
  enabled: true,
  features: { mdOutline: true, gdOutline: false, verifyRegion: true, grepSummary: true, compression: true, dedupe: true, intraDedupe: true, ordinalPrefix: true },
  defaults: { ...FEATURE_DEFAULTS },
  source: { mdOutline: 'default', gdOutline: 'persisted', verifyRegion: 'default', grepSummary: 'default', compression: 'default', dedupe: 'default', intraDedupe: 'default', ordinalPrefix: 'default' },
  configFile: '$DSH_HOME/dsh-file-ops/config.json',
  uptimeSec: 5,
  totals: { adopted: 2, savedBytes: 1200, reliefPct: 40, lossless: 1, restores: 0, spillFails: 0 },
  byTool: [],
  recent: [],
};

mockStates = [sampleState, null, false, false];
stateIdx = 0;
pendingEffects = [];
const collapsedTree = Panel({});
for (const eff of pendingEffects) { const c = eff.fn(); if (typeof c === 'function') cleanups.push(c); }
check('collapsed metrics fetches once on mount and starts zero polling intervals', fetchCalls === 1 && activeIntervals === 0, true);

const featureBtns = findNodes(collapsedTree, (n) => n.type === 'button' && typeof n.props['data-feature'] === 'string');
const featureMetas = findNodes(collapsedTree, (n) => n.props && n.props.className === 'fo-feature-meta');
const collapseToggle = findNodes(collapsedTree, (n) => n.type === 'button' && n.props.className === 'fo-collapse-toggle')[0];
const kpisCollapsed = findNodes(collapsedTree, (n) => n.props && n.props.className === 'fo-kpis');
check('Panel renders all 8 atomic feature buttons and Rule 8.4 metadata lines', featureBtns.map((b) => b.props['data-feature']), FEATURE_IDS);
check('each feature displays effect, default, source, and live apply mode', featureMetas.length === FEATURE_IDS.length && featureMetas.every((m) => /Default:/.test(textOfTree(m)) && /Live/.test(textOfTree(m))), true);
check('metrics section starts collapsed with lightweight summary', collapseToggle?.props['aria-expanded'] === 'false' && kpisCollapsed.length === 0 && textOfTree(collapseToggle).includes('2 compressed'), true);

// Inline error does not replace or hide the card or switches
mockStates = [sampleState, 'save failed: HTTP 400', false, false];
stateIdx = 0;
pendingEffects = [];
const errorTree = Panel({});
const errNode = findNodes(errorTree, (n) => n.props && n.props.className === 'fo-err');
const errButtons = findNodes(errorTree, (n) => n.type === 'button' && typeof n.props['data-feature'] === 'string');
check('inline error renders inside fo-card without hiding feature switches', errNode.length === 1 && errButtons.length === FEATURE_IDS.length && textOfTree(errNode[0]).includes('HTTP 400'), true);

// Expanding metrics triggers refresh + polling, and cleanup stops polling
mockStates = [sampleState, null, false, false];
stateIdx = 0;
collapseToggle.props.onClick();
stateIdx = 0;
pendingEffects = [];
const expandedTree = Panel({});
const expandEffect = pendingEffects[1];
const stopPoll = expandEffect.fn();
const collapseToggleExpanded = findNodes(expandedTree, (n) => n.type === 'button' && n.props.className === 'fo-collapse-toggle')[0];
const kpisExpanded = findNodes(expandedTree, (n) => n.props && n.props.className === 'fo-kpis');
check('clicking metrics toggle expands KPIs and starts refresh + polling', collapseToggleExpanded?.props['aria-expanded'] === 'true' && kpisExpanded.length === 1 && fetchCalls === 2 && activeIntervals === 1, true);
if (typeof stopPoll === 'function') stopPoll();
check('collapsing/unmounting metrics stops polling interval', activeIntervals === 0, true);
for (const c of cleanups) c();

globalThis.fetch = prevFetch;
globalThis.setInterval = prevSetInterval;
globalThis.clearInterval = prevClearInterval;
if (prevWindowDesc) Object.defineProperty(globalThis, 'window', prevWindowDesc); else delete globalThis.window;
if (prevDocumentDesc) Object.defineProperty(globalThis, 'document', prevDocumentDesc); else delete globalThis.document;
if (prevNavigatorDesc) Object.defineProperty(globalThis, 'navigator', prevNavigatorDesc); else delete globalThis.navigator;
fs.rmSync(TEST_HOME, { recursive: true, force: true });
if (prevDshHome === undefined) delete process.env.DSH_HOME;
else process.env.DSH_HOME = prevDshHome;

console.log('RESULT compress: pass=' + (checks - failed) + ' fail=' + failed);
process.exit(failed === 0 ? 0 : 1);
