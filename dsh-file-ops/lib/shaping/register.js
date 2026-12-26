// lib/shaping/register.js — .md/.gd 读写整形：读大纲、编辑后验窗、grep 命中索引。
//
// 为什么在本插件：这四件事服务的是「文本太多，先给结构」，与文段工具的职责同层；
// 原先寄生在 dsh-exploration-guard（熔断管任务进展，与读取成本无关）与 godot-creator
// （只服务 Godot 工作流），两者都按扩展名各写一份，同一份 read 结果有多个改写者。
// 现在只有一个宿主：谁读的整形、谁写的验窗，都在这里。
//
// 判定位置：tools/post-execute 的 waterfall。原生调用改 content；PTC 嵌套调用（exec.parent
// 存在）改 value——PTC 下 content 不进模型上下文。显式 offset/limit 永不被整形。
// 安全性一律 never-worse：解析失败、读不到、整形后不比原文省，原样放行。
import fs from 'node:fs';
import path from 'node:path';
import {
  buildGrepSummaryMatches, buildGrepSummaryStub, buildOutlineStub, buildVerifyStub,
  fingerprint, mdOutline, parseGrepOutput, splitLines, verifyWindow,
} from './shape.js';
import { buildGdOutlineStub, gdOutlineEntries } from './gd-outline.js';
import { FEATURES, setFeatures } from './telemetry.js';

export const SHAPING_DEFAULTS = Object.freeze({
  enabled: true,
  mdOutline: true,
  gdOutline: true,
  verifyRegion: true,
  grepSummary: true,
  minLines: 80,
  gdMinLines: 20,
  verifyRegionLines: 24,
  grepSummaryAfter: 80,
  grepPerFile: 3,
  editAnchorTtlMs: 1200000,
  gdDocComments: true,
});

const EDIT_ANCHOR_LIMIT = 16;
const SESSION_LIMIT = 200;

/** 按 sessionId 有界保存读写锚点（跨 agent 包装实例共享），无 sessionId 时回退 WeakMap(agent)。 */
const SESSION_STATES = new Map();
const AGENT_STATES = new WeakMap();

const SHAPED_PREFIX = /^\[file-ops (?:grepSummary|outline|verifyRead)\]/;

/** True when text already starts with a file-ops shaped stub header. */
export function isShapedOutput(text) {
  if (typeof text !== 'string') return false;
  return SHAPED_PREFIX.test(text.trimStart());
}

function sessionIdOf(agent) {
  const id = agent?.session?.header?.id ?? agent?.session?.id ?? agent?.sessionId;
  return typeof id === 'string' && id.length > 0 ? id : undefined;
}

function stateFor(agent) {
  if (agent === null || typeof agent !== 'object') return undefined;
  const sid = sessionIdOf(agent);
  if (sid !== undefined) {
    let state = SESSION_STATES.get(sid);
    if (state !== undefined) {
      SESSION_STATES.delete(sid);
      SESSION_STATES.set(sid, state);
      return state;
    }
    state = { edits: new Map() };
    SESSION_STATES.set(sid, state);
    while (SESSION_STATES.size > SESSION_LIMIT) {
      const oldest = SESSION_STATES.keys().next();
      if (oldest.done) break;
      SESSION_STATES.delete(oldest.value);
    }
    return state;
  }
  let state = AGENT_STATES.get(agent);
  if (state === undefined) {
    state = { edits: new Map() };
    AGENT_STATES.set(agent, state);
  }
  return state;
}

function contentOf(decision, result) {
  const fromDecision = decision?.content;
  if (Array.isArray(fromDecision) && fromDecision.length > 0) return fromDecision;
  const fromResult = result?.content;
  if (Array.isArray(fromResult) && fromResult.length > 0) return fromResult;
  return [];
}

function textOf(decision, result) {
  for (const block of contentOf(decision, result)) {
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') return block.text;
  }
  return null;
}

function replaceText(decision, text) {
  return Object.assign({}, decision, { content: [{ type: 'text', text }] });
}

/** PTC 路径：把大纲装成 read 的 value，形状逐键符合宿主 output schema。 */
function shapedReadValue(result, stub, fallbackTotal) {
  const base = result?.value;
  if (base === null || typeof base !== 'object' || !Array.isArray(base.lines)) return null;
  if (typeof base.path !== 'string') return null;
  const stubLines = stub.split('\n');
  return {
    path: base.path,
    offset: 1,
    lines: stubLines.map((text, index) => ({ number: index + 1, text })),
    totalLines: Number.isInteger(base.totalLines) && base.totalLines > 0 ? base.totalLines : fallbackTotal,
  };
}

function resolveAgainst(agent, rawPath) {
  try {
    if (path.isAbsolute(rawPath)) return path.normalize(rawPath);
    const base = agent?.session?.header?.cwd;
    if (typeof base !== 'string' || base.length === 0) return null;
    return path.resolve(base, rawPath);
  } catch {
    return null;
  }
}

function recordEdit(state, abs, toolName, args) {
  let anchor = '';
  if (toolName === 'edit' && typeof args.new_string === 'string') {
    const first = args.new_string.split('\n').find((line) => line.trim().length > 0);
    anchor = first === undefined ? '' : first.trim();
  }
  if (state.edits.has(abs)) state.edits.delete(abs);
  state.edits.set(abs, { anchor, tool: toolName, at: Date.now() });
  while (state.edits.size > EDIT_ANCHOR_LIMIT) {
    const oldest = state.edits.keys().next();
    if (oldest.done) break;
    state.edits.delete(oldest.value);
  }
}

function takeEdit(state, abs, cfg) {
  const entry = state.edits.get(abs);
  if (entry === undefined) return undefined;
  state.edits.delete(abs);
  if (Date.now() - entry.at > cfg.editAnchorTtlMs) return undefined;
  return entry;
}

/** 合并默认值：非法值退回默认，不抛。 */
export function normalizeShaping(raw) {
  const c = raw !== null && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const [key, fallback] of Object.entries(SHAPING_DEFAULTS)) {
    const value = c[key];
    if (typeof fallback === 'boolean') out[key] = typeof value === 'boolean' ? value : fallback;
    else out[key] = Number.isInteger(value) && value >= 0 ? value : fallback;
  }
  return out;
}

/**
 * Explicit bypass for skill-loaded markdown: `skill` tool results (and any `read` triggered on
 * behalf of `skill`) must never be turned into an outline, regardless of feature switches.
 */
export function isSkillLoad(exec) {
  if (!exec || typeof exec !== 'object') return false;
  const toolName = typeof exec.name === 'string' ? exec.name.trim().toLowerCase() : '';
  if (toolName === 'skill') return true;
  const origin = typeof exec.source === 'string' ? exec.source.trim().toLowerCase()
    : typeof exec.origin === 'string' ? exec.origin.trim().toLowerCase()
    : typeof exec.caller === 'string' ? exec.caller.trim().toLowerCase()
    : '';
  if (origin === 'skill') return true;
  let parent = exec.parent;
  let depth = 0;
  while (parent && typeof parent === 'object' && depth < 32) {
    const pName = typeof parent.name === 'string' ? parent.name.trim().toLowerCase()
      : typeof parent.toolName === 'string' ? parent.toolName.trim().toLowerCase()
      : '';
    const pOrigin = typeof parent.source === 'string' ? parent.source.trim().toLowerCase()
      : typeof parent.origin === 'string' ? parent.origin.trim().toLowerCase()
      : typeof parent.caller === 'string' ? parent.caller.trim().toLowerCase()
      : '';
    if (pName === 'skill' || pOrigin === 'skill') return true;
    parent = parent.parent;
    depth += 1;
  }
  return false;
}

/** 装上 `tools/post-execute` 整形钩子；返回 disposer。 */
export function registerShaping(ctx, config = {}) {
  const raw = config !== null && typeof config === 'object' ? config : {};
  const cfg = normalizeShaping(raw);
  const srcFor = (key) => (typeof raw.enabled === 'boolean' && raw.enabled === false) || typeof raw[key] === 'boolean' ? 'config' : 'default';
  setFeatures(
    {
      mdOutline: cfg.enabled && cfg.mdOutline,
      gdOutline: cfg.enabled && cfg.gdOutline,
      verifyRegion: cfg.enabled && cfg.verifyRegion,
      grepSummary: cfg.enabled && cfg.grepSummary,
    },
    {
      mdOutline: srcFor('mdOutline'),
      gdOutline: srcFor('gdOutline'),
      verifyRegion: srcFor('verifyRegion'),
      grepSummary: srcFor('grepSummary'),
    },
  );
  // 夹具的假 ctx 只有 tools/fs/get：没有事件总成就当成未装配，给空 disposer。
  if (typeof ctx?.on !== 'function') return () => {};
  const dispose = ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next();
    try {
      if (isSkillLoad(exec)) return decision;
      if (!decision || decision.kind !== 'accept') return decision;
      if (Object.prototype.hasOwnProperty.call(decision, 'value')) return decision;
      if (result !== undefined && result !== null && result.isError === true) return decision;
      const toolName = typeof exec?.name === 'string' ? exec.name : '';
      if (toolName === 'grep') return grepShape(ctx, cfg, exec, result, decision);
      const args = exec?.arguments ?? {};
      const rawPath = typeof args.file_path === 'string' ? args.file_path : '';
      if (rawPath.length === 0) return decision;
      const agent = exec?.agent;
      const state = stateFor(agent);
      if (state === undefined) return decision;
      const abs = resolveAgainst(agent, rawPath);
      if (abs === null) return decision;
      if (toolName === 'edit' || toolName === 'write') {
        recordEdit(state, abs, toolName, args);
        return decision;
      }
      if (toolName !== 'read') return decision;
      return readShape(cfg, state, exec, result, decision, abs, args);
    } catch {
      return decision;
    }
  });
  return typeof dispose === 'function' ? dispose : () => {};
}
/** 读整形：编辑后验窗优先，其次 .md 大纲 / .gd 成员大纲。 */
function readShape(cfg, state, exec, result, decision, abs, args) {
  // 显式窗口读永不被整形：那是模型自己指名的范围。
  if (args.offset !== undefined || args.limit !== undefined) return decision;
  if (isSkillLoad(exec)) return decision;
  const ext = path.extname(abs).toLowerCase();
  const wantsMd = (ext === '.md' || ext === '.mdx') && FEATURES.mdOutline === true;
  const wantsGd = ext === '.gd' && FEATURES.gdOutline === true;
  const pending = takeEdit(state, abs, cfg);
  const verify = pending !== undefined && FEATURES.verifyRegion === true;
  if (!verify && !wantsMd && !wantsGd) return decision;

  const fullText = textOf(decision, result);
  if (fullText === null) return decision;
  let text;
  try {
    text = fs.readFileSync(abs, 'utf8');
  } catch {
    return decision;
  }
  const lines = splitLines(text);
  if (lines === null || lines.length === 0) return decision;
  const sha = fingerprint(text);
  if (sha === null) return decision;

  // 整形落到哪一层：PTC 嵌套调用必须改 value（content 不进模型上下文）。
  const finish = (stub, ratio) => {
    if (exec?.parent !== undefined) {
      const value = shapedReadValue(result, stub, lines.length);
      if (value !== null) {
        const shapedJson = JSON.stringify(value).length;
        const originalJson = JSON.stringify(result?.value).length;
        if (shapedJson <= originalJson * ratio) {
          const shaped = Object.assign({}, decision, { value });
          delete shaped.content;
          return shaped;
        }
        return decision;
      }
    }
    if (stub.length <= fullText.length * ratio) return replaceText(decision, stub);
    return decision;
  };

  if (verify) {
    const window = verifyWindow(lines, pending.anchor, cfg.verifyRegionLines);
    if (window !== null) {
      const stub = buildVerifyStub({ total: lines.length, sha, anchor: pending.anchor, window, lines });
      if (stub.length <= fullText.length * 0.7) return finish(stub, 0.7);
    }
  }
  if (wantsMd && lines.length >= cfg.minLines) {
    const outline = mdOutline(lines);
    if (outline !== null) {
      const stub = buildOutlineStub({ kind: 'md', total: lines.length, sha, outline });
      if (stub.length <= fullText.length * 0.6) return finish(stub, 0.6);
    }
  }
  if (wantsGd && lines.length >= cfg.gdMinLines) {
    const entries = gdOutlineEntries(lines, { docComments: cfg.gdDocComments });
    if (entries !== null) {
      const stub = buildGdOutlineStub({ total: lines.length, sha, entries });
      if (stub.length <= fullText.length * 0.7) return finish(stub, 0.7);
    }
  }
  return decision;
}

/** grep 整形：命中过多改成「每文件计数 + 前几条 + 其余行号」，全量落 spill 可原样取回。 */
async function grepShape(ctx, cfg, exec, result, decision) {
  if (FEATURES.grepSummary !== true) return decision;
  const fullText = textOf(decision, result);
  if (fullText === null) return decision;
  if (fullText.length > 512 * 1024) return decision;
  const parsed = parseGrepOutput(fullText);
  if (parsed === null) return decision;
  if (parsed.shown < cfg.grepSummaryAfter) return decision;
  const store = typeof ctx.get === 'function' ? ctx.get('spillStore') : undefined;
  if (store === undefined || store === null || typeof store.saveText !== 'function') return decision;
  const sessionId = exec?.agent?.session?.header?.id ?? exec?.agent?.session?.id;
  if (typeof sessionId !== 'string') return decision;
  let ref;
  try {
    ref = await store.saveText({
      owner: { sessionId },
      source: { toolName: 'grep', callId: exec?.callId, label: 'result' },
      suggestedName: 'grep.txt',
      content: fullText,
    });
  } catch {
    return decision;
  }
  if (!ref || typeof ref.locator !== 'string') return decision;
  const listing = splitLines(fullText);
  const stub = buildGrepSummaryStub({
    shown: parsed.shown,
    total: parsed.total,
    files: parsed.files,
    perFile: cfg.grepPerFile,
    locator: ref.locator,
    spillPath: parsed.spillPath,
    notes: parsed.notes,
    hint: ref.retrievalHint,
    listingLines: listing === null ? undefined : listing.length,
  });
  if (exec?.parent !== undefined) {
    const value = result?.value;
    if (value !== null && typeof value === 'object' && Array.isArray(value.matches)) {
      const matches = buildGrepSummaryMatches({
        shown: parsed.shown, total: parsed.total, files: parsed.files, perFile: cfg.grepPerFile,
        locator: ref.locator, spillPath: parsed.spillPath, notes: parsed.notes,
      });
      // PTC 下模型看到的是 value 的 JSON，就按 JSON 体积比。
      const shapedJson = JSON.stringify({ matches }).length;
      const originalJson = JSON.stringify({ matches: value.matches }).length;
      if (shapedJson <= originalJson * 0.75) {
        const shaped = Object.assign({}, decision, { value: { matches } });
        delete shaped.content;
        return shaped;
      }
    }
  }
  if (stub.length <= fullText.length * 0.75) return replaceText(decision, stub);
  return decision;
}
