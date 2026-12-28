// dsh-budget-watch（原名 nfm-budget-watch）— DSH 只提醒、不中断的 token 预算看门狗。
//
// 口径（Owner 2026-10-25 修订，2026-11-18 补折算）：所有档位一律先折算成「等效未命中 token」，
// 预算 = 直计费的折算量 + 套餐的折算量之和：
//   · 直计费模型（如 Deepseek）：未命中 + 输出×out价 + 缓存读×hit价 + 缓存写（billed、weighted）；
//   · 套餐模型（GLM 与 *token-plan* provider）：同样按上述比例折算（quota）。
// 只有折算不可用（价目表与 models.dev 都查不到该模型）时，才退回 provider 报的原始总量。
// 每一笔 Owner 发放（"+tok"）都从当前实际示数重计：granted=本次发放额，忽略超额与余额，无追加语义。
// 默认预算经验值 1M tok（原 10M 是 Deepseek 时代经验值，弃用）。
// 设计红线：永不 reject、永不 throw、永不拦工具——只在下一个请求前追加一条很短的 developer 消息。
//
// 记账来源：包装 `llm/stream` 观察 provider 的 usage chunk（带 sessionId 的请求）。
// 零依赖：不 import @deepseek-ai/*（link 安装的 profile 解析不到 peer 依赖）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRates } from './rates.js';
import { MESSAGES, render } from './messages.js';
import { overlayStored, handleSettings } from './settings.js';
import { readOfficerSection, getOfficerPlatformService, createDiagnosticIssue, createSseHub, rejectCrossOrigin } from './lib/officer-kit/index.js';

export const name = 'budget-watch';
export const inject = ['tools', 'webServer'];

const DEFAULT_THRESHOLDS = [0.6, 1.0];

const DEFAULTS = Object.freeze({
    enabled: true,
    thresholds: DEFAULT_THRESHOLDS,
    remindUnregistered: false,
    // 自动发放（Owner 2026-11-01）：新会话自动按默认额度登记；超量后连续两轮（turn，不是 step）
    // 没有新的 budget_register，就在下一轮开头再自动登记一次。把「忘了发放」变成一次自动兜底。
    autoRegister: true,
    autoRegisterTokens: 100_000,
    // 多智能体协作（Owner 2026-12-19）：子代理默认不做超量后的自动补发；冷启动按父会话剩余
    // 额度与 autoRegisterTokens 的较大值发放；越线警告默认让子代理向父模型要拨款。
    autoRegisterSubagents: false,
    subagentStartFromParent: true,
    subagentWarnTarget: 'parent',
    homeDir: '',
    debugProbe: false,
    // 提醒通道（Owner 2026-11-18）：context = developer/message 上下文注入行；
    // user = user/message，模型侧表现为一条用户消息。两者都追加在既有历史之后，前缀缓存不受影响。
    // 不提供 system 通道——它改写系统提示，破坏前缀缓存。
    noticeChannel: 'context',
    // 模型名含这些子串 → 按套餐总量（quota）计；否则按直计费（billed）计。
    planModelHints: ['glm'],
    // provider 名含这些子串 → 同为额度套餐。外部 API 路由把套餐名放在 provider 上
    // （如 qwen-token-plan-cn），模型名里看不到，只查模型名会漏判成直计费。
    planProviderHints: ['token-plan', '-plan', 'coding-plan'],
    // 金钱锚点（Owner 2026-10-27）：分档单价，¥/1M token，按模型名子串匹配（首个命中）。
    // 三档 = 缓存命中输入(hit) / 缓存未命中输入(miss) / 输出(out)；cacheWrite 按 miss 价计。
    // 来源：api-docs.deepseek.com/quick_start/pricing（USD/1M；此处按 ¥7.1/$ 折成人民币峰值价）。
    //   V4.1-Flash: hit $0.006 / miss $0.30 / out $1.20
    //   V4-Pro    : hit $0.044 / miss $1.32 / out $3.96
    // 套餐模型用 { subscription: true }：订阅制，不可折算，单列不参与求和。
    // 顺序即优先级（首个命中），长前缀写在短前缀之前。
    prices: [
        ['deepseek-v4-pro', { hit: 0.31, miss: 9.37, out: 28.12 }],
        ['deepseek-v4.1-flash', { hit: 0.043, miss: 2.13, out: 8.52 }],
        ['deepseek-flash', { hit: 0.043, miss: 2.13, out: 8.52 }],
        ['glm', { subscription: true }],
    ],
    // 未能归因到具体模型的 token（'?' 桶 / provider:xxx 标签）按此价估，绝不当作免费。
    defaultRates: { hit: 0.043, miss: 2.13, out: 8.52 },
    // 回退比例（Owner 2026-12-11）：查不到任何比例来源时按此折算——命中缓存不构成过程成本（0），
    // 一次输出通常换回多步（2），写按未命中计（1）。旧行为是退回原始总量，一次大上下文就能吃满额度。
    fallbackRatios: { hit: 0, miss: 1, out: 2, write: 1 },
    // 时段因子（Owner 2026-10-30）：按缓存档位分别乘在价格上，用于闲时/忙时折算。
    // 计权单位是「等效未命中 token」，因此因子只影响折算比例，不改 token 计数。
    timeFactors: { hit: 1, miss: 1, out: 1 },
    // USD → CNY 换算率（仅文档用；上表已是人民币）
    usdToCny: 7.1,
    // 折算关系源（Owner 2026-11-06）：绝对值不入账，只取 models.dev 给的相对倍数。
    // config.prices 命中时优先于它；两者都没有才退回 defaultRates（flash 比例）。
    ratesUrl: 'https://models.dev/api.json',
    ratesRefreshHours: 24,
    // 反向联动预算官读模型：budget.sessions 的最长可信年龄（毫秒），过期即回退本地账本。
    officerMaxAgeMs: 120000,
});

function toRates(value) {
    if (!value || typeof value !== 'object' || value.subscription) return null;
    const hit = Number(value.hit);
    const miss = Number(value.miss);
    const out = Number(value.out);
    if (!Number.isFinite(hit) || !Number.isFinite(miss) || !Number.isFinite(out)) return null;
    if (hit < 0 || miss < 0 || out < 0) return null;
    return { hit, miss, out };
}

function normalizeConfig(raw) {
    const cfg = { ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) };
    cfg.warnings = [];
    const list = Array.isArray(cfg.thresholds) ? cfg.thresholds : DEFAULT_THRESHOLDS;
    cfg.thresholds = [...new Set(list
        .map((v) => Number(v))
        .filter((v) => Number.isFinite(v) && v > 0 && v <= 1))]
        .sort((a, b) => a - b);
    if (cfg.thresholds.length === 0) cfg.thresholds = [...DEFAULT_THRESHOLDS];

    cfg.autoRegister = cfg.autoRegister !== false;
    cfg.autoRegisterSubagents = cfg.autoRegisterSubagents === true;
    cfg.subagentStartFromParent = cfg.subagentStartFromParent !== false;
    cfg.subagentWarnTarget = cfg.subagentWarnTarget === 'owner' ? 'owner' : 'parent';
    // 通道枚举收口（Owner 2026-11-18）：只认 context 与 user。system 会改写系统提示、
    // 使前缀缓存整体失效，因此不是可选值——写错即退回默认，不静默放行。
    cfg.noticeChannel = cfg.noticeChannel === 'user' ? 'user' : 'context';
    const autoTokens = Number(cfg.autoRegisterTokens);
    cfg.autoRegisterTokens = Number.isSafeInteger(autoTokens) && autoTokens > 0
        ? autoTokens
        : DEFAULTS.autoRegisterTokens;

    // prices: [[prefix, {hit,miss,out}|{subscription:true}]] 或 { prefix: rates }。
    // 脏行（非有限数/负数/缺档位）整行丢弃并留一条警告——NaN 会毒化整笔求和。
    const rawPrices = cfg.prices;
    const table = [];
    let dropped = 0;
    const pushRow = (prefix, value) => {
        if (typeof prefix !== 'string' || prefix.trim() === '') { dropped++; return; }
        if (value && typeof value === 'object' && value.subscription === true) {
            table.push([prefix.trim().toLowerCase(), { subscription: true }]);
            return;
        }
        const rates = toRates(value);
        if (rates === null) { dropped++; return; }
        table.push([prefix.trim().toLowerCase(), rates]);
    };
    if (Array.isArray(rawPrices)) {
        for (const row of rawPrices) {
            if (Array.isArray(row) && row.length >= 2) pushRow(row[0], row[1]);
            else dropped++;
        }
    } else if (rawPrices && typeof rawPrices === 'object') {
        for (const [k, v] of Object.entries(rawPrices)) pushRow(k, v);
    } else if (rawPrices !== undefined) {
        dropped++;
    }
    cfg.prices = table.length > 0 ? table : DEFAULTS.prices.map(([k, v]) => [k, { ...v }]);
    if (dropped > 0) cfg.warnings.push(`prices: dropped ${dropped} invalid row(s)`);

    const dr = toRates(cfg.defaultRates);
    if (dr === null) {
        cfg.warnings.push('defaultRates invalid — falling back to flash rates');
        cfg.defaultRates = { ...DEFAULTS.defaultRates };
    } else {
        cfg.defaultRates = dr;
    }
    // 回退比例（Owner 2026-12-11）：查不到任何比例来源时用它折算，不再退回原始总量。
    const fb = cfg.fallbackRatios && typeof cfg.fallbackRatios === 'object' ? cfg.fallbackRatios : {};
    const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
    cfg.fallbackRatios = {
        hit: num(fb.hit, DEFAULTS.fallbackRatios.hit),
        miss: num(fb.miss, DEFAULTS.fallbackRatios.miss),
        out: num(fb.out, DEFAULTS.fallbackRatios.out),
        write: num(fb.write, DEFAULTS.fallbackRatios.write),
    };
    if (!(cfg.fallbackRatios.miss > 0)) cfg.fallbackRatios.miss = DEFAULTS.fallbackRatios.miss;
    const officerAge = Number(cfg.officerMaxAgeMs);
    cfg.officerMaxAgeMs = Number.isFinite(officerAge) && officerAge > 0 ? officerAge : DEFAULTS.officerMaxAgeMs;
    return cfg;
}

function baseHome(config) {
    return config.homeDir || process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
}

function ledgerDir(config) {
    return path.join(baseHome(config), 'budget-watch');
}

/** 会话 id 只允许安全字符，防止路径穿越（sessionId 可由工具参数显式传入）。 */
function safeSessionId(value) {
    if (typeof value !== 'string') return null;
    const s = value.trim();
    if (s === '' || s.length > 200) return null;
    if (s === '.' || s === '..' || s.includes('..')) return null;
    if (!/^[A-Za-z0-9._:-]+$/.test(s)) return null;
    return s;
}

/**
 * 一个会话可能有两种命名形态：`<id>.json` 与 `session-<id>.json`
 * （DSH 升级前后 session.id 带/不带 `session-` 前缀）。写入必须落回同一个文件，
 * 否则同一会话会分裂成两个账本——这正是并行会话下"数字对不上"的来源。
 */
function ledgerCandidates(config, sessionId) {
    const dir = ledgerDir(config);
    const primary = path.join(dir, `${sessionId}.json`);
    const alt = sessionId.startsWith('session-')
        ? sessionId.slice('session-'.length)
        : `session-${sessionId}`;
    if (alt === '' || alt === sessionId) return [primary];
    return [primary, path.join(dir, `${alt}.json`)];
}

const ledgerFiles = new Map(); // requestId -> 实际账本文件（命中旧命名时固定下来）

function ledgerFileFor(config, sessionId) {
    if (ledgerFiles.has(sessionId)) return ledgerFiles.get(sessionId);
    const candidates = ledgerCandidates(config, sessionId);
    let file = candidates[0];
    for (const candidate of candidates) {
        try {
            if (fs.existsSync(candidate)) { file = candidate; break; }
        } catch { /* 探测失败按不存在处理 */ }
    }
    ledgerFiles.set(sessionId, file);
    return file;
}

function emptyLedger(sessionId) {
    return {
        sessionId,
        parentSession: null,
        subagents: {},
        sessionTotal: 0,
        cost: { billed: 0, quota: 0, weighted: 0 },
        models: {},
        task: null,
        unregisteredNotified: false,
        // 自动发放的轮次计数：lastTurn 本轮号，overTurn 超量首次出现的轮号，dry 超量后没有登记的轮数。
        auto: { lastTurn: 0, overTurn: 0, dry: 0, grantTokens: 0, pendingOrigin: '' },
        updatedAt: null,
        // 每次 provider 调用的「预算单位」增量（直计费=billed，套餐=quota），最近 12 笔。
        // 存在的理由：累计值只能告诉你「用了多少坐标」，看不出「哪一次烧得凶」。
        burn: [],
        // 走回退比例的 provider 调用次数：>0 说明读数是近似值，UI 与状态行都要标出来。
        ratesFallback: 0,
    };
}

/** 分档费率 for a model id: {rates} | {subscription:true} | null(未知→按 defaultRates). */
function ratesOf(config, model) {
    const m = String(model || '').toLowerCase();
    if (m === '' || m === '?' || m.startsWith('provider:')) return null;
    for (const [prefix, value] of config.prices) {
        if (m.includes(prefix)) return value;
    }
    return null;
}

function zeroMix() {
    return { hit: 0, miss: 0, out: 0, write: 0 };
}

/** 某档位的时段因子；非法值退回 1（绝不因为配置写错而让记账失败）。 */
function factorOf(config, tier) {
    const tf = config.timeFactors;
    if (!tf || typeof tf !== 'object') return 1;
    const value = Number(tf[tier]);
    return Number.isFinite(value) && value > 0 ? value : 1;
}

/** 绝对费率 → 相对 miss 的倍数；折算只认比例，币种与每百万单位在相除时抵消。 */
function ratiosOfRates(rates) {
    const miss = Number(rates && rates.miss);
    if (!(miss > 0)) return null;
    return {
        hit: Number(rates.hit) / miss,
        miss: 1,
        out: Number(rates.out) / miss,
        write: 1,
    };
}

/**
 * 折算关系：config.prices 明示 > models.dev 相对价 > null（调用方退回 defaultRates）。
 * 只看倍数，不看绝对值（Owner 2026-11-06）。
 */
function ratioOf(config, model) {
    const rates = ratesOf(config, model);
    if (rates && rates.subscription) return null;
    if (rates !== null) return ratiosOfRates(rates);
    const book = config.rates;
    if (book && typeof book.lookup === 'function') {
        const found = book.lookup(model);
        if (found) return found;
    }
    return null;
}
/** 该模型本次是否只能走回退比例（账本标记、状态行与 UI 告警共用）。 */
function usesFallback(config, model) {
    return ratioOf(config, model) === null;
}

/**
 * 计权：把 hit/miss/out/write 全部折算成「等效未命中缓存 token」（Owner 2026-10-30）。
 *   W = 加权金额 / miss 单价   → miss 恒为 1，其余按价格比例折算，时段因子只改比例。
 * 订阅模型不可折算，返回 null（由调用方按 quota 计）。
 */
function weightedOf(config, mix, model) {
    const rates = ratesOf(config, model);
    if (rates && rates.subscription) return null;
    const use = ratioOf(config, model);
    // 未知模型（价目表与 models.dev 都没有）：按 fallbackRatios 折算，不再退回原始总量。
    // Owner 2026-12-11：原始总量把缓存读按未命中 1:1 计，一次大上下文就能吃满额度。
    const scale = use !== null && use.miss > 0 ? use : config.fallbackRatios;
    const fh = factorOf(config, 'hit');
    const fm = factorOf(config, 'miss');
    const fo = factorOf(config, 'out');
    const missRate = scale.miss * fm;
    if (!(missRate > 0)) return null;
    const amount = (mix.hit / 1e6) * scale.hit * fh
        + (mix.miss / 1e6) * scale.miss * fm
        + (mix.write / 1e6) * scale.write * fm
        + (mix.out / 1e6) * scale.out * fo;
    return Math.round((amount / (missRate / 1e6)));
}


function normalizeMix(value) {
    const raw = value && typeof value === 'object' ? value : {};
    const out = zeroMix();
    for (const key of Object.keys(out)) {
        const v = Number(raw[key]);
        out[key] = Number.isFinite(v) && v > 0 ? v : 0;
    }
    return out;
}

/** 一条（模型 × 三档）账 → { cost, uncosted, mix } */
function moneyOf(config, models) {
    let cost = 0;
    let unattributedTokens = 0;
    let attributedTokens = 0;
    let subscriptionTokens = 0;
    const rows = [];
    for (const [model, rawMix] of Object.entries(models || {})) {
        const mix = normalizeMix(rawMix);
        const tokens = mix.hit + mix.miss + mix.out + mix.write;
        if (tokens <= 0) continue;
        const rates = ratesOf(config, model);
        if (rates && rates.subscription) {
            subscriptionTokens += tokens;
            rows.push({ model, tokens, kind: 'subscription', mix });
            continue;
        }
        const use = rates !== null ? rates : config.defaultRates;
        const sub = mix.hit / 1e6 * use.hit
            + mix.miss / 1e6 * use.miss
            + mix.write / 1e6 * use.miss
            + mix.out / 1e6 * use.out;
        cost += sub;
        if (rates !== null) attributedTokens += tokens;
        else unattributedTokens += tokens;
        rows.push({ model, tokens, kind: rates !== null ? 'priced' : 'unattributed', cost: sub, mix });
    }
    const total = attributedTokens + unattributedTokens + subscriptionTokens;
    return { cost, rows, attributedTokens, unattributedTokens, subscriptionTokens, total };
}

function fmtYuan(value) {
    const v = Number(value) || 0;
    if (v === 0) return '¥0';
    if (v < 0.01) return `¥${v.toFixed(4)}`;
    if (v < 1) return `¥${v.toFixed(3)}`;
    if (v < 100) return `¥${v.toFixed(2)}`;
    return `¥${v.toFixed(1)}`;
}

function normalizeCost(value) {
    const raw = value && typeof value === 'object' ? value : {};
    return {
        billed: Number.isSafeInteger(raw.billed) && raw.billed >= 0 ? raw.billed : 0,
        quota: Number.isSafeInteger(raw.quota) && raw.quota >= 0 ? raw.quota : 0,
        weighted: Number.isSafeInteger(raw.weighted) && raw.weighted >= 0 ? raw.weighted : 0,
    };
}

function normalizeTask(value) {
    if (!value || typeof value !== 'object') return null;
    const grants = Array.isArray(value.grants) ? value.grants.filter((g) => g && typeof g === 'object') : [];
    const granted = Number.isSafeInteger(value.granted) && value.granted > 0 ? value.granted : 0;
    if (granted <= 0) return null;
    return {
        id: typeof value.id === 'string' ? value.id : crypto.randomUUID(),
        startedAt: typeof value.startedAt === 'string' ? value.startedAt : null,
        baselineUsed: Number.isSafeInteger(value.baselineUsed) && value.baselineUsed >= 0 ? value.baselineUsed : 0,
        baselineCost: normalizeCost(value.baselineCost),
        baselineWeighted: Number.isSafeInteger(value.baselineWeighted) && value.baselineWeighted >= 0 ? value.baselineWeighted : 0,
        granted,
        grants,
        announced: value.announced && typeof value.announced === 'object' ? { ...value.announced } : {},
        topUpPending: value.topUpPending === true,
    };
}

function normalizeSubagents(value) {
    const out = {};
    if (!value || typeof value !== 'object') return out;
    for (const [id, raw] of Object.entries(value)) {
        const sid = safeSessionId(id);
        if (!sid || !raw || typeof raw !== 'object') continue;
        const used = Number(raw.used);
        const tokens = Number(raw.tokens);
        const calls = Number(raw.calls);
        out[sid] = {
            used: Number.isFinite(used) && used >= 0 ? used : 0,
            tokens: Number.isFinite(tokens) && tokens >= 0 ? tokens : 0,
            calls: Number.isFinite(calls) && calls >= 0 ? Math.trunc(calls) : 0,
            lastAt: typeof raw.lastAt === 'string' ? raw.lastAt : null,
        };
    }
    return out;
}

function normalizeLedger(value, sessionId) {
    const base = emptyLedger(sessionId);
    if (!value || typeof value !== 'object') return base;
    return {
        sessionId,
        parentSession: safeSessionId(value.parentSession),
        subagents: normalizeSubagents(value.subagents),
        sessionTotal: Number.isSafeInteger(value.sessionTotal) && value.sessionTotal >= 0 ? value.sessionTotal : 0,
        cost: normalizeCost(value.cost),
        models: value.models && typeof value.models === 'object' ? { ...value.models } : {},
        task: normalizeTask(value.task),
        unregisteredNotified: Boolean(value.unregisteredNotified),
        ratesFallback: Number.isSafeInteger(value.ratesFallback) && value.ratesFallback >= 0 ? value.ratesFallback : 0,
        auto: normalizeAuto(value.auto),
        updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : null,
        burn: Array.isArray(value.burn)
            ? value.burn.filter((n) => Number.isFinite(n) && n >= 0).slice(-12)
            : [],
    };
}

const ledgerCache = new Map(); // 账本文件路径 -> ledger（两种会话 id 形态解析到同一文件时不分裂）

/** 只读：账本不存在就返回 null，绝不顺手建空账本（面板轮询会污染别的会话）。 */
function peekLedger(config, sessionId) {
    try {
        const file = ledgerFileFor(config, sessionId);
        if (!fs.existsSync(file)) return null;
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        return parsed !== null && typeof parsed === 'object' ? parsed : null;
    } catch {
        return null;
    }
}

/** 父会话为后续子代理预置的预算：写在 ledgerDir 下，子账本首次建立时继承一次。 */
function seedPath(config) {
    return path.join(ledgerDir(config), 'subagent-seed.json');
}

function readSeed(config) {
    try {
        const raw = JSON.parse(fs.readFileSync(seedPath(config), 'utf8'));
        if (!raw || !Number.isSafeInteger(raw.tokens) || raw.tokens <= 0) return null;
        return raw;
    } catch {
        return null;
    }
}

function writeSeed(config, seed) {
    try {
        fs.mkdirSync(ledgerDir(config), { recursive: true });
        fs.writeFileSync(seedPath(config), JSON.stringify(seed, null, 2) + '\n', 'utf8');
        return true;
    } catch {
        return false;
    }
}

function loadLedger(config, sessionId) {
    const file = ledgerFileFor(config, sessionId);
    if (ledgerCache.has(file)) return ledgerCache.get(file);
    let ledger = emptyLedger(sessionId);
    try {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
        // 文件里记录的 sessionId 才是这个账本的真实身份（可能带/不带 session- 前缀）。
        ledger = normalizeLedger(raw, typeof raw?.sessionId === 'string' && raw.sessionId ? raw.sessionId : sessionId);
    } catch {
        // 无账本文件：新账本继承父会话预置的子代理预算（一次性，写入后即成为该子会话的登记额）
        const seed = readSeed(config);
        if (seed) {
            applyGrant(ledger, seed.tokens, 'seed:' + (seed.from || 'parent'));
            saveLedger(config, ledger);
        }
    }
    ledgerCache.set(file, ledger);
    return ledger;
}

function saveLedger(config, ledger) {
    const file = ledgerFileFor(config, ledger.sessionId);
    ledgerCache.set(file, ledger);
    try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        ledger.updatedAt = new Date().toISOString();
        fs.writeFileSync(file, JSON.stringify(ledger, null, 2) + '\n', 'utf8');
        try { if (typeof config._notifyChange === 'function') config._notifyChange(); } catch { /* notification is best effort */ }
        return true;
    } catch {
        return false;
    }
}

// 外部 API 路由的 usage 字段名不统一：OpenAI 兼容端点给 prompt_tokens_details.cached_tokens，
// Anthropic 端点给 cache_read_input_tokens。按别名顺序取第一个有限数，取不到才算 0。
const INPUT_KEYS = ['inputTokens', 'prompt_tokens', 'input_tokens'];
const OUTPUT_KEYS = ['outputTokens', 'completion_tokens', 'output_tokens'];
const CACHE_READ_KEYS = ['cacheReadTokens', 'cache_read_input_tokens', 'cachedInputTokens'];
const CACHE_WRITE_KEYS = ['cacheWriteTokens', 'cache_creation_input_tokens'];

/**
 * 按别名顺序取第一个有效数值。`detailsKey` 指定时再取一层嵌套字段
 * （OpenAI 兼容端点把缓存读放在 prompt_tokens_details.cached_tokens）。
 * 只有缓存读走这层嵌套——把它套到别的档位上会把同一个数记两次。
 */
function firstNumber(usage, keys, detailsKey) {
    for (const key of keys) {
        const v = Number(usage[key]);
        if (Number.isFinite(v) && v >= 0) return v;
    }
    if (detailsKey) {
        const details = usage.prompt_tokens_details;
        if (details && typeof details === 'object') {
            const v = Number(details[detailsKey]);
            if (Number.isFinite(v) && v >= 0) return v;
        }
    }
    return 0;
}

/** Provider usage record → 双口径消费 + 三档分词（hit/miss/out/write）。 */
function usageSplit(usage, config, hint = {}) {
    const hints = Array.isArray(config.planModelHints) ? config.planModelHints : DEFAULTS.planModelHints;
    const planHints = Array.isArray(config.planProviderHints) ? config.planProviderHints : DEFAULTS.planProviderHints;
    const u = usage && typeof usage === 'object' ? usage : {};
    const model = String(u.model || u.modelName || u.provider || hint.model || '').toLowerCase();
    // usage chunk 本身不带 provider（实测 usageKeys 只有五个 token 字段），
    // 套餐名只出现在 llm/stream 的 options.provider 上，必须由调用方透传。
    const providerName = String(u.provider || hint.provider || '').toLowerCase();
    // 套餐判定看两处：模型名命中 planModelHints，或 provider 是额度套餐（planProviderHints）。
    const isPlan = hints.some((h) => model.includes(String(h).toLowerCase()))
        || planHints.some((h) => providerName.includes(String(h).toLowerCase()));
    const input = firstNumber(u, INPUT_KEYS);
    const output = firstNumber(u, OUTPUT_KEYS);
    const cacheRead = firstNumber(u, CACHE_READ_KEYS, 'cached_tokens');
    const cacheWrite = firstNumber(u, CACHE_WRITE_KEYS);
    // 两种 provider 字段语义并存（2026-10-30 实测）：
    //   · 分离式：inputTokens 只算未命中，totalTokens = input + cacheRead + output + write
    //     （DeepSeek 实测：20873516 = 134724 + 20604672 + 134120，逐事件成立）；
    //   · 包含式：inputTokens 已含 cacheRead，totalTokens = input + output + write。
    // 旧实现一律按包含式取 max(0, input - cacheRead)：遇到分离式时几乎每步都被夹成 0，
    // 本会话漏记 124,515 未命中（真实 134,724，记成 10,209）。用 totalTokens 同一性判别。
    const totalReported = Number(u.totalTokens);
    const disjoint = Number.isFinite(totalReported) && totalReported > 0
        && Math.abs(totalReported - (input + cacheRead + output + cacheWrite)) <= 1;
    const uncached = Number.isFinite(Number(u.uncachedInputTokens))
        ? Number(u.uncachedInputTokens)
        : disjoint
            ? input
            : Math.max(0, input - cacheRead);
    // provider 报的 totalTokens 优先；它缺席（老 fixture / 老路由）时退回旧公式。
    const totalTokens = Number.isFinite(totalReported) && totalReported > 0
        ? totalReported
        : input + output + cacheRead + cacheWrite;
    return {
        billed: uncached + output,
        quota: totalTokens,
        total: totalTokens,
        model: String(u.model || u.modelName || ''),
        mix: { hit: cacheRead, miss: uncached, out: output, write: cacheWrite },
        isPlan,
    };
}

function fmt(n) {
    const value = Number(n) || 0;
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value >= 10_000_000 ? 1 : 2)}M`;
    if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
    return String(value);
}
/** 预算展示口径（Owner 2026-12-03）：操作员只用 K/M/B 三级，整数不带小数。 */
function fmtUnits(value) {
    const n = Math.max(0, Math.round(Number(value) || 0));
    const trim = (x) => String(Math.round(x * 100) / 100);
    if (n >= 1e9) return trim(n / 1e9) + 'B';
    if (n >= 1e6) return trim(n / 1e6) + 'M';
    if (n >= 1e3) return trim(n / 1e3) + 'K';
    return String(n);
}

function sessionIdOf(agent) {
    // 只认 session.id：agent.id 与 session.id 形态不同，混用会把同一会话记进两个账本。
    return safeSessionId(agent?.session?.id) || 'unknown';
}

function headerOf(agent) {
    const header = agent?.session?.header;
    return header && typeof header === 'object' ? header : null;
}

/** 子代理判定：会话头 origin=subagent，或 delegationDepth>0。 */
function isSubagentAgent(agent) {
    const header = headerOf(agent);
    if (!header) return false;
    if (header.origin === 'subagent') return true;
    const depth = Number(header.delegationDepth);
    return Number.isFinite(depth) && depth > 0;
}

function parentSessionOf(agent) {
    return safeSessionId(headerOf(agent)?.parentSession);
}

/** 把子会话账本与父会话关联（只写一次）。 */
function linkSubagent(config, agent, ledger) {
    if (!isSubagentAgent(agent)) return ledger;
    const parent = parentSessionOf(agent);
    if (parent && parent !== ledger.sessionId && ledger.parentSession !== parent) {
        ledger.parentSession = parent;
        saveLedger(config, ledger);
    }
    return ledger;
}

function parentRemainingOf(config, agent, ledger) {
    const parentId = parentSessionOf(agent) || ledger.parentSession;
    if (!parentId || parentId === ledger.sessionId) return 0;
    const parent = peekLedger(config, parentId);
    if (!parent || !parent.task) return 0;
    return Math.max(0, parent.task.granted - usedOf(parent));
}

/**
 * 阈值文案分层（Owner 2026-11-18）：会话内首次越线给全文（含该做什么），
 * 之后只报预算到哪了——重复的建议每步都要付费，且被忽略一次就会被忽略到底。
 * @param used 已用折算量；granted 本次发放额；crossed 本次越过的阈值；first 是否首次提醒。
 */
function warningText(used, granted, crossed = [], first = true, subagent = false, target = 'parent') {
    const values = {
        used: fmtCount(used),
        granted: fmtCount(granted),
        pct: granted > 0 ? Math.round((used / granted) * 100) + '%' : 'n/a',
    };
    if (!first) return render(MESSAGES.noticeBrief, values);
    const top = Math.max(0, ...crossed);
    const useSubagent = subagent && target !== 'owner';
    if (top >= 1) return render(useSubagent ? MESSAGES.warnStopSubagentFirst : MESSAGES.warnStopFirst, values);
    if (top >= 0.6) return render(useSubagent ? MESSAGES.warnAccelerateSubagentFirst : MESSAGES.warnAccelerateFirst, values);
    return render(useSubagent ? MESSAGES.warnThresholdSubagentFirst : MESSAGES.warnThresholdFirst, values);
}

/** 千分位；0 与非法值都按 0 呈现，绝不显示 NaN。 */
function fmtCount(value) {
    return String(Math.max(0, Math.round(Number(value) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * 提醒不动用户的发言通道：写成 developer/message（role=developer），由会话 surface 承接，
 * GUI 里是开发/上下文行，模型照样在下一步读到。事件必须带 surfaceOp:'append'。
 * 旧实现往 decision.messages 里塞 role:'user'/source:{kind:'user'} 的消息，等于冒充 Owner 说话。
 *
 * 写入时机是硬约束：V4 校验器（dsh-session-persistence-jsonl 的 Relationships.requireStep）
 * 要求 developer/message 落在已打开的 turn+step 里，日志顺序必须是 step/start -> developer/message。
 * 所以本插件只在 agent/request 时刻写入——agent loop 在 step() 内触发它，此刻 step/start 已落盘。
 * 写回 agent/pre-step 就是顺序违规：运行时 session.append 不校验、当场无感，重启加载历史时报
 * "developer/message does not match an open turn and step"，该会话从此 history unavailable。
 */
function developerNotice(text) {
    return {
        role: 'developer',
        id: crypto.randomUUID(),
        content: [{ type: 'text', text }],
        source: { kind: 'cordis-host-runner' },
    };
}

/**
 * 用户消息通道：一条 role=user 的追加消息，source.kind 标明来自插件，
 * 不冒充 Owner（GUI 与导出一眼能看出是谁写的）。
 */
function userNotice(text) {
    return {
        role: 'user',
        id: crypto.randomUUID(),
        content: [{ type: 'text', text }],
        source: { kind: 'budget-watch', form: 'notice' },
    };
}

/**
 * 注入一条提醒。通道由 config.noticeChannel 决定：
 *   · `context`（默认）—— developer/message，上下文注入行；
 *   · `user` —— user/message，模型侧表现为一条用户消息。
 * 两者都是**追加在先有历史之后**，前缀缓存不受影响；system 通道会改写系统提示，破坏缓存，
 * 因此不提供该选项（见 normalizeConfig 的枚举校验）。
 */
function emitNotice(agent, turn, step, text, channel = 'context') {
    const session = agent?.session;
    if (!session || typeof session.append !== 'function') return false;
    // 坐标未知或非法就不写：宁可这一步不提醒，也不伪造 turn/step 制造格式违规。
    if (!Number.isInteger(turn) || !Number.isInteger(step) || turn < 1 || step < 1) return false;
    try {
        if (channel === 'user') {
            // user/message 的 data 就是消息本体（实测该事件无 turn/step 字段），
            // turn/step 只对 developer/message 的落位校验有意义。
            session.append('user/message', userNotice(text), { surfaceOp: 'append' });
        } else {
            session.append('developer/message', {
                turn,
                step,
                message: developerNotice(text),
            }, { surfaceOp: 'append' });
        }
        return true;
    } catch {
        return false;
    }
}

function pctOf(part, whole) {
    return whole > 0 ? `${Math.round((100 * part) / whole)}%` : 'n/a';
}

/**
 * 一行金额速览：¥ 总额（归因不足时才追加 attr%）+ 前两名模型的 hit/miss/out 占比与折算价。
 * 输出预算（Owner 2026-10-29）：它是给模型的 token 钟，不是账单——单价表、legacy 明细、
 * 订阅单列说明都是静态/边缘信息，不再每次回显。
 */
function moneyLine(config, models, sessionTotal) {
    const m = moneyOf(config, models);
    if (m.rows.length === 0) return null;
    const denominator = Math.max(Number(sessionTotal) || 0, m.total);
    const parts = [`money≈${fmtYuan(m.cost)}`];
    if (m.attributedTokens < denominator) parts.push(`attr ${pctOf(m.attributedTokens, denominator)}`);
    if (m.subscriptionTokens > 0) parts.push(`subscription ${fmt(m.subscriptionTokens)}`);
    return parts.join(' ');
}

function shortSession(id) {
    const s = String(id || 'unknown');
    return s.length > 18 ? `${s.slice(0, 18)}…` : s;
}

/**
 * 峰值感知：把「累计坐标」补成「这一次花了多少、窗口里最凶的一次有多凶」。
 * burst = peak / median（同一窗口内），≥3 表示有明显尖峰，模型据此判断是不是自己刚刚
 * 一口气读了太多东西。窗口 12 笔，与 ledger.burn 同源。
 */
function burnSummary(burn) {
    const list = Array.isArray(burn) ? burn.filter((n) => Number.isFinite(n) && n >= 0) : [];
    if (list.length === 0) return null;
    const peak = Math.max(...list);
    const sorted = [...list].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    return {
        last: list[list.length - 1],
        peak,
        idx: list.indexOf(peak) + 1,
        n: list.length,
        burst: median > 0 ? Math.round((peak / median) * 10) / 10 : 0,
    };
}

function statusText(ledger, config, breakdown = false) {
    const models = ledger.models && typeof ledger.models === 'object' ? ledger.models : {};
    const lines = [];
    if (!ledger.task) {
        lines.push(render(MESSAGES.statusUnregistered, { session: ledger.sessionId, total: fmt(ledger.sessionTotal) }));
    } else {
        const base = normalizeCost(ledger.task.baselineCost);
        const used = Math.max(0, ledger.cost.weighted - (ledger.task.baselineWeighted || 0))
            + Math.max(0, ledger.cost.quota - base.quota);
        const pct = `${((used / ledger.task.granted) * 100).toFixed(1)}%`;
        lines.push(render(MESSAGES.statusRegistered, {
            granted: fmt(ledger.task.granted),
            used: fmt(used),
            remaining: fmt(Math.max(0, ledger.task.granted - used)),
            pct,
        }));
    }
    const money = moneyLine(config, models, ledger.sessionTotal);
    if (money) lines.push(money);
    const subagentLine = breakdown ? subagentStatusLine(ledger) : null;
    if (subagentLine) lines.push(subagentLine);
    if (Number(ledger.ratesFallback) > 0) lines.push(render(MESSAGES.statusRatesFallback, { calls: ledger.ratesFallback }));
    if (Array.isArray(config.warnings) && config.warnings.length > 0) lines.push(render(MESSAGES.statusWarning, { warnings: config.warnings.join('; ') }));
    return lines.join('\n');
}

/** 父会话查询时给出子代理消耗占比与逐子代理占比（分母为当前发放区间已用预算）。 */
function subagentStatusLine(ledger) {
    const map = ledger.subagents && typeof ledger.subagents === 'object' ? ledger.subagents : {};
    const rows = Object.entries(map)
        .filter(([, row]) => row && Number(row.used) > 0)
        .sort((a, b) => Number(b[1].used) - Number(a[1].used));
    if (rows.length === 0) return null;
    const used = usedOf(ledger);
    if (!(used > 0)) return null;
    const childUsed = rows.reduce((sum, [, row]) => sum + Number(row.used), 0);
    const parts = rows.map(([id, row]) => shortSession(id) + ' ' + pctOf(Number(row.used), used)).join(', ');
    return render(MESSAGES.statusSubagents, { pct: pctOf(childUsed, used), parts });
}

function resolveSessionId(args, exec) {
    if (args && args.sessionId !== undefined) {
        const explicit = safeSessionId(args.sessionId);
        if (!explicit) return { error: MESSAGES.errSessionIdInvalid };
        return { id: explicit, explicit: true };
    }
    const own = safeSessionId(exec?.agent?.session?.id);
    if (!own) return { error: MESSAGES.errNoSession };
    return { id: own, explicit: false };
}

/** 超量后要连续多少轮没有新的登记，才自动补发一次。 */
const AUTO_DRY_ROUNDS = 2;

/** 自动发放计数：坏值一律归零，绝不让它挡住预算判定。 */
function normalizeAuto(value) {
    const src = value && typeof value === 'object' ? value : {};
    const int = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
    return { lastTurn: int(src.lastTurn), overTurn: int(src.overTurn), dry: int(src.dry), grantTokens: int(src.grantTokens), pendingOrigin: typeof src.pendingOrigin === 'string' ? src.pendingOrigin : '' };
}

/** 本次发放区间内已用的预算单位（重计基线之后；直计费 + 套餐两口径之和）。 */
function usedOf(ledger) {
    const base = normalizeCost(ledger?.task?.baselineCost);
    return Math.max(0, ledger.cost.weighted - (ledger?.task?.baselineWeighted || 0))
        + Math.max(0, ledger.cost.quota - base.quota);
}

/**
 * 登记一笔发放。Owner 规则：从当前实际示数重计，granted=本次发放额，忽略超额与余额，无追加语义。
 * 工具与自动发放共用这一份实现——两条路径写出的账本形状必须一致。
 * @param ledger - 已加载的账本（就地修改）。
 * @param tokens - 发放额（raw token）。
 * @param note - 来源标注（自动发放写 auto:…，便于回读区分）。
 * @param source - 结构化来源 { origin, syncId }；origin 取 auto | manual-ui | manual-tool | officer-sync。
 */
function applyGrant(ledger, tokens, note, source) {
    const at = new Date().toISOString();
    const origin = source && typeof source.origin === 'string' && source.origin ? source.origin : 'manual-ui';
    const grant = {
        id: crypto.randomUUID(),
        tokens,
        at,
        note: typeof note === 'string' ? note.slice(0, 200) : '',
        origin,
        ...(source && source.syncId ? { syncId: String(source.syncId).slice(0, 120) } : {}),
    };
    ledger.task = {
        id: crypto.randomUUID(),
        startedAt: at,
        baselineUsed: ledger.sessionTotal,
        baselineWeighted: ledger.cost.weighted,
        baselineCost: normalizeCost(ledger.cost),
        granted: tokens,
        grants: [...(ledger.task?.grants ?? []).slice(-9), grant],
        announced: {},
    };
    ledger.unregisteredNotified = true;
    ledger.subagents = {};
    ledger.auto = { ...normalizeAuto(ledger.auto), overTurn: 0, dry: 0 };
    return ledger.task;
}

function createRegisterTool(ctx, config) {
    return {
        name: 'budget_register',
        description:
            'Register the token budget the Owner just granted (raw tokens; 1M = 1000000). Call once per grant. '
            + 'Every grant re-baselines from the current reading: granted = this grant, no top-up. '
            + 'Ledgers are per session (this call writes the calling session); pass sessionId only to target another session explicitly. '
            + 'Meter = weighted miss-equivalents: every tier (cache read, cache miss, output, cache write) is folded through the price table, for direct-billed and plan models alike. Sub-agent spend is passed through to the parent ledger and attributed by child session.',
        parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
                tokens: { type: 'integer', minimum: 0, description: 'Grant amount in raw tokens, e.g. 1000000 for "+1M tok"; 0 with `to: "subagents"` clears the pre-placed seed.' },
                note: { type: 'string', description: 'Optional note: which task/owner message this grant came from.' },
                to: { type: 'string', enum: ['self', 'subagents'], description: 'subagents pre-places this grant for child sessions started after this call: each new child ledger inherits it once. Defaults to self.' },
                sessionId: { type: 'string', description: 'Optional explicit session id. Omit to target the calling session (recommended).' },
            },
            required: ['tokens'],
        },
        output: {
            schema: { type: 'string' },
            render: (_args, value) => [{ type: 'text', text: String(value) }],
        },
        async execute(args, exec) {
            const target = resolveSessionId(args, exec);
            if (target.error) return `[budget-watch] ${target.error}`;
            const sessionId = target.id;
            const tokens = args?.tokens;
            if (!Number.isSafeInteger(tokens) || tokens < 0 || (tokens === 0 && args?.to !== 'subagents')) {
                return '[budget-watch] tokens 必须是正的安全整数（例：1000000 表示 1M）。';
            }
            if (args?.to === 'subagents' && tokens === 0) {
                try { fs.unlinkSync(seedPath(config)); } catch { /* already absent */ }
                return '[budget-watch] 已清除子代理预算预置。';
            }
            if (args?.to === 'subagents') {
                const ok = writeSeed(config, { tokens, note: typeof args?.note === 'string' ? args.note.slice(0, 200) : '', at: new Date().toISOString(), from: sessionId });
                if (!ok) return '[budget-watch] 预置子代理预算失败：种子文件不可写。';
                return `[budget-watch] 已为后续子代理预置 granted=${fmt(tokens)}（来源会话 ${sessionId}），每个新建子会话账本继承一次。`;
            }
            const ledger = loadLedger(config, sessionId);
            // Owner 规则：每一笔 "+tok" 都从当前实际示数重计，忽略超额与余额——没有追加语义。
            // 显式登记同时清掉自动发放的轮次计数：模型已经补登，自动兜底不该再插一脚。
            applyGrant(ledger, tokens, args?.note, { origin: 'manual-tool' });
            saveLedger(config, ledger);
            const used = usedOf(ledger);
            const scope = target.explicit ? '（显式指定）' : '';
            return `[budget-watch] session=${ledger.sessionId}${scope} 已登记（重计）granted=${fmt(ledger.task.granted)} used=${fmt(used)} remaining=${fmt(Math.max(0, ledger.task.granted - used))}。`;
        },
    };
}

function createStatusTool(ctx, config) {
    return {
        name: 'budget_status',
        description:
            'One-session token clock: granted/used/remaining/pct for the task budget, plus one ¥ line. Read-only; defaults to the calling session. '
            + 'Pass breakdown:true on a parent session to see what share of used budget came from which sub-agent sessions. '
            + 'Pass sessionId only to inspect another session (e.g. a sub-agent ledger). Check it before wrapping up or asking for more budget.',
        parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
                sessionId: { type: 'string', description: 'Optional explicit session id. Omit to query the calling session (recommended).' },
                breakdown: { type: 'boolean', description: 'Optional: include the sub-agent share of used budget and a per-child session breakdown.' },
            },
        },
        output: {
            schema: { type: 'string' },
            render: (_args, value) => [{ type: 'text', text: String(value) }],
        },
        async execute(args, exec) {
            const target = resolveSessionId(args, exec);
            if (target.error) return `[budget-watch] ${target.error}`;
            return statusText(loadLedger(config, target.id), config, args?.breakdown === true);
        },
    };
}
/** 手动拨款路由：载荷式 POST，由面板或指令集插件调用，不注册模型面工具。 */
const GRANT_ROUTE = '/api/budget-watch/grant';

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on('data', (chunk) => {
            size += chunk.length;
            if (size > 16 * 1024) { reject(new Error('body too large')); req.destroy(); return; }
            chunks.push(chunk);
        });
        req.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8').trim();
            if (text === '') return resolve({});
            try { resolve(JSON.parse(text)); } catch { reject(new Error('invalid JSON body')); }
        });
        req.on('error', reject);
    });
}

const OFFICER_ID = 'budget-officer';
const OFFICER_SESSIONS_SECTION = 'budget.sessions';
const OFFICER_SESSIONS_SCHEMA = 'dsh-budget-officer/budget.sessions@1';

/**
 * 账本写入的唯一实现：HTTP 拨款与 budgetWatch Cordis Service 共用。
 * 成功返回 { ok:true, ... }；输入非法或写入失败返回 { ok:false, error }，绝不抛错。
 */
function performGrant(config, payload) {
    try {
        const body = payload && typeof payload === 'object' ? payload : {};
        const sessionId = safeSessionId(body.sessionId);
        if (sessionId === null) {
            return { ok: false, error: 'sessionId invalid: letters, digits and . _ : - only' };
        }
        const tokens = body.tokens;
        if (!Number.isSafeInteger(tokens) || tokens <= 0) {
            return { ok: false, error: 'tokens must be a positive safe integer' };
        }
        const note = typeof body.note === 'string' && body.note !== '' ? body.note.slice(0, 200) : 'manual: UI grant';
        const origin = body.origin === 'officer-sync' ? 'officer-sync' : 'manual-ui';
        const syncId = typeof body.syncId === 'string' ? body.syncId.slice(0, 120) : '';
        const ledger = loadLedger(config, sessionId);
        if (!ledger.task) {
            const auto = normalizeAuto(ledger.auto);
            auto.grantTokens = tokens;
            auto.pendingOrigin = origin;
            ledger.auto = auto;
            saveLedger(config, ledger);
            return { ok: true, sessionId, deferred: true, nextGrantTokens: tokens };
        }
        applyGrant(ledger, tokens, note, { origin, syncId });
        ledger.task.topUpPending = true;
        saveLedger(config, ledger);
        return { ok: true, sessionId, granted: ledger.task.granted, used: usedOf(ledger) };
    } catch (error) {
        return { ok: false, error: String(error && error.message ? error.message : error) };
    }
}

/** budgetWatch 服务：开放给其他本地插件/预算官只读联动地写入一笔拨款。 */
function createBudgetWatchService(config) {
    return {
        grant(payload) {
            return Promise.resolve(performGrant(config, payload));
        },
    };
}

/** 预算官读模型失败时统一构造结构化 officer 状态（code + kit DiagnosticIssue）。 */
function officerFailure(code, detail, extra = {}) {
    const issue = createDiagnosticIssue({
        code,
        severity: 'warn',
        layer: 'officer',
        source: OFFICER_ID,
        user: {
            title: { zh: '预算官数据不可用', en: 'Budget Officer data unavailable' },
            summary: { zh: '已回退到 budget-watch 本地账本口径', en: 'Fell back to the local budget-watch ledger' },
            nextSteps: [],
        },
        developer: { observed: String(detail || code) },
        llm: { summary: code + ': ' + String(detail || code), facts: { officerId: OFFICER_ID, sectionId: OFFICER_SESSIONS_SECTION } },
    });
    return { ok: false, source: 'budget-officer', code, issue, ...extra };
}

function statusFromOfficerResult(result) {
    const code = result && typeof result.code === 'string' ? result.code : 'E_SECTION_UNAVAILABLE';
    const issue = result && result.issue && typeof result.issue === 'object'
        ? result.issue
        : officerFailure(code, code).issue;
    const status = { ok: false, source: 'budget-officer', code, issue };
    if (result && typeof result.schema === 'string') status.schema = result.schema;
    if (result && typeof result.observedAt === 'string') status.observedAt = result.observedAt;
    return status;
}

function extractOfficerSessions(data) {
    if (Array.isArray(data)) return data;
    if (data && typeof data === 'object') {
        for (const key of ['sessions', 'items', 'list', 'records']) {
            if (Array.isArray(data[key])) return data[key];
        }
        if (data.sessions && typeof data.sessions === 'object') {
            return Object.entries(data.sessions).map(([id, item]) => (
                item && typeof item === 'object' ? { sessionId: id, ...item } : { sessionId: id }
            ));
        }
    }
    return null;
}

function normalizeSessionKey(id) {
    const raw = typeof id === 'string' ? id.trim() : '';
    return raw.startsWith('session-') ? raw.slice('session-'.length) : raw;
}

function normalizeOfficerSession(item) {
    if (!item || typeof item !== 'object') return null;
    const m = item.metrics && typeof item.metrics === 'object' ? item.metrics : {};
    const b = item.budget && typeof item.budget === 'object' ? item.budget : {};
    const pickNum = (...values) => {
        for (const value of values) {
            if (value === null || value === undefined || value === '') continue;
            const n = Number(value);
            if (Number.isFinite(n)) return n;
        }
        return null;
    };
    let used = pickNum(item.used, item.usedWeighted, item.usedTokens, item.consumed, m.used, m.usedWeighted, b.used);
    const granted = pickNum(item.granted, item.grantedTokens, item.limit, item.total, item.budgetTokens, m.granted, m.limit, b.granted, b.limit);
    let remaining = pickNum(item.remaining, item.remainingTokens, item.left, m.remaining, b.remaining);
    const ratioField = pickNum(item.budgetPct, m.budgetPct, b.budgetPct);
    const percentField = pickNum(item.pct, item.usedPct, item.usagePct, m.pct, m.usedPct, m.usagePct, b.pct, b.usedPct, b.usagePct);
    let pct = used !== null && granted !== null && granted > 0
        ? used / granted
        : (ratioField !== null ? ratioField : (percentField !== null ? percentField / 100 : null));
    if (used === null && pct !== null && granted !== null) used = pct * granted;
    if (remaining === null && used !== null && granted !== null) remaining = Math.max(0, granted - used);
    const rawId = item.sessionId ?? item.id ?? item.session ?? item.key ?? '';
    const title = typeof item.title === 'string' ? item.title
        : typeof item.name === 'string' ? item.name
            : typeof item.label === 'string' ? item.label : '';
    return {
        sessionId: typeof rawId === 'string' ? rawId : String(rawId),
        title,
        used,
        granted,
        remaining,
        budgetPct: pct,
    };
}

function levelFromPct(pct) {
    if (typeof pct !== 'number' || !Number.isFinite(pct)) return 'idle';
    if (pct >= 1.0) return 'stop';
    if (pct >= 0.6) return 'warn';
    return 'ok';
}

/** 将预算官 section 合并进面板状态：仅 ok 且未陈旧且匹配到会话时才覆盖本地指标。 */
function mergeOfficerPanel(localState, result, requestedSessionId) {
    const base = { ...localState };
    if (!result || result.ok !== true) {
        base.officer = statusFromOfficerResult(result);
        return base;
    }
    const meta = {
        schema: typeof result.schema === 'string' ? result.schema : OFFICER_SESSIONS_SCHEMA,
        observedAt: typeof result.observedAt === 'string' ? result.observedAt : null,
    };
    const sessions = extractOfficerSessions(result.data);
    if (sessions === null) {
        base.officer = officerFailure('E_SECTION_INVALID', 'section data has no sessions list', meta);
        return base;
    }
    const wanted = normalizeSessionKey(requestedSessionId);
    const match = sessions.find((item) => {
        if (!item || typeof item !== 'object') return false;
        const raw = item.sessionId ?? item.id ?? item.session ?? item.key;
        return normalizeSessionKey(raw) === wanted;
    });
    if (!match) {
        base.officer = officerFailure('E_SESSION_NOT_FOUND', 'no budget-officer session matches ' + String(requestedSessionId), meta);
        return base;
    }
    const metrics = normalizeOfficerSession(match);
    if (!metrics || metrics.used === null && metrics.granted === null && metrics.budgetPct === null) {
        base.officer = officerFailure('E_SECTION_INVALID', 'matched session carries no normalized budget metrics', meta);
        return base;
    }
    const { reason: _reason, ...rest } = base;
    const granted = metrics.granted !== null ? metrics.granted : (typeof base.granted === 'number' ? base.granted : null);
    const used = metrics.used !== null ? metrics.used : null;
    const pct = metrics.budgetPct;
    return {
        ...rest,
        ok: true,
        sessionId: requestedSessionId,
        source: 'budget-officer',
        title: metrics.title,
        granted,
        used: used === null ? null : Math.round(used),
        remaining: metrics.remaining,
        budgetPct: pct,
        pct,
        level: levelFromPct(pct),
        officer: {
            ok: true,
            source: 'budget-officer',
            sessionId: metrics.sessionId,
            schema: meta.schema,
            observedAt: meta.observedAt,
            stale: false,
            code: null,
            issue: null,
        },
    };
}

/**
 * 手动拨款：复用 applyGrant 写账本，额外置 task.topUpPending。
 * 与自动发放、budget_register 工具的唯一差别就是这一行标记——注入只对手动口径成立。
 */
function createGrantHandler(config) {
    const send = (res, status, body) => {
        res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        res.end(JSON.stringify(body));
    };
    return async (req, res) => {
        try {
            if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'method not allowed' });
            const body = await readJsonBody(req);
            const result = performGrant(config, body);
            if (result.ok) return send(res, 200, result);
            const validation = result.error === 'sessionId invalid: letters, digits and . _ : - only'
                || result.error === 'tokens must be a positive safe integer';
            return send(res, validation ? 400 : 500, result);
        } catch (error) {
            return send(res, 500, { ok: false, error: String(error && error.message ? error.message : error) });
        }
    };
}



/** 面板路由：纯 GUI，不注册任何模型面工具。 */
export const PANEL_ROUTE = '/api/budget-watch/panel';
export const EVENTS_ROUTE = '/api/budget-watch/events';





/** 最近 5 分钟内被写过的会话数，用于判断「最近活跃」是否足以代表当前页面。 */
function recentLedgerSessions(config) {
    try {
        const dir = ledgerDir(config);
        const now = Date.now();
        let count = 0;
        for (const name of fs.readdirSync(dir)) {
            if (!name.endsWith('.json')) continue;
            const full = path.join(dir, name);
            try { if (now - fs.statSync(full).mtimeMs < 5 * 60 * 1000) count += 1; } catch { /* 忽略 */ }
        }
        return count;
    } catch {
        return 0;
    }
}

/** 折算口径快照：价表是否加载成功、收录多少模型、何时抓取、错误原文。 */
function ratesSummary(config) {
    const book = config && config.rates;
    if (!book || typeof book.state !== 'function') {
        return { present: false, loaded: false, status: 'absent', models: 0, conflicts: 0, fetchedAt: 0, lastError: 'rates source not created' };
    }
    let state = null;
    try { state = book.state(); } catch { state = null; }
    if (state === null || typeof state !== 'object') {
        return { present: true, loaded: false, status: 'error', models: 0, conflicts: 0, fetchedAt: 0, lastError: 'rates state threw' };
    }
    const models = Number(state.models) || 0;
    return {
        present: true,
        loaded: models > 0,
        status: String(state.status || 'unknown'),
        models,
        conflicts: Number(state.conflicts) || 0,
        fetchedAt: Number(state.fetchedAt) || 0,
        lastError: state.lastError === null || state.lastError === undefined ? null : String(state.lastError),
    };
}
export function panelState(config, sessionId) {
    const ledger = peekLedger(config, sessionId);
    if (ledger === null) return { ok: false, reason: 'no-ledger', sessionId, rates: ratesSummary(config) };
    const task = ledger.task || null;
    const used = task
        ? Math.max(0, ledger.cost.weighted - (task.baselineWeighted || 0)) + Math.max(0, (ledger.cost.quota || 0) - (Number(task.baselineCost && task.baselineCost.quota) || 0))
        : 0;
    return {
        ok: true,
        sessionId,
        granted: task ? task.granted : null,
        used: Math.round(used),
        budgetPct: task && task.granted > 0 ? used / task.granted : null,
        level: task && task.granted > 0 ? (used / task.granted >= 1.0 ? 'stop' : used / task.granted >= 0.6 ? 'warn' : 'ok') : 'idle',
        ratesFallback: Number(ledger.ratesFallback) || 0,
        rates: ratesSummary(config),
        config: {
            autoRegister: config.autoRegister !== false,
            autoRegisterTokens: config.autoRegisterTokens,
            autoRegisterSubagents: config.autoRegisterSubagents === true,
            subagentStartFromParent: config.subagentStartFromParent !== false,
            subagentWarnTarget: config.subagentWarnTarget === 'owner' ? 'owner' : 'parent',
            thresholds: Array.isArray(config.thresholds) ? config.thresholds : [],
            dryRounds: AUTO_DRY_ROUNDS,
        },
    };
}

/**
 * 浏览器没有 slot props 时，从请求本身认会话：页面地址(referer)或 cookie 里的 UUID，
 * 并且必须能在账本目录里找到同名文件——宁可认不出，也不猜。
 */
function sessionFromRequest(config, req) {
    const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
    const candidates = [];
    const headers = (req && req.headers) || {};
    if (typeof headers.referer === 'string') candidates.push(headers.referer);
    if (typeof headers.cookie === 'string') candidates.push(headers.cookie);
    if (typeof headers.origin === 'string') candidates.push(headers.origin);
    for (const raw of candidates) {
        const match = raw.match(uuid);
        if (!match) continue;
        const id = match[0].toLowerCase();
        try {
            if (fs.existsSync(ledgerFileFor(config, id))) return id;
        } catch { /* 继续找下一个来源 */ }
    }
    return null;
}

export function createPanelHandler(config, ctx) {
    return (req, res) => {
        const finish = (state) => {
            res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
            res.end(JSON.stringify(state));
        };
        const fail = (error) => {
            res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: String(error && error.message ? error.message : error) }));
        };
        try {
            const url = new URL(String(req?.url || '/'), 'http://localhost');
            const explicit = url.searchParams.get('session') || sessionFromRequest(config, req);
            const sessionId = explicit || lastActiveSessionId || 'unknown';
            // 多会话时不允许用「最近活跃」冒充：宁可说不知道，也不串会话的示数。
            if (!explicit && recentLedgerSessions(config) > 1) {
                res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
                res.end(JSON.stringify({ ok: false, reason: 'ambiguous-session', candidates: recentLedgerSessions(config) }));
                return;
            }
            const local = panelState(config, sessionId);
            // 无 officerPlatform 服务时同步回退，保证既有同步调用方行为不变。
            if (!getOfficerPlatformService(ctx)) {
                finish(mergeOfficerPanel(local, { ok: false, code: 'E_PLATFORM_UNAVAILABLE' }, sessionId));
                return;
            }
            readOfficerSection(ctx, OFFICER_ID, OFFICER_SESSIONS_SECTION, {
                expectedSchema: OFFICER_SESSIONS_SCHEMA,
                maxAgeMs: config.officerMaxAgeMs,
            }).then((result) => {
                try { finish(mergeOfficerPanel(local, result, sessionId)); } catch (error) { fail(error); }
            }).catch((error) => {
                try { finish(mergeOfficerPanel(local, { ok: false, code: 'E_PLATFORM_ERROR', issue: createDiagnosticIssue({ code: 'E_PLATFORM_ERROR', source: OFFICER_ID, developer: { observed: String(error && error.message ? error.message : error) } }) }, sessionId)); } catch { fail(error); }
            });
        } catch (error) {
            fail(error);
        }
    };
}

export const SETTINGS_FIELDS = Object.freeze([
    { key: 'enabled', type: 'boolean', label: '总开关', hint: '关掉后不发阈值提醒、不自动发放；工具与面板仍在。' },
    { key: 'autoRegister', type: 'boolean', label: '自动发放', hint: '新会话自动登记一次；超量后连续两轮无登记再补发。' },
    { key: 'autoRegisterTokens', type: 'number', min: 1000, max: 10000000, label: '自动发放额度', hint: 'raw token，默认 100000。' },
    { key: 'thresholds', type: 'numberList', min: 0, max: 1, label: '提醒阈值', hint: '如 0.6,1.0 —— 占已发放额度的比例。' },
    {
        key: 'noticeChannel',
        type: 'enum',
        label: '提醒通道',
        hint: 'context=上下文注入行（developer）；user=用户消息。两者都追加在历史末尾、不破坏前缀缓存；system 会改写系统提示，故不提供。',
        options: [
            { value: 'context', label: '上下文注入（developer）' },
            { value: 'user', label: '用户消息（user）' },
        ],
    },
    { key: 'remindUnregistered', type: 'boolean', label: '未登记提醒', hint: '没有预算登记时也提醒。' },
    { key: 'autoRegisterSubagents', type: 'boolean', label: '子代理自动补发', hint: '子代理超量后连续两轮无登记时也自动补发；默认关。' },
    { key: 'subagentStartFromParent', type: 'boolean', label: '子代理起点拨父余额', hint: '子代理首次自动发放取父会话可用余额与自动发放额度的较大值；关闭则总按自动发放额度。' },
    {
        key: 'subagentWarnTarget',
        type: 'enum',
        label: '子代理警告对象',
        hint: 'parent=告知父模型给自己拨款（默认）；owner=与主模型一样告知 Owner。',
        options: [
            { value: 'parent', label: '父模型拨款（parent）' },
            { value: 'owner', label: 'Owner 拨款（owner）' },
        ],
    },
    { key: 'officerMaxAgeMs', type: 'number', min: 1000, max: 3600000, label: '预算官读数有效期', hint: '毫秒；budget.sessions 超过此年龄即视为陈旧并回退本地账本（默认 120000）。' },
    { key: 'debugProbe', type: 'boolean', label: '调试探针', hint: '额外诊断输出。' },
    { key: 'planModelHints', type: 'stringList', label: '套餐模型', hint: '模型名含这些子串时按套餐总量计费。' },
]);

export function apply(ctx, rawConfig) {
    const config = normalizeConfig(rawConfig);
    overlayStored('budget-watch', SETTINGS_FIELDS, config);
    const events = createSseHub({ eventName: 'budget' });
    let notifyPending = false;
    const notifyChange = () => {
        if (notifyPending) return;
        notifyPending = true;
        const timer = setTimeout(() => {
            notifyPending = false;
            try { events.broadcast({ at: Date.now() }); } catch { /* best effort */ }
        }, 30);
        if (timer && typeof timer.unref === 'function') timer.unref();
    };
    try { Object.defineProperty(config, '_notifyChange', { value: notifyChange, enumerable: false, configurable: true }); } catch { config._notifyChange = notifyChange; }

    // 折算关系源：先用磁盘缓存顶上，缓存过期才在后台刷新。任何失败都退回 config.prices。
    // 绝不 await、绝不进入 llm/stream 路径——记账永远是同步的。
    try {
        const rates = createRates({
            dir: path.join(ledgerDir(config), 'rates'),
            url: typeof config.ratesUrl === 'string' && config.ratesUrl !== '' ? config.ratesUrl : undefined,
            ttlHours: Number(config.ratesRefreshHours),
            disabled: process.env.DSH_BUDGET_WATCH_OFFLINE === '1',
            log: () => {},
            onChange: notifyChange,
        });
        config.rates = rates;
        rates.load();
    }
    catch {
        // 折算源不可用时保持 config.prices / defaultRates 的老口径。
    }

    ctx.tools.register(createRegisterTool(ctx, config));
    ctx.tools.register(createStatusTool(ctx, config));

    // 受控 Cordis Service：向同宿主插件开放 grant；宿主不支持 provide 时安全跳过。
    if (typeof ctx.provide === 'function') {
        try { ctx.provide('budgetWatch', createBudgetWatchService(config)); } catch { /* 已被同根提供时不阻断加载 */ }
    }


    // 计量：观察每次带 sessionId 的流式模型调用的 provider usage。
    ctx.on('llm/stream', (options, next) => meterStream(config, options, next()));

    // 提醒只在 agent/request 时刻写：它在 step() 内部触发，此时 step/start 已落盘，
    // 写出的 developer/message 落在合法打开的 step 里（与 V4 校验器的顺序要求一致）。
    // 放在 agent/pre-step 会写在该 step 打开之前，日志顺序违规，重启后整段历史读不出来。
    ctx.on('agent/request', (payload, next) => {
        try {
            noteActiveSession(payload.agent);
            const sid = sessionIdOf(payload.agent);
            if (sid !== 'unknown') linkSubagent(config, payload.agent, loadLedger(config, sid));
            const autoText = autoBudgetOnRequest(config, payload.agent, payload.turn, payload.step);
            if (autoText !== null) emitNotice(payload.agent, payload.turn, payload.step, autoText, config.noticeChannel);
        } catch {
            // 自动发放失败绝不影响 agent 流程。
        }
        try {
            noticeOnRequest(config, payload.agent, payload.turn, payload.step);
        } catch {
            // 任何异常都不影响 agent 流程：预算看门狗永不阻断。
        }
        return next();
    });

    if (typeof ctx.webServer?.register === 'function' && typeof ctx.effect === 'function') {
        ctx.effect(() => ctx.webServer.register({ kind: 'exact', auth: 'required', path: PANEL_ROUTE, handler: createPanelHandler(config, ctx) }));
        const settingsRoute = (req, res) => {
            const result = handleSettings('budget-watch', SETTINGS_FIELDS, config, req, res);
            if (req && req.method === 'POST') {
                if (result && typeof result.then === 'function') result.then(() => notifyChange(), () => {});
                else notifyChange();
            }
            return result;
        };
        ctx.effect(() => ctx.webServer.register({ kind: 'exact', auth: 'required', path: '/api/budget-watch/config', handler: settingsRoute }));
        // 手动拨款（Owner 2026-12-03）：面板与指令集直接拨款，是唯一会置 topUpPending 的入口。
        ctx.effect(() => ctx.webServer.register({ kind: 'exact', auth: 'required', path: GRANT_ROUTE, handler: createGrantHandler(config) }));
        ctx.effect(() => ctx.webServer.register({
            kind: 'exact', auth: 'required', path: EVENTS_ROUTE,
            handler: (req, res) => {
                if (req.method !== 'GET') { res.writeHead(405, { allow: 'GET' }); res.end(); return; }
                if (rejectCrossOrigin(req, res)) return;
                res.writeHead(200, {
                    'content-type': 'text/event-stream; charset=utf-8',
                    'cache-control': 'no-cache, no-transform',
                    connection: 'keep-alive',
                });
                if (typeof res.flushHeaders === 'function') res.flushHeaders();
                events.attach(res);
            },
        }));
        ctx.effect(() => () => events.close());
    }
}

/**
 * 自动发放（Owner 2026-11-01）。两条规则：
 *  1. 新会话（账本里还没有任何发放）→ 按 autoRegisterTokens 自动登记一次，静默；
 *  2. 超量之后，连续 AUTO_DRY_ROUNDS 轮（turn，不是 step）没有新的 budget_register，
 *     就在下一轮开头的请求里再自动登记一次，并追加一条很短的说明。
 * 计数只在每轮第一次请求时推进：同一轮内的多个 step 不会把轮数刷满。
 * @returns {string|null} 需要追加给模型的说明；静默登记返回 null。
 */
/** 会话头部与设置卡片拿不到 props 时的回退：面板默认服务最近活跃会话。 */
let lastActiveSessionId = 'unknown';

function noteActiveSession(agent) {
    try {
        const sessionId = sessionIdOf(agent);
        if (sessionId !== 'unknown') lastActiveSessionId = sessionId;
    } catch {
        // 回退值不值得影响主流程。
    }
}

function autoBudgetOnRequest(config, agent, turn, step) {
    if (!config.autoRegister) return null;
    if (!Number.isInteger(turn) || turn < 1) return null;
    const sessionId = sessionIdOf(agent);
    if (sessionId === 'unknown') return null;
    const ledger = loadLedger(config, sessionId);
    linkSubagent(config, agent, ledger);
    const auto = normalizeAuto(ledger.auto);
    const subagent = isSubagentAgent(agent);

    // 规则 1：新会话，静默按默认额度登记。
    if (!ledger.task) {
        // 会话尚未开始就拨款：额度留到会话起点那次自动登记，避免在系统提示词前插一条通知。
        const pending = Number(auto.grantTokens);
        let startTokens = Number.isSafeInteger(pending) && pending > 0 ? pending : config.autoRegisterTokens;
        if (!(Number.isSafeInteger(pending) && pending > 0) && subagent && config.subagentStartFromParent !== false) {
            startTokens = Math.max(config.autoRegisterTokens, parentRemainingOf(config, agent, ledger));
        }
        const pendingOrigin = auto.pendingOrigin === 'manual-ui' || auto.pendingOrigin === 'officer-sync' || auto.pendingOrigin === 'manual-tool' ? auto.pendingOrigin : 'auto';
        applyGrant(ledger, startTokens, pendingOrigin === 'auto' ? 'auto: session start' : 'manual: deferred grant', { origin: pendingOrigin });
        auto.pendingOrigin = '';
        auto.grantTokens = 0;
        auto.lastTurn = turn;
        ledger.auto = auto;
        saveLedger(config, ledger);
        return null;
    }

    // 子代理默认不做超量后的自动补发；打开 autoRegisterSubagents 才沿用主会话规则。
    if (subagent && !config.autoRegisterSubagents) return null;

    if (turn === auto.lastTurn) return null; // 同一轮内的 step 不推进轮次计数
    auto.lastTurn = turn;

    if (usedOf(ledger) < ledger.task.granted) {
        auto.overTurn = 0;
        auto.dry = 0;
        ledger.auto = auto;
        saveLedger(config, ledger);
        return null;
    }
    if (auto.overTurn === 0) {
        // 超量首次出现的这一轮即计入「没有登记的轮」（Owner 2026-11-03：超量轮本身也计入）。
        auto.overTurn = turn;
        auto.dry = 1;
        ledger.auto = auto;
        saveLedger(config, ledger);
        return null;
    }
    if (auto.dry < AUTO_DRY_ROUNDS) {
        auto.dry += 1;
        ledger.auto = auto;
        saveLedger(config, ledger);
        return null;
    }

    // 规则 2：连续 AUTO_DRY_ROUNDS 轮没有新的登记 → 本轮开头自动补发。
    applyGrant(ledger, config.autoRegisterTokens, 'auto: dry rounds', { origin: 'auto' });
    auto.lastTurn = turn;
    ledger.auto = auto;
    saveLedger(config, ledger);
    return render(MESSAGES.autoRegistered, {
        rounds: AUTO_DRY_ROUNDS,
        granted: fmt(ledger.task.granted),
    });
}

/**
 * 一次请求开始前检查阈值，需要时写一条 developer/message。
 * 坐标取自当前请求的 turn/step：这两个值对应一个已经打开的 step。
 * 送不出去就不记账（下一步重试），避免「提醒丢了但阈值已标灰」。
 * @param config - 规范化配置。
 * @param agent - 触发本次请求的 Agent（payload.agent 由 agentEvents 融合注入）。
 * @param turn - 本次请求所属 turn。
 * @param step - 本次请求所属 step，必须已打开。
 */
function noticeOnRequest(config, agent, turn, step) {
    if (!config.enabled) return;
    const session = agent?.session;
    if (!session || typeof session.append !== 'function') return;
    const sessionId = sessionIdOf(agent);
    const ledger = loadLedger(config, sessionId);
    // 手动拨款告知（Owner 2026-12-03）：只由 GRANT_ROUTE 置位，自动发放与模型自调 budget_register 不置位。
    // 一次有效注入后清标记；送不出去就留着下一步重试。
    if (ledger.task && ledger.task.topUpPending === true) {
        const toppedUp = render(MESSAGES.budgetToppedUp, { granted: fmtUnits(ledger.task.granted), remaining: fmtUnits(Math.max(0, ledger.task.granted - usedOf(ledger))) });
        if (!emitNotice(agent, turn, step, toppedUp, config.noticeChannel)) return;
        ledger.task.topUpPending = false;
        saveLedger(config, ledger);
        return;
    }

    let text = null;
    let crossed = [];
    if (ledger.task) {
        const base = normalizeCost(ledger.task.baselineCost);
        const used = Math.max(0, ledger.cost.weighted - (ledger.task.baselineWeighted || 0))
            + Math.max(0, ledger.cost.quota - base.quota);
        crossed = config.thresholds.filter((t) => used / ledger.task.granted >= t && !ledger.task.announced[String(t)]);
        // 首次越线给全文（含该做什么），此后只报位置——与探索熔断同一口径。
        if (crossed.length > 0) text = warningText(used, ledger.task.granted, crossed, !ledger.task.noticeFullSent, isSubagentAgent(agent), config.subagentWarnTarget);
    } else if (config.remindUnregistered && ledger.sessionTotal > 0 && !ledger.unregisteredNotified) {
        text = render(MESSAGES.statusUnregistered, { total: fmt(ledger.sessionTotal) });
    }

    if (text === null) return;
    if (!emitNotice(agent, turn, step, text, config.noticeChannel)) return;
    if (ledger.task) {
        for (const t of crossed) ledger.task.announced[String(t)] = true;
        ledger.task.noticeFullSent = true;
    } else {
        ledger.unregisteredNotified = true;
    }
    saveLedger(config, ledger);
}

async function* meterStream(config, options, upstream) {
    // 规范化后只认安全 id：记账用的 sessionId 与工具查询用的 session.id
    // 若形态不同（带/不带 session- 前缀），ledgerFileFor 会解析回同一个文件。
    const sessionId = safeSessionId(options?.sessionId);
    const optModel = String(
        options?.model || options?.modelId || options?.model_id
        || options?.request?.model || options?.request?.modelId
        || options?.provider?.model || ''
    );
    const optProvider = String(options?.provider || options?.request?.provider || '');
    try {
        for await (const chunk of upstream) {
            if (sessionId && chunk && chunk.type === 'usage' && chunk.usage) {
                try {
                    const ledger = loadLedger(config, sessionId);
                    const split = usageSplit(chunk.usage, config, { model: optModel, provider: optProvider });
                    if (config.debugProbe) {
                        try {
                            fs.writeFileSync(path.join(baseHome(config), 'budget-watch', 'probe.json'), JSON.stringify({
                                optionKeys: Object.keys(options || {}),
                                optionModel: optModel,
                                optionProvider: optProvider,
                                usageKeys: Object.keys(chunk.usage || {}),
                                usageSample: chunk.usage,
                            }, null, 2) + '\n', 'utf8');
                        } catch { /* probe 失败不影响记账 */ }
                    }
                    ledger.sessionTotal += split.total;
                    // 每模型三档累计（金钱锚点 + 性价比曲线的原料）。
                    // provider 只作标签桶，永不作为价格键（H 终审缺陷 3）。
                    const key = split.model || optModel
                        || (optProvider ? `provider:${optProvider}` : '?');
                    ledger.models = ledger.models && typeof ledger.models === 'object' ? ledger.models : {};
                    const acc = normalizeMix(ledger.models[key]);
                    acc.hit += split.mix.hit;
                    acc.miss += split.mix.miss;
                    acc.out += split.mix.out;
                    acc.write += split.mix.write;
                    ledger.models[key] = acc;
                    // 双口径累计：直计费模型计 billed，套餐模型计 quota；预算按两者之和评估。
                    // **两者都先折算成「等效未命中 token」**：套餐按 token 计量，但缓存读、输出
                    // 与未命中的单价不同，直接累加总量会把 1 个缓存读算成 1 个未命中，额度虚高数十倍。
                    const w = weightedOf(config, split.mix, key);
                    const folded = w !== null ? w : null;
                    if (folded !== null && usesFallback(config, key)) ledger.ratesFallback += 1;
                    const quotaInc = split.isPlan ? (folded !== null ? folded : split.quota) : (folded === null ? split.quota : 0);
                    const weightedInc = split.isPlan ? 0 : (folded !== null ? folded : 0);
                    const billedInc = split.isPlan ? 0 : split.billed;
                    ledger.cost.quota += quotaInc;
                    ledger.cost.weighted += weightedInc;
                    ledger.cost.billed += billedInc;
                    // 峰值感知：这一次调用花了多少预算单位（与预算比较同一单位）。
                    const spend = split.isPlan ? (folded !== null ? folded : split.quota) : split.billed;
                    if (!Array.isArray(ledger.burn)) ledger.burn = [];
                    ledger.burn.push(spend);
                    if (ledger.burn.length > 12) ledger.burn.shift();
                    saveLedger(config, ledger);
                    passSpendToAncestors(config, ledger, {
                        quotaInc, weightedInc, billedInc, spend, split, key,
                        fallback: folded !== null && usesFallback(config, key),
                    });
                } catch {
                    // 记账失败不打断流
                }
            }
            yield chunk;
        }
    } catch (error) {
        throw error;
    }
}

/** 子代理消耗透传给父会话（可沿父链上溯），并按直属子会话记账。 */
function passSpendToAncestors(config, spendingLedger, delta) {
    let current = spendingLedger;
    const seen = new Set([current.sessionId]);
    while (current && current.parentSession && !seen.has(current.parentSession)) {
        const parentId = current.parentSession;
        const parent = loadLedger(config, parentId);
        if (!parent || parent === current) break;
        parent.sessionTotal = (Number(parent.sessionTotal) || 0) + delta.split.total;
        parent.cost.quota = (Number(parent.cost.quota) || 0) + delta.quotaInc;
        parent.cost.weighted = (Number(parent.cost.weighted) || 0) + delta.weightedInc;
        parent.cost.billed = (Number(parent.cost.billed) || 0) + delta.billedInc;
        parent.models = parent.models && typeof parent.models === 'object' ? parent.models : {};
        const acc = normalizeMix(parent.models[delta.key]);
        acc.hit += delta.split.mix.hit;
        acc.miss += delta.split.mix.miss;
        acc.out += delta.split.mix.out;
        acc.write += delta.split.mix.write;
        parent.models[delta.key] = acc;
        if (delta.fallback) parent.ratesFallback = (Number(parent.ratesFallback) || 0) + 1;
        parent.subagents = parent.subagents && typeof parent.subagents === 'object' ? parent.subagents : {};
        const prev = parent.subagents[current.sessionId] || { used: 0, tokens: 0, calls: 0 };
        parent.subagents[current.sessionId] = {
            used: Number(prev.used || 0) + delta.quotaInc + delta.weightedInc,
            tokens: Number(prev.tokens || 0) + delta.split.total,
            calls: Number(prev.calls || 0) + 1,
            lastAt: new Date().toISOString(),
        };
        if (!Array.isArray(parent.burn)) parent.burn = [];
        parent.burn.push(delta.spend);
        if (parent.burn.length > 12) parent.burn.shift();
        saveLedger(config, parent);
        seen.add(parentId);
        current = parent;
    }
}
