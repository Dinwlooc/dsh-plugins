// lib/core.js — pure text transforms behind the five dsh-file-ops tools.
// No fs and no tool calls here: every function takes strings and returns strings,
// so the test suite runs without a host.

const WORD_BEFORE = '(?<![A-Za-z0-9_])';
const WORD_AFTER = '(?![A-Za-z0-9_])';
const SENTENCE_BREAK = /[，。！？；：、,.;:!?…—–()\[\]{}（）【】《》“”‘’"'\t\r]/;

export function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function countWordMatches(text, needle) {
  if (!needle) return 0;
  const re = new RegExp(WORD_BEFORE + escapeRe(needle) + WORD_AFTER, 'g');
  return (text.match(re) || []).length;
}

export function replaceWord(text, needle, replacement) {
  const re = new RegExp(WORD_BEFORE + escapeRe(needle) + WORD_AFTER, 'g');
  let hits = 0;
  const out = text.replace(re, () => { hits += 1; return replacement; });
  return { text: out, hits };
}

const HAN_CHAR = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const LETTER_CHAR = /[\p{L}\p{N}_]/u;

/** One Han character is one word; one run of letters, digits and underscores is one word. */
function isHan(ch) {
  return HAN_CHAR.test(ch);
}

function isWordChar(ch) {
  return !isHan(ch) && LETTER_CHAR.test(ch);
}

/**
 * Normalise the match argument: one literal, or several spellings of the same target.
 * Longest first, so a shorter spelling never wins a position a longer one could claim.
 */
export function matchVariants(match) {
  const list = Array.isArray(match) ? match.slice() : [match];
  need(list.length > 0, 'match must hold at least one variant');
  for (const variant of list) {
    need(typeof variant === 'string' && variant.length > 0, 'match variants must be non-empty strings');
  }
  const unique = [];
  for (const variant of list) if (unique.indexOf(variant) < 0) unique.push(variant);
  return unique.sort((a, b) => b.length - a.length);
}

/** Every hit of every spelling as [start, end) spans. Preview and commit both consume this list. */
export function matchSpans(text, variants) {
  const escaped = matchVariants(variants).map(escapeRe);
  const re = new RegExp(WORD_BEFORE + '(' + escaped.join('|') + ')' + WORD_AFTER, 'g');
  const spans = [];
  let hit = re.exec(text);
  while (hit !== null) {
    spans.push({ start: hit.index, end: hit.index + hit[0].length, text: hit[0] });
    hit = re.exec(text);
  }
  return spans;
}

/** Rewrite every span in one pass, right to left so earlier offsets stay valid. */
export function applySpans(text, spans, replacement) {
  let out = text;
  for (let at = spans.length - 1; at >= 0; at -= 1) {
    out = out.slice(0, spans[at].start) + replacement + out.slice(spans[at].end);
  }
  return out;
}

export const WINDOW = Object.freeze({ max: 7, min: 2, stopFrom: 3 });

function scanLeft(line, from) {
  const starts = [];
  let at = from - 1;
  while (at >= 0) {
    const ch = line[at];
    if (isHan(ch)) {
      if (starts.length >= WINDOW.max) break;
      starts.push(at);
      at -= 1;
      continue;
    }
    if (isWordChar(ch)) {
      let head = at;
      while (head >= 0 && isWordChar(line[head])) head -= 1;
      if (starts.length >= WINDOW.max) break;
      starts.push(head + 1);
      at = head;
      continue;
    }
    if (SENTENCE_BREAK.test(ch) && starts.length >= WINDOW.stopFrom) break;
    at -= 1;
  }
  return starts;
}

function scanRight(line, from) {
  const ends = [];
  let at = from;
  while (at < line.length) {
    const ch = line[at];
    if (isHan(ch)) {
      if (ends.length >= WINDOW.max) break;
      ends.push(at + 1);
      at += 1;
      continue;
    }
    if (isWordChar(ch)) {
      let tail = at;
      while (tail < line.length && isWordChar(line[tail])) tail += 1;
      if (ends.length >= WINDOW.max) break;
      ends.push(tail);
      at = tail;
      continue;
    }
    if (SENTENCE_BREAK.test(ch) && ends.length >= WINDOW.stopFrom) break;
    at += 1;
  }
  return ends;
}

/**
 * The words on either side of one hit: at most 7 each, at least 2 before punctuation may cut,
 * punctuation only stops the walk once the side already holds 3 or more words. Never crosses a line.
 */
export function previewWindow(text, start, end) {
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const newline = text.indexOf('\n', end);
  const lineEnd = newline < 0 ? text.length : newline;
  const line = text.slice(lineStart, lineEnd);
  const head = start - lineStart;
  const tail = Math.min(end - lineStart, line.length);
  const starts = scanLeft(line, head);
  const ends = scanRight(line, tail);
  const leftAt = starts.length > 0 ? starts[starts.length - 1] : head;
  const rightAt = ends.length > 0 ? ends[ends.length - 1] : tail;
  return {
    line: text.slice(0, start).split('\n').length,
    before: line.slice(leftAt, head).trim(),
    after: line.slice(tail, rightAt).trim(),
    lead: line.slice(0, leftAt).trim().length > 0,
    trail: line.slice(rightAt).trim().length > 0,
  };
}

export function eolInfo(text) {
  const crlf = (text.match(/\r\n/g) || []).length;
  const lf = (text.match(/\n/g) || []).length - crlf;
  return { crlf, lf, mixed: crlf > 0 && lf > 0 };
}

export function parseText(text) {
  const info = eolInfo(text);
  if (info.mixed) throw new Error('mixed line endings are not supported in one file; normalise it first');
  const eol = info.crlf > 0 ? '\r\n' : '\n';
  const trailing = text.endsWith(eol);
  const lines = text.split(eol);
  if (trailing) lines.pop();
  return { lines, trailing, eol };
}

export function renderText(lines, trailing, eol) {
  if (lines.length === 0) return '';
  const sep = eol || '\n';
  return lines.join(sep) + (trailing ? sep : '');
}

export function need(cond, message) {
  if (!cond) throw new Error(message);
}

export function sliceLines(lines, start, end) {
  need(Number.isInteger(start) && Number.isInteger(end), 'line numbers must be integers');
  need(start >= 1, 'start line must be >= 1');
  need(start <= end, 'start line must not exceed end line');
  need(end <= lines.length, 'end line ' + end + ' exceeds file length ' + lines.length);
  return lines.slice(start - 1, end);
}

export function insertIndex(length, line, position) {
  need(Number.isInteger(line), 'target line must be an integer');
  need(line >= 1 && line <= length, 'target line ' + line + ' outside 1..' + length);
  return position === 'before' ? line - 1 : line;
}

export function copyBlock(srcText, start, end, dstText, options) {
  const position = options && options.position === 'before' ? 'before' : 'after';
  const mode = options && options.mode === 'overwrite' ? 'overwrite' : 'insert';
  const src = parseText(srcText);
  const dst = parseText(dstText);
  const block = sliceLines(src.lines, start, end);
  const at = insertIndex(dst.lines.length, options && options.dstLine, position);
  const out = dst.lines.slice();
  if (mode === 'overwrite') out.splice(at, block.length, ...block);
  else out.splice(at, 0, ...block);
  return { text: renderText(out, dst.trailing, dst.eol), block };
}

export function moveBlockInFile(text, start, end, dstLine, options) {
  const position = options && options.position === 'before' ? 'before' : 'after';
  const parsed = parseText(text);
  const block = sliceLines(parsed.lines, start, end);
  need(Number.isInteger(dstLine), 'target line must be an integer');
  need(!(dstLine >= start && dstLine <= end), 'target line lies inside the moved block');
  need(dstLine >= 1 && dstLine <= parsed.lines.length, 'target line ' + dstLine + ' outside 1..' + parsed.lines.length);
  const rest = parsed.lines.slice(0, start - 1).concat(parsed.lines.slice(end));
  const shifted = dstLine > end ? dstLine - block.length : dstLine;
  const at = insertIndex(rest.length, shifted, position);
  rest.splice(at, 0, ...block);
  return { text: renderText(rest, parsed.trailing, parsed.eol), block };
}

/**
 * Cut lines start..end and put `block` in their place. `end = start - 1` is a pure insert before
 * `start`; anything else is a range overwrite that never has to restate the old lines.
 */
export function replaceLines(text, start, end, block) {
  const parsed = parseText(text);
  need(Number.isInteger(start) && Number.isInteger(end), 'line numbers must be integers');
  need(start >= 1, 'start line must be >= 1');
  need(end >= start - 1, 'end line must be >= start - 1 (use end = start - 1 to insert without deleting)');
  need(start <= parsed.lines.length + 1, 'start line ' + start + ' exceeds file length + 1 (' + (parsed.lines.length + 1) + ')');
  need(end <= parsed.lines.length, 'end line ' + end + ' exceeds file length ' + parsed.lines.length);
  const out = parsed.lines.slice(0, start - 1).concat(block, parsed.lines.slice(end));
  return { text: renderText(out, parsed.trailing, parsed.eol), removed: end - start + 1 };
}

/** Split replacement text into lines, tolerating either ending. */
export function blockLines(text) {
  need(typeof text === 'string', 'block text must be a string');
  const parts = text.split(/\r?\n/);
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
  return parts;
}

/**
 * 纯插入：在 `line` 之前插入 block，原 line 及其后所有行整体下移，一行都不删。
 * line = 行数 + 1 表示追加到末尾；越界即拒绝（越界插入是静默错位的常见来源）。
 * 返回插入的行数与被顶下去那一行的前 5 个字符——让调用方不用回读就知道插对了位置。
 */
export function insertLines(text, line, block) {
  const parsed = parseText(text);
  need(Number.isInteger(line), 'line must be an integer');
  need(line >= 1, 'line must be >= 1');
  need(line <= parsed.lines.length + 1,
    'line ' + line + ' exceeds file length + 1 (' + (parsed.lines.length + 1) + ')');
  need(Array.isArray(block) && block.length > 0, 'nothing to insert');
  const before = parsed.lines.slice(0, line - 1);
  const after = parsed.lines.slice(line - 1);
  const out = before.concat(block, after);
  const shifted = after.length > 0 ? after[0] : null;
  return {
    text: renderText(out, parsed.trailing, parsed.eol),
    inserted: block.length,
    shiftedHead: shifted === null ? '' : shifted.slice(0, 5),
    shifted: shifted === null ? null : line + block.length,
  };
}

export function deleteLines(text, start, end) {
  const parsed = parseText(text);
  sliceLines(parsed.lines, start, end);
  parsed.lines.splice(start - 1, end - start + 1);
  return { text: renderText(parsed.lines, parsed.trailing, parsed.eol) };
}

export function swapInFile(text, start, end, targetLine) {
  const parsed = parseText(text);
  const L = parsed.lines;
  const block = sliceLines(L, start, end);
  need(Number.isInteger(targetLine), 'target line must be an integer');
  need(!(targetLine >= start && targetLine <= end), 'target line lies inside the block');
  need(targetLine >= 1 && targetLine <= L.length, 'target line ' + targetLine + ' outside 1..' + L.length);
  const line = L[targetLine - 1];
  const out = targetLine > end
    ? L.slice(0, start - 1).concat([line], L.slice(end, targetLine - 1), block, L.slice(targetLine))
    : L.slice(0, targetLine - 1).concat(block, L.slice(targetLine, start - 1), [line], L.slice(end));
  return { text: renderText(out, parsed.trailing, parsed.eol), block, line };
}

export function swapAcrossFiles(srcText, start, end, dstText, targetLine) {
  const src = parseText(srcText);
  const dst = parseText(dstText);
  const block = sliceLines(src.lines, start, end);
  need(Number.isInteger(targetLine), 'target line must be an integer');
  need(targetLine >= 1 && targetLine <= dst.lines.length, 'target line ' + targetLine + ' outside 1..' + dst.lines.length);
  const line = dst.lines[targetLine - 1];
  const nextSrc = src.lines.slice();
  nextSrc.splice(start - 1, block.length, line);
  const nextDst = dst.lines.slice();
  nextDst.splice(targetLine - 1, 1, ...block);
  return {
    srcText: renderText(nextSrc, src.trailing, src.eol),
    dstText: renderText(nextDst, dst.trailing, dst.eol),
    block,
    line,
  };
}

export function sentenceAround(line, at, length) {
  let s = at;
  let e = at + length;
  while (s > 0 && !SENTENCE_BREAK.test(line[s - 1])) s -= 1;
  while (e < line.length && !SENTENCE_BREAK.test(line[e])) e += 1;
  return line.slice(s, e).trim();
}

export function findSentences(text, needle) {
  const out = [];
  const seen = new Set();
  const rows = text.split('\n');
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    let at = row.indexOf(needle);
    while (at >= 0) {
      const sentence = sentenceAround(row, at, needle.length);
      const key = (i + 1) + '|' + sentence;
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ line: i + 1, sentence });
      }
      at = row.indexOf(needle, at + needle.length);
    }
  }
  return out;
}
