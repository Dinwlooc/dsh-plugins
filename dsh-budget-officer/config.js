import fs from 'node:fs';
import path from 'node:path';
import { normalizeFundingPlans, hasHalfCalibration, fundingPlanScheduleError } from './funding.js';

export const CONFIG_KEYS = ['enabled','displayCurrency','cnyPerUsd','refreshIntervalSec','conversionPolicy','weightedPriceCnyPerMillion','weightedRatios','watchedPlugins','enableModelsDev','pricingCacheTtlMs','pricingFetchTimeoutMs','crossCheckDeltaPct','providerAliases','fundingPlans','probe'];
export const DEFAULTS = Object.freeze({
    enabled: true,
    displayCurrency: 'CNY',
    cnyPerUsd: 7.2,
    refreshIntervalSec: 60,
    conversionPolicy: 'estimate',
    weightedPriceCnyPerMillion: 2,
    weightedRatios: { hit: 0, miss: 1, out: 2, write: 1 },
    enableModelsDev: true,
    pricingCacheTtlMs: 24 * 60 * 60 * 1000,
    pricingFetchTimeoutMs: 15000,
    crossCheckDeltaPct: 50,
    providerAliases: Object.freeze({}),
    watchedPlugins: ['dsh-cost-meter','@dinwlooc/dsh-budget-watch','dsh-os-quota','dsh-cost-gate','dsh-budget-guard','dsh-token-cost-budget-limit-tokenlid'],
    fundingPlans: [],
    probe: Object.freeze({
        timeoutMs: 60000,
        refreshWaitMs: 1500,
        noiseFloor: 1e-9,
        bucketToleranceDays: 1,
        costConfirmRatio: 2,
        calibrationRatioLimit: 5,
        dailyLimit: 10,
        historyLimit: 20,
        maxOutputTokens: 16,
        minimalPrompt: 'Reply with OK only. Do not use any tools.',
        antigravityCli: 'agy',
        antigravityModel: 'gemini-4-neon-low',
        qianwenCli: 'qianwen',
    }),
});
function cloneValue(key, value) {
    if (key === 'weightedRatios' || key === 'probe' || key === 'providerAliases') return { ...value };
    if (key === 'watchedPlugins') return [...value];
    if (key === 'fundingPlans') return value.map((plan) => ({ ...plan, ...(Array.isArray(plan.segments) ? { segments: plan.segments.map((segment) => ({ ...segment })) } : {}) }));
    return value;
}

export function homeDir(env = process.env) {
    if (env && typeof env.DSH_HOME === 'string' && env.DSH_HOME !== '') return env.DSH_HOME;
    return path.join(env && env.USERPROFILE ? env.USERPROFILE : (env && env.HOME ? env.HOME : '.'), '.dsh');
}
export function profileDir(env = process.env) {
    if (env && typeof env.DSH_PROFILE_DIR === 'string' && env.DSH_PROFILE_DIR !== '') return env.DSH_PROFILE_DIR;
    const name = env && typeof env.DSH_PROFILE === 'string' ? env.DSH_PROFILE : '';
    return name ? path.join(homeDir(env), 'profiles', name) : '';
}
export function configFile(home) { return path.join(home, 'budget-officer', 'config.json'); }

function clampNumber(value, min, max) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) return undefined;
    return value;
}
export function validateField(key, value) {
    switch (key) {
        case 'enabled': return typeof value === 'boolean' ? { ok: true, value } : { ok: false, error: 'expected boolean' };
        case 'displayCurrency': return value === 'CNY' || value === 'USD' ? { ok: true, value } : { ok: false, error: 'expected CNY or USD' };
        case 'cnyPerUsd': { const v = clampNumber(value, 0.1, 100); return v === undefined ? { ok: false, error: 'expected number between 0.1 and 100' } : { ok: true, value: v }; }
        case 'refreshIntervalSec': { const v = clampNumber(value, 15, 3600); return v === undefined || !Number.isInteger(v) ? { ok: false, error: 'expected integer between 15 and 3600' } : { ok: true, value: v }; }
        case 'conversionPolicy': return value === 'estimate' || value === 'conservative' ? { ok: true, value } : { ok: false, error: 'expected estimate or conservative' };
        case 'weightedPriceCnyPerMillion': { const v = clampNumber(value, 0.01, 10000); return v === undefined ? { ok: false, error: 'expected number between 0.01 and 10000' } : { ok: true, value: v }; }
        case 'weightedRatios': {
            if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: 'expected object with hit/miss/out/write' };
            const out = {};
            for (const k of ['hit','miss','out','write']) {
                const v = clampNumber(value[k] === undefined ? DEFAULTS.weightedRatios[k] : value[k], 0, 100);
                if (v === undefined) return { ok: false, error: 'expected non-negative number for ' + k };
                out[k] = v;
            }
            return { ok: true, value: out };
        }
        case 'enableModelsDev': return typeof value === 'boolean' ? { ok: true, value } : { ok: false, error: 'expected boolean' };
        case 'pricingCacheTtlMs': { const v = clampNumber(value, 60000, 7 * 24 * 60 * 60 * 1000); return v === undefined || !Number.isInteger(v) ? { ok: false, error: 'expected integer between 60000 and 604800000' } : { ok: true, value: v }; }
        case 'pricingFetchTimeoutMs': { const v = clampNumber(value, 1000, 120000); return v === undefined || !Number.isInteger(v) ? { ok: false, error: 'expected integer between 1000 and 120000' } : { ok: true, value: v }; }
        case 'crossCheckDeltaPct': { const v = clampNumber(value, 0.1, 1000); return v === undefined ? { ok: false, error: 'expected number between 0.1 and 1000' } : { ok: true, value: v }; }
        case 'watchedPlugins': {
            if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) return { ok: false, error: 'expected array of package names' };
            return { ok: true, value: [...new Set(value.map((s) => s.trim()).filter(Boolean))] };
        }
        case 'probe': {
            if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: 'expected object with probe settings' };
            const base = DEFAULTS.probe;
            const out = { ...base };
            const numbers = {
                timeoutMs: [500, 600000, true], refreshWaitMs: [0, 60000, true], noiseFloor: [0, 1, false],
                bucketToleranceDays: [0, 30, false], costConfirmRatio: [0.01, 100, false], calibrationRatioLimit: [1, 1000, false],
                dailyLimit: [1, 100, true], historyLimit: [1, 100, true], maxOutputTokens: [1, 4096, true],
            };
            for (const key of Object.keys(value)) {
                if (!Object.prototype.hasOwnProperty.call(base, key)) return { ok: false, error: 'unknown probe setting: ' + key };
                const raw = value[key];
                if (Object.prototype.hasOwnProperty.call(numbers, key)) {
                    const [min, max, integer] = numbers[key];
                    const v = clampNumber(raw, min, max);
                    if (v === undefined || (integer && !Number.isInteger(v))) return { ok: false, error: 'probe.' + key + ' expected ' + (integer ? 'integer ' : 'number ') + 'between ' + min + ' and ' + max };
                    out[key] = v;
                } else if (key === 'minimalPrompt') {
                    if (typeof raw !== 'string' || raw.trim() === '') return { ok: false, error: 'probe.minimalPrompt expected non-empty string' };
                    out[key] = raw.trim();
                } else {
                    if (typeof raw !== 'string' || raw.trim() === '') return { ok: false, error: 'probe.' + key + ' expected non-empty string' };
                    out[key] = raw.trim();
                }
            }
            return { ok: true, value: out };
        }
        case 'providerAliases': {
            if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: 'expected object mapping provider aliases' };
            const out = {};
            const pattern = /^[a-z0-9][a-z0-9._:-]*$/;
            for (const [rawKey, rawValue] of Object.entries(value)) {
                if (typeof rawKey !== 'string' || typeof rawValue !== 'string') return { ok: false, error: 'provider alias keys and values must be strings' };
                const key = rawKey.trim().toLowerCase();
                const val = rawValue.trim().toLowerCase();
                if (!pattern.test(key)) return { ok: false, error: 'provider alias key must match /^[a-z0-9][a-z0-9._:-]*$/: ' + rawKey };
                if (!pattern.test(val)) return { ok: false, error: 'provider alias value must match /^[a-z0-9][a-z0-9._:-]*$/: ' + rawValue };
                if (key === val) return { ok: false, error: 'provider alias must not map to itself: ' + key };
                if (Object.prototype.hasOwnProperty.call(out, key)) return { ok: false, error: 'duplicate provider alias key: ' + key };
                out[key] = val;
            }
            for (const [key, val] of Object.entries(out)) {
                if (Object.prototype.hasOwnProperty.call(out, val)) return { ok: false, error: 'provider alias chains and cycles are not allowed: ' + key + ' -> ' + val };
            }
            return { ok: true, value: out };
        }
        case 'fundingPlans': {
            if (!Array.isArray(value)) return { ok: false, error: 'expected array of funding plan objects' };
            for (const raw of value) {
                if (hasHalfCalibration(raw)) return { ok: false, error: 'quotaTotal and quotaValueCny must be filled together (half calibration is rejected)' };
                const scheduleError = fundingPlanScheduleError(raw);
                if (scheduleError) return { ok: false, error: 'funding plan invalid schedule: ' + scheduleError };
                if (raw && typeof raw === 'object') {
                    if (raw.refreshHour !== undefined && raw.refreshHour !== null && raw.refreshHour !== '' && (!Number.isFinite(Number(raw.refreshHour)) || Number(raw.refreshHour) < 0 || Number(raw.refreshHour) >= 24)) return { ok: false, error: 'refreshHour must be a number from 0 to under 24' };
                    if (raw.refreshAnchorDay !== undefined && raw.refreshAnchorDay !== null && raw.refreshAnchorDay !== '' && ((typeof raw.refreshAnchorDay !== 'number' && typeof raw.refreshAnchorDay !== 'string') || !Number.isFinite(Number(raw.refreshAnchorDay)) || !Number.isInteger(Number(raw.refreshAnchorDay)) || Number(raw.refreshAnchorDay) < 1 || Number(raw.refreshAnchorDay) > 31)) return { ok: false, error: 'refreshAnchorDay must be an integer from 1 to 31' };
                }
            }
            const normalized = normalizeFundingPlans(value);
            if (normalized.length !== value.length) return { ok: false, error: 'each funding plan needs name, price > 0 and startAt YYYY-MM-DD with optional valid endAt/refreshDays/cycleDays/windowUsedPct/quotaTotal/quotaValueCny' };
            return { ok: true, value: normalized };
        }
        default: return { ok: false, error: 'unknown key' };
    }
}

export function readPersisted(home) {
    try { const parsed = JSON.parse(fs.readFileSync(configFile(home), 'utf8')); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}; } catch { return {}; }
}
export function writePersisted(home, values) {
    const file = configFile(home); fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
    try { fs.writeFileSync(temp, JSON.stringify(values, null, 2) + '\n', 'utf8'); fs.renameSync(temp, file); }
    catch (error) { try { fs.unlinkSync(temp); } catch {} throw error; }
}

export function createConfigState(rawConfig = {}, env = process.env) {
    const home = homeDir(env);
    const config = { ...DEFAULTS, weightedRatios: { ...DEFAULTS.weightedRatios }, watchedPlugins: [...DEFAULTS.watchedPlugins], providerAliases: {}, fundingPlans: [], probe: { ...DEFAULTS.probe } };
    const sources = Object.fromEntries(CONFIG_KEYS.map((key) => [key, 'default']));
    const apply = (patch, source) => {
        if (!patch || typeof patch !== 'object') return;
        for (const key of CONFIG_KEYS) {
            if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
            const checked = validateField(key, patch[key]);
            if (checked.ok) { config[key] = cloneValue(key, checked.value); sources[key] = source; }
        }
    };
    apply(rawConfig, 'config');
    apply(readPersisted(home), 'persisted');
    return {
        home, config, sources,
        set(key, value) {
            if (!CONFIG_KEYS.includes(key)) return { ok: false, error: 'unknown key: ' + String(key) };
            const checked = validateField(key, value);
            if (!checked.ok) return { ok: false, error: checked.error };
            config[key] = cloneValue(key, checked.value);
            const stored = readPersisted(home); stored[key] = config[key]; writePersisted(home, stored); sources[key] = 'persisted';
            return { ok: true, key, value: key === 'probe' ? { ...config[key] } : config[key], source: sources[key] };
        },
        describe() {
            const meta = CONFIG_META;
            return { keys: CONFIG_KEYS.map((key) => ({ key, value: config[key], default: DEFAULTS[key], source: sources[key], range: (meta[key] && meta[key].range) || '', effect: (meta[key] && meta[key].effect) || '' })), home };
        },
    };
}

const CONFIG_META = {
    enabled: { range: 'boolean', effect: '启用或停用插件能力与入口' },
    displayCurrency: { range: 'CNY | USD', effect: '面板金额显示币种' },
    cnyPerUsd: { range: '0.1..100', effect: 'CNY/USD 换算汇率' },
    refreshIntervalSec: { range: '15..3600 整数秒', effect: '面板自动刷新间隔' },
    conversionPolicy: { range: 'estimate | conservative', effect: '预算换算是否加入保守缓冲' },
    weightedPriceCnyPerMillion: { range: '0.01..10000', effect: '每百万 weightedTokens 的人民币价格' },
    weightedRatios: { range: 'hit/miss/out/write 0..100', effect: '加权 token 换算比例' },
    watchedPlugins: { range: 'npm 包名数组', effect: '建议安装与探测观察名单' },
    enableModelsDev: { range: 'boolean', effect: '是否允许抓取 models.dev 挂牌定价' },
    pricingCacheTtlMs: { range: '60000..604800000 整数毫秒', effect: '挂牌定价缓存有效期' },
    pricingFetchTimeoutMs: { range: '1000..120000 整数毫秒', effect: '挂牌定价拉取超时' },
    crossCheckDeltaPct: { range: '0.1..1000', effect: '账本与挂牌估算偏差核验阈值百分比' },
    providerAliases: { range: '字符串映射对象', effect: '供应商别名到规范名的精确映射（禁止自环与链式映射）' },
    fundingPlans: { range: '套餐对象数组（可选 refreshDays > 0 固定刷新间隔，或 refreshAnchorDay 1..31 月历刷新日；可选 refreshHour 0..23）', effect: '资金核销套餐卡牌' },
    probe: { range: '探测配置对象', effect: '手动探测标定的时限、阈值与 CLI 名称' },
};
