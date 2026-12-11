/**
 * dsh-prompt-presets — client half.
 * 条挂在 conversation.input.dock（输入卡上方）。分两组：先选型（带下拉）、快速追加。
 * 写入用 InputActions.setDraft：整稿替换，因此本文件自行实现「追加」与「插到第一行」。
 * 文字模板不写预算；预算只用同一条的拨款控件。
 */
window.__ModuleLoader__.load({
    id: "@dinwlooc/dsh-prompt-presets",
    factory: (require) => {
        const react = require("react");
        const h = react.createElement;
        const TEMPLATES = "/api/prompt-presets/templates";
        const PRESETS = "/api/prompt-presets/presets";
        const GRANT = "/api/budget-watch/grant";
        const STYLE_ID = "dsh-prompt-presets/styles";
        const CSS = [
            "@keyframes pp-fade-in{from{opacity:0;transform:translateY(-2px)}to{opacity:1;transform:none}}",
            "@keyframes pp-bar-in{from{opacity:0;transform:translateY(2px)}to{opacity:1;transform:none}}",
            ".pp-bar{box-sizing:border-box;width:calc(100% - var(--dsh-composer-side-clearance,0px) - var(--dsh-composer-side-clearance,0px) - var(--dsh-composer-dock-inset,0px) - var(--dsh-composer-dock-inset,0px));max-width:calc(var(--dsh-composer-card-max-width,100%) - var(--dsh-composer-dock-inset,0px) - var(--dsh-composer-dock-inset,0px));margin:0 auto 8px;padding:8px 10px;display:flex;flex-direction:column;gap:8px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.28));border-radius:12px;background:var(--dsw-alias-bg-layer-2,transparent);animation:pp-bar-in 160ms cubic-bezier(.2,0,0,1);transition:background-color 160ms ease,border-color 160ms ease}",
            ".pp-bar:hover{border-color:var(--dsw-alias-border-l3,rgba(127,127,127,.4))}",
            ".pp-head{display:flex;align-items:center;gap:8px;font-size:12px}",
            ".pp-title{font-weight:650;letter-spacing:.2px}",
            ".pp-count{opacity:.62}",
            ".pp-spacer{flex:1}",
            ".pp-help{font-size:11px;line-height:1.6;opacity:.66;max-width:78ch}",
            ".pp-group{display:flex;align-items:flex-start;gap:8px}",
            ".pp-group-label{flex:none;padding-top:5px;font-size:11px;opacity:.72;white-space:nowrap}",
            ".pp-btn{padding:3px 10px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));border-radius:999px;background:transparent;color:inherit;font:inherit;font-size:12px;cursor:pointer;transition:background-color 120ms ease,border-color 120ms ease,color 120ms ease,transform 120ms ease}",
            ".pp-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12));border-color:var(--dsw-alias-border-l3,rgba(127,127,127,.5))}",
            ".pp-btn:active{transform:scale(.97)}",
            ".pp-btn:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#247bbf);outline-offset:2px}",
            ".pp-btn[disabled]{opacity:.5;cursor:default;transform:none}",
            ".pp-chips{display:flex;flex-wrap:wrap;gap:6px}",
            ".pp-chip{display:inline-flex;align-items:center;gap:5px;height:26px;padding:2px 10px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.3));border-radius:999px;font-size:12px;background:transparent;color:inherit;cursor:pointer;white-space:nowrap;max-width:30ch;overflow:hidden;text-overflow:ellipsis;transition:background-color 120ms ease,border-color 120ms ease,transform 120ms ease}",
            ".pp-chip:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12));border-color:var(--dsw-alias-border-l3,rgba(127,127,127,.5))}",
            ".pp-chip:active{transform:scale(.97)}",
            ".pp-chip:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#247bbf);outline-offset:2px}",
            ".pp-chip[data-open=true]{border-color:var(--dsw-alias-state-business-primary,#247bbf);background:var(--dsw-alias-interactive-bg-active,rgba(127,127,127,.16))}",
            ".pp-caret{font-size:9px;opacity:.7;line-height:1}",
            ".pp-menu{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:7px 8px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));border-radius:10px;background:var(--dsw-alias-bg-layer-3,transparent);animation:pp-fade-in 140ms cubic-bezier(.2,0,0,1)}",
            ".pp-menu-label{font-size:11px;opacity:.72;white-space:nowrap}",
            ".pp-option{padding:2px 9px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.3));border-radius:999px;background:transparent;color:inherit;font:inherit;font-size:12px;cursor:pointer;transition:background-color 120ms ease,border-color 120ms ease,transform 120ms ease}",
            ".pp-option:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12));border-color:var(--dsw-alias-state-business-primary,#247bbf)}",
            ".pp-option:active{transform:scale(.97)}",
            ".pp-option:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#247bbf);outline-offset:2px}",
            ".pp-row{display:flex;align-items:center;gap:6px;font-size:12px;flex-wrap:wrap}",
            ".pp-num{width:96px;height:26px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));border-radius:7px;background:var(--dsw-alias-bg-base,transparent);color:inherit;font:inherit;font-size:12px;transition:border-color 120ms ease,background-color 120ms ease}",
            ".pp-num:hover{border-color:var(--dsw-alias-border-l3,rgba(127,127,127,.5))}",
            ".pp-num:focus{outline:none;border-color:var(--dsw-alias-state-business-primary,#247bbf)}",
            ".pp-note{font-size:12px;color:var(--dsw-alias-state-success-primary,#2f9e6b);animation:pp-fade-in 140ms ease}",
            ".pp-err{font-size:12px;color:var(--dsw-alias-state-error-primary,#d2544d);animation:pp-fade-in 140ms ease}",
            ".pp-body{display:grid;grid-template-rows:0fr;opacity:0;transition:grid-template-rows 220ms cubic-bezier(.2,0,0,1),opacity 160ms ease}",
            ".pp-body[data-open=true]{grid-template-rows:1fr;opacity:1}",
            ".pp-inner{overflow:hidden;min-height:0;display:flex;flex-direction:column;gap:8px}",
            ".pp-bar[data-open=false]{gap:0}",
            "@media (prefers-reduced-motion: reduce){.pp-bar,.pp-menu,.pp-note,.pp-err{animation:none}.pp-body{transition:none}.pp-btn,.pp-chip,.pp-option,.pp-num,.pp-bar{transition:none}.pp-btn:active,.pp-chip:active,.pp-option:active{transform:none}}",
        ].join("");
        function ensureStyle() {
            if (document.getElementById(STYLE_ID) !== null) return;
            const el = document.createElement("style");
            el.id = STYLE_ID;
            el.textContent = CSS;
            document.head.appendChild(el);
        }
        /** 操作员口径（Owner 2026-12-03）：预算只按 K/M/B 三级读写，整数不带小数。 */
        const UNIT = { k: 1e3, m: 1e6, b: 1e9 };
        function trimUnit(value) {
            return String(Math.round(value * 100) / 100);
        }
        function formatUnits(value) {
            const n = Math.max(0, Math.round(Number(value) || 0));
            if (n >= 1e9) return trimUnit(n / 1e9) + "B";
            if (n >= 1e6) return trimUnit(n / 1e6) + "M";
            if (n >= 1e3) return trimUnit(n / 1e3) + "K";
            return String(n);
        }
        function parseTokens(text) {
            const raw = String(text === null || text === undefined ? "" : text).trim().replace(/[_,\s]/g, "");
            const matched = /^(\d+(?:\.\d+)?)([kKmMbB])?$/.exec(raw);
            if (matched === null) return null;
            const factor = matched[2] === undefined ? 1 : UNIT[matched[2].toLowerCase()];
            const amount = Number(matched[1]) * factor;
            if (!Number.isFinite(amount) || amount < 1) return null;
            return Math.round(amount);
        }
        /**
         * 草稿合成（Owner 2026-12-03）：有原文时不覆盖。
         * lead：插到第一行；append：另起一行追加到末尾。
         */
        function composeDraft(current, text, mode) {
            const base = typeof current === "string" ? current : "";
            const body = typeof text === "string" ? text : "";
            if (base.trim() === "") return body;
            if (mode === "lead") return body + "\n" + base;
            return base.replace(/\s+$/, "") + "\n" + body;
        }
        /**
         * 追加口径（Owner 2026-12-03）：快速追加的整句以句号收尾。
         * 已有句末标点（。！？.!?）则原样保留，避免重复；首行插入的任务指令不加。
         */
        function ensureStop(text) {
            const body = typeof text === "string" ? text.trim() : "";
            if (body === "") return body;
            return /[。！？.!?]$/.test(body) ? body : body + "。";
        }
        const FALLBACK = {
            "bar.title": "指令模板",
            "bar.expand": "展开",
            "bar.collapse": "收起",
            "bar.reload": "重载",
            "help.append": "点指令后追加至输入框末行",
            "help.lead": "点指令后插入至输入框首行",
            "help.grant": "拨款按「重计」记：granted 直接替换为本次额度，单位 K / M / B（如 100K、1M）。",
            "group.presets": "选型",
            "group.quick": "快速追加",
            "menu.taskType": "选任务类型",
            "menu.seat": "选席位",
            "menu.empty": "注册表不可用：将只插入原文",
            "grant.placeholder": "拨款额度（如 100K）",
            "grant.apply": "拨款",
            "grant.done": "预算已重置为 {granted}（剩余额度同步重置）",
            "grant.failed": "拨款失败：请填 100K / 1M 这类额度",
            "templates.empty": "尚无用户模板",
        };
        function translate(props) {
            const fromLocale = props && typeof props.t === "function" ? props.t : null;
            return (key, values) => {
                const raw = fromLocale === null ? null : fromLocale(key);
                const text = typeof raw === "string" && raw !== key ? raw : (FALLBACK[key] ?? key);
                return String(text).replace(/\{(\w+)\}/g, (m, k) => (values && k in values ? String(values[k]) : m));
            };
        }
        function Bar(props) {
            const actions = props && props.inputActions;
            const sessionId = props && typeof props.sessionId === "string" ? props.sessionId : null;
            const readDraft = props && typeof props.useInput === "function"
                ? props.useInput((state) => (state && typeof state.draft === "string" ? state.draft : ""))
                : "";
            const t = translate(props);
            const [open, setOpen] = react.useState(true);
            const [templates, setTemplates] = react.useState([]);
            const [presets, setPresets] = react.useState({ taskTypes: [], seats: [], metaTools: false });
            const [menu, setMenu] = react.useState(null);
            const [tokens, setTokens] = react.useState("100K");
            const [note, setNote] = react.useState(null);
            const [error, setError] = react.useState(null);
            const [busy, setBusy] = react.useState(false);
            const load = react.useCallback(() => {
                fetch(TEMPLATES, { headers: { accept: "application/json" } })
                    .then((r) => (r.ok ? r.json() : null))
                    .then((json) => { if (json && json.ok === true && Array.isArray(json.templates)) setTemplates(json.templates); })
                    .catch(() => {});
                fetch(PRESETS + (sessionId === null ? "" : "?session=" + encodeURIComponent(sessionId)), { headers: { accept: "application/json" } })
                    .then((r) => (r.ok ? r.json() : null))
                    .then((json) => {
                        if (json && json.ok === true) {
                            setPresets({
                                taskTypes: Array.isArray(json.taskTypes) ? json.taskTypes : [],
                                seats: Array.isArray(json.seats) ? json.seats : [],
                                metaTools: json.metaTools === true,
                            });
                        }
                    })
                    .catch(() => {});
            }, [sessionId]);
            react.useEffect(() => { load(); }, [load]);
            const insert = react.useCallback((text, mode) => {
                if (!actions || typeof actions.setDraft !== "function") return;
                const body = mode === "lead" ? text : ensureStop(text);
                actions.setDraft(composeDraft(readDraft, body, mode));
            }, [actions, readDraft]);
            const pickTemplate = react.useCallback((template) => {
                if (template.preset === "taskType" || template.preset === "seat") {
                    setMenu((current) => (current === template.id ? null : template.id));
                    return;
                }
                setMenu(null);
                insert(template.body, template.mode);
            }, [insert]);
            const pickOption = react.useCallback((template, choice) => {
                setMenu(null);
                insert(template.prefix + choice + template.suffix, template.mode);
            }, [insert]);
            const grant = react.useCallback(() => {
                if (busy || sessionId === null) return;
                const amount = parseTokens(tokens);
                if (amount === null) { setError(t("grant.failed")); return; }
                setBusy(true); setError(null); setNote(null);
                fetch(GRANT, {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ sessionId, tokens: amount, note: "manual: prompt-presets bar" }),
                })
                    .then((r) => r.json().then((json) => ({ ok: r.ok, json })))
                    .then((res) => {
                        if (res.ok && res.json && res.json.ok === true) {
                            setNote(t("grant.done", { granted: formatUnits(res.json.granted) }));
                            setTokens(formatUnits(res.json.granted));
                        } else {
                            setError((res.json && res.json.error) || t("grant.failed"));
                        }
                    })
                    .catch(() => setError(t("grant.failed")))
                    .then(() => setBusy(false));
            }, [busy, sessionId, tokens, t]);
            const choiceGroup = templates.filter((item) => item.preset === "taskType" || item.preset === "seat");
            const quickGroup = templates.filter((item) => item.preset !== "taskType" && item.preset !== "seat");
            const activeMenu = menu === null ? null : templates.find((item) => item.id === menu) || null;
            const options = activeMenu === null ? [] : activeMenu.preset === "seat" ? presets.seats : presets.taskTypes;
            const optionText = (choice) => (typeof choice === "string" ? choice : choice.id);
            const chip = (item) => h("button", {
                key: item.id,
                type: "button",
                className: "pp-chip",
                title: item.title,
                "data-open": menu === item.id,
                onClick: () => pickTemplate(item),
            }, h("span", null, item.title), item.preset === null ? null : h("span", { className: "pp-caret" }, "\u25BE"));
            const toggle = () => {
                if (open) setMenu(null);
                setOpen(!open);
            };
            return h("div", { className: "pp-bar", "data-open": open },
                h("div", { className: "pp-head" },
                    h("span", { className: "pp-title" }, t("bar.title")),
                    h("span", { className: "pp-spacer" }),
                    h("button", { type: "button", className: "pp-btn", onClick: load }, t("bar.reload")),
                    h("button", { type: "button", className: "pp-btn", onClick: toggle, "aria-expanded": open }, open ? t("bar.collapse") : t("bar.expand"))),
                h("div", { className: "pp-body", "data-open": open },
                    h("div", { className: "pp-inner" },
                        h("div", { className: "pp-help" }, activeMenu !== null && activeMenu.mode === "lead" ? t("help.lead") : t("help.append")),
                        choiceGroup.length === 0 ? null : h("div", { className: "pp-group" },
                            h("span", { className: "pp-group-label" }, t("group.presets")),
                            h("div", { className: "pp-chips" }, choiceGroup.map(chip))),
                        activeMenu === null ? null : h("div", { className: "pp-menu" },
                            h("span", { className: "pp-menu-label" }, activeMenu.preset === "seat" ? t("menu.seat") : t("menu.taskType")),
                            options.length === 0
                                ? h("button", { type: "button", className: "pp-option", onClick: () => { setMenu(null); insert(activeMenu.body, activeMenu.mode); } }, t("menu.empty"))
                                : options.map((choice) => h("button", {
                                    key: optionText(choice),
                                    type: "button",
                                    className: "pp-option",
                                    title: typeof choice === "object" && choice.description ? choice.description : optionText(choice),
                                    onClick: () => pickOption(activeMenu, optionText(choice)),
                                }, activeMenu.prefix + optionText(choice) + activeMenu.suffix))),
                        quickGroup.length === 0 ? null : h("div", { className: "pp-group" },
                            h("span", { className: "pp-group-label" }, t("group.quick")),
                            h("div", { className: "pp-chips" }, quickGroup.map(chip))),
                        h("div", { className: "pp-row" },
                            h("input", {
                                className: "pp-num",
                                value: tokens,
                                inputMode: "text",
                                onChange: (event) => setTokens(event.currentTarget.value),
                                onKeyDown: (event) => { if (event.key === "Enter") grant(); },
                                "aria-label": t("grant.placeholder"),
                                placeholder: "100K",
                            }),
                            h("button", { type: "button", className: "pp-btn", disabled: busy || sessionId === null, onClick: grant }, t("grant.apply")),
                            note === null ? null : h("span", { className: "pp-note" }, note),
                            error === null ? null : h("span", { className: "pp-err" }, error)),
                        h("div", { className: "pp-help" }, t("help.grant")))));
        }


        return {
            inject: ["slots"],
            parseTokens,
            formatUnits,
            composeDraft,
            ensureStop,
            apply(ctx) {
                ctx.effect(() => {
                    ensureStyle();
                    return () => {
                        const el = document.getElementById(STYLE_ID);
                        if (el !== null) el.remove();
                    };
                });
                ctx.slots.inject("conversation.input.dock", () => ctx.slots.register({
                    name: "conversation.input.dock",
                    id: "prompt-presets",
                    order: 20,
                    locale: "prompt-presets",
                }, Bar));
            },
        };
    },
});
