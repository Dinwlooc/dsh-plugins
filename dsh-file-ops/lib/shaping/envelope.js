// lib/shaping/envelope.js — unified head/tail envelope table & splitter.

/**
 * Default envelope recognition table: leading/trailing host or plugin wrappers that are NOT
 * part of the body, must not participate in dedupe matching/saving, and must be restored verbatim.
 */
export const ENVELOPE_PATTERNS = Object.freeze({
  head: Object.freeze([
    // Ordinal line prepended by dsh-file-ops: `⟦n⟧` or `⟦n⟧ metadata, not content: ...`
    /^⟦\d+⟧(?: metadata, not content:[^\r\n]*)?(?:\r?\n|$)/,
  ]),
  tail: Object.freeze([
    // Host partial-sandbox notice appended at the end of tool output (preserves leading separator & trailing whitespace)
    /(?:(?:\r?\n[ \t]*)+|[ \t]+|^)File sandbox enforcement is partial on this host\.[ \t]*(?:\r?\n[ \t]*)*$/,
  ]),
});

/**
 * Split text into `{ head, body, tail }` envelopes using `patterns`.
 * Only matches at the very start (`head`) or very end (`tail`); middle text is never touched.
 */
export function splitEnvelope(text, patterns = ENVELOPE_PATTERNS) {
  if (typeof text !== 'string' || text.length === 0) return { head: '', body: '', tail: '' };
  let work = text;
  let head = '';
  const headRules = Array.isArray(patterns?.head) ? patterns.head : [];
  let matchedHead = true;
  let guard = 0;
  while (matchedHead && guard < 16) {
    matchedHead = false;
    guard += 1;
    for (const rule of headRules) {
      const m = rule.exec(work);
      if (m !== null && m[0].length > 0) {
        head += m[0];
        work = work.slice(m[0].length);
        matchedHead = true;
        break;
      }
    }
  }
  let tail = '';
  const tailRules = Array.isArray(patterns?.tail) ? patterns.tail : [];
  let matchedTail = true;
  guard = 0;
  while (matchedTail && guard < 16) {
    matchedTail = false;
    guard += 1;
    for (const rule of tailRules) {
      const m = rule.exec(work);
      if (m !== null && m[0].length > 0) {
        tail = m[0] + tail;
        work = work.slice(0, work.length - m[0].length);
        matchedTail = true;
        break;
      }
    }
  }
  return { head, body: work, tail };
}
