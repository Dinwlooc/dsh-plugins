// lib/shaping/compress.js — oversized tool-result compression (the dsh-file-ops host).
//
// Why here: compression is output shaping, the same layer that already owns .md/.gd outlines and
// the grep index. One read result must not have two rewriters (the old reader plugins moved their
// shaping here for exactly that reason). The pure algorithm lives in ../compress.js; this file owns
// the host wiring: threshold, spill, content-addressed marker, restore registry.
//
// Red lines: replace nothing unless the spill of the full original succeeded (reversibility is a
// precondition, not an option); never shape a PTC program value; never touch nested calls, `read`,
// or the restore tool itself; a failed gate passes the original through untouched.
import crypto from 'node:crypto';
import { buildCandidate, effectiveMinBytes, estTokens, fmtInt, utf8Bytes } from '../compress.js';
import { noteDispose, noteInstance, noteAdoption, noteAttempt, noteDedupe, noteError, noteSkip, noteSpillFailure, noteRestore, FEATURES, setFeatures } from './telemetry.js';
import { tagResult, dedupeWithin, splitEnvelope } from './dedupe.js';
import { isShapedOutput, isSkillLoad } from './register.js';
import { rememberSkillBlocks, splitProtectedSkill } from './skill-protect.js';

export const COMPRESS_DEFAULTS = Object.freeze({
  enabled: true,
  minBytes: 1400,
  errorMinBytes: 6000,
  minSavingBytes: 500,
  keepRatioMax: 0.72,
  maxLines: 240,
  headLines: 140,
  tailLines: 80,
  tabularHeadRows: 60,
  tabularTailRows: 40,
  tabularStrideSamples: 50,
  longLineChars: 420,
  jsonMaxParseBytes: 524288,
  jsonlMinLines: 8,
  noticeFullTrailerCount: 3,
  dedupeEnabled: true,
  dedupeRecent: 20,
  dedupeMinLines: 8,
  dedupeMinChars: 400,
  dedupeMinBytes: 400,
  intraDedupe: true,
  intraDedupeMinBytes: 4000,
  intraDedupeMinLines: 8,
  intraDedupeMinChars: 400,
  intraDedupeRepeatRuns: 4,
  restoreWindow: 8000,
  restoreWindowMax: 64000,
  originalKeep: 160,
  ordinalNoticeCount: 3,
  ordinalPrefix: true,
  templateFold: true,
  templateMinLines: 12,
  templateHeadSamples: 2,
  templateTailSamples: 1,
  templateMaxSlots: 4,
  templateMinStaticRatio: 0.5,
  templateMinSavingBytes: 300,
});

/** Tools whose result is the information path: never compressed (read and skill stay raw for their reader). */
const COMPRESS_EXEMPT = new Set(['read', 'restore_tool_output', 'skill']);
/** Tools that must never be turned into a pointer or tagged: recovery and skill paths themselves. */
const DEDUPE_EXEMPT = new Set(['restore_tool_output', 'find_messages', 'skill']);

/** run_code executions whose transcript already read find_messages: never dedupe those. */
const FIND_MESSAGES_ROOTS = new Set();

function rememberFindMessages(rootCallId) {
  FIND_MESSAGES_ROOTS.add(rootCallId);
  while (FIND_MESSAGES_ROOTS.size > 200) {
    const oldest = FIND_MESSAGES_ROOTS.values().next();
    if (oldest.done) break;
    FIND_MESSAGES_ROOTS.delete(oldest.value);
  }
}

/** The session an ordinal belongs to; undefined keeps the '(no-session)' bucket. */
function sessionIdOf(agent) {
  const id = agent?.session?.header?.id ?? agent?.session?.id;
  return typeof id === 'string' && id !== '' ? id : undefined;
}


/** The ordinal line: a rare marker, with the metadata disclaimer on the first few of a session. */
function ordinalLine(ordinal, verbose) {
  const tag = '⟦' + ordinal + '⟧';
  if (verbose !== true) return tag;
  return tag + ' metadata, not content: every tool result carries one; find_messages needle="' + tag + '" reads the body';
}
/** Merge stored config over the defaults: junk values fall back, never throw. */
export function normalizeCompress(raw) {
  const c = raw !== null && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const [key, fallback] of Object.entries(COMPRESS_DEFAULTS)) {
    const value = c[key];
    if (typeof fallback === 'boolean') out[key] = typeof value === 'boolean' ? value : fallback;
    else if (key === 'keepRatioMax' || key === 'templateMinStaticRatio') {
      out[key] = typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 1 ? value : fallback;
    } else if (key === 'templateMinLines') {
      out[key] = Number.isInteger(value) && value >= 2 ? value : fallback;
    } else if (key === 'templateMaxSlots') {
      out[key] = Number.isInteger(value) && value >= 1 ? value : fallback;
    } else {
      out[key] = Number.isInteger(value) && value >= 0 ? value : fallback;
    }
  }
  return out;
}

const ORIGINALS = new Map();
const ORIGINALS_LIMIT = COMPRESS_DEFAULTS.originalKeep;

function rememberOriginal(id, record) {
  if (ORIGINALS.has(id)) ORIGINALS.delete(id);
  ORIGINALS.set(id, record);
  while (ORIGINALS.size > ORIGINALS_LIMIT) {
    const oldest = ORIGINALS.keys().next();
    if (oldest.done) break;
    ORIGINALS.delete(oldest.value);
  }
}

/** Content-addressed id: the same original always yields the same marker. */
export function contentId(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 12);
}

function textOf(decision) {
  const content = decision?.content;
  if (!Array.isArray(content) || content.length !== 1) return null;
  const block = content[0];
  if (block === null || typeof block !== 'object' || block.type !== 'text' || typeof block.text !== 'string') return null;
  return block.text;
}

async function spillOriginal(ctx, agent, toolName, callId, text) {
  const store = typeof ctx.get === 'function' ? ctx.get('spillStore') : undefined;
  if (store === undefined || store === null || typeof store.saveText !== 'function') return undefined;
  const sessionId = agent?.session?.header?.id ?? agent?.session?.id;
  if (typeof sessionId !== 'string' || sessionId === '') return undefined;
  try {
    const ref = await store.saveText({
      owner: { sessionId },
      source: { kind: 'tool', toolName, callId, label: 'result' },
      suggestedName: toolName + '.txt',
      content: text,
    });
    return ref && typeof ref.locator === 'string' ? ref : undefined;
    } catch (error) {
      noteError(String((error && error.message) || error));
    return undefined;
  }
}

/** Reversibility trailer: the id is content-addressed, the locator is the second channel. */
function marker({ id, candidate, locator, hint, verbose, stats }) {
  const head = candidate.lossless ? 'losslessly re-encoded' : 'compressed';
  const pct = Math.round((1 - candidate.after / candidate.before) * 100);
  if (!verbose) {
    return '[' + id + ' ' + head + ': ' + fmtInt(candidate.before) + ' -> ' + fmtInt(candidate.after) + ' bytes. restore: restore_tool_output id="' + id + '" | full: ' + locator + ']';
  }
  const shape = [];
  if (stats && !candidate.lossless) {
    if (stats.omittedItems > 0) shape.push('+' + fmtInt(stats.omittedItems) + ' array items');
    if (stats.omittedKeys > 0) shape.push('+' + fmtInt(stats.omittedKeys) + ' object keys');
    if (stats.trimmedStrings > 0) shape.push(fmtInt(stats.trimmedStrings) + ' long strings trimmed');
  }
  const bits = ['[' + id + ' ' + head + ': ' + fmtInt(candidate.before) + ' -> ' + fmtInt(candidate.after) + ' bytes (~' + pct + '% smaller)'
    + (candidate.lossless ? ', zero information loss' : '')
    + (shape.length > 0 ? '. Omitted: ' + shape.join(', ') : '')
    + '. The complete original is recoverable, not lost: call restore_tool_output id="' + id + '" (paged by offset/limit), or read it at ' + locator + '.'
    + (hint ? ' ' + hint : '') + ']'];
  return bits.join('');
}
/** Trailer for the dedupe-only path (no compression candidate passed its gates). */
function duplicateMarker({ id, hits, locator, verbose }) {
  const base = '[' + id + ' deduplicated: ' + hits + ' repeated block(s) replaced';
  if (!verbose) return base + ' | restore: restore_tool_output id="' + id + '" | full: ' + locator + ']';
  return base + '. The complete original is recoverable, not lost: call restore_tool_output id="' + id + '" (paged by offset/limit), or read it at ' + locator + '.]';
}

/**
 * Install the compression arms. Two delivery paths cover every oversized result:
 *   - `tools/post-execute` (prepended, then `next()`) for a native single-text result;
 *   - `tools/ptc-dispatch-log` for a PTC sub-dispatch, where only the durable log copy is
 *     reshaped and the program's own value stays byte-identical.
 * Shared decision: threshold -> candidate -> spill -> marker; any step that cannot finish
 * returns null and the caller keeps the original.
 * @param ctx plugin context
 * @param raw stored compression config
 * @returns disposer
 */
export function installCompression(ctx, raw) {
  const rawObj = raw !== null && typeof raw === 'object' ? raw : {};
  const cfg = normalizeCompress(rawObj);
  setFeatures(
    {
      compression: cfg.enabled,
      dedupe: cfg.dedupeEnabled,
      intraDedupe: cfg.intraDedupe,
      ordinalPrefix: cfg.ordinalPrefix,
    },
    {
      compression: typeof rawObj.enabled === 'boolean' ? 'config' : 'default',
      dedupe: typeof rawObj.dedupeEnabled === 'boolean' ? 'config' : 'default',
      intraDedupe: typeof rawObj.intraDedupe === 'boolean' ? 'config' : 'default',
      ordinalPrefix: typeof rawObj.ordinalPrefix === 'boolean' ? 'config' : 'default',
    },
  );
  if (typeof ctx?.on !== 'function') return () => {};
  noteInstance();
  let released = false;
  let adopted = 0;

  async function shapeOne({ text, source, toolName, isError, agent, callId, sessionId }) {
    if (typeof text !== 'string' || text.length === 0) return null;
    if (COMPRESS_EXEMPT.has(toolName)) return null;
    if (isShapedOutput(text) || isShapedOutput(source)) return null;
    const intraOn = toolName === 'run_code' && FEATURES.intraDedupe === true;
    const compOn = FEATURES.compression === true;
    if (!intraOn && !compOn) return null;
    noteAttempt(toolName);
    const original = typeof source === 'string' && source.length > 0 ? source : text;
    // Intra-output dedupe (run_code only): contiguous blocks repeated inside ONE final output.
    // Protected SKILL prefixes are preserved byte-for-byte; only the trailing suffix is eligible.
    const wEnv0 = splitEnvelope(text);
    const skill0 = toolName === 'run_code' ? splitProtectedSkill(wEnv0.body, sessionId) : { prefix: '', suffix: wEnv0.body };
    const intra = intraOn && utf8Bytes(skill0.suffix) >= cfg.intraDedupeMinBytes
      ? dedupeWithin(text, cfg, { sessionId, toolName })
      : { text, hits: 0, saved: 0 };
    const wEnv = splitEnvelope(intra.text);
    const skill = toolName === 'run_code' ? splitProtectedSkill(wEnv.body, sessionId) : { prefix: '', suffix: wEnv.body };
    const working = skill.suffix;
    const threshold = effectiveMinBytes(isError ? cfg.errorMinBytes : cfg.minBytes, cfg.minSavingBytes, cfg.keepRatioMax);
    const candidate = compOn && utf8Bytes(working) > threshold ? buildCandidate(working, cfg) : null;
    if (candidate === null && intra.hits === 0) { noteSkip(); return null; }
    const ref = await spillOriginal(ctx, agent, toolName, callId, original);
    if (ref === undefined) { noteSpillFailure(); return null; }
    const id = contentId(original);
    const verbose = adopted < cfg.noticeFullTrailerCount;
    const trailer = candidate !== null
      ? marker({ id, candidate, locator: ref.locator, hint: ref.retrievalHint || '', verbose, stats: candidate.stats })
      : duplicateMarker({ id, hits: intra.hits, locator: ref.locator, verbose });
    const leadSep = candidate !== null && skill.prefix !== '' && !candidate.text.startsWith('\n')
      ? ((/^\r?\n/.exec(working) || [''])[0])
      : '';
    const shapedSuffix = (candidate !== null ? leadSep + candidate.text : working) + '\n\n' + trailer;
    const finalText = wEnv.head + skill.prefix + shapedSuffix + wEnv.tail;
    const beforeTokenText = skill.prefix !== '' ? skill0.suffix : text;
    const afterTokenText = skill.prefix !== '' ? shapedSuffix : finalText;
    if (estTokens(afterTokenText) >= estTokens(beforeTokenText)) { noteSkip(); return null; }
    adopted += 1;
    if (intra.hits > 0) noteDedupe(intra.saved);
    rememberOriginal(id, { text: original, locator: ref.locator, toolName, at: Date.now() });
    noteAdoption({ toolName, id, before: utf8Bytes(original), after: utf8Bytes(finalText), lossless: candidate !== null && candidate.lossless === true, locator: ref.locator });
    return finalText;
  }


  /** Ordinal + dedupe + shaping for one text block: the order the model reads it in. */
  async function deliverText({ text, toolName, isError, agent, callId, sessionId, rootCallId, ordinal }) {
    if (typeof text !== 'string' || text.length === 0) return null;
    if (DEDUPE_EXEMPT.has(toolName)) return null;
    const compOn = FEATURES.compression === true;
    const dedupeOn = FEATURES.dedupe === true;
    const intraOn = FEATURES.intraDedupe === true;
    const ordinalOn = FEATURES.ordinalPrefix === true;
    if (!compOn && !dedupeOn && !(intraOn && toolName === 'run_code')) return null;
    let body = text;
    let allocatedOrdinal = null;
    let verboseOrdinal = false;
    let entry;
    if (dedupeOn) {
      const skipDedupe = rootCallId !== undefined && FIND_MESSAGES_ROOTS.has(rootCallId);
      const tagged = tagResult({
        text,
        toolName,
        sessionId,
        cfg,
        skipDedupe,
        ordinal,
        rootCallId,
        dedupeEnabled: true,
        ordinalPrefix: ordinalOn,
      });
      if (tagged.hits > 0) noteDedupe(tagged.savedBytes);
      body = tagged.text;
      allocatedOrdinal = tagged.ordinal;
      verboseOrdinal = tagged.verbose;
      entry = tagged.entry;
    }
    if (!COMPRESS_EXEMPT.has(toolName)) {
      const shaped = await shapeOne({ text: body, source: text, toolName, isError, agent, callId, sessionId });
      if (shaped !== null) {
        body = shaped;
        // A compressed delivery showed a marker and a restore pointer, not the body, so it must
        // never become a dedupe source: a later span read would cite text the model never saw,
        // and find_messages would hand back the marker again.
        if (entry !== undefined) entry.pristine = false;
      }
    }
    if (body === text && allocatedOrdinal === null) return null;
    return { text: body, ordinal: allocatedOrdinal, verbose: verboseOrdinal };

  }
  const disposers = [];
  disposers.push(ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next();
    try {
      if (isSkillLoad(exec)) {
        if (decision?.kind === 'accept' && result?.isError !== true) {
          const skillBlocks = Array.isArray(decision.content) ? decision.content : (Array.isArray(result?.content) ? result.content : null);
          if (skillBlocks !== null) rememberSkillBlocks(sessionIdOf(exec?.agent), skillBlocks);
        }
        return decision;
      }
      if (!decision || decision.kind !== 'accept') return decision;
      if (Object.prototype.hasOwnProperty.call(decision, 'value')) return decision;
      if (exec?.parent !== undefined) return decision;
      // The model-visible surface is decision.content when a listener supplied it, else the
      // settled result content (run_code: program stdout + returned value, one block each).
      // Shaping here is what actually reaches the model; the program value stays untouched.
      const blocks = Array.isArray(decision.content) ? decision.content : (Array.isArray(result?.content) ? result.content : null);
      if (blocks === null || blocks.length === 0) return decision;
      const toolName = typeof exec?.name === 'string' ? exec.name : '';
      const sessionId = sessionIdOf(exec?.agent);
      const rootCallId = exec?.rootCallId;
      let touched = false;
      let prefixed = false;
      let ordinal;
      const shapedBlocks = [];
      for (const block of blocks) {
        if (block === null || typeof block !== 'object' || block.type !== 'text' || typeof block.text !== 'string') { shapedBlocks.push(block); continue; }
        const delivered = await deliverText({ text: block.text, toolName, isError: result?.isError === true, agent: exec?.agent, callId: exec?.callId, sessionId, rootCallId, ordinal });
        if (delivered === null) { shapedBlocks.push(block); continue; }
        if (ordinal === undefined) ordinal = delivered.ordinal;
        const body = delivered.ordinal !== null && prefixed === false ? ordinalLine(delivered.ordinal, delivered.verbose) + '\n' + delivered.text : delivered.text;
        prefixed = true;
        touched = true;
        shapedBlocks.push({ type: 'text', text: body });
      }
      return touched ? Object.assign({}, decision, { content: shapedBlocks }) : decision;
    } catch (error) {
      noteError(String((error && error.message) || error));
      return decision;
    }
  }, { prepend: true }));

  // PTC sub-dispatches: a nested call inside run_code is never rewritten.
  // The program's value and the durable log copy must both stay byte-identical, or the
  // model would read a shaped version of what the program actually received.
  // Only bookkeeping runs here: a run_code whose transcript searched the conversation
  // must not have its own (top-level) result replaced by a pointer.
  disposers.push(ctx.on('tools/ptc-dispatch-log', async (dispatch, next) => {
    const blocks = await next();
    try {
      const toolName = typeof dispatch?.name === 'string' ? dispatch.name : '';
      const rootCallId = dispatch?.exec?.rootCallId;
      if (toolName === 'find_messages' && rootCallId !== undefined) rememberFindMessages(rootCallId);
      if ((isSkillLoad(dispatch) || isSkillLoad(dispatch?.exec)) && dispatch?.isError !== true) {
        rememberSkillBlocks(sessionIdOf(dispatch?.agent ?? dispatch?.exec?.agent), blocks);
      }
    } catch (error) {
      noteError(String((error && error.message) || error));
    }
    return blocks;
  }));

  return () => {
    if (!released) { released = true; noteDispose(); }
    for (const dispose of disposers) { try { dispose(); } catch { /* keep going */ } }
  };
}

/**
 * Read back one compressed original by its content id.
 * @param {object} args id (required), offset, limit
 * @returns window of the original text with a paging contract
 */
export function restoreOriginal({ id, offset, limit } = {}) {
  const key = typeof id === 'string' ? id.trim() : '';
  const record = key === '' ? undefined : ORIGINALS.get(key);
  if (record === undefined) {
    return {
      ok: false,
      code: 'UNKNOWN_ID',
      message: 'no original held under id "' + key + '" in this process. The marker carries a locator: read that file, or re-run the producing call.',
    };
  }
  const total = record.text.length;
  const start = Number.isInteger(offset) && offset >= 0 ? Math.min(offset, total) : 0;
  const size = Number.isInteger(limit) && limit > 0 ? Math.min(limit, COMPRESS_DEFAULTS.restoreWindowMax) : COMPRESS_DEFAULTS.restoreWindow;
  const end = Math.min(total, start + size);
  noteRestore();
  return {
    ok: true,
    id: key,
    tool: record.toolName,
    totalChars: total,
    offset: start,
    hasMore: end < total,
    locator: record.locator,
    text: record.text.slice(start, end),
  };
}
