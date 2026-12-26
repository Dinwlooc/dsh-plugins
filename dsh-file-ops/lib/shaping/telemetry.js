// lib/shaping/telemetry.js — counters for the compression arm (panel + fixtures).
//
// One process-wide record: the settings panel reads it over the plugin's own JSON route,
// fixtures read it directly. Nothing here decides anything — the shaping code reports.
// Every field is a number or a plain value so a snapshot can cross the web boundary.

// The record lives on a global symbol, not in this module: a bundle reload re-runs apply while the
// module graph may be re-imported, and a module-level record then splits between the instance that
// serves the panel route and the instance that shapes results — the panel kept showing the meter of
// a previous instance (uptime never reset, counts continued while the code was new).
const KEY = Symbol.for('dsh-file-ops/telemetry/v1');
export const FEATURE_IDS = Object.freeze([
  'mdOutline',
  'gdOutline',
  'verifyRegion',
  'grepSummary',
  'compression',
  'dedupe',
  'intraDedupe',
  'ordinalPrefix',
]);
export const FEATURE_DEFAULTS = Object.freeze({
  mdOutline: true,
  gdOutline: true,
  verifyRegion: true,
  grepSummary: true,
  compression: true,
  dedupe: true,
  intraDedupe: true,
  ordinalPrefix: true,
});

const SHARED = globalThis[KEY] ?? (globalThis[KEY] = {
  startedAt: Date.now(),
  applies: 0,
  live: 0,
  runtime: { enabled: true },
  features: { ...FEATURE_DEFAULTS },
  featureSources: Object.fromEntries(FEATURE_IDS.map((id) => [id, 'default'])),
  stats: {
    attempts: 0, adopted: 0, skipped: 0, spillFails: 0, restores: 0,
    bytesBefore: 0, bytesAfter: 0, lossless: 0, dedupeHits: 0, dedupeSavedBytes: 0,
    byTool: new Map(), lastError: null, recent: [],
  },
});

// A record written by an earlier build may predate a field; fill the gaps instead of emitting NaN.
if (typeof SHARED.applies !== 'number') SHARED.applies = 0;
if (typeof SHARED.live !== 'number') SHARED.live = 0;
if (typeof SHARED.instances === 'number' && SHARED.applies === 0) SHARED.applies = SHARED.instances;
if (!SHARED.features || typeof SHARED.features !== 'object') {
  SHARED.features = { ...FEATURE_DEFAULTS };
  if (SHARED.runtime && typeof SHARED.runtime.enabled === 'boolean') {
    SHARED.features.compression = SHARED.runtime.enabled;
  }
} else {
  for (const id of FEATURE_IDS) {
    if (typeof SHARED.features[id] !== 'boolean') SHARED.features[id] = FEATURE_DEFAULTS[id];
  }
}
if (!SHARED.featureSources || typeof SHARED.featureSources !== 'object') {
  SHARED.featureSources = {};
}
for (const id of FEATURE_IDS) {
  if (typeof SHARED.featureSources[id] !== 'string') SHARED.featureSources[id] = 'default';
}
if (!SHARED.runtime || typeof SHARED.runtime !== 'object') SHARED.runtime = {};
const enabledDesc = Object.getOwnPropertyDescriptor(SHARED.runtime, 'enabled');
if (!enabledDesc || typeof enabledDesc.get !== 'function') {
  Object.defineProperty(SHARED.runtime, 'enabled', {
    configurable: true,
    enumerable: true,
    get() { return SHARED.features.compression; },
    set(v) { SHARED.features.compression = v === true; },
  });
}
const STARTED_AT = SHARED.startedAt;

/** Live switches the panel can flip without a reload; shaping checks them on every result. */
export const RUNTIME = SHARED.runtime;
export const FEATURES = SHARED.features;
export const FEATURE_SOURCES = SHARED.featureSources;

export function setFeatures(patch, sources) {
  if (!patch || typeof patch !== 'object') return { ...FEATURES };
  for (const id of FEATURE_IDS) {
    if (Object.prototype.hasOwnProperty.call(patch, id) && typeof patch[id] === 'boolean') {
      FEATURES[id] = patch[id];
      if (typeof sources === 'string') FEATURE_SOURCES[id] = sources;
      else if (sources && typeof sources === 'object' && typeof sources[id] === 'string') FEATURE_SOURCES[id] = sources[id];
    }
  }
  return { ...FEATURES };
}

export const STATS = SHARED.stats;

/** Count one applied host instance and one live instance, so a stale instance is visible. */
export function noteInstance() { SHARED.applies += 1; SHARED.live += 1; return SHARED.live; }

/** Drop one live instance when a host instance is disposed; never below zero. */
export function noteDispose() { SHARED.live = Math.max(0, SHARED.live - 1); return SHARED.live; }
const RECENT_LIMIT = 40;

function row(toolName) {
  const key = typeof toolName === 'string' && toolName !== '' ? toolName : '(unknown)';
  let entry = STATS.byTool.get(key);
  if (entry === undefined) {
    entry = { tool: key, attempts: 0, adopted: 0, bytesBefore: 0, bytesAfter: 0 };
    STATS.byTool.set(key, entry);
  }
  return entry;
}

export function noteAttempt(toolName) {
  STATS.attempts += 1;
  row(toolName).attempts += 1;
}

export function noteError(message) {
  STATS.lastError = { at: new Date().toISOString(), message: String(message) };
}

export function clearError() { STATS.lastError = null; }
export function noteSkip() { STATS.skipped += 1; }

export function noteSpillFailure() { STATS.spillFails += 1; }

export function noteRestore() { STATS.restores += 1; }

export function noteDedupe(savedBytes) {
  STATS.dedupeHits += 1;
  if (Number.isFinite(savedBytes) && savedBytes > 0) STATS.dedupeSavedBytes += savedBytes;
}

export function noteAdoption({ toolName, id, before, after, lossless, locator }) {
  STATS.adopted += 1;
  STATS.bytesBefore += before;
  STATS.bytesAfter += after;
  if (lossless === true) STATS.lossless += 1;
  const entry = row(toolName);
  entry.adopted += 1;
  entry.bytesBefore += before;
  entry.bytesAfter += after;
  STATS.recent.unshift({ at: new Date().toISOString(), tool: entry.tool, id, before, after, lossless: lossless === true, locator });
  if (STATS.recent.length > RECENT_LIMIT) STATS.recent.length = RECENT_LIMIT;
}

export function resetStats() {
  STATS.attempts = 0; STATS.adopted = 0; STATS.skipped = 0; STATS.spillFails = 0;
  STATS.restores = 0; STATS.bytesBefore = 0; STATS.bytesAfter = 0; STATS.lossless = 0;
  STATS.dedupeHits = 0; STATS.dedupeSavedBytes = 0;
  STATS.byTool.clear();
  STATS.recent.length = 0;
  return snapshot();
}

/** Everything the panel and the fixtures need, already shaped for JSON. */
export function snapshot() {
  const savedBytes = STATS.bytesBefore - STATS.bytesAfter;
  const reliefPct = STATS.bytesBefore > 0 ? Math.round(savedBytes * 100 / STATS.bytesBefore) : 0;
  const byTool = [...STATS.byTool.values()]
    .map((entry) => ({ ...entry, savedBytes: entry.bytesBefore - entry.bytesAfter }))
    .sort((a, b) => b.savedBytes - a.savedBytes)
    .slice(0, 12);
  return {
    ok: true,
    enabled: FEATURES.compression,
    features: { ...FEATURES },
    defaults: { ...FEATURE_DEFAULTS },
    source: { ...FEATURE_SOURCES },
    configFile: '$DSH_HOME/dsh-file-ops/config.json',
    uptimeSec: Math.round((Date.now() - STARTED_AT) / 1000),
    applies: SHARED.applies,
    live: SHARED.live,
    totals: {
      attempts: STATS.attempts, adopted: STATS.adopted, skipped: STATS.skipped,
      spillFails: STATS.spillFails, restores: STATS.restores, lossless: STATS.lossless,
      dedupeHits: STATS.dedupeHits, dedupeSavedBytes: STATS.dedupeSavedBytes,
      bytesBefore: STATS.bytesBefore, bytesAfter: STATS.bytesAfter, savedBytes, reliefPct,
    },
    byTool,
    recent: STATS.recent.slice(0, 12),
  };
}

export default { FEATURE_IDS, FEATURE_DEFAULTS, RUNTIME, FEATURES, FEATURE_SOURCES, setFeatures, STATS, noteAttempt, noteSkip, noteSpillFailure, noteRestore, noteDedupe, noteAdoption, resetStats, snapshot, noteInstance, noteDispose };
