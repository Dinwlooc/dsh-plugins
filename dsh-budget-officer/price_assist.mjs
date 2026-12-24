// Guard price assist: when dsh-budget-guard reports unpriced models, resolve them from the
// budget officer's own pricing catalog and write them into guard's local price table via
// guard's official price-save route (adaptation layer only). Never writes snapshot files.
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULTS } from './config.js';
import { loadPriceCatalog } from './pricing.js';
import { readUnknownModels, writeLocalPrices, isEnabled as isGuardEnabled } from './adapters/dsh-budget-guard.js';
import { createSection, createDiagnosticIssue } from './lib/officer-kit/index.js';

export const PRICE_ASSIST_SCHEMA = 'dsh-budget-officer/price-assist@1';
export const PRICE_ASSIST_SECTION_SCHEMA = 'dsh-budget-officer/budget.price-assist@1';
const PROVIDER_NOISE = new Set(['token','tokens','plan','plans','coding','code','account','accounts','web','api','gateway','proxy','go','cn','global','official','vertex','ai','cloud','platform','console','service','services']);
function normalize(value) { return String(value || '').toLowerCase().replace(/^[^/]+\//, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }
function tokensOf(value) { return new Set(normalize(value).split('-').filter((t) => t.length > 1)); }
function brands(value) { return new Set([...tokensOf(value)].filter((t) => !PROVIDER_NOISE.has(t))); }
function matchesModel(entry, wanted) {
    if (!entry) return false;
    return normalize(entry.modelId) === wanted || normalize(entry.name) === wanted || normalize(entry.canonicalId || '') === wanted;
}
function providerMatches(entry, hintNorm) {
    const id = normalize(entry.providerId || ''); const name = normalize(entry.providerName || '');
    if (id === hintNorm || name === hintNorm) return true;
    const hintBrands = brands(hintNorm);
    const entryBrands = new Set([...brands(entry.providerId || ''), ...brands(entry.providerName || '')]);
    for (const token of hintBrands) if (entryBrands.has(token)) return true;
    return false;
}
function hintForModel(model, hints) {
    const lower = String(model || '').toLowerCase(); let match = '';
    for (const prefix of Object.keys(hints || {})) {
        const p = String(prefix || '').toLowerCase();
        if (p && lower.startsWith(p) && p.length > match.length) match = p;
    }
    return match ? String(hints[match]) : '';
}
function round6(value) { return Math.round(value * 1e6) / 1e6; }

export function resolveGuardModelPrice(model, { entries = [], config = {} } = {}) {
    const wanted = normalize(model);
    if (!wanted) return { ok: false, reason: 'invalid-model' };
    const cfg = { ...DEFAULTS, ...(config || {}) };
    const hints = cfg.guardPriceAssistProviderHints && typeof cfg.guardPriceAssistProviderHints === 'object' ? cfg.guardPriceAssistProviderHints : DEFAULTS.guardPriceAssistProviderHints;
    const hint = hintForModel(model, hints);
    const all = (Array.isArray(entries) ? entries : []).filter((entry) => matchesModel(entry, wanted));
    if (all.length === 0) return { ok: false, reason: 'no-catalog-match' };
    const hinted = hint ? all.filter((entry) => providerMatches(entry, normalize(hint))) : [];
    const pool = hinted.length > 0 ? hinted : all;
    const groups = new Map();
    for (const entry of pool) {
        const cost = entry.cost || {};
        const input = Number(cost.input) || 0; const output = Number(cost.output) || 0;
        const cacheRead = cost.cacheRead === null || cost.cacheRead === undefined || cost.cacheRead === '' ? null : (Number(cost.cacheRead) || 0);
        if (!(input > 0 || output > 0)) continue;
        const key = [input, output, cacheRead].join('|');
        const group = groups.get(key) || { input, output, cacheRead, entries: [] };
        group.entries.push(entry); groups.set(key, group);
    }
    if (groups.size === 0) return { ok: false, reason: 'no-catalog-price' };
    const ranked = [...groups.values()].sort((a, b) => b.entries.length - a.entries.length);
    if (ranked.length > 1 && ranked[0].entries.length === ranked[1].entries.length) return { ok: false, reason: 'ambiguous-provider-price', candidates: ranked.length };
    const chosen = ranked[0];
    const picked = chosen.entries.find((entry) => normalize(entry.modelId) === wanted) || chosen.entries.find((entry) => normalize(entry.name) === wanted) || chosen.entries[0];
    const rate = Number.isFinite(Number(cfg.cnyPerUsd)) ? Number(cfg.cnyPerUsd) : DEFAULTS.cnyPerUsd;
    const input = round6(chosen.input * rate);
    const output = round6(chosen.output * rate);
    const hit = round6((chosen.cacheRead === null ? chosen.input : chosen.cacheRead) * rate);
    if (!(input > 0 || output > 0)) return { ok: false, reason: 'zero-price' };
    const tier = { input_miss: input, input_hit: hit, output };
    return { ok: true, providerId: picked.providerId || '', modelId: picked.modelId || '', name: picked.name || '', hinted: hinted.length > 0, hint, costUsd: { input: chosen.input, output: chosen.output, cacheRead: chosen.cacheRead }, price: { peak: { ...tier }, offpeak: { ...tier } } };
}

export function priceAssistFile(home) { return path.join(home, 'budget-officer', 'price-assist.json'); }
function emptyLedger(now) { return { schema: PRICE_ASSIST_SCHEMA, createdAt: Number(now) || Date.now(), updatedAt: null, lastRunAt: null, models: {}, lastDecision: null }; }
export function readPriceAssistLedger(home) {
    try {
        const parsed = JSON.parse(fs.readFileSync(priceAssistFile(home), 'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return { ...emptyLedger(parsed.createdAt), ...parsed, models: parsed.models && typeof parsed.models === 'object' && !Array.isArray(parsed.models) ? parsed.models : {} };
        }
    } catch { /* default below */ }
    return emptyLedger(Date.now());
}
export function writePriceAssistLedger(home, ledger) {
    const file = priceAssistFile(home);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
    try { fs.writeFileSync(temp, JSON.stringify(ledger, null, 2) + '\n', 'utf8'); fs.renameSync(temp, file); }
    catch (error) { try { fs.unlinkSync(temp); } catch {} throw error; }
}
export function ensurePriceAssistLedger(home, now = Date.now()) {
    if (!home) return emptyLedger(now);
    const file = priceAssistFile(home);
    if (fs.existsSync(file)) return readPriceAssistLedger(home);
    const ledger = emptyLedger(now);
    try { writePriceAssistLedger(home, ledger); } catch { /* best effort */ }
    return ledger;
}
function assistIssue(code, title, summary, observed, facts) {
    return createDiagnosticIssue({
        code, severity: 'warn', layer: 'officer', source: 'budget-officer',
        user: { title: { zh: title, en: title }, summary: { zh: summary, en: summary }, nextSteps: [] },
        developer: { observed: String(observed || '') },
        llm: { summary: code + ': ' + String(observed || ''), facts: facts || {} },
    });
}

export async function runPriceAssist({ env = process.env, home, config = {}, host = '', fetchImpl, writePrices, now = Date.now(), reason = 'tick' } = {}) {
    const h = home || (env && env._home) || (env && env.DSH_HOME) || '';
    if (!h) return { ok: false, enabled: false, error: 'missing-home', configured: [], skipped: [], issues: [] };
    const cfg = { ...DEFAULTS, ...(config || {}) };
    if (cfg.guardPriceAssist !== true) return { ok: true, enabled: false, reason, configured: [], skipped: [], issues: [] };
    if (!isGuardEnabled({ env: { ...(env || {}), DSH_HOME: h } })) return { ok: true, enabled: false, reason: 'guard-disabled', configured: [], skipped: [{ reason: 'guard-disabled' }], issues: [] };
    const ledger = readPriceAssistLedger(h);
    if (!Number.isFinite(Number(ledger.createdAt))) ledger.createdAt = now;
    const unknown = readUnknownModels({ env: { ...(env || {}), DSH_HOME: h } });
    const models = Object.keys(unknown || {}).sort();
    const report = { ok: true, enabled: true, reason, at: new Date(now).toISOString(), unknown: models.length, configured: [], skipped: [], issues: [], catalog: null };
    const pending = models.filter((model) => !ledger.models[model]);
    if (pending.length > 0) {
        const catalog = await loadPriceCatalog({ env: { ...(env || {}), DSH_HOME: h }, config: cfg, allowFetch: cfg.enableModelsDev === true });
        report.catalog = { source: catalog.source, available: catalog.available, stale: catalog.stale === true, entries: Array.isArray(catalog.entries) ? catalog.entries.length : 0, error: catalog.error || null };
        const maxModels = Math.max(1, Number(cfg.guardPriceAssistMaxModels) || DEFAULTS.guardPriceAssistMaxModels);
        const toWrite = {};
        for (const model of pending.slice(0, maxModels)) {
            const resolved = resolveGuardModelPrice(model, { entries: catalog.entries || [], config: cfg });
            if (!resolved.ok) {
                report.skipped.push({ model, reason: resolved.reason });
                if (resolved.reason === 'ambiguous-provider-price') report.issues.push(assistIssue('E_PRICE_ASSIST_AMBIGUOUS', '模型定价匹配不唯一', '预算官在定价表中找到多个不同价格，未写入强控制插件：' + model, model + ': ' + resolved.reason, { model, reason: resolved.reason }));
                continue;
            }
            toWrite[model] = resolved;
        }
        const names = Object.keys(toWrite);
        if (names.length > 0) {
            const payload = {}; for (const model of names) payload[model] = toWrite[model].price;
            const writer = typeof writePrices === 'function' ? writePrices : writeLocalPrices;
            let result;
            try { result = await writer({ models: payload, host, env: { ...(env || {}), _home: h, DSH_HOME: h }, fetchImpl }); } catch (error) { result = { ok: false, error: String(error && error.message ? error.message : error) }; }
            if (result && result.ok === true) {
                for (const model of names) {
                    const resolved = toWrite[model];
                    ledger.models[model] = { at: new Date(now).toISOString(), providerId: resolved.providerId, modelId: resolved.modelId, name: resolved.name, hint: resolved.hint || '', price: resolved.price, costUsd: resolved.costUsd, channel: result.channel || '', hot: result.hot !== false };
                    report.configured.push({ model, providerId: resolved.providerId, modelId: resolved.modelId, price: resolved.price, channel: result.channel || '', hot: result.hot !== false, ...(result.localPath ? { localPath: result.localPath } : {}) });
                }
            } else {
                const message = (result && result.error) || 'unknown error';
                report.skipped.push({ model: names.join(','), reason: 'write-failed', error: message });
                report.issues.push(assistIssue('E_PRICE_ASSIST_WRITE_FAILED', '模型定价写入强控制插件失败', '预算官未能把模型定价写入 dsh-budget-guard：' + message, message, { models: names, error: message }));
            }
        }
    }
    ledger.updatedAt = new Date(now).toISOString();
    ledger.lastRunAt = ledger.updatedAt;
    ledger.lastDecision = { reason, unknown: models.length, configured: report.configured.length, skipped: report.skipped.length, issues: report.issues.length };
    try { writePriceAssistLedger(h, ledger); } catch (error) { report.ok = false; report.error = String(error && error.message ? error.message : error); }
    return report;
}
export function priceAssistSnapshot({ env = process.env, home, config = {} } = {}) {
    const h = home || (env && env._home) || (env && env.DSH_HOME) || '';
    const cfg = { ...DEFAULTS, ...(config || {}) };
    const ledger = h ? readPriceAssistLedger(h) : emptyLedger(Date.now());
    const models = Object.entries(ledger.models || {}).map(([model, info]) => ({ model, ...info })).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
    return { enabled: cfg.guardPriceAssist === true, intervalSec: cfg.guardPriceAssistIntervalSec, maxModels: cfg.guardPriceAssistMaxModels, lastRunAt: ledger.lastRunAt || null, lastDecision: ledger.lastDecision || null, models };
}
export function buildPriceAssistSection({ env = process.env, home, config = {}, observedAt } = {}) {
    const snapshot = priceAssistSnapshot({ env, home, config });
    return createSection({
        schema: PRICE_ASSIST_SECTION_SCHEMA, status: 'ok', observedAt: observedAt || new Date().toISOString(), stale: false, source: 'budget-officer',
        data: { ...snapshot, models: snapshot.models.slice(0, 100) },
        summary: { enabled: snapshot.enabled, models: snapshot.models.length, lastConfigured: snapshot.lastDecision ? Number(snapshot.lastDecision.configured) || 0 : 0 },
        issues: [],
    });
}
