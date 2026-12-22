// Officer integration kit - structured, user-facing plugin changelog contract.
import fs from 'node:fs';
import { createDiagnosticIssue, redactSecrets } from './diagnostics.js';
import { createSection } from './read-model.js';

export const OFFICER_CHANGELOG_SCHEMA = 'dsh-officer-kit/changelog@1';
export const OFFICER_CHANGELOG_SECTION_SCHEMA = 'dsh-officer-kit/officer.changelog@1';
export const CHANGELOG_CHANGE_KINDS = Object.freeze(['compatibility', 'feature', 'fix', 'security', 'guide']);
export const COMPATIBILITY_ACTIONS = Object.freeze(['added', 'experimental', 'deprecated', 'retired', 'replaced']);
export const CHANGELOG_LIMITS = Object.freeze({ entries: 50, changes: 40, text: 500, migration: 500 });

function changelogIssue(code, severity, observed, message) {
    return createDiagnosticIssue({
        code,
        severity,
        layer: 'officer',
        source: 'officer-changelog',
        user: {
            title: { zh: '插件更新日志异常', en: 'Plugin changelog issue' },
            summary: { zh: '更新日志文件无效，已按可用条目降级展示。', en: 'The changelog file is invalid; available entries are shown.' },
            nextSteps: [],
        },
        developer: { observed: redactSecrets(observed, 400) },
        llm: { summary: redactSecrets(message || observed, 240), facts: { code } },
    });
}

function localizedText(value, maxLength = CHANGELOG_LIMITS.text) {
    if (typeof value === 'string' && value.trim() !== '') return redactSecrets(value.trim(), maxLength);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        const zh = typeof value.zh === 'string' ? value.zh.trim() : '';
        const en = typeof value.en === 'string' ? value.en.trim() : '';
        if (zh === '' && en === '') return '';
        return { zh: redactSecrets(zh || en, maxLength), en: redactSecrets(en || zh, maxLength) };
    }
    return '';
}

export function normalizeOfficerChangelog(input, { pluginName = '' } = {}) {
    const issues = [];
    const fail = (observed) => {
        issues.push(changelogIssue('E_CHANGELOG_SCHEMA', 'warn', observed, 'changelog schema invalid'));
        return { ok: false, plugin: pluginName, currentVersion: null, entries: [], issues };
    };
    if (!input || typeof input !== 'object' || Array.isArray(input)) return fail('changelog root is not an object');
    if (input.schema !== OFFICER_CHANGELOG_SCHEMA) return fail('unexpected schema: ' + String(input.schema));
    if (!Array.isArray(input.entries)) return fail('entries must be an array');
    const entries = [];
    for (const raw of input.entries.slice(0, CHANGELOG_LIMITS.entries)) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { issues.push(changelogIssue('E_CHANGELOG_ENTRY', 'warn', 'entry is not an object', 'changelog entry invalid')); continue; }
        const version = typeof raw.version === 'string' ? raw.version.trim() : '';
        if (version === '') { issues.push(changelogIssue('E_CHANGELOG_VERSION', 'warn', 'entry missing version', 'changelog version missing')); continue; }
        const date = typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date.trim()) ? raw.date.trim() : null;
        const title = localizedText(raw.title, 160);
        const summary = localizedText(raw.summary);
        const changes = [];
        for (const item of Array.isArray(raw.changes) ? raw.changes.slice(0, CHANGELOG_LIMITS.changes) : []) {
            if (!item || typeof item !== 'object') continue;
            const kind = CHANGELOG_CHANGE_KINDS.includes(item.kind) ? item.kind : null;
            const text = localizedText(item.text);
            if (!kind || !text) { issues.push(changelogIssue('E_CHANGELOG_CHANGE', 'warn', 'invalid change kind or text in ' + version, 'changelog change invalid')); continue; }
            const change = { kind, text };
            if (kind === 'compatibility') {
                if (!COMPATIBILITY_ACTIONS.includes(item.action)) { issues.push(changelogIssue('E_CHANGELOG_CHANGE', 'warn', 'invalid compatibility action in ' + version, 'changelog compatibility action invalid')); continue; }
                change.action = item.action;
                const migration = localizedText(item.migration, CHANGELOG_LIMITS.migration);
                if (migration) change.migration = migration;
            }
            changes.push(change);
        }
        if (changes.length === 0) { issues.push(changelogIssue('E_CHANGELOG_EMPTY_ENTRY', 'warn', 'entry has no valid changes: ' + version, 'changelog entry empty')); continue; }
        const entry = { version, date, changes };
        if (title) entry.title = title;
        if (summary) entry.summary = summary;
        entries.push(entry);
    }
    if (entries.length === 0) {
        issues.push(changelogIssue('E_CHANGELOG_EMPTY', 'warn', 'changelog has no valid entries', 'changelog empty'));
        return { ok: false, plugin: pluginName, currentVersion: null, entries: [], issues };
    }
    return { ok: issues.length === 0, plugin: pluginName, currentVersion: entries[0].version, entries, issues };
}

export function createOfficerChangelogSection({ data, issues = [], observedAt, source = 'changelog.json' } = {}) {
    const entries = data && Array.isArray(data.entries) ? data.entries : [];
    const status = data && data.ok !== false ? 'ok' : (entries.length > 0 ? 'degraded' : 'unavailable');
    return createSection({
        schema: OFFICER_CHANGELOG_SECTION_SCHEMA,
        status,
        observedAt,
        source,
        data: data || { ok: false, plugin: '', currentVersion: null, entries: [] },
        summary: { entries: entries.length, latestVersion: entries.length > 0 ? entries[0].version : null },
        issues: Array.isArray(issues) ? issues : [],
    });
}

export function readOfficerChangelogFile(file, { pluginName = '', currentVersion = null, now = new Date() } = {}) {
    const observedAt = now instanceof Date ? now.toISOString() : new Date().toISOString();
    let raw;
    try {
        raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
        const missing = error && error.code === 'ENOENT';
        const issue = changelogIssue(missing ? 'E_CHANGELOG_MISSING' : 'E_CHANGELOG_READ', 'warn', error && error.message ? error.message : String(error), 'changelog cannot be read');
        const section = createOfficerChangelogSection({ data: { ok: false, plugin: pluginName, currentVersion, entries: [] }, issues: [issue], observedAt });
        return { data: section.data, section, issues: [issue] };
    }
    const normalized = normalizeOfficerChangelog(raw, { pluginName });
    if (currentVersion && !normalized.entries.some((entry) => entry.version === currentVersion)) {
        normalized.issues.push(changelogIssue('E_CHANGELOG_VERSION_MISMATCH', 'info', 'current package version not listed: ' + currentVersion, 'changelog missing current version'));
    }
    const section = createOfficerChangelogSection({ data: normalized, issues: normalized.issues, observedAt });
    return { data: normalized, section, issues: normalized.issues };
}
