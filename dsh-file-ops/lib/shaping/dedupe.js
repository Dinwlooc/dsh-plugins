// lib/shaping/dedupe.js — ordinal prefixes and pointer-based dedupe for tool results.
//
// Why ordinals: one number names a result inside the transcript, so a repeat can be replaced
// by a pointer the model can act on (`find_messages` searches the same text). The prefix is
// added at delivery and never participates in the byte comparison, so #7 of one call and #9 of
// another still compare equal when their bodies are identical.
//
// Red lines: a pointer may only cite a record that is still in the session (the last N tool
// outputs, newest first); find_messages output is never rewritten; a run_code transcript that
// called find_messages is never rewritten either, or the model could not read what it searched.
//
// Pointer targets are originals only: a delivery whose body was itself rewritten (pointer line or
// span replacement) is never cited, and among equal originals the earliest one wins. Citing a
// rewritten record would make find_messages return a pointer again — a citation chain that never
// reaches the text the model needs. A compressed delivery is the same case: the model saw a marker
// and a restore pointer, not the body, so it is not an original either.

import { ENVELOPE_PATTERNS, splitEnvelope } from './envelope.js';
import { splitProtectedSkill } from './skill-protect.js';

export { ENVELOPE_PATTERNS, splitEnvelope };

const SESSIONS = new Map();
const SESSION_LIMIT = 200;
const OCTET = '\n';
export const ADJACENT_DEDUPE_NOTICE = '与前步输出全部正文一致';

function normalizeCompareBody(body) {
  return body.replace(/[ \t\r\n]+$/, '');
}

/** Per-session ordinals and the recent raw bodies a pointer may cite. */
function stateOf(sessionId) {
  const key = typeof sessionId === 'string' && sessionId !== '' ? sessionId : '(no-session)';
  let state = SESSIONS.get(key);
  if (state === undefined) {
    state = { next: 1, recent: [], notices: 0 };
    SESSIONS.set(key, state);
    if (SESSIONS.size > SESSION_LIMIT) {
      const oldest = SESSIONS.keys().next();
      if (!oldest.done) SESSIONS.delete(oldest.value);
    }
  }
  return state;
}

/** Reset one session's ordinals (fixtures and a fresh session). */
export function resetSession(sessionId) {
  const key = typeof sessionId === 'string' && sessionId !== '' ? sessionId : '(no-session)';
  SESSIONS.delete(key);
}


/** The one marker a result's ordinal is written with. Deliberately rare: `#` reads as a Markdown heading. */
export function ordinalTag(ordinal) { return '⟦' + ordinal + '⟧'; }

/**
 * Number that position 1 of this body corresponds to, so a span converts to absolute file lines.
 * A numbered read renders a path header (and a blank line) before the first line, so the number of
 * the first numbered line is offset by its position; non-read bodies return null.
 */
function numberedStart(text) {
  const head = text.split('\n', 5);
  for (let at = 0; at < head.length; at += 1) {
    const hit = /^\s*(\d+):\s/.exec(head[at]);
    if (hit !== null) return Number(hit[1]) - at;
  }
  return null;
}
function bytesOf(text) { return Buffer.byteLength(text, 'utf8'); }

function pointerLine(ordinal, recent, span) {
  const absolute = typeof recent.startLine === 'number' && span !== undefined
    ? [recent.startLine + span[0] - 1, recent.startLine + span[1] - 1]
    : span;
  const where = absolute === undefined ? '' : ' lines ' + absolute[0] + '-' + absolute[1];
  const first = String((recent.lines && recent.lines[0]) || '').trim().slice(0, 60);
  return '[same as ' + ordinalTag(ordinal) + ' (tool result, ' + bytesOf(recent.text) + ' bytes' + where + (first === '' ? '' : ', starts "' + first + '"') + '); find_messages needle="' + ordinalTag(ordinal) + '" reads it]';
}

/** Longest contiguous line run of `lines` at position i that also starts in `recent.lines`. */
function bestRun(lines, i, recentLines, index) {
  const starts = index.get(lines[i]);
  if (starts === undefined) return null;
  let best = 0;
  let bestAt = -1;
  for (const j of starts) {
    let k = 0;
    while (i + k < lines.length && j + k < recentLines.length && lines[i + k] === recentLines[j + k]) k += 1;
    if (k > best) { best = k; bestAt = j; }
  }
  return best > 0 ? { length: best, at: bestAt } : null;
}

function charsIn(lines, from, count) {
  let total = 0;
  for (let at = from; at < from + count && at < lines.length; at += 1) total += lines[at].length + 1;
  return total;
}

/** Replace runs that repeat one recent body verbatim; returns the new lines and what was cited. */
function dedupeSpans(lines, recents, cfg) {
  let work = lines;
  let hits = 0;
  let saved = 0;
  for (const recent of recents) {
    const index = new Map();
    for (let j = 0; j < recent.lines.length; j += 1) {
      const line = recent.lines[j];
      if (line.trim() === '') continue;
      const found = index.get(line);
      if (found === undefined) index.set(line, [j]);
      else found.push(j);
    }
    if (index.size === 0) continue;
    const next = [];
    let changed = false;
    let i = 0;
    while (i < work.length) {
      const run = work[i].trim() === '' ? null : bestRun(work, i, recent.lines, index);
      if (run !== null && run.length >= cfg.dedupeMinLines && charsIn(work, i, run.length) >= cfg.dedupeMinChars) {
        const removed = charsIn(work, i, run.length);
        const cite = pointerLine(recent.ordinal, recent, [run.at + 1, run.at + run.length]);
        next.push(cite);
        saved += removed - cite.length;
        hits += 1;
        changed = true;
        i += run.length;
      } else {
        next.push(work[i]);
        i += 1;
      }
    }
    if (changed) work = next;
  }
  return { lines: work, hits, saved };
}

/**
 * Deliver one tool result: ordinal prefix, pointer dedupe, then the caller's shaping.
 * @param args text (raw), toolName, sessionId, cfg, skipDedupe
 * @returns { text, ordinal, deduped, hits, savedBytes }
 */
/** Allocate the one ordinal a tool result carries (null when the prefix is off). */
export function takeOrdinal(sessionId, cfg) {
  if (!cfg.ordinalPrefix) return null;
  const state = stateOf(sessionId);
  const ordinal = state.next;
  state.next += 1;
  return ordinal;
}
export function tagResult({ text, toolName, sessionId, cfg, skipDedupe, ordinal: given, rootCallId, dedupeEnabled, ordinalPrefix }) {
  const state = stateOf(sessionId);
  const useOrdinal = typeof ordinalPrefix === 'boolean' ? ordinalPrefix : cfg.ordinalPrefix;
  const ordinal = !useOrdinal ? null : (given === undefined || given === null ? state.next : given);
  if (ordinal !== null && (given === undefined || given === null)) state.next += 1;

  const env = splitEnvelope(text);
  const skillSplit = toolName === 'run_code' ? splitProtectedSkill(env.body, sessionId) : { prefix: '', suffix: env.body };
  const hasProtectedSkill = skillSplit.prefix !== '';
  const compareText = normalizeCompareBody(env.body);
  const compareLines = env.body.split(OCTET);
  let nextBody = env.body;
  let hits = 0;
  let savedBytes = 0;

  const dedupeFlag = typeof dedupeEnabled === 'boolean' ? dedupeEnabled : cfg.dedupeEnabled;
  const dedupeOn = dedupeFlag
    && skipDedupe !== true
    && toolName !== 'find_messages'
    && state.recent.length > 0
    && compareText.length > 0
    && bytesOf(compareText) >= cfg.dedupeMinBytes;
  if (dedupeOn) {
    if (hasProtectedSkill) {
      // Protected SKILL prefix in run_code: never replace the whole body with a pointer or
      // adjacent notice; only span-dedupe the trailing suffix when ordinalPrefix is enabled.
      const suffixText = skillSplit.suffix;
      if (useOrdinal && bytesOf(normalizeCompareBody(suffixText)) >= cfg.dedupeMinBytes) {
        const suffixLines = suffixText.split(OCTET);
        if (suffixLines.length <= 5000) {
          const others = (rootCallId === undefined ? state.recent : state.recent.filter((entry) => entry.root !== rootCallId))
            .filter((entry) => entry.pristine !== false)
            .reverse();
          const result = dedupeSpans(suffixLines, others, cfg);
          if (result.hits > 0) {
            const nextSuffix = result.lines.join(OCTET);
            nextBody = skillSplit.prefix + nextSuffix;
            hits = result.hits;
            savedBytes = Math.max(0, bytesOf(suffixText) - bytesOf(nextSuffix));
          }
        }
      }
    } else if (!useOrdinal) {
      // Strategy C (ordinalPrefix=false && dedupe=true): only compare against the immediately
      // preceding pristine body, whole-body exact match, preserving head/tail envelopes verbatim.
      const prev = state.recent[0];
      const sameCall = rootCallId !== undefined && prev !== undefined && prev.root === rootCallId;
      if (prev !== undefined && !sameCall && prev.pristine !== false && prev.compareText === compareText) {
        nextBody = ADJACENT_DEDUPE_NOTICE;
        savedBytes = Math.max(0, bytesOf(env.body) - bytesOf(nextBody));
        hits = 1;
      }
    } else {
      // Oldest first, so a repeat always cites the earliest original rather than the newest copy.
      const others = (rootCallId === undefined ? state.recent : state.recent.filter((entry) => entry.root !== rootCallId))
        .filter((entry) => entry.pristine !== false)
        .reverse();
      const whole = others.find((entry) => entry.compareText === compareText);
      if (whole !== undefined) {
        nextBody = pointerLine(whole.ordinal, whole, undefined);
        savedBytes = Math.max(0, bytesOf(env.body) - bytesOf(nextBody));
        hits = 1;
      } else if (compareLines.length <= 5000) {
        const result = dedupeSpans(compareLines, others, cfg);
        if (result.hits > 0) {
          nextBody = result.lines.join(OCTET);
          hits = result.hits;
          savedBytes = Math.max(0, bytesOf(env.body) - bytesOf(nextBody));
        }
      }
    }
  }
  const delivered = hits > 0 ? (env.head + nextBody + env.tail) : text;
  // `pristine` = this delivery showed the body verbatim, so a later pointer/match may cite it.
  const entry = {
    ordinal: ordinal === null ? '?' : ordinal,
    text: env.body,
    compareText,
    lines: compareLines,
    startLine: numberedStart(env.body),
    root: rootCallId,
    at: Date.now(),
    pristine: hits === 0,
  };
  state.recent.unshift(entry);
  const verbose = ordinal !== null && state.notices < (cfg.ordinalNoticeCount === undefined ? 3 : cfg.ordinalNoticeCount);
  if (verbose) state.notices += 1;
  while (state.recent.length > cfg.dedupeRecent) state.recent.pop();
  return { text: delivered, ordinal, verbose, hits, savedBytes, entry };
}
/**
 * Dedupe repeated blocks INSIDE one final output (run_code only). Envelopes (`head`/`tail`) and
 * any protected loaded SKILL prefix are stripped before matching, excluded from `saved`, and
 * reattached verbatim on delivery.
 */
export function dedupeWithin(text, cfg, opts = {}) {
  const minLines = Number.isInteger(cfg.intraDedupeMinLines) ? cfg.intraDedupeMinLines : 8;
  const minRuns = Number.isInteger(cfg.intraDedupeRepeatRuns) ? cfg.intraDedupeRepeatRuns : 4;
  const minChars = Number.isInteger(cfg.intraDedupeMinChars) ? cfg.intraDedupeMinChars : 400;
  const env = splitEnvelope(text);
  const skillSplit = opts?.toolName === 'run_code'
    ? splitProtectedSkill(env.body, opts.sessionId)
    : { prefix: '', suffix: env.body };
  const lines = skillSplit.suffix.split(OCTET);
  if (lines.length < minLines * 2) return { text, hits: 0, saved: 0 };
  const starts = new Map();
  const out = [];
  let hits = 0;
  let saved = 0;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    // Consecutive identical lines are the common case (PTC lists content line by line):
    // collapse the run to one line plus a count. Empty lines are left alone.
    if (line.trim() !== '') {
      let run = 1;
      while (i + run < lines.length && lines[i + run] === line) run += 1;
      if (run >= minRuns) {
        const cite = '[same line above, repeated ' + (run - 1) + ' more time(s)]';
        if (charsIn(lines, i + 1, run - 1) >= cite.length + 20) {
          out.push(line, cite);
          saved += charsIn(lines, i + 1, run - 1) - cite.length;
          hits += 1;
          i += run;
          continue;
        }
      }
    }
    let best = 0;
    if (line.trim() !== '') {
      const seen = starts.get(line);
      if (seen !== undefined) {
        for (const j of seen) {
          let k = 0;
          while (i + k < lines.length && j + k < i && lines[i + k] === lines[j + k]) k += 1;
          if (k > best) best = k;
        }
      }
    }
    if (best >= minLines && charsIn(lines, i, best) >= minChars) {
      const first = String(lines[i]).trim().slice(0, 60);
      const cite = '[same as an earlier block in this output: ' + best + ' lines, starts "' + first + '"]';
      out.push(cite);
      saved += charsIn(lines, i, best) - cite.length;
      hits += 1;
      i += best;
      continue;
    }
    if (line.trim() !== '') {
      if (!starts.has(line)) starts.set(line, []);
      const seen = starts.get(line);
      seen.push(i);
      if (seen.length > 200) seen.shift();
    }
    out.push(line);
    i += 1;
  }
  if (hits === 0) return { text, hits: 0, saved: 0 };
  const nextSuffix = out.join(OCTET);
  const bodySaved = Math.max(0, bytesOf(skillSplit.suffix) - bytesOf(nextSuffix));
  return { text: env.head + skillSplit.prefix + nextSuffix + env.tail, hits, saved: bodySaved };
}

export default { tagResult, resetSession, dedupeWithin, splitEnvelope, ENVELOPE_PATTERNS, ADJACENT_DEDUPE_NOTICE };
