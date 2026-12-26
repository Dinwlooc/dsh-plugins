// lib/shaping/config-store.js — atomic persistence for dsh-file-ops feature switches.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FEATURE_IDS } from './telemetry.js';

export const CONFIG_DISPLAY_PATH = '$DSH_HOME/dsh-file-ops/config.json';

export function dshHome() {
  const env = process.env.DSH_HOME;
  if (typeof env === 'string' && env.trim().length > 0) return path.resolve(env.trim());
  return path.join(os.homedir(), '.dsh');
}

export function configFilePath() {
  return path.join(dshHome(), 'dsh-file-ops', 'config.json');
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Read persisted feature booleans from `$DSH_HOME/dsh-file-ops/config.json`.
 * Corrupted JSON, non-object payloads, unknown keys, and non-boolean values are ignored safely.
 */
export function readPersistedFeatures() {
  try {
    const raw = JSON.parse(fs.readFileSync(configFilePath(), 'utf8'));
    if (!isPlainObject(raw)) return {};
    const container = isPlainObject(raw.features) ? raw.features : raw;
    const out = {};
    for (const id of FEATURE_IDS) {
      if (typeof container[id] === 'boolean') out[id] = container[id];
      else if (container !== raw && typeof raw[id] === 'boolean') out[id] = raw[id];
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Atomically persist ONLY the explicitly changed feature keys merged onto any previously
 * persisted keys (never writes untouched keys, so cordis.patch.yml defaults stay unshadowed).
 * Cleans up the temp file if writing or renaming fails.
 */
export function mergePersistedFeatures(patch) {
  const existing = readPersistedFeatures();
  const merged = { ...existing };
  if (isPlainObject(patch)) {
    for (const id of FEATURE_IDS) {
      if (typeof patch[id] === 'boolean') merged[id] = patch[id];
    }
  }
  const file = configFilePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.' + crypto.randomUUID() + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify({ features: merged }, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, file);
  } catch (error) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore cleanup error */ }
    throw error;
  }
  return merged;
}

export const writePersistedFeatures = mergePersistedFeatures;
