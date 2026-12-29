// Third-party update agent adapter for dsh-aupdate (single direction, read-only).
// Reads dsh-aupdate's own persisted files under the DSH home (settings, last run,
// history, failure table); never writes them and never invokes its routes or tools.
// Field names follow dsh-aupdate 1.1.0 (aupdate-settings/-lastrun/-history/-failures.json).
import fs from 'node:fs';
import path from 'node:path';
import { officerErrorIssue } from '../issues.js';

const SETTINGS_FILE = 'aupdate-settings.json';
const LAST_RUN_FILE = 'aupdate-lastrun.json';
const HISTORY_FILE = 'aupdate-history.json';
const FAILURE_FILE = 'aupdate-failures.json';
const BUNDLE_NAME = 'dsh-aupdate';

function readJsonFile(file) {
    try {
        const text = fs.readFileSync(file, 'utf8');
        const parsed = JSON.parse(text);
        return { value: parsed && typeof parsed === 'object' ? parsed : null, error: null };
    } catch (error) {
        const code = error && error.code ? String(error.code) : '';
        if (code === 'ENOENT' || code === 'ENOTDIR') return { value: null, error: null };
        return { value: null, error: String(error && error.message ? error.message : error) };
    }
}

function booleanSetting(value, fallback) {
    return typeof value === 'boolean' ? value : fallback;
}

function numberSetting(value, fallback, min, max) {
    let n = NaN;
    if (typeof value === 'number') n = value;
    else if (typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value.trim())) n = Number(value.trim());
    if (!Number.isFinite(n) || n < min || n > max) return fallback;
    return n;
}

function stringList(value) {
    return Array.isArray(value) ? value.filter((item) => typeof item === 'string' && item !== '') : [];
}

function settingsPathOf(context) {
    const env = context.env && typeof context.env === 'object' ? context.env : {};
    if (typeof env.DSH_AUPDATE_SETTINGS === 'string' && env.DSH_AUPDATE_SETTINGS.trim() !== '') return env.DSH_AUPDATE_SETTINGS.trim();
    const home = typeof context.home === 'string' && context.home !== '' ? context.home : null;
    return home === null ? null : path.join(home, SETTINGS_FILE);
}

function resolveSchedule(raw) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const mode = ['minutes', 'hours', 'days', 'daily'].includes(source.scheduleMode) ? source.scheduleMode : 'minutes';
    const intervalMinutes = numberSetting(source.intervalMinutes, 1440, 10, 10080);
    const everyHours = numberSetting(source.everyHours, 6, 1, 168);
    const everyDays = numberSetting(source.everyDays, 1, 1, 30);
    const dailyAt = typeof source.dailyAt === 'string' && /^\d{1,2}:\d{2}$/.test(source.dailyAt) ? source.dailyAt : '03:00';
    const schedule = {
        enabled: booleanSetting(source.enabled, true),
        mode,
        intervalMinutes,
        firstDelayMinutes: numberSetting(source.firstDelayMinutes, 5, 0, 1440),
        everyHours,
        everyDays,
        dailyAt,
        suppressHours: numberSetting(source.suppressHours, 6, 0, 720),
        maxPerCycle: numberSetting(source.maxPerCycle, 0, 0, 50),
        checkOnStart: booleanSetting(source.checkOnStart, true),
        autoApply: booleanSetting(source.autoApply, true),
        hotReload: booleanSetting(source.hotReload, true),
        idleOnly: booleanSetting(source.idleOnly, true),
        notify: booleanSetting(source.notify, true),
        exclude: stringList(source.exclude),
        allowMajor: booleanSetting(source.allowMajor, true),
        allowPrerelease: booleanSetting(source.allowPrerelease, false),
    };
    const sessionIdle = numberSetting(source.sessionIdleMinutes, NaN, 0, 120);
    if (Number.isFinite(sessionIdle)) schedule.sessionIdleMinutes = sessionIdle;
    return schedule;
}

function delayMinutesOf(schedule, now) {
    if (schedule.mode === 'hours') return schedule.everyHours * 60;
    if (schedule.mode === 'days') return schedule.everyDays * 24 * 60;
    if (schedule.mode === 'daily') {
        const parts = schedule.dailyAt.split(':').map(Number);
        const target = new Date(now.getTime());
        target.setHours(parts[0], parts[1], 0, 0);
        let wait = target.getTime() - now.getTime();
        if (wait <= 0) wait += 24 * 60 * 60 * 1000;
        return Math.round(wait / 60000);
    }
    return schedule.intervalMinutes;
}

function estimateNextRunAt(schedule, lastRunAt, capturedAt) {
    const now = new Date(capturedAt);
    if (Number.isNaN(now.getTime())) return null;
    const delay = delayMinutesOf(schedule, now);
    const last = lastRunAt ? new Date(lastRunAt) : null;
    const anchor = last !== null && !Number.isNaN(last.getTime()) && schedule.mode !== 'daily' ? last : now;
    return new Date(anchor.getTime() + delay * 60000).toISOString();
}

function normalizeUpdateList(value) {
    const out = [];
    for (const item of Array.isArray(value) ? value : []) {
        if (item && typeof item === 'object') {
            if (typeof item.name !== 'string' || item.name === '') continue;
            out.push({ name: item.name, from: typeof item.from === 'string' ? item.from : null, to: typeof item.to === 'string' ? item.to : null });
            continue;
        }
        if (typeof item !== 'string' || item === '') continue;
        const match = /^(.*) (\S+) -> (\S+)$/.exec(item);
        if (match) out.push({ name: match[1], from: match[2], to: match[3] });
        else out.push({ name: item, from: null, to: null });
    }
    return out;
}

function describeLastRun(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.at !== 'string') return null;
    return {
        status: typeof raw.status === 'string' ? raw.status : 'unknown',
        at: raw.at,
        checked: Number.isFinite(Number(raw.checked)) ? Number(raw.checked) : 0,
        updates: normalizeUpdateList(raw.updates),
        installed: Array.isArray(raw.installed) ? raw.installed.filter((item) => typeof item === 'string') : [],
        reload: typeof raw.reload === 'string' ? raw.reload : 'none',
        snapshot: typeof raw.snapshot === 'string' ? raw.snapshot : null,
    };
}

function historyRecords(raw) {
    const entries = raw && Array.isArray(raw.entries) ? raw.entries : [];
    const out = [];
    for (const entry of entries) {
        if (!entry || typeof entry !== 'object' || typeof entry.name !== 'string' || entry.name === '') continue;
        out.push({
            at: typeof entry.at === 'string' ? entry.at : null,
            name: entry.name,
            from: typeof entry.from === 'string' ? entry.from : null,
            to: typeof entry.to === 'string' ? entry.to : null,
            status: entry.rolledBack === true ? 'rolled-back' : 'installed',
            profile: typeof entry.profile === 'string' ? entry.profile : null,
        });
    }
    return out;
}

function failureRows(raw) {
    const entries = raw && Array.isArray(raw.entries) ? raw.entries : [];
    const out = [];
    for (const entry of entries) {
        if (!entry || typeof entry !== 'object' || typeof entry.key !== 'string' || entry.key === '') continue;
        const at = entry.key.lastIndexOf('@');
        out.push({
            key: entry.key,
            name: at > 0 ? entry.key.slice(0, at) : entry.key,
            version: at > 0 ? entry.key.slice(at + 1) : null,
            at: typeof entry.at === 'string' ? entry.at : null,
            until: null,
        });
    }
    return out;
}

export const aupdateUpdateAgent = Object.freeze({
    id: 'aupdate',
    kind: 'third-party',
    maturity: 'experimental',
    origin: 'adapter',
    label: Object.freeze({ zh: 'dsh-aupdate', en: 'dsh-aupdate' }),
    description: Object.freeze({
        zh: '单向只读联动第三方更新系统 dsh-aupdate：读取其落盘的自动更新计划、更新记录与失败表，仅显示，不干预其决策与配置。',
        en: 'Single-direction read-only linkage to the third-party updater dsh-aupdate: reads its persisted auto-update schedule, history and failure table; display only, never controls it.',
    }),
    async collect(context = {}) {
        return collectAupdateSnapshot(context);
    },
});

export function collectAupdateSnapshot(context = {}) {
        const observedAt = typeof context.capturedAt === 'string' ? context.capturedAt : new Date().toISOString();
        const settingsPath = settingsPathOf(context);
        const base = {
            observedAt,
            installed: false,
            version: null,
            available: false,
            source: settingsPath === null ? null : { kind: 'files', detail: settingsPath },
            autoTasks: [],
            plans: [],
            records: [],
            failures: [],
            issues: [],
        };
        if (settingsPath === null) return base;
        const dir = path.dirname(settingsPath);
        const settingsRead = readJsonFile(settingsPath);
        const lastRunRead = readJsonFile(path.join(dir, LAST_RUN_FILE));
        const historyRead = readJsonFile(path.join(dir, HISTORY_FILE));
        const failureRead = readJsonFile(path.join(dir, FAILURE_FILE));
        const bundles = Array.isArray(context.bundles) ? context.bundles : [];
        const bundle = bundles.find((row) => row && row.name === BUNDLE_NAME) || null;
        const detected = settingsRead.value !== null || settingsRead.error !== null || lastRunRead.value !== null || lastRunRead.error !== null || historyRead.value !== null || historyRead.error !== null || failureRead.value !== null || failureRead.error !== null;
        const installed = Boolean(bundle) || detected;
        if (!installed) return base;
        const issues = [];
        for (const [label, read] of [['settings', settingsRead], ['last-run', lastRunRead], ['history', historyRead], ['failures', failureRead]]) {
            if (read.error !== null) {
                issues.push(officerErrorIssue('dsh-aupdate ' + label + ' file is unreadable: ' + read.error, { code: 'E_UPDATE_AGENT_AUPDATE_UNREADABLE', severity: 'warn', facts: { agent: 'aupdate', file: label } }));
            }
        }
        const schedule = resolveSchedule(settingsRead.value);
        const lastRun = describeLastRun(lastRunRead.value);
        const lastResult = lastRun === null ? null : {
            status: lastRun.status,
            checked: lastRun.checked,
            installed: lastRun.installed,
            reload: lastRun.reload,
            updates: lastRun.updates,
        };
        const task = {
            taskId: 'scheduled-update',
            title: { zh: '定时检查与自动更新', en: 'Scheduled check and auto-update' },
            enabled: schedule.enabled,
            schedule: { ...schedule, delayMinutes: delayMinutesOf(schedule, new Date(observedAt)) },
            nextRunAt: schedule.enabled ? estimateNextRunAt(schedule, lastRun ? lastRun.at : null, observedAt) : null,
            lastRunAt: lastRun ? lastRun.at : null,
            lastResult,
            details: {
                exclude: schedule.exclude,
                maxPerCycle: schedule.maxPerCycle,
                suppressHours: schedule.suppressHours,
                allowMajor: schedule.allowMajor,
                allowPrerelease: schedule.allowPrerelease,
            },
        };
        const plans = (lastRun ? lastRun.updates : []).map((update) => ({
            name: update.name,
            from: update.from,
            to: update.to,
            status: 'reported',
        }));
        return {
            ...base,
            installed: true,
            version: bundle && typeof bundle.version === 'string' ? bundle.version : null,
            available: true,
            autoTasks: [task],
            plans,
            records: historyRecords(historyRead.value),
            failures: failureRows(failureRead.value),
            issues,
        };
}
