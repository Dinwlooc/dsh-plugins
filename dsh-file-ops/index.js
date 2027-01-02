// index.js — eleven model-facing file tools over one file or a whole tree.
//
// Writes go through ctx.fs (the mounted backend: atomic, sandbox-guarded, version-checked) and the
// tool presents a diff card itself, the same contract @deepseek-ai/dsh-tool-fs uses:
//   presentResult -> { card: 'diff', title, diffs: [{ path, oldText, newText }], locations }.
// Observation is kept honest: each file is observed through ctx.fs before it is mutated, and the
// resulting version is recorded on fs/observed so later edits by any tool see a fresh version.
import path from 'node:path';
import { createEngine, minimalChunk, relative, resolvePath } from './lib/engine.js';
import { formatBlocks, readMessage, searchMessages, selectMessages, splice } from './lib/transcript.js';
import { installCompression, restoreOriginal } from './lib/shaping/compress.js';
import { FEATURE_IDS, FEATURES, FEATURE_SOURCES, resetStats, setFeatures, snapshot } from './lib/shaping/telemetry.js';
import { mergePersistedFeatures, readPersistedFeatures } from './lib/shaping/config-store.js';
import { registerShaping } from './lib/shaping/register.js';
import { createDriftGuard } from './lib/drift.js';

export const name = 'dsh-file-ops';
export const inject = ['tools', 'fs', 'workingDirectory'];

// 新建文件的 POSIX 权限位（共享工作区文件按 dsh 升级指南取 0o644）。
const FILE_CREATE_MODE = 0o644;
const LIST_LIMIT = 20;
const PREVIEW_LIMIT = 40;
const DRY_LIMIT = 10;

const OUTPUT = {
  schema: { type: 'string' },
  render: (_args, value) => [{ type: 'text', text: String(value) }],
  presentationMeta: (args) => {
    const key = keyOf(args);
    const diffs = DIFFS.get(key);
    DIFFS.delete(key);
    return diffs && diffs.length > 0 ? { diffs } : {};
  },
};

// Diff hunks are for the card only: they never travel in the model-facing result.
const DIFFS = new Map();
const DIFF_LIMIT = 64;

function keyOf(args) {
  try { return JSON.stringify(args); } catch { return ''; }
}

function diffCard(title) {
  return (_args, result) => {
    if (!result || result.isError) return undefined;
    const diffs = result.meta && Array.isArray(result.meta.diffs) ? result.meta.diffs : undefined;
    if (diffs === undefined || diffs.length === 0) return undefined;
    return { card: 'diff', title, diffs, locations: diffs.map((entry) => ({ path: entry.path })) };
  };
}

async function workspaceRoot(ctx, exec) {
  try {
    const dirs = ctx.get && ctx.get('workingDirectory');
    if (dirs && typeof dirs.ensure === 'function' && exec.agent !== undefined) {
      const found = await dirs.ensure(exec.agent, exec.signal);
      const p = typeof found === 'string' ? found : (found && (found.path || found.directory || found.root || found.cwd));
      if (typeof p === 'string' && p.length > 0) return p;
    }
  } catch { /* fall through */ }
  try {
    const dirs = ctx.get && ctx.get('workingDirectory');
    if (dirs && typeof dirs.ensure === 'function') {
      const found = await dirs.ensure(undefined, exec.signal);
      const p = typeof found === 'string' ? found : (found && (found.path || found.directory || found.root || found.cwd));
      if (typeof p === 'string' && p.length > 0) return p;
    }
  } catch { /* fall through */ }
  return process.cwd();
}

/** Build the engine host over ctx.fs for one tool call; collects diff hunks as a side effect. */
function fsHost(ctx, exec, root) {
  const diffs = [];
  let policy;
  try {
    const provider = ctx.get && ctx.get('sandboxPolicy');
    if (provider && exec.agent !== undefined) policy = provider.resolve({ session: exec.agent.session });
  } catch { policy = undefined; }

  const resolveOptions = async () => ({ cwd: root, signal: exec.signal });
  const observe = async (abs) => {
    const target = await ctx.fs.resolve(abs, await resolveOptions());
    const info = await ctx.fs.stat(target, exec.signal);
    if (info === undefined) return { target, version: undefined, text: undefined };
    const text = await ctx.fs.readText(target, exec.signal);
    return { target, version: info.version, text };
  };
  const markObserved = (target, version) => {
    if (version !== undefined) ctx.emit('fs/observed', target, { kind: 'present', version }, exec);
  };

  return {
    root: () => root,
    read: async (abs) => {
      const seen = await observe(abs);
      if (seen.text === undefined) throw new Error('not found: ' + abs);
      markObserved(seen.target, seen.version);
      return { text: seen.text, version: seen.version };
    },
    write: async (abs, content) => {
      const seen = await observe(abs).catch(() => undefined);
      const target = seen ? seen.target : await ctx.fs.resolve(abs, await resolveOptions());
      if (seen) markObserved(target, seen.version);
      const intent = await ctx.waterfall('fs/write-intent', target, exec, () => undefined);
      // ctx.fs.writeText 的第 3 参数自 dsh 0.4.1 起要求 FsWriteOptions{createMode, expected?}；
      // 守卫 intent（FsWriteIntent）只是其中 expected 一项，旧式直传会被上下文守卫拒绝。
      const options = { createMode: FILE_CREATE_MODE, expected: intent };
      const outcome = await ctx.fs.writeText(target, content, options, exec.signal, policy);
      if (outcome && outcome.version !== undefined) markObserved(target, outcome.version);
    },
    edit: async (abs, oldString, newString) => {
      const seen = await observe(abs);
      if (seen.text === undefined) throw new Error('not found: ' + abs);
      markObserved(seen.target, seen.version);
      const intent = await ctx.waterfall('fs/edit-intent', seen.target, exec, () => undefined);
      const outcome = await ctx.fs.editText(seen.target, { oldString, newString, replaceAll: false }, intent, exec.signal, policy);
      if (outcome && outcome.version !== undefined) markObserved(seen.target, outcome.version);
    },
    onCommit: (abs, before, after) => {
      const chunk = minimalChunk(before, after);
      const entry = chunk
        ? { path: relative(root, abs), oldText: chunk.oldChunk, newText: chunk.newChunk }
        : { path: relative(root, abs), oldText: null, newText: after };
      const at = diffs.findIndex((existing) => existing.path === entry.path);
      if (at >= 0) diffs[at] = entry;
      else diffs.push(entry);
    },
    changes: () => diffs,
  };
}

function wrap(handler) {
  return async (args, exec) => {
    try {
      return await handler(args || {}, exec);
    } catch (error) {
      // 行漂移是程序的致命错误：以错误穿出工具外壳，PTC 侧据此中止该程序，而不是留一段文字。
      if (error && error.drift === true) throw error;
      const detail = error && error.message ? error.message : String(error);
      return 'error: ' + detail;
    }
  };
}

// 行漂移守卫：以 PTC 程序的 rootCallId 为域，跨文件工具调用共享一份行网格。
const DRIFT = createDriftGuard();

function runWith(handler) {
  return wrap(async (args, exec) => {
    DRIFT.enter(exec);
    const root = await workspaceRoot(ctx_ref, exec);
    const host = fsHost(ctx_ref, exec, root);
    const engine = createEngine(host, { note: (file, start, shift, tool) => DRIFT.note(exec, file, start, shift, tool) });
    const text = await handler({ engine, host, args, exec, root });
    const diffs = host.changes();
    if (diffs.length > 0) {
      const key = keyOf(args);
      DIFFS.set(key, diffs);
      while (DIFFS.size > DIFF_LIMIT) DIFFS.delete(DIFFS.keys().next().value);
    }
    return text;
  });
}

function run(handler) {
  return runWith(({ engine, args, root }) => handler(engine, args, root));
}

/** The live session behind this call: the executing agent owns it, the store is only a fallback. */
function sessionOf(ctx, exec) {
  const agent = exec && exec.agent;
  if (agent && agent.session) return agent.session;
  if (agent && typeof agent.snapshotEvents === 'function') return agent;
  try {
    const store = ctx && typeof ctx.get === 'function' ? ctx.get('sessions') : undefined;
    const id = agent && (agent.sessionId || (agent.id && typeof agent.id === 'string' ? agent.id : undefined));
    if (store && typeof store.get === 'function' && id) return store.get(id);
  } catch { /* fall through */ }
  return undefined;
}

let ctx_ref = null;

// A bundle reload can apply this plugin again without disposing the previous fiber, and the
// previous instance then keeps its tool rows, its post-execute hook and its /api route: results are
// shaped twice and the meter counts two live hosts. The instance therefore registers its own
// release in a process-wide slot and releases the slot's previous owner before it registers
// anything, so exactly one host is live whatever the loader does. The slot is per process and the
// release is idempotent (each disposer is guarded), so a host that does dispose properly still
// ends with one release and one decrement.
const INSTANCE_SLOT = Symbol.for('dsh-file-ops/instance/v1');

export function apply(ctx, config = {}) {
  ctx_ref = ctx;
  const previous = globalThis[INSTANCE_SLOT];
  if (typeof previous === 'function') { try { previous(); } catch { /* already released */ } }
  const disposers = createTools(ctx).map((definition) => ctx.tools.register(definition));
  // .md/.gd 读写整形：本插件是唯一宿主（见 lib/shaping/register.js 文件头）。
  disposers.push(registerShaping(ctx, config.shaping));
  // 超大工具结果压缩：与整形同层（见 lib/shaping/compress.js 文件头）。
  disposers.push(installCompression(ctx, config.compression));
  // 持久化设置覆盖启动默认值（损坏/非法值回退默认值，不抛）。
  setFeatures(readPersistedFeatures(), 'persisted');
  disposers.push(registerCompressionApi(ctx));
  const release = () => { for (const dispose of disposers) { try { dispose(); } catch { /* already gone */ } } };
  globalThis[INSTANCE_SLOT] = release;
  return () => {
    if (globalThis[INSTANCE_SLOT] === release) globalThis[INSTANCE_SLOT] = undefined;
    release();
  };
}

function createTools(ctx) {
  return [createReplace(ctx), createCopy(ctx), createMove(ctx),
    createReplaceLines(ctx), createInsertLine(), createDeleteLines(), createFindMessages(), createContextCopy(),
    createRestoreOutput()];
}

// The panel's data path: one package-private JSON route. The route cannot be registered at apply
// time: the web server binds asynchronously, so a single `ctx.get('webServer')` sample at apply
// silently returned undefined and the panel polled a route that never existed. The route is
// therefore attached from `ctx.inject`, which fires when the service is provided — and is a no-op
// forever on a headless host that never provides one.
const API_BODY_LIMIT = 64 * 1024;

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(payload));
}

function isTrustedOrigin(req) {
  const headers = req && req.headers ? req.headers : {};
  const origin = headers.origin;
  if (origin === undefined) return true;
  if (typeof origin !== 'string' || origin === '' || origin === 'null') return false;
  const host = headers.host;
  if (typeof host !== 'string' || host === '') return false;
  let parsed;
  try { parsed = new URL(origin); } catch { return false; }
  return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.host === host;
}

async function readJson(req, limit = API_BODY_LIMIT) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > limit) {
      if (typeof req.destroy === 'function') { try { req.destroy(); } catch { /* ignore */ } }
      const err = new Error('request body too large (max ' + limit + ' bytes)');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw === '' ? {} : JSON.parse(raw);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function registerCompressionApi(ctx) {
  const handler = async (req, res) => {
    try {
      if (req.method === 'GET') { sendJson(res, 200, snapshot()); return; }
      if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: 'GET the snapshot, or POST {enabled, features, reset}' }); return; }
      if (!isTrustedOrigin(req)) {
        sendJson(res, 403, { ok: false, error: 'cross-origin requests are not allowed' });
        return;
      }
      const patch = await readJson(req);
      if (!isPlainObject(patch)) {
        sendJson(res, 400, { ok: false, error: 'request body must be a JSON object' });
        return;
      }
      if (patch.enabled !== undefined && typeof patch.enabled !== 'boolean') {
        sendJson(res, 400, { ok: false, error: 'enabled must be a boolean' });
        return;
      }
      if (patch.reset !== undefined && typeof patch.reset !== 'boolean') {
        sendJson(res, 400, { ok: false, error: 'reset must be a boolean' });
        return;
      }
      if (patch.features !== undefined) {
        if (!isPlainObject(patch.features)) {
          sendJson(res, 400, { ok: false, error: 'features must be a plain object' });
          return;
        }
        for (const [key, value] of Object.entries(patch.features)) {
          if (!FEATURE_IDS.includes(key)) {
            sendJson(res, 400, { ok: false, error: 'unknown feature: ' + key });
            return;
          }
          if (typeof value !== 'boolean') {
            sendJson(res, 400, { ok: false, error: 'feature "' + key + '" must be a boolean' });
            return;
          }
        }
      }
      const changed = {};
      if (patch.enabled !== undefined) changed.compression = patch.enabled;
      if (patch.features !== undefined) {
        for (const [key, value] of Object.entries(patch.features)) changed[key] = value;
      }
      if (Object.keys(changed).length > 0) {
        const prevFeatures = { ...FEATURES };
        const prevSources = { ...FEATURE_SOURCES };
        setFeatures(changed, 'persisted');
        try {
          mergePersistedFeatures(changed);
        } catch (persistError) {
          setFeatures(prevFeatures, prevSources);
          sendJson(res, 500, { ok: false, error: 'failed to persist settings: ' + String((persistError && persistError.message) || persistError) });
          return;
        }
      }
      if (patch.reset === true) resetStats();
      sendJson(res, 200, snapshot());
    } catch (error) {
      const status = error && Number.isInteger(error.statusCode) ? error.statusCode : 400;
      sendJson(res, status, { ok: false, error: String((error && error.message) || error) });
    }
  };
  let attached = false;
  // Service access rule: a plugin context reads a service property only when it injected it, so
  // the lookup goes through `get`, whose result is undefined until the providing fiber is active.
  const lookup = (scope) => {
    try { return scope && typeof scope.get === 'function' ? scope.get('webServer') : undefined; } catch { return undefined; }
  };
  // One boundary for "is the server here yet": the immediate attempt and the deferred injection
  // share `attached`, so the route is registered exactly once whichever path wins.
  const attach = (scope, server) => {
    if (attached) return;
    if (server === undefined || server === null || typeof server.register !== 'function') return;
    attached = true;
    const register = () => server.register({ kind: 'prefix', auth: 'required', path: '/api/file-ops', handler });
    if (typeof scope.effect === 'function') scope.effect(register, 'file-ops: compression panel API');
    else register();
  };
  attach(ctx, lookup(ctx));
  if (!attached && typeof ctx.inject === 'function') ctx.inject(['webServer'], (scoped) => attach(scoped, lookup(scoped)));
  return () => { attached = true; };
}

function blockReport(verb, outcome) {
  const where = outcome.inPlace ? 'inside ' + outcome.from : 'from ' + outcome.from + ' to ' + outcome.to;
  return verb + ' ' + outcome.lines + ' line(s) ' + where + ' lines ' + outcome.start + '-' + outcome.end
    + ' to line ' + outcome.at + ' (' + (outcome.mode || 'insert') + ', ' + (outcome.position || 'after') + ') via ' + outcome.via;
}

const BLOCK_PARAMS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    src: { type: 'string', description: 'File holding the lines, relative to the workspace root.' },
    src_start: { type: 'integer', description: 'First line of the block, 1-based and inclusive.' },
    src_end: { type: 'integer', description: 'Last line of the block, 1-based and inclusive.' },
    dst: { type: 'string', description: 'File receiving the block; may be the same file.' },
    dst_line: { type: 'integer', description: 'Target line number, 1-based.' },
  },
  required: ['src', 'src_start', 'src_end', 'dst', 'dst_line'],
};

function withPosition(base, extra) {
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      ...base.properties,
      position: { type: 'string', enum: ['after', 'before'], description: 'Where the block lands relative to dst_line. Defaults to after.' },
      ...extra,
    },
    required: base.required,
  };
}

function createReplace() {
  return {
    name: 'replace_in_files',
    description: 'Use when the same literal edit lands in many files of one suffix (rename a symbol, swap a term across the docs). `match` takes one spelling or an array of alternatives for the same target; the longest spelling wins. Case-sensitive, byte for byte, and the word boundary is ASCII-only, so a CJK spelling matches every substring. `preview: true` reports every hit with its context and writes nothing.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        dir: { type: 'string', description: 'Directory to scan, relative to the workspace root.' },
        ext: { type: 'string', description: 'File suffix to include, for example .gd. Only this exact suffix is visited.' },
        match: { type: ['string', 'array'], items: { type: 'string' }, description: 'One literal spelling to find, or an array of alternative spellings of the same target (all get the same replacement). Matched byte for byte. Case-sensitive; a hit must not touch an ASCII letter, digit or underscore on either side. The boundary is ASCII-only: a spelling made of CJK characters has no word boundary, so it matches every occurrence of that substring, including inside longer words.' },
        preview: { type: 'boolean', description: 'Report every hit with up to 7 words of context on each side (characters of the surrounding words are cut at punctuation once the side holds 3 or more words; never fewer than 2) and write nothing. Defaults to false.' },
        replacement: { type: 'string', description: 'Literal replacement text, used verbatim (no $1 expansion). Pass an empty string to delete the matches. Required unless preview is true, where omitting it lets you inspect the hits before choosing one.' },
      },
      required: ['dir', 'ext', 'match'],
    },
    output: OUTPUT,
    presentResult: diffCard('Replace in files'),
    execute: run(async (engine, args) => {
      const outcome = await engine.replaceInFiles(args);
      if (outcome.total === 0) return 'no match: 0 hit(s) in ' + outcome.scanned + ' file(s) under ' + outcome.dir;
      if (outcome.preview) {
        const head = 'would replace: ' + outcome.total + ' hit(s) in ' + outcome.files.length + ' of '
          + outcome.scanned + ' file(s) under ' + outcome.dir + ' (nothing written)';
        const rows = outcome.rows.slice(0, PREVIEW_LIMIT).map((row) => '  ' + row.file + ':' + row.line + '  '
          + (row.lead ? '…' : '') + (row.before ? row.before + ' ' : '')
          + '⟦' + row.matched + '⟧→⟦' + row.replacement + '⟧'
          + (row.after ? ' ' + row.after : '') + (row.trail ? '…' : ''));
        if (outcome.rows.length > PREVIEW_LIMIT) rows.push('  ... and ' + (outcome.rows.length - PREVIEW_LIMIT) + ' more hit(s)');
        return head + '\n' + rows.join('\n');
      }
      const shown = outcome.files.slice(0, LIST_LIMIT).map((row) => '  ' + row.file + '  x' + row.hits);
      if (outcome.files.length > LIST_LIMIT) shown.push('  ... and ' + (outcome.files.length - LIST_LIMIT) + ' more file(s)');
      return outcome.total + ' replacement(s) in ' + outcome.files.length + ' of ' + outcome.scanned + ' file(s)\n' + shown.join('\n');
    }),
  };
}

function createCopy() {
  return {
    name: 'copy_block',
    description: 'Use when the text to land already sits in a workspace file: copy a line range to a target line of another file (or the same one) without retyping it. Pairs with `copy_messages` when the source is conversation text.',
    parameters: withPosition(BLOCK_PARAMS, {
      mode: { type: 'string', enum: ['insert', 'overwrite'], description: 'insert keeps the target lines and pushes them down; overwrite replaces as many lines from the landing point as the block is long. Defaults to insert.' },
    }),
    output: OUTPUT,
    presentResult: diffCard('Copy block'),
    execute: run(async (engine, args) => blockReport('copied', await engine.copy(args))),
  };
}

function createMove() {
  return {
    name: 'move_block',
    description: 'Use when a line range belongs somewhere else: move it to a target line, same file or another, and the source lines are removed. Prefer this over delete-then-copy. To just remove lines without a destination, use delete_lines.',
    parameters: withPosition(BLOCK_PARAMS, {}),
    output: OUTPUT,
    presentResult: diffCard('Move block'),
    execute: run(async (engine, args) => blockReport('moved', await engine.move(args))),
  };
}



// Range overwrite: cut a line range and insert the replacement. This is the edit that never restates
// the old lines — the whole point of the block toolset.
// Range overwrite: cut a line range and insert the replacement. This is the edit that never restates
// the old lines — the whole point of the block toolset.
function createReplaceLines() {
  return {
    name: 'replace_lines',
    description: 'Use when you already know which lines to rewrite: replace lines start..end with your block without restating the old text. The block lands exactly as given - fewer lines than the range shrink the file, more lines extend it (the overflow is inserted, never trimmed), and end = start - 1 is a pure insert before start. Because the line count can change, take line numbers as the file looked when the program started and write bottom-up: inside one run_code every later call to that file must start above the last one that changed its line count, or the call is rejected as line drift and the rest of the program is discarded.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        target: { type: 'string', description: 'File being rewritten, relative to the workspace root. Created when it does not exist.' },
        start: { type: 'integer', description: 'First line to cut, 1-based and inclusive.' },
        end: { type: 'integer', description: 'Last line to rewrite, 1-based and inclusive. The range must already exist; start - 1 means a 0-line range, which inserts before start.' },
        text: { type: 'string', description: 'Replacement lines, newline separated. Written as given: a shorter block shrinks the range, a longer one extends it by inserting the overflow. Give this or src, not both.' },
        src: { type: 'string', description: 'File to take the replacement block from, instead of text.' },
        src_start: { type: 'integer', description: 'First line of the replacement block when src is used.' },
        src_end: { type: 'integer', description: 'Last line of the replacement block when src is used.' },
      },
      required: ['target', 'start', 'end'],
    },
    output: OUTPUT,
    presentResult: diffCard('Replace lines'),
    execute: runWith(async ({ engine, args }) => {
      const hasSrc = typeof args.src === 'string' && args.src.length > 0;
      if (hasSrc) {
        if (!Number.isInteger(args.src_start) || !Number.isInteger(args.src_end)) throw new Error('src needs integer src_start and src_end');
        if (args.text !== undefined) throw new Error('give either text or src, not both');
      } else if (args.text === undefined) {
        throw new Error('nothing to insert: pass text, or src with src_start/src_end');
      }
      const outcome = await engine.replaceRange(args);
      const shift = outcome.inserted - outcome.removed;
      const moved = shift === 0 ? ''
        : shift > 0
          ? '; ' + outcome.to + ' grew by ' + shift + ' line(s), so every line below ' + outcome.start + ' moved down'
          : '; ' + outcome.to + ' shrank by ' + (-shift) + ' line(s), so every line below ' + outcome.start + ' moved up';
      if (outcome.removed === 0) {
        return 'inserted ' + outcome.inserted + ' line(s) before line ' + outcome.start + ' of ' + outcome.to
          + ' from ' + outcome.from + ' via ' + outcome.via + moved;
      }
      return 'wrote ' + outcome.inserted + ' line(s) into lines ' + outcome.start + '-' + outcome.end + ' of '
        + outcome.to + ' from ' + outcome.from + ' via ' + outcome.via + moved;
    }),
  };
}

// 纯插入：在单一行号前插入内容，原行与其后整体下移，一行都不删。
// 与 replace_lines（区间改写）互补：那个按区间换内容，这个只加不删。
function createInsertLine() {
  return {
    name: 'insert_line',
    description: 'Use when you need to ADD lines without deleting any: insert text before a single line number, pushing that line and everything below it down. Inside one run_code every later call to that file must start above the last one that changed its line count, or the call is rejected as line drift and the rest of the program is discarded.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        target: { type: 'string', description: 'File being extended, relative to the workspace root.' },
        line: { type: 'integer', description: 'The line the new text lands BEFORE, 1-based. Use line = last line + 1 to append at the end.' },
        text: { type: 'string', description: 'Lines to insert, newline separated. Any number of lines.' },
      },
      required: ['target', 'line', 'text'],
    },
    output: OUTPUT,
    presentResult: diffCard('Insert line'),
    execute: runWith(async ({ engine, args }) => {
      const outcome = await engine.insertAt(args);
      const where = outcome.shifted === null
        ? 'nothing below it'
        : 'the line below is now ' + outcome.shifted + ' and starts with "' + outcome.shiftedHead + '"';
      return 'inserted ' + outcome.inserted + ' line(s) before line ' + outcome.line + ' of ' + outcome.to + '; ' + where + ' via ' + outcome.via;
    }),
  };
}
// Copy already-written conversation text into a file. No message body is ever sent by the model:
// it names which messages (role / last / seq / contains), the host resolves them and writes the bytes.
// 行删除：整段搬走，不要求调用方给出原文本，也不借道临时文件。
// 与 insert_line（只加不删）、replace_lines（区间改写）互补；此前删除只能靠 move_block 搬入弃置位。
function createDeleteLines() {
  return {
    name: 'delete_lines',
    description: 'Use when a line range must simply go away: delete lines start..end from one file without restating the text and without a temporary file. Unlike move_block it needs no destination. Returns how many lines were removed, how many remain, and the head of the line that now sits where the range began. Inside one run_code every later call to that file must start above the last one that changed its line count, or the call is rejected as line drift and the rest of the program is discarded.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        target: { type: 'string', description: 'File being trimmed, relative to the workspace root.' },
        start: { type: 'integer', description: 'First line to delete, 1-based and inclusive.' },
        end: { type: 'integer', description: 'Last line to delete, 1-based and inclusive. Omit to delete through the end of the file.' },
      },
      required: ['target', 'start'],
    },
    output: OUTPUT,
    presentResult: diffCard('Delete lines'),
    execute: run(async (engine, args) => {
      const outcome = await engine.deleteRange(args);
      const head = outcome.head
        ? 'the line now at ' + outcome.start + ' starts with "' + outcome.head + '"'
        : 'nothing follows it';
      return 'deleted ' + outcome.removed + ' line(s) ' + outcome.start + '-' + outcome.end + ' of ' + outcome.to
        + '; ' + outcome.remaining + ' line(s) remain; ' + head + ' via ' + outcome.via;
    }),
  };
}
// 取回被压缩掉的工具输出全文。名字即业务：模型在延迟工具面上只看到名字，
// 抽象名（如 save_token_expand）提不起调用兴趣，所以这里直说「恢复工具输出」。
function createRestoreOutput() {
  return {
    name: 'restore_tool_output',
    description: 'Use when a tool result you need was shortened: read back the full original text of one compressed tool output, paged with offset/limit, using the content id printed in that output\'s trailer. The id is a hash of the original, so the same output always restores under the same id; a window keeps the call cheap and hasMore tells you when to continue.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        id: { type: 'string', description: 'The content id from the compressed output trailer (for example "3f9a1c07be22").' },
        offset: { type: 'integer', description: 'First character of the original to return, 0-based. Defaults to 0.' },
        limit: { type: 'integer', description: 'How many characters to return, 1..64000. Defaults to 8000.' },
      },
      required: ['id'],
    },
    output: OUTPUT,
    execute: wrap(async (args) => {
      const out = restoreOriginal(args);
      if (!out.ok) return out.message;
      const end = out.offset + out.text.length;
      const where = 'chars ' + out.offset + '-' + end + ' of ' + out.totalChars
        + (out.hasMore ? ' (more: call again with offset=' + end + ')' : ' (complete)');
      return 'restored ' + out.tool + ' output ' + out.id + ', ' + where
        + '\noriginal file: ' + out.locator + '\n\n' + out.text;
    }),
  };
}

function createFindMessages() {
  return {
    name: 'find_messages',
    description: 'Search or read this conversation: `needle` lists matching lines with seq and line count; `seq` expands a message; `from`+`back` reads in reverse.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        needle: { type: 'string', description: 'Text to find; hits show seq and line number.' },
        seq: { type: 'integer', description: 'Message seq to expand.' },
        start: { type: 'integer', description: 'First line shown.' },
        end: { type: 'integer', description: 'Last line shown.' },
        from: { type: 'string', enum: ['last_tool', 'last_user', 'last_human', 'last_assistant', 'last_error'], description: 'Limit to that kind; without a needle, read it in reverse.' },
        back: { type: 'integer', description: 'Reverse index under `from`, 1 = newest.' },
        regex: { type: 'boolean', description: 'Treat `needle` as a regex.' },
        limit: { type: 'integer', description: 'Max hits. Defaults to 20.' },
      },
      required: [],
    },
    output: OUTPUT,
    presentResult: diffCard('Find in conversation'),
    execute: runWith(async ({ args, exec }) => {
      const session = sessionOf(ctx_ref, exec);
      if (session === undefined) throw new Error('no live session: find_messages can only read this conversation');
      if (Number.isInteger(args.seq)) {
        const one = readMessage(session, { seq: args.seq, start: args.start, end: args.end });
        if (one === null) return 'no message at seq ' + args.seq;
        const head = 'seq ' + one.seq + ' ' + one.role + ' · ' + one.total + ' line(s), showing ' + one.start + '-' + one.end;
        return [head].concat(one.lines.map((text, at) => '  ' + (one.start + at) + '  ' + text)).join('\n');
      }
      if (typeof args.needle !== 'string' && typeof args.from === 'string') {
        const picked = selectMessages(session, { from: args.from, back: args.back });
        const one = picked.blocks[0];
        if (one === undefined) return 'no match: 0 message(s) of that kind';
        const all = one.text.split('\n');
        const start = Number.isInteger(args.start) && args.start > 0 ? args.start : 1;
        const end = Number.isInteger(args.end) && args.end >= start ? args.end : all.length;
        const head = 'seq ' + one.seq + ' ' + one.role + ' · ' + all.length + ' line(s), showing ' + start + '-' + end;
        return [head].concat(all.slice(start - 1, end).map((text, at) => '  ' + (start + at) + '  ' + text)).join('\n');
      }
      const found = searchMessages(session, args);
      if (found.total === 0) return 'no match: 0 hit(s) in ' + found.scanned + ' message(s)';
      const head = found.total + ' hit(s) in ' + found.scanned + ' message(s)' + (found.total > found.hits.length ? ' (showing ' + found.hits.length + ')' : '');
      const lines = [head];
      for (const hit of found.hits) {
        const text = hit.text.length > 120 ? hit.text.slice(0, 120) + '…' : hit.text;
        lines.push('  seq ' + hit.seq + ' ' + hit.role + ' L' + hit.line + '/' + hit.lines + ': ' + text);
      }
      return lines.join('\n');
    }),
  };
}
function createContextCopy() {
  return {
    name: 'copy_messages',
    description: 'Move conversation text into a file, byte for byte, from a seq that `find_messages` reported; modes as in `copy_block`.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        target: { type: 'string', description: 'File to receive the text; created if absent.' },
        seq: { type: 'integer', description: 'Stable index from `find_messages`; valid while the message stays in view.' },
        mode: { type: 'string', enum: ['append', 'insert', 'overwrite'], description: 'append ends the file; insert before `line`; overwrite cuts start..end. Defaults to append.' },
        line: { type: 'integer', description: 'Landing line (insert).' },
        start: { type: 'integer', description: 'First line cut by overwrite.' },
        end: { type: 'integer', description: 'Last line cut by overwrite.' },
        provenance: { type: 'boolean', description: 'Prefix with an HTML comment carrying seq and role.' },
      },
      required: ['target'],
    },
    output: OUTPUT,
    presentResult: diffCard('Copy from conversation'),
    execute: runWith(async ({ args, exec }) => {
      const session = sessionOf(ctx_ref, exec);
      if (session === undefined) throw new Error('no live session: copy_messages can only read this conversation');
      if (!Number.isInteger(args.seq)) throw new Error('seq is required; call find_messages first');
      const selected = selectMessages(session, args);
      if (selected.blocks.length === 0) {
        return 'no match: 0 of ' + selected.matched + ' message(s) matched the filter; ' + args.target + ' untouched';
      }
      const body = formatBlocks(selected.blocks, args.provenance === true);
      const base = await workspaceRoot(ctx_ref, exec);
      const abs = resolvePath(base, args.target, 'target');
      if (args.dry_run === true) {
        const lines = ['would copy ' + selected.blocks.length + ' of ' + selected.matched + ' message(s) into ' + relative(base, abs)];
        const shown = selected.candidates.slice(-DRY_LIMIT);
        for (const block of shown) {
          const first = block.text.split('\n')[0];
          const backIndex = selected.candidates.length - selected.candidates.indexOf(block);
          lines.push('  seq ' + block.seq + ' · back ' + backIndex + ' ' + block.role + ': ' + (first.length > 80 ? first.slice(0, 80) + '…' : first));
        }
        if (selected.candidates.length > shown.length) lines.push('  ... ' + (selected.candidates.length - shown.length) + ' older candidate(s) not shown');
        if (selected.blocks.length === 1) {
          lines.push('  next: {target: ' + JSON.stringify(args.target) + ', seq: ' + selected.blocks[0].seq + '}');
        }
        return lines.join('\n');
      }
      const host = fsHost(ctx_ref, exec, base);
      let existing = '';
      try {
        existing = (await host.read(abs)).text;
      } catch (error) {
        // Absent is fine (the file is created); unreadable is not — writing would clobber it.
        const detail = error && error.message ? error.message : String(error);
        if (!detail.startsWith('not found:')) throw new Error('target could not be read: ' + detail);
        existing = '';
      }
      const mode = args.mode === 'insert' || args.mode === 'overwrite' ? args.mode : 'append';
      const next = splice(existing, body, mode, { line: args.line, start: args.start, end: args.end });
      const chunk = minimalChunk(existing, next);
      if (chunk) await host.edit(abs, chunk.oldChunk, chunk.newChunk);
      else await host.write(abs, next);
      const first = selected.blocks[0].seq;
      const last = selected.blocks[selected.blocks.length - 1].seq;
      const span = first === last ? 'seq ' + first : 'seq ' + first + '-' + last;
      return 'copied ' + selected.blocks.length + ' message(s) (' + span + ', ' + body.split('\n').length + ' line(s)) into ' + relative(base, abs) + ' (' + mode + ')';
    }),
  };
}
// Range overwrite: cut a line range and insert the replacement. This is the edit that never restates
// the old lines — the whole point of the block toolset.
