/**
 * dsh-cache-keepalive — 客户端半边：设置页「会话保活」区块。
 * 数据路径：GET/POST /api/cache-keepalive/config（整对象补丁，未知键 400）。
 * 时长字段为文本输入，文法校验只在服务端做一次，避免客户端与服务端两套规则。
 */
window.__ModuleLoader__.load({
    // 必须等于 package.json 的 name。
    id: '@dinwlooc/dsh-cache-keepalive',
    factory: (require) => {
        const react = require('react');
        const h = react.createElement;
        const API = '/api/cache-keepalive/config';
        const STYLE_ID = 'dsh-cache-keepalive/styles';
        const CSS = '.sw-card{display:flex;flex-direction:column;gap:12px;padding:18px 20px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.28));border-radius:12px}.sw-title{font-size:15px;font-weight:650}.sw-sub{font-size:12px;line-height:1.5;opacity:.82}.sw-row{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:8px 0;border-top:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.18))}.sw-label{display:flex;flex-direction:column;gap:2px;font-size:13px}.sw-hint{font-size:11px;line-height:1.5;opacity:.72;max-width:56ch}.sw-toggle{flex:none;min-width:64px;padding:6px 14px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));border-radius:999px;background:transparent;cursor:pointer;font-size:12px;color:inherit}.sw-toggle[data-on=true]{border-color:var(--dsw-alias-state-success-primary,#2f9e6b);color:var(--dsw-alias-state-success-primary,#2f9e6b)}.sw-input{flex:none;width:190px;height:28px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));border-radius:7px;background:transparent;color:inherit;font:inherit;font-size:12px}.sw-err{font-size:12px;color:var(--dsw-alias-state-error-primary,#d2544d)}.sw-chip{display:inline-flex;align-items:center;gap:7px;height:26px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.30));border-radius:8px;background:var(--dsw-alias-bg-l1,rgba(127,127,127,.08));color:var(--dsw-alias-label-primary,#e6ebf1);font-size:12px;white-space:nowrap;transition:border-color 160ms ease,background 160ms ease}.sw-chip[data-tone=ok]{border-color:rgba(47,158,107,.45);background:rgba(47,158,107,.10)}.sw-chip[data-tone=warn]{border-color:rgba(201,138,18,.50);background:rgba(201,138,18,.12)}.sw-chip[data-tone=stop]{border-color:rgba(210,84,77,.50);background:rgba(210,84,77,.12)}.sw-chip[data-tone=off]{opacity:.62}.sw-chip-dot{flex:none;width:7px;height:7px;border-radius:50%;background:currentColor;color:var(--dsw-alias-state-success-primary,#2f9e6b)}.sw-chip[data-tone=warn] .sw-chip-dot{color:var(--dsw-alias-state-warn-primary,#c98a12)}.sw-chip[data-tone=stop] .sw-chip-dot{color:var(--dsw-alias-state-error-primary,#d2544d)}.sw-chip[data-tone=off] .sw-chip-dot{color:var(--dsw-alias-label-dimmed,#8b95a1)}.sw-chip-name{font-size:11px;letter-spacing:.02em;color:var(--dsw-alias-label-secondary,#a8b3c0)}.sw-chip-num{font-size:12px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary,#e6ebf1)}.sw-chip-of{font-size:11px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-dimmed,#8b95a1)}.sw-chip-bar{position:relative;flex:none;width:44px;height:3px;border-radius:999px;background:rgba(127,127,127,.26);overflow:hidden}.sw-chip-fill{position:absolute;top:0;bottom:0;left:0;border-radius:999px;background:currentColor;color:var(--dsw-alias-state-success-primary,#2f9e6b);transition:width 400ms ease}.sw-chip[data-tone=warn] .sw-chip-fill{color:var(--dsw-alias-state-warn-primary,#c98a12)}.sw-chip[data-tone=stop] .sw-chip-fill{color:var(--dsw-alias-state-error-primary,#d2544d)}.sw-chip-tail{font-size:11px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary,#a8b3c0)}'
        function ensureStyle() {
            // 已有样式表就改写它，而不是提前返回：页面里残留的旧样式会让新标记按旧样式渲染。
            const existing = document.getElementById(STYLE_ID);
            if (existing !== null && existing !== undefined) { existing.textContent = CSS; return; }
            const el = document.createElement('style');
            el.id = STYLE_ID;
            el.textContent = CSS;
            document.head.appendChild(el);
        }
        function asText(value) {
            if (Array.isArray(value)) return value.join(', ');
            return value === null || value === undefined ? '' : String(value);
        }
        function post(patch, done) {
            fetch(API, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(patch) })
                .then((r) => r.json())
                .then((json) => done(json))
                .catch((error) => done({ ok: false, error: String(error && error.message ? error.message : error) }));
        }
        function Row(props) {
            const field = props.field;
            const value = props.value;
            const commit = (next) => { if (JSON.stringify(next) !== JSON.stringify(value)) props.onSave(field.key, next); };
            let control;
            if (field.type === 'boolean') {
                control = h('button', { className: 'sw-toggle', 'data-on': value === true ? 'true' : 'false', disabled: props.busy, onClick: () => commit(!(value === true)) }, value === true ? '已开' : '已关');
            } else if (field.type === 'enum') {
                control = h('select', { className: 'sw-input', value: asText(value), disabled: props.busy, onChange: (e) => commit(e.target.value) },
                    (field.options || []).map((option) => h('option', { key: option.value, value: option.value }, option.label || option.value)));
            } else if (field.type === 'number') {
                control = h('input', { className: 'sw-input', type: 'number', step: field.integer === false ? '0.01' : '1', defaultValue: asText(value), min: field.min, max: field.max, disabled: props.busy, onBlur: (e) => commit(Number(e.target.value)), onKeyDown: (e) => { if (e.key === 'Enter') e.target.blur(); } });
            } else if (field.type === 'duration') {
                control = h('input', { className: 'sw-input', type: 'text', defaultValue: asText(value), placeholder: '如 90m、1h30m、2d、500ms', disabled: props.busy, onBlur: (e) => commit(String(e.target.value)), onKeyDown: (e) => { if (e.key === 'Enter') e.target.blur(); } });
            } else {
                control = h('input', { className: 'sw-input', type: 'text', defaultValue: asText(value), disabled: props.busy, onBlur: (e) => commit(String(e.target.value)), onKeyDown: (e) => { if (e.key === 'Enter') e.target.blur(); } });
            }
            return h('div', { className: 'sw-row' },
                h('div', { className: 'sw-label' }, h('span', null, field.label || field.key), field.hint ? h('span', { className: 'sw-hint' }, field.hint) : null),
                control);
        }
        function Panel() {
            ensureStyle();
            const [state, setState] = react.useState(null);
            const [error, setError] = react.useState(null);
            const [busy, setBusy] = react.useState(false);
            react.useEffect(() => {
                let live = true;
                fetch(API, { headers: { accept: 'application/json' } })
                    .then((r) => r.json())
                    .then((json) => { if (live) setState(json); })
                    .catch((err) => { if (live) setError(String(err && err.message ? err.message : err)); });
                return () => { live = false; };
            }, []);
            if (error !== null && state === null) return h('div', { className: 'sw-card' }, h('div', { className: 'sw-err' }, error));
            if (state === null || state.ok !== true) return h('div', { className: 'sw-card' }, h('div', { className: 'sw-sub' }, '读取中…'));
            const save = (key, value) => {
                setBusy(true);
                post({ [key]: value }, (json) => {
                    setBusy(false);
                    if (json && json.ok === true) { setState(json); setError(null); }
                    else { setError(String(json && json.error ? json.error : '保存失败')); setState(json && json.ok === true ? json : state); }
                });
            };
            return h('div', { className: 'sw-card' },
                h('div', { className: 'sw-title' }, '会话保活'),
                h('div', { className: 'sw-sub' }, '改动即时生效并写入 ~/.dsh/cache-keepalive/config.json。时长可写 90m、1h30m、2d；毫秒只接受 500ms 这类独立写法。'),
                error !== null ? h('div', { className: 'sw-err' }, error) : null,
                state.fields.map((field) => h(Row, { key: field.key, field, value: state.values[field.key], onSave: save, busy })));
        }
        const PANEL = '/api/cache-keepalive/panel';
        /** 毫秒转紧凑时长：12s、3m05s、1h30m。 */
        function fmt(ms) {
            if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '—';
            const total = Math.round(ms / 1000);
            if (total < 60) return total + 's';
            const m = Math.floor(total / 60);
            const s = total % 60;
            if (m < 60) return m + 'm' + (s > 0 ? (s < 10 ? '0' + s : String(s)) : '');
            const hh = Math.floor(m / 60);
            const mm = m % 60;
            return hh + 'h' + (mm > 0 ? (mm < 10 ? '0' + mm : String(mm)) : '');
        }
        /** 计时态读数 → 纯数据。夹具直接喂真实 payload；字段缺席时取兜底值而不是抛错。 */
        function chipView(state) {
            const s = (state && state.session) || {};
            const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
            const idle = num(s.idleMs) || 0;
            const elapsed = num(s.elapsedMs) || 0;
            const remaining = num(s.remainingMs);
            const ratio = num(s.ratio);
            const closeoutRatio = num(state && state.closeoutRatio);
            const maxSmokes = num(s.maxSmokes) || 0;
            const smokes = num(s.smokes) || 0;
            const nearLine = idle > 0 && remaining !== undefined && remaining <= idle * 0.2;
            const overRatio = ratio !== undefined && closeoutRatio !== undefined && ratio >= closeoutRatio;
            const cd = s.cooldown || null;
            const mixed = cd !== null && cd.mixed === true;
            const cdSpan = cd !== null ? (num(cd.dangerMs) || num(cd.totalMs) || 0) : 0;
            // 两套时间尺度分开：进度与「已过/阈值」只用本会话的保活计时；共享过期只进尾注与悬停。
            const pct = cd !== null && !mixed ? (cdSpan > 0 ? Math.min(100, Math.max(0, ((num(cd.elapsedMs) || 0) / cdSpan) * 100)) : 0) : idle > 0 ? Math.min(100, Math.max(0, (elapsed / idle) * 100)) : 0;
            const lossRate = num(s.cacheLossRate);
            const lossText = lossRate === undefined ? '丢失率 —' : '丢失率 ' + Math.round(lossRate * 1000) / 10 + '%';
            const cdNear = cd !== null && cd.fired !== true && typeof cd.remainingMs === 'number' && cd.totalMs > 0 && cd.remainingMs <= cd.totalMs * 0.2;
            const tone = s.closedOut || s.paused || (cd !== null && cd.fired === true) ? 'stop' : nearLine || overRatio || cdNear ? 'warn' : 'ok';
            const holders = num(cd && cd.holders) || 0;
            const cdState = cd === null ? '' : cd.waiting === true ? '待重入' : cd.fired === true ? '已告警' : '计时中';
            const cdTail = cd === null ? '' : cd.warmingStopped === true ? '过期预警已发 · 保活已停' : cd.waiting === true ? '待重入' : cd.fired === true ? '过期预警已发' : '过期预警 ' + fmt(cd.remainingMs) + (mixed ? '（共享' + (holders > 1 ? ' ' + holders + ' 会话' : '') + '）' : '');
            const tailText = s.closedOut ? '已收尾' : s.paused ? '暂停' : cd !== null ? cdTail : smokes > 0 ? '已发 ' + smokes + '/' + maxSmokes : state && state.dryRun === true ? '演练' : '';
            const src = s.idleSource === 'env' ? '环境变量' : s.idleSource === 'config' ? '设置项分档' : s.idleSource === 'default' ? '默认表' : '全局阈值';
            const last = s.lastDecision && s.lastDecision.action ? ' · 上次 ' + s.lastDecision.action + '（' + (s.lastDecision.outcome || '—') + '）' : '';
            const ratioText = ratio === undefined ? '—' : Math.round(ratio * 1000) / 10 + '%';
            const warmTitle = ' · 阈值 ' + fmt(idle) + '（' + src + (s.idlePattern ? ' ' + s.idlePattern : '') + '） · 覆盖 ' + fmt(num(s.totalMs) || 0) + '（上限 ' + maxSmokes + ' 次' + (s.capped === true ? '，已截断' : '') + '） · 距下次 ' + fmt(remaining);
            const coolTitle = cd === null ? '' : (mixed ? ' · 共享过期预警 ' : ' · 过期预警 ') + fmt(cd.remainingMs) + '（' + cdState + ' · 警告 ' + fmt(cd.totalMs) + ' / 危险 ' + fmt(cd.dangerMs) + ' · ' + (cd.source === 'default' ? '默认模式' : '清单') + (holders > 1 ? ' · 共享 ' + holders + ' 会话' : '') + (cd.auto === true ? ' · 自动重入只计时' : '') + (cd.warmingStopped === true ? ' · 已停保活' : '') + '）';
            const title = '模型 ' + (s.model || '未取到') + (cd === null ? warmTitle : mixed ? warmTitle + coolTitle : coolTitle) + ' · ' + lossText + ' · 上下文 ' + ratioText + last;
            const label = cd === null ? '保活' : mixed ? '混合' : '过期预警';
            return { tone, title, pct, tail: tailText, cooldown: cd !== null, mixed, label, elapsedText: cd !== null && !mixed ? fmt(cd.elapsedMs) : fmt(elapsed), idleText: cd !== null && !mixed ? fmt(cd.totalMs) : fmt(idle) };
        }
        /** 会话顶端的保活读数：计时（空闲多久 / 阈值）+ 活跃情况（已发轮次、收尾、暂停）。 */
        function Chip(props) {
            const sessionId = props && typeof props.sessionId === 'string' && props.sessionId !== '' ? props.sessionId : null;
            const endpoint = PANEL + (sessionId === null ? '' : '?session=' + encodeURIComponent(sessionId));
            const [state, setState] = react.useState(null);
            react.useEffect(() => {
                let live = true;
                const load = () => fetch(endpoint, { headers: { accept: 'application/json' } })
                    .then((r) => (r.ok ? r.json() : null))
                    .then((json) => { if (live) setState(json); })
                    .catch(() => { if (live) setState({ ok: false, reason: 'fetch-failed' }); });
                load();
                const timer = setInterval(load, 3000);
                return () => { live = false; clearInterval(timer); };
            }, [endpoint]);
            const wrap = (tone, title, children) => h('span', { className: 'sw-chip', 'data-tone': tone, title }, children);
            const dot = h('span', { className: 'sw-chip-dot' });
            /** 不看保活开关与计时态：只要面板拿到了会话快照，就把缓存丢失率显示出来。 */
            const lossValue = (payload) => {
                const sess = payload && payload.session;
                const rate = sess && typeof sess.cacheLossRate === 'number' && Number.isFinite(sess.cacheLossRate) ? sess.cacheLossRate : null;
                return rate === null ? '—' : Math.round(rate * 1000) / 10 + '%';
            };
            if (!state) return wrap('off', '保活：读数尚未就绪', [dot, h('span', { className: 'sw-chip-name' }, '保活'), h('span', { className: 'sw-chip-num' }, '…')]);
            if (state.ok !== true) {
                const why = state.reason === 'ambiguous-session' ? '多会话，无法确定计时' : state.reason === 'fetch-failed' ? '面板未响应（/api/cache-keepalive/panel）' : '读取失败';
                return wrap('off', '保活：' + why, [dot, h('span', { className: 'sw-chip-name' }, '保活'), h('span', { className: 'sw-chip-num' }, '—')]);
            }
            if (state.enabled !== true) return wrap('off', '保活总开关已关：本行只显示缓存丢失率，不发任何轮次', [dot, h('span', { className: 'sw-chip-name' }, '丢失率'), h('span', { className: 'sw-chip-num' }, lossValue(state))]);
            const s = state.session;
            if (!s) return wrap('off', '本会话尚无活动记录：丢失率待下一次请求', [dot, h('span', { className: 'sw-chip-name' }, '丢失率'), h('span', { className: 'sw-chip-num' }, lossValue(state))]);
            // 计时态读数先算成纯数据：算错只把原因显示出来，不让整块槽位消失。
            let view;
            try { view = chipView(state); }
            catch (error) {
                const why = String(error && error.message ? error.message : error);
                LIVE.lastError = 'chip: ' + why;
                return wrap('stop', '保活：读数渲染失败（' + why + '）', [dot, h('span', { className: 'sw-chip-name' }, '保活'), h('span', { className: 'sw-chip-num' }, '!')]);
            }
            return wrap(view.tone, view.title, [
                dot,
                h('span', { className: 'sw-chip-name' }, view.label || (view.cooldown ? '过期' : '保活')),
                h('span', { className: 'sw-chip-num' }, view.elapsedText),
                h('span', { className: 'sw-chip-of' }, '/ ' + view.idleText),
                h('span', { className: 'sw-chip-bar' }, h('span', { className: 'sw-chip-fill', style: { width: view.pct + '%' } })),
                view.tail ? h('span', { className: 'sw-chip-tail' }, view.tail) : null,
            ]);
        }
        const inject = ['slots'];
        // 跨实例状态放进程级：热重载会留下旧实例的登记，新实例先释放上一实例再登记（模型库 · 插件 1.13、1.14）。
        const LIVE = (globalThis.__dshSessionWarmthLive = globalThis.__dshSessionWarmthLive || { releases: [], instances: 0 });
        function releaseAll() {
            const list = LIVE.releases.splice(0);
            for (const dispose of list) { try { dispose(); } catch { /* 旧实例已随 fiber 释放 */ } }
        }
        function hold(disposer) { if (typeof disposer === 'function') LIVE.releases.push(disposer); }
        /** 登记一个槽位；槽位不存在时不留半截状态，返回 false 并留下可读原因。 */
        function mount(ctx, slot, entry, render) {
            try {
                ctx.slots.inject(slot, () => hold(ctx.slots.register(entry, render)));
                return null;
            } catch (error) {
                const why = String(error && error.message ? error.message : error);
                LIVE.lastError = slot + ': ' + why;
                try { if (typeof console !== 'undefined') console.warn('[cache-keepalive] slot ' + slot + ' failed: ' + why); } catch { /* 无 console */ }
                return why;
            }
        }
        function apply(ctx) {
            if (!ctx || !ctx.slots) return;
            releaseAll();
            LIVE.instances += 1;
            if (typeof ctx.effect === 'function') ctx.effect(ensureStyle, 'dsh-cache-keepalive: styles');
            else ensureStyle();
            // 顶端读数先挂：它失败时把同一份读数改挂到设置页，症状就不再是「消失」。
            const chipError = mount(ctx, 'conversation.session.header.actions',
                { name: 'conversation.session.header.actions', id: 'dsh-cache-keepalive-panel-v2', order: -4 },
                (props) => h(Chip, props));
            if (chipError !== null) {
                mount(ctx, 'settings.section',
                    { name: 'settings.section', id: 'dsh-cache-keepalive-chip-fallback', order: 646, label: '会话保活读数' },
                    () => h(Chip));
            }
            mount(ctx, 'settings.section',
                { name: 'settings.section', id: 'dsh-cache-keepalive', order: 645, label: '会话保活' },
                () => h(Panel));
        }
        return { inject, apply, chipView };
    },
});
