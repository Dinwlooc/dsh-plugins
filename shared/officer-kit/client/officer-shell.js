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
