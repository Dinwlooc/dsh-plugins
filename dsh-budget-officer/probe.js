// Manual quota calibration probe (探测标定).
// One shared runner drives provider-specific adapters: detect -> snapshot ->
// sendMinimal (one fixed minimal prompt, no tools, no retry) -> wait -> snapshot
// -> verify same bucket/resetTime, delta used > noiseFloor, cost computable ->
// normalize to 0..1 delta used and derive window-equivalent CNY.
import fs from 'node:fs';
import path from 'node:path';
import { execFile, exec } from 'node:child_process';
import { DEFAULTS } from './config.js';
import { resolveProviderAlias } from './funding.js';

function probeSettings(config = {}) {
    return { ...DEFAULTS.probe, ...(config && typeof config.probe === 'object' && config.probe ? config.probe : {}) };
}
function parseJsonLoose(text) {
    const s = String(text || '').trim();
    if (!s) return null;
    try { return JSON.parse(s); } catch {}
    const start = s.search(/[\[{]/);
    const end = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
    if (start >= 0 && end > start) { try { return JSON.parse(s.slice(start, end + 1)); } catch {} }
    return null;
}
function normalizeBucketName(raw) {
    const candidates = [raw.window, raw.id, raw.name, raw.bucket].map((value) => String(value || '').trim().toLowerCase()).filter(Boolean);
    for (const value of candidates) {
        if (/^(\d+(?:\.\d+)?)([hdwm])$/.test(value)) return value;
        if (value === 'weekly' || /week|7\s*d/.test(value)) return '7d';
        if (value === 'monthly' || /month|30\s*d/.test(value)) return '30d';
        if (value === 'daily') return '1d';
        if (value === '5h' || /five\s*hour|5\s*h/.test(value)) return '5h';
    }
    return '';
}
export function parseProbeBuckets(stdout) {
    const data = parseJsonLoose(stdout);
    const out = [];
    if (!data || typeof data !== 'object') return out;
    const push = (raw, groupName) => {
        if (!raw || typeof raw !== 'object') return;
        const name = normalizeBucketName(raw);
        let remaining = raw.remainingFraction;
        if (remaining === undefined) remaining = raw.remaining_fraction;
        if (remaining === undefined && raw.remainingPct !== undefined) remaining = Number(raw.remainingPct) / 100;
        if (remaining === undefined) remaining = raw.remaining !== undefined ? raw.remaining : raw.remaining_ratio;
        if (typeof remaining === 'string') remaining = remaining.includes('%') ? Number(remaining.replace('%', '')) / 100 : Number(remaining);
        if (typeof remaining !== 'number' || !Number.isFinite(remaining) || remaining < 0 || remaining > 1) return;
        const resetTime = String(raw.resetTime || raw.reset_time || raw.resetAt || raw.resetsAt || '');
        if (!name || !resetTime) return;
        out.push({ name, remainingFraction: remaining, resetTime, ...(groupName ? { group: String(groupName) } : {}) });
    };
    if (Array.isArray(data)) { for (const raw of data) push(raw); return out; }
    if (data.individual && typeof data.individual === 'object') {
        const plan = data.individual;
        const addCredits = (name, quota) => {
            if (!quota || typeof quota !== 'object') return;
            let remaining = null;
            if (typeof quota.remainingPct === 'number') remaining = quota.remainingPct / 100;
            else if (typeof quota.usedPct === 'number') remaining = 1 - quota.usedPct / 100;
            else if (typeof quota.total === 'number' && quota.total > 0 && typeof quota.remaining === 'number') remaining = quota.remaining / quota.total;
            if (remaining === null || !Number.isFinite(remaining)) return;
            const resetTime = typeof quota.resetTime === 'string' ? quota.resetTime : '';
            if (!resetTime) return;
            out.push({ name, remainingFraction: Math.max(0, Math.min(1, remaining)), resetTime });
        };
        addCredits('30d', plan.monthlyCredits);
        addCredits('7d', plan.weeklyCredits);
        addCredits('5h', plan.fiveHourCredits);
        if (out.length > 0) return out;
    }
    const groups = data.command && data.command.data && Array.isArray(data.command.data.groups) ? data.command.data.groups : (Array.isArray(data.groups) ? data.groups : null);
    if (groups) {
        for (const group of groups) {
            if (!group || typeof group !== 'object') continue;
            for (const raw of Array.isArray(group.buckets) ? group.buckets : []) push(raw, group.name);
        }
        return out;
    }
    const list = Array.isArray(data.buckets) ? data.buckets : (Array.isArray(data.windows) ? data.windows : []);
    for (const raw of list) push(raw);
    return out;
}
export function parseProbeUsage(stdout) {
    const data = parseJsonLoose(stdout);
    if (!data || typeof data !== 'object') return null;
    const tokenKeys = ['input_tokens','inputTokens','input','prompt_tokens','promptTokens','output_tokens','outputTokens','output','completion_tokens','completionTokens','cache_read_input_tokens','cacheReadTokens','cache_read','cached_tokens','cachedInputTokens','cache_creation_input_tokens','cacheWriteTokens','cacheWrite','cache_write'];
    const usageOf = (node) => node.usage && typeof node.usage === 'object' ? node.usage : (node.tokens && typeof node.tokens === 'object' ? node.tokens : node);
    const hasTokens = (node) => { const u = usageOf(node); return Boolean(u && typeof u === 'object' && tokenKeys.some((key) => Number.isFinite(Number(u[key])) && Number(u[key]) > 0)); };
    const findNode = (node, depth) => {
        if (!node || typeof node !== 'object' || depth > 6) return null;
        if (hasTokens(node)) return node;
        for (const value of Object.values(node)) {
            if (value && typeof value === 'object') { const found = findNode(value, depth + 1); if (found) return found; }
        }
        return null;
    };
    const usageNode = findNode(data, 0);
    if (!usageNode) return null;
    const u = usageOf(usageNode);
    const pick = (...keys) => { for (const key of keys) { const value = Number(u[key]); if (Number.isFinite(value)) return { value, key }; } return { value: 0, key: '' }; };
    const inputPick = pick('input_tokens', 'inputTokens', 'input', 'prompt_tokens', 'promptTokens');
    const outputPick = pick('output_tokens', 'outputTokens', 'output', 'completion_tokens', 'completionTokens');
    let cacheReadPick = pick('cache_read_input_tokens', 'cacheReadTokens', 'cacheRead', 'cache_read', 'cached_tokens', 'cachedInputTokens');
    if (cacheReadPick.value <= 0) {
        const detailCandidates = [
            ['prompt_tokens_details', u.prompt_tokens_details],
            ['promptTokensDetails', u.promptTokensDetails],
            ['input_tokens_details', u.input_tokens_details],
            ['inputTokensDetails', u.inputTokensDetails],
        ];
        for (const [detailKey, details] of detailCandidates) {
            if (!details || typeof details !== 'object') continue;
            const nested = Number(details.cached_tokens ?? details.cachedTokens);
            if (Number.isFinite(nested) && nested > 0) { cacheReadPick = { value: nested, key: detailKey + '.cached_tokens' }; break; }
        }
    }
    const cacheWritePick = pick('cache_creation_input_tokens', 'cacheWriteTokens', 'cacheWrite', 'cache_write');
    const tokens = {
        inputTokens: inputPick.value,
        outputTokens: outputPick.value,
        cacheReadTokens: cacheReadPick.value,
        cacheWriteTokens: cacheWritePick.value,
    };
    if (tokens.cacheReadTokens > 0 && (inputPick.key === 'prompt_tokens' || inputPick.key === 'promptTokens' || cacheReadPick.key.includes('_details.'))) {
        tokens.inputTokens = Math.max(0, tokens.inputTokens - tokens.cacheReadTokens);
    }
    if (tokens.inputTokens + tokens.outputTokens + tokens.cacheReadTokens + tokens.cacheWriteTokens <= 0) return null;
    const findModel = (node, depth) => {
        if (!node || typeof node !== 'object' || depth > 6) return '';
        for (const key of ['model', 'modelId', 'model_id', 'upstreamModel']) if (typeof node[key] === 'string' && node[key]) return node[key];
        for (const value of Object.values(node)) {
            if (value && typeof value === 'object') { const found = findModel(value, depth + 1); if (found) return found; }
        }
        return '';
    };
    const costCny = Number.isFinite(Number(data.costCny)) ? Number(data.costCny) : (Number.isFinite(Number(usageNode.costCny)) ? Number(usageNode.costCny) : null);
    return { model: findModel(usageNode, 0) || findModel(data, 0), tokens, costCny };
}
export function bucketSpanDays(name) {
    const s = String(name || '').trim().toLowerCase();
    const m = /(\d+(?:\.\d+)?)\s*([hdwm])/.exec(s);
    if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n > 0) return m[2] === 'h' ? n / 24 : m[2] === 'd' ? n : m[2] === 'w' ? n * 7 : n * 30;
    }
    if (/five\s*hour|5\s*h/.test(s)) return 5 / 24;
    if (/week|7\s*d/.test(s)) return 7;
    if (/month|30\s*d/.test(s)) return 30;
    if (/day|daily/.test(s)) return 1;
    return null;
}
export function pickProbeBucket(buckets, refreshDays, toleranceDays) {
    const wanted = Number(refreshDays) > 0 ? Number(refreshDays) : 7;
    const tolerance = Number.isFinite(Number(toleranceDays)) ? Number(toleranceDays) : DEFAULTS.probe.bucketToleranceDays;
    let best = null;
    let bestDiff = Infinity;
    for (const bucket of Array.isArray(buckets) ? buckets : []) {
        const span = bucketSpanDays(bucket && bucket.name);
        if (span === null) continue;
        const diff = Math.abs(span - wanted);
        if (diff < bestDiff) { best = bucket; bestDiff = diff; }
    }
    if (!best || bestDiff > tolerance) return null;
    return best;
}
export function resolveProbeProvider(plan, providerAliases = {}) {
    const prefixes = Array.isArray(plan && plan.providerPrefixes) ? plan.providerPrefixes : [];
    for (const prefix of prefixes) {
        const s = resolveProviderAlias(prefix, providerAliases);
        if (s.startsWith('antigravity')) return 'antigravity';
        if (s.startsWith('qianwen')) return 'qianwen';
    }
    return '';
}

function quoteWindowsArg(value) {
    const text = String(value);
    if (text === '') return '""';
    if (!/[\s"&|<>^()%!]/.test(text)) return text;
    return '"' + text.replace(/"/g, '""') + '"';
}
export function buildWindowsCommandLine(command, args) {
    return [command, ...(Array.isArray(args) ? args : [])].map(quoteWindowsArg).join(' ');
}

function resolveWindowsCommand(command) {
    const text = String(command || '').trim();
    if (!text) return null;
    const exts = String(process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').map((ext) => ext.trim().toLowerCase()).filter(Boolean);
    const hasExt = exts.some((ext) => text.toLowerCase().endsWith(ext));
    const candidates = [];
    const addCandidates = (base) => {
        if (hasExt) candidates.push(base);
        else for (const ext of exts) candidates.push(base + ext);
    };
    if (/[\\/]/.test(text)) addCandidates(text);
    else {
        addCandidates(text);
        for (const dir of String(process.env.PATH || '').split(path.delimiter).filter(Boolean)) addCandidates(path.join(dir, text));
    }
    for (const candidate of candidates) {
        try { if (fs.statSync(candidate).isFile()) return candidate; } catch {}
    }
    return null;
}

export function createDefaultCommandRunner({ config = {} } = {}) {
    const probe = probeSettings(config);
    return (command, args, options = {}) => new Promise((resolve) => {
        const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : probe.timeoutMs;
        let child;
        try {
            const rawArgs = Array.isArray(args) ? args : [];
            const onWindows = process.platform === 'win32';
            const runOptions = { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024, env: options.env || process.env };
            const done = (error, stdout, stderr) => {
                if (error && error.code === 'ENOENT') { resolve({ ok: false, missing: true, timedOut: false, code: null, stdout: '', stderr: String(error.message || '') }); return; }
                const timedOut = Boolean(error && (error.killed === true || error.signal === 'SIGTERM' || error.signal === 'SIGKILL'));
                const code = error && typeof error.code === 'number' ? error.code : (error ? 1 : 0);
                resolve({ ok: !error, missing: false, timedOut, code, stdout: String(stdout || ''), stderr: String(stderr || '') });
            };
            if (onWindows) {
                const resolved = resolveWindowsCommand(command);
                if (!resolved) { resolve({ ok: false, missing: true, timedOut: false, code: null, stdout: '', stderr: '' }); return; }
                child = exec(buildWindowsCommandLine(resolved, rawArgs), runOptions, done);
            } else {
                child = execFile(command, rawArgs, runOptions, done);
            }
        } catch (error) {
            resolve({ ok: false, missing: true, timedOut: false, code: null, stdout: '', stderr: String(error && error.message ? error.message : error) });
            return;
        }
        if (options.env && child && typeof child.pid === 'number') { /* env already applied via execFile options */ }
    });
}
function authFailure(text) {
    return /(unauthori[sz]ed|not logged in|login required|please log ?in|authentication|invalid token|token expired|401|403|未登录|请先登录|鉴权失败|认证失败)/i.test(String(text || ''));
}
function failureResult(result, commandLabel) {
    if (result && result.missing) return { ok: false, code: 'cli-missing', message: '没有找到本机命令行工具 ' + commandLabel + '，请先安装并登录后再试；也可以继续手动填写标定。' };
    if (result && result.timedOut) return { ok: false, code: 'timeout', message: '调用 ' + commandLabel + ' 超时了，已停止本次探测，请稍后再试。' };
    const text = [result && result.stderr, result && result.stdout].filter(Boolean).join(' ');
    if (authFailure(text)) return { ok: false, code: 'auth-required', message: commandLabel + ' 还没有登录或登录已失效，请先在本机登录后再探测。' };
    return { ok: false, code: 'command-failed', message: commandLabel + ' 执行失败：' + String((result && (result.stderr || result.stdout)) || '').trim().slice(0, 200) };
}

export function createProbeAdapters({ config = {} } = {}) {
    const probe = probeSettings(config);
    const wrap = (runtime, result, label) => {
        if (result && result.missing) return { ok: false, missing: true, code: 'cli-missing' };
        if (result && result.timedOut) return { ok: false, timedOut: true, code: 'timeout' };
        if (!result || !result.ok) return { ok: false, ...failureResult(result, label), raw: result };
        const produced = typeof runtime === 'function' ? runtime(result) : {};
        return { ok: true, ...produced };
    };
    return [
        {
            id: 'antigravity',
            cli: probe.antigravityCli,
            model: probe.antigravityModel,
            supportsModel: true,
            snapshotArgs: ['usage', '--json'],
            smokeArgs: (prompt, ctx) => {
                const args = ['--print', prompt];
                const model = (ctx && ctx.model) || ctx.probe.antigravityModel;
                if (model) args.push('--model', model);
                args.push('--output-format', 'json');
                return args;
            },
            detect: async function (ctx) { return wrap({}, await ctx.runCommand(this.cli, ['--version'], { timeoutMs: ctx.probe.timeoutMs }), this.cli); },
            snapshot: async function (ctx) {
                const result = await ctx.runCommand(this.cli, this.snapshotArgs, { timeoutMs: ctx.probe.timeoutMs });
                if (!result || !result.ok) return wrap({}, result, this.cli);
                const buckets = parseProbeBuckets(result.stdout);
                if (buckets.length === 0) return { ok: false, code: 'bad-snapshot', message: '没有从 ' + this.cli + ' 读到可用的额度桶，请确认已登录且版本支持 usage --json。' };
                return { ok: true, buckets };
            },
            sendMinimal: async function (ctx, prompt) {
                const result = await ctx.runCommand(this.cli, this.smokeArgs(prompt, ctx), { timeoutMs: ctx.probe.timeoutMs });
                if (!result || !result.ok) return wrap({}, result, this.cli);
                const usage = parseProbeUsage(result.stdout);
                const effectiveModel = (ctx && ctx.model) || this.model;
                if (usage && !usage.model && effectiveModel) usage.model = effectiveModel;
                return { ok: true, stdout: result.stdout, usage };
            },
        },
        {
            id: 'qianwen',
            cli: probe.qianwenCli,
            snapshotArgs: ['subscription', 'status', '--format', 'json'],
            smokeArgs: (prompt, ctx) => ['chat', 'create', prompt, '--max-tokens', String(ctx.probe.maxOutputTokens), '--no-thinking', '--format', 'json'],
            detect: async function (ctx) { return wrap({}, await ctx.runCommand(this.cli, ['--version'], { timeoutMs: ctx.probe.timeoutMs }), this.cli); },
            snapshot: async function (ctx) {
                const result = await ctx.runCommand(this.cli, this.snapshotArgs, { timeoutMs: ctx.probe.timeoutMs });
                if (!result || !result.ok) return wrap({}, result, this.cli);
                const buckets = parseProbeBuckets(result.stdout);
                if (buckets.length === 0) return { ok: false, code: 'bad-snapshot', message: '没有从 ' + this.cli + ' 读到可用的额度桶，请确认已登录且版本支持 subscription status --format json。' };
                return { ok: true, buckets };
            },
            sendMinimal: async function (ctx, prompt) {
                const result = await ctx.runCommand(this.cli, this.smokeArgs(prompt, ctx), { timeoutMs: ctx.probe.timeoutMs });
                if (!result || !result.ok) return wrap({}, result, this.cli);
                return { ok: true, stdout: result.stdout, usage: parseProbeUsage(result.stdout) };
            },
        },
    ];
}

function fail(code, message, extra = {}) {
    return { ok: false, code, message, ...extra };
}

export async function runProbe(options = {}) {
    const config = options.config || {};
    const probe = probeSettings(config);
    const plan = options.plan;
    const now = typeof options.now === 'function' ? options.now : () => new Date();
    const sleep = typeof options.sleep === 'function' ? options.sleep : (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const runCommand = typeof options.runCommand === 'function' ? options.runCommand : createDefaultCommandRunner({ config });
    const adapters = Array.isArray(options.adapters) && options.adapters.length > 0 ? options.adapters : createProbeAdapters({ config });
    if (!plan || typeof plan !== 'object') return fail('no-plan', '还没有可标定的套餐，请先在“资金核销口径”里添加套餐卡牌。');
    const provider = resolveProviderAlias(options.provider || '', config.providerAliases || {}) || resolveProbeProvider(plan, config.providerAliases || {});
    const adapter = adapters.find((item) => item && item.id === provider);
    if (!adapter) return fail('no-adapter', '这个套餐还没有对应的探测适配器，请在套餐的供应商前缀里填写 antigravity 或 qianwen。');
    const requestedModel = typeof options.model === 'string' ? options.model.trim() : '';
    if (requestedModel && adapter.supportsModel !== true) return fail('model-override-unsupported', '这个探测适配器不支持指定模型，无法按模型标定。');
    const ctx = { config: { ...config, probe }, probe, env: options.env || {}, now, runCommand, model: requestedModel || adapter.model || '' };
    const label = adapter.cli || provider;
    const detect = await adapter.detect(ctx);
    if (!detect || !detect.ok) {
        if (detect && detect.missing) return fail('cli-missing', '没有找到本机命令行工具 ' + label + '，请先安装并登录后再试；也可以继续手动填写标定。');
        if (detect && detect.timedOut) return fail('timeout', '调用 ' + label + ' 超时了，已停止本次探测，请稍后再试。');
        return fail((detect && detect.code) || 'command-failed', (detect && detect.message) || (label + ' 执行失败'));
    }
    const before = await adapter.snapshot(ctx);
    if (!before || !before.ok) {
        if (before && before.missing) return fail('cli-missing', '没有找到本机命令行工具 ' + label + '，请先安装并登录后再试。');
        if (before && before.timedOut) return fail('timeout', '读取额度快照超时了，已停止本次探测。');
        return fail((before && before.code) || 'bad-snapshot', (before && before.message) || '读取额度快照失败。');
    }
    const beforeBucket = pickProbeBucket(before.buckets, plan.refreshDays, probe.bucketToleranceDays);
    if (!beforeBucket) return fail('no-matching-bucket', '没有找到与套餐每 ' + plan.refreshDays + ' 天刷新相匹配的额度桶，本次不会写入标定。');
    const ledgerSnapshot = typeof options.ledgerSnapshot === 'function' ? options.ledgerSnapshot : null;
    let ledgerBefore = null;
    if (ledgerSnapshot) { try { ledgerBefore = await ledgerSnapshot({ phase: 'before', now: now() }); } catch { ledgerBefore = null; } }
    const sent = await adapter.sendMinimal(ctx, probe.minimalPrompt);
    const failSent = (code, message, extra = {}) => fail(code, message, { sent: true, ...extra });
    if (!sent || !sent.ok) {
        if (sent && sent.missing) return fail('cli-missing', '没有找到本机命令行工具 ' + label + '，请先安装并登录后再试。');
        if (sent && sent.timedOut) return failSent('timeout', '冒烟请求超时了；为避免重复扣费不会自动重试，请稍后再试。');
        return failSent((sent && sent.code) || 'command-failed', (sent && sent.message) || '冒烟请求发送失败。');
    }
    await sleep(probe.refreshWaitMs);
    const after = await adapter.snapshot(ctx);
    if (!after || !after.ok) return failSent((after && after.code) || 'bad-snapshot', (after && after.message) || '读取刷新后的额度快照失败。');
    const afterBucket = (after.buckets || []).find((bucket) => bucket.name === beforeBucket.name);
    if (!afterBucket) return failSent('reset-changed', '刷新后找不到同一个额度桶（' + beforeBucket.name + '），本次不写入标定。');
    if (String(afterBucket.resetTime) !== String(beforeBucket.resetTime)) return failSent('reset-changed', '额度桶在这期间刚好重置了，本次探测作废，请在刷新后几分钟再试一次。');
    const deltaUsed = beforeBucket.remainingFraction - afterBucket.remainingFraction;
    if (!(deltaUsed > probe.noiseFloor)) return failSent('no-change', '这次请求前后额度没有明显变化（低于噪声阈值），无法据此标定，请稍后再试。');
    let ledgerAfter = null;
    if (ledgerSnapshot) { try { ledgerAfter = await ledgerSnapshot({ phase: 'after', now: now() }); } catch { ledgerAfter = null; } }
    let ledgerCost = null;
    if (ledgerBefore !== null && ledgerBefore !== undefined && ledgerAfter !== null && ledgerAfter !== undefined && Number.isFinite(Number(ledgerBefore)) && Number.isFinite(Number(ledgerAfter))) {
        const diff = Number(ledgerAfter) - Number(ledgerBefore);
        if (diff > 0) ledgerCost = diff;
    }
    const usage = sent.usage || null;
    let usageCost = null;
    if (usage && typeof options.priceOf === 'function') { try { const priced = await options.priceOf(usage, adapter, plan); if (Number.isFinite(Number(priced)) && Number(priced) > 0) usageCost = Number(priced); } catch { usageCost = null; } }
    if (usageCost === null && usage && Number.isFinite(Number(usage.costCny)) && Number(usage.costCny) > 0) usageCost = Number(usage.costCny);
    if (usageCost === null && ledgerCost === null) return failSent('cost-unavailable', '没有可用的回传用量或账本增量，无法算出这次请求的费用，本次不写入标定。');
    if (usageCost !== null && ledgerCost !== null && Math.max(usageCost, ledgerCost) / Math.max(Math.min(usageCost, ledgerCost), 1e-9) > probe.costConfirmRatio) {
        return failSent('cost-unconfirmed', '回传用量折算的费用和账本增量对不上，为避免标定偏差本次不写入，请稍后再试。');
    }
    const costCny = usageCost !== null ? usageCost : ledgerCost;
    const costSource = usageCost !== null ? 'usage' : 'ledger';
    if (!(costCny > 0)) return failSent('cost-unavailable', '这次请求算出的费用不大于零，无法标定。');
    const windowValueCny = costCny / deltaUsed;
    if (!Number.isFinite(windowValueCny) || windowValueCny <= 0) return failSent('cost-unavailable', '换算出的窗口等值额度不合理，本次不写入标定。');
    const cnyPerUsd = Number(config.cnyPerUsd) > 0 ? Number(config.cnyPerUsd) : 7.2;
    const planPriceCny = plan.currency === 'USD' ? Number(plan.price) * cnyPerUsd : Number(plan.price);
    const cycleDays = Number(plan.cycleDays) > 0 ? Number(plan.cycleDays) : 30;
    const refreshDays = Number(plan.refreshDays) > 0 ? Number(plan.refreshDays) : 7;
    const allocation = planPriceCny * Math.min(refreshDays, cycleDays) / cycleDays;
    if (Number.isFinite(allocation) && allocation > 0 && windowValueCny < allocation) {
        return failSent('implausible-calibration', '这次测得的窗口等值额度约 ' + windowValueCny.toFixed(2) + ' 元，低于本周期分摊额 ' + allocation.toFixed(2) + ' 元，可能期间有其他任务也在消耗同一份额度；本次不写入标定，请稍后重试。');
    }
    const oldWindow = plan.quotaTotal !== null && plan.quotaTotal !== undefined && plan.quotaValueCny !== null && plan.quotaValueCny !== undefined && Number(plan.quotaTotal) > 0 && Number(plan.quotaValueCny) > 0 ? Number(plan.quotaTotal) * Number(plan.quotaValueCny) : null;
    if (oldWindow !== null && oldWindow >= allocation) {
        const ratio = windowValueCny / oldWindow;
        const limit = Number(probe.calibrationRatioLimit) > 0 ? Number(probe.calibrationRatioLimit) : 5;
        if (ratio > limit || ratio < 1 / limit) {
            return failSent('calibration-outlier', '这次测得的窗口等值额度约 ' + windowValueCny.toFixed(2) + ' 元，与已有标定 ' + oldWindow.toFixed(2) + ' 元相差过大，可能期间有其他任务同时消耗了该额度；本次不覆盖已有标定，请稍后重试。');
        }
    }
    const quotaTotal = 100;
    const quotaValueCny = windowValueCny / quotaTotal;
    const discountFactor = Number.isFinite(allocation) && allocation > 0 ? allocation / windowValueCny : null;
    return {
        ok: true, code: 'ok', sent: true,
        provider: adapter.id, planName: plan.name, model: ctx.model || null, bucket: beforeBucket.name, refreshDays: plan.refreshDays,
        remainingBefore: beforeBucket.remainingFraction, remainingAfter: afterBucket.remainingFraction,
        deltaUsed, resetTime: beforeBucket.resetTime, costCny, costSource, windowValueCny,
        quotaTotal, quotaValueCny, allocationCny: Number.isFinite(allocation) ? allocation : null, discountFactor,
        message: '标定完成：这次请求约 ' + costCny.toFixed(4) + ' 元，对应额度桶窗口上限约 ' + windowValueCny.toFixed(2) + ' 元，已写入套餐“' + plan.name + '”。',
    };
}
