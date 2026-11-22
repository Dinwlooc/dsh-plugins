// lib/transcript.js — select messages out of a live session and render them as file text.
// Pure: the caller passes the Session and the selector; nothing here touches disk.
// Roles come from the session event type, so an event allowlist — not the data shape — is the contract.
import { blockLines, need, replaceLines } from './core.js';

const ROLES = {
  'user/message': 'user',
  'assistant/message': 'assistant',
  'system/message': 'system',
  'developer/message': 'developer',
  'tool/result': 'tool',
};

export const KNOWN_ROLES = ['user', 'assistant', 'system', 'developer', 'tool'];
export const DEFAULT_ROLES = ['user', 'assistant', 'tool'];

export function eventRole(type) {
  return Object.prototype.hasOwnProperty.call(ROLES, type) ? ROLES[type] : null;
}

/** Flatten one session message to plain text; parts that are not text contribute nothing. */
export function messageText(message) {
  if (typeof message === 'string') return message;
  if (!message || typeof message !== 'object') return '';
  const content = message.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const parts = [];
    for (const part of content) {
      if (typeof part === 'string') { if (part.length > 0) parts.push(part); continue; }
      if (part && part.type === 'text' && typeof part.text === 'string' && part.text.length > 0) parts.push(part.text);
    }
    return parts.join('\n');
  }
  if (typeof message.text === 'string') return message.text;
  return '';
}

/**
 * The surface is the post-compaction view of the conversation: seqs whose messages are still
 * visible to the model. Fall back to the whole log only when the session exposes no surface.
 */
export function surfaceEvents(session) {
  const out = [];
  const surface = session && session.surface;
  const nodes = surface && Array.isArray(surface.nodes) ? surface.nodes : null;
  // Only a session that exposes no surface at all falls back to the raw log; an empty surface means
  // the model sees nothing, and showing it the whole log instead would break that contract.
  if (nodes && typeof session.eventAt === 'function') {
    for (const seq of nodes) {
      const event = session.eventAt(seq);
      if (event) out.push({ seq: typeof event.seq === 'number' ? event.seq : seq, event });
    }
    return out;
  }
  const all = session && typeof session.snapshotEvents === 'function' ? session.snapshotEvents() : [];
  for (let at = 0; at < all.length; at += 1) {
    const event = all[at];
    if (event) out.push({ seq: typeof event.seq === 'number' ? event.seq : at, event });
  }
  return out;
}

function deriveOf(session) {
  if (session && typeof session.deriveEventMessage === 'function') return (event) => session.deriveEventMessage(event);
  return (event) => (event ? event.data : undefined);
}

const FROM_KINDS = { last_tool: 'tool', last_user: 'user', last_human: 'user', last_assistant: 'assistant', last_error: 'tool' };

/** Harness notices ride in as user messages: bracket-tagged one-liners and runtime context. */
const HARNESS_NOTICE = /^(\[[a-z0-9_-]+\]|<system-reminder|time sampled |current runtime context|the user changed the approval policy|you have \d+ new message|a user may also invoke)/i;
export function isHarnessNotice(text) { return HARNESS_NOTICE.test(String(text || '').trim()); }
export const KNOWN_FROM = Object.keys(FROM_KINDS);

/** A failed tool result: the host flags it, or the text opens with an error marker. */
function isErrorResult(event, message) {
  const data = event && event.data;
  const flagged = (data && (data.isError === true || data.is_error === true))
    || (message && message.isError === true)
    || (data && data.message && data.message.isError === true);
  if (flagged) return true;
  const text = messageText(message);
  return /^\s*error[:!]/i.test(text) || text.indexOf('ToolCallError') >= 0;
}

/** Pick visible text by what it is (`from` + `back`), else by role / literal text / count. */
export function selectMessages(session, options) {
  const opts = options || {};
  const kind = typeof opts.from === 'string' && opts.from.length > 0 ? opts.from : null;
  need(kind === null || Object.prototype.hasOwnProperty.call(FROM_KINDS, kind), 'unknown from: ' + kind + ' (known: ' + KNOWN_FROM.join(', ') + ')');
  const roles = kind !== null ? [FROM_KINDS[kind]] : (Array.isArray(opts.role) && opts.role.length > 0 ? opts.role : DEFAULT_ROLES);
  for (const role of roles) {
    need(KNOWN_ROLES.indexOf(role) >= 0, 'unknown role: ' + role + ' (known: ' + KNOWN_ROLES.join(', ') + ')');
  }
  const contains = typeof opts.contains === 'string' && opts.contains.length > 0 ? opts.contains : null;
  const limit = Number.isInteger(opts.last) && opts.last > 0 ? opts.last : 1;
  const back = Number.isInteger(opts.back) && opts.back > 0 ? opts.back : 1;
  const seqExact = Number.isInteger(opts.seq) ? opts.seq : null;
  const derive = deriveOf(session);

  const blocks = [];
  const anchored = kind === 'last_tool' || kind === 'last_error';
  const entries = anchored && seqExact === null ? stepAnchoredEntries(session) : surfaceEvents(session);
  for (const entry of entries) {
    const role = eventRole(entry.event.type);
    if (role === null || roles.indexOf(role) < 0) continue;
    const message = derive(entry.event);
    if (seqExact !== null && entry.seq !== seqExact) continue;
    if (kind === 'last_error' && !isErrorResult(entry.event, message)) continue;
    if (kind === 'last_human' && isHarnessNotice(messageText(message))) continue;
    const text = messageText(message);
    if (text.length === 0) continue;
    if (contains !== null && text.indexOf(contains) < 0) continue;
    blocks.push({ seq: entry.seq, role, text });
  }
  if (seqExact !== null) {
    return { blocks: blocks, matched: blocks.length, candidates: blocks };
  }
  if (kind !== null) {
    const pick = blocks.length >= back ? [blocks[blocks.length - back]] : [];
    return { blocks: pick, matched: blocks.length, candidates: blocks };
  }
  const kept = blocks.slice(Math.max(0, blocks.length - limit));
  return { blocks: kept, matched: blocks.length, candidates: blocks };
}

/** Entries the reverse selectors may see: everything before the newest assistant message, so the
 *  current step's own tool results neither shift `back` nor get picked up by `from`. */
export function stepAnchoredEntries(session) {
  const entries = surfaceEvents(session);
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (eventRole(entries[i].event.type) === 'assistant') return entries.slice(0, i);
  }
  return entries;
}

/** Search visible messages for a literal or regex needle; each hit carries seq, role and line number. */
export function searchMessages(session, options) {
  const opts = options || {};
  const needle = typeof opts.needle === 'string' && opts.needle.length > 0 ? opts.needle : null;
  need(needle !== null, 'needle is required');
  const kind = typeof opts.from === 'string' && opts.from.length > 0 ? opts.from : null;
  need(kind === null || Object.prototype.hasOwnProperty.call(FROM_KINDS, kind), 'unknown from: ' + kind + ' (known: ' + KNOWN_FROM.join(', ') + ')');
  const roles = kind !== null ? [FROM_KINDS[kind]] : (Array.isArray(opts.role) && opts.role.length > 0 ? opts.role : DEFAULT_ROLES);
  const re = opts.regex === true ? new RegExp(needle) : null;
  const limit = Number.isInteger(opts.limit) && opts.limit > 0 ? opts.limit : 20;
  const derive = deriveOf(session);
  const hits = [];
  let scanned = 0;
  for (const entry of surfaceEvents(session)) {
    const role = eventRole(entry.event.type);
    if (role === null || roles.indexOf(role) < 0) continue;
    const message = derive(entry.event);
    if (kind === 'last_error' && !isErrorResult(entry.event, message)) continue;
    if (kind === 'last_human' && isHarnessNotice(messageText(message))) continue;
    const text = messageText(message);
    if (text.length === 0) continue;
    scanned += 1;
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const matched = re !== null ? re.test(lines[i]) : lines[i].indexOf(needle) >= 0;
      if (!matched) continue;
      hits.push({ seq: entry.seq, role, line: i + 1, lines: lines.length, text: lines[i] });
    }
  }
  return { hits: hits.slice(0, limit), total: hits.length, scanned, limit };
}

/** Expand one message by seq, optionally a 1-based line window. */
export function readMessage(session, options) {
  const opts = options || {};
  need(Number.isInteger(opts.seq), 'seq is required');
  const derive = deriveOf(session);
  for (const entry of surfaceEvents(session)) {
    if (entry.seq !== opts.seq) continue;
    const role = eventRole(entry.event.type);
    const text = messageText(derive(entry.event));
    const lines = text.split('\n');
    const start = Number.isInteger(opts.start) && opts.start > 0 ? opts.start : 1;
    const end = Number.isInteger(opts.end) && opts.end >= start ? opts.end : lines.length;
    return { seq: entry.seq, role, total: lines.length, start, end, lines: lines.slice(start - 1, end) };
  }
  return null;
}

export function formatBlocks(blocks, provenance) {
  return blocks
    .map((block) => (provenance ? '<!-- seq ' + block.seq + ' ' + block.role + ' -->\n' : '') + block.text)
    .join('\n\n');
}

/**
 * Land a rendered block in the current file text. Every mode but `append` is a line-range operation:
 * lines start..end are cut and the block inserted there, so the old text is never restated.
 */
export function splice(existing, text, mode, options) {
  const opts = options || {};
  const current = typeof existing === 'string' ? existing : '';
  if (mode === 'append') {
    if (current.length === 0) return text;
    return current.endsWith('\n') ? current + text : current + '\n' + text;
  }
  const block = blockLines(text);
  if (mode === 'insert') {
    need(Number.isInteger(opts.line), 'insert needs line');
    const at = opts.line;
    return replaceLines(current, Math.max(1, at), Math.max(1, at) - 1, block).text;
  }
  need(Number.isInteger(opts.start) && Number.isInteger(opts.end), 'overwrite needs integer start and end');
  return replaceLines(current, opts.start, opts.end, block).text;
}
