// lib/shaping/skill-protect.js — bounded cache of loaded SKILL texts + prefix protector for run_code.
import { splitEnvelope } from './envelope.js';

export const SKILL_SESSION_LIMIT = 200;
export const SKILL_PER_SESSION_LIMIT = 32;
export const SKILL_MIN_FULL_CHARS = 64;
export const SKILL_MIN_PREFIX_CHARS = 80;

const SKILL_CACHE = new Map();

function sessionKey(sessionId) {
  return typeof sessionId === 'string' && sessionId !== '' ? sessionId : '(no-session)';
}

function addSkillText(bucket, text) {
  if (typeof text !== 'string' || text.length < SKILL_MIN_FULL_CHARS) return;
  const idx = bucket.indexOf(text);
  if (idx >= 0) bucket.splice(idx, 1);
  bucket.unshift(text);
  while (bucket.length > SKILL_PER_SESSION_LIMIT) bucket.pop();
}

/** Record loaded skill text(s) for a session (LRU bounded). */
export function rememberSkillBlocks(sessionId, blocks) {
  const list = Array.isArray(blocks)
    ? blocks
    : (typeof blocks === 'string' ? [{ type: 'text', text: blocks }] : null);
  if (list === null || list.length === 0) return;
  const key = sessionKey(sessionId);
  let bucket = SKILL_CACHE.get(key);
  if (bucket === undefined) {
    bucket = [];
    SKILL_CACHE.set(key, bucket);
  } else {
    SKILL_CACHE.delete(key);
    SKILL_CACHE.set(key, bucket);
  }
  while (SKILL_CACHE.size > SKILL_SESSION_LIMIT) {
    const oldest = SKILL_CACHE.keys().next();
    if (oldest.done) break;
    SKILL_CACHE.delete(oldest.value);
  }
  for (const block of list) {
    if (typeof block === 'string') {
      const env = splitEnvelope(block);
      addSkillText(bucket, block);
      if (env.body !== block) addSkillText(bucket, env.body);
      continue;
    }
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      const env = splitEnvelope(block.text);
      addSkillText(bucket, block.text);
      if (env.body !== block.text) addSkillText(bucket, env.body);
    }
  }
}

/** Clear recorded skills for one session (for tests). */
export function clearSessionSkills(sessionId) {
  SKILL_CACHE.delete(sessionKey(sessionId));
}

/**
 * Find the end offset in `body` of the LAST occurrence of any loaded SKILL text (full match
 * or long prefix match >= SKILL_MIN_PREFIX_CHARS). Returns 0 when nothing matches.
 */
export function findProtectedSkillEnd(body, sessionId) {
  if (typeof body !== 'string' || body.length < SKILL_MIN_FULL_CHARS) return 0;
  const bucket = SKILL_CACHE.get(sessionKey(sessionId));
  if (bucket === undefined || bucket.length === 0) return 0;
  let maxEnd = 0;
  for (const skill of bucket) {
    if (skill.length < SKILL_MIN_FULL_CHARS) continue;
    let pos = 0;
    while (pos <= body.length - skill.length) {
      const hit = body.indexOf(skill, pos);
      if (hit < 0) break;
      const end = hit + skill.length;
      if (end > maxEnd) maxEnd = end;
      pos = hit + 1;
    }
    if (skill.length >= SKILL_MIN_PREFIX_CHARS) {
      const anchor = skill.slice(0, SKILL_MIN_PREFIX_CHARS);
      let pPos = 0;
      while (pPos <= body.length - SKILL_MIN_PREFIX_CHARS) {
        const hit = body.indexOf(anchor, pPos);
        if (hit < 0) break;
        let len = SKILL_MIN_PREFIX_CHARS;
        while (hit + len < body.length && len < skill.length && body[hit + len] === skill[len]) len += 1;
        const end = hit + len;
        if (end > maxEnd) maxEnd = end;
        pPos = hit + 1;
      }
    }
  }
  return maxEnd;
}

/** Split `body` into `{ prefix, suffix }` where `prefix` (including loaded SKILL) is immutable. */
export function splitProtectedSkill(body, sessionId) {
  const end = findProtectedSkillEnd(body, sessionId);
  if (end <= 0) return { prefix: '', suffix: body };
  return { prefix: body.slice(0, end), suffix: body.slice(end) };
}
