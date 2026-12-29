// Security Officer browser half: a conversation view tab and a global Harness-level sidebar panel, rendered with the host's design tokens and a dashboard built from the same /security-officer/api/* endpoints the host half serves.
// rendered with the host's design tokens and a dashboard built from the same
// /security-officer/api/* endpoints the host half serves.
window.__ModuleLoader__.load({
  id: '@dinwlooc/dsh-security-officer',
  factory: (require) => {
    const module = { exports: {} };
    const exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });
    const react = require('react');
    const h = react.createElement;
    let uiPrimitives = null;
    try { uiPrimitives = require('@deepseek-ai/dsh-client-ui-primitives'); } catch { uiPrimitives = null; }
// BEGIN officer-client-shell (generated from shared/officer-kit/client/officer-shell.js; do not edit)
// Officer integration kit - canonical browser panel shell (single source of truth).
// Copied verbatim into officer client.js between the officer-client-shell markers by
// dsh-plugins/scripts/officer-client-shell.mjs and verified by officer-kit-consistency.
function createOfficerShell(options) {
    const react = options && options.react;
    const h = options && options.h;
    const version = '1.1.0';
    const css = [
        '.os-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;align-items:center;}',
        '.os-btn{appearance:none;border:1px solid var(--dsw-alias-border-default,#30384b);background:color-mix(in srgb,var(--dsw-alias-bg-layer-3,#1d2330) 86%, transparent);color:var(--dsw-alias-label-primary);border-radius:9px;padding:7px 12px;font-size:12px;font-weight:550;cursor:pointer;}',
        '.os-btn:disabled{opacity:.55;cursor:default;}',
        '.os-btn-primary{border-color:color-mix(in srgb,#22d3ee 52%, var(--dsw-alias-border-default));background:linear-gradient(135deg,color-mix(in srgb,#22d3ee 26%, var(--dsw-alias-bg-layer-3)),color-mix(in srgb,#8b5cf6 24%, var(--dsw-alias-bg-layer-3)));}',
       '.os-btn-danger{border-color:color-mix(in srgb,#ef4444 52%, var(--dsw-alias-border-default));color:#fecaca;}',
        '.os-card{padding:14px 16px;border-radius:14px;border:1px solid var(--dsw-alias-border-default,#30384b);background:color-mix(in srgb,var(--dsw-alias-bg-layer-2,#151923) 88%, transparent);min-width:0;}',
        '.os-card-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:10px;}',
        '.os-card-title{font-size:13px;font-weight:620;letter-spacing:.01em;}',
        '.os-card-sub{font-size:11px;color:var(--dsw-alias-label-tertiary);}',
        '.os-card-stats{font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;text-align:right;}',
        '.os-card-toggle{appearance:none;width:100%;display:flex;align-items:center;gap:9px;padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;}',
        '.os-card-toggle:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4f7cff);outline-offset:3px;border-radius:8px;}',
        '.os-group-chevron{display:inline-flex;align-items:center;flex:none;transition:transform .22s ease;}',
        '.os-collapsible.is-open .os-card-toggle .os-group-chevron{transform:rotate(90deg);}',
        '.os-group-body{display:none;}',
        '.os-collapsible.is-open .os-group-body{display:block;}',
        '.os-list{display:flex;flex-direction:column;gap:7px;}',
        '.os-card-error{border:1px solid color-mix(in srgb,#ef4444 48%, var(--dsw-alias-border-default,#30384b));background:color-mix(in srgb,#ef4444 9%, var(--dsw-alias-bg-layer-2,#151923));}',
        '.os-issue{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 9px;border-radius:9px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-3,#1d2330) 55%, transparent);font-size:12px;}',
        '.os-issue-badge{font-size:10px;padding:1px 7px;border-radius:999px;border:1px solid color-mix(in srgb,#f59e0b 45%, var(--dsw-alias-border-default));color:#fde68a;}',
        '.os-issue-summary{flex-basis:100%;font-size:10px;line-height:1.5;color:var(--dsw-alias-label-tertiary);padding-left:16px;white-space:pre-line;}',
        '.os-issue-dev{flex-basis:100%;padding-left:16px;font-size:10px;color:var(--dsw-alias-label-tertiary);}',
        '.os-issue-dev pre{margin:4px 0 0;padding:8px;border-radius:8px;overflow:auto;white-space:pre-wrap;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 80%, transparent);}',
        '.os-changelog-list{display:flex;flex-direction:column;gap:10px;}',
        '.os-changelog-entry{padding:9px 11px;border-radius:10px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-default,#30384b) 65%, transparent);background:color-mix(in srgb,var(--dsw-alias-bg-layer-3,#1d2330) 45%, transparent);font-size:12px;}',
        '.os-changelog-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;}',
        '.os-changelog-version{font-weight:650;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;}',
        '.os-changelog-date{font-size:10px;color:var(--dsw-alias-label-tertiary);}',
        '.os-changelog-change{margin:5px 0 0;line-height:1.5;color:var(--dsw-alias-label-secondary);}',
        '.os-changelog-action{font-size:10px;padding:1px 6px;border-radius:999px;border:1px solid color-mix(in srgb,#22d3ee 42%, var(--dsw-alias-border-default));margin-right:6px;}',
        '.os-changelog-migration{color:var(--dsw-alias-label-tertiary);font-size:11px;}',
        '.os-config-row{display:flex;flex-direction:column;gap:4px;padding:8px 10px;border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-3,#1d2330) 45%, transparent);font-size:12px;}',
        '.os-config-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}',
        '.os-config-key{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:620;}',
        '.os-config-controls{display:flex;align-items:center;gap:6px;}',
        '.os-config-input{flex:1;min-width:120px;border:1px solid var(--dsw-alias-border-default,#30384b);background:var(--dsw-alias-bg-layer-1,#151923);color:inherit;border-radius:8px;padding:5px 8px;font-size:12px;}',
    ].join('\n');
    const SECRET_PATTERNS = [
        [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]'],
        [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]'],
        [/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED]'],
        [/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, '[REDACTED]'],
        [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[REDACTED]'],
        [/\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,}\b/g, '[REDACTED]'],
        [/\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g, '[REDACTED]'],
        [/(Authorization\s*[:=]\s*['"`]?Bearer\s+)[A-Za-z0-9._+/=-]{16,}/gi, '$1[REDACTED]'],
        [/(\b(?:api[_-]?key|secret(?:[_-]?key)?|token|password|passwd|private[_-]?key|access[_-]?key|client[_-]?secret)\b\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|`[^`\r\n]*`|[^\s,;#]+)/gi, '$1[REDACTED]'],
        [/(https?:\/\/)[^\s/@:]+:[^\s/@]+@/gi, '$1[REDACTED]@'],
    ];
    function redactText(value, maxLength = 400) {
        let text = String(value === undefined || value === null ? '' : value);
        for (const [pattern, replacement] of SECRET_PATTERNS) {
            pattern.lastIndex = 0;
            text = text.replace(pattern, replacement);
        }
        if (Number.isFinite(maxLength) && maxLength > 0 && text.length > maxLength) {
            text = text.slice(0, Math.max(0, maxLength - 3)) + '...';
        }
        return text;
    }
    function isZh(t) {
        try { return /[\u4e00-\u9fff]/.test(String(t('view.label') || t('panel.title') || '')); } catch { return false; }
    }
    function localized(value, t) {
        if (typeof value === 'string') return value;
        if (!value || typeof value !== 'object') return '';
        const zh = isZh(t);
        return zh ? (value.zh || value.en || '') : (value.en || value.zh || '');
    }
    function fill(template, values) {
        return String(template || '').replace(/\{(\w+)\}/g, (match, key) => (values && Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match));
    }
    const BaseComponent = react && typeof react.Component === 'function' ? react.Component : class {};
    class CardBoundary extends BaseComponent {
        constructor(props) {
            super(props);
            this.state = { error: null };
        }
        render() {
            if (this.state.error) {
                const title = localized(this.props.title, this.props.t) || 'Card';
                const failed = localized({ zh: '卡片渲染失败', en: 'Card failed to render' }, this.props.t);
                const message = redactText(this.state.error && this.state.error.message ? this.state.error.message : this.state.error, 240);
                return h('div', { className: 'os-card-error', role: 'alert' },
                    h('div', { className: 'os-issue' },
                        h('span', { className: 'os-issue-badge' }, failed),
                        h('span', null, title),
                    ),
                    h('div', { className: 'os-issue-summary' }, message),
                );
            }
            return this.props.children;
        }
    }
    CardBoundary.getDerivedStateFromError = function getDerivedStateFromError(error) { return { error }; };
    function ActionBar(props) {
        const t = props && props.t ? props.t : ((key) => key);
        const actions = props && Array.isArray(props.actions) ? props.actions : [];
        const visible = actions.filter((action) => action && action.availability !== 'hidden');
        if (visible.length === 0) return props && props.status ? props.status : null;
        const busy = props && props.busy !== undefined ? props.busy : null;
        return h('div', { className: 'os-actions' },
            props && props.status ? props.status : null,
            visible.map((action) => {
                const disabled = action.availability === 'disabled' || (busy !== null && busy !== undefined);
                const issue = action.disabledIssue || null;
                const issueText = issue && issue.user ? localized(issue.user.summary || issue.user.title || '', t) : '';
                const fallback = Array.isArray(action.fallbackCommands) && action.fallbackCommands.length > 0 ? ' · ' + action.fallbackCommands.join(' ; ') : '';
                const title = (action.availability === 'disabled' ? (issueText || localized(action.description, t)) : localized(action.description, t)) + fallback;
                const label = localized(action.label, t) || action.id;
                const toneClass = action.tone === 'primary' ? ' os-btn-primary' : action.tone === 'danger' ? ' os-btn-danger' : '';
                return h('button', {
                    key: action.id,
                    type: 'button',
                    className: 'os-btn' + toneClass,
                    disabled,
                    title,
                    'data-action-id': action.id,
                    onClick: () => { if (!disabled && props && typeof props.onAction === 'function') props.onAction(action); },
                }, busy === action.id ? t('action.working') : label);
            }),
        );
    }
    function IssuesPanel(props) {
        const t = props && props.t ? props.t : ((key) => key);
        const issues = props && Array.isArray(props.issues) ? props.issues : [];
        const initialOpen = !(props && props.defaultOpen === false);
        const stateHook = react && typeof react.useState === 'function' ? react.useState : (initial) => [initial, () => {}];
        const [open, setOpen] = stateHook(initialOpen);
        if (issues.length === 0) return null;
        const zh = isZh(t);
        const defaults = zh
            ? { title: '问题与诊断', sub: '统一三方诊断问题列表（仅展示脱敏后的用户摘要）。', stats: '共 {total} 项', item: '{severity} · {code}', developer: '开发者诊断' }
            : { title: 'Issues & diagnostics', sub: 'Unified tri-party issues (redacted user summaries only).', stats: '{total} items', item: '{severity} · {code}', developer: 'Developer diagnostics' };
        const labels = Object.assign({}, defaults, props && props.labels ? props.labels : {});
        return h('div', { className: 'os-card os-issues-card os-collapsible' + (open ? ' is-open' : '') },
            h('div', { className: 'os-card-head', style: { marginBottom: 0 } },
                h('button', { type: 'button', className: 'os-card-toggle', 'aria-expanded': open, onClick: () => setOpen((value) => !value) },
                    h('span', { className: 'os-group-chevron', 'aria-hidden': 'true' },
                        h('svg', { viewBox: '0 0 16 16', width: '14', height: '14' },
                            h('path', { d: 'M4.5 6.25 8 9.75l3.5-3.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' }),
                        ),
                    ),
                    h('span', { className: 'os-card-title' }, labels.title),
                    h('span', { className: 'os-card-stats' }, fill(labels.stats, { total: issues.length })),
                ),
            ),
            h('div', { className: 'os-group-body', 'aria-hidden': !open },
                h('div', { className: 'os-group-inner' },
                    h('div', { className: 'os-card-sub', style: { marginBottom: '8px' } }, labels.sub),
                    h('div', { className: 'os-list' }, issues.map((issue, index) => {
                        const user = issue && issue.user && typeof issue.user === 'object' ? issue.user : {};
                        const title = localized(user.title, t);
                        const summary = redactText(localized(user.summary, t), 400);
                        const nextSteps = Array.isArray(user.nextSteps) ? user.nextSteps.map((step) => redactText(localized(step, t), 240)).filter(Boolean) : [];
                        const developer = issue && issue.developer && typeof issue.developer === 'object' ? issue.developer : null;
                        const severity = issue && issue.severity ? String(issue.severity) : 'info';
                        const code = issue && issue.code ? String(issue.code) : 'E_OFFICER_ISSUE';
                        return h('div', { className: 'os-issue', key: (issue && issue.issueId) || ('issue:' + index) },
                            h('span', { className: 'os-issue-badge' }, fill(labels.item, { severity, code })),
                            title ? h('span', null, title) : null,
                            summary ? h('div', { className: 'os-issue-summary' }, summary + (nextSteps.length > 0 ? '\n' + nextSteps.join(' · ') : '')) : null,
                            developer ? h('details', { className: 'os-issue-dev' }, h('summary', null, labels.developer), h('pre', null, redactText(JSON.stringify(developer), 2000))) : null,
                        );
                    })),
                ),
            ),
        );
    }
    function ChangelogCard(props) {
        const t = props && props.t ? props.t : ((key) => key);
        const section = props && props.section ? props.section : null;
        const data = section && section.data && typeof section.data === 'object' ? section.data : null;
        const entries = data && Array.isArray(data.entries) ? data.entries.slice(0, 20) : [];
        const stateHook = react && typeof react.useState === 'function' ? react.useState : (initial) => [initial, () => {}];
        const [open, setOpen] = stateHook(props && props.defaultOpen === true);
        if (entries.length === 0) return null;
        const zh = isZh(t);
        const defaults = zh
            ? { title: '插件更新日志', sub: '本插件自身的版本说明，含兼容层轮替与面向用户变更。', stats: '共 {total} 条', migration: '迁移：', empty: '暂无更新日志条目。' }
            : { title: 'Plugin changelog', sub: 'This plugin\'s own release notes, including compatibility rotations and user-facing changes.', stats: '{total} entries', migration: 'Migration: ', empty: 'No changelog entries.' };
        const labels = Object.assign({}, defaults, props && props.labels ? props.labels : {});
        const actionLabels = zh
            ? { added: '新增兼容', experimental: '实验性兼容', deprecated: '弃用兼容', retired: '退役兼容', replaced: '兼容替换' }
            : { added: 'compat added', experimental: 'experimental compat', deprecated: 'compat deprecated', retired: 'compat retired', replaced: 'compat replaced' };
        return h('div', { className: 'os-card os-collapsible' + (open ? ' is-open' : '') },
            h('div', { className: 'os-card-head', style: { marginBottom: 0 } },
                h('button', { type: 'button', className: 'os-card-toggle', 'aria-expanded': open, onClick: () => setOpen((value) => !value) },
                    h('span', { className: 'os-group-chevron', 'aria-hidden': 'true' },
                        h('svg', { viewBox: '0 0 16 16', width: '14', height: '14' },
                            h('path', { d: 'M4.5 6.25 8 9.75l3.5-3.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' }),
                        ),
                    ),
                    h('span', { className: 'os-card-title' }, labels.title),
                    h('span', { className: 'os-card-stats' }, fill(labels.stats, { total: entries.length })),
                ),
            ),
            h('div', { className: 'os-group-body', 'aria-hidden': !open },
                h('div', { className: 'os-group-inner' },
                    h('div', { className: 'os-card-sub', style: { marginBottom: '8px' } }, labels.sub),
                    h('div', { className: 'os-changelog-list' }, entries.map((entry, index) => h('div', { className: 'os-changelog-entry', key: entry.version || ('entry:' + index) },
                        h('div', { className: 'os-changelog-head' },
                            h('span', { className: 'os-changelog-version' }, redactText(entry.version, 40)),
                            entry.date ? h('span', { className: 'os-changelog-date' }, redactText(entry.date, 20)) : null,
                            entry.title ? h('span', null, redactText(localized(entry.title, t), 160)) : null,
                        ),
                        entry.summary ? h('div', { className: 'os-changelog-change' }, redactText(localized(entry.summary, t), 400)) : null,
                        (Array.isArray(entry.changes) ? entry.changes : []).map((change, changeIndex) => h('div', { className: 'os-changelog-change', key: changeIndex },
                            change && change.kind === 'compatibility' && change.action ? h('span', { className: 'os-changelog-action' }, actionLabels[change.action] || change.action) : null,
                            h('span', null, redactText(localized(change && change.text, t), 400)),
                            change && change.migration ? h('div', { className: 'os-changelog-migration' }, labels.migration + redactText(localized(change.migration, t), 400)) : null,
                        )),
                    ))),
                ),
            ),
        );
    }
    function ConfigCard(props) {
        const t = props && props.t ? props.t : ((key) => key);
        const fields = props && Array.isArray(props.fields) ? props.fields.filter((field) => field && typeof field.key === 'string') : [];
        if (fields.length === 0) return null;
        const stateHook = react && typeof react.useState === 'function' ? react.useState : (initial) => [initial, () => {}];
        const [open, setOpen] = stateHook(props && props.defaultOpen === true);
        const zh = isZh(t);
        const defaults = zh
            ? { title: '配置', sub: '本插件的配置键与当前生效值；修改后立即生效并写回插件配置。', stats: '共 {total} 项', save: '保存', saved: '已保存 {key}', failed: '保存失败：{message}', defaultLabel: '默认', sourceLabel: '来源' }
            : { title: 'Configuration', sub: 'This plugin\'s config keys and effective values; edits apply at once and persist to the plugin config.', stats: '{total} keys', save: 'Save', saved: 'Saved {key}', failed: 'Save failed: {message}', defaultLabel: 'default', sourceLabel: 'source' };
        const labels = Object.assign({}, defaults, props && props.labels ? props.labels : {});
        const [drafts, setDrafts] = stateHook({});
        const busyKey = props && typeof props.busyKey === 'string' ? props.busyKey : null;
        const notice = props && props.notice && typeof props.notice === 'object' ? props.notice : null;
        const draftOf = (field) => {
            if (drafts && Object.prototype.hasOwnProperty.call(drafts, field.key)) return drafts[field.key];
            if (field.type === 'boolean') return field.value === true;
            if (Array.isArray(field.value)) return field.value.join(', ');
            return field.value === undefined || field.value === null ? '' : String(field.value);
        };
        const setDraft = (key, value) => setDrafts((previous) => Object.assign({}, previous && typeof previous === 'object' ? previous : {}, { [key]: value }));
        const valueFor = (field, draft) => {
            if (field.type === 'boolean') return draft === true;
            if (field.type === 'integer') { const n = Number(String(draft).trim()); return Number.isFinite(n) ? n : draft; }
            if (field.type === 'stringList') return String(draft).split(',').map((item) => item.trim()).filter((item) => item !== '');
            return String(draft);
        };
        return h('div', { className: 'os-card os-collapsible' + (open ? ' is-open' : '') },
            h('div', { className: 'os-card-head', style: { marginBottom: 0 } },
                h('button', { type: 'button', className: 'os-card-toggle', 'aria-expanded': open, onClick: () => setOpen((value) => !value) },
                    h('span', { className: 'os-group-chevron', 'aria-hidden': 'true' },
                        h('svg', { viewBox: '0 0 16 16', width: '14', height: '14' },
                            h('path', { d: 'M4.5 6.25 8 9.75l3.5-3.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' }),
                        ),
                    ),
                    h('span', { className: 'os-card-title' }, labels.title),
                    h('span', { className: 'os-card-stats' }, fill(labels.stats, { total: fields.length })),
                ),
            ),
            h('div', { className: 'os-group-body', 'aria-hidden': !open },
                h('div', { className: 'os-group-inner' },
                    h('div', { className: 'os-card-sub', style: { marginBottom: '8px' } }, labels.sub),
                    notice ? h('div', { className: 'os-card-sub', role: 'status' }, notice.ok === true ? fill(labels.saved, { key: String(notice.key || '') }) : fill(labels.failed, { message: String(notice.error || '') })) : null,
                    h('div', { className: 'os-list' }, fields.map((field) => h('div', { className: 'os-config-row', key: field.key },
                        h('div', { className: 'os-config-head' },
                            h('span', { className: 'os-config-key' }, String(field.key)),
                            h('span', { className: 'os-card-sub' }, (field.source ? labels.sourceLabel + ': ' + String(field.source) + ' · ' : '') + labels.defaultLabel + ': ' + String(Array.isArray(field.defaultValue) ? field.defaultValue.join(',') : field.defaultValue)),
                        ),
                        field.description ? h('div', { className: 'os-card-sub' }, redactText(String(field.description), 240)) : null,
                        h('div', { className: 'os-config-controls' },
                            field.type === 'boolean'
                                ? h('input', { type: 'checkbox', checked: draftOf(field) === true, disabled: busyKey === field.key, onChange: (event) => setDraft(field.key, Boolean(event && event.target ? event.target.checked : !draftOf(field))) })
                                : h('input', { type: 'text', className: 'os-config-input', value: String(draftOf(field)), disabled: busyKey === field.key, onChange: (event) => setDraft(field.key, event && event.target ? String(event.target.value) : '') }),
                            props && typeof props.onSet === 'function' ? h('button', { type: 'button', className: 'os-btn os-btn-mini', disabled: busyKey === field.key, onClick: () => props.onSet(field.key, valueFor(field, draftOf(field))) }, busyKey === field.key ? t('action.working') : labels.save) : null,
                        ),
                    ))),
                ),
            ),
        );
    }
    function NoticeOverlay(props) {
        const t = props && props.t ? props.t : ((key) => key);
        const lib = props && props.toast ? props.toast : null;
        const Toast = lib && typeof lib.Toast === 'function' ? lib.Toast : null;
        const items = props && Array.isArray(props.notices) ? props.notices.filter((item) => item && typeof item === 'object') : [];
        if (Toast === null || items.length === 0) return null;
        const head = items[0];
        const text = redactText(localized(head.text, t) || String(head.text || ''), 400);
        const actions = props && typeof props.onOpen === 'function'
            ? [{ prefix: localized({ zh: '或', en: 'or' }, t), label: localized({ zh: '查看', en: 'view' }, t), onClick: () => props.onOpen(head) }]
            : undefined;
        return h(Toast, {
            key: String(head.id || 'notice') + ':' + String(props && props.seq !== undefined ? props.seq : 0),
            text,
            holdMs: props && typeof props.holdMs === 'number' ? props.holdMs : 6000,
            ...(actions ? { actions } : {}),
            onDone: () => { if (props && typeof props.onDone === 'function') props.onDone(head); },
        });
    }
    return { version, css, redactText, localized, CardBoundary, ActionBar, IssuesPanel, ChangelogCard, ConfigCard, NoticeOverlay };
}
// END officer-client-shell
    const officerShell = createOfficerShell({ react, h });

    const css = [
      '.so-panel{container-type:inline-size;flex:1 1 auto;align-self:stretch;display:flex;flex-direction:column;gap:14px;box-sizing:border-box;width:100%;max-width:none;height:100%;min-height:0;margin:0;overflow-y:auto;padding:18px 24px 32px;color:var(--dsw-alias-label-primary);background:radial-gradient(1100px 380px at 12% -8%, color-mix(in srgb, var(--dsw-alias-state-business-primary,#4f7cff) 12%, transparent), transparent 60%),linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-bg-layer-1) 88%, transparent), var(--dsw-alias-bg-layer-1));}',
      '.so-panel-main{height:auto;flex:1 1 0;min-height:0;padding-top:calc(18px + var(--dsh-frame-top-clearance, 0px));}',
      '.so-panel > *{flex:0 0 auto;}',
      '.so-hero{position:relative;display:flex;align-items:center;justify-content:space-between;gap:18px;padding:18px 20px;border:1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary,#4f7cff) 22%, var(--dsw-alias-border-default,#2b3245));border-radius:16px;background:radial-gradient(circle at 8% 0%, color-mix(in srgb, #8b5cf6 15%, transparent), transparent 44%),linear-gradient(120deg, color-mix(in srgb, #22d3ee 6%, transparent), transparent 58%),var(--dsw-alias-bg-layer-2,#151923);box-shadow:0 10px 30px color-mix(in srgb, #000 24%, transparent);overflow:hidden;}',
      '.so-hero::after{content:"";position:absolute;inset:-40% -10%;background:repeating-linear-gradient(115deg, transparent 0 18px, color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent) 18px 19px);pointer-events:none;opacity:.6;}',
      '.so-brand{display:flex;align-items:center;gap:14px;min-width:0;z-index:1;}',
      '.so-shield{width:46px;height:46px;filter:drop-shadow(0 0 12px color-mix(in srgb, #22d3ee 45%, transparent));flex:none;}',
      '.so-kicker{font-size:10px;letter-spacing:.18em;text-transform:uppercase;color:color-mix(in srgb, #22d3ee 78%, var(--dsw-alias-label-secondary));}',
      '.so-title{margin:2px 0 0;font-size:19px;font-weight:650;letter-spacing:.01em;}',
      '.so-sub{margin:3px 0 0;font-size:12px;color:var(--dsw-alias-label-secondary);line-height:1.45;}',
      '.so-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;z-index:1;}',
      '.so-btn{appearance:none;border:1px solid var(--dsw-alias-border-default,#30384b);background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 86%, transparent);color:var(--dsw-alias-label-primary);border-radius:9px;padding:7px 12px;font-size:12px;font-weight:550;cursor:pointer;transition:transform .16s ease, border-color .16s ease, background .16s ease;}',
      '.so-btn:hover:not(:disabled){transform:translateY(-1px);border-color:color-mix(in srgb, var(--dsw-alias-state-business-primary,#4f7cff) 55%, var(--dsw-alias-border-default));}',
      '.so-btn:disabled{opacity:.55;cursor:default;}',
      '.so-btn-primary{border-color:color-mix(in srgb, #22d3ee 52%, var(--dsw-alias-border-default));background:linear-gradient(135deg, color-mix(in srgb, #22d3ee 26%, var(--dsw-alias-bg-layer-3)), color-mix(in srgb, #8b5cf6 24%, var(--dsw-alias-bg-layer-3)));}',
      '.so-status{display:flex;align-items:center;gap:8px;padding:9px 12px;border-radius:10px;font-size:12px;border:1px solid var(--dsw-alias-border-default,#30384b);background:color-mix(in srgb, var(--dsw-alias-bg-layer-2,#151923) 80%, transparent);color:var(--dsw-alias-label-secondary);}',
      '.so-status.ok{border-color:color-mix(in srgb, #22c55e 40%, var(--dsw-alias-border-default));color:color-mix(in srgb, #86efac 82%, var(--dsw-alias-label-primary));}',
      '.so-status.err{border-color:color-mix(in srgb, #ef4444 45%, var(--dsw-alias-border-default));color:#fca5a5;}',
      '.so-refreshing{display:inline-flex;align-items:center;gap:6px;font-size:11px;color:var(--dsw-alias-label-tertiary);}',
      '.so-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;}',
      '.so-stat{position:relative;padding:12px 14px;border-radius:12px;border:1px solid var(--dsw-alias-border-default,#30384b);background:linear-gradient(160deg, color-mix(in srgb, var(--dsw-alias-bg-layer-2,#151923) 94%, transparent), var(--dsw-alias-bg-layer-1));overflow:hidden;}',
      '.so-stat::before{content:"";position:absolute;left:0;top:12px;bottom:12px;width:3px;border-radius:2px;background:var(--so-accent, #4f7cff);}',
      '.so-stat-label{font-size:11px;color:var(--dsw-alias-label-secondary);}',
      '.so-stat-value{margin-top:2px;font-size:22px;font-weight:680;letter-spacing:-.02em;font-variant-numeric:tabular-nums;}',
      '.so-stat-hint{font-size:10px;color:var(--dsw-alias-label-tertiary);margin-top:2px;}',
      '.so-main{display:grid;grid-template-columns:minmax(280px,1.05fr) minmax(280px,1fr);gap:12px;align-items:stretch;min-height:0;}',
      '.so-main > .so-card{display:flex;flex-direction:column;min-height:0;max-height:480px;}',
'.so-main > .os-card{display:flex;flex-direction:column;min-height:0;max-height:480px;align-self:start;}',
'.so-main > .os-card.is-open{contain:size;align-self:stretch;}',
'.so-main > .os-card.is-open .os-group-body{min-height:0;flex:1;overflow-y:auto;}',
      '.so-card-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;padding-right:2px;}',
      '.so-inventory-scroll{max-height:420px;overflow-y:auto;padding-right:2px;}',
      '.so-card{padding:14px 16px;border-radius:14px;border:1px solid var(--dsw-alias-border-default,#30384b);background:color-mix(in srgb, var(--dsw-alias-bg-layer-2,#151923) 88%, transparent);min-width:0;}',
      '.so-card-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:10px;}',
      '.so-card-title{font-size:13px;font-weight:620;letter-spacing:.01em;}',
      '.so-card-sub{font-size:11px;color:var(--dsw-alias-label-tertiary);}',
      '.so-pulse{display:flex;align-items:center;gap:18px;flex-wrap:wrap;}',
      '.so-pulse-scope{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;}',
      '.so-gauge-wrap{position:relative;width:126px;height:126px;flex:none;}',
      '.so-gauge{width:126px;height:126px;display:block;}',
      '.so-gauge-track{stroke:color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 70%, transparent);}',
      '.so-gauge-arc{transition:stroke-dashoffset .6s cubic-bezier(.22,1,.36,1);}',
      '.so-gauges{display:flex;align-items:center;gap:12px;flex-wrap:wrap;}',
      '.so-gauge-center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0;}',
      '.so-gauge-num{font-size:26px;font-weight:700;letter-spacing:-.04em;font-variant-numeric:tabular-nums;}',
      '.so-gauge-cap{font-size:10px;color:var(--dsw-alias-label-tertiary);text-transform:uppercase;letter-spacing:.12em;}',
      '.so-bars{flex:1;min-width:170px;display:flex;flex-direction:column;gap:7px;}',
      '.so-bar-row{display:grid;grid-template-columns:74px 1fr 22px;align-items:center;gap:8px;font-size:11px;}',
      '.so-bar-name{color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.so-bar-track{height:7px;border-radius:999px;background:color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 50%, transparent);overflow:hidden;}',
      '.so-bar-fill{height:100%;border-radius:inherit;background:linear-gradient(90deg,#22d3ee,#818cf8);transition:width .45s ease;}',
      '.so-bar-net{background:linear-gradient(90deg,#38bdf8,#818cf8);}.so-bar-shell{background:linear-gradient(90deg,#fb923c,#f472b6);}.so-bar-fs{background:linear-gradient(90deg,#34d399,#22d3ee);}.so-bar-env{background:linear-gradient(90deg,#facc15,#fb923c);}.so-bar-eval{background:linear-gradient(90deg,#f472b6,#a855f7);}',
      '.so-bar-num{text-align:right;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary);}',
      '.so-list{display:flex;flex-direction:column;gap:7px;}',
      '.so-int{display:flex;align-items:center;gap:8px;padding:7px 9px;border-radius:9px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 55%, transparent);font-size:12px;}',
      '.so-int-node{flex-wrap:wrap;}',
      '.so-int.has-chart{flex-wrap:wrap;}',
      '.so-dim-chart{flex:0 0 auto;width:100%;max-width:100%;min-width:0;box-sizing:border-box;display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;padding-left:0;margin-top:2px;}',
      '.so-dim-summary{flex:none;font-size:10px;font-weight:650;padding:1px 6px;border-radius:999px;border:1px solid color-mix(in srgb, #22d3ee 42%, var(--dsw-alias-border-default));color:color-mix(in srgb, #67e8f9 72%, var(--dsw-alias-label-primary));font-variant-numeric:tabular-nums;}',
      '.so-dim-items{flex:1 1 100%;width:100%;min-width:0;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;}',
      '.so-dim-item{display:flex;flex-direction:column;gap:2px;min-width:0;}',
      '.so-dim-name{font-size:9px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.so-dim-track{height:4px;border-radius:999px;background:color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 55%, transparent);overflow:hidden;}',
      '.so-dim-fill{height:100%;border-radius:inherit;background:linear-gradient(90deg,#22d3ee,#818cf8);}',
      '.so-dim-fill.bad{background:linear-gradient(90deg,#f59e0b,#ef4444);}',
      '.so-dim-val{font-size:9px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;}',
      '.so-int-desc{flex-basis:100%;font-size:10px;line-height:1.5;color:var(--dsw-alias-label-tertiary);padding-left:16px;white-space:pre-line;}',
      '.so-decision-actions{flex-basis:100%;display:flex;justify-content:flex-end;gap:6px;flex-wrap:wrap;}',
      '.so-link{color:color-mix(in srgb,#67e8f9 78%, var(--dsw-alias-label-primary));text-decoration:underline;margin-left:4px;}',
      '.so-card-toggle{appearance:none;width:100%;display:flex;align-items:center;gap:9px;padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;}',
      '.so-card-toggle:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4f7cff);outline-offset:3px;border-radius:8px;}',
      '.so-collapsible .so-card-toggle .so-group-chevron{transition:transform .24s cubic-bezier(.22,1,.36,1), color .2s ease;}',
      '.so-collapsible.is-open .so-card-toggle .so-group-chevron{transform:rotate(90deg);color:var(--dsw-alias-state-business-primary,#4f7cff);}',
      '.so-collapsible > .so-group-body{display:grid;grid-template-rows:0fr;opacity:0;overflow:hidden;transition:grid-template-rows .28s cubic-bezier(.22,1,.36,1), opacity .2s ease;}',
      '.so-collapsible.is-open > .so-group-body{grid-template-rows:1fr;opacity:1;}',
      '.so-collapsible > .so-group-body > .so-group-inner{min-height:0;overflow:hidden;padding-top:10px;}',
      '.so-card-toggle-stats{font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;text-align:right;}',
      '.so-int-data{flex-basis:100%;font-size:10px;line-height:1.5;color:var(--dsw-alias-label-secondary);padding-left:16px;white-space:pre-line;min-width:0;max-width:100%;box-sizing:border-box;}',
      '.so-int-cap{font-size:9px;padding:1px 6px;border-radius:999px;border:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 70%, transparent);color:var(--dsw-alias-label-tertiary);white-space:nowrap;}',
      '.so-release-list{display:flex;flex-direction:column;gap:8px;max-height:240px;overflow-y:auto;padding-right:2px;}',
      '.so-release{border:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 65%, transparent);border-radius:11px;padding:9px 11px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 42%, transparent);}',
      '.so-release.has-risk{border-color:color-mix(in srgb, #ef4444 45%, var(--dsw-alias-border-default));}',
      '.so-release-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11px;}',
      '.so-release-tag{font-weight:650;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;}',
      '.so-release-date{font-size:10px;color:var(--dsw-alias-label-tertiary);}',
      '.so-release-latest{font-size:9px;padding:1px 6px;border-radius:999px;border:1px solid color-mix(in srgb, #22d3ee 42%, var(--dsw-alias-border-default));color:color-mix(in srgb, #67e8f9 72%, var(--dsw-alias-label-primary));}',
      '.so-release-risk{font-size:9px;padding:1px 6px;border-radius:999px;border:1px solid color-mix(in srgb, #ef4444 50%, var(--dsw-alias-border-default));background:color-mix(in srgb, #ef4444 14%, transparent);color:color-mix(in srgb, #fca5a5 78%, var(--dsw-alias-label-primary));}',
      '.so-release-bullets{margin:6px 0 0;padding-left:16px;font-size:11px;line-height:1.55;color:var(--dsw-alias-label-secondary);}',
      '.so-release-bullets li.risk{color:#fca5a5;}',
      '.so-release-meta{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:9px;}',
      '.so-btn-mini{padding:2px 8px;font-size:10px;border-radius:999px;}',
      '.so-dot{width:8px;height:8px;border-radius:50%;flex:none;background:#64748b;box-shadow:0 0 0 3px color-mix(in srgb, #64748b 18%, transparent);}',
      '.so-dot.ok{background:#22c55e;box-shadow:0 0 0 3px color-mix(in srgb, #22c55e 20%, transparent);}.so-dot.warn{background:#f59e0b;box-shadow:0 0 0 3px color-mix(in srgb, #f59e0b 20%, transparent);}',
      '.so-int-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;}',
      '.so-int-meta{font-size:10px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;}',
      '.so-int-state{font-size:10px;padding:1px 6px;border-radius:999px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-1) 75%, transparent);color:var(--dsw-alias-label-secondary);}',
      '.so-empty{font-size:12px;color:var(--dsw-alias-label-tertiary);padding:8px 0;}',
      '.so-finding{border:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 75%, transparent);border-radius:999px;padding:8px 12px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 42%, transparent);transition:border-radius .2s ease, background .2s ease;}',
      '.so-finding.is-open{border-radius:14px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 55%, transparent);}',
      '.so-finding + .so-finding{margin-top:8px;}',
      '.so-finding-toggle{appearance:none;width:100%;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;}',
      '.so-finding-toggle:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4f7cff);outline-offset:3px;border-radius:8px;}',
      '.so-finding-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;}',
      '.so-finding-name{font-size:12px;font-weight:600;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;}',
      '.so-finding-ver{font-size:10px;color:var(--dsw-alias-label-tertiary);}',
      '.so-chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:7px;}',
      '.so-finding-toggle .so-chips{margin-top:0;flex:1 1 auto;}',
      '.so-finding-chevron{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;flex:none;color:var(--dsw-alias-label-secondary);background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 48%, transparent);transition:transform .24s cubic-bezier(.22,1,.36,1), color .2s ease;}',
      '.so-finding.is-open .so-finding-chevron{transform:rotate(90deg);color:var(--dsw-alias-state-business-primary,#4f7cff);}',
      '.so-finding-body{display:grid;grid-template-rows:0fr;opacity:0;overflow:hidden;transition:grid-template-rows .26s cubic-bezier(.22,1,.36,1), opacity .2s ease;}',
      '.so-finding.is-open .so-finding-body{grid-template-rows:1fr;opacity:1;}',
      '.so-finding-inner{min-height:0;overflow:hidden;}',
      '.so-chip{font-size:10px;padding:2px 7px;border-radius:999px;border:1px solid color-mix(in srgb, #f59e0b 32%, var(--dsw-alias-border-default));background:color-mix(in srgb, #f59e0b 10%, transparent);color:color-mix(in srgb, #fde68a 60%, var(--dsw-alias-label-primary));}',
      '.so-chip.high{border-color:color-mix(in srgb, #ef4444 50%, var(--dsw-alias-border-default));background:color-mix(in srgb, #ef4444 14%, transparent);color:color-mix(in srgb, #fca5a5 78%, var(--dsw-alias-label-primary));}',
      '.so-chip.blue{border-color:color-mix(in srgb, #3b82f6 50%, var(--dsw-alias-border-default));background:color-mix(in srgb, #3b82f6 14%, transparent);color:color-mix(in srgb, #93c5fd 78%, var(--dsw-alias-label-primary));}',
      '.so-chip.purple{border-color:color-mix(in srgb, #8b5cf6 50%, var(--dsw-alias-border-default));background:color-mix(in srgb, #8b5cf6 14%, transparent);color:color-mix(in srgb, #d8b4fe 78%, var(--dsw-alias-label-primary));}',
      '.so-chip.yellow{border-color:color-mix(in srgb, #f59e0b 50%, var(--dsw-alias-border-default));background:color-mix(in srgb, #f59e0b 14%, transparent);color:color-mix(in srgb, #fde68a 78%, var(--dsw-alias-label-primary));}',
      '.so-chip.red{border-color:color-mix(in srgb, #ef4444 50%, var(--dsw-alias-border-default));background:color-mix(in srgb, #ef4444 14%, transparent);color:color-mix(in srgb, #fca5a5 78%, var(--dsw-alias-label-primary));}',
      '.so-files{margin-top:6px;font-size:10px;line-height:1.5;color:var(--dsw-alias-label-tertiary);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-word;}',
      '.so-errors{margin:6px 0 0;padding-left:16px;font-size:11px;color:#fca5a5;}',
      '.so-side{display:flex;flex-direction:column;gap:12px;min-width:0;min-height:0;max-height:480px;overflow-y:auto;padding-right:2px;}',
      '.so-inv-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(380px,1fr));gap:7px;}',
      '.so-groups{display:flex;flex-direction:column;gap:8px;}',
      '.so-group{border:0;border-radius:0;background:transparent;overflow:visible;}',
      '.so-group-toggle{appearance:none;width:100%;display:flex;align-items:center;gap:9px;padding:9px 14px;border:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 40%, transparent);border-radius:999px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-2,#151923) 58%, transparent);color:var(--dsw-alias-label-primary);font:inherit;cursor:pointer;text-align:left;transition:background .2s ease, border-color .2s ease, box-shadow .2s ease;}',
      '.so-group-toggle:hover{background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 64%, transparent);border-color:color-mix(in srgb, var(--dsw-alias-state-business-primary,#4f7cff) 30%, var(--dsw-alias-border-default,#30384b));}',
      '.so-group.is-open .so-group-toggle{background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 46%, transparent);border-color:color-mix(in srgb, var(--dsw-alias-state-business-primary,#4f7cff) 24%, var(--dsw-alias-border-default,#30384b));}',
      '.so-group-toggle:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4f7cff);outline-offset:2px;}',
      '.so-group-chevron{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;flex:none;color:var(--dsw-alias-label-secondary);background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 48%, transparent);transition:transform .24s cubic-bezier(.22,1,.36,1), color .2s ease, background .2s ease;}',
      '.so-group.is-open .so-group-chevron{transform:rotate(90deg);color:var(--dsw-alias-state-business-primary,#4f7cff);}',
      '.so-group-title{flex:1;min-width:0;font-size:13px;font-weight:620;letter-spacing:.01em;line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.so-group-count{flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 44%, transparent);padding:2px 8px;border-radius:999px;}',
      '.so-group-body{display:grid;grid-template-rows:0fr;opacity:0;overflow:hidden;transition:grid-template-rows .28s cubic-bezier(.22,1,.36,1), opacity .2s ease;}',
      '.so-group.is-open .so-group-body{grid-template-rows:1fr;opacity:1;}',
      '.so-group-inner{min-height:0;overflow:hidden;}',
      '.so-group-pad{padding:8px 4px 2px;}',
      '.so-inv-row{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border-radius:10px;border:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 62%, transparent);background:linear-gradient(150deg, color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 55%, transparent), color-mix(in srgb, var(--dsw-alias-bg-layer-1) 70%, transparent));min-width:0;}',
      '.so-inv-main{flex:1;min-width:0;}',
      '.so-inv-name{font-size:11px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.so-inv-meta{font-size:10px;color:var(--dsw-alias-label-tertiary);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.so-inv-item{flex-direction:column;align-items:stretch;flex-wrap:nowrap;gap:5px;min-width:0;max-width:100%;box-sizing:border-box;}',
      '.so-inv-item > .so-int-data{flex:0 0 auto;width:100%;max-width:100%;min-width:0;box-sizing:border-box;display:block;}',
      '.so-inv-head{display:flex;align-items:center;gap:8px;min-width:0;}',
      '.so-inv-details{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;padding-left:16px;min-width:0;}',
      '.so-inv-badges{display:flex;flex-wrap:wrap;gap:4px;justify-content:flex-start;}',
      '.so-badge{font-size:9px;line-height:1.4;padding:1px 5px;border-radius:999px;border:1px solid var(--dsw-alias-border-default,#30384b);color:var(--dsw-alias-label-secondary);background:color-mix(in srgb, var(--dsw-alias-bg-layer-1) 70%, transparent);white-space:nowrap;}',
      '.so-badge-on{border-color:color-mix(in srgb,#22c55e 40%, var(--dsw-alias-border-default));color:color-mix(in srgb,#86efac 70%, var(--dsw-alias-label-primary));}',
      '.so-badge-upd{border-color:color-mix(in srgb,#22d3ee 42%, var(--dsw-alias-border-default));color:color-mix(in srgb,#67e8f9 68%, var(--dsw-alias-label-primary));}',
      '.so-badge-find{border-color:color-mix(in srgb,#f59e0b 42%, var(--dsw-alias-border-default));color:color-mix(in srgb,#fde68a 68%, var(--dsw-alias-label-primary));}',
      '.so-int-state.on{border:1px solid color-mix(in srgb,#22c55e 40%, var(--dsw-alias-border-default));color:color-mix(in srgb,#86efac 72%, var(--dsw-alias-label-primary));}',
      '.so-int-state.upd{border:1px solid color-mix(in srgb,#22d3ee 42%, var(--dsw-alias-border-default));color:color-mix(in srgb,#67e8f9 72%, var(--dsw-alias-label-primary));}',
      '.so-int-state.find{border:1px solid color-mix(in srgb,#f59e0b 42%, var(--dsw-alias-border-default));color:color-mix(in srgb,#fde68a 72%, var(--dsw-alias-label-primary));}',
      '.so-int-state.err{border:1px solid color-mix(in srgb,#ef4444 45%, var(--dsw-alias-border-default));color:color-mix(in srgb,#fca5a5 78%, var(--dsw-alias-label-primary));}',
      '.so-int-state.exempt{border:1px solid color-mix(in srgb,#8b5cf6 55%, var(--dsw-alias-border-default));background:color-mix(in srgb,#8b5cf6 16%, transparent);color:color-mix(in srgb,#d8b4fe 82%, var(--dsw-alias-label-primary));}',
      '.so-btn-exempt{border-color:color-mix(in srgb,#8b5cf6 55%, var(--dsw-alias-border-default));color:color-mix(in srgb,#d8b4fe 82%, var(--dsw-alias-label-primary));}',
      '.so-int-state.privacy{border:1px solid #ef4444;background:color-mix(in srgb,#ef4444 26%, transparent);color:#fecaca;font-weight:700;}',
      '.so-int.so-privacy{border:1px solid #ef4444;background:color-mix(in srgb,#ef4444 14%, var(--dsw-alias-bg-layer-3,#1d2330));box-shadow:0 0 0 1px color-mix(in srgb,#ef4444 38%, transparent),0 0 14px color-mix(in srgb,#ef4444 20%, transparent);}',
      '.so-int.so-privacy .so-int-name{color:#fca5a5;font-weight:700;}',
      '.so-int.so-privacy .so-dot.err{background:#ff3b3b;box-shadow:0 0 0 4px color-mix(in srgb,#ff3b3b 28%, transparent),0 0 8px color-mix(in srgb,#ff3b3b 55%, transparent);}',
      '.so-privacy-matches{flex-basis:100%;display:flex;flex-direction:column;gap:4px;padding-left:16px;}',
      '.so-privacy-match{display:flex;align-items:center;gap:7px;flex-wrap:wrap;font-size:10px;color:#fecaca;}',
      '.so-int-state.privacy-test{border:1px solid #38bdf8;background:color-mix(in srgb,#38bdf8 18%, transparent);color:#bae6fd;font-weight:700;}',
      '.so-int.so-privacy-test{border:1px solid #38bdf8;background:color-mix(in srgb,#38bdf8 8%, var(--dsw-alias-bg-layer-3,#1d2330));}',
      '.so-int.so-privacy-test .so-privacy-match{color:#bae6fd;}',
      '.so-int-state.privacy-review{border:1px solid #f59e0b;background:color-mix(in srgb,#f59e0b 18%, transparent);color:#fde68a;font-weight:700;}',
      '.so-int.so-privacy-review{border:1px solid #f59e0b;background:color-mix(in srgb,#f59e0b 10%, var(--dsw-alias-bg-layer-3,#1d2330));}',
      '.so-int.so-privacy-review .so-privacy-match{color:#fde68a;}',
      '.so-inv-item.so-has-privacy{border-color:#ef4444;background:color-mix(in srgb,#ef4444 10%, var(--dsw-alias-bg-layer-3,#1d2330));}',
      '.so-int-capsule{flex-direction:column;align-items:stretch;gap:0;padding:0;overflow:hidden;}',
      '.so-int-capsule-head{appearance:none;width:100%;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 9px;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;}',
      '.so-int-capsule-head:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4f7cff);outline-offset:-2px;border-radius:8px;}',
      '.so-int-capsule-head .so-group-chevron{transition:transform .24s cubic-bezier(.22,1,.36,1), color .2s ease;}',
      '.so-int-capsule.is-open .so-int-capsule-head .so-group-chevron{transform:rotate(90deg);color:var(--dsw-alias-state-business-primary,#4f7cff);}',
      '.so-int-capsule-body{display:grid;grid-template-rows:0fr;opacity:0;overflow:hidden;transition:grid-template-rows .26s cubic-bezier(.22,1,.36,1), opacity .2s ease;}',
      '.so-int-capsule.is-open .so-int-capsule-body{grid-template-rows:1fr;opacity:1;}',
      '.so-int-capsule-inner{min-height:0;overflow:hidden;padding:0 9px 8px 35px;display:flex;flex-direction:column;gap:4px;}',
      '.so-int-capsule-inner .so-int-desc,.so-int-capsule-inner .so-int-data{padding-left:0;}',
      '.so-match-head{margin-top:8px;font-size:10px;color:var(--dsw-alias-label-secondary);}',
      '.so-matches{margin-top:5px;display:flex;flex-direction:column;gap:4px;}',
      '.so-match{display:flex;align-items:center;gap:7px;flex-wrap:wrap;font-size:10px;padding:4px 7px;border-radius:7px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-1) 60%, transparent);}',
      '.so-match-loc{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--dsw-alias-label-secondary);word-break:break-all;}',
      '.so-match-code{flex:1 1 100%;min-width:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:9px;color:var(--dsw-alias-label-tertiary);white-space:pre-wrap;word-break:break-word;}',
      '.so-dot.err{background:#ef4444;box-shadow:0 0 0 3px color-mix(in srgb, #ef4444 20%, transparent);}',
      '.so-legend{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:0 2px 9px;font-size:10px;color:var(--dsw-alias-label-tertiary);}',
      '.so-legend-item{display:inline-flex;align-items:center;gap:5px;white-space:nowrap;}',
      '.so-legend .so-dot{width:7px;height:7px;box-shadow:none;}',
      '.so-group-toggle .so-group-count{max-width:70%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.so-footer{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:10px;color:var(--dsw-alias-label-tertiary);padding:2px 2px 0;}',
      '.so-ack{font-size:10px;line-height:1.6;color:var(--dsw-alias-label-tertiary);padding:8px 2px 0;border-top:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 45%, transparent);}',
      '.so-spin{display:inline-block;width:11px;height:11px;border-radius:50%;border:2px solid color-mix(in srgb, currentColor 25%, transparent);border-top-color:currentColor;animation:so-spin .8s linear infinite;}',
      '@keyframes so-spin{to{transform:rotate(360deg)}}',
      '@keyframes so-pulse{0%,100%{opacity:.45}50%{opacity:1}}',
      '@container (max-width:760px){.so-grid{grid-template-columns:repeat(2,minmax(0,1fr));}.so-main{grid-template-columns:1fr;}}',
      '@media (max-width:640px){.so-hero{align-items:flex-start;flex-direction:column;}.so-grid{grid-template-columns:1fr;}.so-actions{justify-content:flex-start;}}',
      '.so-update-dialog{display:flex;justify-content:center;}',
      '.so-update-dialog-card{width:min(560px,100%);max-height:70vh;overflow:auto;display:flex;flex-direction:column;gap:10px;padding:16px;border-radius:12px;border:1px solid var(--dsw-alias-border-default,#30384b);background:var(--dsw-alias-bg-layer-1,#151923);color:var(--dsw-alias-label-primary);box-shadow:0 10px 30px color-mix(in srgb, #000 28%, transparent);}',
      '.so-update-dialog-head{display:flex;align-items:center;justify-content:space-between;gap:10px;}',
      '.so-update-list{display:flex;flex-direction:column;gap:6px;}',
      '.so-update-item{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 9px;border-radius:8px;border:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 55%, transparent);cursor:pointer;}',
      '.so-update-main{display:flex;align-items:center;gap:8px;flex:1;min-width:0;flex-wrap:wrap;}',
      '.so-update-detail{flex:1 1 100%;font-size:10px;line-height:1.5;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere;}',
      '.so-update-results{display:flex;flex-direction:column;gap:4px;margin:4px 0;font-size:10px;line-height:1.5;}',
      '.so-update-result{padding:6px 8px;border-radius:6px;border:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 55%, transparent);background:color-mix(in srgb, var(--dsw-alias-bg-layer-2,#151923) 55%, transparent);}',
      '.so-update-result.ok{border-color:color-mix(in srgb, #22c55e 45%, transparent);}',
      '.so-update-result.err{border-color:color-mix(in srgb, #f59e0b 55%, transparent);background:color-mix(in srgb, #f59e0b 10%, transparent);}',
      '.so-update-item input{accent-color:var(--dsw-alias-state-success-primary,#22c55e);}',
      '.so-update-item .so-int-name{flex:1;min-width:0;overflow-wrap:anywhere;}',
      '.so-update-mechanism{margin:4px 0;padding:9px 11px;border-radius:8px;border:1px solid color-mix(in srgb, #f59e0b 55%, transparent);background:color-mix(in srgb, #f59e0b 12%, transparent);font-size:11px;line-height:1.6;}',
      '.so-update-dialog-body{display:flex;flex-direction:column;gap:10px;}',
      '.so-update-dialog-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:4px;}',
      officerShell.css,
    ].join('\n');
    if (typeof document !== 'undefined') {
      let tag = document.querySelector('style[data-plugin-css="@dinwlooc/dsh-security-officer/panel"]');
      if (tag === null) {
        tag = document.createElement('style');
        tag.dataset.plugin = '@dinwlooc/dsh-security-officer';
        tag.dataset.pluginCss = '@dinwlooc/dsh-security-officer/panel';
        document.head.appendChild(tag);
      }
      if (tag.textContent !== css) tag.textContent = css;
    }

    const NS = 'security-officer';
    const zh = {
      'view.label': '安全官',
      'panel.kicker': 'SECURITY OFFICER · 全生态态势',
      'panel.title': '插件安全官',
      'panel.sub': '插件生态、供应链、能力面与运行状态总览。',
      'action.refresh': '刷新',
      'action.scan': '扫描更新',
      'action.update': '更新',
      'action.full': '全面插件更新',
      'action.backfill': '补全安全信息',
      'backfill.notice': '已生成 {count} 条 /score 命令（共 {total} 个缺口目标）。',
      'backfill.commandsHint': '请在命令通道中逐条运行（面板不会直接调用插件工具）：',
      'backfill.sent': '已通过宿主命令通道提交：{command}（后台评分已启动）',
      'action.working': '正在执行…',
      'status.loading': '正在读取宿主插件生态…',
      'status.error': '读取失败：{message}',
      'status.refreshing': '正在刷新…',
      'status.versionScan': '正在后台检查更新版本…',
      'stat.findings': '能力命中插件',
      'stat.affected': '已扫描插件',
      'stat.scanned': '已扫描文件',
      'stat.bundles': '宿主组合包',
      'stat.errors': '宿主异常',
      'pulse.title': '生态脉冲',
      'pulse.sub': '低风险与高风险读数及能力审计类别分布',
      'pulse.scope.total': '总能力审计',
      'pulse.scope.external': '仅外部',
      'pulse.scope.local': '仅本地',
      'pulse.score': '风险分',
      'pulse.lowRisk': '低风险',
      'pulse.highRisk': '高风险',
      'pulse.caption': '风险分按所选范围统计能力审计发现：低风险分累加低风险类别权重（默认 1），高风险分累加高风险类别权重（shell 6、eval 8、其余高风险 4、中风险 2）再加宿主异常数乘 8（仅本地范围不含宿主异常）；总能力审计为外部与本地之和。',
      'pulse.networkBreakdown': '网络出口：本地 {local} · 内网 {intranet} · 常用 {common} · 更新源 {update} · 远程 {remote} · 未知 {unknown}',
      'pulse.clean': '干净',
      'pulse.risk': '需复核',
      'pulse.network': '网络出口',
      'pulse.shell': '子进程/Shell',
      'pulse.fs': '文件系统',
      'pulse.env': '环境变量',
      'pulse.eval': '动态求值',
      'pulse.admission': '准入与权限',
      'pulse.release': '发布元数据',
      'pulse.adaptation': 'DSH 适配',
      'pulse.license': '开源协议',
      'pulse.sentinel': '其他哨兵发现',
      'pulse.local': '本地检查',
      'pulse.local-test': '测试子串',
      'pulse.local-secret': '本地凭据式字符串',
      'localCheck.title': '本地插件检查',
      'localCheck.sub': '本地插件的独立加强检测：发布与适配开发者建议、测试子串与凭据式字符串（蓝/紫）。',
      'localCheck.empty': '本地插件暂无检查建议。',
      'localCheck.stats': '共 {findings} 项本地检查建议',
      'pulse.credentials': '凭据/Token',
      'pulse.session': '会话读取',
      'pulse.process': '进程控制',
      'pulse.ui': '页面 DOM',
      'integrations.title': '安全官联动矩阵',
      'integrations.sub': '受观测安全插件的安装、启用与薄适配兼容状态。',
      'integrations.none': '未配置受观测的安全插件',
      'integrations.installed': '运行中',
      'integrations.disabled': '已安装未启用',
      'integrations.missing': '未安装',
      'integrations.capability.quality': '质量评分',
      'integrations.capability.trust': '插件信任',
      'integrations.capability.ledger': '审计记录',
      'integrations.capability.defend': '注入与密钥防御',
      'integrations.capability.airlock': '安装门禁',
      'integrations.capability.open-source': '开源发布哨兵',
      'integrations.capability.updater': '插件更新器',
      'integrations.compat.compatible': '兼容',
      'integrations.compat.mismatch': '接口不匹配',
      'integrations.compat.pending': '待就绪',
      'integrations.compat.unhealthy': '运行异常',
      'integrations.compat.unverified': '待核验',
'integrations.compat.disabled': '未启用',
'integrations.compat.missing': '未安装',
 'integrations.compat.incompatible-version': '版本不兼容',
      'integrations.probe.service': '服务 {name}',
      'integrations.suggested.title': '建议安装',
      'integrations.suggested.sub': '功能独立、安全官暂无联动机制，仅建议按需安装。',
      'integrations.role.quality': '功能：按五维对单个插件评分并生成报告、徽章与排行榜。\n联动：安全官读取其 score 存储域中的评分记录，并统一展示最新目标、总分与等级。',
      'integrations.role.trust': '功能：对比插件声明能力与静态扫描到的能力面，版本绑定审阅、新装高危隔离与可选敏感调用审计。\n联动：安全官探测 pluginTrust 服务并读取其持久化信任报告，在对应插件清单行展示风险等级与审阅状态，并在联动节点汇总高危、未声明与待审阅数量。',
      'integrations.role.ledger': '功能：记录插件实际操作，提供篡改可验证审计账本与右下角可呼出面板。',
      'integrations.role.defend': '功能：运行时检测并处置提示注入、越狱与密钥泄漏，注册 defend_report 工具与 /defend 命令。',
      'integrations.role.airlock': '功能：安装前扫描、门禁、安全评分与插件页标记；需外部扫描器才能完整生效。\n联动：安全官探测 airlock 服务并读取最近报告，统一展示扫描器就绪/缺失清单与最近扫描结果。',
      'integrations.role.open-source': '功能：判定本地插件仓库类型、逐插件解析开源协议，并执行发布检查、DSH 适配解析与静态安全规则。\n联动：安全官通过 openSourceSentinel 服务或缓存读取仓库、协议、发布与静态发现摘要，并在模型空闲时按 TTL 请求哨兵刷新已安装插件报告。',
      'integrations.role.updater': '功能：检查并自动安装 DSH 插件更新，支持版本切换、回滚、备份快照与一键兼容修复。\n联动：安全官单向只读其落盘状态（settings/lastrun/history/failures），在联动矩阵与更新代理卡片展示自动任务计划与更新记录；更新后未激活且归因于更新引入的问题会进入待确认决策，可一键回退到上一版本。',
      'integrations.role.unadapted': '功能：未登记适配描述。',
      'integrations.capability.patch': '本地补丁',
      'integrations.maturity.experimental': '实验性联动',
      'integrations.maturity.deprecated': '已弃用联动',
      'integrations.origin.patch': '本地补丁',
      'integrations.data.patchLocal': '本地补丁',
      'integrations.data.patchStatus': '补丁状态：{status}',
      'integrations.data.patchSummary': '补丁摘要：{summary}',
      'integrations.data.patchMetric': '{label}：{value}',
      'integrations.data.patchAction': '手动动作：{label} · {detail}',
      'integrations.data.defend': '联动数据：规则包 {version} · 外部扫描器 {count} 个',
      'integrations.data.airlockScanners': '联动数据：扫描器就绪 {ready}/{total}；缺失：{missing}',
      'integrations.data.none': '无',
      'integrations.data.airlockLatest': '最近扫描：{package}@{version} · 分数 {score} · 等级 {level}',
      'integrations.data.airlockNoReport': '联动数据：尚无 Airlock 扫描报告。',
      'integrations.data.airlockPlan': '构建方案：在 Airlock 设置页安装缺失扫描器，或在配置中提供可执行文件路径/添加自定义 SARIF 扫描器。',
      'integrations.data.scoreNone': '联动数据：score 存储域暂无评分记录。',
      'integrations.data.score': '联动数据：评分记录 {count} 条 · 最新 {target} · {total} 分 · 等级 {grade}',
      'integrations.data.trust': '联动数据：插件 {total} 个 · 高危 {high} · 未声明 {undeclared} · 待审阅 {pending} · 契约问题 {contract} · 敏感审计 {audit}',
      'integrations.data.trustNone': '联动数据：信任报告尚未生成（打开“设置 → 插件信任”刷新后生成）。',
      'integrations.data.trustAuditOn': '开启',
      'integrations.data.trustAuditOff': '关闭',
      'integrations.data.sentinel': '联动数据：仓库 {repositories} 个 · 插件 {plugins} 个 · 就绪 {ready} · 错误 {errors} · 告警 {warnings} · 发现 {findings} 条',
      'integrations.data.sentinelNone': '联动数据：暂无开源哨兵缓存或服务数据。',
      'integrations.data.sentinelModeLocal': '发布检查范围：仅本地插件（开发者建议，蓝/紫）',
      'integrations.data.sentinelModeEcosystem': '发布检查范围：全生态扫描（用户警告，黄/红）',
      'integrations.data.updaterSummary': '联动数据：自动任务 {autoTasks} 个 · 更新记录 {records} 条 · 失败抑制 {failures} 条',
      'integrations.data.updaterSchedule': '调度：{schedule} · 上次运行：{last}',
      'integrations.data.updaterNone': '联动数据：未检测到 dsh-aupdate 的落盘状态文件。',
      'inventory.trust.badge': '信任 {risk}',
      'inventory.trust.risk.high': '高危',
      'inventory.trust.risk.medium': '中危',
      'inventory.trust.risk.low': '低危',
      'inventory.trust.risk.none': '无风险',
      'inventory.trust.risk.unknown': '未知',
      'inventory.trust.reviewed': '已审阅',
      'inventory.trust.pending': '待审阅',
      'inventory.trust.stale': '审阅已过期',
      'integrations.data.scoreCli': '修复提醒：评分依赖的 CLI 缺失或不可用（{tools}）。请安装 GitHub CLI 并登录（gh auth login），确认 npm 原生命令可用，然后重新评分。',
      'integrations.data.scoreCliAuth': '修复提醒：GitHub CLI 未登录或登录已失效，请运行 gh auth login 后重新评分。',
      'integrations.data.unavailable': '联动数据：暂无可用数据。',
      'fiveDim.cross.agree': '交叉验证一致',
      'fiveDim.cross.conflict': '交叉验证冲突',
      'fiveDim.cross.single-source': '单一来源',
      'fiveDim.cross.no-score-evidence': '评分无有效证据',
      'fiveDim.cross.no-data': '无数据',
      'fiveDim.scoreDims': '五维汇总',
      'score.dim.install': '安装',
      'score.dim.maintenance': '维护',
      'score.dim.documentation': '文档',
      'score.dim.security': '安全',
      'score.dim.compliance': '规范',
      'decisions.title': '待确认决策',
      'decisions.sub': '集中呈现安全插件要求人工确认的插件项。',
      'decisions.item': '{package}@{version} · 分数 {score} · 等级 {level}',
      'decisions.reason': '原因：{reason}',
      'decisions.disabled': '当前已停用',
      'decisions.confirm': '可在此重新扫描或确认并启用。',
      'decisions.rescan': '重新扫描',
      'decisions.approve': '确认并启用',
      'decisions.review': '标记已审阅',
      'decisions.enable': '启用插件',
      'decisions.fallback': '{provider} 联动不可用（{state}），请前往对应插件页面处理，或向插件作者提交 issue 请求更新兼容。',
      'decisions.issue': '提交 issue',
      'decisions.airlockState.missing': '未安装',
      'decisions.airlockState.disabled': '已停用',
      'decisions.airlockState.mismatch': '接口不兼容',
      'decisions.airlockState.unhealthy': '运行异常',
      'decisions.ackUpdateFailure': '确认已处理',
      'decisions.ackUpdateFailureOk': '{name} 的更新失败已确认。',
      'decisions.activationUnhealthy': '插件激活失败（运行态：{state}）',
      'decisions.activationDisabled': '操作后插件仍未启用',
      'decisions.verifyUnavailable': '无法验证插件启用结果',
      'decisions.airlockState.unverified': '兼容性未确认',
      'decisions.airlockState.pending': '等待依赖',
      'anomalies.title': '异常工况',
      'anomalies.sub': '已启用插件中 Airlock 仍提示扫描不完整或存在告警的项。',
      'anomalies.item': '{package}@{version} · 分数 {score} · 等级 {level}',
      'anomalies.reason': '原因：{reason}',
      'anomalies.enabled': '当前已启用',
      'anomalies.note': '已启用，无需决策启动；建议处理告警或在面板中重新扫描。',
      'anomalies.stats': '共 {total} 项 · 隐私告警 {privacy} 项',
      'anomalies.privacyBadge': '隐私密钥告警',
      'anomalies.privacyNote': '本地插件源码中检出硬编码密钥或隐私凭据；请移除密钥或改为运行时环境变量注入后再使用。',
      'privacy.title': '本地隐私发现',
      'privacy.sub': '本地插件源码中检出的硬编码密钥或隐私凭据，已脱敏；与 Airlock 异常工况分开呈现。',
      'privacy.stats': '共 {packages} 个插件 · {findings} 处发现',
      'privacyTest.title': '测试串检测',
      'privacyTest.sub': '已确认的测试密钥或占位值（业界测试串，或测试目录路径与同行 // privacy-test 标注同时成立），默认不计入红色告警，仅在展开后查看，内容仍脱敏。',
      'privacyTest.stats': '共 {packages} 个插件 · {findings} 处测试串',
      'privacyTest.badge': '测试串',
      'privacyTest.note': '测试目录路径本身不会豁免真实密钥；生产代码中的注释标注也不会被当作测试串。',
      'privacyReview.title': '测试目录待复核密钥',
      'privacyReview.sub': '测试目录中发现但尚未确认为测试串的疑似密钥，已脱敏；以独立复核告警呈现，不计入生产代码红色告警。',
      'privacyReview.stats': '共 {packages} 个插件 · {findings} 处待复核',
      'privacyReview.badge': '待复核',
      'privacyReview.note': '请复核该密钥；确属测试串时在该行添加 // privacy-test 标注，否则迁移为运行时环境变量注入。',
      'issues.title': '问题与诊断',
      'issues.sub': '宿主错误、集成不匹配与异常工况的统一三投影问题列表（仅展示脱敏后的用户摘要）。',
      'issues.stats': '共 {total} 项',
      'issues.item': '{severity} · {code}',
      'decisions.rescanInstalledOk': '{name} 已重新扫描。',
      'decisions.trustOk': '{name} 已确认并启用。',
      'decisions.reviewOk': '{name} 已标记为已审阅。',
      'decisions.enableOk': '{name} 已启用。',
      'decisions.actionFailed': '{name} 操作失败：{message}',
      'changelog.title': '插件更新日志',
      'changelog.sub': '本插件自身的版本变更，与 DeepSeek Harness 本体更新日志分开显示。',
      'changelog.loading': '正在读取插件更新日志…',
      'changelog.error': '插件更新日志读取失败：{message}',
      'changelog.none': '暂无插件更新日志。',
      'patches.title': '本地补丁',
      'patches.sub': '声明式本地补丁：默认禁用，启用需匹配 sha256；仅支持受限只读 JSON 源、手动命令与 https 外链。',
      'patches.channelOn': '补丁通道已开启',
      'patches.channelOff': '补丁通道已关闭',
      'patches.empty': '暂无本地补丁。',
      'patches.localBadge': '本地补丁',
      'patches.status.enabled': '已启用',
      'patches.status.disabled': '已禁用',
      'patches.status.degraded': '已启用（数据读取降级）',
      'patches.status.quarantined': '已隔离',
      'patches.status.unknown': '未知状态',
      'patches.metrics': '指标：',
      'patches.summary': '摘要：',
      'patches.source': '来源：{source}',
      'patches.sha': 'sha256：{sha}',
      'patches.manualActions': '手动动作：',
      'patches.working': '处理中…',
      'patches.actionOk': '补丁 {id} 操作已完成。',
      'patches.actionFailed': '补丁 {id} 操作失败：{message}',
      'release.title': 'DeepSeek Harness 更新日志',
      'release.sub': '跟踪 DeepSeek Harness 本体（非本插件）的版本发布说明与风险更新。',
      'release.refresh': '刷新',
      'release.current': '当前 {v}',
      'release.newest': '最新 {v}',
      'release.behind': '落后 {n} 个版本',
      'release.upToDate': '已是最新',
      'release.cached': '缓存',
      'release.riskBadge': '风险',
      'release.riskSummary': '风险更新 {n}',
      'release.riskClean': '未发现风险更新',
      'release.none': '暂无 DeepSeek Harness 更新日志数据。',
      'release.empty': '该版本没有条目。',
      'release.error': 'DeepSeek Harness 更新日志读取失败：{message}',
      'release.loading': '正在读取 DeepSeek Harness 更新日志…',
      'release.unavailable': '读取失败',
      'host.title': '宿主运行健康',
      'host.sub': '宿主插件管理器返回的组合包状态。',
      'host.bundles': '组合包 {n}',
      'host.enabled': '启用 {n}',
      'host.missing': '缺失 {n}',
      'host.errors': '异常 {n}',
      'host.noErrors': '宿主未报告组合包加载异常。',
      'host.exemptHint': '检测到 incompatible-version：可在下方“全部插件清单”中对受影响插件尝试“豁免安装”，授予精确版本豁免（需接受可能崩溃与数据丢失的风险）。',
      'runtime.title': '插件运行态健康',
      'runtime.sub': 'Cordis fiber 状态及迁移记录。',
      'runtime.healthy': '健康 {n}',
      'runtime.waiting': '等待 {n}',
      'runtime.unhealthy': '异常 {n}',
      'runtime.stopped': '已停用 {n}',
      'runtime.allHealthy': '没有等待或异常的插件 fiber。',
      'runtime.waitingItem': '等待依赖：{name}（{inject}）',
      'runtime.unhealthyItem': '异常：{name}（{detail}）',
      'runtime.none': '暂无运行态快照。',
      'runtime.captured': '快照时间 {time}',
      'inventory.title': '全部插件清单',
      'inventory.sub': '涵盖全部已安装与已加载插件。',
      'inventory.count': '共 {n} 个插件',
      'inventory.stats': '共 {total} · 已安装 {installed} · 启用 {enabled} · 可更新 {update} · 异常 {errors} · 能力命中 {findings}',
      'inventory.legend': '图例：',
      'inventory.legend.ok': '启用中',
      'inventory.legend.warn': '已安装未启用',
      'inventory.legend.err': '异常',
      'inventory.legend.off': '未安装',
      'inventory.installed': '已安装',
      'inventory.enabled': '启用',
      'inventory.official': '官方',
      'inventory.update': '可更新',
      'inventory.error': '异常',
      'inventory.finding': '能力命中',
      'inventory.privacy': '隐私告警',
      'inventory.empty': '宿主未返回插件清单',
      'inventory.group.official': '官方插件（随宿主打包）',
      'inventory.group.author': '作者：{author}',
      'inventory.group.local': '本地插件',
'inventory.unknownAuthor': '未署名作者',
 'inventory.exempted': '已豁免',
 'inventory.exemptAction': '豁免安装',
 'inventory.exemptRisk': '授予精确版本豁免：接受该插件可能崩溃或数据丢失的风险，豁免后显示紫色标识。',
 'inventory.exemptConfirm': '为 {name}@{version} 授予当前 DSH 版本的运行豁免？这表示接受该插件可能崩溃或导致数据丢失的风险。',
 'inventory.exemptDone': '{name} 已豁免，宿主已重新加载该插件。',
 'inventory.exemptFailed': '豁免 {name} 失败：{message}',
      'inventory.group.count': '{n} 项',
      'inventory.group.stats': '共 {total} · 已安装 {installed} · 启用 {enabled} · 可更新 {update} · 异常 {errors}',
      'findings.title': '安全发现',
      'findings.sub': '来自联动开源哨兵与安全插件集成的面向用户安全发现。',
      'findings.clean': '当前扫描范围未发现敏感能力触点。',
      'findings.files': '证据文件：',
      'findings.matches': '命中位置与风险类型：',
      'findings.risk.high': '高风险',
      'findings.risk.medium': '中风险',
      'findings.risk.low': '低风险',
      'findings.advice.low': '建议',
      'findings.advice.high': '必改建议',
      'findings.trustSummary': '信任补充：高危 {high} · 未声明 {undeclared} · 待审阅 {pending} · 契约问题 {contract} · 已去重同口径 {deduped} 项',
      'findings.trustDeclared': '已声明',
      'findings.trustUndeclared': '未声明',
      'findings.trustContract': '契约问题：{issues}',
      'findings.trustDeclaredOnly': '声明未观察到：{items}',
      'findings.trustState': '信任状态：{state}',
      'stat.trust': '信任高危',
      'stat.trustHint': '未声明 {undeclared} · 待审 {pending} · 契约 {contract}',
      'stat.trustUnavailable': '信任报告未生成',
      'updates.title': '最近一次更新动作',
      'updates.none': '尚未执行扫描或更新。',
      'updates.scan': '扫描更新',
      'updates.update': '应用更新',
      'updates.full': '全面插件更新',
      'updates.summary': '可更新 {available} · 已更新 {updated} · 失败 {failed}',
      'updates.error': '错误：{message}',
      'updates.dialog.title': '全面插件更新',
      'updates.dialog.sub': '请勾选要下载并安装的更新；取消勾选不会安装。只有点击确认后才会开始下载与安装所选更新。',
      'updates.dialog.empty': '当前没有可更新的兼容版本；确认后只运行统一检查。',
      'updates.dialog.loading': '正在获取可更新插件列表…',
      'updates.dialog.cancel': '取消',
      'updates.dialog.confirm': '确认更新（{count} 项）',
      'updates.dialog.confirmCheck': '确认并运行检查',
      'updates.dialog.applying': '正在下载并安装…',
      'updates.dialog.reviewHint': '以下机制会影响更新后的启用状态：',
      'updates.mechanismFallback': '该联动插件会拦截更新后的插件，需完成它的审阅请求后才会真正启用。',
      'updates.meta.defaultRegistry': '默认 registry',
      'updates.meta.registry': '来源 registry：{registry}',
      'updates.meta.gitSpec': 'Git spec：{spec}',
      'updates.meta.candidates': '候选 {count} 个：{versions}',
      'updates.meta.omitted': '另有 {count} 个候选未列出',
      'updates.meta.attempts': '查询记录 {count} 条',
      'updates.result.updated': '{name}：{from} → {to}（{application}）',
      'updates.result.failed': '{name}：{from} → {to} 失败（阶段：{step}）',
      'updates.result.failedAt': '失败阶段：{stage}',
      'updates.result.error': '错误：{error}',
      'updates.result.pendingBuilds': '待批准构建脚本：{names}',
      'updates.result.approvedBuilds': '已批准构建脚本：{names}',
      'updates.result.restore': '回滚恢复：{application}',
      'updates.result.rolledBack': '已自动回退到 {from}',
      'recovery.title': '更新后保底恢复',
      'recovery.decisionBadge': '更新后未激活',
      'recovery.pending': '{name} {from} → {to} 更新后未激活，正在自动回退',
      'recovery.decision': '更新引入未激活：{name} {from} → {to}',
      'recovery.approve': '回退到 {from}',
      'recovery.dismiss': '忽略',
      'recovery.recovered': '已自动回退 {name} {to} → {from}，恢复可用',
      'recovery.failed': '自动回退未完成：{name} {to}',
      'recovery.retry': '重试回退',
      'config.title': '配置',
      'config.sub': '本插件配置键与当前生效值；修改后立即生效并写回插件配置。',
      'updates.dialog.cachedHint': '先显示缓存扫描结果，后台正在重新扫描；可直接勾选并按缓存确认。',
      'updateAgents.title': '更新代理',
      'updateAgents.sub': '当前更新代理可切换；展示聚合去重后的更新项与各代理的自动任务信息。只显示，不干预第三方更新器。',
      'updateAgents.current': '当前',
      'updateAgents.available': '可用',
      'updateAgents.unavailable': '未检测到',
      'updateAgents.pending': '扫描中',
      'updateAgents.switch': '设为当前',
      'updateAgents.experimental': '实验性联动',
      'updateAgents.items': '更新项',
      'updateAgents.itemsNone': '当前没有可显示的更新项。',
      'updateAgents.sources': '来源：{agents}',
      'updateAgents.tasks': '自动任务',
      'updateAgents.taskEnabled': '已启用',
      'updateAgents.taskDisabled': '已停用',
      'updateAgents.taskSchedule': '调度：{schedule}',
      'updateAgents.taskNext': '下次运行（估计）：{time}',
      'updateAgents.taskLast': '上次运行：{time}',
      'updateAgents.taskResult': '上次结果：{status}（检查 {checked} 个，更新 {installed} 个）',
      'updateAgents.taskExclude': '不更新的包：{list}',
      'updateAgents.records': '更新记录',
      'updateAgents.failures': '失败抑制',
      'updateAgents.noticeSelect': '已切换更新代理：{agent}',
      'updateAgents.noticeSelectFailed': '切换失败：{message}',
      'footer.updated': '数据时间 {time}',
      'footer.mode': '能力面 · 供应链 · 运行状态',
      'footer.ack': '鸣谢：dsh-xray 0.11.0 [运行态健康思路来源] · dsh-context [前端侧边栏/主面板样式与布局参考]',
    };
    const en = {
      'view.label': 'Security Officer',
      'panel.kicker': 'SECURITY OFFICER · ECOSYSTEM PULSE',
      'panel.title': 'Plugin Security Officer',
      'panel.sub': 'Overview of the plugin ecosystem, supply chain, capability surface and runtime state.',
      'action.refresh': 'Refresh',
      'action.scan': 'Scan updates',
      'action.backfill': 'Backfill security info',
      'backfill.notice': 'Generated {count} /score command(s) for {total} gap target(s).',
      'backfill.commandsHint': 'Run them in the command channel (the panel never invokes plugin tools directly):',
      'backfill.sent': 'Submitted through the host command channel: {command} (background scoring started)',
      'action.update': 'Update',
      'action.full': 'Update plugins',
      'action.working': 'Working…',
      'status.loading': 'Reading host plugin ecosystem…',
      'status.error': 'Load failed: {message}',
      'status.refreshing': 'Refreshing…',
      'status.versionScan': 'Checking published versions in the background…',
      'stat.findings': 'Plugins with findings',
      'stat.affected': 'Plugins scanned',
      'stat.scanned': 'Files scanned',
      'stat.bundles': 'Host bundles',
      'stat.errors': 'Host errors',
      'pulse.title': 'Ecosystem pulse',
      'pulse.sub': 'Low-risk and high-risk readings plus capability-audit category distribution',
      'pulse.scope.total': 'Total capability audit',
      'pulse.scope.external': 'External only',
      'pulse.scope.local': 'Local only',
      'pulse.score': 'Risk',
      'pulse.lowRisk': 'Low risk',
      'pulse.highRisk': 'High risk',
      'pulse.caption': 'Risk scores sum capability-audit findings in the selected scope: low risk adds low-risk category weights (default 1); high risk adds high-risk weights (shell 6, eval 8, other high 4, medium 2) plus host errors x 8 (excluded from local only); total capability audit is external plus local.',
      'pulse.networkBreakdown': 'Network egress: local {local} · intranet {intranet} · common {common} · update {update} · remote {remote} · unknown {unknown}',
      'pulse.clean': 'clean',
      'pulse.risk': 'review',
      'pulse.network': 'Network egress',
      'pulse.shell': 'Subprocess / shell',
      'pulse.fs': 'Filesystem',
      'pulse.env': 'Environment',
      'pulse.eval': 'Dynamic code',
      'pulse.admission': 'Admission & permissions',
      'pulse.release': 'Release metadata',
      'pulse.adaptation': 'DSH adaptation',
      'pulse.license': 'Open-source license',
      'pulse.sentinel': 'Other sentinel findings',
      'pulse.local': 'Local checks',
      'pulse.local-test': 'Test substrings',
      'pulse.local-secret': 'Local credential-like strings',
      'localCheck.title': 'Local plugin inspection',
      'localCheck.sub': 'Independent local plugin checks: release/adaptation developer advice, test substrings and credential-like strings (blue/purple).',
      'localCheck.empty': 'No local plugin advice found.',
      'localCheck.stats': '{findings} local check advice item(s)',
      'pulse.credentials': 'Credentials/tokens',
      'pulse.session': 'Session reads',
      'pulse.process': 'Process control',
      'pulse.ui': 'Page DOM',
      'integrations.title': 'Security integration matrix',
      'integrations.sub': 'Installation, enablement and thin-adapter compatibility of watched security plugins.',
      'integrations.none': 'No watched security plugins configured',
      'integrations.installed': 'running',
      'integrations.disabled': 'installed, disabled',
      'integrations.missing': 'missing',
      'integrations.capability.quality': 'Quality score',
      'integrations.capability.trust': 'Plugin trust',
      'integrations.capability.ledger': 'Audit ledger',
      'integrations.capability.defend': 'Injection & secret defense',
      'integrations.capability.airlock': 'Install gate',
      'integrations.capability.open-source': 'Open-source sentinel',
      'integrations.capability.updater': 'Plugin updater',
      'integrations.compat.compatible': 'compatible',
      'integrations.compat.mismatch': 'interface mismatch',
      'integrations.compat.pending': 'pending',
      'integrations.compat.unhealthy': 'unhealthy',
      'integrations.compat.unverified': 'unverified',
'integrations.compat.disabled': 'disabled',
'integrations.compat.missing': 'missing',
 'integrations.compat.incompatible-version': 'version incompatible',
      'integrations.probe.service': 'service {name}',
      'integrations.suggested.title': 'Suggested installs',
      'integrations.suggested.sub': 'Independent capabilities with no current security-officer linkage; suggested for installation when needed.',
      'integrations.role.quality': 'Function: five-dimension scoring for one plugin with reports, badges and leaderboards.\nLinkage: the officer reads score records from its score storage domain and shows the latest target, total and grade.',
      'integrations.role.trust': 'Function: compares declared capabilities with statically observed API surfaces, version-bound reviews, new-plugin quarantine and optional sensitive-call audit.\nLinkage: the officer probes the pluginTrust service, reads its persisted trust report, shows risk and review state on matching inventory rows, and summarizes high-risk, undeclared and pending-review counts in the integration node.',
      'integrations.role.ledger': 'Function: records actual plugin activity with a tamper-evident audit ledger and a bottom-right openable panel.',
      'integrations.role.defend': 'Function: runtime detection and handling of prompt injection, jailbreak and secret leaks; registers the defend_report tool and /defend command.',
      'integrations.role.airlock': 'Function: pre-install scanning, install gate, security scores and plugin-page badges; external scanners are required for full coverage.\nLinkage: the officer probes the airlock service and reads its latest report to show scanner readiness/missing list and the latest scan result.',
      'integrations.role.open-source': 'Function: detects local plugin repository type, resolves per-plugin licenses, and runs release, DSH adaptation and static safety checks.\nLinkage: the officer reads repository, license, release and static finding summaries from the openSourceSentinel service or cache, and asks the sentinel to refresh installed plugin reports on idle according to the TTL.',
      'integrations.role.updater': 'Function: checks and auto-installs DSH plugin updates with version switching, rollback, backup snapshots and one-click compatibility repair.\nLinkage: the officer reads its persisted state single direction (settings/lastrun/history/failures) and shows its auto-task schedule and update records in the integration matrix and update-agents card; an update-caused inactive package becomes a pending decision with one-click rollback to the previous version.',
      'integrations.role.unadapted': 'Function: no adapter description registered.',
      'integrations.capability.patch': 'Local patch',
      'integrations.maturity.experimental': 'Experimental linkage',
      'integrations.maturity.deprecated': 'Deprecated linkage',
      'integrations.origin.patch': 'Local patch',
      'integrations.data.patchLocal': 'Local patch',
      'integrations.data.patchStatus': 'Patch status: {status}',
      'integrations.data.patchSummary': 'Patch summary: {summary}',
      'integrations.data.patchMetric': '{label}: {value}',
      'integrations.data.patchAction': 'Manual action: {label} · {detail}',
      'integrations.data.defend': 'Linked data: rule pack {version} · {count} external scanner(s)',
      'integrations.data.airlockScanners': 'Linked data: scanners ready {ready}/{total}; missing: {missing}',
      'integrations.data.none': 'none',
      'integrations.data.airlockLatest': 'Latest scan: {package}@{version} · score {score} · level {level}',
      'integrations.data.airlockNoReport': 'Linked data: no Airlock scan report yet.',
      'integrations.data.airlockPlan': 'Build plan: install the missing scanners from Airlock settings, or provide executable paths / add custom SARIF scanners in configuration.',
      'integrations.data.scoreNone': 'Linked data: no score records in the score storage domain.',
      'integrations.data.score': 'Linked data: {count} score record(s) · latest {target} · {total} · grade {grade}',
      'integrations.data.trust': 'Linked data: {total} plugin(s) · high {high} · undeclared {undeclared} · pending review {pending} · contract issues {contract} · sensitive audit {audit}',
      'integrations.data.trustNone': 'Linked data: trust report not generated yet (open Settings → Plugin trust to refresh).',
      'integrations.data.trustAuditOn': 'on',
      'integrations.data.trustAuditOff': 'off',
      'integrations.data.sentinel': 'Linked data: {repositories} repository(ies) · {plugins} plugin(s) · ready {ready} · errors {errors} · warnings {warnings} · {findings} finding(s)',
      'integrations.data.sentinelNone': 'Linked data: no sentinel cache or service data available.',
      'integrations.data.sentinelModeLocal': 'Release scope: local plugins only (developer advice, blue/purple)',
      'integrations.data.sentinelModeEcosystem': 'Release scope: full ecosystem (user warnings, yellow/red)',
      'integrations.data.updaterSummary': 'Linked data: {autoTasks} auto task(s) · {records} history record(s) · {failures} failure suppression(s)',
      'integrations.data.updaterSchedule': 'Schedule: {schedule} · last run: {last}',
      'integrations.data.updaterNone': 'Linked data: dsh-aupdate persisted state files were not found.',
      'inventory.trust.badge': 'trust {risk}',
      'inventory.trust.risk.high': 'high',
      'inventory.trust.risk.medium': 'medium',
      'inventory.trust.risk.low': 'low',
      'inventory.trust.risk.none': 'none',
      'inventory.trust.risk.unknown': 'unknown',
      'inventory.trust.reviewed': 'reviewed',
      'inventory.trust.pending': 'pending review',
      'inventory.trust.stale': 'review stale',
      'integrations.data.scoreCli': 'Repair hint: scoring CLI is missing or unusable ({tools}). Install GitHub CLI and sign in (gh auth login), ensure a native npm CLI is available, then re-score.',
      'integrations.data.scoreCliAuth': 'Repair hint: GitHub CLI is not signed in or its login is invalid. Run gh auth login, then re-score.',
      'integrations.data.unavailable': 'Linked data: no available data.',
      'fiveDim.cross.agree': 'Cross-check agree',
      'fiveDim.cross.conflict': 'Cross-check conflict',
      'fiveDim.cross.single-source': 'Single source',
      'fiveDim.cross.no-score-evidence': 'Score has no evidence',
      'fiveDim.cross.no-data': 'No data',
      'fiveDim.scoreDims': 'Five-dimension summary',
      'score.dim.install': 'Install',
      'score.dim.maintenance': 'Maint.',
      'score.dim.documentation': 'Docs',
      'score.dim.security': 'Security',
      'score.dim.compliance': 'Compliance',
      'decisions.title': 'Pending decisions',
      'decisions.sub': 'Centralized list of plugin items awaiting operator confirmation from security plugins.',
      'decisions.item': '{package}@{version} · score {score} · level {level}',
      'decisions.reason': 'Reason: {reason}',
      'decisions.disabled': 'currently disabled',
      'decisions.confirm': 'Rescan or approve and enable here.',
      'decisions.rescan': 'Rescan',
      'decisions.approve': 'Approve & enable',
      'decisions.review': 'Mark reviewed',
      'decisions.enable': 'Enable plugin',
      'decisions.fallback': '{provider} linkage unavailable ({state}); handle it on the provider page or open an issue to the plugin author for a compatibility update.',
      'decisions.issue': 'Open an issue',
      'decisions.airlockState.missing': 'not installed',
      'decisions.airlockState.disabled': 'disabled',
      'decisions.airlockState.mismatch': 'interface mismatch',
      'decisions.airlockState.unhealthy': 'unhealthy',
      'decisions.ackUpdateFailure': 'Acknowledge',
      'decisions.ackUpdateFailureOk': 'Update failure for {name} acknowledged.',
      'decisions.activationUnhealthy': 'Plugin activation failed (runtime state: {state})',
      'decisions.activationDisabled': 'The plugin is still disabled after the action',
      'decisions.verifyUnavailable': 'Could not verify plugin activation',
      'decisions.airlockState.unverified': 'compatibility unverified',
      'decisions.airlockState.pending': 'waiting for dependencies',
      'anomalies.title': 'Abnormal conditions',
      'anomalies.sub': 'Enabled plugins that Airlock still flags for an incomplete scan or an alert.',
      'anomalies.item': '{package}@{version} · score {score} · level {level}',
      'anomalies.reason': 'Reason: {reason}',
      'anomalies.enabled': 'currently enabled',
      'anomalies.note': 'Already enabled, so no activation decision is needed; resolve the alert or rescan from the panel.',
      'anomalies.stats': '{total} items · {privacy} privacy alerts',
      'anomalies.privacyBadge': 'Privacy secret alert',
      'anomalies.privacyNote': 'Hardcoded keys or private credentials were found in this local plugin source; remove the secret or inject it from the runtime environment.',
      'privacy.title': 'Local privacy findings',
      'privacy.sub': 'Redacted hardcoded keys or private credentials found in local plugin sources; shown separately from Airlock anomalies.',
      'privacy.stats': '{packages} packages · {findings} findings',
      'privacyTest.title': 'Test string detection',
      'privacyTest.sub': 'Confirmed test keys or placeholders (industry test strings, or a test-directory path plus a same-line // privacy-test annotation). Excluded from red alerts by default and shown only when expanded; content stays redacted.',
      'privacyTest.stats': '{packages} packages · {findings} test strings',
      'privacyTest.badge': 'Test string',
      'privacyTest.note': 'A test-directory path alone never exempts a real secret, and a comment annotation in production code is not a test string.',
      'privacyReview.title': 'Unverified test-directory secrets',
      'privacyReview.sub': 'Secret-like values found in test directories but not confirmed as test strings; redacted and shown as an independent review alert, not a production red alert.',
      'privacyReview.stats': '{packages} packages · {findings} to review',
      'privacyReview.badge': 'Needs review',
      'privacyReview.note': 'Review the value; if it is a test string, add a // privacy-test annotation on that line, otherwise inject it from the runtime environment.',
      'issues.title': 'Issues & diagnostics',
      'issues.sub': 'Unified tri-party issues from host errors, integration mismatches, anomalies and privacy findings (redacted user summaries only).',
      'issues.stats': '{total} items',
      'issues.item': '{severity} · {code}',
      'decisions.rescanInstalledOk': '{name} rescanned.',
      'decisions.trustOk': '{name} approved and enabled.',
      'decisions.reviewOk': '{name} marked reviewed.',
      'decisions.enableOk': '{name} enabled.',
      'decisions.actionFailed': '{name} action failed: {message}',
      'changelog.title': 'Plugin changelog',
      'changelog.sub': 'This plugin\'s own release notes, shown separately from DeepSeek Harness core release notes.',
      'changelog.loading': 'Loading plugin changelog…',
      'changelog.error': 'Plugin changelog unavailable: {message}',
      'changelog.none': 'No plugin changelog entries.',
      'patches.title': 'Local patches',
      'patches.sub': 'Declarative local patches: disabled by default; enabling requires the matching sha256; only restricted read-only JSON sources, manual commands and https links are accepted.',
      'patches.channelOn': 'Patch channel enabled',
      'patches.channelOff': 'Patch channel disabled',
      'patches.empty': 'No local patches.',
      'patches.localBadge': 'Local patch',
      'patches.status.enabled': 'enabled',
      'patches.status.disabled': 'disabled',
      'patches.status.degraded': 'enabled (source degraded)',
      'patches.status.quarantined': 'quarantined',
      'patches.status.unknown': 'unknown',
      'patches.metrics': 'Metrics: ',
      'patches.summary': 'Summary: ',
      'patches.source': 'Source: {source}',
      'patches.sha': 'sha256: {sha}',
      'patches.manualActions': 'Manual actions: ',
      'patches.working': 'Working…',
      'patches.actionOk': 'Patch {id} action completed.',
      'patches.actionFailed': 'Patch {id} action failed: {message}',
      'release.title': 'DeepSeek Harness release notes',
      'release.sub': 'Tracks DeepSeek Harness core (not this plugin) release notes and risk-related updates.',
      'release.refresh': 'Refresh',
      'release.current': 'current {v}',
      'release.newest': 'latest {v}',
      'release.behind': '{n} versions behind',
      'release.upToDate': 'up to date',
      'release.cached': 'cached',
      'release.riskBadge': 'risk',
      'release.riskSummary': '{n} risk updates',
      'release.riskClean': 'No risk-related updates',
      'release.none': 'No DeepSeek Harness release notes available.',
      'release.empty': 'No entries in this release.',
      'release.error': 'DeepSeek Harness release notes unavailable: {message}',
      'release.loading': 'Loading DeepSeek Harness release notes…',
      'release.unavailable': 'unavailable',
      'host.title': 'Host runtime health',
      'host.sub': 'Bundle state reported by the host plugin manager.',
      'host.bundles': '{n} bundles',
      'host.enabled': '{n} enabled',
      'host.missing': '{n} missing',
      'host.errors': '{n} errors',
      'host.noErrors': 'The host reports no bundle load errors.',
      'host.exemptHint': 'incompatible-version detected: try Exempt install for the affected plugin in the Full plugin inventory below to grant an exact version exemption (accepting the risk of crashes and data loss).',
      'runtime.title': 'Plugin runtime health',
      'runtime.sub': 'Cordis fiber states and transition history.',
      'runtime.healthy': '{n} healthy',
      'runtime.waiting': '{n} waiting',
      'runtime.unhealthy': '{n} unhealthy',
      'runtime.stopped': '{n} stopped',
      'runtime.allHealthy': 'No waiting or unhealthy plugin fibers.',
      'runtime.waitingItem': 'Waiting: {name} ({inject})',
      'runtime.unhealthyItem': 'Unhealthy: {name} ({detail})',
      'runtime.none': 'No runtime snapshot available.',
      'runtime.captured': 'Snapshot {time}',
      'inventory.title': 'Full plugin inventory',
      'inventory.sub': 'Covers all installed and loaded plugins.',
      'inventory.count': '{n} plugins',
      'inventory.stats': '{total} total · {installed} installed · {enabled} enabled · {update} update · {errors} errors · {findings} findings',
      'inventory.legend': 'Legend:',
      'inventory.legend.ok': 'enabled',
      'inventory.legend.warn': 'installed but disabled',
      'inventory.legend.err': 'error',
      'inventory.legend.off': 'not installed',
      'inventory.installed': 'installed',
      'inventory.enabled': 'enabled',
      'inventory.official': 'official',
      'inventory.update': 'update',
      'inventory.error': 'error',
      'inventory.finding': 'findings',
      'inventory.privacy': 'privacy alert',
      'inventory.empty': 'The host returned no plugin inventory',
      'inventory.group.official': 'Official plugins (bundled with host)',
      'inventory.group.author': 'Author: {author}',
      'inventory.group.local': 'Local plugins',
'inventory.unknownAuthor': 'Unattributed author',
 'inventory.exempted': 'Exempted',
 'inventory.exemptAction': 'Exempt install',
 'inventory.exemptRisk': 'Grant an exact version exemption: accepts the risk of crashes or data loss; exempted plugins carry a purple badge.',
 'inventory.exemptConfirm': 'Grant a version exemption for {name}@{version} on the current DSH version? This accepts the risk of crashes or data loss.',
 'inventory.exemptDone': '{name} is exempted; the host reloaded the plugin.',
 'inventory.exemptFailed': 'Exempting {name} failed: {message}',
      'inventory.group.count': '{n} items',
      'inventory.group.stats': '{total} total · {installed} installed · {enabled} enabled · {update} update · {errors} errors',
      'findings.title': 'Security findings',
      'findings.sub': 'User-facing security findings from the linked open-source sentinel and security-plugin integrations.',
      'findings.clean': 'No sensitive capability touchpoints in the scanned scope.',
      'findings.files': 'Evidence files: ', 
      'findings.matches': 'Match locations and risk types:',
      'findings.risk.high': 'high risk',
      'findings.risk.medium': 'medium risk',
      'findings.risk.low': 'low risk',
      'findings.advice.low': 'advice',
      'findings.advice.high': 'required advice',
      'findings.trustSummary': 'Trust supplement: high {high} · undeclared {undeclared} · pending review {pending} · contract issues {contract} · deduplicated {deduped} same-scope item(s)',
      'findings.trustDeclared': 'declared',
      'findings.trustUndeclared': 'undeclared',
      'findings.trustContract': 'Contract issues: {issues}',
      'findings.trustDeclaredOnly': 'Declared, not observed: {items}',
      'findings.trustState': 'Trust state: {state}',
      'stat.trust': 'Trust high',
      'stat.trustHint': 'undeclared {undeclared} · pending {pending} · contract {contract}',
      'stat.trustUnavailable': 'trust report not generated',
      'updates.title': 'Latest update action',
      'updates.none': 'No scan or update has been performed.',
      'updates.scan': 'Scan updates',
      'updates.update': 'Apply updates',
      'updates.full': 'Update plugins',
      'updates.summary': '{available} available · {updated} updated · {failed} failed',
      'updates.error': 'Error: {message}',
      'updates.dialog.title': 'Update plugins',
      'updates.dialog.sub': 'Tick the updates to download and install; unticked plugins are skipped. Nothing is downloaded or installed until you confirm.',
      'updates.dialog.empty': 'No compatible updates are available; confirming only runs the unified checks.',
      'updates.dialog.loading': 'Loading updatable plugins…',
      'updates.dialog.cancel': 'Cancel',
      'updates.dialog.confirm': 'Update selected ({count})',
      'updates.dialog.confirmCheck': 'Confirm and run checks',
      'updates.dialog.applying': 'Downloading and installing…',
      'updates.dialog.reviewHint': 'These mechanisms affect whether updated plugins are enabled:',
      'updates.mechanismFallback': 'This linked plugin holds updated plugins until its review request is completed.',
      'updates.meta.defaultRegistry': 'default registry',
      'updates.meta.registry': 'registry: {registry}',
      'updates.meta.gitSpec': 'Git spec: {spec}',
      'updates.meta.candidates': '{count} candidate(s): {versions}',
      'updates.meta.omitted': '{count} more candidate(s) omitted',
      'updates.meta.attempts': '{count} lookup attempt(s)',
      'updates.result.updated': '{name}: {from} → {to} ({application})',
      'updates.result.failed': '{name}: {from} → {to} failed (step: {step})',
      'updates.result.failedAt': 'Failed at: {stage}',
      'updates.result.error': 'Error: {error}',
      'updates.result.pendingBuilds': 'Pending build scripts: {names}',
      'updates.result.approvedBuilds': 'Approved build scripts: {names}',
      'updates.result.restore': 'Restore: {application}',
      'updates.result.rolledBack': 'Automatically rolled back to {from}',
      'recovery.title': 'Fallback recovery after updates',
      'recovery.decisionBadge': 'inactive after update',
      'recovery.pending': '{name} {from} → {to} did not activate; rolling back automatically',
      'recovery.decision': 'Update left {name} {from} → {to} inactive',
      'recovery.approve': 'Roll back to {from}',
      'recovery.dismiss': 'Dismiss',
      'recovery.recovered': 'Automatically rolled back {name} {to} → {from}; usable again',
      'recovery.failed': 'Automatic rollback did not complete: {name} {to}',
      'recovery.retry': 'Retry rollback',
      'config.title': 'Configuration',
      'config.sub': 'This plugin\'s config keys and effective values; edits apply at once and persist to the plugin config.',
      'updates.dialog.cachedHint': 'Showing the cached scan first while a fresh scan runs in the background; tick and confirm from the cache right away.',
      'updateAgents.title': 'Update agents',
      'updateAgents.sub': 'Switch the current update agent; shows deduped update items and each agent\'s auto-task details. Display only, never controls a third-party updater.',
      'updateAgents.current': 'current',
      'updateAgents.available': 'available',
      'updateAgents.unavailable': 'not detected',
      'updateAgents.pending': 'scanning',
      'updateAgents.switch': 'Make current',
      'updateAgents.experimental': 'experimental linkage',
      'updateAgents.items': 'Update items',
      'updateAgents.itemsNone': 'No update items to show right now.',
      'updateAgents.sources': 'sources: {agents}',
      'updateAgents.tasks': 'Auto tasks',
      'updateAgents.taskEnabled': 'enabled',
      'updateAgents.taskDisabled': 'disabled',
      'updateAgents.taskSchedule': 'schedule: {schedule}',
      'updateAgents.taskNext': 'next run (estimate): {time}',
      'updateAgents.taskLast': 'last run: {time}',
      'updateAgents.taskResult': 'last result: {status} (checked {checked}, installed {installed})',
      'updateAgents.taskExclude': 'never-update list: {list}',
      'updateAgents.records': 'Update history',
      'updateAgents.failures': 'Failure suppression',
      'updateAgents.noticeSelect': 'Update agent switched: {agent}',
      'updateAgents.noticeSelectFailed': 'Switch failed: {message}',
      'footer.updated': 'Data time {time}',
      'footer.mode': 'Capability · supply chain · runtime',
      'footer.ack': 'Acknowledgments: dsh-xray 0.11.0 [source for runtime-health ideas] · dsh-context [reference for sidebar/main-panel frontend styles and layout]',
    };

    const CATEGORIES = [
      ['admission', 'pulse.admission', 'so-bar-shell'],
      ['release', 'pulse.release', 'so-bar-fs'],
      ['adaptation', 'pulse.adaptation', 'so-bar-env'],
      ['license', 'pulse.license', 'so-bar-eval'],
      ['local', 'pulse.local', 'so-bar-net'],
      ['local-test', 'pulse.local-test', 'so-bar-net'],
      ['local-secret', 'pulse.local-secret', 'so-bar-eval'],
      ['network', 'pulse.network', 'so-bar-net'],
      ['shell', 'pulse.shell', 'so-bar-shell'],
      ['fs', 'pulse.fs', 'so-bar-fs'],
      ['env', 'pulse.env', 'so-bar-env'],
      ['eval', 'pulse.eval', 'so-bar-eval'],
      ['credentials', 'pulse.credentials', 'so-bar-eval'],
      ['session', 'pulse.session', 'so-bar-env'],
      ['process', 'pulse.process', 'so-bar-shell'],
      ['ui', 'pulse.ui', 'so-bar-fs'],
      ['sentinel', 'pulse.sentinel', 'so-bar-net'],
    ];
    function fmt(template, values) {
      return String(template).replace(/\{(\w+)\}/g, (match, key) => (Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match));
    }
    function isSafeLocalRoute(route) {
        if (typeof route !== 'string') return false;
        if (route.length < 2 || route[0] !== '/') return false;
        if (route.startsWith('//') || route.includes('\\')) return false;
        if (route.includes('://') || /^\/[a-zA-Z][a-zA-Z0-9+.-]*:/.test(route)) return false;
        if (/[\u0000-\u001f\s]/.test(route)) return false;
        return true;
    }
    // Defense in depth: never render an unredacted secret snippet even if an old cached payload carried one.
    function redactSnippet(value, maxLength = 160) {
      let text = String(value === undefined || value === null ? '' : value);
      const patterns = [
        [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]'],
        [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]'],
        [/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED]'],
        [/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, '[REDACTED]'],
        [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[REDACTED]'],
        [/\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,}\b/g, '[REDACTED]'],
        [/\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g, '[REDACTED]'],
        [/(Authorization\s*[:=]\s*['"`]?Bearer\s+)[A-Za-z0-9._+/=-]{16,}/gi, '$1[REDACTED]'],
        [/(\b(?:api[_-]?key|secret(?:[_-]?key)?|token|password|passwd|private[_-]?key|access[_-]?key|client[_-]?secret)\b\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|`[^`\r\n]*`|[^\s,;#]+)/gi, '$1[REDACTED]'],
        [/(https?:\/\/)[^\s/@:]+:[^\s/@]+@/gi, '$1[REDACTED]@'],
      ];
      for (const [pattern, replacement] of patterns) {
        pattern.lastIndex = 0;
        text = text.replace(pattern, replacement);
      }
      if (text.length > maxLength) text = text.slice(0, Math.max(0, maxLength - 3)) + '...';
      return text;
    }
    function categoryCounts(findings) {
      const counts = {};
      for (const [id] of CATEGORIES) counts[id] = 0;
      for (const finding of findings || []) {
        for (const category of finding.categories || []) {
          const id = Object.prototype.hasOwnProperty.call(counts, category.id) ? category.id : 'sentinel';
          counts[id] += 1;
        }
      }
      return counts;
    }
    function summaryOf(data) {
      const checks = data && data.checks ? data.checks : {};
      const capabilities = checks.capabilities || {};
      const host = checks.host || {};
      const findings = Array.isArray(capabilities.findings) ? capabilities.findings : [];
      const errors = Array.isArray(host.errors) ? host.errors : [];
      const summary = capabilities.summary || { plugins: 0, scannedFiles: 0, categories: {} };
      const hostSummary = host.summary || { bundles: 0, enabled: 0, missing: 0, errors: 0 };
      const risk = checks.risk || null;
      const lowRisk = risk && risk.low && typeof risk.low.score === 'number' ? risk.low.score : 0;
      const highRisk = risk && risk.high && typeof risk.high.score === 'number' ? risk.high.score : 0;
      return { checks, capabilities, host, findings, errors, summary, hostSummary, risk, lowRisk, highRisk };
    }

    function Shield() {
      return h('svg', { className: 'so-shield', viewBox: '0 0 64 64', 'aria-hidden': 'true' },
        h('defs', null, h('linearGradient', { id: 'soShieldGrad', x1: '0', y1: '0', x2: '1', y2: '1' },
          h('stop', { offset: '0%', stopColor: '#22d3ee' }), h('stop', { offset: '100%', stopColor: '#8b5cf6' }))),
        h('path', { d: 'M32 5 55 13v18c0 14.4-9.6 24.1-23 28C18.6 55.1 9 45.4 9 31V13z', fill: 'url(#soShieldGrad)', stroke: 'color-mix(in srgb, #ffffff 34%, transparent)', strokeWidth: '1.5' }),
        h('path', { d: 'M21 32.5l7.6 7.6L43.5 24', fill: 'none', stroke: '#ffffff', strokeWidth: '3.2', strokeLinecap: 'round', strokeLinejoin: 'round' }),
      );
    }

    function Gauge({ score, label, tone = 'low' }) {
      const radius = 46;
      const circumference = 2 * Math.PI * radius;
      const offset = circumference * (1 - Math.max(0, Math.min(100, Number(score) || 0)) / 100);
      const gradientId = 'soGaugeGrad-' + tone;
      const colors = tone === 'high' ? ['#f59e0b', '#ef4444'] : ['#22c55e', '#22d3ee'];
      return h('div', { className: 'so-gauge-wrap' },
        h('svg', { className: 'so-gauge', viewBox: '0 0 126 126', role: 'img', 'aria-label': label },
          h('defs', null, h('linearGradient', { id: gradientId, x1: '0', y1: '0', x2: '1', y2: '1' },
            h('stop', { offset: '0%', stopColor: colors[0] }), h('stop', { offset: '100%', stopColor: colors[1] }))),
          h('circle', { className: 'so-gauge-track', cx: '63', cy: '63', r: radius, fill: 'none', strokeWidth: '9' }),
          h('circle', { className: 'so-gauge-arc', cx: '63', cy: '63', r: radius, fill: 'none', strokeWidth: '9', strokeLinecap: 'round', strokeDasharray: String(circumference), strokeDashoffset: String(offset), transform: 'rotate(-90 63 63)', style: { stroke: 'url(#' + gradientId + ')' } }),
        ),
        h('div', { className: 'so-gauge-center' },
          h('b', { className: 'so-gauge-num' }, String(score)),
          h('span', { className: 'so-gauge-cap' }, label),
        ),
      );
    }

    function CollapsibleGroup({ title, count, defaultOpen = false, children }) {
      const [open, setOpen] = react.useState(defaultOpen);
      return h('div', { className: 'so-group' + (open ? ' is-open' : '') },
        h('button', {
          type: 'button',
          className: 'so-group-toggle',
          'aria-expanded': open,
          onClick: () => setOpen((value) => !value),
        },
          h('span', { className: 'so-group-chevron', 'aria-hidden': 'true' },
            h('svg', { viewBox: '0 0 16 16', width: '14', height: '14' },
              h('path', { d: 'M4.5 6.25 8 9.75l3.5-3.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' }),
            ),
          ),
          h('span', { className: 'so-group-title' }, title),
          h('span', { className: 'so-group-count' }, count),
        ),
        h('div', { className: 'so-group-body', 'aria-hidden': !open },
          h('div', { className: 'so-group-inner' },
            h('div', { className: 'so-group-pad' },
              h('div', { className: 'so-list so-inv-list' }, children),
            ),
          ),
        ),
      );
    }

    function FindingCapsule({ finding, t }) {
      const [open, setOpen] = react.useState(false);
      const categories = Array.isArray(finding.categories) ? finding.categories : [];
      return h('div', { className: 'so-finding' + (open ? ' is-open' : '') },
        h('button', {
          type: 'button',
          className: 'so-finding-toggle',
          'aria-expanded': open,
          onClick: () => setOpen((value) => !value),
        },
          h('span', { className: 'so-finding-chevron', 'aria-hidden': 'true' },
            h('svg', { viewBox: '0 0 16 16', width: '14', height: '14' },
              h('path', { d: 'M4.5 6.25 8 9.75l3.5-3.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' }),
            ),
          ),
          h('span', { className: 'so-finding-name' }, finding.name),
          h('span', { className: 'so-finding-ver' }, finding.version || ''),
          h('span', { className: 'so-chips' }, categories.map((category) => {
            const label = t('pulse.' + category.id) + ' · ' + category.files.length + (category.trust ? ' · ' + (category.trust.declared ? t('findings.trustDeclared') : t('findings.trustUndeclared')) : '');
            return h('span', { className: 'so-chip' + (category.risk === 'high' ? ' high' : '') + (category.tone ? ' ' + category.tone : ''), key: category.id }, label);
          }), finding.trust ? h('span', { className: 'so-chip' + (finding.trust.risk === 'high' ? ' high' : ''), key: 'trust-risk' }, t('inventory.trust.risk.' + (finding.trust.risk || 'unknown'))) : null),
        ),
        h('div', { className: 'so-finding-body', 'aria-hidden': !open },
          h('div', { className: 'so-finding-inner' },
            h('div', { className: 'so-match-head' }, t('findings.matches')),
            h('div', { className: 'so-matches' }, categories.flatMap((category) => {
              const matches = Array.isArray(category.matches) && category.matches.length > 0
                ? category.matches
                : (Array.isArray(category.files) ? category.files : []).map((file) => ({ file, line: null, column: null, snippet: '' }));
              const riskKey = category.risk === 'high' ? 'high' : (category.risk === 'medium' ? 'medium' : 'low');
              const declaration = category.trust ? ' · ' + (category.trust.declared ? t('findings.trustDeclared') : t('findings.trustUndeclared')) : '';
              return matches.map((match, index) => h('div', { className: 'so-match', key: category.id + '-' + index },
                h('span', { className: 'so-match-loc' }, String(match.file || '—') + (match.line ? ':' + match.line + (match.column ? ':' + match.column : '') : '')),
                h('span', { className: 'so-chip' + (category.risk === 'high' ? ' high' : '') + (category.tone ? ' ' + category.tone : '') }, t('pulse.' + category.id) + ' · ' + t(category.audience === 'developer' ? ('findings.advice.' + ((category.tone === 'purple' || category.risk === 'high') ? 'high' : 'low')) : ('findings.risk.' + riskKey)) + declaration),
                match.snippet ? h('code', { className: 'so-match-code' }, redactSnippet(match.snippet)) : null,
              ));
            })),
            h('div', { className: 'so-files' }, t('findings.files') + categories.flatMap((category) => category.files).slice(0, 6).join(' · ')),
            finding.trust && finding.trust.contract && Array.isArray(finding.trust.contract.issues) && finding.trust.contract.issues.length > 0
              ? h('div', { className: 'so-files' }, fmt(t('findings.trustContract'), { issues: finding.trust.contract.issues.map((issue) => issue.code || issue.message).join(', ') }))
              : null,
            finding.trust && Array.isArray(finding.trust.declaredOnly) && finding.trust.declaredOnly.length > 0
              ? h('div', { className: 'so-files' }, fmt(t('findings.trustDeclaredOnly'), { items: finding.trust.declaredOnly.map((item) => item.key + ':' + item.value).join(', ') }))
              : null,
            finding.trust
              ? h('div', { className: 'so-files' }, fmt(t('findings.trustState'), { state: finding.trust.reviewStale ? t('inventory.trust.stale') : (finding.trust.reviewed ? t('inventory.trust.reviewed') : t('inventory.trust.pending')) }))
              : null,
          ),
        ),
      );
    }

    function statusClass(item) {
      if (item.installed && item.enabled) return 'ok';
      if (item.installed) return 'warn';
      return 'off';
    }

    function compatClass(compatibility) {
      return compatibility === 'compatible' ? 'on' : ((compatibility === 'mismatch' || compatibility === 'unhealthy') ? 'find' : '');
    }

    const SCORE_DIMENSION_IDS = ['install', 'maintenance', 'documentation', 'security', 'compliance'];
    function dimensionChart({ title, grade, total, dimensions, ids, idPrefix, t }) {
      const dims = dimensions && typeof dimensions === 'object' ? dimensions : {};
      const summary = [grade, total !== undefined && total !== null ? String(total) : ''].filter(Boolean).join(' ');
      return h('div', { className: 'so-dim-chart', title: title || summary },
        h('span', { className: 'so-dim-summary' }, summary || title || ''),
        h('div', { className: 'so-dim-items' }, ids.map((id) => {
          const dim = dims[id] && typeof dims[id] === 'object' ? dims[id] : {};
          const status = typeof dim.status === 'string' ? dim.status : (typeof dim.result === 'string' ? dim.result : 'no-evidence');
          const sources = Array.isArray(dim.sources) ? dim.sources : [];
          let value = typeof dim.score === 'number' ? Math.max(0, Math.min(100, dim.score)) : null;
          if (value === null) {
            if (status === 'pass' || status === 'ok') value = 100;
            else if (status === 'fail' || status === 'fail-fast' || status === 'install-fail') value = 0;
          }
          const bad = status === 'fail' || status === 'fail-fast' || status === 'install-fail';
          const shown = typeof dim.score === 'number' ? String(dim.score) : (value === null ? '—' : status);
          const label = t(idPrefix + '.' + id);
          const sourceText = sources.length > 0
            ? ' · ' + sources.map((source) => String(source.provider || '?') + ' ' + (source.score !== null && source.score !== undefined ? String(source.score) : String(source.status || source.verdict || '—'))).join(' / ')
            : '';
          return h('div', { className: 'so-dim-item', key: id, title: label + ': ' + status + sourceText },
            h('span', { className: 'so-dim-name' }, label),
            h('div', { className: 'so-dim-track' }, h('div', { className: 'so-dim-fill' + (bad ? ' bad' : ''), style: { width: (value === null ? 0 : value) + '%' } })),
            h('span', { className: 'so-dim-val' }, shown),
          );
        })),
      );
    }
    function integrationDataLines(item, t) {
      const data = item.data;
      if (!data) return [];
      const lines = [];
      const capability = item.adapter && item.adapter.capability;
      if (capability === 'patch') {
        lines.push(t('integrations.data.patchLocal'));
        if (data.status) lines.push(fmt(t('integrations.data.patchStatus'), { status: String(data.status) }));
        const summaryText = officerShell.localized(data.summary, t);
        if (summaryText) lines.push(fmt(t('integrations.data.patchSummary'), { summary: summaryText }));
        for (const metric of Array.isArray(data.metrics) ? data.metrics : []) {
          const label = officerShell.localized(metric && metric.label, t) || String(metric && metric.path || '');
          const value = metric && metric.value !== undefined ? String(metric.value) : '—';
          lines.push(fmt(t('integrations.data.patchMetric'), { label, value }));
        }
        for (const action of Array.isArray(data.actions) ? data.actions : []) {
          const label = officerShell.localized(action && action.label, t) || String(action && action.id || 'action');
          const detail = action && action.transport === 'manual-command' ? String(action.command || '') : String(action && action.url || '');
          lines.push(fmt(t('integrations.data.patchAction'), { label, detail }));
        }
        return lines;
      }
      if (capability === 'updater') {
        if (data.available) {
          lines.push(fmt(t('integrations.data.updaterSummary'), { autoTasks: data.autoTasks || 0, records: data.records || 0, failures: data.failures || 0 }));
          const sched = data.schedule && typeof data.schedule === 'object' ? data.schedule : {};
          const scheduleText = [String(sched.mode || 'minutes'), sched.dailyAt ? String(sched.dailyAt) : '', sched.everyHours ? String(sched.everyHours) + 'h' : '', sched.everyDays ? String(sched.everyDays) + 'd' : '', sched.intervalMinutes ? String(sched.intervalMinutes) + 'm' : ''].filter(Boolean).join(' ');
          lines.push(fmt(t('integrations.data.updaterSchedule'), { schedule: scheduleText || '—', last: data.lastRunAt ? String(data.lastRunAt) : '—' }));
        } else lines.push(t('integrations.data.updaterNone'));
        return lines;
      }
      if (capability === 'airlock') {
        if (!data.available && !data.latestReport) lines.push(t('integrations.data.airlockNoReport'));
        else {
          const missing = Array.isArray(data.missing) && data.missing.length > 0 ? data.missing.map((scanner) => (scanner && scanner.name) || String(scanner)).join(', ') : t('integrations.data.none');
          lines.push(fmt(t('integrations.data.airlockScanners'), { ready: data.readyScanners || 0, total: data.totalScanners || 0, missing }));
          if (data.latestReport && data.latestReport.packageName) lines.push(fmt(t('integrations.data.airlockLatest'), { package: data.latestReport.packageName, version: data.latestReport.version || '—', score: data.latestReport.score ?? '—', level: data.latestReport.level || '—' }));
          lines.push(t('integrations.data.airlockPlan'));
        }
      } else if (capability === 'quality') {
        if (data.available && data.latest) lines.push(fmt(t('integrations.data.score'), { count: data.count, target: data.latest.target, total: data.latest.total, grade: data.latest.grade }));
        else lines.push(t('integrations.data.scoreNone'));
        if (data.cli && data.cli.ok === false) {
          const tools = [...new Set([...(Array.isArray(data.cli.missing) ? data.cli.missing : []), ...(Array.isArray(data.cli.invalid) ? data.cli.invalid : [])])].join(', ');
          const auth = data.cli.auth && typeof data.cli.auth === 'object' ? data.cli.auth : null;
          const authProblem = Boolean(auth && (auth.status === 'required' || auth.status === 'failed'));
          if (authProblem && tools === '') lines.push(t('integrations.data.scoreCliAuth'));
          else lines.push(fmt(t('integrations.data.scoreCli'), { tools: tools || 'gh, npm' }));
        }
      } else if (capability === 'trust') {
        if (data.available) {
          const s = data.summary || {};
          const audit = data.audit && data.audit.enabled ? t('integrations.data.trustAuditOn') : t('integrations.data.trustAuditOff');
          lines.push(fmt(t('integrations.data.trust'), { total: s.total || 0, high: s.high || 0, undeclared: s.undeclared || 0, pending: s.pendingReview || 0, contract: s.contract || 0, audit }));
        } else if (data.incompatible) lines.push(t('integrations.data.unavailable'));
        else lines.push(t('integrations.data.trustNone'));
      } else if (capability === 'open-source') {
        if (data.available) {
          const s = data.summary || {};
          lines.push(fmt(t('integrations.data.sentinel'), { repositories: s.repositories || 0, plugins: s.plugins || 0, ready: s.ready || 0, errors: s.errors || 0, warnings: s.warnings || 0, findings: s.findings || 0 }));
          lines.push(t(data.fullEcosystemScan === true ? 'integrations.data.sentinelModeEcosystem' : 'integrations.data.sentinelModeLocal'));
        } else {
          lines.push(t('integrations.data.sentinelNone'));
        }
      }
      return lines;
    }

    function IntegrationCapsule({ item, showLinkage, t }) {
      const [open, setOpen] = react.useState(!(item.installed === true));
      const adapter = item.adapter || null;
      const display = adapter && adapter.display && typeof adapter.display === 'object' ? adapter.display : null;
      const compatibility = item.compatibility || 'unverified';
      const capLabel = (display && officerShell.localized(display.capabilityLabel, t)) || (adapter ? t('integrations.capability.' + adapter.capability) : '');
      const roleText = (display && officerShell.localized(display.role, t)) || t(adapter ? 'integrations.role.' + adapter.capability : 'integrations.role.unadapted');
      const linkageText = display ? officerShell.localized(display.linkage, t) : '';
      const maturityNote = adapter && adapter.maturityNote ? officerShell.localized(adapter.maturityNote, t) : '';
      const tooltip = adapter
        ? [capLabel, adapter.surface, adapter.testedVersion ? ('tested ' + adapter.testedVersion) : '', item.probe ? t('integrations.probe.service').replace('{name}', item.probe.name) : '', maturityNote].filter(Boolean).join(' · ')
        : '';
      const lines = integrationDataLines(item, t);
      return h('div', { className: 'so-int so-int-node so-int-capsule' + (open ? ' is-open' : ''), title: tooltip },
        h('button', { type: 'button', className: 'so-int-capsule-head', 'aria-expanded': open, onClick: () => setOpen((value) => !value) },
          h('span', { className: 'so-group-chevron', 'aria-hidden': 'true' },
            h('svg', { viewBox: '0 0 16 16', width: '14', height: '14' },
              h('path', { d: 'M4.5 6.25 8 9.75l3.5-3.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' }),
            ),
          ),
          h('span', { className: 'so-dot ' + statusClass(item) }),
          h('span', { className: 'so-int-name' }, item.name),
          h('span', { className: 'so-int-meta' }, item.version || '—'),
          adapter ? h('span', { className: 'so-int-cap' }, capLabel) : null,
          adapter && adapter.maturity === 'experimental' ? h('span', { className: 'so-int-state so-maturity-badge' }, t('integrations.maturity.experimental')) : null,
          adapter && adapter.maturity === 'deprecated' ? h('span', { className: 'so-int-state so-maturity-badge' }, t('integrations.maturity.deprecated')) : null,
          adapter && adapter.origin === 'patch' ? h('span', { className: 'so-int-state so-origin-badge' }, t('integrations.origin.patch')) : null,
          h('span', { className: 'so-int-state' }, item.installed ? (item.enabled ? t('integrations.installed') : t('integrations.disabled')) : t('integrations.missing')),
          showLinkage && adapter ? h('span', { className: 'so-int-state ' + compatClass(compatibility) }, t('integrations.compat.' + compatibility)) : null,
        ),
        h('div', { className: 'so-int-capsule-body', 'aria-hidden': !open },
          h('div', { className: 'so-int-capsule-inner' },
            h('div', { className: 'so-int-desc' }, [roleText, linkageText].filter(Boolean).join('\n')),
            lines.length > 0 ? h('div', { className: 'so-int-data' }, lines.join('\n')) : null,
          ),
        ),
      );
    }

    const CACHE_KEY = 'dinwlooc.security-officer.overview.v2';
    function readCachedOverview() {
      try {
        if (typeof localStorage === 'undefined') return null;
        const raw = localStorage.getItem(CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && parsed.schema === 'dsh-security-officer/overview@1' ? parsed : null;
      } catch { return null; }
    }
    function writeCachedOverview(value) {
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(CACHE_KEY, JSON.stringify(value));
      } catch { /* storage may be unavailable or full */ }
    }

    const RELEASE_CACHE_KEY = 'dinwlooc.security-officer.release-notes.v1';
    function readReleaseCache() {
      try {
        if (typeof localStorage === 'undefined') return null;
        const raw = localStorage.getItem(RELEASE_CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && parsed.schema === 'dsh-security-officer/release-notes@1' ? parsed : null;
      } catch { return null; }
    }
    function writeReleaseCache(value) {
      try { if (typeof localStorage !== 'undefined') localStorage.setItem(RELEASE_CACHE_KEY, JSON.stringify(value)); } catch { /* storage unavailable */ }
    }

    function ReleaseNotesCard({ t }) {
      const [open, setOpen] = react.useState(false);
      const [state, setState] = react.useState(() => {
        const cached = readReleaseCache();
        return cached ? { phase: 'ready', data: cached, refreshing: true } : { phase: 'loading' };
      });
      const load = react.useCallback((force) => {
        setState((previous) => (previous.phase === 'ready' ? { ...previous, refreshing: true, error: null } : { phase: 'loading' }));
        const url = '/security-officer/api/release-notes' + (force ? '?force=1' : '');
        return fetch(url, { headers: { accept: 'application/json' } })
          .then(async (response) => {
            const body = await response.json().catch(() => null);
            if (!response.ok || !body || body.ok === false) throw new Error((body && (body.detail || body.error)) || ('HTTP ' + response.status));
            writeReleaseCache(body);
            setState({ phase: 'ready', data: body, refreshing: false, error: null });
          })
          .catch((error) => {
            const message = error instanceof Error ? error.message : String(error);
            setState((previous) => (previous.phase === 'ready' ? { ...previous, refreshing: false, error: message } : { phase: 'error', message }));
          });
      }, []);
      react.useEffect(() => { load(false); }, [load]);
      const data = state.data || {};
      let summary = t('release.loading');
      let summaryClass = '';
      if (state.phase === 'error') { summary = t('release.unavailable'); summaryClass = 'find'; }
      else if (state.phase === 'ready') {
        if (typeof data.behind === 'number') {
          summary = data.behind === 0 ? t('release.upToDate') : fmt(t('release.behind'), { n: data.behind });
          summaryClass = data.behind === 0 ? 'on' : 'find';
        } else { summary = t('release.unavailable'); summaryClass = 'find'; }
        if (data.current) summary = fmt(t('release.current'), { v: data.current }) + ' · ' + summary;
      }
      const head = h('div', { className: 'so-card-head', style: { marginBottom: 0 } },
        h('button', { type: 'button', className: 'so-card-toggle', 'aria-expanded': open, onClick: () => setOpen((value) => !value) },
          h('span', { className: 'so-group-chevron', 'aria-hidden': 'true' },
            h('svg', { viewBox: '0 0 16 16', width: '14', height: '14' },
              h('path', { d: 'M4.5 6.25 8 9.75l3.5-3.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' }),
            ),
          ),
          h('span', { className: 'so-card-title' }, t('release.title')),
          h('span', { className: 'so-int-state ' + summaryClass }, summary),
        ),
      );
      let bodyContent = null;
      if (state.phase === 'loading') bodyContent = h('div', { className: 'so-status' }, h('span', { className: 'so-spin' }), t('release.loading'));
      else if (state.phase === 'error') bodyContent = h('div', { className: 'so-status err' }, fmt(t('release.error'), { message: state.message }));
      else {
        const entries = Array.isArray(data.entries) ? data.entries : [];
        const riskCount = data.riskUpdates && typeof data.riskUpdates.count === 'number' ? data.riskUpdates.count : 0;
        const meta = h('div', { className: 'so-release-meta' },
          h('span', { className: 'so-card-sub' }, t('release.sub')),
          data.newest ? h('span', { className: 'so-int-state upd' }, fmt(t('release.newest'), { v: data.newest })) : null,
          data.cached ? h('span', { className: 'so-int-state' }, t('release.cached')) : null,
          h('span', { className: 'so-int-state ' + (riskCount > 0 ? 'find' : 'on') }, riskCount > 0 ? fmt(t('release.riskSummary'), { n: riskCount }) : t('release.riskClean')),
          h('button', { type: 'button', className: 'so-btn so-btn-mini', disabled: state.refreshing, onClick: () => load(true) }, state.refreshing ? t('status.refreshing') : t('release.refresh')),
        );
        if (entries.length === 0) bodyContent = h('div', null, meta, h('div', { className: 'so-empty' }, t('release.none')));
        else {
          const list = h('div', { className: 'so-release-list' }, entries.map((entry) => {
            const riskMatches = entry.risk && Array.isArray(entry.risk.matches) ? entry.risk.matches : [];
            const bullets = Array.isArray(entry.bullets) ? entry.bullets : [];
            return h('div', { className: 'so-release' + (riskMatches.length ? ' has-risk' : ''), key: entry.tag },
              h('div', { className: 'so-release-head' },
                h('span', { className: 'so-release-tag' }, entry.tag),
                h('span', { className: 'so-release-date' }, entry.at || ''),
                entry.tag === data.newest ? h('span', { className: 'so-release-latest' }, fmt(t('release.newest'), { v: entry.tag })) : null,
                riskMatches.length ? h('span', { className: 'so-release-risk' }, t('release.riskBadge') + ' ' + riskMatches.length) : null,
              ),
              bullets.length === 0
                ? h('div', { className: 'so-empty' }, t('release.empty'))
                : h('ul', { className: 'so-release-bullets' }, bullets.map((bullet, index) => h('li', { key: index, className: riskMatches.includes(bullet) ? 'risk' : '' }, bullet))),
            );
          }));
          bodyContent = h('div', null, meta, state.error ? h('div', { className: 'so-status err', style: { marginBottom: '8px' } }, fmt(t('release.error'), { message: state.error })) : null, list);
        }
      }
      return h('div', { className: 'so-card so-collapsible' + (open ? ' is-open' : '') },
        head,
        h('div', { className: 'so-group-body', 'aria-hidden': !open }, h('div', { className: 'so-group-inner' }, bodyContent)),
      );
    }

    function PluginChangelogCard({ t, section: initialSection }) {
      const [state, setState] = react.useState(() => (initialSection ? { phase: 'ready', section: initialSection } : { phase: 'loading' }));
      react.useEffect(() => {
        if (initialSection) { setState({ phase: 'ready', section: initialSection }); return undefined; }
        let alive = true;
        fetch('/security-officer/api/changelog', { headers: { accept: 'application/json' } })
          .then(async (response) => {
            const body = await response.json().catch(() => null);
            if (!response.ok || !body || body.ok !== true || !body.section) throw new Error((body && body.error) || ('HTTP ' + response.status));
            if (alive) setState({ phase: 'ready', section: body.section });
          })
          .catch((error) => { if (alive) setState({ phase: 'error', message: error instanceof Error ? error.message : String(error) }); });
        return () => { alive = false; };
      }, [initialSection]);
      if (state.phase === 'loading') return h('div', { className: 'so-status' }, h('span', { className: 'so-spin' }), t('changelog.loading'));
      if (state.phase === 'error') return h('div', { className: 'so-status err' }, fmt(t('changelog.error'), { message: state.message }));
      const entries = state.section && state.section.data && Array.isArray(state.section.data.entries) ? state.section.data.entries : [];
      if (entries.length === 0) return h('div', { className: 'so-empty' }, t('changelog.none'));
      return h(officerShell.ChangelogCard, { section: state.section, t, defaultOpen: true, labels: { title: t('changelog.title'), sub: t('changelog.sub') } });
    }

    function SecurityOfficerNotices({ t }) {
      const [state, setState] = react.useState({ notices: [], seq: 0 });
      const load = react.useCallback(() => fetch('/security-officer/api/notices', { headers: { accept: 'application/json' } })
        .then(async (response) => { const body = await response.json().catch(() => null); if (response.ok && body && body.ok !== false && Array.isArray(body.pending)) setState((prev) => ({ notices: body.pending, seq: (prev.seq || 0) + 1 })); })
        .catch(() => {}), []);
      react.useEffect(() => {
        load();
        const timer = setInterval(load, 30000);
        const onVisible = () => { if (typeof document !== 'undefined' && document.visibilityState === 'visible') load(); };
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
        let source = null;
        if (typeof EventSource === 'function') { source = new EventSource('/security-officer/api/events'); source.addEventListener('overview', load); }
        return () => { clearInterval(timer); if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible); if (source) source.close(); };
      }, [load]);
      const ack = react.useCallback((id) => {
        setState((prev) => ({ notices: (prev.notices || []).filter((item) => item.id !== id), seq: (prev.seq || 0) + 1 }));
        fetch('/security-officer/api/notices/ack', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ id }) }).catch(() => {});
      }, []);
      return h(officerShell.NoticeOverlay, { t, toast: uiPrimitives, notices: state.notices, seq: state.seq, onDone: (item) => { if (item && item.id) ack(item.id); } });
    }

    function SecurityOfficerPanel({ t, rpcCall, host: entryHost, sessionId }) {
      const panelClass = 'so-panel' + (entryHost === 'main' ? ' so-panel-main' : '');
      const [state, setState] = react.useState(() => {
        const cached = readCachedOverview();
        return cached ? { phase: 'ready', data: cached, refreshing: true, cached: true } : { phase: 'loading' };
      });
      const [busy, setBusy] = react.useState(null);
      const [notice, setNotice] = react.useState(null);
      const [decisionBusy, setDecisionBusy] = react.useState(null);
      const [decisionNotice, setDecisionNotice] = react.useState(null);
      const [patchBusy, setPatchBusy] = react.useState(null);
      const [patchNotice, setPatchNotice] = react.useState(null);
      const [exemptBusy, setExemptBusy] = react.useState(null);
      const [exemptNotice, setExemptNotice] = react.useState(null);
      const [inventoryOpen, setInventoryOpen] = react.useState(false);
      const [pulseScope, setPulseScope] = react.useState('total');
      const [anomaliesOpen, setAnomaliesOpen] = react.useState(true);
      const [localCheckOpen, setLocalCheckOpen] = react.useState(false);
      const [privacyTestOpen, setPrivacyTestOpen] = react.useState(false);
      const [patchesOpen, setPatchesOpen] = react.useState(false);
      const [updateDialog, setUpdateDialog] = react.useState(null);
      const [updateApplying, setUpdateApplying] = react.useState(false);
      const [agentBusy, setAgentBusy] = react.useState(null);
      const [agentNotice, setAgentNotice] = react.useState(null);
      const [updateAgentsOpen, setUpdateAgentsOpen] = react.useState(false);
      const [configBusy, setConfigBusy] = react.useState(null);
      const [configNotice, setConfigNotice] = react.useState(null);

      const load = react.useCallback((panelOpen = false) => {
        setState((previous) => (previous.phase === 'ready' ? { ...previous, refreshing: true, error: null } : { phase: 'loading' }));
        return fetch('/security-officer/api/overview' + (panelOpen ? '?panel=open' : ''), { headers: { accept: 'application/json' } })
          .then(async (response) => {
            const body = await response.json().catch(() => null);
            if (!response.ok || !body) throw new Error((body && body.error) || ('HTTP ' + response.status));
            writeCachedOverview(body);
            setState({ phase: 'ready', data: body, refreshing: false, cached: false, error: null });
            return body;
          })
          .catch((error) => {
            const message = error instanceof Error ? error.message : String(error);
            setState((previous) => (previous.phase === 'ready' ? { ...previous, refreshing: false, error: message } : { phase: 'error', message }));
            return null;
          });
      }, []);

      react.useEffect(() => { load(true); }, [load]);
      const versionScanPending = state.phase === 'ready' && Boolean(state.data && state.data.versionScan && state.data.versionScan.pending);
      const capturedAt = state.phase === 'ready' && state.data ? state.data.capturedAt : '';
      react.useEffect(() => {
        if (typeof EventSource !== 'function') return undefined;
        const source = new EventSource('/security-officer/api/events');
        source.addEventListener('overview', () => { load(); });
        return () => { source.close(); };
      }, [load]);

      const run = react.useCallback(async (action) => {
        setBusy(action);
        setNotice(null);
        try {
          const response = await fetch('/security-officer/api/update', {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ action }),
          });
          const body = await response.json().catch(() => null);
          if (!response.ok || !body) throw new Error((body && body.error) || ('HTTP ' + response.status));
          if (body.ok === false) throw new Error(body.error || 'action failed');
          setNotice({ ok: true, action, scan: body.scan ? body.scan.summary : null, updates: body.updates ? body.updates.summary : null });
          await load();
        } catch (error) {
          setNotice({ ok: false, action, error: error instanceof Error ? error.message : String(error) });
        } finally {
          setBusy(null);
        }
      }, [load]);
      const runDeclaredAction = react.useCallback(async (action) => {
        if (!action || typeof action !== 'object') return;
        if (action.confirm && typeof window !== 'undefined' && typeof window.confirm === 'function') {
          const prompt = officerShell.localized(action.confirm, t);
          if (prompt && !window.confirm(prompt)) return;
        }
        setBusy(action.id);
        setNotice(null);
        if (action.id === 'full') setUpdateDialog({ scan: null, mechanisms: [], selected: [], error: null, loading: true, cached: false });
        try {
          const params = action.id === 'backfill' && typeof sessionId === 'string' && sessionId !== '' ? { sessionId } : (action.id === 'full' ? { preview: true } : {});
          const response = await fetch(action.rpc || '/security-officer/api/action', {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ actionId: action.id, params }),
          });
          const body = await response.json().catch(() => null);
          if (!response.ok || !body) throw new Error((body && body.error) || ('HTTP ' + response.status));
          if (body.ok === false) {
            const issueSummary = Array.isArray(body.issues) && body.issues[0] && body.issues[0].user ? officerShell.localized(body.issues[0].user.summary || body.issues[0].user.title, t) : '';
            const summaryMessage = body.summary && body.summary.message ? officerShell.localized(body.summary.message, t) : '';
            throw new Error(body.error || issueSummary || summaryMessage || 'action failed');
          }
          if (action.id === 'full') {
            const data = body.data || {};
            const scan = data.scan || null;
            const targets = scan && Array.isArray(scan.bundles) ? scan.bundles.filter((bundle) => bundle && bundle.status === 'update-available' && bundle.latest && typeof bundle.latest.version === 'string') : [];
            const mechanisms = Array.isArray(data.mechanisms) ? data.mechanisms : (body.summary && Array.isArray(body.summary.mechanisms) ? body.summary.mechanisms : []);
            setUpdateDialog({ scan, mechanisms, selected: targets.map((bundle) => bundle.name), error: null, loading: false, cached: data.cached === true });
            return;
          }
          setNotice({ ok: true, action: action.id, summary: body.summary || null });
          await load();
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (action.id === 'full') setUpdateDialog((previous) => (previous ? { ...previous, loading: false, error: message } : null));
          else setNotice({ ok: false, action: action.id, error: message });
        } finally {
          setBusy(null);
        }
      }, [load, t]);
      const toggleUpdateTarget = react.useCallback((name) => {
        setUpdateDialog((previous) => {
          if (!previous) return previous;
          const selected = Array.isArray(previous.selected) ? previous.selected : [];
          const next = selected.includes(name) ? selected.filter((item) => item !== name) : [...selected, name];
          return { ...previous, selected: next, error: null };
        });
      }, []);
      const closeUpdateDialog = react.useCallback(() => {
        if (updateApplying) return;
        setUpdateDialog(null);
      }, [updateApplying]);
      const confirmPluginUpdate = react.useCallback(async () => {
        if (!updateDialog || updateApplying) return;
        const selected = Array.isArray(updateDialog.selected) ? updateDialog.selected.slice() : [];
        setUpdateApplying(true);
        try {
          const response = await fetch('/security-officer/api/action', {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ actionId: 'full', params: { selected, ...(updateDialog.cached === true ? { cached: true } : {}) } }),
          });
          const body = await response.json().catch(() => null);
          if (!response.ok || !body || body.ok === false) {
            const issueSummary = body && Array.isArray(body.issues) && body.issues[0] && body.issues[0].user ? officerShell.localized(body.issues[0].user.summary || body.issues[0].user.title, t) : '';
            throw new Error((body && (body.error || (body.data && body.data.error))) || issueSummary || ('HTTP ' + response.status));
          }
          const data = body.data || {};
          setUpdateDialog(null);
          setNotice({ ok: true, action: 'full', summary: body.summary || null, updates: data.updates && Array.isArray(data.updates.updates) ? data.updates.updates : [], mechanisms: Array.isArray(data.mechanisms) ? data.mechanisms : [] });
          await load();
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          setUpdateDialog((previous) => (previous ? { ...previous, error: message } : previous));
        } finally {
          setUpdateApplying(false);
        }
      }, [updateDialog, updateApplying, load, t]);
      const runDecision = react.useCallback(async (action, item) => {
        const name = item && item.packageName;
        setDecisionBusy(action.id + ':' + name);
        setDecisionNotice(null);
        try {
          if (action.route) {
            if (!isSafeLocalRoute(action.route)) throw new Error('Invalid action route: ' + String(action.route));
            const payload = { name, ...(item && item.version ? { version: item.version } : {}), ...(action.body && typeof action.body === 'object' ? action.body : {}) };
            const response = await fetch(action.route, {
              method: 'POST',
              headers: { 'content-type': 'application/json', accept: 'application/json' },
              body: JSON.stringify(payload),
            });
            const body = await response.json().catch(() => null);
            if (!response.ok || !body) throw new Error((body && (body.error || body.reason)) || ('HTTP ' + response.status));
            if (body.ok === false) throw new Error(body.error || body.reason || 'action failed');
          } else {
            if (typeof rpcCall !== 'function') throw new Error('Integration connection unavailable');
            await rpcCall(action.rpc, { name });
          }
          const latest = await load();
          const enablesPlugin = /(?:trust|enable|approve)/i.test(String(action.id || ''));
          if (enablesPlugin) {
            if (!latest) {
              setDecisionNotice({ ok: false, actionId: action.id, name, error: t('decisions.verifyUnavailable') });
              return;
            }
            const inventory = latest.checks && Array.isArray(latest.checks.inventory) ? latest.checks.inventory : [];
            const entry = inventory.find((candidate) => candidate && candidate.name === name);
            const runtime = latest.checks && latest.checks.runtime ? latest.checks.runtime : null;
            const unhealthy = runtime && Array.isArray(runtime.unhealthy) ? runtime.unhealthy.find((candidate) => candidate && candidate.name === name) : null;
            const enabledNow = Boolean(entry && entry.enabled === true);
            if (!enabledNow || unhealthy) {
              const failedStates = unhealthy && Array.isArray(unhealthy.fibers) ? unhealthy.fibers.map((fiber) => fiber && fiber.state).filter(Boolean) : [];
              const error = unhealthy
                ? fmt(t('decisions.activationUnhealthy'), { state: failedStates.length > 0 ? failedStates.join(', ') : 'FAILED' })
                : t('decisions.activationDisabled');
              setDecisionNotice({ ok: false, actionId: action.id, name, error });
              return;
            }
          }
          setDecisionNotice({ ok: true, actionId: action.id, name });
        } catch (error) {
          setDecisionNotice({ ok: false, actionId: action.id, name, error: error instanceof Error ? error.message : String(error) });
        } finally {
          setDecisionBusy(null);
        }
      }, [rpcCall, load]);
      const runPatchControl = react.useCallback(async (control) => {
        if (!control || typeof control.id !== 'string') return;
        const params = control.params && typeof control.params === 'object' ? control.params : {};
        const name = typeof params.id === 'string' ? params.id : '';
        const busyKey = control.id + ':' + name;
        setPatchBusy(busyKey);
        setPatchNotice(null);
        try {
          const response = await fetch('/security-officer/api/action', {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ actionId: control.id, params }),
          });
          const body = await response.json().catch(() => null);
          let message = (body && body.error) || ('HTTP ' + response.status);
          const issue = body && Array.isArray(body.issues) ? body.issues[0] : null;
          if (issue && issue.user) {
            const summary = officerShell.localized(issue.user.summary || issue.user.title || '', t);
            if (summary) message = summary;
          }
          if (!response.ok || !body || body.ok !== true) throw new Error(message);
          setPatchNotice({ ok: true, id: name, actionId: control.id });
          await load();
        } catch (error) {
          setPatchNotice({ ok: false, id: name, error: error instanceof Error ? error.message : String(error) });
        } finally {
          setPatchBusy(null);
        }
      }, [load, t]);
      const runExempt = react.useCallback(async (item) => {
        const name = item && typeof item.name === 'string' ? item.name : '';
        if (name === '') return;
        if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
          const prompt = fmt(t('inventory.exemptConfirm'), { name, version: item.version || '' });
          if (prompt && !window.confirm(prompt)) return;
        }
        setExemptBusy(name);
        setExemptNotice(null);
        try {
          const response = await fetch('/security-officer/api/action', {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ actionId: 'exempt-install', params: { name } }),
          });
          const body = await response.json().catch(() => null);
          let message = (body && body.error) || ('HTTP ' + response.status);
          const issue = body && Array.isArray(body.issues) ? body.issues[0] : null;
          if (issue && issue.user) {
            const summary = officerShell.localized(issue.user.summary || issue.user.title || '', t);
            if (summary) message = summary;
          }
          if (!response.ok || !body || body.ok !== true) throw new Error(message);
          setExemptNotice({ ok: true, name });
          await load();
        } catch (error) {
          setExemptNotice({ ok: false, name, error: error instanceof Error ? error.message : String(error) });
        } finally {
          setExemptBusy(null);
        }
      }, [load, t]);

      const header = h('div', { className: 'so-hero' },
        h('div', { className: 'so-brand' },
          h(Shield),
          h('div', null,
            h('div', { className: 'so-kicker' }, t('panel.kicker')),
            h('h2', { className: 'so-title' }, t('panel.title')),
            h('p', { className: 'so-sub' }, t('panel.sub')),
          ),
        ),
        h(officerShell.ActionBar, {
          t,
          actions: state.phase === 'ready' && state.data && Array.isArray(state.data.actions) ? state.data.actions : [],
          busy,
          onAction: runDeclaredAction,
          status: state.phase === 'ready' && state.refreshing ? h('span', { className: 'so-refreshing' }, h('span', { className: 'so-spin' }), t('status.refreshing')) : null,
        }),
      );

      if (state.phase === 'loading') {
        return h('div', { className: panelClass }, header, h('div', { className: 'so-status' }, h('span', { className: 'so-spin' }), t('status.loading')));
      }
      if (state.phase === 'error') {
        return h('div', { className: panelClass }, header, h('div', { className: 'so-status err' }, fmt(t('status.error'), { message: state.message })));
      }
      const data = state.data;
      const { capabilities, host, findings, errors, summary, hostSummary, risk, lowRisk, highRisk } = summaryOf(data);
      const trustAudit = capabilities && capabilities.trustAudit ? capabilities.trustAudit : null;
      const auditFindings = trustAudit && trustAudit.available && Array.isArray(trustAudit.findings) ? trustAudit.findings : findings;
      const splitFindings = (source, keep) => source
        .map((finding) => {
          const categories = Array.isArray(finding && finding.categories) ? finding.categories.filter(keep) : [];
          return categories.length > 0 ? { ...finding, categories } : null;
        })
        .filter(Boolean);
      const localFindings = splitFindings(auditFindings, (category) => Boolean(category) && category.audience === 'developer');
      const userFindings = splitFindings(auditFindings, (category) => !category || category.audience !== 'developer');
      const trustMetrics = trustAudit && trustAudit.available && trustAudit.metrics ? trustAudit.metrics : null;
      const decisions = data.checks && Array.isArray(data.checks.decisions) ? data.checks.decisions : [];
      const anomalies = data.checks && Array.isArray(data.checks.anomalies) ? data.checks.anomalies : [];
      const privacySignals = data.checks && data.checks.privacy && Array.isArray(data.checks.privacy.signals) ? data.checks.privacy.signals : [];
      const privacyTestUnverifiedSignals = data.checks && data.checks.privacy && Array.isArray(data.checks.privacy.testUnverifiedSignals) ? data.checks.privacy.testUnverifiedSignals : [];
      const privacyTestSignals = data.checks && data.checks.privacy && Array.isArray(data.checks.privacy.testSignals) ? data.checks.privacy.testSignals : [];
      const issues = Array.isArray(data.issues) ? data.issues : (data.checks && Array.isArray(data.checks.issues) ? data.checks.issues : []);
      const pulseFindings = pulseScope === 'local' ? localFindings : pulseScope === 'external' ? userFindings : auditFindings;
      const counts = categoryCounts(pulseFindings);
      const maxCount = Math.max(1, ...Object.values(counts));
      const selectedScopeRisk = risk && risk.scopes && risk.scopes[pulseScope] ? risk.scopes[pulseScope] : null;
      const scopeLow = selectedScopeRisk && typeof selectedScopeRisk.low === 'number' ? selectedScopeRisk.low : (pulseScope === 'local' ? 0 : lowRisk);
      const scopeHigh = selectedScopeRisk && typeof selectedScopeRisk.high === 'number' ? selectedScopeRisk.high : (pulseScope === 'local' ? 0 : highRisk);
      const integrations = data.checks && Array.isArray(data.checks.integrations) ? data.checks.integrations : [];
      const fiveDimensions = data.checks && data.checks.fiveDimensions ? data.checks.fiveDimensions : null;
      const inventory = data.checks && Array.isArray(data.checks.inventory) ? data.checks.inventory : [];
      const trustIntegration = integrations.find((item) => item.adapter && item.adapter.capability === 'trust');
      const trustPlugins = trustIntegration && trustIntegration.data && trustIntegration.data.available && Array.isArray(trustIntegration.data.plugins) ? trustIntegration.data.plugins : [];
      const trustByPackage = new Map();
      for (const report of trustPlugins) {
        if (report && typeof report.name === 'string' && !trustByPackage.has(report.name)) trustByPackage.set(report.name, report);
      }
      const decisionProvider = integrations.find((item) => item.adapter && Array.isArray(item.adapter.actions) && item.adapter.actions.length > 0) || null;
      // With a provider name, resolve only that exact provider (a miss stays not-ready);
      // without a name, aggregate with the first action-declaring provider.
      const decisionStateFor = (...args) => {
        const providerName = args[0];
        if (providerName === 'security-officer') return { ready: true, state: 'compatible', missingRpc: [], installed: true, enabled: true, provider: 'security-officer' };
        const aggregate = args.length === 0;
        const provider = aggregate
          ? decisionProvider
          : (integrations.find((item) => item && item.name === providerName && item.adapter && Array.isArray(item.adapter.actions) && item.adapter.actions.length > 0) || null);
        const adapter = provider && provider.adapter;
        const actions = adapter && Array.isArray(adapter.actions) ? adapter.actions : [];
        const required = actions.filter((action) => action && action.rpc).map((action) => String(action.rpc).split('.').pop()).filter(Boolean);
        const declared = adapter && Array.isArray(adapter.rpc) ? adapter.rpc : [];
        const missingRpc = required.filter((method) => !declared.includes(method));
        const installed = Boolean(provider && provider.installed);
        const enabled = Boolean(provider && provider.enabled);
        const compatibility = provider && provider.compatibility ? provider.compatibility : 'missing';
        const ready = installed && enabled && compatibility === 'compatible' && missingRpc.length === 0 && actions.length > 0;
        const state = !installed ? 'missing' : !enabled ? 'disabled' : compatibility !== 'compatible' ? compatibility : 'mismatch';
        return { ready, state, missingRpc, installed, enabled, provider: provider ? provider.name : '' };
      };
      const decisionProviders = integrations.filter((item) => item && item.adapter && Array.isArray(item.adapter.actions) && item.adapter.actions.length > 0);
      const providerFallbacks = decisionProviders
        .map((provider) => decisionStateFor(provider.name))
        .filter((state) => state.installed && state.enabled && !state.ready);
      const airlockFallback = providerFallbacks.length === 0 ? null : h('div', { className: 'so-fallback-list' }, providerFallbacks.map((state) => h('div', { key: state.provider, className: 'so-status err' }, fmt(t('decisions.fallback'), { provider: state.provider, state: t('decisions.airlockState.' + state.state) }), h('a', { href: 'https://github.com/Dinwlooc/dsh-plugins/issues', target: '_blank', rel: 'noreferrer', className: 'so-link' }, t('decisions.issue')))));
      const decisionActionLabels = { trust: 'decisions.approve', rescan: 'decisions.rescan', review: 'decisions.review', enable: 'decisions.enable', 'ack-update-failure': 'decisions.ackUpdateFailure' };
      const decisionDoneKeys = { trust: 'decisions.trustOk', rescan: 'decisions.rescanInstalledOk', review: 'decisions.reviewOk', enable: 'decisions.enableOk', 'ack-update-failure': 'decisions.ackUpdateFailureOk' };
      const decisionActionLabel = (action) => t(decisionActionLabels[action.id] || ('decisions.' + action.id));
      const decisionDoneKey = (actionId) => decisionDoneKeys[actionId] || 'decisions.rescanInstalledOk';
      const renderDecisionActions = (item) => {
        const actions = Array.isArray(item.actions) ? item.actions : [];
        if (actions.length === 0) return null;
        const providerState = decisionStateFor(item.provider);
        return h('div', { className: 'so-decision-actions' }, actions.map((action) => {
          const busyKey = action.id + ':' + item.packageName;
          return h('button', {
            key: action.id,
            type: 'button',
            className: 'so-btn so-btn-mini' + (action.primary === true ? ' so-btn-primary' : ''),
            disabled: !providerState.ready || decisionBusy !== null || busy !== null,
            onClick: () => runDecision(action, item),
          }, decisionBusy === busyKey ? t('action.working') : decisionActionLabel(action));
        }));
      };
      const runtime = (data.checks && data.checks.runtime) || null;
      const findingNames = new Set(findings.map((finding) => finding.name));
      const privacyNames = new Set([
        ...anomalies.filter((item) => item && item.privacy === true).map((item) => item.packageName),
        ...privacySignals.map((item) => item && item.packageName).filter(Boolean),
      ]);

      const stats = [
        ['stat.findings', userFindings.length, userFindings.length ? t('pulse.risk') : t('pulse.clean'), '#f59e0b'],
        ['stat.affected', summary.plugins, t('stat.affected'), '#22d3ee'],
        ['stat.scanned', summary.scannedFiles, t('stat.findings'), '#818cf8'],
        ['stat.bundles', hostSummary.bundles, fmt(t('host.errors'), { n: errors.length }), errors.length ? '#ef4444' : '#22c55e'],
        ['stat.trust', trustMetrics ? trustMetrics.high : '—', trustMetrics ? fmt(t('stat.trustHint'), { undeclared: trustMetrics.undeclared, pending: trustMetrics.pendingReview, contract: trustMetrics.contract }) : t('stat.trustUnavailable'), '#8b5cf6'],
      ];

      const pulseCard = h('div', { className: 'so-card' },
        h('div', { className: 'so-card-head' }, h('span', { className: 'so-card-title' }, t('pulse.title')), h('span', { className: 'so-card-sub' }, t('pulse.sub'))),
        h('div', { className: 'so-pulse-scope' }
          , [['total', 'pulse.scope.total'], ['external', 'pulse.scope.external'], ['local', 'pulse.scope.local']].map(([id, key]) => h('button', {
            key: id,
            type: 'button',
            className: 'so-btn so-btn-mini' + (pulseScope === id ? ' so-btn-primary' : ''),
            'aria-pressed': pulseScope === id,
            onClick: () => setPulseScope(id),
          }, t(key)))
        ),
        h('div', { className: 'so-pulse' },
          h('div', { className: 'so-gauges' },
            h(Gauge, { score: scopeLow, label: t('pulse.lowRisk'), tone: 'low' }),
            h(Gauge, { score: scopeHigh, label: t('pulse.highRisk'), tone: 'high' }),
          ),
          h('div', { className: 'so-bars' },
            CATEGORIES.filter(([id]) => counts[id] > 0).map(([id, key, cls]) => h('div', { className: 'so-bar-row', key: id },
              h('span', { className: 'so-bar-name' }, t(key)),
              h('div', { className: 'so-bar-track' }, h('div', { className: 'so-bar-fill ' + cls, style: { width: String(Math.max(5, Math.round((counts[id] / maxCount) * 100))) + '%' } })),
              h('span', { className: 'so-bar-num' }, String(counts[id])),
            )),
          ),
        ),
        h('div', { className: 'so-card-sub', style: { marginTop: '8px' } }, t('pulse.caption')),
        risk && risk.source !== 'open-source-sentinel' && risk.counts && risk.counts.network ? h('div', { className: 'so-card-sub', style: { marginTop: '6px' } }, fmt(t('pulse.networkBreakdown'), { local: risk.counts.network.local || 0, intranet: risk.counts.network.intranet || 0, common: risk.counts.network.common || 0, update: risk.counts.network.update || 0, remote: risk.counts.network.remote || 0, unknown: risk.counts.network.unknown || 0 })) : null,
      );

      const renderIntegrationRow = (item, showLinkage) => h(IntegrationCapsule, { key: item.name, item, showLinkage, t });
      const matrixIntegrations = integrations.filter((item) => item.mode === 'matrix');
      const suggestedIntegrations = integrations.filter((item) => item.mode !== 'matrix');
      const integrationCard = h('div', { className: 'so-card' },
        h('div', { className: 'so-card-head' }, h('span', { className: 'so-card-title' }, t('integrations.title')), h('span', { className: 'so-card-sub' }, t('integrations.sub'))),
        matrixIntegrations.length === 0
          ? h('div', { className: 'so-empty' }, t('integrations.none'))
          : h('div', { className: 'so-list' }, matrixIntegrations.map((item) => renderIntegrationRow(item, true))),
      );
      const suggestedCard = suggestedIntegrations.length === 0
        ? null
        : h('div', { className: 'so-card' },
            h('div', { className: 'so-card-head' }, h('span', { className: 'so-card-title' }, t('integrations.suggested.title')), h('span', { className: 'so-card-sub' }, t('integrations.suggested.sub'))),
            h('div', { className: 'so-list' }, suggestedIntegrations.map((item) => renderIntegrationRow(item, false))),
          );

      const fiveDimensionTargets = fiveDimensions && Array.isArray(fiveDimensions.targets) ? fiveDimensions.targets : [];
      const normalizeDimensionKey = (value) => String(value || '').trim().toLowerCase().replace(/^npm:/, '').replace(/^github:/, '').replace(/^git\+/, '').replace(/^git@github\.com:/, '').replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//, '').replace(/\.git$/, '').replace(/^\/+|\/+$/g, '');
      const findFiveDimension = (name) => {
        const key = normalizeDimensionKey(name);
        if (!key) return null;
        return fiveDimensionTargets.find((entry) => {
          if (!entry || typeof entry !== 'object') return false;
          const candidates = [];
          if (typeof entry.targetId === 'string') candidates.push(entry.targetId);
          if (typeof entry.target === 'string') candidates.push(entry.target);
          if (Array.isArray(entry.aliases)) for (const alias of entry.aliases) if (typeof alias === 'string') candidates.push(alias);
          return candidates.some((candidate) => normalizeDimensionKey(candidate) === key);
        }) || null;
      };
      const hasIncompatibleVersion = errors.some((item) => item && item.error && item.error.code === 'incompatible-version');
      const hostCard = h('div', { className: 'so-card' },
        h('div', { className: 'so-card-head' }, h('span', { className: 'so-card-title' }, t('host.title')), h('span', { className: 'so-card-sub' }, t('host.sub'))),
        h('div', { className: 'so-list' },
          h('div', { className: 'so-int' }, h('span', { className: 'so-dot ok' }), h('span', { className: 'so-int-name' }, fmt(t('host.bundles'), { n: hostSummary.bundles })), h('span', { className: 'so-int-meta' }, fmt(t('host.enabled'), { n: hostSummary.enabled })), h('span', { className: 'so-int-meta' }, fmt(t('host.missing'), { n: hostSummary.missing }))),
          h('div', { className: 'so-int' }, h('span', { className: 'so-dot ' + (errors.length ? 'warn' : 'ok') }), h('span', { className: 'so-int-name' }, fmt(t('host.errors'), { n: errors.length })), h('span', { className: 'so-int-meta' }, host.ok ? t('host.title') : String(host.error || ''))),
        ),
        errors.length === 0
          ? h('div', { className: 'so-empty' }, t('host.noErrors'))
          : h('ul', { className: 'so-errors' }, errors.map((item) => h('li', { key: item.name }, item.name + ': ' + String((item.error && (item.error.diagnostic || item.error.code)) || item.error)))),
        hasIncompatibleVersion ? h('div', { className: 'so-status', style: { marginTop: '8px' } }, t('host.exemptHint')) : null,
      );

      const trustFindingsLine = trustMetrics
        ? h('div', { className: 'so-card-sub', style: { marginBottom: '8px' } }, fmt(t('findings.trustSummary'), { high: trustMetrics.high, undeclared: trustMetrics.undeclared, pending: trustMetrics.pendingReview, contract: trustMetrics.contract, deduped: trustAudit.dedupe && typeof trustAudit.dedupe.suppressedTrustFindings === 'number' ? trustAudit.dedupe.suppressedTrustFindings : 0 }))
        : null;
      const findingsCard = h('div', { className: 'so-card' },
        h('div', { className: 'so-card-head' }, h('span', { className: 'so-card-title' }, t('findings.title')), h('span', { className: 'so-card-sub' }, t('findings.sub'))),
        trustFindingsLine,
        userFindings.length === 0
          ? h('div', { className: 'so-empty' }, t('findings.clean'))
          : h('div', { className: 'so-card-scroll' }, userFindings.map((finding) => h(FindingCapsule, { key: finding.name, finding, t })),
            ),
      );
      const localCheckCard = h('div', { className: 'so-card so-collapsible' + (localCheckOpen ? ' is-open' : '') },
        h('div', { className: 'so-card-head', style: { marginBottom: 0 } },
          h('button', { type: 'button', className: 'so-card-toggle', 'aria-expanded': localCheckOpen, onClick: () => setLocalCheckOpen((value) => !value) },
            h('span', { className: 'so-group-chevron', 'aria-hidden': 'true' },
              h('svg', { viewBox: '0 0 16 16', width: '14', height: '14' },
                h('path', { d: 'M4.5 6.25 8 9.75l3.5-3.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' }),
              ),
            ),
            h('span', { className: 'so-card-title' }, t('localCheck.title')),
            h('span', { className: 'so-card-toggle-stats' }, localFindings.length === 0 ? t('localCheck.empty') : fmt(t('localCheck.stats'), { findings: localFindings.length })),
          ),
        ),
        h('div', { className: 'so-group-body', 'aria-hidden': !localCheckOpen },
          h('div', { className: 'so-group-inner' },
            h('div', { style: { paddingTop: '10px' } },
              h('div', { className: 'so-card-sub', style: { marginBottom: '8px' } }, t('localCheck.sub')),
              localFindings.length === 0
                ? h('div', { className: 'so-empty' }, t('localCheck.empty'))
                : h('div', { className: 'so-card-scroll' }, localFindings.map((finding) => h(FindingCapsule, { key: 'local-' + finding.name, finding, t }))),
            ),
          ),
        ),
      );

      const officialItems = inventory.filter((item) => item.sourceKind === 'official' || item.official === true || item.availability === 'installation' || String(item.name || '').startsWith('@deepseek-ai/'));
      const localItems = inventory.filter((item) => !officialItems.includes(item) && item.sourceKind === 'local');
      const npmBuckets = new Map();
      for (const item of inventory) {
        if (officialItems.includes(item) || localItems.includes(item)) continue;
        const author = item.author && String(item.author).trim() ? String(item.author).trim() : '';
        const key = author || '__unknown__';
        if (!npmBuckets.has(key)) npmBuckets.set(key, []);
        npmBuckets.get(key).push(item);
      }
      const inventoryGroups = [];
      if (officialItems.length > 0) inventoryGroups.push({ key: 'official', title: t('inventory.group.official'), items: officialItems });
      const authorKeys = Array.from(npmBuckets.keys()).sort((a, b) => (a === '__unknown__' ? 1 : b === '__unknown__' ? -1 : a.localeCompare(b)));
      for (const key of authorKeys) {
        inventoryGroups.push({
          key: 'author:' + key,
          title: key === '__unknown__' ? t('inventory.unknownAuthor') : fmt(t('inventory.group.author'), { author: key }),
          items: npmBuckets.get(key),
        });
      }
      if (localItems.length > 0) inventoryGroups.push({ key: 'local', title: t('inventory.group.local'), items: localItems });

      const renderInventoryRow = (item) => {
        const dimensionEntry = findFiveDimension(item.name);
        const blockedByVersion = Boolean(item.error && item.error.code === 'incompatible-version');
        const dimensions = dimensionEntry && dimensionEntry.dimensions && typeof dimensionEntry.dimensions === 'object' ? dimensionEntry.dimensions : null;
        const dimensionIds = dimensions
          ? SCORE_DIMENSION_IDS.filter((id) => Object.prototype.hasOwnProperty.call(dimensions, id)).concat(Object.keys(dimensions).filter((id) => !SCORE_DIMENSION_IDS.includes(id)))
          : [];
        const trust = trustByPackage.get(item.name) || null;
        const hasPrivacy = privacyNames.has(item.name);
        return h('div', { className: 'so-int so-inv-item' + (dimensions ? ' has-chart' : '') + (hasPrivacy ? ' so-has-privacy' : ''), key: item.name },
          h('div', { className: 'so-inv-head' },
            h('span', { className: 'so-dot ' + (hasPrivacy || item.error ? 'err' : item.enabled ? 'ok' : item.installed ? 'warn' : 'off') }),
            h('span', { className: 'so-int-name', title: item.name }, item.name),
          ),
          h('div', { className: 'so-inv-details' },
            h('span', { className: 'so-int-meta' }, (item.version || '—') + (item.rows ? ' · ' + item.rows + ' rows' : '')),
            h('span', { className: 'so-inv-badges' },
              item.installed ? h('span', { className: 'so-int-state on' }, t('inventory.installed')) : null,
              item.official ? h('span', { className: 'so-int-state' }, t('inventory.official')) : null,
              item.enabled ? h('span', { className: 'so-int-state on' }, t('inventory.enabled')) : null,
              item.updateAvailable ? h('span', { className: 'so-int-state upd', title: item.latestVersion ? '→ ' + item.latestVersion : '' }, t('inventory.update')) : null,
              findingNames.has(item.name) ? h('span', { className: 'so-int-state find' }, t('inventory.finding')) : null,
              item.error ? h('span', { className: 'so-int-state err' }, t('inventory.error')) : null,
              item.exempted ? h('span', { className: 'so-int-state exempt', title: item.exemptionRuntimes && item.exemptionRuntimes.length > 0 ? item.exemptionRuntimes.join(', ') : '' }, t('inventory.exempted')) : null,
              hasPrivacy ? h('span', { className: 'so-int-state privacy' }, t('inventory.privacy')) : null,
              trust ? h('span', { className: 'so-int-state ' + (trust.risk === 'high' ? 'err' : trust.risk === 'medium' ? 'find' : 'on'), title: fmt(t('inventory.trust.badge'), { risk: t('inventory.trust.risk.' + (trust.risk || 'unknown')) }) + ' · ' + (trust.reviewStale ? t('inventory.trust.stale') : (trust.reviewed ? t('inventory.trust.reviewed') : t('inventory.trust.pending'))) }, fmt(t('inventory.trust.badge'), { risk: t('inventory.trust.risk.' + (trust.risk || 'unknown')) })) : null,
            ),
            blockedByVersion && item.exempted !== true ? h('button', { type: 'button', className: 'so-btn so-btn-mini so-btn-exempt', disabled: exemptBusy === item.name, title: t('inventory.exemptRisk'), onClick: () => runExempt(item) }, exemptBusy === item.name ? t('status.refreshing') : t('inventory.exemptAction')) : null,
          ),
          dimensions && dimensionIds.length > 0 ? h('div', { className: 'so-int-data' }, dimensionChart({ title: t('fiveDim.scoreDims') + ' · ' + (dimensionEntry.target || item.name), dimensions, ids: dimensionIds, idPrefix: 'score.dim', t })) : null,
        );
      };
      const renderInventoryGroup = (group) => {
        const groupStats = {
          total: group.items.length,
          installed: group.items.filter((item) => item.installed === true).length,
          enabled: group.items.filter((item) => item.enabled === true).length,
          update: group.items.filter((item) => item.updateAvailable === true).length,
          errors: group.items.filter((item) => Boolean(item.error)).length,
        };
        return h(CollapsibleGroup, {
          key: group.key,
          title: group.title,
          count: fmt(t('inventory.group.stats'), groupStats),
        }, group.items.map(renderInventoryRow));
      };
      const runtimeSummary = runtime && runtime.summary ? runtime.summary : { plugins: 0, fibers: 0, healthy: 0, waiting: 0, unhealthy: 0, stopped: 0 };
      const runtimeIssues = [];
      if (runtime) {
        for (const item of runtime.waiting || []) {
          runtimeIssues.push({ key: 'wait-' + item.name, text: fmt(t('runtime.waitingItem'), { name: item.name, inject: (item.inject || []).join(', ') || '—' }) });
        }
        for (const item of runtime.unhealthy || []) {
          const detail = (item.fibers || []).map((fiber) => fiber.state + (fiber.error ? ':' + fiber.error : '')).join(', ') + ((item.transitions || []).length ? ' · ' + item.transitions.length + ' transitions' : '');
          runtimeIssues.push({ key: 'bad-' + item.name, text: fmt(t('runtime.unhealthyItem'), { name: item.name, detail: detail || 'unknown' }) });
        }
      }
      const runtimeCard = h('div', { className: 'so-card' },
        h('div', { className: 'so-card-head' }, h('span', { className: 'so-card-title' }, t('runtime.title')), h('span', { className: 'so-card-sub' }, t('runtime.sub'))),
        runtime === null
          ? h('div', { className: 'so-empty' }, t('runtime.none'))
          : h('div', { className: 'so-card-scroll' },
              h('div', { className: 'so-list' },
                h('div', { className: 'so-int' }, h('span', { className: 'so-dot ok' }), h('span', { className: 'so-int-name' }, fmt(t('runtime.healthy'), { n: runtimeSummary.healthy })), h('span', { className: 'so-int-meta' }, runtimeSummary.plugins + ' plugins')),
                h('div', { className: 'so-int' }, h('span', { className: 'so-dot ' + (runtimeSummary.waiting ? 'warn' : 'ok') }), h('span', { className: 'so-int-name' }, fmt(t('runtime.waiting'), { n: runtimeSummary.waiting })), h('span', { className: 'so-int-meta' }, runtimeSummary.fibers + ' fibers')),
                h('div', { className: 'so-int' }, h('span', { className: 'so-dot ' + (runtimeSummary.unhealthy ? 'warn' : 'ok') }), h('span', { className: 'so-int-name' }, fmt(t('runtime.unhealthy'), { n: runtimeSummary.unhealthy })), h('span', { className: 'so-int-meta' }, fmt(t('runtime.stopped'), { n: runtimeSummary.stopped }))),
              ),
              runtimeIssues.length === 0
                ? h('div', { className: 'so-empty' }, t('runtime.allHealthy'))
                : h('ul', { className: 'so-errors' }, runtimeIssues.map((issue) => h('li', { key: issue.key }, issue.text))),
              h('div', { className: 'so-card-sub', style: { marginTop: '8px' } }, fmt(t('runtime.captured'), { time: runtime.capturedAt || '' })),
            ),
      );

      const inventoryStats = {
        total: inventory.length,
        installed: inventory.filter((item) => item.installed === true).length,
        enabled: inventory.filter((item) => item.enabled === true).length,
        update: inventory.filter((item) => item.updateAvailable === true).length,
        errors: inventory.filter((item) => Boolean(item.error)).length,
        findings: inventory.filter((item) => findingNames.has(item.name)).length,
      };
      const inventoryChevron = h('span', { className: 'so-group-chevron', 'aria-hidden': 'true' },
        h('svg', { viewBox: '0 0 16 16', width: '14', height: '14' },
          h('path', { d: 'M4.5 6.25 8 9.75l3.5-3.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' }),
        ),
      );
      const inventoryCard = h('div', { className: 'so-card so-collapsible' + (inventoryOpen ? ' is-open' : '') },
        h('div', { className: 'so-card-head', style: { marginBottom: 0 } },
          h('button', { type: 'button', className: 'so-card-toggle', 'aria-expanded': inventoryOpen, onClick: () => setInventoryOpen((value) => !value) },
            inventoryChevron,
            h('span', { className: 'so-card-title' }, t('inventory.title')),
            h('span', { className: 'so-card-toggle-stats' }, fmt(t('inventory.stats'), inventoryStats)),
          ),
        ),
        h('div', { className: 'so-group-body', 'aria-hidden': !inventoryOpen },
          h('div', { className: 'so-group-inner' },
            exemptNotice ? h('div', { className: 'so-status ' + (exemptNotice.ok ? 'ok' : 'err') }, exemptNotice.ok ? fmt(t('inventory.exemptDone'), { name: exemptNotice.name }) : fmt(t('inventory.exemptFailed'), { name: exemptNotice.name, message: exemptNotice.error || '' })) : null,
            h('div', { className: 'so-legend' },
              h('span', null, t('inventory.legend')),
              ['ok', 'warn', 'err', 'off'].map((key) => h('span', { className: 'so-legend-item', key }, h('span', { className: 'so-dot ' + key }), h('span', null, t('inventory.legend.' + key)))),
            ),
            inventory.length === 0
              ? h('div', { className: 'so-empty' }, t('inventory.empty'))
              : h('div', { className: 'so-groups so-inventory-scroll' }, inventoryGroups.map(renderInventoryGroup)),
          ),
        ),
      );

      const renderMechanismNotices = (mechanisms) => {
        const list = Array.isArray(mechanisms) ? mechanisms.filter((item) => item && item.active !== false) : [];
        if (list.length === 0) return null;
        return h('div', { className: 'so-update-mechanism', role: 'status' },
          h('div', { style: { fontWeight: 600, marginBottom: '4px' } }, t('updates.dialog.reviewHint')),
          list.map((item, index) => h('div', { key: String(item.id || 'mechanism') + ':' + String(item.provider || index) }, officerShell.localized(item.message, t) || t('updates.mechanismFallback'))),
        );
      };
      const formatUpdateError = (error) => {
        if (!error) return '';
        if (typeof error === 'string') return error;
        if (typeof error === 'object') {
          const code = error.code ? String(error.code) : '';
          const diagnostic = error.diagnostic ? String(error.diagnostic) : '';
          return code && diagnostic ? code + ': ' + diagnostic : (code || diagnostic || JSON.stringify(error));
        }
        return String(error);
      };
      const renderUpdateEntries = (entries) => {
        const list = Array.isArray(entries) ? entries.filter((entry) => entry && typeof entry === 'object') : [];
        if (list.length === 0) return null;
        return h('div', { className: 'so-update-results' }, list.map((entry, index) => {
          const rolledBack = entry.rolledBack === true;
          const ok = !rolledBack && entry.changed === true && (entry.application === 'applied' || entry.application === 'restart-required' || entry.application === 'overridden');
          const lines = [];
          if (rolledBack) {
            lines.push(fmt(t('updates.result.rolledBack'), { name: String(entry.name || ''), from: String(entry.from ?? '—'), to: String(entry.to ?? '—') }));
          } else {
            lines.push(ok
              ? fmt(t('updates.result.updated'), { name: String(entry.name || ''), from: String(entry.from ?? '—'), to: String(entry.to ?? '—'), application: String(entry.application || 'applied') })
              : fmt(t('updates.result.failed'), { name: String(entry.name || ''), from: String(entry.from ?? '—'), to: String(entry.to ?? '—'), step: String(entry.step || '—') }));
          }
          if (!rolledBack && entry.rollbackError) lines.push(fmt(t('updates.result.error'), { error: formatUpdateError(entry.rollbackError) }));
          if (entry.failedAt) lines.push(fmt(t('updates.result.failedAt'), { stage: String(entry.failedAt) }));
          if (entry.error) lines.push(fmt(t('updates.result.error'), { error: formatUpdateError(entry.error) }));
          if (Array.isArray(entry.pendingBuilds) && entry.pendingBuilds.length > 0) lines.push(fmt(t('updates.result.pendingBuilds'), { names: entry.pendingBuilds.join(', ') }));
          if (Array.isArray(entry.approvedBuilds) && entry.approvedBuilds.length > 0) lines.push(fmt(t('updates.result.approvedBuilds'), { names: entry.approvedBuilds.join(', ') }));
          if (entry.restore) lines.push(fmt(t('updates.result.restore'), { application: String(entry.restore.application || 'failed') }));
          return h('div', { key: 'update-result:' + String(entry.name || index), className: 'so-update-result ' + (ok ? 'ok' : 'err') }, lines.map((line, lineIndex) => h('div', { key: lineIndex }, line)));
        }));
      };
      const updateAgentsData = data.updateAgents && typeof data.updateAgents === 'object' ? data.updateAgents : null;
      const updateAgentEvents = updateAgentsData && updateAgentsData.events && typeof updateAgentsData.events === 'object' ? updateAgentsData.events : {};
      const switchUpdateAgent = async (agentId) => {
        setAgentBusy(agentId);
        setAgentNotice(null);
        try {
          const response = await fetch('/security-officer/api/action', {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ actionId: updateAgentEvents.select || 'update-agent-select', params: { agentId } }),
          });
          const body = await response.json().catch(() => null);
          if (!response.ok || !body) throw new Error((body && body.error) || ('HTTP ' + response.status));
          if (body.ok === false) throw new Error(body.error || 'action failed');
          setAgentNotice({ ok: true, agent: agentId });
          await load();
        } catch (error) {
          setAgentNotice({ ok: false, error: error instanceof Error ? error.message : String(error) });
        } finally {
          setAgentBusy(null);
        }
      };
      const scheduleSummary = (schedule) => {
        if (!schedule || typeof schedule !== 'object') return '';
        const mode = String(schedule.mode || 'minutes');
        if (mode === 'daily') return 'daily ' + String(schedule.dailyAt || '—');
        if (mode === 'hours') return 'every ' + String(schedule.everyHours) + 'h';
        if (mode === 'days') return 'every ' + String(schedule.everyDays) + 'd';
        return 'every ' + String(schedule.intervalMinutes) + 'm';
      };
      const linkedAgents = updateAgentsData && Array.isArray(updateAgentsData.agents) ? updateAgentsData.agents.filter((agent) => agent && agent.kind === 'third-party' && agent.available === true) : [];
      const updateAgentCard = updateAgentsData === null || linkedAgents.length === 0 ? null : (() => {
        const agents = Array.isArray(updateAgentsData.agents) ? updateAgentsData.agents : [];
        const items = Array.isArray(updateAgentsData.items) ? updateAgentsData.items : [];
        const tasks = Array.isArray(updateAgentsData.tasks) ? updateAgentsData.tasks : [];
        const records = Array.isArray(updateAgentsData.records) ? updateAgentsData.records : [];
        const failures = Array.isArray(updateAgentsData.failures) ? updateAgentsData.failures : [];
        const agentLabel = (agent) => officerShell.localized(agent && agent.label, t) || String(agent && agent.id || '');
        const selectedAgent = agents.find((agent) => agent && agent.selected === true) || null;
        return h('div', { className: 'so-card so-collapsible' + (updateAgentsOpen ? ' is-open' : '') },
          h('div', { className: 'so-card-head', style: { marginBottom: 0 } },
            h('button', { type: 'button', className: 'so-card-toggle', 'aria-expanded': updateAgentsOpen, onClick: () => setUpdateAgentsOpen((value) => !value) },
              h('span', { className: 'so-group-chevron', 'aria-hidden': 'true' }, h('svg', { viewBox: '0 0 16 16', width: '14', height: '14' }, h('path', { d: 'M4.5 6.25 8 9.75l3.5-3.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' }))),
              h('span', { className: 'so-card-title' }, t('updateAgents.title')),
              h('span', { className: 'so-card-sub' }, selectedAgent ? agentLabel(selectedAgent) : ''),
            ),
          ),
          h('div', { className: 'so-group-body', 'aria-hidden': !updateAgentsOpen },
          h('div', { className: 'so-group-inner' },
          h('div', { className: 'so-card-sub', style: { marginBottom: '8px' } }, t('updateAgents.sub')),
          agentNotice ? h('div', { className: 'so-status ' + (agentNotice.ok ? 'ok' : 'err') }, agentNotice.ok ? fmt(t('updateAgents.noticeSelect'), { agent: String(agentNotice.agent || '') }) : fmt(t('updateAgents.noticeSelectFailed'), { message: agentNotice.error || '' })) : null,
          h('div', { className: 'so-list' }, agents.map((agent) => {
            const available = agent.available === true;
            return h('div', { className: 'so-int so-int-node', key: 'update-agent:' + String(agent.id) },
              h('span', { className: 'so-dot ' + (agent.selected === true ? (available ? 'ok' : 'warn') : 'off') }),
              h('span', { className: 'so-int-name' }, agentLabel(agent)),
              agent.version ? h('span', { className: 'so-int-meta' }, String(agent.version)) : null,
              agent.selected === true ? h('span', { className: 'so-int-state on' }, t('updateAgents.current')) : null,
              agent.maturity === 'experimental' ? h('span', { className: 'so-int-state find' }, t('updateAgents.experimental')) : null,
              h('span', { className: 'so-int-state ' + (available ? 'on' : 'off') }, available ? t('updateAgents.available') : (agent.pending === true ? t('updateAgents.pending') : t('updateAgents.unavailable'))),
              agent.selected === true ? null : h('button', { type: 'button', className: 'so-btn so-btn-mini', disabled: agentBusy !== null, onClick: () => switchUpdateAgent(String(agent.id)) }, agentBusy === agent.id ? t('status.refreshing') : t('updateAgents.switch')),
              h('div', { className: 'so-int-desc' }, officerShell.localized(agent.description, t) || ''),
              agent.error ? h('div', { className: 'so-int-desc' }, String(agent.error)) : null,
            );
          })),
          h('div', { style: { marginTop: '10px' } },
            h('div', { className: 'so-card-sub', style: { marginBottom: '6px' } }, t('updateAgents.items') + ' (' + items.length + ')'),
            items.length === 0
              ? h('div', { className: 'so-empty' }, t('updateAgents.itemsNone'))
              : h('div', { className: 'so-list' }, items.map((item) => h('div', { className: 'so-int', key: 'update-agent-item:' + String(item.key) },
                  h('span', { className: 'so-int-name' }, String(item.name)),
                  h('span', { className: 'so-int-meta' }, String(item.from === null || item.from === undefined ? '—' : item.from) + ' → ' + String(item.to === null || item.to === undefined ? '—' : item.to)),
                  h('span', { className: 'so-int-state find' }, String(item.status || '')),
                  h('span', { className: 'so-int-state' }, fmt(t('updateAgents.sources'), { agents: (Array.isArray(item.agents) ? item.agents : []).join(', ') })),
                ))),
          ),
          tasks.length === 0 ? null : h('div', { style: { marginTop: '10px' } },
            h('div', { className: 'so-card-sub', style: { marginBottom: '6px' } }, t('updateAgents.tasks') + ' (' + tasks.length + ')'),
            h('div', { className: 'so-list' }, tasks.map((task) => {
              const lastResult = task.lastResult && typeof task.lastResult === 'object' ? task.lastResult : null;
              const exclude = task.details && Array.isArray(task.details.exclude) ? task.details.exclude : [];
              return h('div', { className: 'so-int so-int-node', key: 'update-agent-task:' + String(task.key) },
                h('span', { className: 'so-dot ' + (task.enabled === false ? 'off' : 'ok') }),
                h('span', { className: 'so-int-name' }, officerShell.localized(task.title, t) || String(task.taskId)),
                h('span', { className: 'so-int-state ' + (task.enabled === false ? 'off' : 'on') }, task.enabled === false ? t('updateAgents.taskDisabled') : t('updateAgents.taskEnabled')),
                h('div', { className: 'so-int-desc' }, fmt(t('updateAgents.taskSchedule'), { schedule: scheduleSummary(task.schedule) })),
                task.nextRunAt ? h('div', { className: 'so-int-desc' }, fmt(t('updateAgents.taskNext'), { time: String(task.nextRunAt) })) : null,
                task.lastRunAt ? h('div', { className: 'so-int-desc' }, fmt(t('updateAgents.taskLast'), { time: String(task.lastRunAt) })) : null,
                lastResult ? h('div', { className: 'so-int-desc' }, fmt(t('updateAgents.taskResult'), { status: String(lastResult.status || '—'), checked: Number(lastResult.checked) || 0, installed: Array.isArray(lastResult.installed) ? lastResult.installed.length : 0 })) : null,
                exclude.length > 0 ? h('div', { className: 'so-int-desc' }, fmt(t('updateAgents.taskExclude'), { list: exclude.join(', ') })) : null,
              );
            })),
          ),
          records.length === 0 ? null : h('div', { style: { marginTop: '10px' } },
            h('div', { className: 'so-card-sub', style: { marginBottom: '6px' } }, t('updateAgents.records') + ' (' + records.length + ')'),
            h('div', { className: 'so-list' }, records.slice(0, 10).map((record, index) => h('div', { className: 'so-int', key: 'update-agent-record:' + index },
              h('span', { className: 'so-int-name' }, String(record.name)),
              h('span', { className: 'so-int-meta' }, String(record.from || '—') + ' → ' + String(record.to || '—')),
              h('span', { className: 'so-int-state find' }, String(record.status || '')),
              h('span', { className: 'so-int-meta' }, String(record.at || '')),
              h('span', { className: 'so-int-state' }, String(record.agent || '')),
            ))),
          ),
          failures.length === 0 ? null : h('div', { style: { marginTop: '10px' } },
            h('div', { className: 'so-card-sub', style: { marginBottom: '6px' } }, t('updateAgents.failures') + ' (' + failures.length + ')'),
            h('div', { className: 'so-list' }, failures.map((failure) => h('div', { className: 'so-int', key: 'update-agent-failure:' + String(failure.key) },
              h('span', { className: 'so-int-name' }, String(failure.name || failure.key)),
              failure.version ? h('span', { className: 'so-int-meta' }, String(failure.version)) : null,
              h('span', { className: 'so-int-meta' }, String(failure.at || '')),
              h('span', { className: 'so-int-state' }, String(failure.agent || '')),
            ))),
          ),
          ),
          ),
        );
      })();
      const configFields = Array.isArray(data.config) ? data.config : [];
      const setConfigValue = async (key, value) => {
        setConfigBusy(key);
        setConfigNotice(null);
        try {
          const response = await fetch('/security-officer/api/config', {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ key, value }),
          });
          const body = await response.json().catch(() => null);
          if (!response.ok || !body || body.ok !== true) throw new Error((body && body.error) || ('HTTP ' + response.status));
          setConfigNotice({ ok: true, key });
          await load();
        } catch (error) {
          setConfigNotice({ ok: false, key, error: error instanceof Error ? error.message : String(error) });
        } finally {
          setConfigBusy(null);
        }
      };
      const configCard = configFields.length === 0 ? null : h(officerShell.ConfigCard, { t, fields: configFields, busyKey: configBusy, notice: configNotice, onSet: setConfigValue, labels: { title: t('config.title'), sub: t('config.sub') } });
      const last = data.lastUpdate;
      const updateCard = h('div', { className: 'so-card' },
        h('div', { className: 'so-card-head' }, h('span', { className: 'so-card-title' }, t('updates.title')), h('span', { className: 'so-card-sub' }, last ? last.capturedAt : '')),
        last
          ? h('div', { className: 'so-empty' },
              (last.action === 'scan' ? t('updates.scan') : last.action === 'update' ? t('updates.update') : last.action === 'full' ? t('updates.full') : last.action) +
              (last.error ? ' · ' + fmt(t('updates.error'), { message: last.error }) : ' · ' + fmt(t('updates.summary'), { available: (last.scanSummary && last.scanSummary.updateAvailable) || 0, updated: (last.updateSummary && last.updateSummary.updated) || 0, failed: (last.updateSummary && last.updateSummary.failed) || 0 })))
          : h('div', { className: 'so-empty' }, t('updates.none')),
        last ? renderUpdateEntries(last.updates) : null,
        last ? renderMechanismNotices(last.mechanisms) : null,
      );

      const backfillNotice = notice && notice.ok && notice.summary && notice.summary.kind === 'backfill'
        ? (notice.summary.mode === 'command'
            ? h('div', { className: 'so-status ok' }, h('div', null, fmt(t('backfill.sent'), { command: String(notice.summary.command || '') })))
            : h('div', { className: 'so-status ok' },
                h('div', null, fmt(t('backfill.notice'), { count: Number(notice.summary.count) || 0, total: Number(notice.summary.totalGaps) || 0 })),
                h('div', { className: 'so-card-sub', style: { marginTop: '4px' } }, t('backfill.commandsHint')),
                (Array.isArray(notice.summary.commands) ? notice.summary.commands : []).map((command, index) => h('code', { key: 'backfill-cmd-' + index, style: { display: 'block', marginTop: '2px' } }, String(command))),
              ))
        : null;
      const noticeNode = backfillNotice || (notice ? h('div', { className: 'so-status ' + (notice.ok ? 'ok' : 'err') },
        notice.ok ? String(notice.action || 'action') + ' · ' + fmt(t('updates.summary'), { available: (notice.summary && notice.summary.scan && notice.summary.scan.updateAvailable) || (notice.scan && notice.scan.updateAvailable) || 0, updated: (notice.summary && notice.summary.updates && notice.summary.updates.updated) || (notice.updates && notice.updates.updated) || 0, failed: (notice.summary && notice.summary.updates && notice.summary.updates.failed) || (notice.updates && notice.updates.failed) || 0 }) : fmt(t('updates.error'), { message: notice.error }),
      ) : null);
      const noticeMechanisms = notice && notice.ok ? renderMechanismNotices(notice.mechanisms) : null;
      const noticeUpdates = notice && notice.ok ? renderUpdateEntries(notice.updates) : null;
      const updateTargets = updateDialog && updateDialog.scan && Array.isArray(updateDialog.scan.bundles)
        ? updateDialog.scan.bundles.filter((bundle) => bundle && bundle.status === 'update-available' && bundle.latest && typeof bundle.latest.version === 'string')
        : [];
      const updateSelected = updateDialog && Array.isArray(updateDialog.selected) ? updateDialog.selected : [];
      const updateDialogNode = updateDialog ? h('div', { className: 'so-update-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('updates.dialog.title') },
        h('div', { className: 'so-update-dialog-card' },
          h('div', { className: 'so-update-dialog-head' },
            h('span', { className: 'so-card-title' }, t('updates.dialog.title')),
            h('button', { type: 'button', className: 'so-btn so-btn-mini', disabled: updateApplying, onClick: closeUpdateDialog }, t('updates.dialog.cancel')),
          ),
          h('div', { className: 'so-card-sub' }, t('updates.dialog.sub')),
          updateDialog.cached === true ? h('div', { className: 'so-status' }, t('updates.dialog.cachedHint')) : null,
          updateDialog.loading
            ? h('div', { className: 'so-status' }, h('span', { className: 'so-spin' }), t('updates.dialog.loading'))
            : h('div', { className: 'so-update-dialog-body' },
                updateTargets.length > 0 && updateSelected.length > 0 ? renderMechanismNotices(updateDialog.mechanisms) : null,
                updateTargets.length === 0
                  ? h('div', { className: 'so-empty' }, t('updates.dialog.empty'))
                  : h('div', { className: 'so-update-list' }, updateTargets.map((bundle) => {
                      const metaParts = [];
                      if (bundle.sourceKind === 'git' || (bundle.latest && typeof bundle.latest.spec === 'string')) {
                        const spec = bundle.latest && typeof bundle.latest.spec === 'string' ? bundle.latest.spec : String(bundle.source || '—');
                        metaParts.push(fmt(t('updates.meta.gitSpec'), { spec }));
                      } else if (bundle.registry) {
                        metaParts.push(fmt(t('updates.meta.registry'), { registry: String(bundle.registry) }));
                      } else {
                        metaParts.push(t('updates.meta.defaultRegistry'));
                      }
                      const candidateVersions = Array.isArray(bundle.candidates) ? bundle.candidates.map((candidate) => candidate && candidate.version).filter((version) => typeof version === 'string') : [];
                      if (candidateVersions.length > 0) metaParts.push(fmt(t('updates.meta.candidates'), { count: candidateVersions.length, versions: candidateVersions.slice(0, 6).join(', ') + (candidateVersions.length > 6 ? ' …' : '') }));
                      if (Number(bundle.omitted) > 0) metaParts.push(fmt(t('updates.meta.omitted'), { count: Number(bundle.omitted) }));
                      const attemptCount = Array.isArray(bundle.attempts) ? bundle.attempts.length : 0;
                      if (attemptCount > 0) metaParts.push(fmt(t('updates.meta.attempts'), { count: attemptCount }));
                      return h('label', { key: bundle.name, className: 'so-update-item' },
                        h('input', { type: 'checkbox', checked: updateSelected.includes(bundle.name), disabled: updateApplying, onChange: () => toggleUpdateTarget(bundle.name) }),
                        h('span', { className: 'so-update-main' },
                          h('span', { className: 'so-int-name' }, String(bundle.name)),
                          h('span', { className: 'so-int-meta' }, String(bundle.installedVersion ?? '—') + ' → ' + String(bundle.latest.version)),
                        ),
                        h('span', { className: 'so-update-detail' }, metaParts.join(' · ')),
                      );
                    })),
                updateDialog.error ? h('div', { className: 'so-status err' }, fmt(t('updates.error'), { message: updateDialog.error })) : null,
              ),
          h('div', { className: 'so-update-dialog-actions' },
            h('button', { type: 'button', className: 'so-btn', disabled: updateApplying, onClick: closeUpdateDialog }, t('updates.dialog.cancel')),
            h('button', { type: 'button', className: 'so-btn so-btn-primary', disabled: updateApplying || updateDialog.loading === true, onClick: confirmPluginUpdate },
              updateApplying ? t('updates.dialog.applying') : (updateSelected.length > 0 ? fmt(t('updates.dialog.confirm'), { count: updateSelected.length }) : t('updates.dialog.confirmCheck'))),
          ),
        ),
      ) : null;

      const privacyCount = anomalies.filter((item) => item && item.privacy === true).length;
      const anomaliesCard = anomalies.length === 0 ? null : h('div', { className: 'so-card so-collapsible' + (anomaliesOpen ? ' is-open' : '') },
        h('div', { className: 'so-card-head', style: { marginBottom: 0 } },
          h('button', { type: 'button', className: 'so-card-toggle', 'aria-expanded': anomaliesOpen, onClick: () => setAnomaliesOpen((value) => !value) },
            inventoryChevron,
            h('span', { className: 'so-card-title' }, t('anomalies.title')),
            h('span', { className: 'so-card-toggle-stats' }, fmt(t('anomalies.stats'), { total: anomalies.length, privacy: privacyCount })),
          ),
        ),
        h('div', { className: 'so-group-body', 'aria-hidden': !anomaliesOpen },
          h('div', { className: 'so-group-inner' },
            h('div', { style: { paddingTop: '10px' } },
              h('div', { className: 'so-card-sub', style: { marginBottom: '8px' } }, t('anomalies.sub')),
              airlockFallback,
              decisionNotice ? h('div', { className: 'so-status ' + (decisionNotice.ok ? 'ok' : 'err') }, fmt(t(decisionNotice.ok ? decisionDoneKey(decisionNotice.actionId) : 'decisions.actionFailed'), { name: decisionNotice.name, message: decisionNotice.error || '' })) : null,
              h('div', { className: 'so-list' }, anomalies.map((item) => {
                const version = item.version || '—';
                const reasons = Array.isArray(item.reasons) && item.reasons.length > 0 ? fmt(t('anomalies.reason'), { reason: item.reasons.join(' / ') }) : '';
                if (item.privacy === true) {
                  const matches = Array.isArray(item.matches) ? item.matches : [];
                  return h('div', { className: 'so-int so-int-node so-privacy', key: 'privacy:' + item.packageName },
                    h('span', { className: 'so-dot err' }),
                    h('span', { className: 'so-int-name' }, item.packageName),
                    h('span', { className: 'so-int-meta' }, version),
                    h('span', { className: 'so-int-state privacy' }, t('anomalies.privacyBadge')),
                    item.enabled === true ? h('span', { className: 'so-int-state on' }, t('anomalies.enabled')) : null,
                    h('div', { className: 'so-int-desc' }, (reasons ? reasons + '\n' : '') + t('anomalies.privacyNote')),
                    matches.length > 0 ? h('div', { className: 'so-privacy-matches' }, matches.map((match, index) => h('div', { className: 'so-privacy-match', key: index },
                      h('span', { className: 'so-match-loc' }, String(match.file || '—') + ':' + (match.line || '—') + ':' + (match.column || '—')),
                      h('span', { className: 'so-int-state privacy' }, match.label || match.type || 'secret'),
                      match.snippet ? h('code', { className: 'so-match-code' }, match.snippet) : null,
                    ))) : null,
                  );
                }
                return h('div', { className: 'so-int so-int-node', key: (item.provider || 'provider') + ':' + item.packageName },
                  h('span', { className: 'so-dot ' + (item.level === 'block' ? 'err' : 'warn') }),
                  h('span', { className: 'so-int-name' }, item.packageName),
                  h('span', { className: 'so-int-meta' }, version),
                  h('span', { className: 'so-int-state find' }, item.summary ? item.summary : fmt(t('anomalies.item'), { package: item.packageName, version, score: item.score ?? '—', level: item.level || '—' })),
                  h('span', { className: 'so-int-state on' }, t('anomalies.enabled')),
                  h('div', { className: 'so-int-desc' }, (reasons ? reasons + '\n' : '') + t('anomalies.note')),
                  renderDecisionActions(item),
                );
              })),
            ),
          ),
        ),
      );
      const recoveryAction = async (actionId, name) => {
        try {
          await fetch('/security-officer/api/action', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ actionId, params: { name } }) });
        } catch { /* ignore */ }
        await load();
      };
      const recoveryDecisions = data.recovery && Array.isArray(data.recovery.decisions) ? data.recovery.decisions : [];
      const decisionsCard = decisions.length === 0 && recoveryDecisions.length === 0 ? null : h('div', { className: 'so-card' },
        h('div', { className: 'so-card-head' }, h('span', { className: 'so-card-title' }, t('decisions.title')), h('span', { className: 'so-card-sub' }, t('decisions.sub'))),
        airlockFallback,
        decisionNotice ? h('div', { className: 'so-status ' + (decisionNotice.ok ? 'ok' : 'err') }, fmt(t(decisionNotice.ok ? decisionDoneKey(decisionNotice.actionId) : 'decisions.actionFailed'), { name: decisionNotice.name, message: decisionNotice.error || '' })) : null,
        h('div', { className: 'so-list' }, [...decisions.map((item) => {
          const version = item.version || '—';
          const reasons = Array.isArray(item.reasons) && item.reasons.length > 0 ? fmt(t('decisions.reason'), { reason: item.reasons.join(' / ') }) : '';
          return h('div', { className: 'so-int so-int-node', key: (item.provider || 'provider') + ':' + item.packageName },
            h('span', { className: 'so-dot warn' }),
            h('span', { className: 'so-int-name' }, item.packageName),
            h('span', { className: 'so-int-meta' }, version),
            h('span', { className: 'so-int-state find' }, item.summary ? item.summary : fmt(t('decisions.item'), { package: item.packageName, version, score: item.score ?? '—', level: item.level || '—' })),
            item.enabled === false ? h('span', { className: 'so-int-state find' }, t('decisions.disabled')) : null,
            h('div', { className: 'so-int-desc' }, (reasons ? reasons + '\n' : '') + t('decisions.confirm')),
            renderDecisionActions(item),
          );
        }), ...recoveryDecisions.map((decision) => h('div', { className: 'so-int so-int-node', key: 'recovery-decision:' + String(decision.key) },
          h('span', { className: 'so-dot err' }),
          h('span', { className: 'so-int-name' }, String(decision.name)),
          h('span', { className: 'so-int-meta' }, String(decision.from || '—') + ' → ' + String(decision.to || '—')),
          h('span', { className: 'so-int-state find' }, t('recovery.decisionBadge')),
          h('div', { className: 'so-int-desc' }, fmt(t('recovery.decision'), { name: String(decision.name), from: String(decision.from), to: String(decision.to) })),
          h('div', { className: 'so-decision-actions' },
            h('button', { type: 'button', className: 'so-btn so-btn-mini so-btn-primary', onClick: () => recoveryAction('recover', String(decision.name)) }, fmt(t('recovery.approve'), { from: String(decision.from) })),
            h('button', { type: 'button', className: 'so-btn so-btn-mini', onClick: () => recoveryAction('recover-dismiss', String(decision.name)) }, t('recovery.dismiss')),
          ),
        ))])
      );

      const patchInfo = data.checks && data.checks.patches ? data.checks.patches : null;
      const patchRecords = patchInfo && Array.isArray(patchInfo.patches) ? patchInfo.patches : [];
      const patchChannelEnabled = patchInfo ? patchInfo.enabled !== false : false;
      const patchLabel = (value) => officerShell.localized(value, t) || '';
      const renderPatchManualActions = (record) => {
        const manualActions = record && Array.isArray(record.actions) ? record.actions : [];
        if (manualActions.length === 0) return null;
        return h('div', { className: 'so-int-desc' },
          h('span', { className: 'so-card-sub' }, t('patches.manualActions')),
          manualActions.map((action) => {
            const label = patchLabel(action && action.label) || String(action && action.id || 'action');
            const detail = action && action.transport === 'manual-command' ? String(action.command || '') : String(action && action.url || '');
            return h('div', { key: action && action.id || label }, label + (detail ? ' · ' + detail : ''));
          }),
        );
      };
      const patchesCard = patchInfo === null ? null : h('div', { className: 'so-card so-collapsible' + (patchesOpen ? ' is-open' : '') },
        h('div', { className: 'so-card-head', style: { marginBottom: 0 } },
          h('button', { type: 'button', className: 'so-card-toggle', 'aria-expanded': patchesOpen, onClick: () => setPatchesOpen((value) => !value) },
            h('span', { className: 'so-group-chevron', 'aria-hidden': 'true' },
              h('svg', { viewBox: '0 0 16 16', width: '14', height: '14' },
                h('path', { d: 'M4.5 6.25 8 9.75l3.5-3.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' }),
              ),
            ),
            h('span', { className: 'so-card-title' }, t('patches.title')),
            h('span', { className: 'so-card-toggle-stats' }, patchChannelEnabled ? t('patches.channelOn') : t('patches.channelOff')),
          ),
        ),
        h('div', { className: 'so-group-body', 'aria-hidden': !patchesOpen },
          h('div', { className: 'so-group-inner' },
            h('div', { style: { paddingTop: '10px' } },
              h('div', { className: 'so-card-sub', style: { marginBottom: '8px' } }, t('patches.sub')),
              patchNotice ? h('div', { className: 'so-status ' + (patchNotice.ok ? 'ok' : 'err') }, fmt(t(patchNotice.ok ? 'patches.actionOk' : 'patches.actionFailed'), { id: patchNotice.id, message: patchNotice.error || '' })) : null,
              patchRecords.length === 0 ? h('div', { className: 'so-empty' }, t('patches.empty')) : h('div', { className: 'so-list' }, patchRecords.map((record) => {
          const status = record && record.status ? String(record.status) : 'unknown';
          const statusKey = 'patches.status.' + status;
          const statusText = t(statusKey) === statusKey ? t('patches.status.unknown') : t(statusKey);
          const metrics = record && Array.isArray(record.metrics) ? record.metrics : [];
          const controls = record && Array.isArray(record.controls) ? record.controls : [];
          const summaryText = patchLabel(record && record.summary);
          const source = record && record.source && typeof record.source === 'object' ? [record.source.root, record.source.relativePath].filter(Boolean).join('/') : '';
          return h('div', { className: 'so-int so-int-node so-patch', key: 'patch:' + String(record && record.id || 'unknown') },
            h('span', { className: 'so-dot ' + (status === 'enabled' ? 'ok' : status === 'degraded' ? 'warn' : status === 'disabled' ? 'off' : 'err') }),
            h('span', { className: 'so-int-name' }, String(record && record.targetPlugin || record && record.id || 'patch')),
            h('span', { className: 'so-int-meta' }, String(record && record.version || record && record.id || '')),
            h('span', { className: 'so-int-state privacy' }, t('patches.localBadge')),
            h('span', { className: 'so-int-state find' }, statusText),
            record && record.sha256 ? h('div', { className: 'so-card-sub' }, fmt(t('patches.sha'), { sha: String(record.sha256) })) : null,
            source ? h('div', { className: 'so-card-sub' }, fmt(t('patches.source'), { source })) : null,
            summaryText ? h('div', { className: 'so-int-desc' }, t('patches.summary') + ' ' + summaryText) : null,
            metrics.length > 0 ? h('div', { className: 'so-int-desc' }, t('patches.metrics') + ' ' + metrics.map((metric) => (patchLabel(metric && metric.label) || String(metric && metric.path || '')) + '=' + (metric && metric.value !== undefined ? String(metric.value) : '—')).join(' · ')) : null,
            renderPatchManualActions(record),
            controls.length > 0 ? h('div', { className: 'so-decision-actions' }, controls.map((control) => {
              const busyKey = control.id + ':' + String(control.params && control.params.id || '');
              const disabled = patchBusy !== null || busy !== null;
              return h('button', { key: control.id, type: 'button', className: 'so-btn so-btn-mini' + (control.tone === 'primary' ? ' so-btn-primary' : ''), disabled, onClick: () => runPatchControl(control) },
                patchBusy === busyKey ? t('patches.working') : (patchLabel(control.label) || control.id));
            })) : null,
          );
              })),
            ),
          ),
        ),
      );
      const privacyFindingCount = privacySignals.reduce((sum, signal) => sum + (signal && Array.isArray(signal.findings) ? signal.findings.length : 0), 0);
      const privacyCard = privacySignals.length === 0 ? null : h('div', { className: 'so-card' },
        h('div', { className: 'so-card-head' }, h('span', { className: 'so-card-title' }, t('privacy.title')), h('span', { className: 'so-card-sub' }, t('privacy.sub')), h('span', { className: 'so-card-toggle-stats' }, fmt(t('privacy.stats'), { packages: privacySignals.length, findings: privacyFindingCount }))),
        h('div', { className: 'so-list' }, privacySignals.map((signal) => {
          const findings = signal && Array.isArray(signal.findings) ? signal.findings : [];
          return h('div', { className: 'so-int so-int-node so-privacy', key: 'privacy-signal:' + signal.packageName },
            h('span', { className: 'so-dot err' }),
            h('span', { className: 'so-int-name' }, signal.packageName),
            h('span', { className: 'so-int-meta' }, signal.version || '—'),
            h('span', { className: 'so-int-state privacy' }, t('anomalies.privacyBadge')),
            signal.enabled === true ? h('span', { className: 'so-int-state on' }, t('anomalies.enabled')) : null,
            h('div', { className: 'so-int-desc' }, t('anomalies.privacyNote')),
            findings.length > 0 ? h('div', { className: 'so-privacy-matches' }, findings.map((match, index) => h('div', { className: 'so-privacy-match', key: index },
              h('span', { className: 'so-match-loc' }, String(match.file || '—') + ':' + (match.line || '—') + ':' + (match.column || '—')),
              h('span', { className: 'so-int-state privacy' }, match.label || match.type || 'secret'),
              match.snippet ? h('code', { className: 'so-match-code' }, redactSnippet(match.snippet)) : null,
            ))) : null,
          );
        })),
      );
      const privacyTestFindingCount = privacyTestSignals.reduce((sum, signal) => sum + (signal && Array.isArray(signal.findings) ? signal.findings.length : 0), 0);
      const privacyTestUnverifiedFindingCount = privacyTestUnverifiedSignals.reduce((sum, signal) => sum + (signal && Array.isArray(signal.findings) ? signal.findings.length : 0), 0);
      const privacyReviewCard = privacyTestUnverifiedSignals.length === 0 ? null : h('div', { className: 'so-card' },
        h('div', { className: 'so-card-head' }, h('span', { className: 'so-card-title' }, t('privacyReview.title')), h('span', { className: 'so-card-sub' }, t('privacyReview.sub')), h('span', { className: 'so-card-toggle-stats' }, fmt(t('privacyReview.stats'), { packages: privacyTestUnverifiedSignals.length, findings: privacyTestUnverifiedFindingCount }))),
        h('div', { className: 'so-list' }, privacyTestUnverifiedSignals.map((signal) => {
          const findings = signal && Array.isArray(signal.findings) ? signal.findings : [];
          return h('div', { className: 'so-int so-int-node so-privacy-review', key: 'privacy-review-signal:' + signal.packageName },
            h('span', { className: 'so-dot warn' }),
            h('span', { className: 'so-int-name' }, signal.packageName),
            h('span', { className: 'so-int-meta' }, signal.version || '—'),
            h('span', { className: 'so-int-state privacy-review' }, t('privacyReview.badge')),
            signal.enabled === true ? h('span', { className: 'so-int-state on' }, t('anomalies.enabled')) : null,
            h('div', { className: 'so-int-desc' }, t('privacyReview.note')),
            findings.length > 0 ? h('div', { className: 'so-privacy-matches' }, findings.map((match, index) => h('div', { className: 'so-privacy-match', key: index },
              h('span', { className: 'so-match-loc' }, String(match.file || '—') + ':' + (match.line || '—') + ':' + (match.column || '—')),
              h('span', { className: 'so-int-state privacy-review' }, match.label || match.type || 'secret'),
              match.snippet ? h('code', { className: 'so-match-code' }, redactSnippet(match.snippet)) : null,
            ))) : null,
          );
        })),
      );
      const privacyTestCard = privacyTestSignals.length === 0 ? null : h('div', { className: 'so-card so-collapsible' + (privacyTestOpen ? ' is-open' : '') },
        h('div', { className: 'so-card-head', style: { marginBottom: 0 } },
          h('button', { type: 'button', className: 'so-card-toggle', 'aria-expanded': privacyTestOpen, onClick: () => setPrivacyTestOpen((value) => !value) },
            inventoryChevron,
            h('span', { className: 'so-card-title' }, t('privacyTest.title')),
            h('span', { className: 'so-card-toggle-stats' }, fmt(t('privacyTest.stats'), { packages: privacyTestSignals.length, findings: privacyTestFindingCount })),
          ),
        ),
        h('div', { className: 'so-group-body', 'aria-hidden': !privacyTestOpen },
          h('div', { className: 'so-group-inner' },
            h('div', { style: { paddingTop: '10px' } },
              h('div', { className: 'so-card-sub', style: { marginBottom: '8px' } }, t('privacyTest.sub')),
              h('div', { className: 'so-int-desc', style: { marginBottom: '8px' } }, t('privacyTest.note')),
              h('div', { className: 'so-list' }, privacyTestSignals.map((signal) => {
                const findings = signal && Array.isArray(signal.findings) ? signal.findings : [];
                return h('div', { className: 'so-int so-int-node so-privacy-test', key: 'privacy-test-signal:' + signal.packageName },
                  h('span', { className: 'so-dot ok' }),
                  h('span', { className: 'so-int-name' }, signal.packageName),
                  h('span', { className: 'so-int-meta' }, signal.version || '—'),
                  h('span', { className: 'so-int-state privacy-test' }, t('privacyTest.badge')),
                  h('div', { className: 'so-privacy-matches' }, findings.map((match, index) => h('div', { className: 'so-privacy-match', key: index },
                    h('span', { className: 'so-match-loc' }, String(match.file || '—') + ':' + (match.line || '—') + ':' + (match.column || '—')),
                    h('span', { className: 'so-int-state privacy-test' }, match.label || match.type || 'secret'),
                    match.snippet ? h('code', { className: 'so-match-code' }, redactSnippet(match.snippet)) : null,
                  ))),
                );
              })),
            ),
          ),
        ),
      );
      const issuesCard = issues.length === 0 ? null : h(officerShell.IssuesPanel, {
        t,
        issues,
        labels: { title: t('issues.title'), sub: t('issues.sub'), stats: t('issues.stats'), item: t('issues.item') },
      });
      const safeCard = (key, title, node) => node === null || node === undefined ? null : h(officerShell.CardBoundary, { key, title, t }, node);

      return h('div', { className: panelClass },
        header,
        updateDialogNode,
        state.error ? h('div', { className: 'so-status err' }, fmt(t('status.error'), { message: state.error })) : null,
        versionScanPending ? h('div', { className: 'so-status' }, h('span', { className: 'so-spin' }), t('status.versionScan')) : null,
        noticeNode,
        noticeUpdates,
        noticeMechanisms,
        h('div', { className: 'so-grid' }, stats.map(([labelKey, value, hintKey, accent]) => h('div', { className: 'so-stat', key: labelKey, style: { '--so-accent': accent } },
          h('div', { className: 'so-stat-label' }, t(labelKey)),
          h('div', { className: 'so-stat-value' }, String(value)),
          h('div', { className: 'so-stat-hint' }, hintKey),
        ))),
        h('div', { className: 'so-main' }, safeCard('pulse', t('pulse.title'), pulseCard), safeCard('changelog', t('changelog.title'), h(PluginChangelogCard, { t, section: data.changelog }))),
        h('div', { className: 'so-main' }, safeCard('runtime', t('runtime.title'), runtimeCard), safeCard('host', t('host.title'), hostCard)),
        safeCard('decisions', t('decisions.title'), decisionsCard),
        safeCard('update-agents', t('updateAgents.title'), updateAgentCard),
        safeCard('anomalies', t('anomalies.title'), anomaliesCard),
        safeCard('issues', t('issues.title'), issuesCard),
        safeCard('release', t('release.title'), h(ReleaseNotesCard, { t })),
        safeCard('inventory', t('inventory.title'), inventoryCard),
        safeCard('local-check', t('localCheck.title'), localCheckCard),
        h('div', { className: 'so-main' }, safeCard('findings', t('findings.title'), findingsCard), h('div', { className: 'so-side' }, safeCard('integration', { zh: '集成联动', en: 'Integrations' }, integrationCard), safeCard('suggested', { zh: '建议安装', en: 'Suggested installs' }, suggestedCard), safeCard('updates', t('updates.title'), updateCard))),
        safeCard('patches', t('patches.title'), patchesCard),
        safeCard('config', t('config.title'), configCard),
        h('div', { className: 'so-ack' }, t('footer.ack')),
        h('div', { className: 'so-footer' },
          h('span', { className: 'so-card-sub' }, t('footer.mode')),
          h('span', { className: 'so-card-sub' }, fmt(t('footer.updated'), { time: data.capturedAt || '' })),
        ),
      );
    }

    function SidebarIcon({ size }) {
      const edge = typeof size === 'number' ? size : 18;
      return h('svg', { width: edge, height: edge, viewBox: '0 0 64 64', 'aria-hidden': 'true', style: { display: 'block' } },
        h('path', { d: 'M32 5 55 13v18c0 14.4-9.6 24.1-23 28C18.6 55.1 9 45.4 9 31V13z', fill: 'currentColor' }),
        h('path', { d: 'M21 32.5l7.6 7.6L43.5 24', fill: 'none', stroke: 'var(--dsw-alias-bg-layer-1, #151923)', strokeWidth: '5', strokeLinecap: 'round', strokeLinejoin: 'round' }),
      );
    }
    const inject = ['slots', 'locale', 'connection'];
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'security-officer: dictionaries');
      const t = ctx.locale.bind(NS);
      const rpcCall = async (method, payload) => {
        if (!ctx.connection || !ctx.connection.rpc || typeof ctx.connection.rpc.call !== 'function') throw new Error('Integration connection unavailable');
        const result = await ctx.connection.rpc.call('/api', method, payload);
        if (!result || result.ok !== true) throw new Error((result && result.error && result.error.message) || 'Integration request failed');
        return result.value;
      };
      const conversationPanel = (props) => SecurityOfficerPanel({ ...(props || {}), t: (props && props.t) || t, rpcCall, host: 'conversation' });
      const mainPanel = (props) => SecurityOfficerPanel({ ...(props || {}), t: (props && props.t) || t, rpcCall, host: 'main' });
      ctx.slots.inject('conversation.view', () => ctx.slots.register({
        name: 'conversation.view',
        id: 'security-officer',
        order: 21,
        label: () => t('view.label'),
        locale: NS,
      }, conversationPanel));
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: 'security-officer',
        locale: NS,
      }, mainPanel));
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: 'security-officer',
        order: 30,
        label: () => t('view.label'),
        locale: NS,
      }, SidebarIcon));
      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'security-officer-notices',
        order: 70,
        locale: NS,
      }, (props) => SecurityOfficerNotices({ ...(props || {}), t: (props && props.t) || t })));
    }
    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  },
});
