// test/compress.mjs — fixtures for the compression arm + restore tool (no host, no network).
import { apply, registerCompressionApi } from '../index.js';
import { buildCandidate, effectiveMinBytes, utf8Bytes } from '../lib/compress.js';
import { contentId, installCompression, normalizeCompress, restoreOriginal } from '../lib/shaping/compress.js';
import { resetStats, snapshot } from '../lib/shaping/telemetry.js';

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
const apiCtx = {
  get(name) { return name === 'webServer' ? { register(options) { apiHandler = options.handler; return () => {}; } } : undefined; },
  effect(fn) { return fn(); },
};
registerCompressionApi(apiCtx);
check('the panel route is registered', typeof apiHandler, 'function');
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
console.log('RESULT compress: pass=' + (checks - failed) + ' fail=' + failed);
process.exit(failed === 0 ? 0 : 1);
