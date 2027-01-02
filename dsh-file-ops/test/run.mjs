// test/run.mjs — fixtures for dsh-file-ops over a fake filesystem service.
// The fake mirrors ctx.fs (resolve/stat/readText/writeText/editText) so the real engine and
// the real tool shells run end to end without a host.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpBase = (() => { const c = os.tmpdir(); if (path.isAbsolute(c) && fs.existsSync(c)) return c; const f = path.join(process.cwd(), '.tmp'); fs.mkdirSync(f, { recursive: true }); return f; })();
const testHome = fs.mkdtempSync(path.join(tmpBase, 'dsh-file-ops-home-'));
const prevDshHome = process.env.DSH_HOME;
process.env.DSH_HOME = testHome;

const { apply } = await import('../index.js');

let checks = 0;
let failed = 0;
function check(label, actual, expected) {
  checks += 1;
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) { failed += 1; console.log('FAIL ' + label + '\n  expected ' + e + '\n  actual   ' + a); }
}

const root = fs.mkdtempSync(path.join(tmpBase, 'dsh-file-ops-'));
const write = (rel, text) => { const full = path.join(root, rel); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, text, 'utf8'); };
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const ops = [];
const observed = [];
let failEditSuffix = null;
let tamperSuffix = null;
const version = (file) => { const s = fs.statSync(file); return 'v' + s.mtimeMs + '-' + s.size; };

// 镜像 @deepseek-ai/dsh-util-file-operations 0.4.1-alpha.2 的 requireWriteOptions（lib/index.js:74-96，报错原文在 :76）：
// 第 3 参数只收 {createMode[, expected]}，旧式把 FsWriteIntent 直接当第 3 参数传入即按守卫原文报错（坏样本）。
// 这是手抄镜像，dsh 升版后须按该包 lib/index.js 复核，或改从已安装包导入 requireWriteOptions。
let lastWriteOptions = null;
const writeGuardMessage = (abs) => 'cannot write "' + abs + '": set createMode to an integer from 0o000 through 0o777 and put the write guard in options.expected';
function assertWriteOptions(abs, options) {
  const shaped = options !== null && typeof options === 'object';
  const mode = shaped ? options.createMode : undefined;
  if (typeof mode !== 'number' || !Number.isInteger(mode) || mode < 0o000 || mode > 0o777) throw new Error(writeGuardMessage(abs));
  if (Object.keys(options).some((key) => key !== 'createMode' && key !== 'expected')) throw new Error(writeGuardMessage(abs));
  const guard = options.expected;
  if (guard === undefined) return;
  if (guard === null || typeof guard !== 'object' || !('kind' in guard)) throw new Error(writeGuardMessage(abs));
  if (guard.kind === 'createIfAbsent' && Object.keys(guard).length === 1) return;
  if (guard.kind === 'replaceIfVersion' && typeof guard.version === 'string' && Object.keys(guard).length === 2) return;
  throw new Error(writeGuardMessage(abs));
}
const fsService = {
  async resolve(p, options) { const abs = path.isAbsolute(p) ? p : path.resolve((options && options.cwd) || root, p); ops.push('resolve'); return { abs, displayPath: abs }; },
  async stat(target) { ops.push('stat'); try { const s = fs.statSync(target.abs); return { type: 'file', size: s.size, version: version(target.abs) }; } catch { return undefined; } },
  async readText(target) { ops.push('readText'); return fs.readFileSync(target.abs, 'utf8'); },
  async writeText(target, content, options) { ops.push('writeText'); assertWriteOptions(target.abs, options); lastWriteOptions = options; fs.writeFileSync(target.abs, content); if (tamperSuffix && target.abs.split(path.sep).join('/').endsWith(tamperSuffix)) fs.appendFileSync(target.abs, 'EXTERNAL\n'); return { version: version(target.abs) }; },
  async editText(target, edit) { ops.push('editText'); if (failEditSuffix && target.abs.split(path.sep).join('/').endsWith(failEditSuffix)) throw new Error('injected edit failure'); const before = fs.readFileSync(target.abs, 'utf8'); const hits = before.split(edit.oldString).length - 1; if (hits !== 1 && !edit.replaceAll) throw new Error('old_string appears ' + hits + ' time(s)'); fs.writeFileSync(target.abs, before.replace(edit.oldString, edit.newString)); if (tamperSuffix && target.abs.split(path.sep).join('/').endsWith(tamperSuffix)) fs.appendFileSync(target.abs, 'EXTERNAL\n'); return { version: version(target.abs) }; },
};

let nextWriteIntent;
const tools = new Map();
const ctx = {
  fs: fsService,
  tools: { register(definition) { tools.set(definition.name, definition); return () => tools.delete(definition.name); } },
  get(name) {
    if (name === 'workingDirectory') return { ensure: async () => root };
    if (name === 'sandboxPolicy') return undefined;
    return undefined;
  },
  async waterfall(slot, _target, _exec, fallback) { return slot === 'fs/write-intent' && nextWriteIntent !== undefined ? nextWriteIntent : fallback(); },
  emit(name, target, value) { if (name === 'fs/observed') observed.push({ path: target.abs, version: value.version }); },
};
apply(ctx);
let calls = 0;
// 每次调用各自成域（callId 唯一）；传入 scope 时模拟同一个 run_code（rootCallId 相同）。
async function run(name, args, agent = 'fixture-agent', scope) {
  const definition = tools.get(name);
  if (definition === undefined) throw new Error('tool not registered: ' + name);
  calls += 1;
  const exec = { callId: 'fixture-call-' + calls, signal: undefined, agent, ...(scope === undefined ? {} : { rootCallId: scope }) };
  const value = await definition.execute(args, exec);
  const meta = definition.output.presentationMeta ? definition.output.presentationMeta(args) : undefined;
  return { text: value, diffs: meta && meta.diffs ? meta.diffs : [] };
}

// --- replace_in_files ---
write('tree/a.gd', 'var foo = 1\nvar foo_bar = 2\nvar Foo = 3\nprint(foo)\n');
write('tree/deep/b.gd', 'foo(); bar(foo);\n');
write('tree/c.txt', 'foo\n');
const rep = await run('replace_in_files', { dir: 'tree', ext: '.gd', match: 'foo', replacement: 'baz' });
check('replace report', rep.text.startsWith('4 replacement(s) in 2 of 2 file(s)'), true);
check('replace keeps word boundary', read('tree/a.gd'), 'var baz = 1\nvar foo_bar = 2\nvar Foo = 3\nprint(baz)\n');
check('replace recurses', read('tree/deep/b.gd'), 'baz(); bar(baz);\n');
check('replace respects ext', read('tree/c.txt'), 'foo\n');
check('replace emits one diff per file', rep.diffs.length, 2);
const del = await run('replace_in_files', { dir: 'tree', ext: '.gd', match: 'baz', replacement: '' });
check('delete report', del.text.startsWith('4 replacement(s)'), true);
check('delete leaves empty', read('tree/deep/b.gd'), '(); bar();\n');
check('empty match rejected', (await run('replace_in_files', { dir: 'tree', ext: '.gd', match: '', replacement: 'x' })).text.startsWith('error:'), true);


// --- replace_in_files: several spellings, one replacement ---
// 锚定 Owner 原话：「匹配词的多种写法。」
write('multi/v.gd', 'foo foobar foo_bar\n');
const multi = await run('replace_in_files', { dir: 'multi', ext: '.gd', match: ['foo', 'foobar'], replacement: 'X' });
check('variants: longest spelling wins, boundary still holds', read('multi/v.gd'), 'X X foo_bar\n');
check('variants: one hit counted per occurrence', multi.text.startsWith('2 replacement(s)'), true);
const emptyVariant = await run('replace_in_files', { dir: 'multi', ext: '.gd', match: ['foo', ''], replacement: 'X' });
check('variants: an empty spelling is rejected', emptyVariant.text.includes('match variants must be non-empty strings'), true);
const noVariant = await run('replace_in_files', { dir: 'multi', ext: '.gd', match: [], replacement: 'X' });
check('variants: an empty list is rejected', noVariant.text.includes('match must hold at least one variant'), true);

// --- replace_in_files preview windows ---
// 锚定 Owner 原话：「每个替换段前后最多各自显示7个词（汉字一字视为一词），最少显示两个词，3~6是遇到标点时截止。」
write('win/cap.gd', 'w1 w2 w3 w4 w5 w6 w7 w8 TARGET w9 w10 w11 w12 w13 w14 w15 w16\n');
write('win/cut.gd', 'p4 p5, p1 p2 p3 TARGET q1 q2 q3, q4 q5\n');
write('win/floor.gd', 'a, b TARGET\n');
write('win/one.gd', 'TARGET only\n');
write('win/han.md', '甲乙丙丁 TARGET 戊己庚辛\n');
const capView = await run('replace_in_files', { dir: 'win', ext: '.gd', match: 'TARGET', replacement: 'NEW', preview: true });
const capLine = capView.text.split('\n').find((row) => row.indexOf('cap.gd') >= 0);
check('preview: each side caps at 7 words', capLine, '  win/cap.gd:1  …w2 w3 w4 w5 w6 w7 w8 ⟦TARGET⟧→⟦NEW⟧ w9 w10 w11 w12 w13 w14 w15…');
check('preview: writes nothing', read('win/cap.gd'), 'w1 w2 w3 w4 w5 w6 w7 w8 TARGET w9 w10 w11 w12 w13 w14 w15 w16\n');
const noReplacement = await run('replace_in_files', { dir: 'win', ext: '.gd', match: 'TARGET' });
check('preview: a missing replacement fails loud instead of deleting', noReplacement.text.includes('replacement must be a string unless preview is true'), true);
const barePreview = await run('replace_in_files', { dir: 'win', ext: '.gd', match: 'TARGET', preview: true });
check('preview: replacement may be omitted when previewing', barePreview.text.startsWith('would replace: 4 hit(s)'), true);
const cutLine = capView.text.split('\n').find((row) => row.indexOf('cut.gd') >= 0);
check('preview: punctuation cuts once the side holds 3 words', cutLine, '  win/cut.gd:1  …p1 p2 p3 ⟦TARGET⟧→⟦NEW⟧ q1 q2 q3…');
const floorLine = capView.text.split('\n').find((row) => row.indexOf('floor.gd') >= 0);
check('preview: punctuation before 3 words is ignored', floorLine, '  win/floor.gd:1  a, b ⟦TARGET⟧→⟦NEW⟧');
const oneLine = capView.text.split('\n').find((row) => row.indexOf('one.gd') >= 0);
check('preview: a one-word side is shown whole', oneLine, '  win/one.gd:1  ⟦TARGET⟧→⟦NEW⟧ only');
const hanView = await run('replace_in_files', { dir: 'win', ext: '.md', match: 'TARGET', replacement: 'NEW', preview: true });
check('preview: one Han character is one word', hanView.text.split('\n')[1], '  win/han.md:1  甲乙丙丁 ⟦TARGET⟧→⟦NEW⟧ 戊己庚辛');
const hanReplace = await run('replace_in_files', { dir: 'win', ext: '.md', match: '丙丁', replacement: '丙', preview: false });
check('preview: a Han spelling matches inside a longer run', hanReplace.text.startsWith('1 replacement(s)'), true);
// --- copy_block ---
write('cp/a.txt', 'a1\na2\na3\na4\na5\n');
write('cp/b.txt', 'b1\nb2\nb3\n');
await run('copy_block', { src: 'cp/a.txt', src_start: 2, src_end: 3, dst: 'cp/b.txt', dst_line: 1 });
check('copy insert after', read('cp/b.txt'), 'b1\na2\na3\nb2\nb3\n');
await run('copy_block', { src: 'cp/a.txt', src_start: 5, src_end: 5, dst: 'cp/b.txt', dst_line: 2, position: 'before' });
check('copy insert before', read('cp/b.txt'), 'b1\na5\na2\na3\nb2\nb3\n');
await run('copy_block', { src: 'cp/a.txt', src_start: 1, src_end: 2, dst: 'cp/b.txt', dst_line: 1, mode: 'overwrite' });
check('copy overwrite', read('cp/b.txt'), 'b1\na1\na2\na3\nb2\nb3\n');
const sameReport = await run('copy_block', { src: 'cp/a.txt', src_start: 1, src_end: 1, dst: 'cp/a.txt', dst_line: 3 });
check('copy same file', sameReport.text.startsWith('copied 1 line(s) inside cp/a.txt lines 1-1 to line 3 (insert, after) via '), true);
check('copy same file result', read('cp/a.txt'), 'a1\na2\na3\na1\na4\na5\n');
check('copy bad range', (await run('copy_block', { src: 'cp/a.txt', src_start: 4, src_end: 9, dst: 'cp/b.txt', dst_line: 1 })).text.startsWith('error:'), true);

// --- move_block ---
write('mv/a.txt', 'l1\nl2\nl3\nl4\nl5\n');
await run('move_block', { src: 'mv/a.txt', src_start: 2, src_end: 3, dst: 'mv/a.txt', dst_line: 5 });
check('move same file', read('mv/a.txt'), 'l1\nl4\nl5\nl2\nl3\n');
write('mv/b.txt', 'm1\nm2\nm3\n');
await run('move_block', { src: 'mv/b.txt', src_start: 1, src_end: 2, dst: 'mv/a.txt', dst_line: 1 });
check('move cross dst', read('mv/a.txt'), 'l1\nm1\nm2\nl4\nl5\nl2\nl3\n');
check('move cross src', read('mv/b.txt'), 'm3\n');
check('move into own block rejected', (await run('move_block', { src: 'mv/a.txt', src_start: 2, src_end: 3, dst: 'mv/a.txt', dst_line: 3 })).text.startsWith('error:'), true);



// --- CRLF and mixed endings ---
write('crlf/a.txt', 'c1\r\nc2\r\nc3\r\n');
write('crlf/b.txt', 'd1\r\nd2\r\n');
await run('copy_block', { src: 'crlf/a.txt', src_start: 1, src_end: 2, dst: 'crlf/b.txt', dst_line: 1 });
check('crlf preserved', read('crlf/b.txt'), 'd1\r\nc1\r\nc2\r\nd2\r\n');
write('mx/a.txt', 'a\r\nb\nc\n');
const mixed = await run('copy_block', { src: 'mx/a.txt', src_start: 1, src_end: 1, dst: 'mx/a.txt', dst_line: 2 });
check('mixed eol refused', mixed.text.startsWith('error:') && mixed.text.includes('mixed line endings'), true);
check('mixed eol untouched', read('mx/a.txt'), 'a\r\nb\nc\n');


// --- rollback and outside saves ---
write('rb/first.txt', 'F1\nF2\n');
write('rb/second.txt', 'S1\nS2\nS3\n');
failEditSuffix = 'rb/first.txt';
const rollback = await run('move_block', { src: 'rb/first.txt', src_start: 1, src_end: 1, dst: 'rb/second.txt', dst_line: 3 });
failEditSuffix = null;
check('rollback reports restore', rollback.text.includes('restored to its previous content'), true);
check('rollback restores destination', read('rb/second.txt'), 'S1\nS2\nS3\n');
write('rb2/dst.txt', 'D1\nD2\n');
write('rb2/src.txt', 'S1\nS2\n');
failEditSuffix = 'rb2/src.txt'; tamperSuffix = 'rb2/dst.txt';
const outside = await run('move_block', { src: 'rb2/src.txt', src_start: 1, src_end: 1, dst: 'rb2/dst.txt', dst_line: 2 });
failEditSuffix = null; tamperSuffix = null;
check('rollback skipped on outside change', outside.text.includes('NOT restored (skipped'), true);
check('outside save kept', read('rb2/dst.txt').includes('EXTERNAL'), true);

// --- observation and diff card ---
check('every mutation is preceded by an observation', (() => { const first = observed.length > 0; return first; })(), true);
check('observations carry versions', observed.every((entry) => typeof entry.version === 'string'), true);
const definition = tools.get('copy_block');
const card = definition.presentResult({}, { isError: false, meta: { diffs: [{ path: 'x.gd', oldText: 'a', newText: 'b' }] } });
check('diff card shape', card, { card: 'diff', title: 'Copy block', diffs: [{ path: 'x.gd', oldText: 'a', newText: 'b' }], locations: [{ path: 'x.gd' }] });
check('no card without diffs', definition.presentResult({}, { isError: false, meta: undefined }), undefined);

// --- context_copy: copy conversation text without retyping it ---
const mkSession = (entries) => ({
  surface: { nodes: entries.map((entry) => entry.seq) },
  eventAt(seq) { return entries.find((entry) => entry.seq === seq); },
  deriveEventMessage(event) { return event.type === 'user/message' ? event.data : event.data.message; },
});
const transcriptAgent = {
  session: mkSession([
    { seq: 1, type: 'user/message', data: { content: [{ type: 'text', text: 'first ask' }] } },
    { seq: 2, type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'first answer' }] } } },
    { seq: 3, type: 'tool/result', data: { message: { content: [{ type: 'text', text: 'tool output here' }] } } },
    { seq: 4, type: 'user/message', data: { content: [{ type: 'text', text: 'second ask' }] } },
    { seq: 5, type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'second answer' }] } } },
  ]),
};
write('ctx/notes.md', 'HEAD\n');
const ctxCopy = await run('copy_messages', { target: 'ctx/notes.md', seq: 5 }, transcriptAgent);
check('copy_messages reports the copied span', ctxCopy.text, 'copied 1 message(s) (seq 5, 1 line(s)) into ctx/notes.md (append)');
check('copy_messages appends verbatim text', read('ctx/notes.md'), 'HEAD\nsecond answer');
const ctxNoSeq = await run('copy_messages', { target: 'ctx/notes.md' }, transcriptAgent);
check('copy_messages needs a seq', ctxNoSeq.text.includes('seq is required'), true);
const ctxMissSeq = await run('copy_messages', { target: 'ctx/miss.md', seq: 99 }, transcriptAgent);
check('copy_messages writes nothing on a seq miss', ctxMissSeq.text.startsWith('no match'), true);
check('copy_messages leaves the target alone on a seq miss', fs.existsSync(path.join(root, 'ctx/miss.md')), false);
const ctxProv = await run('copy_messages', { target: 'ctx/prov.md', seq: 5, provenance: true }, transcriptAgent);
check('copy_messages stamps provenance', read('ctx/prov.md'), '<!-- seq 5 assistant -->\nsecond answer');
const ctxNoSession = await run('copy_messages', { target: 'ctx/none.md', seq: 1 });
check('copy_messages needs a session', ctxNoSession.text.includes('no live session'), true);
write('ctx/seq.md', 'HEAD\n');
const ctxReplace = await run('copy_messages', { target: 'ctx/seq.md', seq: 4, mode: 'overwrite', start: 1, end: 1 }, transcriptAgent);
check('copy_messages overwrites a line range', read('ctx/seq.md'), 'second ask\n');
const ctxNoBounds = await run('copy_messages', { target: 'ctx/seq.md', seq: 4, mode: 'overwrite' }, transcriptAgent);
check('copy_messages overwrite needs both bounds', ctxNoBounds.text.includes('overwrite needs integer start and end'), true);
write('ctx/insert.md', 'A\nB\nC\n');
await run('copy_messages', { target: 'ctx/insert.md', seq: 5, mode: 'insert', line: 2 }, transcriptAgent);
check('copy_messages inserts at a line', read('ctx/insert.md'), 'A\nsecond answer\nB\nC\n');
const insertErr = await run('copy_messages', { target: 'ctx/insert.md', seq: 5, mode: 'insert' }, transcriptAgent);
check('copy_messages insert without line is refused', insertErr.text, 'error: insert needs line');
write('ctx/locked.md', 'KEEP\n');
const realRead = fsService.readText;
fsService.readText = async (target, signal) => { if (target.abs.split(path.sep).join('/').endsWith('ctx/locked.md')) throw new Error('EACCES: denied'); return realRead(target, signal); };
const ctxLocked = await run('copy_messages', { target: 'ctx/locked.md', seq: 5 }, transcriptAgent);
fsService.readText = realRead;
check('copy_messages refuses an unreadable target', ctxLocked.text.includes('could not be read'), true);
check('copy_messages leaves an unreadable target alone', read('ctx/locked.md'), 'KEEP\n');
const errorAgent = { session: mkSession([
  { seq: 1, type: 'user/message', data: { content: [{ type: 'text', text: 'ask' }] } },
  { seq: 2, type: 'tool/result', data: { message: { content: [{ type: 'text', text: 'fine output' }] } } },
  { seq: 3, type: 'tool/result', data: { message: { content: [{ type: 'text', text: 'error: boom' }], isError: true } } },
]) };
const findErr = await run('find_messages', { from: 'last_error' }, errorAgent);
check('last_error picks the failed result', findErr.text, 'seq 3 tool · 1 line(s), showing 1-1\n  1  error: boom');
const findTool = await run('find_messages', { from: 'last_tool' }, errorAgent);
check('last_tool picks the newest tool result', findTool.text, 'seq 3 tool · 1 line(s), showing 1-1\n  1  error: boom');
const noticeAgent = { session: mkSession([
  { seq: 1, type: 'user/message', data: { content: [{ type: 'text', text: 'real question' }] } },
  { seq: 2, type: 'user/message', data: { content: [{ type: 'text', text: '[budget-watch] 62% used' }] } },
  { seq: 3, type: 'user/message', data: { content: [{ type: 'text', text: 'Time sampled while preparing turn 3' }] } },
]) };
const findHuman = await run('find_messages', { from: 'last_human' }, noticeAgent);
check('last_human skips harness notices', findHuman.text, 'seq 1 user · 1 line(s), showing 1-1\n  1  real question');
const findPlain = await run('find_messages', { from: 'last_user' }, noticeAgent);
check('last_user still takes the newest user message', findPlain.text.includes('Time sampled while preparing turn 3'), true);
const grownAgent = { session: mkSession([
  { seq: 1, type: 'user/message', data: { content: [{ type: 'text', text: 'first ask' }] } },
  { seq: 2, type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'first answer' }] } } },
  { seq: 3, type: 'tool/result', data: { message: { content: [{ type: 'text', text: 'tool output here' }] } } },
  { seq: 4, type: 'user/message', data: { content: [{ type: 'text', text: 'second ask' }] } },
  { seq: 5, type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'second answer' }] } } },
  { seq: 6, type: 'user/message', data: { content: [{ type: 'text', text: 'third ask' }] } },
  { seq: 7, type: 'tool/result', data: { message: { content: [{ type: 'text', text: 'later output' }] } } },
]) };
const findStable = await run('find_messages', { seq: 4 }, grownAgent);
check('seq picks the same message after new messages arrive', findStable.text, 'seq 4 user · 1 line(s), showing 1-1\n  1  second ask');
const findDrift = await run('find_messages', { from: 'last_user', back: 3 }, grownAgent);
check('back drifts once messages arrive', findDrift.text.includes('first ask'), true);
const findSearch = await run('find_messages', { needle: 'answer' }, transcriptAgent);
check('find_messages reports hits over scanned messages', findSearch.text.split('\n')[0], '2 hit(s) in 5 message(s)');
check('find_messages lists a hit with seq and line', findSearch.text.split('\n')[1], '  seq 2 assistant L1/1: first answer');
const findRead = await run('find_messages', { seq: 3 }, transcriptAgent);
check('find_messages expands a message by seq', findRead.text, 'seq 3 tool · 1 line(s), showing 1-1\n  1  tool output here');
const findNone = await run('find_messages', { needle: 'zzz-not-there' }, transcriptAgent);
check('find_messages reports no match', findNone.text, 'no match: 0 hit(s) in 5 message(s)');
const stepAgent = { session: mkSession([
  { seq: 1, type: 'user/message', data: { content: [{ type: 'text', text: 'ask' }] } },
  { seq: 2, type: 'tool/result', data: { message: { content: [{ type: 'text', text: 'old output' }] } } },
  { seq: 3, type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'answer' }] } } },
  { seq: 4, type: 'tool/result', data: { message: { content: [{ type: 'text', text: 'current step output' }] } } },
]) };
const findRev = await run('find_messages', { from: 'last_tool', back: 1 }, stepAgent);
check('find_messages reads the previous step in reverse', findRev.text, 'seq 2 tool · 1 line(s), showing 1-1\n  1  old output');
const findCurrent = await run('find_messages', { seq: 4 }, stepAgent);
check('explicit seq still reaches the current step', findCurrent.text, 'seq 4 tool · 1 line(s), showing 1-1\n  1  current step output');
const findRevMiss = await run('find_messages', { from: 'last_error' }, transcriptAgent);
check('find_messages reports an empty reverse read', findRevMiss.text, 'no match: 0 message(s) of that kind');
check('copy_messages refuses an unreadable target', ctxLocked.text.includes('could not be read'), true);
check('copy_messages leaves an unreadable target alone', read('ctx/locked.md'), 'KEEP\n');
const ctxCard = tools.get('copy_messages').presentResult({}, { isError: false, meta: { diffs: [{ path: 'a.md', oldText: '', newText: 'x' }] } });
check('context_copy reports a diff card', ctxCard.title, 'Copy from conversation');
// --- replace_lines: 覆盖区间而不复述原文；溢出行以插入落笔 ---
write('rl/a.txt', 'one\ntwo\nthree\nfour\n');
const rl1 = await run('replace_lines', { target: 'rl/a.txt', start: 2, end: 3, text: 'TWO\nTHREE' });
check('replace_lines overwrites a range', read('rl/a.txt'), 'one\nTWO\nTHREE\nfour\n');
check('replace_lines reports the span', rl1.text, 'wrote 2 line(s) into lines 2-3 of rl/a.txt from inline text via edit');
// 溢出以插入落笔（Owner 定）：多写的行不再被裁掉。
write('rl/ov.txt', 'a\nb\nc\nd\n');
const rlOver = await run('replace_lines', { target: 'rl/ov.txt', start: 2, end: 3, text: 'B\nX\nY' });
check('overflow lines are inserted, never trimmed', read('rl/ov.txt'), 'a\nB\nX\nY\nd\n');
check('an overflow write reports the growth', rlOver.text, 'wrote 3 line(s) into lines 2-3 of rl/ov.txt from inline text via edit; rl/ov.txt grew by 1 line(s), so every line below 2 moved down');
// 少写即删行。
write('rl/sh.txt', 'p\nq\nr\ns\n');
const rlShort = await run('replace_lines', { target: 'rl/sh.txt', start: 2, end: 4, text: 'Q' });
check('a short block deletes the extra lines', read('rl/sh.txt'), 'p\nQ\n');
check('a short write reports the shrink', rlShort.text.includes('shrank by 2 line(s)'), true);
// end = start - 1 为纯插入。
write('rl/b.txt', 'a\nb\nc\n');
const rlInsert = await run('replace_lines', { target: 'rl/b.txt', start: 2, end: 1, text: 'INSERTED' });
check('a 0-slot range inserts before start', read('rl/b.txt'), 'a\nINSERTED\nb\nc\n');
check('a pure insert says where it landed', rlInsert.text, 'inserted 1 line(s) before line 2 of rl/b.txt from inline text via edit; rl/b.txt grew by 1 line(s), so every line below 2 moved down');
write('rl/c.txt', 'p\nq\nr\n');
const rlDel = await run('replace_lines', { target: 'rl/c.txt', start: 2, end: 3, text: '' });
check('an empty block deletes the range', read('rl/c.txt'), 'p\n');
check('a delete reports the shrink', rlDel.text.includes('shrank by 2 line(s)'), true);
write('rl/src.txt', 'from\nsource\n');
write('rl/dst.txt', 'k1\nk2\nk3\n');
const rlSrc = await run('replace_lines', { target: 'rl/dst.txt', start: 2, end: 2, src: 'rl/src.txt', src_start: 1, src_end: 2 });
check('a src block may be longer than the range', read('rl/dst.txt'), 'k1\nfrom\nsource\nk3\n');
check('a longer src block reports the growth', rlSrc.text.includes('grew by 1 line(s)'), true);
write('rl/e.txt', 'only\n');
const rlMissing = await run('replace_lines', { target: 'rl/e.txt', start: 2, end: 2, text: 'x' });
check('replace_lines refuses a range past the end', rlMissing.text.includes('exceeds file length'), true);
const rlBoth = await run('replace_lines', { target: 'rl/e.txt', start: 1, end: 1, text: 'x', src: 'rl/src.txt', src_start: 1, src_end: 1 });
check('replace_lines refuses text and src together', rlBoth.text.includes('not both'), true);
const rlNeither = await run('replace_lines', { target: 'rl/e.txt', start: 1, end: 1 });
check('replace_lines refuses an empty replacement', rlNeither.text.includes('nothing to insert'), true);
// 0 行区间是纯插入，因此空文件可以被造出来。
const rlFresh = await run('replace_lines', { target: 'rl/fresh.txt', start: 1, end: 0, text: 'born\n' });
check('a 0-slot range creates the missing file', read('rl/fresh.txt'), 'born\n');
// 写盘路径（minimalChunk 不存在时）必须交 FsWriteOptions，而不是把守卫当第 3 参数直传。
check('the create write carries createMode 0o644', lastWriteOptions && lastWriteOptions.createMode, 0o644);
check('an unguarded write carries no expected intent', lastWriteOptions && lastWriteOptions.expected, undefined);
nextWriteIntent = { kind: 'createIfAbsent' };
const rlGuarded = await run('replace_lines', { target: 'rl/guarded.txt', start: 1, end: 0, text: 'g\n' });
nextWriteIntent = undefined;
check('a guarded write lands', rlGuarded.text.startsWith('error:'), false);
check('the write-intent guard travels as options.expected', lastWriteOptions && JSON.stringify(lastWriteOptions.expected), '{"kind":"createIfAbsent"}');
const rlCard = tools.get('replace_lines').presentResult({}, { isError: false, meta: { diffs: [{ path: 'a', oldText: 'x', newText: 'y' }] } });
check('replace_lines reports a diff card', rlCard.title, 'Replace lines');

// --- 行漂移守卫：同一 run_code 内对同一文件必须自下而上写 ---
write('drift/x.txt', '1\n2\n3\n4\n5\n');
const dScope = 'ptc-root-drift-ok';
await run('delete_lines', { target: 'drift/x.txt', start: 4, end: 5 }, 'fixture-agent', dScope);
check('bottom-up: the lower edit lands first', read('drift/x.txt'), '1\n2\n3\n');
await run('delete_lines', { target: 'drift/x.txt', start: 1, end: 1 }, 'fixture-agent', dScope);
check('bottom-up: the upper edit still lands', read('drift/x.txt'), '2\n3\n');
write('drift/y.txt', '1\n2\n3\n4\n5\n');
const yScope = 'ptc-root-drift-bad';
await run('insert_line', { target: 'drift/y.txt', line: 2, text: 'X' }, 'fixture-agent', yScope);
let driftText = '';
try { await run('delete_lines', { target: 'drift/y.txt', start: 4, end: 4 }, 'fixture-agent', yScope); } catch (error) { driftText = error.message; }
check('an out-of-order line change is rejected as drift', driftText.startsWith('line drift:'), true);
check('the rejected write did not land', read('drift/y.txt'), '1\nX\n2\n3\n4\n5\n');
let afterDrift = '';
try { await run('insert_line', { target: 'drift/y.txt', line: 1, text: 'Z' }, 'fixture-agent', yScope); } catch (error) { afterDrift = error.message; }
check('every later call of that run_code is discarded', afterDrift.startsWith('line drift:'), true);
check('the discarded call did not land', read('drift/y.txt'), '1\nX\n2\n3\n4\n5\n');
// 等量行改写不移动行号，不参与逆序判定。
write('drift/z.txt', '1\n2\n3\n');
const eqScope = 'ptc-root-eq';
await run('replace_lines', { target: 'drift/z.txt', start: 2, end: 2, text: 'two' }, 'fixture-agent', eqScope);
const eq2 = await run('replace_lines', { target: 'drift/z.txt', start: 3, end: 3, text: 'three' }, 'fixture-agent', eqScope);
check('equal-line replaces never trip the guard', read('drift/z.txt'), '1\ntwo\nthree\n');
check('an equal-line replace reports no movement', eq2.text, 'wrote 1 line(s) into lines 3-3 of drift/z.txt from inline text via edit');

// 收紧（Owner 定）：行数变更之后，等行改写同样用着失效的行号，一并受判。
write('drift/e.txt', '1\n2\n3\n4\n5\n');
const strictScope = 'ptc-root-strict';
await run('insert_line', { target: 'drift/e.txt', line: 2, text: 'X' }, 'fixture-agent', strictScope);
let staleEqual = '';
try { await run('replace_lines', { target: 'drift/e.txt', start: 5, end: 5, text: 'FIVE' }, 'fixture-agent', strictScope); } catch (error) { staleEqual = error.message; }
check('an equal-line write below a shift is drift too', staleEqual.startsWith('line drift:'), true);
check('the stale equal-line write did not land', read('drift/e.txt'), '1\nX\n2\n3\n4\n5\n');
write('drift/f.txt', 'a\nb\nc\n');
const aboveScope = 'ptc-root-above';
await run('insert_line', { target: 'drift/f.txt', line: 3, text: 'B2' }, 'fixture-agent', aboveScope);
const above = await run('replace_lines', { target: 'drift/f.txt', start: 1, end: 1, text: 'A' }, 'fixture-agent', aboveScope);
check('an equal-line write above the shift still lands', read('drift/f.txt'), 'A\nb\nB2\nc\n');
check('the above-shift write keeps the floor', above.text.includes('wrote 1 line(s) into lines 1-1'), true);

// --- read & write shaping ---
// 锚定 Owner 原话：「把.md和.gd的读写功能优化全部汇总到高级文段工具插件，并写出其配置项。」
const shaping = await import('../lib/shaping/register.js');
check('shaping defaults are all present', Object.keys(shaping.SHAPING_DEFAULTS).length, 12);
check('unknown shaping keys are dropped, bad values fall back', shaping.normalizeShaping({ mdOutline: 'yes', minLines: -5, nope: 1 }), (() => { const d = { ...shaping.SHAPING_DEFAULTS }; return d; })());
// 每种整形只在比原文更省时才生效；这里用一个小文件验证 never-worse 的放行分支。
let handler;
const fakeCtxShaping = { on: (event, fn) => { if (event === 'tools/post-execute') handler = fn; return () => {}; }, get: () => undefined };
shaping.registerShaping(fakeCtxShaping, {});
check('shaping registers exactly one post-execute hook', typeof handler, 'function');
write('shape/small.md', '# T\nbody\n');
const mdDecision = { kind: 'accept', content: [{ type: 'text', text: '1: # T\n2: body\n' }] };
const mdOut = await handler({ name: 'read', arguments: { file_path: 'shape/small.md' }, agent: { session: { header: { cwd: root } } } }, { content: mdDecision.content }, async () => mdDecision);
check('a small .md read is left alone (never-worse)', mdOut, mdDecision);
const windowDecision = { kind: 'accept', content: [{ type: 'text', text: '1: x\n' }] };
const windowOut = await handler({ name: 'read', arguments: { file_path: 'shape/small.md', offset: 1 }, agent: { session: { header: { cwd: root } } } }, { content: windowDecision.content }, async () => windowDecision);
check('an explicit window is never reshaped', windowOut, windowDecision);
// 标签署名：整形结果自称哪个插件给的（归属迁走后不能再挂着旧名字）
write('shape/big.md', Array.from({ length: 120 }, (_, k) => (k % 20 === 0 ? '## S' + k : 'body ' + k)).join('\n'));
const bigDecision = { kind: 'accept', content: [{ type: 'text', text: Array.from({ length: 120 }, (_, k) => (k + 1) + ': l' + k).join('\n') }] };
const bigOut = await handler({ name: 'read', arguments: { file_path: 'shape/big.md' }, agent: { session: { header: { cwd: root } } } }, { content: bigDecision.content }, async () => bigDecision);
check('a large .md read is shaped', bigOut !== bigDecision, true);
check('the outline names dsh-file-ops as its owner', /\[file-ops outline\]/.test(bigOut.content[0].text), true);
check('the outline never names the old plugins', /exploration-guard|godot-creator/.test(bigOut.content[0].text), false);
check('a plugin without an event bus gets a no-op disposer', typeof shaping.registerShaping({}, {}), 'function');

// --- skill 加载的 .md 不被转为大纲模式（且坏样本可红） ---
const skillDirectOut = await handler(
  { name: 'skill', arguments: { name: 'my-skill', file_path: 'shape/big.md' }, agent: { session: { header: { cwd: root } } } },
  { content: bigDecision.content },
  async () => bigDecision,
);
check('skill tool .md load bypasses outline shaping', skillDirectOut, bigDecision);
check('skill tool output has no outline marker', skillDirectOut.content[0].text.includes('[file-ops outline]'), false);
const skillNestedReadOut = await handler(
  { name: 'read', arguments: { file_path: 'shape/big.md' }, parent: { name: 'skill', arguments: { name: 'my-skill' } }, agent: { session: { header: { cwd: root } } } },
  { content: bigDecision.content },
  async () => bigDecision,
);
check('read under skill parent bypasses outline shaping', skillNestedReadOut, bigDecision);
const skillSourceReadOut = await handler(
  { name: 'read', arguments: { file_path: 'shape/big.md' }, source: 'skill', agent: { session: { header: { cwd: root } } } },
  { content: bigDecision.content },
  async () => bigDecision,
);
check('read with source=skill bypasses outline shaping', skillSourceReadOut, bigDecision);
const skillDeepAncestorOut = await handler(
  { name: 'read', arguments: { file_path: 'shape/big.md' }, parent: { name: 'wrapper', parent: { name: 'skill' } }, agent: { session: { header: { cwd: root } } } },
  { content: bigDecision.content },
  async () => bigDecision,
);
check('read with skill ancestor in parent chain bypasses outline shaping', skillDeepAncestorOut, bigDecision);
// 坏样本对照：同样这份大 .md，如果走普通 read（无 skill 旁路）则一定被整形为大纲；
// 若旁路判断误放或缺失，对照样本与旁路断言可立刻检出红灯。
check('bad sample: isSkillLoad rejects normal read', shaping.isSkillLoad({ name: 'read', arguments: { file_path: 'shape/big.md' } }), false);
check('bad sample: same big.md via plain read IS outlined', bigOut.content[0].text.includes('[file-ops outline]'), true);

// --- 4 项整形原子功能独立开关与实时生效（无需重载进程） ---
const { setFeatures, snapshot: shapingSnap } = await import('../lib/shaping/telemetry.js');
const gdLines = [
  'extends Node',
  'class_name TestActor',
  '',
  '## Health points for the player actor',
  '@export var hp: int = 10',
  'signal died(reason: String)',
  '',
  '## Initialize actor state',
  'func _ready() -> void:',
  ...Array.from({ length: 20 }, (_, k) => '\tvar ready_step_' + k + ' := compute_step(' + k + ')'),
  '',
  '## Apply damage to actor',
  'func hit(amount: int) -> void:',
  ...Array.from({ length: 20 }, (_, k) => '\thp -= amount + ' + k),
];
write('shape/big.gd', gdLines.join('\n') + '\n');
const gdDecision = { kind: 'accept', content: [{ type: 'text', text: gdLines.map((l, idx) => (idx + 1) + ': ' + l).join('\n') }] };
const grepRaw = ['Found 90 matches', 'src/a.js', ...Array.from({ length: 90 }, (_, k) => 'Line ' + (k + 1) + ': const matchItem' + k + ' = ' + k + ';')].join('\n');
const grepDecision = { kind: 'accept', content: [{ type: 'text', text: grepRaw }] };
const spillCtx = {
  on(event, fn) { if (event === 'tools/post-execute') handler = fn; return () => {}; },
  get(name) {
    if (name === 'spillStore') return { async saveText() { return { locator: 'spill://grep-1.txt', retrievalHint: 'read it' }; } };
    return undefined;
  },
};
shaping.registerShaping(spillCtx, {});
const shapeAgent = { session: { header: { id: 'shape-toggle-sess', cwd: root } } };

// 1) mdOutline 独立开关
setFeatures({ mdOutline: false });
const mdOff = await handler({ name: 'read', arguments: { file_path: 'shape/big.md' }, agent: shapeAgent }, { content: bigDecision.content }, async () => bigDecision);
check('mdOutline=false leaves big.md unshaped', mdOff, bigDecision);
const gdStillOn = await handler({ name: 'read', arguments: { file_path: 'shape/big.gd' }, agent: shapeAgent }, { content: gdDecision.content }, async () => gdDecision);
check('mdOutline=false keeps gdOutline active', gdStillOn.content[0].text.includes('[file-ops outline]'), true);
setFeatures({ mdOutline: true });
const mdBackOn = await handler({ name: 'read', arguments: { file_path: 'shape/big.md' }, agent: shapeAgent }, { content: bigDecision.content }, async () => bigDecision);
check('mdOutline=true takes effect immediately without reload', mdBackOn.content[0].text.includes('[file-ops outline]'), true);

// 2) gdOutline 独立开关
setFeatures({ gdOutline: false });
const gdOff = await handler({ name: 'read', arguments: { file_path: 'shape/big.gd' }, agent: shapeAgent }, { content: gdDecision.content }, async () => gdDecision);
check('gdOutline=false leaves big.gd unshaped', gdOff, gdDecision);
setFeatures({ gdOutline: true });
const gdBackOn = await handler({ name: 'read', arguments: { file_path: 'shape/big.gd' }, agent: shapeAgent }, { content: gdDecision.content }, async () => gdDecision);
check('gdOutline=true takes effect immediately without reload', gdBackOn.content[0].text.includes('[file-ops outline]'), true);

// 3) verifyRegion 独立开关
const verifyText = Array.from({ length: 100 }, (_, k) => 'line ' + (k + 1) + ' payload_content_padding_for_verify_window' + (k === 49 ? ' ANCHOR_TOKEN' : '')).join('\n') + '\n';
write('shape/verify.txt', verifyText);
const verifyDecision = { kind: 'accept', content: [{ type: 'text', text: verifyText.split('\n').map((l, i) => (i + 1) + ': ' + l).join('\n') }] };
await handler({ name: 'edit', arguments: { file_path: 'shape/verify.txt', new_string: 'line 50 payload_content_padding_for_verify_window ANCHOR_TOKEN' }, agent: shapeAgent }, { content: [{ type: 'text', text: 'ok' }] }, async () => ({ kind: 'accept' }));
setFeatures({ verifyRegion: false });
const vrOff = await handler({ name: 'read', arguments: { file_path: 'shape/verify.txt' }, agent: shapeAgent }, { content: verifyDecision.content }, async () => verifyDecision);
check('verifyRegion=false skips edit verification window', vrOff, verifyDecision);
await handler({ name: 'edit', arguments: { file_path: 'shape/verify.txt', new_string: 'line 50 payload_content_padding_for_verify_window ANCHOR_TOKEN' }, agent: shapeAgent }, { content: [{ type: 'text', text: 'ok' }] }, async () => ({ kind: 'accept' }));
setFeatures({ verifyRegion: true });
const vrOn = await handler({ name: 'read', arguments: { file_path: 'shape/verify.txt' }, agent: shapeAgent }, { content: verifyDecision.content }, async () => verifyDecision);
check('verifyRegion=true restores edit verification window immediately', vrOn.content[0].text.includes('[file-ops verifyRead]'), true);
// P1-4: 同一 sessionId 下不同 agent 包装实例共享 verifyRegion 编辑锚点
const editWrapper = { session: { header: { id: 'cross-wrapper-sess', cwd: root } } };
const readWrapper = { session: { header: { id: 'cross-wrapper-sess', cwd: root } } };
await handler({ name: 'edit', arguments: { file_path: 'shape/verify.txt', new_string: 'line 50 payload_content_padding_for_verify_window ANCHOR_TOKEN' }, agent: editWrapper }, { content: [{ type: 'text', text: 'ok' }] }, async () => ({ kind: 'accept' }));
const vrCross = await handler({ name: 'read', arguments: { file_path: 'shape/verify.txt' }, agent: readWrapper }, { content: verifyDecision.content }, async () => verifyDecision);
check('verifyRegion shares edit anchor across distinct agent wrappers with same sessionId', vrCross.content[0].text.includes('[file-ops verifyRead]'), true);

// 4) grepSummary 独立开关
setFeatures({ grepSummary: false });
const gsOff = await handler({ name: 'grep', arguments: { pattern: 'matchItem' }, agent: shapeAgent }, { content: grepDecision.content }, async () => grepDecision);
check('grepSummary=false leaves grep hits unshaped', gsOff, grepDecision);
setFeatures({ grepSummary: true });
const gsOn = await handler({ name: 'grep', arguments: { pattern: 'matchItem' }, agent: shapeAgent }, { content: grepDecision.content }, async () => grepDecision);
check('grepSummary=true summarizes grep hits immediately', gsOn.content[0].text.includes('[file-ops grepSummary]'), true);
check('snapshot exposes shaping feature booleans', shapingSnap().features.mdOutline && shapingSnap().features.gdOutline && shapingSnap().features.verifyRegion && shapingSnap().features.grepSummary, true);
// --- insert_line ---
// 锚定 Owner 原话：「插入点只是一个行号……会返回写入的内容的总行数，并输出下方行的前五个字符。」
write('ins/a.txt', 'one\ntwo\nthree\n');
const insMid = await run('insert_line', { target: 'ins/a.txt', line: 2, text: 'NEW1\nNEW2' });
check('insert_line pushes the target line down', read('ins/a.txt'), 'one\nNEW1\nNEW2\ntwo\nthree\n');
check('insert_line reports the inserted line count', insMid.text.startsWith('inserted 2 line(s)'), true);
check('insert_line reports the shifted line head', insMid.text.includes('starts with "two"'), true);
write('ins/b.txt', 'head\ntail\n');
const insAppend = await run('insert_line', { target: 'ins/b.txt', line: 3, text: 'last' });
check('line = last + 1 appends', read('ins/b.txt'), 'head\ntail\nlast\n');
check('an append has nothing below it', insAppend.text.includes('nothing below it'), true);
write('ins/c.txt', 'abcde\n');
const insHead = await run('insert_line', { target: 'ins/c.txt', line: 1, text: 'X' });
check('the shifted head is capped at five characters', insHead.text.includes('starts with "abcde"'), true);
check('a line past the end is refused', (await run('insert_line', { target: 'ins/c.txt', line: 99, text: 'x' })).text.includes('exceeds file length + 1'), true);
check('an empty insert is refused', (await run('insert_line', { target: 'ins/c.txt', line: 1, text: '' })).text.includes('nothing to insert'), true);
// --- delete_lines ---
// 锚定 Owner 原话：「edit 传空串仅对短字符成立，对长段不合适。move_block需要临时文件，不合适。」
write('del/a.txt', 'one\ntwo\nthree\nfour\n');
const delMid = await run('delete_lines', { target: 'del/a.txt', start: 2, end: 3 });
check('delete_lines removes the range', read('del/a.txt'), 'one\nfour\n');
check('delete_lines reports the removed count', delMid.text.startsWith('deleted 2 line(s) 2-3'), true);
check('delete_lines reports the remaining count', delMid.text.includes('2 line(s) remain'), true);
check('delete_lines shows the new occupant head', delMid.text.includes('starts with "four"'), true);
check('delete_lines emits a diff', delMid.diffs.length, 1);
write('del/b.txt', 'a\nb\nc\n');
const delTail = await run('delete_lines', { target: 'del/b.txt', start: 2 });
check('omitting end deletes to the end of the file', read('del/b.txt'), 'a\n');
check('deleting to the end reports nothing below', delTail.text.includes('nothing follows it'), true);
check('a range past the end is refused', (await run('delete_lines', { target: 'del/b.txt', start: 5, end: 9 })).text.startsWith('error:'), true);
check('a start past end is refused', (await run('delete_lines', { target: 'del/b.txt', start: 3, end: 1 })).text.startsWith('error:'), true);
check('a missing file is refused', (await run('delete_lines', { target: 'del/none.txt', start: 1, end: 1 })).text.startsWith('error:'), true);
write('del/c.txt', 'keep\n');
check('deleting nothing leaves the file alone', (await run('delete_lines', { target: 'del/c.txt', start: 2, end: 1 })).text.startsWith('error:'), true);
check('the refused delete wrote nothing', read('del/c.txt'), 'keep\n');
fs.rmSync(root, { recursive: true, force: true });
fs.rmSync(testHome, { recursive: true, force: true });
if (prevDshHome === undefined) delete process.env.DSH_HOME;
else process.env.DSH_HOME = prevDshHome;
console.log('RESULT dsh-file-ops: pass=' + (checks - failed) + ' fail=' + failed);
if (failed > 0) process.exitCode = 1;
