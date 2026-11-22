// lib/engine.js — the five operations, host-agnostic.
// A shell supplies the write path (host tools) and the workspace root; this file owns
// every transform and every read, and never writes to disk itself.
import path from 'node:path';
import {
  applySpans, blockLines, copyBlock, deleteLines, insertLines, matchSpans, matchVariants, moveBlockInFile,
  previewWindow, replaceLines, replaceWord, need,
} from './core.js';
import { listFiles, readText, statStamp } from './fsops.js';
import { eolInfo, parseText } from './core.js';

export function relative(root, abs) {
  const rel = path.relative(root, abs);
  return (rel === '' ? abs : rel).split(path.sep).join('/');
}

export function resolvePath(root, given, label) {
  need(typeof given === 'string' && given.length > 0, label + ' must be a non-empty path');
  return path.isAbsolute(given) ? given : path.resolve(root, given);
}

function occurrences(text, chunk) {
  if (!chunk) return 0;
  let count = 0;
  let at = text.indexOf(chunk);
  while (at >= 0) {
    count += 1;
    at = text.indexOf(chunk, at + chunk.length);
  }
  return count;
}

/** Smallest differing line block that reproduces `after` exactly, or null when it is not a safe anchor. */
export function minimalChunk(before, after) {
  const a = before.split('\n');
  const b = after.split('\n');
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  const aEnd = a.length - tail;
  const bEnd = b.length - tail;
  let oldChunk = a.slice(head, aEnd).join('\n');
  let newChunk = b.slice(head, bEnd).join('\n');
  if (aEnd < a.length && aEnd > head) oldChunk += '\n';
  if (bEnd < b.length && bEnd > head) newChunk += '\n';
  if (oldChunk === '' && head > 0) {
    const anchor = a[head - 1] + '\n';
    oldChunk = anchor;
    newChunk = anchor + newChunk;
  }
  if (oldChunk === '' || oldChunk === newChunk) return null;
  if (occurrences(before, oldChunk) !== 1) return null;
  if (before.replace(oldChunk, newChunk) !== after) return null;
  return { oldChunk, newChunk };
}

/**
 * host = {
 *   root: async () => string,          workspace root
 *   gate: async (abs) => void,         optional observation-policy read
 *   write: async (abs, content) => void,
 *   edit: async (abs, oldChunk, newChunk) => void,
 * }
 */
export function createEngine(host) {
  async function root() {
    return await host.root();
  }

  async function readTracked(file) {
    if (host.read) {
      const read = await host.read(file);
      return { text: read.text, version: read.version };
    }
    const stamp = statStamp(file);
    return { text: readText(file), stamp };
  }

  /** Revert `abs` to `target` only while it still holds exactly `expected`; never clobber an outside save. */
  async function restore(abs, expected, target) {
    try {
      if (readText(abs) !== expected) return 'skipped: it changed after this tool wrote it';
      if (host.gate) await host.gate(abs);
      const chunk = minimalChunk(expected, target);
      if (chunk) await host.edit(abs, chunk.oldChunk, chunk.newChunk);
      else await host.write(abs, target);
      return true;
    } catch {
      return 'failed';
    }
  }

  async function commit(abs, before, after, stamp) {
    if (stamp) {
      const now = statStamp(abs);
      if (now.mtimeMs !== stamp.mtimeMs || now.size !== stamp.size) {
        throw new Error('file changed on disk since it was read: ' + abs);
      }
    }
    if (host.beforeWrite) await host.beforeWrite(abs);
    const chunk = minimalChunk(before, after);
    if (host.gate) await host.gate(abs);
    if (chunk) {
      await host.edit(abs, chunk.oldChunk, chunk.newChunk);
      if (host.onCommit) host.onCommit(abs, before, after);
      return 'edit';
    }
    await host.write(abs, after);
    if (host.onCommit) host.onCommit(abs, before, after);
    return 'write';
  }

  async function replaceInFiles(args) {
    const base = await root();
    const dir = resolvePath(base, args.dir, 'dir');
    need(typeof args.ext === 'string' && args.ext.length > 0, 'ext must be a non-empty suffix such as .gd');
    const variants = matchVariants(args.match);
    const preview = args.preview === true;
    // A missing replacement in commit mode would silently delete every hit, so it fails loud.
    need(preview || typeof args.replacement === 'string', 'replacement must be a string unless preview is true');
    const replacement = typeof args.replacement === 'string' ? args.replacement : '';
    const files = listFiles(dir, args.ext);
    const changed = [];
    const rows = [];
    let total = 0;
    for (const file of files) {
      const read = await readTracked(file);
      const spans = matchSpans(read.text, variants);
      if (spans.length === 0) continue;
      total += spans.length;
      const rel = relative(base, file);
      if (preview) {
        for (const span of spans) {
          const win = previewWindow(read.text, span.start, span.end);
          rows.push({
            file: rel, line: win.line, before: win.before, after: win.after,
            lead: win.lead, trail: win.trail, matched: span.text, replacement,
          });
        }
        changed.push({ file: rel, hits: spans.length });
        continue;
      }
      const via = await commit(file, read.text, applySpans(read.text, spans, replacement), read.stamp);
      changed.push({ file: rel, hits: spans.length, via });
    }
    return { op: 'replaceInFiles', dir: relative(base, dir), scanned: files.length, total, preview, files: changed, rows };
  }

  /** Range overwrite: cut `start`..`end`, insert the replacement, never restate the old lines. */
  async function replaceRange(args) {
    const base = await root();
    const dstAbs = resolvePath(base, args.target, 'target');
    let block;
    let from;
    if (typeof args.src === 'string' && args.src.length > 0) {
      const srcAbs = resolvePath(base, args.src, 'src');
      const srcRead = await readTracked(srcAbs);
      block = copyBlock(srcRead.text, Number(args.src_start), Number(args.src_end), '', { dstLine: 1, mode: 'insert' }).block;
      from = relative(base, srcAbs) + ' lines ' + Number(args.src_start) + '-' + Number(args.src_end);
    } else {
      block = blockLines(args.text === undefined ? '' : args.text);
      from = 'inline text';
    }
    const dstRead = await readTracked(dstAbs).catch((error) => {
      const detail = error && error.message ? error.message : String(error);
      if (detail.startsWith('not found:')) return { text: '', stamp: undefined };
      throw error;
    });
    // 等量行修改（Owner 定）：目标区间有几行，就只写几行。
    // 少写的用空行补齐、多写的裁掉，且**不阻止写入**——只在报告里写明补偿动作。
    // 区间为 end = start - 1（0 行）时，任何写入都属溢出，全部裁掉。
    const start = Number(args.start);
    const end = Number(args.end);
    const slots = Math.max(0, end - start + 1);
    let adjustment = null;
    if (block.length < slots) {
      adjustment = { kind: 'blank', n: slots - block.length };
      block = block.concat(new Array(slots - block.length).fill(''));
    } else if (block.length > slots) {
      adjustment = { kind: 'trim', n: block.length - slots };
      block = block.slice(0, slots);
    }
    const outcome = replaceLines(dstRead.text, start, end, block);
    const via = await commit(dstAbs, dstRead.text, outcome.text, dstRead.stamp);
    return {
      op: 'replaceRange', to: relative(base, dstAbs), start, end,
      removed: outcome.removed, inserted: block.length, slots, adjustment, from, via,
    };
  }

  /** 行删除：整段搬走，不做替换，也不要求调用方给出原文本。 */
  async function deleteRange(args) {
    const base = await root();
    const abs = resolvePath(base, args.target, 'target');
    const read = await readTracked(abs);
    const start = Number(args.start);
    const end = Number(args.end);
    const last = Number.isInteger(end) ? end : parseText(read.text).lines.length;
    const outcome = deleteLines(read.text, start, last);
    const via = await commit(abs, read.text, outcome.text, read.stamp);
    const after = parseText(outcome.text).lines;
    return {
      op: 'deleteLines', to: relative(base, abs), start, end: last,
      removed: last - start + 1, remaining: after.length,
      head: after.length >= start ? after[start - 1].trim().slice(0, 5) : '',
      via,
    };
  }

  /** 纯插入：在 line 之前插入 block（可多行），原 line 及其后整体下移，一行都不删。 */
  async function insertAt(args) {
    const base = await root();
    const abs = resolvePath(base, args.target, 'target');
    const block = blockLines(args.text === undefined ? '' : args.text);
    need(block.length > 0, 'nothing to insert: pass non-empty text');
    const read = await readTracked(abs).catch((error) => {
      const detail = error && error.message ? error.message : String(error);
      if (detail.startsWith('not found:')) return { text: '', stamp: undefined };
      throw error;
    });
    const outcome = insertLines(read.text, Number(args.line), block);
    const via = await commit(abs, read.text, outcome.text, read.stamp);
    return {
      op: 'insertLines', to: relative(base, abs), line: Number(args.line),
      inserted: outcome.inserted, shiftedHead: outcome.shiftedHead, shifted: outcome.shifted, via,
    };
  }
  async function copy(args) {
    const base = await root();
    const srcAbs = resolvePath(base, args.src, 'src');
    const dstAbs = resolvePath(base, args.dst, 'dst');
    const same = srcAbs === dstAbs;
    const srcRead = await readTracked(srcAbs);
    const dstRead = same ? srcRead : await readTracked(dstAbs);
    const position = args.position === 'before' ? 'before' : 'after';
    const mode = args.mode === 'overwrite' ? 'overwrite' : 'insert';
    const outcome = copyBlock(srcRead.text, Number(args.src_start), Number(args.src_end), dstRead.text, {
      dstLine: Number(args.dst_line), position, mode,
    });
    const via = await commit(dstAbs, dstRead.text, outcome.text, dstRead.stamp);
    return {
      op: 'copyBlock', lines: outcome.block.length,
      from: relative(base, srcAbs), to: relative(base, dstAbs),
      start: Number(args.src_start), end: Number(args.src_end), at: Number(args.dst_line),
      position, mode, via, inPlace: same,
    };
  }

  async function move(args) {
    const base = await root();
    const srcAbs = resolvePath(base, args.src, 'src');
    const dstAbs = resolvePath(base, args.dst, 'dst');
    const start = Number(args.src_start);
    const end = Number(args.src_end);
    const dstLine = Number(args.dst_line);
    const position = args.position === 'before' ? 'before' : 'after';
    const srcRead = await readTracked(srcAbs);
    if (srcAbs === dstAbs) {
      const outcome = moveBlockInFile(srcRead.text, start, end, dstLine, { position });
      const via = await commit(srcAbs, srcRead.text, outcome.text, srcRead.stamp);
      return {
        op: 'moveBlock', lines: outcome.block.length, from: relative(base, srcAbs), to: relative(base, srcAbs),
        start, end, at: dstLine, position, mode: 'insert', via, inPlace: true,
      };
    }
    const dstRead = await readTracked(dstAbs);
    const landed = copyBlock(srcRead.text, start, end, dstRead.text, { dstLine, position });
    const viaDst = await commit(dstAbs, dstRead.text, landed.text, dstRead.stamp);
    let viaSrc;
    try {
      const trimmed = deleteLines(srcRead.text, start, end);
      viaSrc = await commit(srcAbs, srcRead.text, trimmed.text, srcRead.stamp);
    } catch (error) {
      const restored = await restore(dstAbs, landed.text, dstRead.text);
      throw new Error('removing the source lines failed (' + (error && error.message ? error.message : String(error)) + '); destination '
        + (restored === true ? 'restored to its previous content' : 'NOT restored (' + restored + ')'));
    }
    return {
      op: 'moveBlock', lines: landed.block.length, from: relative(base, srcAbs), to: relative(base, dstAbs),
      start, end, at: dstLine, position, mode: 'insert', via: viaDst + '+' + viaSrc, inPlace: false,
    };
  }

  return { replaceInFiles, replaceRange, deleteRange, insertAt, copy, move };
}
