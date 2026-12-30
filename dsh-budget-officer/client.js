// Budget Officer browser half: conversation-view tab and global Harness panel.
window.__ModuleLoader__.load({
  id: '@dinwlooc/dsh-budget-officer',
  factory: (require) => {
    const module = { exports: {} };
    const exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });
    const react = require('react');
    const h = react.createElement;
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
    const NS = '@dinwlooc/dsh-budget-officer';
    const CACHE_KEY = 'dinwlooc.budget-officer.overview.v3';
    const AG_CACHE_KEY = 'dinwlooc.budget-officer.agquota.v1';

    const css = [
'.bo-panel{container-type:inline-size;flex:1 1 auto;align-self:stretch;display:flex;flex-direction:column;gap:14px;box-sizing:border-box;width:100%;max-width:none;height:100%;min-height:0;margin:0;overflow-y:auto;padding:18px 24px 32px;color:var(--dsw-alias-label-primary);background:radial-gradient(1100px 380px at 12% -8%, color-mix(in srgb, var(--dsw-alias-state-business-primary,#4f7cff) 12%, transparent), transparent 60%),linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-bg-layer-1) 88%, transparent), var(--dsw-alias-bg-layer-1));}',
'.bo-panel-main{height:auto;flex:1 1 0;min-height:0;padding-top:calc(18px + var(--dsh-frame-top-clearance, 0px));}',
'.bo-panel > *{flex:0 0 auto;}',
'.bo-hero{position:relative;display:flex;align-items:center;justify-content:space-between;gap:18px;padding:18px 20px;border:1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary,#4f7cff) 22%, var(--dsw-alias-border-default,#2b3245));border-radius:16px;background:radial-gradient(circle at 8% 0%, color-mix(in srgb, #8b5cf6 15%, transparent), transparent 44%),linear-gradient(120deg, color-mix(in srgb, #22d3ee 6%, transparent), transparent 58%),var(--dsw-alias-bg-layer-2,#151923);box-shadow:0 10px 30px color-mix(in srgb, #000 24%, transparent);overflow:hidden;}',
'.bo-hero::after{content:"";position:absolute;inset:-40% -10%;background:repeating-linear-gradient(115deg, transparent 0 18px, color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent) 18px 19px);pointer-events:none;opacity:.6;}',
'.bo-brand{display:flex;align-items:center;gap:14px;min-width:0;z-index:1;}',
'.bo-shield{width:46px;height:46px;filter:drop-shadow(0 0 12px color-mix(in srgb, #22d3ee 45%, transparent));flex:none;}',
'.bo-kicker{font-size:10px;letter-spacing:.18em;text-transform:uppercase;color:color-mix(in srgb, #22d3ee 78%, var(--dsw-alias-label-secondary));}',
'.bo-title{margin:2px 0 0;font-size:19px;font-weight:650;letter-spacing:.01em;}',
'.bo-sub{margin:3px 0 0;font-size:12px;color:var(--dsw-alias-label-secondary);line-height:1.45;}',
'.bo-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;z-index:1;}',
'.bo-btn{appearance:none;border:1px solid var(--dsw-alias-border-default,#30384b);background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 86%, transparent);color:var(--dsw-alias-label-primary);border-radius:9px;padding:7px 12px;font-size:12px;font-weight:550;cursor:pointer;transition:transform .16s ease, border-color .16s ease, background .16s ease;}',
'.bo-btn:hover:not(:disabled){transform:translateY(-1px);border-color:color-mix(in srgb, var(--dsw-alias-state-business-primary,#4f7cff) 55%, var(--dsw-alias-border-default));}',
'.bo-btn:disabled{opacity:.55;cursor:default;}',
'.bo-btn-primary{border-color:color-mix(in srgb, #22d3ee 52%, var(--dsw-alias-border-default));background:linear-gradient(135deg, color-mix(in srgb, #22d3ee 26%, var(--dsw-alias-bg-layer-3)), color-mix(in srgb, #8b5cf6 24%, var(--dsw-alias-bg-layer-3)));}',
'.bo-status{display:flex;align-items:center;gap:8px;padding:9px 12px;border-radius:10px;font-size:12px;border:1px solid var(--dsw-alias-border-default,#30384b);background:color-mix(in srgb, var(--dsw-alias-bg-layer-2,#151923) 80%, transparent);color:var(--dsw-alias-label-secondary);}',
'.bo-status.ok{border-color:color-mix(in srgb, #22c55e 40%, var(--dsw-alias-border-default));color:color-mix(in srgb, #86efac 82%, var(--dsw-alias-label-primary));}',
'.bo-status.err{border-color:color-mix(in srgb, #ef4444 45%, var(--dsw-alias-border-default));color:#fca5a5;}',
'.bo-refreshing{display:inline-flex;align-items:center;gap:6px;font-size:11px;color:var(--dsw-alias-label-tertiary);}',
'.bo-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;}',
'.bo-stat{position:relative;padding:12px 14px;border-radius:12px;border:1px solid var(--dsw-alias-border-default,#30384b);background:linear-gradient(160deg, color-mix(in srgb, var(--dsw-alias-bg-layer-2,#151923) 94%, transparent), var(--dsw-alias-bg-layer-1));overflow:hidden;}',
'.bo-stat::before{content:"";position:absolute;left:0;top:12px;bottom:12px;width:3px;border-radius:2px;background:var(--bo-accent, #4f7cff);}',
'.bo-stat-label{font-size:11px;color:var(--dsw-alias-label-secondary);}',
'.bo-stat-value{margin-top:2px;font-size:22px;font-weight:680;letter-spacing:-.02em;font-variant-numeric:tabular-nums;}',
'.bo-stat-hint{font-size:10px;color:var(--dsw-alias-label-tertiary);margin-top:2px;}',
      '.bo-main{display:grid;grid-template-columns:minmax(280px,1.05fr) minmax(280px,1fr);gap:12px;align-items:stretch;min-height:0;}',
      '.bo-main.bo-main-single{grid-template-columns:minmax(0,1fr);}',
      '.bo-changelog-wrap{position:relative;min-height:0;min-width:0;}',
      '.bo-changelog-wrap > .os-card{position:absolute;inset:0;display:flex;flex-direction:column;min-height:0;overflow:hidden;}',
      '.bo-changelog-wrap .os-group-body{flex:1 1 auto;min-height:0;overflow-y:auto;}',
'.bo-main > .bo-card{display:flex;flex-direction:column;min-height:0;max-height:480px;}',
      '.bo-main.bo-main-single > .bo-card{max-height:760px;}',
'.bo-card-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;padding-right:2px;}',
'.bo-inventory-scroll{max-height:420px;overflow-y:auto;padding-right:2px;}',
'.bo-card{padding:14px 16px;border-radius:14px;border:1px solid var(--dsw-alias-border-default,#30384b);background:color-mix(in srgb, var(--dsw-alias-bg-layer-2,#151923) 88%, transparent);min-width:0;}',
'.bo-card-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:10px;}',
'.bo-card-title{font-size:13px;font-weight:620;letter-spacing:.01em;}',
'.bo-card-sub{font-size:11px;color:var(--dsw-alias-label-tertiary);}',
'.bo-pulse{display:flex;align-items:center;gap:18px;flex-wrap:wrap;}',
'.bo-gauge-wrap{position:relative;width:126px;height:126px;flex:none;}',
'.bo-gauge{width:126px;height:126px;display:block;}',
'.bo-gauge-track{stroke:color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 70%, transparent);}',
'.bo-gauge-arc{transition:stroke-dashoffset .6s cubic-bezier(.22,1,.36,1);}',
'.bo-gauges{display:flex;align-items:center;gap:12px;flex-wrap:wrap;}',
'.bo-gauge-center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0;}',
'.bo-gauge-num{font-size:26px;font-weight:700;letter-spacing:-.04em;font-variant-numeric:tabular-nums;}',
'.bo-gauge-cap{font-size:10px;color:var(--dsw-alias-label-tertiary);text-transform:uppercase;letter-spacing:.12em;}',
'.bo-bars{flex:1;min-width:170px;display:flex;flex-direction:column;gap:7px;}',
'.bo-bar-row{display:grid;grid-template-columns:74px 1fr 22px;align-items:center;gap:8px;font-size:11px;}',
'.bo-bar-name{color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
'.bo-bar-track{height:7px;border-radius:999px;background:color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 50%, transparent);overflow:hidden;}',
'.bo-bar-fill{height:100%;border-radius:inherit;background:linear-gradient(90deg,#22d3ee,#818cf8);transition:width .45s ease;}',
'.bo-bar-net{background:linear-gradient(90deg,#38bdf8,#818cf8);}.bo-bar-shell{background:linear-gradient(90deg,#fb923c,#f472b6);}.bo-bar-fs{background:linear-gradient(90deg,#34d399,#22d3ee);}.bo-bar-env{background:linear-gradient(90deg,#facc15,#fb923c);}.bo-bar-eval{background:linear-gradient(90deg,#f472b6,#a855f7);}',
'.bo-bar-num{text-align:right;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary);}',
'.bo-list{display:flex;flex-direction:column;gap:7px;}',
'.bo-int{display:flex;align-items:center;gap:8px;padding:7px 9px;border-radius:9px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 55%, transparent);font-size:12px;}',
'.bo-int-node{flex-wrap:wrap;}',
'.bo-int.has-chart{flex-wrap:wrap;}',
'.bo-dim-chart{flex:0 0 auto;width:100%;max-width:100%;min-width:0;box-sizing:border-box;display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;padding-left:16px;margin-top:2px;}',
'.bo-dim-summary{flex:none;font-size:10px;font-weight:650;padding:1px 6px;border-radius:999px;border:1px solid color-mix(in srgb, #22d3ee 42%, var(--dsw-alias-border-default));color:color-mix(in srgb, #67e8f9 72%, var(--dsw-alias-label-primary));font-variant-numeric:tabular-nums;}',
'.bo-dim-items{flex:1 1 100%;width:100%;min-width:0;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;}',
'.bo-dim-item{display:flex;flex-direction:column;gap:2px;min-width:0;}',
'.bo-dim-name{font-size:9px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
'.bo-dim-track{height:4px;border-radius:999px;background:color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 55%, transparent);overflow:hidden;}',
'.bo-dim-fill{height:100%;border-radius:inherit;background:linear-gradient(90deg,#22d3ee,#818cf8);}',
'.bo-dim-fill.bad{background:linear-gradient(90deg,#f59e0b,#ef4444);}',
'.bo-dim-val{font-size:9px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;}',
'.bo-int-desc{flex-basis:100%;font-size:10px;line-height:1.5;color:var(--dsw-alias-label-tertiary);padding-left:16px;white-space:pre-line;}',
'.bo-decision-actions{flex-basis:100%;display:flex;justify-content:flex-end;gap:6px;flex-wrap:wrap;}',
'.bo-link{color:color-mix(in srgb,#67e8f9 78%, var(--dsw-alias-label-primary));text-decoration:underline;margin-left:4px;}',
'.bo-card-toggle{appearance:none;width:100%;display:flex;align-items:center;gap:9px;padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;}',
'.bo-card-toggle:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4f7cff);outline-offset:3px;border-radius:8px;}',
'.bo-collapsible .bo-card-toggle .bo-group-chevron{transition:transform .24s cubic-bezier(.22,1,.36,1), color .2s ease;}',
'.bo-collapsible.is-open .bo-card-toggle .bo-group-chevron{transform:rotate(90deg);color:var(--dsw-alias-state-business-primary,#4f7cff);}',
'.bo-collapsible > .bo-group-body{display:grid;grid-template-rows:0fr;opacity:0;overflow:hidden;transition:grid-template-rows .28s cubic-bezier(.22,1,.36,1), opacity .2s ease;}',
'.bo-collapsible.is-open > .bo-group-body{grid-template-rows:1fr;opacity:1;}',
'.bo-collapsible > .bo-group-body > .bo-group-inner{min-height:0;overflow:hidden;padding-top:10px;}',
'.bo-card-toggle-stats{font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;text-align:right;}',
      '.bo-rec-note{font-size:10px;color:var(--dsw-alias-label-tertiary);line-height:1.5;}',
'.bo-int-data{flex-basis:100%;font-size:10px;line-height:1.5;color:var(--dsw-alias-label-secondary);padding-left:16px;white-space:pre-line;}',
'.bo-int-cap{font-size:9px;padding:1px 6px;border-radius:999px;border:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 70%, transparent);color:var(--dsw-alias-label-tertiary);white-space:nowrap;}',
'.bo-release-list{display:flex;flex-direction:column;gap:8px;max-height:240px;overflow-y:auto;padding-right:2px;}',
'.bo-release{border:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 65%, transparent);border-radius:11px;padding:9px 11px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 42%, transparent);}',
'.bo-release.has-risk{border-color:color-mix(in srgb, #ef4444 45%, var(--dsw-alias-border-default));}',
'.bo-release-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11px;}',
'.bo-release-tag{font-weight:650;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;}',
'.bo-release-date{font-size:10px;color:var(--dsw-alias-label-tertiary);}',
'.bo-release-latest{font-size:9px;padding:1px 6px;border-radius:999px;border:1px solid color-mix(in srgb, #22d3ee 42%, var(--dsw-alias-border-default));color:color-mix(in srgb, #67e8f9 72%, var(--dsw-alias-label-primary));}',
'.bo-release-risk{font-size:9px;padding:1px 6px;border-radius:999px;border:1px solid color-mix(in srgb, #ef4444 50%, var(--dsw-alias-border-default));background:color-mix(in srgb, #ef4444 14%, transparent);color:color-mix(in srgb, #fca5a5 78%, var(--dsw-alias-label-primary));}',
'.bo-release-bullets{margin:6px 0 0;padding-left:16px;font-size:11px;line-height:1.55;color:var(--dsw-alias-label-secondary);}',
'.bo-release-bullets li.risk{color:#fca5a5;}',
'.bo-release-meta{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:9px;}',
'.bo-btn-mini{padding:2px 8px;font-size:10px;border-radius:999px;}',
'.bo-dot{width:8px;height:8px;border-radius:50%;flex:none;background:#64748b;box-shadow:0 0 0 3px color-mix(in srgb, #64748b 18%, transparent);}',
'.bo-dot.ok{background:#22c55e;box-shadow:0 0 0 3px color-mix(in srgb, #22c55e 20%, transparent);}.bo-dot.warn{background:#f59e0b;box-shadow:0 0 0 3px color-mix(in srgb, #f59e0b 20%, transparent);}',
'.bo-int-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;}',
'.bo-int-meta{font-size:10px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;}',
'.bo-int-state{font-size:10px;padding:1px 6px;border-radius:999px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-1) 75%, transparent);color:var(--dsw-alias-label-secondary);}',
'.bo-empty{font-size:12px;color:var(--dsw-alias-label-tertiary);padding:8px 0;}',
'.bo-finding{border:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 75%, transparent);border-radius:999px;padding:8px 12px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 42%, transparent);transition:border-radius .2s ease, background .2s ease;}',
'.bo-finding.is-open{border-radius:14px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 55%, transparent);}',
'.bo-finding + .bo-finding{margin-top:8px;}',
'.bo-finding-toggle{appearance:none;width:100%;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;}',
'.bo-finding-toggle:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4f7cff);outline-offset:3px;border-radius:8px;}',
'.bo-finding-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;}',
'.bo-finding-name{font-size:12px;font-weight:600;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;}',
'.bo-finding-ver{font-size:10px;color:var(--dsw-alias-label-tertiary);}',
'.bo-chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:7px;}',
'.bo-finding-toggle .bo-chips{margin-top:0;flex:1 1 auto;}',
'.bo-finding-chevron{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;flex:none;color:var(--dsw-alias-label-secondary);background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 48%, transparent);transition:transform .24s cubic-bezier(.22,1,.36,1), color .2s ease;}',
'.bo-finding.is-open .bo-finding-chevron{transform:rotate(90deg);color:var(--dsw-alias-state-business-primary,#4f7cff);}',
'.bo-finding-body{display:grid;grid-template-rows:0fr;opacity:0;overflow:hidden;transition:grid-template-rows .26s cubic-bezier(.22,1,.36,1), opacity .2s ease;}',
'.bo-finding.is-open .bo-finding-body{grid-template-rows:1fr;opacity:1;}',
'.bo-finding-inner{min-height:0;overflow:hidden;}',
'.bo-chip{font-size:10px;padding:2px 7px;border-radius:999px;border:1px solid color-mix(in srgb, #f59e0b 32%, var(--dsw-alias-border-default));background:color-mix(in srgb, #f59e0b 10%, transparent);color:color-mix(in srgb, #fde68a 60%, var(--dsw-alias-label-primary));}',
'.bo-chip.high{border-color:color-mix(in srgb, #ef4444 50%, var(--dsw-alias-border-default));background:color-mix(in srgb, #ef4444 14%, transparent);color:color-mix(in srgb, #fca5a5 78%, var(--dsw-alias-label-primary));}',
'.bo-files{margin-top:6px;font-size:10px;line-height:1.5;color:var(--dsw-alias-label-tertiary);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-word;}',
'.bo-errors{margin:6px 0 0;padding-left:16px;font-size:11px;color:#fca5a5;}',
'.bo-side{display:flex;flex-direction:column;gap:12px;min-width:0;min-height:0;max-height:480px;overflow-y:auto;padding-right:2px;}',
'.bo-inv-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(380px,1fr));gap:7px;}',
'.bo-groups{display:flex;flex-direction:column;gap:8px;}',
'.bo-group{border:0;border-radius:0;background:transparent;overflow:visible;}',
'.bo-group-toggle{appearance:none;width:100%;display:flex;align-items:center;gap:9px;padding:9px 14px;border:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 40%, transparent);border-radius:999px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-2,#151923) 58%, transparent);color:var(--dsw-alias-label-primary);font:inherit;cursor:pointer;text-align:left;transition:background .2s ease, border-color .2s ease, box-shadow .2s ease;}',
'.bo-group-toggle:hover{background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 64%, transparent);border-color:color-mix(in srgb, var(--dsw-alias-state-business-primary,#4f7cff) 30%, var(--dsw-alias-border-default,#30384b));}',
'.bo-group.is-open .bo-group-toggle{background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 46%, transparent);border-color:color-mix(in srgb, var(--dsw-alias-state-business-primary,#4f7cff) 24%, var(--dsw-alias-border-default,#30384b));}',
'.bo-group-toggle:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4f7cff);outline-offset:2px;}',
'.bo-group-chevron{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;flex:none;color:var(--dsw-alias-label-secondary);background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 48%, transparent);transition:transform .24s cubic-bezier(.22,1,.36,1), color .2s ease, background .2s ease;}',
'.bo-group.is-open .bo-group-chevron{transform:rotate(90deg);color:var(--dsw-alias-state-business-primary,#4f7cff);}',
'.bo-group-title{flex:1;min-width:0;font-size:13px;font-weight:620;letter-spacing:.01em;line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
'.bo-group-count{flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 44%, transparent);padding:2px 8px;border-radius:999px;}',
'.bo-group-body{display:grid;grid-template-rows:0fr;opacity:0;overflow:hidden;transition:grid-template-rows .28s cubic-bezier(.22,1,.36,1), opacity .2s ease;}',
'.bo-group.is-open .bo-group-body{grid-template-rows:1fr;opacity:1;}',
'.bo-group-inner{min-height:0;overflow:hidden;}',
'.bo-group-pad{padding:8px 4px 2px;}',
'.bo-inv-row{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border-radius:10px;border:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 62%, transparent);background:linear-gradient(150deg, color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 55%, transparent), color-mix(in srgb, var(--dsw-alias-bg-layer-1) 70%, transparent));min-width:0;}',
'.bo-inv-main{flex:1;min-width:0;}',
'.bo-inv-name{font-size:11px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
'.bo-inv-meta{font-size:10px;color:var(--dsw-alias-label-tertiary);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
'.bo-inv-item{flex-direction:column;align-items:stretch;flex-wrap:nowrap;gap:5px;min-width:0;max-width:100%;box-sizing:border-box;}',
'.bo-inv-head{display:flex;align-items:center;gap:8px;min-width:0;}',
'.bo-inv-details{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;padding-left:16px;min-width:0;}',
'.bo-inv-badges{display:flex;flex-wrap:wrap;gap:4px;justify-content:flex-start;}',
'.bo-badge{font-size:9px;line-height:1.4;padding:1px 5px;border-radius:999px;border:1px solid var(--dsw-alias-border-default,#30384b);color:var(--dsw-alias-label-secondary);background:color-mix(in srgb, var(--dsw-alias-bg-layer-1) 70%, transparent);white-space:nowrap;}',
'.bo-badge-on{border-color:color-mix(in srgb,#22c55e 40%, var(--dsw-alias-border-default));color:color-mix(in srgb,#86efac 70%, var(--dsw-alias-label-primary));}',
'.bo-badge-upd{border-color:color-mix(in srgb,#22d3ee 42%, var(--dsw-alias-border-default));color:color-mix(in srgb,#67e8f9 68%, var(--dsw-alias-label-primary));}',
'.bo-badge-find{border-color:color-mix(in srgb,#f59e0b 42%, var(--dsw-alias-border-default));color:color-mix(in srgb,#fde68a 68%, var(--dsw-alias-label-primary));}',
'.bo-int-state.on{border:1px solid color-mix(in srgb,#22c55e 40%, var(--dsw-alias-border-default));color:color-mix(in srgb,#86efac 72%, var(--dsw-alias-label-primary));}',
'.bo-int-state.upd{border:1px solid color-mix(in srgb,#22d3ee 42%, var(--dsw-alias-border-default));color:color-mix(in srgb,#67e8f9 72%, var(--dsw-alias-label-primary));}',
'.bo-int-state.find{border:1px solid color-mix(in srgb,#f59e0b 42%, var(--dsw-alias-border-default));color:color-mix(in srgb,#fde68a 72%, var(--dsw-alias-label-primary));}',
'.bo-int-state.err{border:1px solid color-mix(in srgb,#ef4444 45%, var(--dsw-alias-border-default));color:color-mix(in srgb,#fca5a5 78%, var(--dsw-alias-label-primary));}',
'.bo-int-state.privacy{border:1px solid #ef4444;background:color-mix(in srgb,#ef4444 26%, transparent);color:#fecaca;font-weight:700;}',
'.bo-int.bo-privacy{border:1px solid #ef4444;background:color-mix(in srgb,#ef4444 14%, var(--dsw-alias-bg-layer-3,#1d2330));box-shadow:0 0 0 1px color-mix(in srgb,#ef4444 38%, transparent),0 0 14px color-mix(in srgb,#ef4444 20%, transparent);}',
'.bo-int.bo-privacy .bo-int-name{color:#fca5a5;font-weight:700;}',
'.bo-int.bo-privacy .bo-dot.err{background:#ff3b3b;box-shadow:0 0 0 4px color-mix(in srgb,#ff3b3b 28%, transparent),0 0 8px color-mix(in srgb,#ff3b3b 55%, transparent);}',
'.bo-privacy-matches{flex-basis:100%;display:flex;flex-direction:column;gap:4px;padding-left:16px;}',
'.bo-privacy-match{display:flex;align-items:center;gap:7px;flex-wrap:wrap;font-size:10px;color:#fecaca;}',
'.bo-inv-item.bo-has-privacy{border-color:#ef4444;background:color-mix(in srgb,#ef4444 10%, var(--dsw-alias-bg-layer-3,#1d2330));}',
'.bo-int-capsule{flex-direction:column;align-items:stretch;gap:0;padding:0;overflow:hidden;}',
'.bo-int-capsule-head{appearance:none;width:100%;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 9px;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;}',
'.bo-int-capsule-head:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4f7cff);outline-offset:-2px;border-radius:8px;}',
'.bo-int-capsule-head .bo-group-chevron{transition:transform .24s cubic-bezier(.22,1,.36,1), color .2s ease;}',
'.bo-int-capsule.is-open .bo-int-capsule-head .bo-group-chevron{transform:rotate(90deg);color:var(--dsw-alias-state-business-primary,#4f7cff);}',
'.bo-int-capsule-body{display:grid;grid-template-rows:0fr;opacity:0;overflow:hidden;transition:grid-template-rows .26s cubic-bezier(.22,1,.36,1), opacity .2s ease;}',
'.bo-int-capsule.is-open .bo-int-capsule-body{grid-template-rows:1fr;opacity:1;}',
'.bo-int-capsule-inner{min-height:0;overflow:hidden;padding:0 9px 8px 35px;display:flex;flex-direction:column;gap:4px;}',
'.bo-int-capsule-inner .bo-int-desc,.bo-int-capsule-inner .bo-int-data{padding-left:0;}',
'.bo-match-head{margin-top:8px;font-size:10px;color:var(--dsw-alias-label-secondary);}',
'.bo-matches{margin-top:5px;display:flex;flex-direction:column;gap:4px;}',
'.bo-match{display:flex;align-items:center;gap:7px;flex-wrap:wrap;font-size:10px;padding:4px 7px;border-radius:7px;background:color-mix(in srgb, var(--dsw-alias-bg-layer-1) 60%, transparent);}',
'.bo-match-loc{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--dsw-alias-label-secondary);word-break:break-all;}',
'.bo-match-code{flex:1 1 100%;min-width:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:9px;color:var(--dsw-alias-label-tertiary);white-space:pre-wrap;word-break:break-word;}',
'.bo-dot.err{background:#ef4444;box-shadow:0 0 0 3px color-mix(in srgb, #ef4444 20%, transparent);}',
'.bo-legend{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:0 2px 9px;font-size:10px;color:var(--dsw-alias-label-tertiary);}',
'.bo-legend-item{display:inline-flex;align-items:center;gap:5px;white-space:nowrap;}',
'.bo-legend .bo-dot{width:7px;height:7px;box-shadow:none;}',
'.bo-group-toggle .bo-group-count{max-width:70%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
'.bo-footer{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:10px;color:var(--dsw-alias-label-tertiary);padding:2px 2px 0;}',
'.bo-ack{font-size:10px;line-height:1.6;color:var(--dsw-alias-label-tertiary);padding:8px 2px 0;border-top:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 45%, transparent);}',
'.bo-spin{display:inline-block;width:11px;height:11px;border-radius:50%;border:2px solid color-mix(in srgb, currentColor 25%, transparent);border-top-color:currentColor;animation:bo-spin .8s linear infinite;}',
'@keyframes bo-spin{to{transform:rotate(360deg)}}',
'@keyframes bo-pulse{0%,100%{opacity:.45}50%{opacity:1}}',
'@container (max-width:760px){.bo-grid{grid-template-columns:repeat(2,minmax(0,1fr));}.bo-main{grid-template-columns:1fr;}}',
'@media (max-width:640px){.bo-hero{align-items:flex-start;flex-direction:column;}.bo-grid{grid-template-columns:1fr;}.bo-actions{justify-content:flex-start;}}',
      '.bo-form{display:grid;grid-template-columns:minmax(90px,1fr) 120px 170px;gap:8px;align-items:end;}',
      '.bo-field{display:flex;flex-direction:column;gap:4px;font-size:11px;color:var(--dsw-alias-label-secondary);}',
      '.bo-input{width:100%;box-sizing:border-box;border-radius:8px;border:1px solid var(--dsw-alias-border-default,#30384b);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);padding:6px 8px;font-size:12px;}',
      '.bo-actions-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center;}',
      '.bo-fund-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px;margin-top:8px;}',
      '.bo-fund-card{border:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 72%, transparent);border-radius:12px;padding:10px 12px;background:linear-gradient(155deg, color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 52%, transparent), color-mix(in srgb, var(--dsw-alias-bg-layer-1) 82%, transparent));display:flex;flex-direction:column;gap:8px;min-width:0;}',
      '.bo-fund-card-head{display:flex;align-items:center;justify-content:space-between;gap:8px;}',
      '.bo-fund-card-title{font-size:12px;font-weight:620;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.bo-fund-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;}',
      '.bo-fund-grid .bo-field-full{grid-column:1 / -1;}',
      '.bo-bar{height:6px;border-radius:999px;background:color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 70%, transparent);overflow:hidden;flex:1;min-width:60px;}',
      '.bo-bar-fill.warn{background:linear-gradient(90deg,#f59e0b,#f97316);}',
      '.bo-bar-fill.bad{background:linear-gradient(90deg,#ef4444,#f43f5e);}',
      '.bo-model-row{display:grid;grid-template-columns:minmax(0,1fr) 92px 110px;gap:8px;align-items:center;font-size:11px;padding:4px 0;}',
      '.bo-spark{display:flex;align-items:flex-end;gap:3px;height:72px;padding-top:6px;}',
      '.bo-spark-bar{flex:1;min-width:4px;border-radius:3px 3px 0 0;background:linear-gradient(180deg,color-mix(in srgb,#22d3ee 80%, transparent),color-mix(in srgb,#4f7cff 50%, transparent));}',
      '.bo-chart-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:8px 0 4px;}',
      '.bo-chart{border:1px solid color-mix(in srgb,var(--dsw-alias-border-default,#2b3245) 70%,transparent);border-radius:10px;padding:8px 10px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-2,#151923) 60%,transparent);}',
      '.bo-chart-head{display:flex;justify-content:space-between;gap:8px;font-size:11px;color:var(--dsw-alias-label-secondary,#9aa4b8);margin-bottom:4px;}',
      '.bo-chart-axis{display:flex;justify-content:space-between;font-size:10px;color:var(--dsw-alias-label-tertiary,#6b7488);margin-top:2px;}',
      '.bo-chart-bars{display:flex;align-items:flex-end;gap:2px;height:64px;}',
      '.bo-chart-bar{flex:1;min-width:2px;border-radius:2px 2px 0 0;opacity:.88;}',
      '.bo-chart-bar.usage{background:linear-gradient(180deg,#22d3ee,#4f7cff);}',
      '.bo-chart-bar.cost{background:linear-gradient(180deg,#f59e0b,#ef4444);}',
      '.bo-cost-plot{display:grid;grid-template-columns:auto minmax(0,1fr);column-gap:8px;align-items:start;margin:8px 0 2px;}',
      '.bo-cost-yaxis{display:flex;flex-direction:column;justify-content:space-between;align-items:flex-end;height:200px;font-size:10px;line-height:1;color:var(--dsw-alias-label-tertiary,#6b7488);font-variant-numeric:tabular-nums;white-space:nowrap;}',
      '.bo-cost-main{min-width:0;}',
      '.bo-cost-bars{height:200px;align-items:flex-end;border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-border-default,#30384b) 55%,transparent);background:linear-gradient(to top, transparent calc(50% - 0.5px), color-mix(in srgb,var(--dsw-alias-border-default,#30384b) 32%,transparent) calc(50% - 0.5px), color-mix(in srgb,var(--dsw-alias-border-default,#30384b) 32%,transparent) calc(50% + 0.5px), transparent calc(50% + 0.5px));}',
      '.bo-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 0;border-bottom:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 45%, transparent);font-size:12px;}',
      '.bo-row:last-child{border-bottom:0;}',
      '.bo-name{font-weight:560;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.bo-meta{font-size:11px;color:var(--dsw-alias-label-tertiary);}',
      '.bo-rec-row{display:flex;flex-direction:column;gap:4px;}',
      '.bo-rec-grant{border-top:1px dashed color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 62%, transparent);margin-top:8px;padding-top:8px;}',
      '.bo-rec-grant-form{display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;margin-top:6px;}',
      '.bo-rec-grant-form .bo-field{min-width:110px;}',
      '.bo-rec-head{display:flex;align-items:center;gap:7px;width:100%;}',
      '.bo-rec-toggle{appearance:none;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;border:0;padding:0;background:color-mix(in srgb, var(--dsw-alias-bg-layer-3,#1d2330) 48%, transparent);color:var(--dsw-alias-label-secondary);cursor:pointer;flex:none;transition:transform .2s ease;}',
      '.bo-rec-toggle.is-open{transform:rotate(90deg);}',
      '.bo-rec-children{display:flex;flex-direction:column;gap:6px;margin:4px 0 2px 18px;padding-left:10px;border-left:1px solid color-mix(in srgb, var(--dsw-alias-border-default,#30384b) 55%, transparent);}',
      '.bo-rec-ring{flex:none;width:22px;height:22px;border-radius:50%;background:conic-gradient(#22d3ee 0 100%);box-shadow:inset 0 0 0 3px color-mix(in srgb, var(--dsw-alias-bg-layer-2,#151923) 88%, transparent);}',
      '.bo-rec-ring-wrap{position:relative;flex:none;width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;}',
      '.bo-rec-ring-hole{position:absolute;inset:5px;border-radius:50%;background:var(--dsw-alias-bg-layer-2,#151923);}',
      '.bo-rec-badge{font-size:9px;padding:1px 6px;border-radius:999px;border:1px solid color-mix(in srgb, #22d3ee 42%, var(--dsw-alias-border-default));color:color-mix(in srgb, #67e8f9 72%, var(--dsw-alias-label-primary));white-space:nowrap;}',
      '.bo-rec-bar{position:relative;}',
      '.bo-rec-tick{position:absolute;top:-2px;bottom:-2px;width:2px;border-radius:1px;background:color-mix(in srgb,#f59e0b 82%,transparent);opacity:.9;}',
      '.bo-rec-tick.reached{background:#ef4444;}',
      '.bo-rec-thresholds{display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:10px;color:var(--dsw-alias-label-tertiary);margin-top:3px;}',
      '.bo-rec-details{display:flex;flex-direction:column;gap:4px;padding:2px 0 4px 25px;}',
      '.bo-rec-detail{font-size:10px;line-height:1.5;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;}',
      '.bo-rec-threshold{font-size:9px;padding:1px 6px;border-radius:999px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-default,#30384b) 75%,transparent);white-space:nowrap;font-variant-numeric:tabular-nums;}',
      '.bo-rec-threshold.reached{border-color:color-mix(in srgb,#ef4444 55%,var(--dsw-alias-border-default));color:#fca5a5;}',
      '.bo-rec-remain{font-weight:650;color:color-mix(in srgb,#67e8f9 78%,var(--dsw-alias-label-primary));font-variant-numeric:tabular-nums;}',
      '.bo-rec-remain.over{color:#fca5a5;}',
      '.bo-qgroup{border:0;border-radius:0;background:transparent;padding:10px 0 0;border-top:0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb,var(--dsw-alias-border-default,#30384b) 55%,transparent));}',
      '.bo-qgroup:first-child{border-top:0;padding-top:0;}',
      '.bo-qnested{display:flex;flex-direction:column;gap:0;margin:8px 0 2px 18px;padding-left:12px;border-left:0.5px solid var(--dsw-alias-border-l2, color-mix(in srgb,var(--dsw-alias-border-default,#30384b) 55%,transparent));}',
      '.bo-qnested > .bo-qgroup{padding-top:8px;}',
      '.bo-qnested > .bo-qgroup:first-child{border-top:0;padding-top:0;}',
      '.bo-qgroup-head{appearance:none;width:100%;display:flex;align-items:center;gap:8px;border:0;background:transparent;color:inherit;font:inherit;font-size:12px;line-height:18px;text-align:left;cursor:pointer;padding:0;}',
      '.bo-qgroup-name{font-weight:500;color:var(--dsw-alias-label-primary,#e6edf7);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.bo-qgroup-summary{flex:1;text-align:right;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#6b7488);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.bo-qgroup-chevron{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;flex:none;color:var(--dsw-alias-label-secondary);background:transparent;transition:transform .2s ease;}',
      '.bo-qgroup.is-open .bo-qgroup-chevron{transform:rotate(90deg);}',
      '.bo-qgroup-head:disabled{cursor:default;opacity:1;}',
      '.bo-qbuckets{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px 16px;margin-top:6px;padding-left:0;}',
      '.bo-qbucket{display:flex;flex-direction:column;gap:4px;}',
      '.bo-qbucket-row{display:flex;align-items:baseline;justify-content:space-between;gap:8px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#9aa4b8);}',
      '.bo-qbucket-pct{font-weight:500;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary,#e6edf7);}',
      '.bo-qbar{height:5px;border-radius:999px;background:var(--dsw-alias-border-l2, color-mix(in srgb,var(--dsw-alias-border-default,#30384b) 60%,transparent));overflow:hidden;}',
      '.bo-qbar-fill{height:100%;border-radius:999px;background:var(--dsw-alias-brand-primary,#2563eb);transition:width 160ms ease;}',
      '.bo-qreset,.bo-qdesc{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#6b7488);font-variant-numeric:tabular-nums;}',
      '.bo-seg{display:inline-flex;border:1px solid color-mix(in srgb,var(--dsw-alias-border-default,#30384b) 75%,transparent);border-radius:999px;padding:2px;gap:2px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#0f131c) 70%,transparent);}',
      '.bo-seg-btn{appearance:none;border:0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:10px;padding:2px 9px;border-radius:999px;cursor:pointer;}',
      '.bo-seg-btn.is-active{background:color-mix(in srgb,#22d3ee 24%,var(--dsw-alias-bg-layer-3,#1d2330));color:var(--dsw-alias-label-primary);}',
      '.bo-dna-bar{display:flex;width:100%;height:20px;border-radius:8px;overflow:hidden;background:color-mix(in srgb,var(--dsw-alias-border-default,#30384b) 50%,transparent);margin:8px 0 8px;}',
      '.bo-dna-col{display:flex!important;flex-direction:column;background:transparent!important;overflow:hidden;gap:0;}',
      '.bo-dna-seg{width:100%;min-height:0;transition:filter .15s ease;}',
      '.bo-dna-seg:hover{filter:brightness(1.25);}',
      '.bo-dna-legend{display:flex;flex-wrap:wrap;gap:4px 10px;margin-top:4px;}',
      '.bo-dna-legend-item{appearance:none;display:inline-flex;align-items:center;gap:4px;border:0;background:transparent;padding:0;font:inherit;font-size:9px;color:var(--dsw-alias-label-secondary);cursor:pointer;}',
      'span.bo-dna-legend-item{cursor:default;}',
      '.bo-dna-legend-item:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4f7cff);outline-offset:2px;border-radius:3px;}',
      '.bo-dna-legend-item.is-hidden{opacity:.42;text-decoration:line-through;}',
      '.bo-dna-band{min-width:3px;height:100%;cursor:default;transition:filter .15s ease;}',
      '.bo-dna-band:hover{filter:brightness(1.2);}',
      '.bo-dna-row{display:flex;align-items:center;gap:7px;font-size:11px;padding:4px 6px;border-radius:8px;}',
      '.bo-dna-row.is-open{background:color-mix(in srgb,var(--dsw-alias-bg-layer-3,#1d2330) 45%,transparent);}',
      '.bo-dna-swatch{width:9px;height:9px;border-radius:2px;flex:none;}',
      '.bo-dna-pos{font-size:9px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;width:24px;flex:none;}',
      '.bo-dna-children{display:flex;flex-direction:column;gap:6px;margin:2px 0 6px 30px;}',
      '@container (max-width:760px){.bo-form{grid-template-columns:minmax(0,1fr);}}',
      officerShell.css,
    ].join('\n');

    function ensureCss() {
      if (typeof document === 'undefined') return;
      let tag = typeof document.querySelector === 'function' ? document.querySelector('style[data-plugin-css="' + NS + '/panel"]') : null;
      if (!tag) {
        tag = document.createElement('style');
        if (tag && tag.dataset) { tag.dataset.pluginCss = NS + '/panel'; tag.dataset.plugin = NS; }
        else if (tag && typeof tag.setAttribute === 'function') { tag.setAttribute('data-plugin-css', NS + '/panel'); tag.setAttribute('data-plugin', NS); }
        if (document.head && typeof document.head.appendChild === 'function') document.head.appendChild(tag);
      }
      if (tag) tag.textContent = String(css);
    }

    const zh = {
      'view.label': '预算官',
      'panel.kicker': 'BUDGET OFFICER · 全链路态势',
      'panel.title': '预算监测官',
      'panel.sub': '额度、费用、预算控制与资金核销的只读聚合与方案指导。',
      'action.refresh': '刷新',
      'action.working': '正在执行…',
      'status.loading': '正在读取联动数据…',
      'status.error': '读取失败：{message}',
      'status.refreshing': '正在刷新…',
      'stat.budgetSessions': '预算会话',
      'stat.budgetUsed': '预算使用率',
      'stat.todayCost': '今日估算费用',
      'stat.adapters': '联动数据源',
      'hint.budgetSessions': 'budget-watch 台账',
      'hint.budgetUsed': '折算未命中缓存等价 token',
      'hint.todayCost': 'dsh-cost-meter 台账',
      'hint.adapters': '已安装 / 候选',
      'pulse.title': '预算脉冲',
      'pulse.sub': '预算使用率与数据源覆盖',
      'pulse.used': '预算使用率',
      'pulse.coverage': '数据源覆盖',
      'pulse.records': '预算记录',
      'pulse.weighted': '已用加权 token',
      'pulse.granted': '总授权 token',
      'scheme.title': '控制方案',
      'scheme.sub': '切换会话预算控制方案；统一输入换算在预算拨款与其他插件请求时隐式生效。',
      'scheme.target': '目标控制方案',
      'scheme.apply': '设为当前方案',
      'scheme.current': '当前：{name}（{mode}）',
      'grant.title': '会话预算拨款',
      'grant.unverifiedWarning': '此面板的会话预算拨款功能尚未验证，请暂时不要使用；其余只读聚合与配置功能不受影响。',
      'grant.amount': '额度',
      'grant.unit': '单位',
      'grant.amountPlaceholder': '例如 1M、500k、100',
      'grant.amountHint': '支持 1M / 500k / 100 CNY 等带单位写法，输入中的单位优先于右侧单位选择。',
      'grant.submit': '发放拨款',
      'grant.unavailable': '当前方案控制器不是 budget-watch，本面板暂不能对其拨款。',
      'grant.invalid': '请输入大于 0 的额度。',
      'grant.failed': '拨款失败',
      'grant.done': '已拨款 {tokens}',
      'usage.title': '用量与费用',
      'usage.sub': 'dsh-cost-meter 本地账本',
      'usage.total': '累计费用',
      'usage.today': '今日费用',
      'usage.tokens': '总 Tokens',
      'usage.top': '模型用量与费用',
      'usage.variants': '{n} 个变体',
      'usage.share': '占比 {pct}%',
      'usage.crossCheck': '交叉核验：通过 {verified} · 补充估算 {supplemented} · 偏离 {divergent} · 仅账本 {ledgerOnly} · 核验不足 {insufficient}',
      'usage.cost.ledger': '台账',
      'usage.cost.supplemented': 'models.dev 估算',
      'usage.cost.insufficient': '交叉核验不足',
      'usage.cost.divergent': '口径偏离',
      'usage.cost.verified': '核验通过',
      'usage.cacheHit': '缓存命中',
      'usage.peakBlended': '峰谷混合口径',
      'usage.peakNote': '账本费用来自 cost-meter，已按调用时刻计入峰谷档位（峰谷混合口径）；交叉核验的 models.dev 估算为单档基准，峰谷差会造成偏差。',
      'chart.costTitle': '按日计费趋势',
      'chart.cost': '费用',
      'chart.viewBars': '单色柱',
      'chart.viewDna': 'DNA 柱',
      'chart.dnaHint': 'DNA 柱：每根柱子按当日台账模型费用分段着色；模型明细缺失时标记为“未知模型”，不回退到粗略口径。',
      'chart.other': '其他',
      'chart.unknownModel': '未知模型',
      'chart.caliberLedger': '账本口径',
      'chart.caliberAmortized': '核销口径',
      'chart.hideScheduled': '隐藏核销块',
      'chart.showScheduled': '显示核销块',
      'chart.amortizedHint': '核销口径：命中套餐的模型费用按折扣率实时缩放；斜纹块是窗口结束后按窗口各日（含零调用日）均分的已按期核销（含他人使用与未用完额度），以及还没标定时当前周期按“周期内已消耗的额度都算你的”算出的假设自用金额；隐藏后只保留真实自用部分。',
      'chart.scheduledLabel': '已按期核销 · {plan}',
      'chart.scheduledWindow': ' · 窗口 {start}..{end} 均分（整窗 {total} / {span}天）',
      'chart.scheduledLegend': '已按期核销（含他人使用与未用完额度）',
      'chart.assumedLabel': '假设自用 · {model}',
      'chart.assumedLegend': '假设自用（未标定）',
      'funding.title': '资金核销口径',
      'funding.cardShared': '共用套餐',
      'funding.refreshHour': '轮替时刻（本地小时，0-23）',
      'funding.refreshAnchorDay': '月历刷新日（每月第几天重置，1-31，可留空）',
      'funding.calibrated': '额度标定',
      'funding.quotaTotal': '额度总量',
      'funding.quotaValueCny': '每额度计费值(CNY)',
      'funding.quotaHint': '额度总量 × 每额度计费值 = 窗口等值上限；填写后按面板等效费用自动换算自用占比，也可以点“探测标定”自动测得。还没测过真实额度时，当前周期按“周期内已消耗的额度都算你的”估算：周期分摊额 × 已消耗比例，仅作假设自用展示，不计入已核销实额。',
      'funding.uncalibrated': '未标定',
      'funding.assumedTag': '还没测过真实额度，先按“当前周期已消耗的额度都算你的”估算假设自用金额，不计入真实自用；点“探测标定”后会更准。',
      'funding.assumedTotal': '假设自用（未标定）',
      'funding.probe': '探测标定',
      'funding.probing': '正在探测…',
      'funding.probeHint': '点“探测标定”会以你的身份发送一次最小请求（只回复 OK、不调用工具），会消耗一点额度；探测进行中请不要重复点击。',
      'funding.probeDone': '探测完成，已更新标定',
      'funding.probeFailed': '探测未完成',
      'funding.windowUsedPct': '按窗口覆写占比',
      'funding.windowPctHint': '每行填日期（YYYY-MM-DD）与占比（0-100）；共用套餐不得用全池剩余百分比代替。',
      'funding.invalidWindowPct': '按窗口覆写占比每行需要合法日期与 0-100 的占比。',
      'funding.discountRate': '折扣率核销',
      'funding.discountFactor': '单段折扣因子（0-1）',
      'funding.modelDiscountFactors': '按模型折扣因子',
      'funding.invalidModelDiscountFactors': '按模型折扣因子每行需要非空模型前缀（不能是 *）与 (0,1] 的折扣因子。',
      'funding.modelDiscountFactorsHint': '每行填模型前缀与折扣因子；命中前缀覆盖默认折扣因子或分段，需同时提供默认折扣因子或分段。',
      'funding.modelMultipliers': '按模型额度倍率',
      'funding.invalidModelMultipliers': '按模型倍率每行需要非空模型前缀（不能是 *）与大于 0 的倍率数字。',
      'funding.modelMultipliersHint': '每行填模型前缀与相对默认模型的额度消耗倍率（如 3）；生效折扣因子 = 默认或分段折扣因子 × 倍率，绝对折扣因子优先。',
      'funding.probeModels': '标定模型（前缀 → CLI 模型）',
      'funding.probeModelsHint': '每行填模型前缀（* 表示默认折扣因子）与 CLI 模型 id；点“探测标定”按行逐模型标定并自动写回折扣因子。',
      'funding.invalidProbeModels': '标定模型每行需要模型前缀（或 *）与非空 CLI 模型 id。',
      'funding.segments': '分段折扣',
      'funding.segmentsHint': '每行填起止时间（ISO8601 显式时区，半开区间）、折扣因子与可选 windowQuotaCny（段完整月额度面值）；与单段折扣因子互斥。',
      'funding.invalidSegments': '分段折扣每行需要 startAt、endAt 与 (0,1] 的折扣因子，windowQuotaCny 可选且须为正数。',
      'funding.rowPrefix': '模型前缀',
      'funding.rowPrefixOrStar': '前缀或 *',
      'funding.rowFactor': '折扣因子',
      'funding.rowMultiplier': '倍率（如 3）',
      'funding.rowCliModel': 'CLI 模型 id',
      'funding.rowDate': '日期 YYYY-MM-DD',
      'funding.rowPct': '占比 0-100',
      'funding.rowStartAt': 'startAt ISO8601',
      'funding.rowEndAt': 'endAt ISO8601',
      'funding.rowDiscountFactor': '折扣因子',
      'funding.rowQuotaCny': 'windowQuotaCny（可选）',
      'funding.addRow': '添加一行',
      'funding.removeRow': '删除',
      'funding.invalidDiscountFactor': '折扣因子必须是大于 0 且不超过 1 的数字。',
      'funding.windowPct': '按窗口',
      'funding.configured': '已配置 {n} 个套餐',
      'funding.unconfigured': '未配置（可选口径，不作为权威参考）',
      'funding.guide': '资金核销按套餐实购价、起止日期与刷新周期分摊到每个窗口；窗口结束后把剩余分摊额（含他人使用与未用完额度）均分到窗口各自然日（含零调用日）记为“已按期核销”块，总额守恒。自用占比可由按窗口覆写或“探测标定”测得；还没标定时，只有当前周期参与假设核销：把该周期已消耗的额度都视为你所用，以“周期分摊额 × 已消耗比例”得到假设自用金额，只作展示，不编造真实占比，也不计入已核销实额。',
      'funding.edit': '编辑配置',
      'funding.close': '收起配置',
      'funding.save': '保存并重新计算',
      'funding.cancel': '取消',
      'funding.saved': '资金核销配置已保存',
      'funding.totalAllocation': '套餐分摊总额',
      'funding.used': '自用核销',
      'funding.scheduled': '已按期核销',
      'funding.cashVariance': '实付与窗口折算差',
      'funding.planBrief': '{price} {currency} · 每 {refresh} 天刷新{shared}',
      'funding.sharedSuffix': ' · 共用',
      'funding.planPercent': '自用 {used} / 折扣率 {discount}',
      'funding.dailyFunding': '资金核销',
      'funding.cardTitle': '套餐卡牌',
      'funding.addPlan': '新增套餐卡牌',
      'funding.removePlan': '移除',
      'funding.emptyPlans': '暂无套餐卡牌，点击“新增套餐卡牌”开始配置。',
      'funding.name': '套餐名称',
      'funding.price': '实购价',
      'funding.currency': '币种',
      'funding.startAt': '开始日期',
      'funding.endAt': '结束日期（可留空）',
      'funding.cycleDays': '周期天数',
      'funding.refreshDays': '刷新天数',
      'funding.ratio': '计入比例（0-1）',
      'funding.providerPrefixes': '供应商前缀（逗号分隔）',
      'funding.modelPrefixes': '模型前缀（逗号分隔）',
      'funding.note': '备注',
      'usage.matched': '真身',
      'usage.antigravity': 'Antigravity 用量补充',
      'usage.antigravitySub': '来自会话事件折叠，与 dsh-cost-meter 台账交叉核验',
      'usage.priceSource': '定价目录：models.dev（{n} 条）',
      'cli.title': 'CLI 登录清单',
      'cli.sub': '哪些 CLI 未安装或未登录；操作入口会下发兼容层配置指令',
      'cli.actionDone': '已下发配置指令',
      'cli.empty': '未检测到需要处理的 CLI',
      'cli.state.ready': '已就绪',
      'cli.state.disabled': '额度查询未启用',
      'cli.state.cli-missing': 'CLI 未安装',
      'cli.state.login-required': '未登录',
      'cli.state.unconfigured': '未配置/未登录',
      'cli.state.error': '异常',
      'cli.state.unknown': '未知',
      'cli.state.stale': '未同步',
      'status.stale': '部分数据未同步，当前展示上次成功读取的缓存。',
      'quota.fiveHour': '5 小时',
      'quota.weekly': '每周',
      'quota.resetDaysHours': '{days} 天 {hours} 小时',
      'quota.resetHoursMinutes': '{hours} 小时 {minutes} 分',
      'quota.resetMinutes': '{minutes} 分钟',
      'quota.resetIn': '重置 {span}后 · {time}',
      'quota.resetPast': '重置时间 {time}',
      'quota.syncedAt': '上次同步 {time}',
      'quota.staleBadge': '未同步',
      'quota.staleHint': '未同步：{message}（显示上次成功读取）',
      'quota.refreshing': '读取中…',
      'quota.antigravityNative': '反重力额度',
      'quota.title': '额度与余额',
      'quota.sub': '来自已安装额度插件的只读记录',
      'quota.balances': '余额',
      'quota.plans': '套餐窗口',
      'quota.planReady': '已启用',
      'quota.groupsCount': '{n} 组额度',
      'quota.groupEmpty': '暂无额度分组',
      'quota.monthly': '每月',
      'quota.monthlyCredits': '每月 Credits',
      'quota.daily': '每日',
      'records.title': '会话预算控制现状',
      'records.sub': 'budget-watch：每会话覆盖式发放 · 剩余预算与行为阈值',
      'records.remaining': '剩余 {remaining} / 发放 {granted} · 已用 {pct}%',
      'records.remainingOver': '已超 {over} / 发放 {granted} · 已用 {pct}%',
      'records.noGrant': '未登记预算 · 已用 {used}',
      'records.thresholdAt': '分界 {pct}% @ {at}',
      'records.reached': '已触发',
      'records.caliber': '口径：发放额为覆盖式重计，剩余=发放额-已用；已用=折算计费+套餐差额。',
      'records.empty': '暂无预算控制记录。',
      'records.children': '{n} 个子会话',
      'records.passThrough': '透传',
      'records.subagentShare': '子会话 {pct}%',
      'records.expand': '展开详情',
      'records.collapse': '收起详情',
      'records.detail': '已用 {used} · 剩余 {remaining} / 发放 {granted}',
      'records.detailOver': '已用 {used} · 超支 {over} / 发放 {granted}',
      'matrix.title': '预算官联动矩阵',
      'matrix.sub': '已支持的联动源与安装状态；未安装项默认建议选装',
      'matrix.installed': '运行中',
      'matrix.disabled': '已安装未启用',
      'matrix.missing': '未安装',
      'matrix.surface': '接口',
      'matrix.tested': '测试版本',
            'matrix.compat.compatible': '兼容',
      'matrix.compat.unverified': '待核验',
      'matrix.compat.mismatch': '接口不匹配',
      'matrix.experimental': '实验性联动',
      'matrix.patch': '本地补丁',
      'changelog.title': '插件更新日志',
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
 'patches.summary': '摘要：',
 'patches.working': '处理中…',
 'patches.actionOk': '补丁 {id} 操作已完成。',
 'patches.actionFailed': '补丁 {id} 操作失败：{message}',
      'matrix.surfaceLine': '接口：{value}',
      'matrix.testedLine': '测试版本：{value}',
      'records.session': '会话 {id}',
      'records.overBudgetSuffix': ' · 超预算',
      'records.overThresholdSuffix': ' · 已告警',
      'usage.agSessions': '会话 / 事件',
      'role.data': '数据',
      'role.control': '控制',
      'role.control+data': '控制与数据',
      'role.hard-control': '硬控制',
      'cap.budget-ledger': '预算台账',
      'cap.soft-control': '软控制',
      'cap.thresholds': '阈值',
      'cap.subagent-pass-through': '子代理透传',
      'cap.usage-ledger': '用量台账',
      'cap.price-catalog': '定价目录',
      'cap.plan-quotas': '套餐额度',
      'cap.balances': '余额',
      'cap.budgets': '预算',
      'cap.history': '历史',
      'cap.context-composition': '上下文组成',
      'cap.admission': '准入',
      'cap.token-job-disk-budgets': 'token/job/disk 预算',
      'cap.runtime-quota-set': '运行时额度设置',
      'cap.tool-pre-execute-enforcement': '工具执行前拦截',
      'cap.request-hard-block': '请求硬阻断',
      'cap.soft-threshold-downgrade': '软阈值降级',
      'cap.usd-daily-monthly-total-budget': 'USD 日/月/总预算',
      'cap.warn-mode': '告警模式',
      'cap.peak-valley-pricing': '峰谷计价',
      'cap.task-budget-stop': '任务预算止损',
      'cap.tool-refusal': '拒绝工具调用',
      'cap.model-block': '阻断模型请求',
      'cap.loop-check': '循环检查',
      'matrix.summary.dsh-cost-meter': '功能：读取 cost-meter 本地账本与 costMeter 服务状态，聚合费用、余额、套餐额度与交叉核验。',
      'matrix.summary.dsh-context': '功能：由 cost-meter 联动，可按上下文组成提供更精细的用量与费用信息；预算官本身不直接联动它。',
      'matrix.summary.budget-watch': '功能：读取各会话预算账本，汇总覆盖式发放、剩余预算与阈值告警，并支持面板内会话拨款。',
      'matrix.summary.dsh-os-quota': '功能：探测 dsh-os-quota 安装与版本；硬控制方案仅作方案预览，运行时写入契约尚未实测。',
      'matrix.linkage.dsh-cost-meter': '联动：读取本地账本与宿主 costMeter 服务。',
      'matrix.linkage.budget-watch': '联动：按工作区活跃会话过滤后读取预算账本。',
      'matrix.linkage.dsh-os-quota': '联动：仅安装探测与方案预览。',
      'matrix.summary.dsh-cost-gate': '功能：在 llm/stream 前按 USD 日/月/总预算硬阻断模型调用，并在软阈值处自动降级；不含峰谷计价。',
      'matrix.summary.dsh-budget-guard': '功能：请求级 deny/warn 预算执行，叠加峰谷计价与实时用量面板；与 dsh-cost-gate 的区别是提供峰谷计价与看板而非 USD 预算降级。',
      'matrix.summary.tokenlid': '功能：按任务估算并累计费用，到 100% 拒绝工具调用、到 120% 阻断模型请求；适合按任务止损。',
      'anomalies.budgetOver': '{count} 个会话已超出授权预算',
      'anomalies.budgetThreshold': '{count} 个会话已越过 60% 阈值',
      'anomalies.planError': '{provider}：{error}',
      'scheme.suggestedInstall': '（建议安装）',
      'quota.agFrom': '来自 dsh-antigravity-native 的 agy 配额：{groups}',
      'quota.agReading': '正在读取反重力配额…',
      'quota.agError': 'dsh-antigravity-native：{message}',
      'quota.listSep': '、',
      'suggest.title': '建议安装',
      'suggest.sub': '功能独立、预算官暂无联动机制，仅建议按需安装。',
      'anomaly.title': '异常工况',
      'anomaly.sub': '已触发阈值或方案告警的项。',
      'footer.ack': '鸣谢：dsh-context [前端侧边栏/主面板样式与布局参考]',
      'footer.mode': '额度 · 费用 · 预算控制',
      'footer.updated': '数据时间 {time}',
    };
    const en = {
      'view.label': 'Budget Officer',
      'panel.kicker': 'BUDGET OFFICER · BUDGET PULSE',
      'panel.title': 'Budget Officer',
      'panel.sub': 'Read-only aggregation of quotas, costs, budget control and funding amortization, with scheme guidance.',
      'action.refresh': 'Refresh',
      'action.working': 'Working…',
      'status.loading': 'Loading linked data…',
      'status.error': 'Load failed: {message}',
      'status.refreshing': 'Refreshing…',
      'stat.budgetSessions': 'Budget sessions',
      'stat.budgetUsed': 'Budget used',
      'stat.todayCost': 'Today estimate',
      'stat.adapters': 'Linked sources',
      'hint.budgetSessions': 'budget-watch ledgers',
      'hint.budgetUsed': 'miss-equivalent weighted tokens',
      'hint.todayCost': 'dsh-cost-meter ledger',
      'hint.adapters': 'installed / candidates',
      'pulse.title': 'Budget pulse',
      'pulse.sub': 'Budget usage and source coverage',
      'pulse.used': 'Budget used',
      'pulse.coverage': 'Source coverage',
      'pulse.records': 'Budget records',
      'pulse.weighted': 'Weighted used',
      'pulse.granted': 'Total granted',
      'scheme.title': 'Control scheme',
      'scheme.sub': 'Switch the session budget control scheme; unified input conversion applies implicitly to grants and other plugin requests.',
      'scheme.target': 'Target scheme',
      'scheme.apply': 'Set active scheme',
      'scheme.current': 'Active: {name} ({mode})',
      'grant.title': 'Session budget grant',
      'grant.unverifiedWarning': 'Session budget grants from this panel are not yet verified; do not use it for now. Other read-only aggregation and configuration features are unaffected.',
      'grant.amount': 'Amount',
      'grant.unit': 'Unit',
      'grant.amountPlaceholder': 'e.g. 1M, 500k, 100',
      'grant.amountHint': 'Supports 1M / 500k / 100 CNY; a unit in the input overrides the unit selector.',
      'grant.submit': 'Grant',
      'grant.unavailable': 'The active scheme controller is not budget-watch; granting from this panel is unavailable.',
      'grant.invalid': 'Enter an amount greater than 0.',
      'grant.failed': 'Grant failed',
      'grant.done': 'Granted {tokens}',
      'usage.title': 'Usage & cost',
      'usage.sub': 'dsh-cost-meter local ledger',
      'usage.total': 'Total cost',
      'usage.today': 'Today cost',
      'usage.tokens': 'Total tokens',
      'usage.top': 'Model usage & cost',
      'usage.variants': '{n} variants',
      'usage.share': 'share {pct}%',
      'usage.crossCheck': 'Cross-check: verified {verified} · supplemented {supplemented} · divergent {divergent} · ledger-only {ledgerOnly} · insufficient {insufficient}',
      'usage.cost.ledger': 'ledger',
      'usage.cost.supplemented': 'models.dev estimate',
      'usage.cost.insufficient': 'insufficient cross-check',
      'usage.cost.divergent': 'divergent',
      'usage.cost.verified': 'verified',
      'usage.cacheHit': 'cache hit',
      'usage.peakBlended': 'peak/off-peak blended',
      'usage.peakNote': 'Ledger cost comes from cost-meter and is tiered at call time (peak/off-peak blended); models.dev cross-check estimates use a single flat price, so peak differences can create deviation.',
      'chart.costTitle': 'Daily billing trend',
      'chart.cost': 'Cost',
      'chart.viewBars': 'Solid bars',
      'chart.viewDna': 'DNA bars',
      'chart.dnaHint': 'DNA bars: each column is split by that day\'s ledger model costs; missing model details are marked as unknown instead of falling back to a coarse caliber.',
      'chart.other': 'other',
      'chart.unknownModel': 'unknown model',
      'chart.caliberLedger': 'Ledger caliber',
      'chart.caliberAmortized': 'Amortization caliber',
      'chart.hideScheduled': 'Hide scheduled blocks',
      'chart.showScheduled': 'Show scheduled blocks',
      'chart.amortizedHint': 'Amortization caliber: matched model costs scale in real time by plan discount; striped blocks are scheduled recognition (others\' usage and unused quota) spread evenly across all calendar days of each closed window (including zero-call days), plus, before calibration, the current-window assumed self-use amount under “everything consumed this window is yours”; hide them to keep real self-use only.',
      'chart.scheduledLabel': 'Scheduled recognition · {plan}',
      'chart.scheduledWindow': ' · spread over {start}..{end} (window total {total} / {span} days)',
      'chart.scheduledLegend': 'Scheduled recognition (others\' usage and unused quota)',
      'chart.assumedLabel': 'Assumed self-use · {model}',
      'chart.assumedLegend': 'Assumed self-use (not calibrated)',
      'funding.title': 'Funding amortization',
      'funding.cardShared': 'Shared plan',
      'funding.refreshHour': 'Rotation hour (local 0-23)',
      'funding.refreshAnchorDay': 'Monthly refresh day (day of month 1-31, optional)',
      'funding.calibrated': 'Quota calibrated',
      'funding.quotaTotal': 'Quota total',
      'funding.quotaValueCny': 'Value per quota (CNY)',
      'funding.quotaHint': 'Quota total × value per quota = window equivalent ceiling; when set, self-use percentage is derived from panel equivalent cost, or measured with “Calibrate probe”. Until the real quota is measured, the current window shows an assumed self-use amount under “everything consumed this window is yours”: window allocation × consumed ratio, for display only and not booked as real self-use.',
      'funding.uncalibrated': 'Not calibrated',
      'funding.assumedTag': 'Real quota has not been measured yet; this estimates assumed self-use as if everything consumed this window were yours, and is not booked as real self-use. Click “Calibrate probe” for a more accurate figure.',
      'funding.assumedTotal': 'Assumed self-use (not calibrated)',
      'funding.probe': 'Calibrate probe',
      'funding.probing': 'Probing…',
      'funding.probeHint': '“Calibrate probe” sends one minimal request as you (replies OK only, uses no tools) and consumes a little quota; do not click it twice while a probe is running.',
      'funding.probeDone': 'Probe finished, calibration updated',
      'funding.probeFailed': 'Probe did not finish',
      'funding.windowUsedPct': 'Per-window used %',
      'funding.windowPctHint': 'Each row takes a date (YYYY-MM-DD) and a percentage (0-100); never use a shared pool remaining percentage as self-use.',
      'funding.invalidWindowPct': 'Each per-window row needs a valid date and a percentage from 0 to 100.',
      'funding.discountRate': 'Discount rate',
      'funding.discountFactor': 'Discount factor (0-1)',
      'funding.modelDiscountFactors': 'Per-model discount factors',
      'funding.invalidModelDiscountFactors': 'Each per-model discount row needs a non-empty prefix (not *) and a factor in (0, 1].',
      'funding.modelDiscountFactorsHint': 'Each row takes a model prefix and a factor; matched prefixes override the default discountFactor or segments, and a default discountFactor or segments is required.',
      'funding.modelMultipliers': 'Per-model quota multipliers',
      'funding.invalidModelMultipliers': 'Each per-model multiplier row needs a non-empty prefix (not *) and a positive number.',
      'funding.modelMultipliersHint': 'Each row takes a model prefix and a quota-consumption multiplier relative to the default model (e.g. 3); effective factor = default or segment factor × multiplier, with absolute model discount factors taking precedence.',
      'funding.probeModels': 'Calibration models (prefix → CLI model)',
      'funding.probeModelsHint': 'Each row takes a model prefix (* means the default factor) and a CLI model id; clicking “Calibrate probe” calibrates each row and writes the factors back.',
      'funding.invalidProbeModels': 'Each calibration row needs a prefix (or *) and a non-empty CLI model id.',
      'funding.segments': 'Discount segments',
      'funding.segmentsHint': 'Each row takes start/end ISO8601 timestamps with explicit timezone offsets (half-open), a discount factor and an optional windowQuotaCny (positive full-month quota face value); mutually exclusive with discountFactor.',
      'funding.invalidSegments': 'Each segment row needs startAt, endAt and a discount factor in (0, 1]; windowQuotaCny is optional and must be positive.',
      'funding.rowPrefix': 'Model prefix',
      'funding.rowPrefixOrStar': 'Prefix or *',
      'funding.rowFactor': 'Discount factor',
      'funding.rowMultiplier': 'Multiplier (e.g. 3)',
      'funding.rowCliModel': 'CLI model id',
      'funding.rowDate': 'Date YYYY-MM-DD',
      'funding.rowPct': 'Used % 0-100',
      'funding.rowStartAt': 'startAt ISO8601',
      'funding.rowEndAt': 'endAt ISO8601',
      'funding.rowDiscountFactor': 'Discount factor',
      'funding.rowQuotaCny': 'windowQuotaCny (optional)',
      'funding.addRow': 'Add row',
      'funding.removeRow': 'Remove',
      'funding.invalidDiscountFactor': 'Discount factor must be a number greater than 0 and at most 1.',
      'funding.windowPct': 'per-window',
      'funding.configured': '{n} plan(s) configured',
      'funding.unconfigured': 'not configured (optional caliber, not authoritative)',
      'funding.guide': 'Funding amortization spreads each plan price across refresh windows; after a window closes, the remaining allocation (covering others\' usage and unused quota) is spread evenly across all calendar days of the window (including zero-call days) as scheduled recognition blocks, conserving the window total. Self-use percentage comes from per-window overrides or a calibration probe; before calibration only the current window participates in assumed amortization: treating consumed quota as all yours, the window allocation × consumed ratio is shown as an assumed self-use amount, without fabricating a real percentage or booking it as real self-use.',
      'funding.edit': 'Edit config',
      'funding.close': 'Close config',
      'funding.save': 'Save and recompute',
      'funding.cancel': 'Cancel',
      'funding.saved': 'Funding amortization config saved',
      'funding.totalAllocation': 'Total plan allocation',
      'funding.used': 'Self amortized',
      'funding.scheduled': 'Scheduled recognized',
      'funding.cashVariance': 'Paid vs window-basis difference',
      'funding.planBrief': '{price} {currency} · refresh every {refresh}d{shared}',
      'funding.sharedSuffix': ' · shared',
      'funding.planPercent': 'self-use {used} / discount {discount}',
      'funding.dailyFunding': 'funding',
      'funding.cardTitle': 'Plan card',
      'funding.addPlan': 'Add plan card',
      'funding.removePlan': 'Remove',
      'funding.emptyPlans': 'No plan cards yet. Click "Add plan card" to start.',
      'funding.name': 'Plan name',
      'funding.price': 'Purchase price',
      'funding.currency': 'Currency',
      'funding.startAt': 'Start date',
      'funding.endAt': 'End date (optional)',
      'funding.cycleDays': 'Cycle days',
      'funding.refreshDays': 'Refresh days',
      'funding.ratio': 'Recognized ratio (0-1)',
      'funding.providerPrefixes': 'Provider prefixes (comma separated)',
      'funding.modelPrefixes': 'Model prefixes (comma separated)',
      'funding.note': 'Note',
      'usage.matched': 'identity',
      'usage.antigravity': 'Antigravity usage supplement',
      'usage.antigravitySub': 'folded from session events, cross-checked against dsh-cost-meter ledger',
      'usage.priceSource': 'price catalog: models.dev ({n} entries)',
      'cli.title': 'CLI login checklist',
      'cli.sub': 'Which CLIs are missing or not logged in; actions apply compatibility-layer configuration commands',
      'cli.actionDone': 'Configuration command applied',
      'cli.empty': 'No CLI needs attention',
      'cli.state.ready': 'ready',
      'cli.state.disabled': 'quota query disabled',
      'cli.state.cli-missing': 'CLI missing',
      'cli.state.login-required': 'not logged in',
      'cli.state.unconfigured': 'not configured / logged in',
      'cli.state.error': 'error',
      'cli.state.unknown': 'unknown',
      'cli.state.stale': 'stale',
      'status.stale': 'Some data is not synced; showing the last successful cached snapshot.',
      'quota.fiveHour': '5-hour',
      'quota.weekly': 'weekly',
      'quota.resetDaysHours': '{days}d {hours}h',
      'quota.resetHoursMinutes': '{hours}h {minutes}m',
      'quota.resetMinutes': '{minutes}m',
      'quota.resetIn': 'resets in {span} · {time}',
      'quota.resetPast': 'reset at {time}',
      'quota.syncedAt': 'last synced {time}',
      'quota.staleBadge': 'stale',
      'quota.staleHint': 'not synced: {message} (showing last successful read)',
      'quota.refreshing': 'loading…',
      'quota.antigravityNative': 'Antigravity quota',
      'quota.title': 'Quotas & balances',
      'quota.sub': 'Read-only records from installed quota plugins',
      'quota.balances': 'Balances',
      'quota.plans': 'Plan windows',
      'quota.planReady': 'enabled',
      'quota.groupsCount': '{n} quota group(s)',
      'quota.groupEmpty': 'No quota groups',
      'quota.monthly': 'monthly',
      'quota.monthlyCredits': 'monthly credits',
      'quota.daily': 'daily',
      'records.title': 'Session budget control status',
      'records.sub': 'budget-watch: per-session overwrite grants · remaining budget and behavior thresholds',
      'records.remaining': 'remaining {remaining} / grant {granted} · used {pct}%',
      'records.remainingOver': 'over by {over} / grant {granted} · used {pct}%',
      'records.noGrant': 'no grant registered · used {used}',
      'records.thresholdAt': 'threshold {pct}% @ {at}',
      'records.reached': 'reached',
      'records.caliber': 'Caliber: each grant re-baselines; remaining = grant - used; used = weighted delta + quota delta.',
      'records.empty': 'No budget control records.',
      'records.children': '{n} sub-session(s)',
      'records.passThrough': 'pass-through',
      'records.subagentShare': 'sub-sessions {pct}%',
      'records.expand': 'Expand details',
      'records.collapse': 'Collapse details',
      'records.detail': 'used {used} · remaining {remaining} / grant {granted}',
      'records.detailOver': 'used {used} · over by {over} / grant {granted}',
      'matrix.title': 'Budget Officer linkage matrix',
      'matrix.sub': 'Supported linkage sources; uninstalled entries are suggested optional installs',
      'matrix.installed': 'running',
      'matrix.disabled': 'installed, disabled',
      'matrix.missing': 'not installed',
      'matrix.surface': 'surfaces',
      'matrix.tested': 'tested',
            'matrix.compat.compatible': 'compatible',
      'matrix.compat.unverified': 'unverified',
      'matrix.compat.mismatch': 'interface mismatch',
      'matrix.experimental': 'Experimental linkage',
      'matrix.patch': 'Local patch',
      'changelog.title': 'Plugin changelog',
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
 'patches.summary': 'Summary: ',
 'patches.working': 'Working…',
 'patches.actionOk': 'Patch {id} action completed.',
 'patches.actionFailed': 'Patch {id} action failed: {message}',
      'matrix.surfaceLine': 'Surfaces: {value}',
      'matrix.testedLine': 'Tested: {value}',
      'records.session': 'Session {id}',
      'records.overBudgetSuffix': ' · over budget',
      'records.overThresholdSuffix': ' · warned',
      'usage.agSessions': 'sessions / events',
      'role.data': 'data',
      'role.control': 'control',
      'role.control+data': 'control + data',
      'role.hard-control': 'hard control',
      'cap.budget-ledger': 'budget ledger',
      'cap.soft-control': 'soft control',
      'cap.thresholds': 'thresholds',
      'cap.subagent-pass-through': 'subagent pass-through',
      'cap.usage-ledger': 'usage ledger',
      'cap.price-catalog': 'price catalog',
      'cap.plan-quotas': 'plan quotas',
      'cap.balances': 'balances',
      'cap.budgets': 'budgets',
      'cap.history': 'history',
      'cap.context-composition': 'context composition',
      'cap.admission': 'admission',
      'cap.token-job-disk-budgets': 'token/job/disk budgets',
      'cap.runtime-quota-set': 'runtime quota set',
      'cap.tool-pre-execute-enforcement': 'tool pre-execute enforcement',
      'cap.request-hard-block': 'request hard block',
      'cap.soft-threshold-downgrade': 'soft threshold downgrade',
      'cap.usd-daily-monthly-total-budget': 'USD daily/monthly/total budget',
      'cap.warn-mode': 'warn mode',
      'cap.peak-valley-pricing': 'peak-valley pricing',
      'cap.task-budget-stop': 'task budget stop',
      'cap.tool-refusal': 'tool refusal',
      'cap.model-block': 'model block',
      'cap.loop-check': 'loop check',
      'matrix.summary.dsh-cost-meter': 'Function: reads the local cost-meter ledger and host costMeter service state for cost, balances, plan quotas and cross-checks.',
      'matrix.summary.dsh-context': 'Function: linked by dsh-cost-meter for finer usage and cost detail based on context composition; Budget Officer does not link it directly.',
      'matrix.summary.budget-watch': 'Function: reads per-session budget ledgers, summarizes overwrite grants, remaining budget and threshold warnings, and supports in-panel session grants.',
      'matrix.summary.dsh-os-quota': 'Function: probes dsh-os-quota installation and version; hard-control scheme is preview-only until the runtime write contract is tested.',
      'matrix.linkage.dsh-cost-meter': 'Linkage: local ledger and host costMeter service.',
      'matrix.linkage.budget-watch': 'Linkage: budget ledgers filtered to active workspace sessions.',
      'matrix.linkage.dsh-os-quota': 'Linkage: installation probe and scheme preview only.',
      'matrix.summary.dsh-cost-gate': 'Function: hard-blocks model calls on llm/stream against USD daily/monthly/total budgets and auto-downgrades past a soft threshold; no peak-valley pricing.',
      'matrix.summary.dsh-budget-guard': 'Function: deny/warn request budget enforcement with peak-valley pricing and a live usage dashboard; differs from dsh-cost-gate by pricing tiers and dashboard instead of USD downgrade.',
      'matrix.summary.tokenlid': 'Function: estimates and sums per-task cost, refuses tool calls at 100% and blocks model requests at 120%; suited to per-task stop-loss.',
      'anomalies.budgetOver': '{count} session(s) are over their granted token budget',
      'anomalies.budgetThreshold': '{count} session(s) crossed the 60% threshold',
      'anomalies.planError': '{provider}: {error}',
      'scheme.suggestedInstall': ' (suggested)',
      'quota.agFrom': 'agy quota from dsh-antigravity-native: {groups}',
      'quota.agReading': 'Reading Antigravity quota…',
      'quota.agError': 'dsh-antigravity-native: {message}',
      'quota.listSep': ', ',
      'suggest.title': 'Suggested installs',
      'suggest.sub': 'Standalone budget-control plugins without linkage in Budget Officer; install only on demand.',
      'anomaly.title': 'Anomalies',
      'anomaly.sub': 'Items with triggered thresholds or scheme warnings.',
      'footer.ack': 'Acknowledgments: dsh-context [reference for sidebar/main-panel frontend styles and layout]',
      'footer.mode': 'Quota · cost · budget control',
      'footer.updated': 'Data time {time}',
    };

    function orderLegendLabels(labels, t) {
      const special = new Set([t('chart.other'), t('chart.unknownModel')]);
      const grouped = new Map();
      const trailing = [];
      for (const label of Array.isArray(labels) ? labels : []) {
        if (special.has(label)) { trailing.push(label); continue; }
        const family = modelFamilyOf({ model: label });
        if (!grouped.has(family)) grouped.set(family, []);
        grouped.get(family).push(label);
      }
      return [...grouped.keys()].sort().flatMap((family) => grouped.get(family).slice().sort((a, b) => a.localeCompare(b))).concat(trailing);
    }
    function filterAnomalies(anomalies, antigravityLinked) { return (Array.isArray(anomalies) ? anomalies : []).filter((item) => !(antigravityLinked && item && item.id === 'plan-error:antigravity')); }
    function roleLabel(role, t) { const key = 'role.' + String(role || 'data'); const value = t(key); return value === key ? String(role || 'data') : value; }
    function capabilityLabel(cap, t) { const key = 'cap.' + String(cap || ''); const value = t(key); return value === key ? String(cap || '') : value; }
    function localized(value, t) {
      if (typeof value === 'string') return value;
      if (!value || typeof value !== 'object') return '';
      const zhActive = String(t('cli.actionDone')) === '已下发配置指令';
      return zhActive ? (value.zh || value.en || '') : (value.en || value.zh || '');
    }
    function fmt(template, values) {
      return String(template || '').replace(/\{(\w+)\}/g, (match, key) => (values && Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match));
    }
    function readCached() {
      try { if (typeof localStorage === 'undefined') return null; const raw = localStorage.getItem(CACHE_KEY); if (!raw) return null; const parsed = JSON.parse(raw); return parsed && parsed.schema === 'dsh-budget-officer/overview@1' ? parsed : null; } catch { return null; }
    }
    function writeCached(value) {
      try { if (typeof localStorage !== 'undefined') localStorage.setItem(CACHE_KEY, JSON.stringify(value)); } catch { /* ignore */ }
    }
    function readAgCached() {
      try {
        if (typeof localStorage === 'undefined') return null;
        const raw = localStorage.getItem(AG_CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !parsed.body || parsed.body.ok !== true) return null;
        return { data: parsed.body, savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : null, stale: true, refreshing: false, error: null };
      } catch { return null; }
    }
    function writeAgCached(body) {
      try { if (typeof localStorage !== 'undefined') localStorage.setItem(AG_CACHE_KEY, JSON.stringify({ savedAt: new Date().toISOString(), body })); } catch { /* ignore */ }
    }
    function quotaHintFromAg(ag) {
      if (!ag || ag.stale || !ag.data) return [];
      const body = ag && ag.data;
      const groups = body && body.quota && Array.isArray(body.quota.groups) ? body.quota.groups : [];
      const hint = [];
      for (const group of groups) for (const bucket of (group && Array.isArray(group.buckets) ? group.buckets : [])) {
        if (bucket && typeof bucket.remainingFraction === 'number') hint.push({ window: bucket.window || bucket.name || bucket.id, remainingFraction: bucket.remainingFraction });
      }
      return hint;
    }
    function formatStamp(value) {
      const ms = Date.parse(value);
      if (!Number.isFinite(ms)) return '';
      const d = new Date(ms);
      const p = (n) => String(n).padStart(2, '0');
      return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
    }
    function formatResetTime(iso, t) {
      const ms = Date.parse(iso);
      if (!Number.isFinite(ms)) return '';
      const diff = ms - Date.now();
      const absMinutes = Math.round(Math.abs(diff) / 60000);
      const days = Math.floor(absMinutes / 1440);
      const hours = Math.floor((absMinutes % 1440) / 60);
      const minutes = absMinutes % 60;
      let span;
      if (days > 0) span = fmt(t('quota.resetDaysHours'), { days, hours });
      else if (hours > 0) span = fmt(t('quota.resetHoursMinutes'), { hours, minutes });
      else span = fmt(t('quota.resetMinutes'), { minutes });
      const time = formatStamp(iso);
      return diff >= 0 ? fmt(t('quota.resetIn'), { span, time }) : fmt(t('quota.resetPast'), { time });
    }
    function quotaBucketLabel(bucket, t) {
      const id = String((bucket && (bucket.id || bucket.name)) || '');
      const window = String((bucket && bucket.window) || '');
      if (window === '5h' || /5h|five/i.test(window + ' ' + id)) return t('quota.fiveHour');
      if (window === 'weekly' || /week|7d/i.test(window + ' ' + id)) return t('quota.weekly');
      if (window === 'monthly' || /monthly$/i.test(id)) return t('quota.monthly');
      if (window === 'monthlyCredits' || /credits?/i.test(window + ' ' + id)) return t('quota.monthlyCredits');
      if (window === 'daily' || /daily|24h/i.test(window + ' ' + id)) return t('quota.daily');
      return (bucket && (bucket.name || bucket.window || bucket.id)) || '—';
    }
    const MONEY_CONFIG = { displayCurrency: 'CNY', cnyPerUsd: 7.2 };
    function setDisplayConfig(config = {}) {
      MONEY_CONFIG.displayCurrency = config && config.displayCurrency === 'USD' ? 'USD' : 'CNY';
      MONEY_CONFIG.cnyPerUsd = Number(config && config.cnyPerUsd) > 0 ? Number(config.cnyPerUsd) : 7.2;
    }
    function money(value, currency) {
      const num = Number(value);
      if (!Number.isFinite(num)) return '—';
      let converted = num;
      let cur = currency || 'CNY';
      if (MONEY_CONFIG.displayCurrency === 'USD' && cur === 'CNY') { converted = num / MONEY_CONFIG.cnyPerUsd; cur = 'USD'; }
      else if (MONEY_CONFIG.displayCurrency === 'CNY' && cur === 'USD') { converted = num * MONEY_CONFIG.cnyPerUsd; cur = 'CNY'; }
      const symbol = cur === 'USD' ? '$' : cur === 'CNY' ? '¥' : '';
      return symbol + converted.toFixed(converted >= 100 ? 0 : 2) + (symbol ? '' : ' ' + cur);
    }
    function tokens(value) {
      const num = Number(value);
      if (!Number.isFinite(num)) return '—';
      if (num >= 1e9) return (num / 1e9).toFixed(2) + 'B';
      if (num >= 1e6) return (num / 1e6).toFixed(2) + 'M';
      if (num >= 1e3) return (num / 1e3).toFixed(1) + 'K';
      return String(Math.round(num));
    }
    function preview(value, max = 220) {
      if (value === null || value === undefined) return '';
      try {
        const text = typeof value === 'string' ? value : JSON.stringify(value);
        return text.length > max ? text.slice(0, max - 1) + '…' : text;
      } catch { return String(value).slice(0, max); }
    }
    function WalletIcon() {
      return h('svg', { className: 'bo-shield', viewBox: '0 0 64 64', 'aria-hidden': 'true' },
        h('defs', null, h('linearGradient', { id: 'boWalletGrad', x1: '0', y1: '0', x2: '1', y2: '1' },
          h('stop', { offset: '0%', stopColor: '#22d3ee' }), h('stop', { offset: '100%', stopColor: '#8b5cf6' }))),
        h('rect', { x: 9, y: 17, width: 46, height: 32, rx: 8, fill: 'url(#boWalletGrad)', stroke: 'color-mix(in srgb, #ffffff 34%, transparent)', strokeWidth: '1.5' }),
        h('path', { d: 'M13 23c0-4 3-7 7-7h24c4 0 7 3 7 7v4H13z', fill: 'color-mix(in srgb, #22d3ee 55%, #4f7cff)' }),
        h('circle', { cx: 44, cy: 35, r: 5, fill: 'var(--dsw-alias-bg-layer-1,#151923)' }),
        h('path', { d: 'M18 35h13M18 41h8', stroke: 'rgba(255,255,255,.8)', strokeWidth: 2.5, strokeLinecap: 'round' })
      );
    }
    function SidebarIcon({ size }) {
      const edge = typeof size === 'number' ? size : 18;
      return h('svg', { width: edge, height: edge, viewBox: '0 0 64 64', 'aria-hidden': 'true', style: { display: 'block' } },
        h('rect', { x: 8, y: 16, width: 48, height: 34, rx: 9, fill: 'currentColor' }),
        h('circle', { cx: 44, cy: 33, r: 5, fill: 'var(--dsw-alias-bg-layer-1,#151923)' }),
        h('path', { d: 'M18 33h12', stroke: 'var(--dsw-alias-bg-layer-1,#151923)', strokeWidth: 5, strokeLinecap: 'round' })
      );
    }
    function Gauge({ score, label, tone = 'low' }) {
      const radius = 46;
      const circumference = 2 * Math.PI * radius;
      const safe = Math.max(0, Math.min(100, Number(score) || 0));
      const offset = circumference * (1 - safe / 100);
      const gradientId = 'boGaugeGrad-' + tone;
      const colors = tone === 'high' ? ['#f59e0b', '#ef4444'] : ['#22c55e', '#22d3ee'];
      return h('div', { className: 'bo-gauge-wrap' },
        h('svg', { className: 'bo-gauge', viewBox: '0 0 126 126', role: 'img', 'aria-label': label },
          h('defs', null, h('linearGradient', { id: gradientId, x1: '0', y1: '0', x2: '1', y2: '1' },
            h('stop', { offset: '0%', stopColor: colors[0] }), h('stop', { offset: '100%', stopColor: colors[1] }))),
          h('circle', { className: 'bo-gauge-track', cx: '63', cy: '63', r: radius, fill: 'none', strokeWidth: '9' }),
          h('circle', { className: 'bo-gauge-arc', cx: '63', cy: '63', r: radius, fill: 'none', strokeWidth: '9', strokeLinecap: 'round', strokeDasharray: String(circumference), strokeDashoffset: String(offset), transform: 'rotate(-90 63 63)', style: { stroke: 'url(#' + gradientId + ')' } })
        ),
        h('div', { className: 'bo-gauge-center' },
          h('b', { className: 'bo-gauge-num' }, String(Math.round(Number(score) || 0))),
          h('span', { className: 'bo-gauge-cap' }, label)
        )
      );
    }
    function CollapsibleGroup({ title, count, defaultOpen = false, children }) {
      const [open, setOpen] = react.useState(defaultOpen);
      return h('div', { className: 'bo-group' + (open ? ' is-open' : '') },
        h('button', { type: 'button', className: 'bo-group-toggle', 'aria-expanded': open, onClick: () => setOpen((value) => !value) },
          h('span', { className: 'bo-group-chevron', 'aria-hidden': 'true' }, h('svg', { viewBox: '0 0 16 16', width: '14', height: '14' }, h('path', { d: 'M4.5 6.25 8 9.75l3.5-3.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' }))),
          h('span', { className: 'bo-group-title' }, title),
          h('span', { className: 'bo-group-count' }, count)
        ),
        h('div', { className: 'bo-group-body', 'aria-hidden': !open },
          h('div', { className: 'bo-group-inner' }, h('div', { className: 'bo-group-pad' }, h('div', { className: 'bo-list bo-inv-list' }, children)))
        )
      );
    }
    function CollapsibleCard({ title, subtitle, count, defaultOpen = false, children }) {
      const [open, setOpen] = react.useState(defaultOpen);
      return h('div', { className: 'bo-card bo-collapsible' + (open ? ' is-open' : '') },
        h('button', { type: 'button', className: 'bo-card-toggle', 'aria-expanded': open, onClick: () => setOpen((value) => !value) },
          h('span', { className: 'bo-group-chevron', 'aria-hidden': 'true' }, h('svg', { viewBox: '0 0 16 16', width: '14', height: '14' }, h('path', { d: 'M4.5 6.25 8 9.75l3.5-3.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' }))),
          h('span', { className: 'bo-card-title' }, title),
          h('span', { className: 'bo-card-toggle-stats' }, subtitle + (count !== undefined ? ' · ' + count : ''))
        ),
        h('div', { className: 'bo-group-body', 'aria-hidden': !open }, h('div', { className: 'bo-group-inner' }, children))
      );
    }
    function IntegrationCapsule({ item, t }) {
      const [open, setOpen] = react.useState(!(item.installed === true));
      const status = item.installed ? (item.enabled ? 'ok' : 'warn') : 'off';
      const stateText = item.installed ? (item.enabled ? t('matrix.installed') : t('matrix.disabled')) : t('matrix.missing');
      const caps = Array.isArray(item.capabilities) ? item.capabilities : [];
      const surfaces = Array.isArray(item.surface) ? item.surface : [];
      const summaryKey = 'matrix.summary.' + item.id;
      const summaryText = t(summaryKey) === summaryKey ? (item.summary || '') : t(summaryKey);
      const linkageKey = 'matrix.linkage.' + item.id;
      const linkageText = t(linkageKey) === linkageKey ? '' : t(linkageKey);
      const compatKey = 'matrix.compat.' + (item.compatibility || 'compatible');
      const compatText = item.compatibility && t(compatKey) !== compatKey ? t(compatKey) : '';
      return h('div', { className: 'bo-int bo-int-node bo-int-capsule' + (open ? ' is-open' : ''), title: item.name },
        h('button', { type: 'button', className: 'bo-int-capsule-head', 'aria-expanded': open, onClick: () => setOpen((value) => !value) },
          h('span', { className: 'bo-group-chevron', 'aria-hidden': 'true' }, h('svg', { viewBox: '0 0 16 16', width: '14', height: '14' }, h('path', { d: 'M4.5 6.25 8 9.75l3.5-3.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' }))),
          h('span', { className: 'bo-dot ' + status }),
          h('span', { className: 'bo-int-name' }, item.name),
          h('span', { className: 'bo-int-meta' }, item.version || '—'),
          h('span', { className: 'bo-int-cap' }, roleLabel(item.role, t)),
          h('span', { className: 'bo-int-state' }, stateText),
          compatText ? h('span', { className: 'bo-int-state ' + (item.compatibility === 'compatible' ? 'on' : 'find') }, compatText) : null,
          item.maturity === 'experimental' ? h('span', { className: 'bo-int-state find' }, t('matrix.experimental')) : null,
          item.origin === 'patch' ? h('span', { className: 'bo-int-state find' }, t('matrix.patch')) : null
        ),
        h('div', { className: 'bo-int-capsule-body', 'aria-hidden': !open },
          h('div', { className: 'bo-int-capsule-inner' },
            h('div', { className: 'bo-int-desc' }, summaryText + (linkageText ? '\n' + linkageText : '')),
            caps.length ? h('div', { className: 'bo-chips' }, caps.map((c, i) => h('span', { className: 'bo-int-cap', key: i }, capabilityLabel(c, t)))) : null,
            surfaces.length ? h('div', { className: 'bo-int-data' }, fmt(t('matrix.surfaceLine'), { value: surfaces.join(' · ') })) : null,
            item.testedVersion ? h('div', { className: 'bo-int-data' }, fmt(t('matrix.testedLine'), { value: item.testedVersion })) : null,
            item.maturityNote ? h('div', { className: 'bo-int-data' }, officerShell.localized(item.maturityNote, t)) : null
          )
        )
      );
    }

    function QuotaGroupRow({ group, t, stale = false }) {
      const [open, setOpen] = react.useState(false);
      const buckets = Array.isArray(group.buckets) ? group.buckets : [];
      const summary = buckets.map((b) => quotaBucketLabel(b, t) + ' ' + (b.remainingPercent === null || b.remainingPercent === undefined ? '—' : b.remainingPercent + '%')).join(' · ');
      const chevron = h('svg', { viewBox: '0 0 16 16', width: '11', height: '11' }, h('path', { d: 'M5 3.5 10.5 8 5 12.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.7', strokeLinecap: 'round', strokeLinejoin: 'round' }));
      return h('div', { className: 'bo-qgroup' + (open ? ' is-open' : '') },
        h('button', { type: 'button', className: 'bo-qgroup-head', 'aria-expanded': open, onClick: () => setOpen((value) => !value) },
          h('span', { className: 'bo-qgroup-chevron' }, chevron),
          h('span', { className: 'bo-dot ' + (stale ? 'warn' : 'ok') }),
          h('span', { className: 'bo-qgroup-name' }, group.name || '—'),
          h('span', { className: 'bo-qgroup-summary' }, summary)
        ),
        group.description ? h('div', { className: 'bo-qdesc', style: { marginTop: '2px' } }, group.description) : null,
        open ? h(QuotaBucketRows, { buckets, t }) : null
      );
    }

    function QuotaProviderRow({ title, syncText, error, groups, t, stale = false }) {
      const [open, setOpen] = react.useState(false);
      const summary = [fmt(t('quota.groupsCount'), { n: groups.length }), syncText].filter(Boolean).join(' · ');
      const chevron = h('svg', { viewBox: '0 0 16 16', width: '11', height: '11' }, h('path', { d: 'M5 3.5 10.5 8 5 12.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.7', strokeLinecap: 'round', strokeLinejoin: 'round' }));
      return h('div', { className: 'bo-qgroup' + (open ? ' is-open' : '') },
        h('button', { type: 'button', className: 'bo-qgroup-head', 'aria-expanded': open, onClick: () => setOpen((value) => !value) },
          h('span', { className: 'bo-qgroup-chevron' }, chevron),
          h('span', { className: 'bo-dot ' + (stale || error ? 'warn' : 'ok') }),
          h('span', { className: 'bo-qgroup-name' }, title),
          h('span', { className: 'bo-qgroup-summary' }, summary)
        ),
        open ? h('div', { className: 'bo-qnested' },
          error ? h('div', { className: 'bo-int-data', style: { paddingLeft: 0, margin: '0 0 4px' } }, error) : null,
          groups.length > 0 ? groups.map((group, gi) => h(QuotaGroupRow, { key: String(group.name || gi) + gi, group, t, stale })) : h('div', { className: 'bo-empty' }, t('quota.groupEmpty'))
        ) : null
      );
    }

    function QuotaBucketRows({ buckets, t }) {
      return h('div', { className: 'bo-qbuckets' }, buckets.map((w, index) => {
        const pct = w.remainingPercent === null || w.remainingPercent === undefined ? null : Math.max(0, Math.min(100, Number(w.remainingPercent) || 0));
        const reset = formatResetTime(w.resetTime, t);
        return h('div', { className: 'bo-qbucket', key: w.id || index },
          h('div', { className: 'bo-qbucket-row' }, h('span', null, quotaBucketLabel(w, t)), h('span', { className: 'bo-qbucket-pct' }, pct === null ? '—' : pct + '%')),
          pct === null ? null : h('div', { className: 'bo-qbar' }, h('div', { className: 'bo-qbar-fill', style: { width: pct + '%' } })),
          reset ? h('div', { className: 'bo-qreset' }, reset) : null,
          w.description ? h('div', { className: 'bo-qdesc' }, w.description) : null
        );
      }));
    }

    function PlanRow({ plan, t }) {
      const [open, setOpen] = react.useState(false);
      const buckets = Array.isArray(plan.quotaBuckets) ? plan.quotaBuckets : [];
      const hasBuckets = buckets.length > 0;
      const summary = buckets.map((b) => quotaBucketLabel(b, t) + ' ' + (b.remainingPercent === null || b.remainingPercent === undefined ? '—' : b.remainingPercent + '%')).join(' · ');
      const stateText = plan.planError ? plan.planError : (plan.stale ? t('quota.staleBadge') : t('quota.planReady'));
      const chevron = h('svg', { viewBox: '0 0 16 16', width: '11', height: '11' }, h('path', { d: 'M5 3.5 10.5 8 5 12.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.7', strokeLinecap: 'round', strokeLinejoin: 'round' }));
      return h('div', { className: 'bo-qgroup' + (open ? ' is-open' : '') },
        h('button', { type: 'button', className: 'bo-qgroup-head', 'aria-expanded': hasBuckets ? open : undefined, disabled: !hasBuckets, onClick: () => { if (hasBuckets) setOpen((value) => !value); } },
          hasBuckets ? h('span', { className: 'bo-qgroup-chevron' }, chevron) : h('span', { style: { width: '16px', flex: 'none' } }),
          h('span', { className: 'bo-dot ' + (plan.planError || plan.stale ? 'warn' : 'ok') }),
          h('span', { className: 'bo-qgroup-name' }, plan.displayName || plan.provider),
          h('span', { className: 'bo-qgroup-summary' }, summary || stateText)
        ),
        open ? h(QuotaBucketRows, { buckets, t }) : null
      );
    }

    function budgetRingGradient(record) {
      const total = Number(record.usedWeighted) || 0;
      if (!(total > 0)) return 'conic-gradient(#64748b 0 100%)';
      const colors = ['#818cf8', '#f59e0b', '#34d399', '#f472b6', '#facc15', '#a855f7'];
      const parts = [];
      let cursor = 0;
      const own = Math.max(0, Number(record.ownUsedWeighted) || 0);
      const ownEnd = Math.min(100, (own / total) * 100);
      if (ownEnd > 0) { parts.push('#22d3ee ' + cursor.toFixed(2) + '% ' + ownEnd.toFixed(2) + '%'); cursor = ownEnd; }
      const children = Array.isArray(record.children) ? record.children : [];
      children.forEach((child, index) => {
        const share = Math.max(0, (Number(child.usedWeighted) || 0) / total) * 100;
        if (share <= 0) return;
        const end = Math.min(100, cursor + share);
        parts.push(colors[index % colors.length] + ' ' + cursor.toFixed(2) + '% ' + end.toFixed(2) + '%');
        cursor = end;
      });
      if (cursor < 100) parts.push('#64748b ' + cursor.toFixed(2) + '% 100%');
      return 'conic-gradient(' + parts.join(',') + ')';
    }

    function BudgetRecordRow({ record: r, t, depth = 0, passThrough = false, activeScheme = null, onGranted = null }) {
      const [open, setOpen] = react.useState(false);
      const [grantAmount, setGrantAmount] = react.useState('');
      const [grantUnit, setGrantUnit] = react.useState('weightedTokens');
      const [grantBusy, setGrantBusy] = react.useState(false);
      const [grantNotice, setGrantNotice] = react.useState(null);
      const grantAllowed = Boolean(activeScheme && activeScheme.controller === 'budget-watch');
      const runGrant = react.useCallback(async () => {
        const parsedAmount = parseBudgetInput(grantAmount);
        if (!parsedAmount.ok) { setGrantNotice({ ok: false, message: t('grant.invalid') }); return; }
        const amountValue = parsedAmount.amount;
        const effectiveUnit = parsedAmount.unit || grantUnit;
        if (!grantAllowed) { setGrantNotice({ ok: false, message: t('grant.unavailable') }); return; }
        setGrantBusy(true); setGrantNotice(null);
        try {
          const previewResponse = await fetch('/budget-officer/api/scheme/preview', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ schemeId: activeScheme.id, amount: amountValue, unit: effectiveUnit }) });
          const previewBody = await previewResponse.json().catch(() => null);
          if (!previewResponse.ok || !previewBody || previewBody.ok === false) throw new Error((previewBody && previewBody.error) || ('HTTP ' + previewResponse.status));
          const grantTokens = Math.max(1, Math.ceil(Number(previewBody.native && previewBody.native.value) || 0));
          const grantResponse = await fetch('/budget-officer/api/grant', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ sessionId: r.sessionId, tokens: grantTokens, note: 'budget-officer panel grant' }) });
          const grantBody = await grantResponse.json().catch(() => null);
          if (!grantResponse.ok || !grantBody || grantBody.ok === false) throw new Error((grantBody && grantBody.error) || ('HTTP ' + grantResponse.status));
          setGrantNotice({ ok: true, message: fmt(t('grant.done'), { tokens: tokens(grantBody.deferred ? grantBody.nextGrantTokens : grantTokens) }) });
          setGrantAmount('');
          if (typeof onGranted === 'function') await onGranted();
        } catch (error) {
          setGrantNotice({ ok: false, message: t('grant.failed') + ': ' + (error instanceof Error ? error.message : String(error)) });
        } finally { setGrantBusy(false); }
      }, [grantAmount, grantUnit, grantAllowed, activeScheme, r.sessionId, t, onGranted]);
      const children = Array.isArray(r.children) ? r.children : [];
      const hasChildren = children.length > 0;
      const pctValue = r.pct === null || r.pct === undefined ? 0 : Number(r.pct);
      const pct = Math.min(100, pctValue);
      const tone = r.overBudget || pctValue >= 100 ? 'bad' : (r.overThreshold || pctValue >= 60 ? 'warn' : '');
      const granted = Number(r.granted) || 0;
      const used = Number(r.usedWeighted) || 0;
      const remaining = Number(r.remaining) || 0;
      const overage = Number(r.overage) || 0;
      const thresholdPoints = Array.isArray(r.thresholds) ? r.thresholds : [];
      const sharePct = used > 0 ? Math.round(((Number(r.subagentUsedWeighted) || 0) / used) * 100) : 0;
      const metaText = granted > 0
        ? (overage > 0 ? fmt(t('records.remainingOver'), { over: tokens(overage), granted: tokens(granted), pct: pctValue.toFixed(0) }) : fmt(t('records.remaining'), { remaining: tokens(remaining), granted: tokens(granted), pct: pctValue.toFixed(0) }))
        : fmt(t('records.noGrant'), { used: tokens(used) });
      const chevron = h('svg', { viewBox: '0 0 16 16', width: '12', height: '12' }, h('path', { d: 'M5 3.5 10.5 8 5 12.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.7', strokeLinecap: 'round', strokeLinejoin: 'round' }));
      const detailText = granted > 0
        ? (overage > 0 ? fmt(t('records.detailOver'), { used: tokens(used), over: tokens(overage), granted: tokens(granted) }) : fmt(t('records.detail'), { used: tokens(used), remaining: tokens(remaining), granted: tokens(granted) }))
        : fmt(t('records.noGrant'), { used: tokens(used) });
      return h('div', { className: 'bo-rec-row' },
        h('div', { className: 'bo-rec-head' },
          h('button', { type: 'button', className: 'bo-rec-toggle' + (open ? ' is-open' : ''), 'aria-expanded': open, 'aria-label': t(open ? 'records.collapse' : 'records.expand'), onClick: () => setOpen((value) => !value) }, chevron),
          hasChildren ? h('span', { className: 'bo-rec-ring-wrap', title: fmt(t('records.subagentShare'), { pct: sharePct }) }, h('span', { className: 'bo-rec-ring', style: { background: budgetRingGradient(r) } }), h('span', { className: 'bo-rec-ring-hole' })) : null,
          h('span', { className: 'bo-dot ' + (r.overBudget ? 'err' : r.overThreshold ? 'warn' : 'ok') }),
          h('span', { className: 'bo-int-name', title: r.sessionId }, (r.title ? r.title : fmt(t('records.session'), { id: String(r.sessionId).slice(0, 8) })) + (r.overBudget ? t('records.overBudgetSuffix') : r.overThreshold ? t('records.overThresholdSuffix') : '')),
          passThrough && depth > 0 ? h('span', { className: 'bo-rec-badge' }, t('records.passThrough')) : null,
          hasChildren ? h('span', { className: 'bo-rec-badge' }, fmt(t('records.children'), { n: children.length })) : null,
          hasChildren && sharePct > 0 ? h('span', { className: 'bo-rec-badge' }, fmt(t('records.subagentShare'), { pct: sharePct })) : null,
          h('span', { className: 'bo-int-meta' + (overage > 0 ? ' bo-rec-remain over' : '') }, metaText)
        ),
        h('div', { className: 'bo-inv-details' },
          h('div', { className: 'bo-bar bo-rec-bar' },
            h('div', { className: 'bo-bar-fill ' + tone, style: { width: pct + '%' } }),
            thresholdPoints.map((point, index) => h('span', { key: index, className: 'bo-rec-tick' + (point.reached ? ' reached' : ''), title: fmt(t('records.thresholdAt'), { pct: Math.round(point.ratio * 100), at: tokens(point.atWeighted || 0) }) + (point.reached ? ' · ' + t('records.reached') : ''), style: { left: Math.max(0, Math.min(100, point.ratio * 100)) + '%' } }))
          )
        ),
        open ? h('div', { className: 'bo-rec-details' },
          h('div', { className: 'bo-rec-detail' }, detailText),
          thresholdPoints.length > 0 ? h('div', { className: 'bo-rec-thresholds' }, thresholdPoints.map((point, index) => h('span', { key: index, className: 'bo-rec-threshold' + (point.reached ? ' reached' : '') }, fmt(t('records.thresholdAt'), { pct: Math.round(point.ratio * 100), at: point.atWeighted === null || point.atWeighted === undefined ? '—' : tokens(point.atWeighted) }) + (point.reached ? ' · ' + t('records.reached') : '')))) : null,
          activeScheme ? h('div', { className: 'bo-rec-grant' },
            h('div', { className: 'bo-card-sub' }, t('grant.title') + ' · ' + activeScheme.name),
            h('div', { className: 'bo-status err', style: { marginTop: '4px' } }, t('grant.unverifiedWarning')),
            grantAllowed ? h('div', { className: 'bo-rec-grant-form' },
              h('label', { className: 'bo-field' }, t('grant.amount'), h('input', { className: 'bo-input', type: 'text', inputMode: 'decimal', placeholder: t('grant.amountPlaceholder'), value: grantAmount, onChange: (e) => setGrantAmount(e.target.value) })),
              h('label', { className: 'bo-field' }, t('grant.unit'), h('select', { className: 'bo-input', value: grantUnit, onChange: (e) => setGrantUnit(e.target.value) }, ['weightedTokens', 'rawTokens', 'CNY', 'USD'].map((u) => h('option', { key: u, value: u }, u)))),
              h('button', { type: 'button', className: 'bo-btn bo-btn-mini bo-btn-primary', disabled: grantBusy, onClick: runGrant }, grantBusy ? t('action.working') : t('grant.submit'))
            ) : h('div', { className: 'bo-int-data' }, t('grant.unavailable')),
            grantAllowed ? h('div', { className: 'bo-int-data', style: { marginTop: '4px' } }, t('grant.amountHint')) : null,
            grantNotice ? h('div', { className: 'bo-status ' + (grantNotice.ok ? 'ok' : 'err'), style: { marginTop: '6px' } }, grantNotice.message) : null
          ) : null,
          hasChildren ? h('div', { className: 'bo-rec-children' }, children.map((child, index) => h(BudgetRecordRow, { key: String(child.sessionId || index) + index, record: child, t, depth: depth + 1, passThrough, activeScheme, onGranted }))) : null
        ) : null
      );
    }

    const FAMILY_HUES = [192, 232, 36, 160, 330, 272, 48, 205, 350, 100, 12, 300];
    const FAMILY_SATURATION = 72;
    const VARIANT_BASE_LIGHTNESS = 56;
    const VARIANT_LIGHTNESS_STEP = 10;
    const VARIANT_LIGHTNESS_ORDER = [0, 1, -1, 2, -2, 3, -3];
    const VARIANT_MIN_LIGHTNESS = 26;
    const VARIANT_MAX_LIGHTNESS = 86;
    const MODEL_FALLBACK_COLOR = '#64748b';

    function familyHueAt(index) {
      const base = FAMILY_HUES[index % FAMILY_HUES.length];
      const cycle = Math.floor(index / FAMILY_HUES.length);
      return (base + cycle * 137.508) % 360;
    }
    function variantColorFor(familyHue, variantIndex) {
      const orderIndex = variantIndex % VARIANT_LIGHTNESS_ORDER.length;
      const cycle = Math.floor(variantIndex / VARIANT_LIGHTNESS_ORDER.length);
      const baseLightness = VARIANT_BASE_LIGHTNESS - cycle * 4;
      const lightness = Math.max(VARIANT_MIN_LIGHTNESS, Math.min(VARIANT_MAX_LIGHTNESS,
        baseLightness + VARIANT_LIGHTNESS_ORDER[orderIndex] * VARIANT_LIGHTNESS_STEP));
      return 'hsl(' + Math.round(familyHue) + ' ' + FAMILY_SATURATION + '% ' + Math.round(lightness) + '%)';
    }
    function buildModelColorMap(labels) {
      const unique = [...new Set((Array.isArray(labels) ? labels : []).map((label) => String(label || '?')))].sort();
      const families = new Map();
      for (const label of unique) {
        const family = modelFamilyOf({ model: label });
        if (!families.has(family)) families.set(family, []);
        families.get(family).push(label);
      }
      const familyKeys = [...families.keys()].sort();
      const colors = new Map();
      familyKeys.forEach((family, familyIndex) => {
        const hue = familyHueAt(familyIndex);
        families.get(family).forEach((label, variantIndex) => {
          colors.set(label, variantColorFor(hue, variantIndex));
        });
      });
      return colors;
    }

    function modelCostOf(m) {
      const value = m && m.costFinalCny !== undefined && m.costFinalCny !== null ? m.costFinalCny : (m && m.cost);
      return Number(value) || 0;
    }
    function emptyFundingCard() {
      return { name: '', price: '', currency: 'CNY', startAt: '', endAt: '', cycleDays: '30', refreshDays: '7', refreshHour: '', refreshAnchorDay: '', shared: false, windowPctRows: [], quotaTotal: '', quotaValueCny: '', discountFactor: '', modelFactorRows: [], modelMultiplierRows: [], probeModelRows: [], segmentRows: [], providerPrefixes: '', modelPrefixes: '', note: '' };
    }
    function fundingPlansToCards(plans) {
      const list = Array.isArray(plans) ? plans : [];
      return list.map((plan) => ({
        name: typeof plan.name === 'string' ? plan.name : '',
        price: plan.price !== undefined && plan.price !== null ? String(plan.price) : '',
        currency: plan.currency === 'USD' ? 'USD' : 'CNY',
        startAt: typeof plan.startAt === 'string' ? plan.startAt : '',
        endAt: typeof plan.endAt === 'string' ? plan.endAt : '',
        cycleDays: plan.cycleDays !== undefined && plan.cycleDays !== null ? String(plan.cycleDays) : '',
        refreshDays: plan.refreshDays !== undefined && plan.refreshDays !== null ? String(plan.refreshDays) : '',
        refreshHour: plan.refreshHour !== undefined && plan.refreshHour !== null ? String(plan.refreshHour) : '',
        refreshAnchorDay: plan.refreshAnchorDay !== undefined && plan.refreshAnchorDay !== null ? String(plan.refreshAnchorDay) : '',
        shared: plan.shared === true,
        windowPctRows: plan.windowUsedPct && typeof plan.windowUsedPct === 'object' && !Array.isArray(plan.windowUsedPct) ? Object.entries(plan.windowUsedPct).map(([date, pct]) => ({ date: String(date), pct: String(pct) })) : [],
        quotaTotal: plan.quotaTotal !== undefined && plan.quotaTotal !== null ? String(plan.quotaTotal) : '',
        quotaValueCny: plan.quotaValueCny !== undefined && plan.quotaValueCny !== null ? String(plan.quotaValueCny) : '',
        discountFactor: plan.discountFactor !== undefined && plan.discountFactor !== null ? String(plan.discountFactor) : '',
        modelFactorRows: plan.modelDiscountFactors && typeof plan.modelDiscountFactors === 'object' && !Array.isArray(plan.modelDiscountFactors) ? Object.entries(plan.modelDiscountFactors).map(([prefix, factor]) => ({ prefix: String(prefix), factor: String(factor) })) : [],
        modelMultiplierRows: plan.modelMultipliers && typeof plan.modelMultipliers === 'object' && !Array.isArray(plan.modelMultipliers) ? Object.entries(plan.modelMultipliers).map(([prefix, multiplier]) => ({ prefix: String(prefix), multiplier: String(multiplier) })) : [],
        probeModelRows: plan.probeModels && typeof plan.probeModels === 'object' && !Array.isArray(plan.probeModels) ? Object.entries(plan.probeModels).map(([prefix, model]) => ({ prefix: String(prefix), model: String(model) })) : [],
        segmentRows: (Array.isArray(plan.segments) ? plan.segments : []).map((segment) => ({ startAt: String(segment && segment.startAt || ''), endAt: String(segment && segment.endAt || ''), discountFactor: segment && segment.discountFactor !== undefined && segment.discountFactor !== null ? String(segment.discountFactor) : '', windowQuotaCny: segment && segment.windowQuotaCny !== undefined && segment.windowQuotaCny !== null ? String(segment.windowQuotaCny) : '' })),
        providerPrefixes: Array.isArray(plan.providerPrefixes) ? plan.providerPrefixes.join(', ') : '',
        modelPrefixes: Array.isArray(plan.modelPrefixes) ? plan.modelPrefixes.join(', ') : '',
        note: typeof plan.note === 'string' ? plan.note : ''
      }));
    }
    function splitFundingList(value) {
      return [...new Set(String(value || '').split(/[,，\s]+/).map((item) => item.trim().toLowerCase()).filter(Boolean))];
    }
    function fundingCardsToPlans(cards, t) {
      return (Array.isArray(cards) ? cards : []).map((card) => {
        const windowUsedPct = {};
        for (const row of Array.isArray(card.windowPctRows) ? card.windowPctRows : []) {
          const date = String(row && row.date || '').trim();
          const pctRaw = row && row.pct !== undefined && row.pct !== null ? String(row.pct).trim() : '';
          if (date === '' && pctRaw === '') continue;
          const pct = Number(pctRaw);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(pct) || pct < 0 || pct > 100) throw new Error(typeof t === 'function' ? t('funding.invalidWindowPct') : 'windowUsedPct row needs YYYY-MM-DD and a percentage 0-100');
          windowUsedPct[date] = pct;
        }
        const plan = {
          name: String(card.name || '').trim(),
          price: Number(card.price),
          currency: card.currency === 'USD' ? 'USD' : 'CNY',
          startAt: String(card.startAt || '').trim(),
          cycleDays: Number(card.cycleDays) || 30,
          refreshDays: Number(card.refreshDays) || 7,
          ...(card.refreshHour === '' || card.refreshHour === null || card.refreshHour === undefined ? {} : { refreshHour: Number(card.refreshHour) }),
          shared: card.shared === true,
          windowUsedPct,
          quotaTotal: card.quotaTotal === '' || card.quotaTotal === null || card.quotaTotal === undefined ? null : Number(card.quotaTotal),
          quotaValueCny: card.quotaValueCny === '' || card.quotaValueCny === null || card.quotaValueCny === undefined ? null : Number(card.quotaValueCny),
          providerPrefixes: splitFundingList(card.providerPrefixes),
          modelPrefixes: splitFundingList(card.modelPrefixes)
        };
        const rawRefreshAnchorDay = card.refreshAnchorDay === null || card.refreshAnchorDay === undefined ? '' : String(card.refreshAnchorDay).trim();
        if (rawRefreshAnchorDay !== '') plan.refreshAnchorDay = Number(rawRefreshAnchorDay);
        const rawDiscountFactor = card.discountFactor === null || card.discountFactor === undefined ? '' : String(card.discountFactor).trim();
        if (rawDiscountFactor !== '') {
          const discountFactor = Number(rawDiscountFactor);
          if (!Number.isFinite(discountFactor) || !(discountFactor > 0 && discountFactor <= 1)) {
            throw new Error(typeof t === 'function' ? t('funding.invalidDiscountFactor') : 'discountFactor must be a number in (0, 1]');
          }
          plan.discountFactor = discountFactor;
        }
        const modelDiscountFactors = {};
        for (const row of Array.isArray(card.modelFactorRows) ? card.modelFactorRows : []) {
          const prefix = String(row && row.prefix || '').trim().toLowerCase();
          const factorRaw = row && row.factor !== undefined && row.factor !== null ? String(row.factor).trim() : '';
          if (prefix === '' && factorRaw === '') continue;
          const factor = Number(factorRaw);
          if (!prefix || prefix === '*' || !Number.isFinite(factor) || !(factor > 0 && factor <= 1)) throw new Error(typeof t === 'function' ? t('funding.invalidModelDiscountFactors') : 'modelDiscountFactors rows need a non-empty prefix (not *) and a factor in (0, 1]');
          modelDiscountFactors[prefix] = factor;
        }
        if (Object.keys(modelDiscountFactors).length > 0) plan.modelDiscountFactors = modelDiscountFactors;
        const modelMultipliers = {};
        for (const row of Array.isArray(card.modelMultiplierRows) ? card.modelMultiplierRows : []) {
          const prefix = String(row && row.prefix || '').trim().toLowerCase();
          const multiplierRaw = row && row.multiplier !== undefined && row.multiplier !== null ? String(row.multiplier).trim() : '';
          if (prefix === '' && multiplierRaw === '') continue;
          const multiplier = Number(multiplierRaw);
          if (!prefix || prefix === '*' || !Number.isFinite(multiplier) || !(multiplier > 0)) throw new Error(typeof t === 'function' ? t('funding.invalidModelMultipliers') : 'modelMultipliers rows need a non-empty prefix (not *) and a positive multiplier');
          modelMultipliers[prefix] = multiplier;
        }
        if (Object.keys(modelMultipliers).length > 0) plan.modelMultipliers = modelMultipliers;
        const probeModels = {};
        for (const row of Array.isArray(card.probeModelRows) ? card.probeModelRows : []) {
          const prefix = String(row && row.prefix || '').trim().toLowerCase();
          const model = String(row && row.model || '').trim();
          if (prefix === '' && model === '') continue;
          if (!prefix || !model) throw new Error(typeof t === 'function' ? t('funding.invalidProbeModels') : 'probeModels rows need both a prefix (or *) and a CLI model id');
          probeModels[prefix] = model;
        }
        if (Object.keys(probeModels).length > 0) plan.probeModels = probeModels;
        const segments = [];
        for (const row of Array.isArray(card.segmentRows) ? card.segmentRows : []) {
          const startAt = String(row && row.startAt || '').trim();
          const endAt = String(row && row.endAt || '').trim();
          const factorRaw = row && row.discountFactor !== undefined && row.discountFactor !== null ? String(row.discountFactor).trim() : '';
          const quotaRaw = row && row.windowQuotaCny !== undefined && row.windowQuotaCny !== null ? String(row.windowQuotaCny).trim() : '';
          if (startAt === '' && endAt === '' && factorRaw === '' && quotaRaw === '') continue;
          const discountFactor = Number(factorRaw);
          if (!startAt || !endAt || !Number.isFinite(discountFactor) || !(discountFactor > 0 && discountFactor <= 1)) throw new Error(typeof t === 'function' ? t('funding.invalidSegments') : 'segments rows need startAt, endAt and discountFactor in (0, 1]');
          const segment = { startAt, endAt, discountFactor };
          if (quotaRaw !== '') {
            const windowQuotaCny = Number(quotaRaw);
            if (!Number.isFinite(windowQuotaCny) || windowQuotaCny <= 0) throw new Error(typeof t === 'function' ? t('funding.invalidSegments') : 'segments windowQuotaCny must be a positive number');
            segment.windowQuotaCny = windowQuotaCny;
          }
          segments.push(segment);
        }
        if (segments.length > 0) plan.segments = segments;
        const endAt = String(card.endAt || '').trim();
        if (endAt) plan.endAt = endAt;
        const note = String(card.note || '').trim();
        if (note) plan.note = note;
        return plan;
      });
    }
    function parseBudgetInput(text) {
      const raw = String(text === null || text === undefined ? '' : text).trim();
      const match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(k|m|b)?\s*([a-zA-Z]*)$/i.exec(raw);
      if (!match) return { ok: false };
      const base = Number(match[1]);
      if (!Number.isFinite(base) || base <= 0) return { ok: false };
      const scaleKey = String(match[2] || '').toLowerCase();
      const scale = scaleKey === 'k' ? 1e3 : scaleKey === 'm' ? 1e6 : scaleKey === 'b' ? 1e9 : 1;
      const unitWord = String(match[3] || '').toLowerCase();
      let unit = null;
      if (unitWord === 'cny' || unitWord === 'rmb') unit = 'CNY';
      else if (unitWord === 'usd') unit = 'USD';
      else if (unitWord === 'weightedtokens' || unitWord === 'wtokens' || unitWord === 'wt') unit = 'weightedTokens';
      else if (unitWord === 'rawtokens' || unitWord === 'tokens' || unitWord === 'tok') unit = 'rawTokens';
      else if (unitWord !== '') return { ok: false };
      return { ok: true, amount: base * scale, unit };
    }
    function modelFamilyOf(m) {
      const name = String((m && (m.model || m.key)) || 'unknown');
      const base = name.includes('/') ? name.slice(name.indexOf('/') + 1) : name;
      const head = base.split(/[-_:\s]/)[0];
      return String(head || base || 'unknown').toLowerCase();
    }
    function groupModelsByPrefix(models) {
      const list = Array.isArray(models) ? models : [];
      const map = new Map();
      for (const m of list) {
        const key = modelFamilyOf(m);
        if (!map.has(key)) map.set(key, { key, label: key, items: [], tokens: 0, costCny: 0, calls: 0 });
        const group = map.get(key);
        group.items.push(m);
        group.tokens += Number(m.tokens) || 0;
        group.costCny += modelCostOf(m);
        group.calls += Number(m.calls) || 0;
      }
      const familyHues = new Map([...map.keys()].sort().map((key, index) => [key, familyHueAt(index)]));
      const groups = [...map.values()].sort((a, b) => (b.costCny - a.costCny) || (b.tokens - a.tokens));
      const totalCost = groups.reduce((n, g) => n + g.costCny, 0);
      const totalTokens = groups.reduce((n, g) => n + g.tokens, 0);
      const total = totalCost > 0 ? totalCost : totalTokens;
      groups.forEach((g, index) => {
        g.color = variantColorFor(familyHues.get(g.key) || 0, 0);
        const basis = totalCost > 0 ? g.costCny : g.tokens;
        g.share = total > 0 ? (basis / total) * 100 : 0;
      });
      return { groups, totalCost, totalTokens };
    }

    function ModelFamilyRow({ group, t, renderModelRow, dna = false, index = 0 }) {
      const [open, setOpen] = react.useState(false);
      const chevron = h('svg', { viewBox: '0 0 16 16', width: '11', height: '11' }, h('path', { d: 'M5 3.5 10.5 8 5 12.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.7', strokeLinecap: 'round', strokeLinejoin: 'round' }));
      return h('div', { className: 'bo-rec-row' },
        h('button', { type: 'button', className: 'bo-rec-head', style: { border: 0, background: 'transparent', color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer', padding: 0 }, 'aria-expanded': open, onClick: () => setOpen((value) => !value) },
          h('span', { className: 'bo-rec-toggle' + (open ? ' is-open' : '') }, chevron),
          dna ? h('span', { className: 'bo-dna-pos' }, '#' + (index + 1)) : null,
          dna ? h('span', { className: 'bo-dna-swatch', style: { background: group.color } }) : h('span', { className: 'bo-dot ok' }),
          h('span', { className: 'bo-int-name', title: group.label }, group.label),
          group.items.length > 1 ? h('span', { className: 'bo-rec-badge' }, fmt(t('usage.variants'), { n: group.items.length })) : null,
          h('span', { className: 'bo-int-meta' }, tokens(group.tokens) + (group.calls ? ' · ' + group.calls : '')),
          h('span', { className: 'bo-int-state on' }, money(group.costCny, 'CNY')),
          h('span', { className: 'bo-int-state' }, fmt(t('usage.share'), { pct: group.share.toFixed(1) }))
        ),
        open ? h('div', { className: 'bo-dna-children' }, group.items.map((item, itemIndex) => renderModelRow(item, itemIndex))) : null
      );
    }

    function ModelCostSection({ title = null, models, t, renderModelRow }) {
      const list = Array.isArray(models) ? models : [];
      const { groups } = groupModelsByPrefix(list);
      const head = title ? h('div', { className: 'bo-card-sub', style: { margin: '10px 0 4px' } }, title) : null;
      if (list.length === 0) return h('div', null, head, h('div', { className: 'bo-empty' }, '—'));
      return h('div', null, head,
        h('div', { className: 'bo-list' }, groups.map((group, index) => group.items.length === 1
          ? renderModelRow(group.items[0], index)
          : h(ModelFamilyRow, { key: group.key, group, t, renderModelRow })
        ))
      );
    }

    function DailyCostChart({ daily, t }) {
      const [view, setView] = react.useState('dna');
      const [caliber, setCaliber] = react.useState('ledger');
      const [showScheduled, setShowScheduled] = react.useState(true);
      const [hiddenModels, setHiddenModels] = react.useState([]);
      const list = Array.isArray(daily) ? daily : [];
      if (list.length === 0) return null;
      const hiddenSet = new Set(Array.isArray(hiddenModels) ? hiddenModels : []);
      const toggleModel = (label) => {
        setHiddenModels((previous) => {
          const prevList = Array.isArray(previous) ? previous : [];
          return prevList.includes(label) ? prevList.filter((item) => item !== label) : [...prevList, label];
        });
      };
      const hasAmortized = list.some((d) => d.amortizedTotalCny !== undefined || (Array.isArray(d.amortizedModels) && d.amortizedModels.length > 0) || (Array.isArray(d.scheduledBlocks) && d.scheduledBlocks.length > 0) || (Array.isArray(d.assumedModels) && d.assumedModels.length > 0) || (Number(d.assumedSelfCny) || 0) > 0);
      const amortized = hasAmortized && caliber === 'amortized';
      const modelLabels = [];
      const seenLabels = new Set();
      for (const day of list) {
        const rows = [...(Array.isArray(day.models) ? day.models : []), ...(Array.isArray(day.amortizedModels) ? day.amortizedModels : [])];
        for (const m of rows) {
          const label = String(m.model || m.key || '?');
          if (!seenLabels.has(label) && (Number(m.costCny) || 0) > 0) {
            seenLabels.add(label);
            modelLabels.push(label);
          }
        }
      }
      const modelColors = buildModelColorMap(modelLabels);
      const legendOrder = new Map(orderLegendLabels(modelLabels, t).map((label, index) => [label, index]));
      const sortRows = (rows) => rows.sort((a, b) => {
        const ai = legendOrder.has(a.label) ? legendOrder.get(a.label) : Number.MAX_SAFE_INTEGER;
        const bi = legendOrder.has(b.label) ? legendOrder.get(b.label) : Number.MAX_SAFE_INTEGER;
        return (ai - bi) || (b.cost - a.cost);
      });
      const segmentsOfLedger = (d) => {
        const total = Number(d.cost) || 0;
        const models = Array.isArray(d.models) ? d.models : [];
        const rows = sortRows(models.map((m) => ({ label: String(m.model || m.key || '?'), cost: Number(m.costCny) || 0 })).filter((m) => m.cost > 0));
        const modelTotal = rows.reduce((n, m) => n + m.cost, 0);
        let segs = rows.map((m) => ({ label: m.label, cost: m.cost, color: modelColors.get(m.label) || MODEL_FALLBACK_COLOR, fallback: false }));
        if (modelTotal > 0 && total - modelTotal > 1e-9) segs.push({ label: t('chart.other'), cost: total - modelTotal, color: MODEL_FALLBACK_COLOR, fallback: false });
        if (segs.length === 0 && total > 0) segs = [{ label: t('chart.unknownModel'), cost: total, color: MODEL_FALLBACK_COLOR, fallback: true }];
        return segs;
      };
      const segmentsOfAmortized = (d) => {
        const rows = sortRows((Array.isArray(d.amortizedModels) ? d.amortizedModels : []).map((m) => ({ label: String(m.model || '?'), cost: Number(m.costCny) || 0 })).filter((m) => m.cost > 0));
        const segs = rows.map((m) => ({ label: m.label, cost: m.cost, color: modelColors.get(m.label) || MODEL_FALLBACK_COLOR, fallback: false }));
        if (showScheduled) {
          const assumedRows = sortRows((Array.isArray(d.assumedModels) ? d.assumedModels : []).map((m) => ({ label: String(m.model || '?'), cost: Number(m.costCny) || 0 })).filter((m) => m.cost > 0));
          for (const m of assumedRows) segs.push({ label: fmt(t('chart.assumedLabel'), { model: m.label }), cost: m.cost, color: MODEL_FALLBACK_COLOR, virtual: true, assumed: true });
          for (const block of (Array.isArray(d.scheduledBlocks) ? d.scheduledBlocks : [])) {
            const cost = Number(block && block.costCny) || 0;
            if (cost > 0) {
              segs.push({
                label: fmt(t('chart.scheduledLabel'), { plan: (block && block.planName) || '' }),
                cost,
                color: MODEL_FALLBACK_COLOR,
                virtual: true,
                windowStart: block && block.windowStart,
                windowEnd: block && block.windowEnd,
                windowSpan: block && block.windowSpan,
                windowScheduledCny: block && block.windowScheduledCny,
              });
            }
          }
        }
        return segs;
      };
      const segmentsOf = (d) => (amortized ? segmentsOfAmortized(d) : segmentsOfLedger(d));
      const dna = view === 'dna';
      const visibleSegmentsOf = (d) => (hiddenSet.size > 0 ? segmentsOf(d).filter((seg) => seg.virtual || !hiddenSet.has(seg.label)) : segmentsOf(d));
      const effectiveTotal = (d) => {
        if (dna && hiddenSet.size > 0) return visibleSegmentsOf(d).reduce((n, seg) => n + (Number(seg.cost) || 0), 0);
        if (!amortized) return Number(d.cost) || 0;
        return (Number(d.amortizedSelfCny) || 0) + (showScheduled ? ((Number(d.amortizedScheduledCny) || 0) + (Number(d.assumedSelfCny) || 0)) : 0);
      };
      const maxDaily = list.reduce((n, d) => Math.max(n, effectiveTotal(d)), 0) || 1;
      const legendMap = new Map();
      if (dna) {
        for (const day of list) for (const seg of segmentsOf(day)) if (!seg.virtual && !legendMap.has(seg.label)) legendMap.set(seg.label, seg.color);
      }
      const control = h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
        h('div', { className: 'bo-seg', role: 'tablist' },
          h('button', { type: 'button', className: 'bo-seg-btn' + (!dna ? ' is-active' : ''), onClick: () => setView('bars') }, t('chart.viewBars')),
          h('button', { type: 'button', className: 'bo-seg-btn' + (dna ? ' is-active' : ''), onClick: () => setView('dna') }, t('chart.viewDna'))
        ),
        hasAmortized ? h('div', { className: 'bo-seg', role: 'tablist' },
          h('button', { type: 'button', className: 'bo-seg-btn' + (!amortized ? ' is-active' : ''), onClick: () => setCaliber('ledger') }, t('chart.caliberLedger')),
          h('button', { type: 'button', className: 'bo-seg-btn' + (amortized ? ' is-active' : ''), onClick: () => setCaliber('amortized') }, t('chart.caliberAmortized'))
        ) : null,
        amortized ? h('button', { type: 'button', className: 'bo-btn bo-btn-mini', onClick: () => setShowScheduled((value) => !value) }, showScheduled ? t('chart.hideScheduled') : t('chart.showScheduled')) : null
      );
      const header = h('div', { className: 'bo-chart-head' },
        h('span', null, t('chart.costTitle') + ' · ' + t('chart.cost') + ' (' + MONEY_CONFIG.displayCurrency + ')'),
        control
      );
      const plotHeight = 200;
      const bars = h('div', { className: 'bo-chart-bars bo-cost-bars' }, list.map((d, i) => {
        const total = effectiveTotal(d);
        const height = total > 0 ? Math.max(2, Math.round((total / maxDaily) * plotHeight)) : 0;
        const fundingParts = [];
        if ((Number(d.amortizedTotalCny) || 0) > 0) fundingParts.push(t('funding.title') + ' ' + money(d.amortizedTotalCny, 'CNY') + ' (' + t('funding.used') + ' ' + money(d.amortizedSelfCny || 0, 'CNY') + ' / ' + t('funding.scheduled') + ' ' + money(d.amortizedScheduledCny || 0, 'CNY') + ')');
        if ((Number(d.assumedSelfCny) || 0) > 0) fundingParts.push(t('funding.assumedTotal') + ' ' + money(d.assumedSelfCny, 'CNY'));
        const fundingText = fundingParts.length ? ' · ' + fundingParts.join(' · ') : '';
        if (!dna) {
          return h('div', { key: i, className: 'bo-chart-bar cost', title: d.day + ' · ' + money(total, 'CNY') + (amortized ? '' : ((d.apiCostCny || 0) > 0 ? ' · API ' + money(d.apiCostCny, 'CNY') : '')) + fundingText, style: { height: height + 'px' } });
        }
        const segs = visibleSegmentsOf(d);
        const minSegHeight = segs.length > 0 ? Math.max(1, Math.min(4, Math.floor(height / segs.length))) : 0;
        const growTotal = segs.reduce((n, s) => n + Math.max(0.01, Number(s.cost) || 0), 0);
        const growScale = growTotal > 0 && growTotal < 1 ? growTotal : 1;
        const summary = segs.map((s) => s.label + ' ' + money(s.cost, 'CNY')).join(' · ');
        const title = d.day + ' · ' + money(total, 'CNY') + (summary ? ' · ' + summary : '') + fundingText;
        return h('div', { key: i, className: 'bo-chart-bar cost bo-dna-col', title, style: { height: height + 'px' } },
          segs.map((seg, si) => {
            const flexGrow = String(Math.max(0.01, Number(seg.cost) || 0) / growScale);
            const windowHint = seg.virtual && !seg.assumed && Number(seg.windowSpan) > 1 && seg.windowStart && seg.windowEnd
              ? fmt(t('chart.scheduledWindow'), {
                  start: seg.windowStart,
                  end: seg.windowEnd,
                  total: money(seg.windowScheduledCny !== undefined && seg.windowScheduledCny !== null ? seg.windowScheduledCny : seg.cost * Number(seg.windowSpan), 'CNY'),
                  span: Number(seg.windowSpan),
                })
              : '';
            return h('div', { key: si, className: 'bo-dna-seg' + (seg.virtual ? ' virtual' : ''), title: d.day + ' · ' + seg.label + ' ' + money(seg.cost, 'CNY') + (seg.assumed ? ' · ' + t('funding.assumedTag') : '') + windowHint, style: seg.virtual ? { background: 'repeating-linear-gradient(45deg, rgba(100,116,139,0.9) 0 4px, rgba(148,163,184,0.35) 4px 8px)', flexGrow, minHeight: minSegHeight + 'px' } : { background: seg.color, flexGrow, minHeight: minSegHeight + 'px' } });
          })
        );
      }));
      const hasAssumedBlock = amortized && showScheduled && list.some((d) => (Number(d.assumedSelfCny) || 0) > 0);
      const hasScheduledBlock = amortized && showScheduled && list.some((d) => (Array.isArray(d.scheduledBlocks) ? d.scheduledBlocks : []).some((block) => (Number(block && block.costCny) || 0) > 0));
      const assumedSwatch = { background: 'repeating-linear-gradient(45deg, rgba(100,116,139,0.9) 0 4px, rgba(148,163,184,0.35) 4px 8px)' };
      const legend = dna && (legendMap.size > 0 || hasAssumedBlock || hasScheduledBlock) ? h('div', { className: 'bo-dna-legend' },
        orderLegendLabels([...legendMap.keys()], t).map((label) => {
          const color = legendMap.get(label);
          const hidden = hiddenSet.has(label);
          return h('button', { type: 'button', key: label, className: 'bo-dna-legend-item' + (hidden ? ' is-hidden' : ''), 'aria-pressed': hidden ? 'false' : 'true', onClick: () => toggleModel(label) }, h('span', { className: 'bo-dna-swatch', style: { background: color } }), label);
        }),
        hasAssumedBlock ? h('span', { key: '__assumed', className: 'bo-dna-legend-item' }, h('span', { className: 'bo-dna-swatch', style: assumedSwatch }), t('chart.assumedLegend')) : null,
        hasScheduledBlock ? h('span', { key: '__scheduled', className: 'bo-dna-legend-item' }, h('span', { className: 'bo-dna-swatch', style: assumedSwatch }), t('chart.scheduledLegend')) : null
      ) : null;
      const yAxis = h('div', { className: 'bo-cost-yaxis' },
        h('span', null, money(maxDaily, 'CNY')),
        h('span', null, money(maxDaily / 2, 'CNY')),
        h('span', null, money(0, 'CNY'))
      );
      const plot = h('div', { className: 'bo-cost-plot' },
        yAxis,
        h('div', { className: 'bo-cost-main' },
          bars,
          h('div', { className: 'bo-chart-axis' }, h('span', null, list[0].day), h('span', null, list[list.length - 1].day))
        )
      );
      return h('div', { className: 'bo-chart' }, header,
        amortized ? h('div', { className: 'bo-int-data', style: { paddingLeft: 0, margin: '0 0 2px' } }, t('chart.amortizedHint')) : (dna ? h('div', { className: 'bo-int-data', style: { paddingLeft: 0, margin: '0 0 2px' } }, t('chart.dnaHint')) : null),
        plot,
        legend
      );
    }

    function BudgetOfficerPanel({ t, host: entryHost, sessionId }) {
      const panelClass = 'bo-panel' + (entryHost === 'main' ? ' bo-panel-main' : '');
      const [state, setState] = react.useState(() => {
        const cached = readCached();
        return cached ? { phase: 'ready', data: cached, refreshing: true, cached: true, stale: true, error: null } : { phase: 'loading' };
      });
      const [schemeId, setSchemeId] = react.useState('soft-budget-watch');
      const [notice, setNotice] = react.useState(null);
      const [cliNotice, setCliNotice] = react.useState(null);
      const [fundingDraft, setFundingDraft] = react.useState(null);
      const [fundingNotice, setFundingNotice] = react.useState(null);
      const [probeNotice, setProbeNotice] = react.useState(null);
      const [agQuota, setAgQuota] = react.useState(() => readAgCached());
      const [changelog, setChangelog] = react.useState(null);
      const [patchBusy, setPatchBusy] = react.useState(null);
      const [patchNotice, setPatchNotice] = react.useState(null);
      const [busy, setBusy] = react.useState(null);
      const agQuotaHint = quotaHintFromAg(agQuota);

      const load = react.useCallback((quotaHint = null) => {
        setState((previous) => (previous.phase === 'ready' ? { ...previous, refreshing: true, error: null } : { phase: 'loading' }));
        const query = Array.isArray(quotaHint) && quotaHint.length > 0 ? '?quotaHint=' + encodeURIComponent(JSON.stringify(quotaHint)) : '';
        return fetch('/budget-officer/api/overview' + query, { headers: { accept: 'application/json' } })
          .then(async (response) => {
            const body = await response.json().catch(() => null);
            if (!response.ok || !body) throw new Error((body && body.error) || ('HTTP ' + response.status));
            writeCached(body);
            setState({ phase: 'ready', data: body, refreshing: false, cached: false, stale: false, error: null });
            if (body.schemes && body.schemes.activeSchemeId) setSchemeId(body.schemes.activeSchemeId);
          })
          .catch((error) => {
            const message = error instanceof Error ? error.message : String(error);
            setState((previous) => (previous.phase === 'ready' ? { ...previous, refreshing: false, error: message, stale: true } : { phase: 'error', message, stale: false }));
          });
      }, []);

      const loadChangelog = react.useCallback(() => {
        if (typeof fetch !== 'function') return Promise.resolve();
        return fetch('/budget-officer/api/changelog', { headers: { accept: 'application/json' } })
          .then(async (response) => ({ responseOk: response.ok, body: await response.json().catch(() => null) }))
          .then(({ responseOk, body }) => {
            if (responseOk && body && body.ok === true && body.section) setChangelog(body.section);
          })
          .catch(() => {});
      }, []);

      const loadAgQuota = react.useCallback(() => {
        if (typeof fetch !== 'function') return;
        setAgQuota((previous) => (previous && previous.data ? { ...previous, refreshing: true, error: null } : { data: null, savedAt: previous ? previous.savedAt : null, stale: false, refreshing: true, error: null }));
        fetch('/api/antigravity-native/quota', { headers: { accept: 'application/json' } })
          .then(async (response) => ({ responseOk: response.ok, status: response.status, body: await response.json().catch(() => null) }))
          .then(({ responseOk, status, body }) => {
            if (responseOk && body && body.ok === true) {
              const savedAt = new Date().toISOString();
              writeAgCached(body);
              setAgQuota({ data: body, savedAt, stale: false, refreshing: false, error: null });
              return;
            }
            if (!responseOk && status === 404) {
              setAgQuota((previous) => (previous && previous.data ? { ...previous, refreshing: false, stale: true, error: null } : { data: null, savedAt: null, stale: false, refreshing: false, error: null }));
              return;
            }
            const message = body && (body.message || body.code) ? (body.message || body.code) : ('HTTP ' + status);
            setAgQuota((previous) => (previous && previous.data ? { ...previous, refreshing: false, stale: true, error: message } : { data: null, savedAt: previous ? previous.savedAt : null, stale: false, refreshing: false, error: message }));
          })
          .catch((error) => {
            const message = error instanceof Error ? error.message : String(error);
            setAgQuota((previous) => (previous && previous.data ? { ...previous, refreshing: false, stale: true, error: message } : { data: null, savedAt: previous ? previous.savedAt : null, stale: false, refreshing: false, error: message }));
          });
      }, [load]);

      react.useEffect(() => { load(); loadAgQuota(); }, [load, loadAgQuota]);
      react.useEffect(() => {
        if (state.phase !== 'ready') return;
        const delivered = state.data && state.data.changelog && state.data.changelog.schema === 'dsh-officer-kit/officer.changelog@1';
        if (!delivered) loadChangelog();
      }, [state.phase, state.data, loadChangelog]);
      const agQuotaHintKey = JSON.stringify(agQuotaHint);
      react.useEffect(() => {
        if (agQuotaHint.length > 0) load(agQuotaHint);
      }, [agQuotaHintKey, load]);
      const refreshIntervalSec = state.phase === 'ready' && state.data && state.data.config && Number(state.data.config.refreshIntervalSec) >= 15 ? Number(state.data.config.refreshIntervalSec) : 60;
      react.useEffect(() => {
        if (typeof setInterval !== 'function') return undefined;
        const timer = setInterval(() => { load(agQuotaHint); loadAgQuota(); }, refreshIntervalSec * 1000);
        return () => clearInterval(timer);
      }, [refreshIntervalSec, agQuotaHintKey, load, loadAgQuota]);

      const runApply = react.useCallback(async () => {
        setBusy('apply'); setNotice(null);
        try {
          const response = await fetch('/budget-officer/api/scheme/apply', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ schemeId }) });
          const body = await response.json().catch(() => null);
          if (!response.ok || !body) throw new Error((body && body.error) || ('HTTP ' + response.status));
          if (body.ok === false) throw new Error(body.error || 'apply failed');
          setNotice({ ok: true, message: body.message || 'scheme recorded' });
          await load(agQuotaHint);
        } catch (error) { setNotice({ ok: false, message: error instanceof Error ? error.message : String(error) }); }
        finally { setBusy(null); }
      }, [schemeId, load, agQuotaHint]);

      const runSaveFunding = react.useCallback(async () => {
        setBusy('funding'); setFundingNotice(null);
        try {
          const parsed = fundingCardsToPlans(fundingDraft, t);
          const response = await fetch('/budget-officer/api/config', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ key: 'fundingPlans', value: parsed }) });
          const body = await response.json().catch(() => null);
          if (!response.ok || !body || body.ok === false) throw new Error((body && body.error) || ('HTTP ' + response.status));
          setFundingNotice({ ok: true, message: t('funding.saved') });
          setFundingDraft(null);
          await load(agQuotaHint);
        } catch (error) { setFundingNotice({ ok: false, message: error instanceof Error ? error.message : String(error) }); }
        finally { setBusy(null); }
      }, [fundingDraft, load, agQuotaHint, t]);
      const runProbe = react.useCallback(async (planName) => {
        setBusy('probe'); setProbeNotice(null); setFundingNotice(null);
        try {
          const response = await fetch('/budget-officer/api/probe', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ planName }) });
          const body = await response.json().catch(() => null);
          if (!body) throw new Error('HTTP ' + response.status);
          const ok = body.ok === true;
          setProbeNotice({ ok, message: body.message || t(ok ? 'funding.probeDone' : 'funding.probeFailed') });
          if (ok) await load(agQuotaHint);
        } catch (error) { setProbeNotice({ ok: false, message: error instanceof Error ? error.message : String(error) }); }
        finally { setBusy(null); }
      }, [load, agQuotaHint, t]);
      const updateFundingCard = react.useCallback((index, field, value) => {
        setFundingDraft((draft) => (Array.isArray(draft) ? draft.map((item, i) => (i === index ? { ...item, [field]: value } : item)) : draft));
      }, []);
      const addFundingCard = react.useCallback(() => {
        setFundingDraft((draft) => [...(Array.isArray(draft) ? draft : []), emptyFundingCard()]);
      }, []);
      const removeFundingCard = react.useCallback((index) => {
        setFundingDraft((draft) => (Array.isArray(draft) ? draft.filter((_, i) => i !== index) : draft));
      }, []);
      const toggleFundingEditor = react.useCallback((plans) => {
        if (fundingDraft !== null) { setFundingDraft(null); return; }
        const cards = fundingPlansToCards(plans);
        setFundingDraft(cards.length > 0 ? cards : [emptyFundingCard()]);
      }, [fundingDraft]);

      const runPatchControl = react.useCallback(async (control) => {
        const id = control && control.params && typeof control.params.id === 'string' ? control.params.id : '';
        setPatchNotice(null); setPatchBusy(String(control.id || 'patch') + ':' + id);
        try {
          const response = await fetch('/budget-officer/api/action', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ actionId: control.id, params: control.params || {} }) });
          const body = await response.json().catch(() => ({}));
          if (!response.ok || !body || body.ok !== true) throw new Error((body && (body.error || (body.issues && body.issues[0] && body.issues[0].llm && body.issues[0].llm.summary))) || ('HTTP ' + response.status));
          setPatchNotice({ ok: true, id });
          await load(agQuotaHint);
        } catch (error) { setPatchNotice({ ok: false, id, message: error instanceof Error ? error.message : String(error) }); }
        finally { setPatchBusy(null); }
      }, [load, agQuotaHint]);

      const runCliAction = react.useCallback(async (item, action) => {
        setCliNotice(null); setBusy(action.id || 'action');
        try {
          const response = await fetch(action.rpc || '/budget-officer/api/action', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ actionId: action.id }) });
          const body = await response.json().catch(() => ({}));
          if (!response.ok || !body.ok) throw new Error((body && body.error) || ('HTTP ' + response.status));
          setCliNotice({ ok: true, message: t('cli.actionDone') + (action.label ? ' · ' + localized(action.label, t) : '') });
          await load(agQuotaHint);
        } catch (error) { setCliNotice({ ok: false, message: error instanceof Error ? error.message : String(error) }); }
        finally { setBusy(null); }
      }, [load, agQuotaHint, t]);

      const header = h('div', { className: 'bo-hero' },
        h('div', { className: 'bo-brand' }, h(WalletIcon),
          h('div', null,
            h('div', { className: 'bo-kicker' }, t('panel.kicker')),
            h('h2', { className: 'bo-title' }, t('panel.title')),
            h('p', { className: 'bo-sub' }, t('panel.sub'))
          )
        ),
        h('div', { className: 'bo-actions' },
          state.phase === 'ready' && state.refreshing ? h('span', { className: 'bo-refreshing' }, h('span', { className: 'bo-spin' }), t('status.refreshing')) : null,
          h('button', { type: 'button', className: 'bo-btn', disabled: busy !== null, onClick: () => { load(agQuotaHint); loadAgQuota(); } }, t('action.refresh'))
        )
      );
      if (state.phase === 'loading') return h('div', { className: panelClass }, header, h('div', { className: 'bo-status' }, h('span', { className: 'bo-spin' }), t('status.loading')));
      if (state.phase === 'error') return h('div', { className: panelClass }, header, h('div', { className: 'bo-status err' }, fmt(t('status.error'), { message: state.message })));

      const data = state.data;
      setDisplayConfig(data.config);
      const summary = data.summary || {};
      const usage = (data.usage && data.usage.usage) || {};
      const balances = (data.usage && data.usage.balances) || [];
      const plans = (data.usage && data.usage.plans) || [];
      const bw = data.budgetWatch || {};
      const records = bw.records || [];
      const schemes = (data.schemes && data.schemes.schemes) || [];
      const activeScheme = schemes.find((s) => s.active) || schemes[0] || { name: '—', mode: '—' };
      const adapters = data.adapters || [];
      const suggestions = data.suggestions || [];
      const agQuotaReady = Boolean(agQuota && !agQuota.stale && !agQuota.error && agQuota.data && agQuota.data.ok === true && agQuota.data.quota && Array.isArray(agQuota.data.quota.groups) && agQuota.data.quota.groups.length > 0);
      const anomalies = filterAnomalies(data.anomalies, agQuotaReady);
      const daily = usage.daily || [];
      const maxDaily = daily.reduce((n, d) => Math.max(n, Number(d.cost) || 0), 0) || 1;
      const usedPct = summary.budgetUsedPct === null || summary.budgetUsedPct === undefined ? 0 : Number(summary.budgetUsedPct);
      const coveragePct = summary.totalAdapters ? Math.round(((summary.installedAdapters || 0) / summary.totalAdapters) * 100) : 0;

      const stats = [
        ['stat.budgetSessions', String(summary.budgetSessions || 0), 'hint.budgetSessions', '#4f7cff'],
        ['stat.budgetUsed', summary.budgetUsedPct === null || summary.budgetUsedPct === undefined ? '—' : Number(summary.budgetUsedPct).toFixed(1) + '%', 'hint.budgetUsed', '#22d3ee'],
        ['stat.todayCost', money(summary.todayCostCny || 0, 'CNY'), 'hint.todayCost', '#8b5cf6'],
        ['stat.adapters', (summary.installedAdapters || 0) + ' / ' + (summary.totalAdapters || 0), 'hint.adapters', '#f59e0b'],
      ];

      const pulseCard = h('div', { className: 'bo-card' },
        h('div', { className: 'bo-card-head' }, h('span', { className: 'bo-card-title' }, t('pulse.title')), h('span', { className: 'bo-card-sub' }, t('pulse.sub'))),
        h('div', { className: 'bo-pulse' },
          h('div', { className: 'bo-gauges' },
            h(Gauge, { score: Math.min(100, usedPct), label: t('pulse.used'), tone: usedPct >= 100 ? 'high' : 'low' }),
            h(Gauge, { score: coveragePct, label: t('pulse.coverage'), tone: 'low' })
          ),
          h('div', { className: 'bo-bars' },
            h('div', { className: 'bo-bar-row' }, h('span', { className: 'bo-bar-name' }, t('pulse.records')), h('div', { className: 'bo-bar-track' }, h('div', { className: 'bo-bar-fill', style: { width: Math.min(100, (summary.budgetSessions || 0)) + '%' } })), h('span', { className: 'bo-bar-num' }, String(summary.budgetSessions || 0))),
            h('div', { className: 'bo-bar-row' }, h('span', { className: 'bo-bar-name' }, t('pulse.weighted')), h('div', { className: 'bo-bar-track' }, h('div', { className: 'bo-bar-fill', style: { width: Math.min(100, usedPct) + '%' } })), h('span', { className: 'bo-bar-num' }, tokens(summary.totalUsedWeighted || 0))),
            h('div', { className: 'bo-bar-row' }, h('span', { className: 'bo-bar-name' }, t('pulse.granted')), h('div', { className: 'bo-bar-track' }, h('div', { className: 'bo-bar-fill', style: { width: '100%' } })), h('span', { className: 'bo-bar-num' }, tokens(summary.totalGranted || 0)))
          )
        )
      );

      const schemeCard = h('div', { className: 'bo-card' },
        h('div', { className: 'bo-card-head' }, h('span', { className: 'bo-card-title' }, t('scheme.title')), h('span', { className: 'bo-card-sub' }, fmt(t('scheme.current'), { name: activeScheme.name, mode: activeScheme.mode }))),
        h('div', { className: 'bo-card-sub', style: { marginBottom: '10px' } }, t('scheme.sub')),
        h('div', { className: 'bo-form' },
          h('label', { className: 'bo-field' }, t('scheme.target'), h('select', { className: 'bo-input', value: schemeId, onChange: (e) => setSchemeId(e.target.value) }, schemes.map((s) => h('option', { key: s.id, value: s.id }, s.name + (s.installed ? '' : t('scheme.suggestedInstall'))))))
        ),
        h('div', { className: 'bo-actions-row' },
          h('button', { type: 'button', className: 'bo-btn bo-btn-primary', disabled: busy !== null, onClick: runApply }, busy === 'apply' ? t('action.working') : t('scheme.apply'))
        ),
        notice ? h('div', { className: 'bo-status ' + (notice.ok ? 'ok' : 'err'), style: { marginTop: '10px' } }, notice.message) : null
      );

      const agCurrent = agQuota && agQuota.data ? agQuota.data : null;
      const agStale = Boolean(agQuota && agQuota.stale);
      const agRefreshing = Boolean(agQuota && agQuota.refreshing);
      const agError = agQuota && agQuota.error ? String(agQuota.error) : '';
      const agSavedAt = agQuota && agQuota.savedAt ? agQuota.savedAt : null;
      const agQuotaInfo = agCurrent && agCurrent.ok === true && agCurrent.quota ? agCurrent.quota : null;
      const agGroups = agQuotaInfo && Array.isArray(agQuotaInfo.groups) ? agQuotaInfo.groups : [];
      const isAntigravityProvider = (p) => p && (p.provider === 'antigravity' || p.provider === 'gateway:antigravity-acp' || p.provider === 'gateway:agy-link');
      const effectivePlans = agGroups.length > 0 ? plans.filter((p) => !isAntigravityProvider(p)) : plans;
      const quotaCard = h('div', { className: 'bo-card' },
        h('div', { className: 'bo-card-head' }, h('span', { className: 'bo-card-title' }, t('quota.title')), h('span', { className: 'bo-card-sub' }, t('quota.sub'))),
        h('div', { className: 'bo-card-scroll' },
          h('div', { className: 'bo-card-sub', style: { marginBottom: '4px' } }, t('quota.balances')),
          balances.length === 0 ? h('div', { className: 'bo-empty' }, '—') : h('div', { className: 'bo-list' }, balances.map((b, i) => h('div', { className: 'bo-int', key: i },
            h('span', { className: 'bo-dot ok' }),
            h('span', { className: 'bo-int-name' }, b.displayName || b.provider),
            h('span', { className: 'bo-int-state on' }, money(b.totalBalance, b.currency))
          ))),
          h('div', { className: 'bo-card-sub', style: { margin: '10px 0 4px' } }, t('quota.plans')),
          effectivePlans.length === 0 ? h('div', { className: 'bo-empty' }, '—') : h('div', { className: 'bo-list' }, effectivePlans.slice(0, 8).map((p, i) => h(PlanRow, { key: String(p.provider || i) + i, plan: p, t }))),
          (agQuotaInfo || agError) ? h('div', { className: 'bo-list', style: { marginTop: '10px' } },
            h(QuotaProviderRow, {
              title: t('quota.antigravityNative'),
              syncText: [agSavedAt ? fmt(t('quota.syncedAt'), { time: formatStamp(agSavedAt) }) : '', agStale ? t('quota.staleBadge') : '', agRefreshing ? t('quota.refreshing') : ''].filter(Boolean).join(' · '),
              error: agError ? (agStale ? fmt(t('quota.staleHint'), { message: agError }) : agError) : '',
              groups: agGroups,
              stale: agStale,
              t,
            })
          ) : null
        )
      );

      const cliItems = (Array.isArray(data.cliChecklist) ? data.cliChecklist : []).map((item) => {
        if (item.key !== 'antigravity') return item;
        if (agGroups.length > 0) return { ...item, state: agStale ? 'stale' : 'ready', message: agStale ? fmt(t('quota.staleHint'), { message: agError || t('quota.staleBadge') }) : fmt(t('quota.agFrom'), { groups: agGroups.map((g) => g.name).join(t('quota.listSep')) }), commands: [] };
        if (agRefreshing && !agError) return { ...item, state: 'unknown', message: t('quota.agReading'), commands: [] };
        if (agError) return { ...item, state: /login|auth|登录/i.test(agError) ? 'login-required' : 'error', message: fmt(t('quota.agError'), { message: agError }), commands: [] };
        return item;
      });
      const cliCard = h('div', { className: 'bo-card' },
        h('div', { className: 'bo-card-head' }, h('span', { className: 'bo-card-title' }, t('cli.title')), h('span', { className: 'bo-card-sub' }, t('cli.sub'))),
        h('div', { className: 'bo-card-scroll' },
          cliItems.length === 0 ? h('div', { className: 'bo-empty' }, t('cli.empty')) : h('div', { className: 'bo-list' }, cliItems.map((item, i) => {
            const stateKey = 'cli.state.' + String(item.state || 'unknown');
            const tone = item.state === 'ready' ? 'ok' : (item.state === 'disabled' || item.state === 'unknown' || item.state === 'stale') ? 'warn' : 'err';
            const actions = Array.isArray(item.actions) ? item.actions : [];
            return h('div', { className: 'bo-int bo-inv-item', key: (item.key || i) },
              h('div', { className: 'bo-inv-head' },
                h('span', { className: 'bo-dot ' + tone }),
                h('span', { className: 'bo-int-name' }, item.name || item.key),
                h('span', { className: 'bo-int-state' }, t(stateKey) === stateKey ? String(item.state || 'unknown') : t(stateKey)),
                actions.map((action, ai) => h('button', { key: action.id || ai, type: 'button', className: 'bo-btn bo-btn-mini' + (action.primary ? ' bo-btn-primary' : ''), disabled: busy !== null || action.available === false, title: action.available === false ? action.reason : localized(action.description, t), onClick: () => runCliAction(item, action) }, localized(action.label, t)))
              ),
              item.message ? h('div', { className: 'bo-int-data' }, item.message) : null,
              actions.map((action, ai) => h('div', { key: 'desc-' + (action.id || ai), className: 'bo-int-data' }, localized(action.description, t) + (action.available === false ? ' · ' + action.reason : ''))),
              (item.commands || []).length ? h('div', { className: 'bo-chips' }, item.commands.map((c, j) => h('span', { className: 'bo-int-cap', key: j }, c))) : null
            );
          })),
          cliNotice ? h('div', { className: 'bo-status ' + (cliNotice.ok ? 'ok' : 'err') }, cliNotice.message) : null
        )
      );

      const usageCross = usage.crossCheck || {};
      const renderModelRow = (m, index) => {
        const status = m.crossCheck || (m.cost > 0 ? 'ledger-only' : 'insufficient');
        const tone = status === 'insufficient' ? 'err' : status === 'divergent' ? 'find' : status === 'supplemented' ? 'upd' : 'on';
        const stateKey = status === 'ledger-only' ? 'usage.cost.ledger' : status === 'supplemented' ? 'usage.cost.supplemented' : status === 'insufficient' ? 'usage.cost.insufficient' : status === 'divergent' ? 'usage.cost.divergent' : 'usage.cost.verified';
        return h('div', { className: 'bo-int bo-int-node', key: (m.key || m.model || 'model') + index, title: m.key || m.model },
          h('span', { className: 'bo-dot ' + (status === 'insufficient' ? 'warn' : status === 'divergent' ? 'warn' : 'ok') }),
          h('span', { className: 'bo-int-name' }, m.model || m.key),
          h('span', { className: 'bo-int-meta' }, tokens(m.tokens)),
          h('span', { className: 'bo-int-state ' + tone }, money(m.costFinalCny !== undefined && m.costFinalCny !== null ? m.costFinalCny : m.cost, 'CNY') + (status === 'supplemented' ? ' ≈' : '')),
          h('span', { className: 'bo-int-state ' + tone }, t(stateKey)),
          m.cacheHitRate !== null && m.cacheHitRate !== undefined ? h('span', { className: 'bo-int-state' }, t('usage.cacheHit') + ' ' + (m.cacheHitRate * 100).toFixed(0) + '%') : null,
          m.peakTiered ? h('span', { className: 'bo-int-state upd' }, t('usage.peakBlended') + (m.peakAdjusted ? ' · ✓' : '')) : null,
          m.pricingMatch ? h('div', { className: 'bo-int-data' }, t('usage.matched') + ': ' + m.pricingMatch.providerId + '/' + m.pricingMatch.modelId + ' · ' + m.pricingMatch.confidence + (m.estimateCostCny !== null && m.estimateCostCny !== undefined ? ' · ≈' + money(m.estimateCostCny, 'CNY') : '')) : null
        );
      };
      const usageTimeChart = daily.length > 0 ? h(DailyCostChart, { daily, t }) : null;

      const funding = usage.funding || { configured: false, plans: [] };
      const fundingPlans = data.config && Array.isArray(data.config.fundingPlans) ? data.config.fundingPlans : [];
      const fundingSection = h('div', { style: { margin: '10px 0 4px' } },
        h('div', { className: 'bo-card-sub', style: { marginBottom: '4px' } }, t('funding.title') + ' · ' + (funding.configured ? fmt(t('funding.configured'), { n: (funding.plans || []).length }) : t('funding.unconfigured'))),
        h('div', { className: 'bo-int-data', style: { paddingLeft: 0, margin: '2px 0 4px' } }, t('funding.guide')),
        fundingPlans.length > 0 ? h('div', { style: { margin: '4px 0 6px' } },
          h('div', { className: 'bo-actions-row', style: { marginTop: 0 } },
            fundingPlans.map((plan, index) => h('button', { key: index, type: 'button', className: 'bo-btn bo-btn-mini', disabled: busy !== null, title: t('funding.probeHint'), onClick: () => runProbe(plan.name) }, busy === 'probe' ? t('funding.probing') : t('funding.probe') + ' · ' + plan.name))
          ),
          h('div', { className: 'bo-int-data', style: { paddingLeft: 0, marginTop: '2px' } }, t('funding.probeHint'))
        ) : null,
        funding.configured ? h('div', { className: 'bo-list' },
          h('div', { className: 'bo-int' }, h('span', { className: 'bo-int-name' }, t('funding.totalAllocation')), h('span', { className: 'bo-int-state on' }, money(funding.totalAllocationCny || 0, 'CNY'))),
          h('div', { className: 'bo-int' }, h('span', { className: 'bo-int-name' }, t('funding.used')), h('span', { className: 'bo-int-state on' }, money(funding.totalSelfAmortizedCny || 0, 'CNY'))),
          h('div', { className: 'bo-int' }, h('span', { className: 'bo-int-name' }, t('funding.scheduled')), h('span', { className: 'bo-int-state find' }, money(funding.totalScheduledCny || 0, 'CNY'))),
          (Number(funding.totalAssumedCny) || 0) > 0 ? h('div', { className: 'bo-int' }, h('span', { className: 'bo-int-name' }, t('funding.assumedTotal')), h('span', { className: 'bo-int-state' }, money(funding.totalAssumedCny || 0, 'CNY'))) : null,
          Math.abs(Number(funding.totalCashVarianceCny) || 0) > 1e-9 ? h('div', { className: 'bo-int' }, h('span', { className: 'bo-int-name' }, t('funding.cashVariance')), h('span', { className: 'bo-int-state' }, money(funding.totalCashVarianceCny, 'CNY'))) : null,
          (funding.plans || []).map((plan, index) => h('div', { className: 'bo-int', key: index },
            h('span', { className: 'bo-int-name' }, plan.name + ' · ' + plan.startAt + ' → ' + plan.endAt),
            h('span', { className: 'bo-int-state' }, fmt(t('funding.planBrief'), { price: plan.price, currency: plan.currency, refresh: plan.refreshDays, shared: plan.shared ? t('funding.sharedSuffix') : '' })),
            h('span', { className: 'bo-int-meta' }, money(plan.allocationCny || 0, 'CNY') + ' / ' + money(plan.selfAmortizedCny || 0, 'CNY') + ' / ' + money(plan.scheduledCny || 0, 'CNY') + ' · ' + ((plan.usedPctSources || []).includes('discount-rate') ? t('funding.discountRate') : (plan.windowUsedPct && Object.keys(plan.windowUsedPct).length ? t('funding.windowPct') : (((plan.usedPctSources || []).includes('quota-calibration') || (plan.usedPctSources || []).includes('quota-pricing')) ? t('funding.calibrated') : ((plan.usedPctSources || []).includes('uncalibrated') ? t('funding.uncalibrated') : '—')))) + (plan.effectiveDiscount !== null && plan.effectiveDiscount !== undefined ? ' · ' + fmt(t('funding.planPercent'), { used: (plan.usedPctSources || []).map((s) => (s === 'discount-rate' ? t('funding.discountRate') : s)).join(','), discount: (plan.effectiveDiscount * 100).toFixed(2) + '%' }) : ''))
          ))
        ) : null,
        h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', marginTop: '6px', flexWrap: 'wrap' } },
          h('button', { type: 'button', className: 'bo-btn bo-btn-mini', onClick: () => toggleFundingEditor(fundingPlans) }, fundingDraft === null ? t('funding.edit') : t('funding.close'))
        ),
        fundingDraft !== null ? h('div', { className: 'bo-fund-editor', style: { marginTop: '6px' } },
          Array.isArray(fundingDraft) && fundingDraft.length === 0 ? h('div', { className: 'bo-empty' }, t('funding.emptyPlans')) : null,
          h('div', { className: 'bo-fund-cards' }, (Array.isArray(fundingDraft) ? fundingDraft : []).map((plan, index) => {
            const field = (key, inputProps = {}, full = false) => {
              const { field: fieldName, ...rest } = inputProps;
              return h('label', { className: 'bo-field' + (full ? ' bo-field-full' : '') }, h('span', null, t(key)), h('input', { className: 'bo-input', value: plan[fieldName] || '', onChange: (e) => updateFundingCard(index, fieldName, e.target.value), ...rest }));
            };
            const rowUpdate = (listKey, rowIndex, patch) => setFundingDraft((draft) => (Array.isArray(draft) ? draft.map((item, i) => i === index ? { ...item, [listKey]: (Array.isArray(item[listKey]) ? item[listKey] : []).map((row, j) => j === rowIndex ? { ...row, ...patch } : row) } : item) : draft));
            const rowAdd = (listKey, row) => setFundingDraft((draft) => (Array.isArray(draft) ? draft.map((item, i) => i === index ? { ...item, [listKey]: [...(Array.isArray(item[listKey]) ? item[listKey] : []), row] } : item) : draft));
            const rowRemove = (listKey, rowIndex) => setFundingDraft((draft) => (Array.isArray(draft) ? draft.map((item, i) => i === index ? { ...item, [listKey]: (Array.isArray(item[listKey]) ? item[listKey] : []).filter((_, j) => j !== rowIndex) } : item) : draft));
            const subRows = (labelKey, listKey, columns, blankRow, hintKey) => h('div', { className: 'bo-field bo-field-full', style: { marginTop: '4px' } },
              h('span', null, t(labelKey)),
              (Array.isArray(plan[listKey]) ? plan[listKey] : []).map((row, rowIndex) => h('div', { key: rowIndex, style: { display: 'flex', gap: '6px', alignItems: 'center', marginTop: '4px', flexWrap: 'wrap' } },
                columns.map((column) => h('input', { key: column.key, className: 'bo-input', style: { flex: column.flex || '1 1 0', minWidth: column.minWidth || '0' }, value: row[column.key] || '', placeholder: t(column.placeholder), type: 'text', onChange: (e) => rowUpdate(listKey, rowIndex, { [column.key]: e.target.value }) })),
                h('button', { type: 'button', className: 'bo-btn bo-btn-mini', onClick: () => rowRemove(listKey, rowIndex) }, t('funding.removeRow'))
              )),
              h('div', { style: { marginTop: '4px' } }, h('button', { type: 'button', className: 'bo-btn bo-btn-mini', onClick: () => rowAdd(listKey, { ...blankRow }) }, t('funding.addRow'))),
              hintKey ? h('div', { className: 'bo-rec-note' }, t(hintKey)) : null
            );
            return h('div', { className: 'bo-fund-card', key: index },
              h('div', { className: 'bo-fund-card-head' },
                h('span', { className: 'bo-fund-card-title' }, plan.name || (t('funding.cardTitle') + ' #' + (index + 1))),
                h('button', { type: 'button', className: 'bo-btn bo-btn-mini', onClick: () => removeFundingCard(index) }, t('funding.removePlan'))
              ),
              h('div', { className: 'bo-fund-grid' },
                field('funding.name', { field: 'name', placeholder: t('funding.name') }, true),
                field('funding.price', { field: 'price', type: 'number', min: '0', step: '0.01' }),
                h('label', { className: 'bo-field' }, h('span', null, t('funding.currency')), h('select', { className: 'bo-input', value: plan.currency, onChange: (e) => updateFundingCard(index, 'currency', e.target.value) }, h('option', { value: 'CNY' }, 'CNY'), h('option', { value: 'USD' }, 'USD'))),
                field('funding.startAt', { field: 'startAt', type: 'date' }),
                field('funding.endAt', { field: 'endAt', type: 'date' }),
                field('funding.cycleDays', { field: 'cycleDays', type: 'number', min: '1', step: '1' }),
                field('funding.refreshDays', { field: 'refreshDays', type: 'number', min: '1', step: '1' }),
                field('funding.refreshAnchorDay', { field: 'refreshAnchorDay', type: 'number', min: '1', max: '31', step: '1' }),
                field('funding.refreshHour', { field: 'refreshHour', type: 'number', min: '0', max: '23.99', step: '0.5' }),
                h('label', { className: 'bo-field' }, h('span', null, t('funding.cardShared')), h('input', { type: 'checkbox', checked: plan.shared === true, onChange: (e) => updateFundingCard(index, 'shared', e.target.checked) })),
                field('funding.quotaTotal', { field: 'quotaTotal', type: 'number', min: '0', step: '1' }),
                field('funding.quotaValueCny', { field: 'quotaValueCny', type: 'number', min: '0', step: '0.00001' }),
                field('funding.discountFactor', { field: 'discountFactor', type: 'number', min: '0', max: '1', step: 'any' }),
                subRows('funding.modelDiscountFactors', 'modelFactorRows', [{ key: 'prefix', placeholder: 'funding.rowPrefix', minWidth: '140px' }, { key: 'factor', placeholder: 'funding.rowFactor', minWidth: '100px' }], { prefix: '', factor: '' }, 'funding.modelDiscountFactorsHint'),
                subRows('funding.modelMultipliers', 'modelMultiplierRows', [{ key: 'prefix', placeholder: 'funding.rowPrefix', minWidth: '140px' }, { key: 'multiplier', placeholder: 'funding.rowMultiplier', minWidth: '100px' }], { prefix: '', multiplier: '' }, 'funding.modelMultipliersHint'),
                subRows('funding.probeModels', 'probeModelRows', [{ key: 'prefix', placeholder: 'funding.rowPrefixOrStar', minWidth: '140px' }, { key: 'model', placeholder: 'funding.rowCliModel', minWidth: '180px' }], { prefix: '', model: '' }, 'funding.probeModelsHint'),
                subRows('funding.windowUsedPct', 'windowPctRows', [{ key: 'date', placeholder: 'funding.rowDate', minWidth: '130px' }, { key: 'pct', placeholder: 'funding.rowPct', minWidth: '90px' }], { date: '', pct: '' }, 'funding.windowPctHint'),
                subRows('funding.segments', 'segmentRows', [{ key: 'startAt', placeholder: 'funding.rowStartAt', minWidth: '190px' }, { key: 'endAt', placeholder: 'funding.rowEndAt', minWidth: '190px' }, { key: 'discountFactor', placeholder: 'funding.rowDiscountFactor', minWidth: '90px' }, { key: 'windowQuotaCny', placeholder: 'funding.rowQuotaCny', minWidth: '120px' }], { startAt: '', endAt: '', discountFactor: '', windowQuotaCny: '' }, 'funding.segmentsHint'),
                field('funding.providerPrefixes', { field: 'providerPrefixes', placeholder: 'antigravity' }, true),
                field('funding.modelPrefixes', { field: 'modelPrefixes', placeholder: 'gemini' }, true),
                field('funding.note', { field: 'note' }, true)
              ),
              h('div', { className: 'bo-rec-note' }, t('funding.quotaHint'))
            );
          })),
          h('div', { className: 'bo-actions-row' },
            h('button', { type: 'button', className: 'bo-btn bo-btn-mini', onClick: addFundingCard }, t('funding.addPlan')),
            h('button', { type: 'button', className: 'bo-btn bo-btn-primary', disabled: busy !== null, onClick: runSaveFunding }, busy === 'funding' ? t('action.working') : t('funding.save')),
            h('button', { type: 'button', className: 'bo-btn', onClick: () => setFundingDraft(null) }, t('funding.cancel'))
          )
        ) : null,
        fundingNotice ? h('div', { className: 'bo-status ' + (fundingNotice.ok ? 'ok' : 'err'), style: { marginTop: '6px' } }, fundingNotice.message) : null,
        probeNotice ? h('div', { className: 'bo-status ' + (probeNotice.ok ? 'ok' : 'err'), style: { marginTop: '6px' } }, probeNotice.message) : null
      );

      const usageCard = h('div', { className: 'bo-card' },
        h('div', { className: 'bo-card-head' }, h('span', { className: 'bo-card-title' }, t('usage.title')), h('span', { className: 'bo-card-sub' }, t('usage.sub'))),
        h('div', { className: 'bo-card-scroll' },
          data.priceCatalog ? h('div', { className: 'bo-card-sub', style: { marginBottom: '6px' } }, fmt(t('usage.priceSource'), { n: data.priceCatalog.entries || 0 }) + ' · ' + (data.priceCatalog.source || '')) : null,
          h('div', { className: 'bo-int' }, h('span', { className: 'bo-int-name' }, t('usage.total')), h('span', { className: 'bo-int-state on' }, money(usage.totalCostCny || 0, 'CNY'))),
          h('div', { className: 'bo-int' }, h('span', { className: 'bo-int-name' }, t('usage.today')), h('span', { className: 'bo-int-state on' }, money((usage.today && usage.today.cost) || 0, 'CNY'))),
          h('div', { className: 'bo-int' }, h('span', { className: 'bo-int-name' }, t('usage.tokens')), h('span', { className: 'bo-int-state on' }, tokens(usage.totalTokens || 0))),
          usageTimeChart,
          usage.pricingCaliber && usage.pricingCaliber.peakEnabled ? h('div', { className: 'bo-int-data', style: { paddingLeft: 0, margin: '4px 0' } }, t('usage.peakNote')) : null,
          h('div', { className: 'bo-int-data', style: { paddingLeft: 0, margin: '6px 0' } }, fmt(t('usage.crossCheck'), { verified: usageCross.verified || 0, supplemented: usageCross.supplemented || 0, divergent: usageCross.divergent || 0, ledgerOnly: usageCross.ledgerOnly || 0, insufficient: usageCross.insufficient || 0 })),
          fundingSection,
          h(ModelCostSection, { title: t('usage.top'), models: usage.topModels || [], t, renderModelRow })
        )
      );

      const passThroughMode = Boolean(bw.fold && bw.fold.mode === 'pass-through');
      const recordsCard = h('div', { className: 'bo-card' },
        h('div', { className: 'bo-card-head' }, h('span', { className: 'bo-card-title' }, t('records.title')), h('span', { className: 'bo-card-sub' }, t('records.sub') + (bw.fold && bw.fold.mode ? ' · ' + bw.fold.mode : ''))),
        h('div', { className: 'bo-card-sub', style: { marginBottom: '8px' } }, t('records.caliber')),
        records.length === 0 ? h('div', { className: 'bo-empty' }, t('records.empty')) : h('div', { className: 'bo-card-scroll bo-list' }, records.slice(0, 12).map((r, i) => h(BudgetRecordRow, { key: String(r.sessionId) + i, record: r, t, depth: 0, passThrough: passThroughMode, activeScheme, onGranted: () => load(agQuotaHint) })))
      );

      const matrixCard = h('div', { className: 'bo-card' },
        h('div', { className: 'bo-card-head' }, h('span', { className: 'bo-card-title' }, t('matrix.title')), h('span', { className: 'bo-card-sub' }, t('matrix.sub'))),
        adapters.length === 0 ? h('div', { className: 'bo-empty' }, '—') : h('div', { className: 'bo-card-scroll' }, h('div', { className: 'bo-list' }, adapters.map((a) => h(IntegrationCapsule, { key: a.id, item: a, t }))))
      );

      const suggestedCard = suggestions.length === 0 ? null : h('div', { className: 'bo-card' },
        h('div', { className: 'bo-card-head' }, h('span', { className: 'bo-card-title' }, t('suggest.title')), h('span', { className: 'bo-card-sub' }, t('suggest.sub'))),
        h('div', { className: 'bo-card-scroll' }, h('div', { className: 'bo-list' }, suggestions.map((s) => h(IntegrationCapsule, { key: s.id, item: { ...s, name: s.package, version: s.version || null, installed: s.installed === true, enabled: s.enabled === true, standalone: true, role: s.role || 'hard-control', surface: [], testedVersion: s.testedVersion || null, compatibility: null }, t }))))
      );

      const anomaliesCard = anomalies.length > 0 ? h(CollapsibleCard, { title: t('anomaly.title'), subtitle: t('anomaly.sub'), count: anomalies.length, defaultOpen: true },
        h('div', { className: 'bo-list' }, anomalies.map((a, i) => h('div', { className: 'bo-int', key: i },
          h('span', { className: 'bo-dot ' + (a.level === 'warn' ? 'warn' : 'ok') }),
          h('span', { className: 'bo-int-name' }, a.messageKey ? fmt(t(a.messageKey), a.params || {}) : a.message),
          h('span', { className: 'bo-int-state' }, a.source)
        )))
      ) : null;

      const budgetIssues = (Array.isArray(data.issues) ? data.issues : []).filter((issue) => issue && issue.code === 'E_PLAN_ERROR');
      const issuesCard = budgetIssues.length === 0 ? null : h(officerShell.IssuesPanel, { t, issues: budgetIssues });
      const deliveredChangelog = data.changelog && data.changelog.schema === 'dsh-officer-kit/officer.changelog@1' ? data.changelog : null;
      const activeChangelog = deliveredChangelog || changelog;
      const changelogEntries = activeChangelog && activeChangelog.data && Array.isArray(activeChangelog.data.entries) ? activeChangelog.data.entries : [];
      const changelogInner = activeChangelog && changelogEntries.length > 0 ? h(officerShell.ChangelogCard, { section: activeChangelog, t, defaultOpen: true }) : null;
      const changelogCard = changelogInner ? h('div', { className: 'bo-changelog-wrap' }, changelogInner) : null;
      const patchInfo = data.patches && typeof data.patches === 'object' ? data.patches : { enabled: false, patches: [] };
      const patchRecords = Array.isArray(patchInfo.patches) ? patchInfo.patches : [];
      const patchCard = h(CollapsibleCard, { title: t('patches.title'), subtitle: t('patches.sub'), count: patchRecords.length, defaultOpen: false },
        h('div', { className: 'bo-card-sub', style: { marginBottom: '8px' } }, patchInfo.enabled === true ? t('patches.channelOn') : t('patches.channelOff')),
        patchNotice ? h('div', { className: 'bo-status ' + (patchNotice.ok ? '' : 'err') }, patchNotice.ok ? fmt(t('patches.actionOk'), { id: patchNotice.id }) : fmt(t('patches.actionFailed'), { id: patchNotice.id, message: patchNotice.message || '' })) : null,
        patchRecords.length === 0 ? h('div', { className: 'bo-empty' }, t('patches.empty')) : h('div', { className: 'bo-list' }, patchRecords.map((record) => {
          const status = record && record.status ? String(record.status) : 'unknown';
          const statusKey = 'patches.status.' + status;
          const statusText = t(statusKey) === statusKey ? t('patches.status.unknown') : t(statusKey);
          const summaryText = record && record.summary ? localized(record.summary, t) : '';
          const controls = record && Array.isArray(record.controls) ? record.controls : [];
          return h('div', { className: 'bo-int bo-int-node', key: 'patch:' + String(record && record.id || 'unknown') },
            h('div', { className: 'bo-int-main' },
              h('span', { className: 'bo-int-name' }, String(record && record.targetPlugin || record && record.id || 'patch')),
              h('span', { className: 'bo-int-state ' + (status === 'enabled' || status === 'degraded' ? 'on' : status === 'quarantined' ? 'warn' : 'off') }, statusText),
              h('span', { className: 'bo-int-state find' }, t('patches.localBadge'))
            ),
            record && record.sha256 ? h('div', { className: 'bo-int-data' }, 'sha256: ' + String(record.sha256)) : null,
            summaryText ? h('div', { className: 'bo-int-desc' }, t('patches.summary') + ' ' + summaryText) : null,
            controls.length === 0 ? null : h('div', { className: 'bo-actions-row' }, controls.map((control) => {
              const busyKey = String(control.id || 'patch') + ':' + String(control.params && control.params.id || '');
              return h('button', { key: control.id, type: 'button', className: 'bo-btn bo-btn-mini' + (control.tone === 'primary' ? ' bo-btn-primary' : ''), disabled: patchBusy !== null || busy !== null, onClick: () => runPatchControl(control) }, patchBusy === busyKey ? t('patches.working') : localized(control.label, t));
            }))
          );
        }))
      );

      const safeCard = (key, title, node) => node === null || node === undefined ? null : h(officerShell.CardBoundary, { key, title, t }, node);

      return h('div', { className: panelClass },
        header,
        state.stale ? h('div', { className: 'bo-status' }, t('status.stale')) : null,
        state.error ? h('div', { className: 'bo-status err' }, fmt(t('status.error'), { message: state.error })) : null,
        h('div', { className: 'bo-grid' }, stats.map(([labelKey, value, hintKey, accent]) => h('div', { className: 'bo-stat', key: labelKey, style: { '--bo-accent': accent } },
          h('div', { className: 'bo-stat-label' }, t(labelKey)),
          h('div', { className: 'bo-stat-value' }, value),
          h('div', { className: 'bo-stat-hint' }, t(hintKey))
        ))),
        h('div', { className: 'bo-main' }, safeCard('pulse', t('pulse.title'), pulseCard), safeCard('changelog', t('changelog.title'), changelogCard)),
        h('div', { className: 'bo-main' }, safeCard('quota', t('quota.title'), quotaCard), safeCard('cli', t('cli.title'), cliCard)),
        h('div', { className: 'bo-main' }, safeCard('scheme', t('scheme.title'), schemeCard), safeCard('records', t('records.title'), recordsCard)),
        safeCard('anomalies', { zh: '异常工况', en: 'Anomalies' }, anomaliesCard),
        safeCard('issues', { zh: '问题与诊断', en: 'Issues & diagnostics' }, issuesCard),
        h('div', { className: 'bo-main bo-main-single' }, safeCard('usage', t('usage.title'), usageCard)),
        h('div', { className: 'bo-main' }, safeCard('matrix', t('matrix.title'), matrixCard), safeCard('suggest', t('suggest.title'), suggestedCard)),
        safeCard('patches', t('patches.title'), patchCard),
        h('div', { className: 'bo-ack' }, t('footer.ack')),
        h('div', { className: 'bo-footer' },
          h('span', { className: 'bo-card-sub' }, t('footer.mode')),
          h('span', { className: 'bo-card-sub' }, fmt(t('footer.updated'), { time: data.capturedAt || '' }))
        )
      );
    }

    const inject = ['slots', 'locale', 'connection'];
    function apply(ctx) {
      ensureCss();
      const hasLocale = ctx.locale && typeof ctx.locale.register === 'function' && typeof ctx.locale.bind === 'function';
      if (hasLocale) ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'budget-officer: dictionaries');
      const t = hasLocale ? ctx.locale.bind(NS) : ((key) => (zh[key] || key));
      const conversationPanel = (props) => BudgetOfficerPanel({ ...(props || {}), t: (props && props.t) || t, host: 'conversation' });
      const mainPanel = (props) => BudgetOfficerPanel({ ...(props || {}), t: (props && props.t) || t, host: 'main' });
      ctx.slots.inject('conversation.view', () => ctx.slots.register({ name: 'conversation.view', id: 'budget-officer', order: 23, label: () => t('view.label'), locale: NS }, conversationPanel));
      ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'budget-officer', locale: NS }, mainPanel));
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: 'budget-officer', order: 33, label: () => t('view.label'), locale: NS }, SidebarIcon));
    }
    exports.apply = apply;
    exports.inject = inject;
    exports.__internals = Object.freeze({ modelFamilyOf, buildModelColorMap, familyHueAt, variantColorFor, DailyCostChart, emptyFundingCard, fundingPlansToCards, fundingCardsToPlans, parseBudgetInput, IntegrationCapsule, CollapsibleCard, ChangelogCard: officerShell.ChangelogCard, filterAnomalies, orderLegendLabels, money, setDisplayConfig, zh, en });
    return module.exports;
  },
});
