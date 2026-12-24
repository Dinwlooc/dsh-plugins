/**
 * dsh-open-source-sentinel — client half: Settings section with live editable knobs.
 * Registration follows the verified settings.section form (same as dsh-exploration-guard).
 * Data path: GET/POST /api/open-source-sentinel/config (whole-object patch; unknown keys are rejected).
 */
window.__ModuleLoader__.load({
    id: "@dinwlooc/dsh-open-source-sentinel",
    factory: (require) => {
        const react = require("react");
        const h = react.createElement;
        const API = "/api/open-source-sentinel/config";
        const STYLE_ID = "dsh-open-source-sentinel/styles";
        const CSS = ".os-card{display:flex;flex-direction:column;gap:12px;padding:18px 20px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.28));border-radius:12px}.os-title{font-size:15px;font-weight:650}.os-sub{font-size:12px;line-height:1.5;color:#e6ebf1}.os-row{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:6px 0;border-top:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.18))}.os-label{display:flex;flex-direction:column;gap:2px;font-size:13px}.os-hint{font-size:11px;line-height:1.5;color:#e6ebf1;max-width:52ch}.os-meta{font-size:10px;line-height:1.5;color:#9aa4b2;max-width:52ch}.os-toggle{flex:none;min-width:64px;padding:6px 14px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));border-radius:999px;background:transparent;cursor:pointer;font-size:12px;color:inherit}.os-toggle[data-on=true]{border-color:var(--dsw-alias-state-success-primary,#2f9e6b);color:var(--dsw-alias-state-success-primary,#2f9e6b)}.os-input{flex:none;width:180px;height:28px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));border-radius:7px;background:transparent;color:inherit;font:inherit;font-size:12px}.os-err{font-size:12px;color:var(--dsw-alias-state-error-primary,#d2544d)}";
        function ensureStyle() {
            if (document.getElementById(STYLE_ID) !== null) return;
            const el = document.createElement("style");
            el.id = STYLE_ID;
            el.textContent = CSS;
            document.head.appendChild(el);
        }
        function pickLocale() {
            try {
                const lang = (document.documentElement.getAttribute("lang") || navigator.language || "en").toLowerCase();
                return lang.startsWith("zh") ? "zh" : "en";
            } catch {
                return "en";
            }
        }
        const STR = {
            zh: {
                section: "开源哨兵",
                title: "开源哨兵",
                sub: "改动即时生效并写入 $DSH_HOME/open-source-sentinel/config.json；非法值会被拒绝。",
                loading: "读取中…",
                saveFailed: "保存失败",
                on: "已开",
                off: "已关",
                defaultLabel: "默认: ",
                sourceLabel: " · 来源: ",
            },
            en: {
                section: "Open-source Sentinel",
                title: "Open-source Sentinel",
                sub: "Changes apply immediately and are written to $DSH_HOME/open-source-sentinel/config.json; invalid values are rejected.",
                loading: "Loading…",
                saveFailed: "Save failed",
                on: "On",
                off: "Off",
                defaultLabel: "Default: ",
                sourceLabel: " · Source: ",
            },
        };
        function post(patch, done) {
            fetch(API, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(patch) })
                .then((r) => r.json())
                .then((json) => done(json))
                .catch((error) => done({ ok: false, error: String(error && error.message ? error.message : error) }));
        }
        function asText(value) {
            if (Array.isArray(value)) return value.join(", ");
            return value === null || value === undefined ? "" : String(value);
        }
        function Row(props) {
            const field = props.field;
            const value = props.value;
            const t = props.t;
            const zh = pickLocale() === "zh";
            const commit = (next) => { if (JSON.stringify(next) !== JSON.stringify(value)) props.onSave(field.key, next); };
            let control;
            if (field.type === "boolean") {
                control = h("button", { className: "os-toggle", "data-on": value === true ? "true" : "false", disabled: props.busy, onClick: () => commit(!(value === true)) }, value === true ? t.on : t.off);
            } else if (field.type === "enum") {
                control = h("select", { className: "os-input", value: asText(value), disabled: props.busy, onChange: (e) => commit(e.target.value) },
                    (field.options || []).map((option) => h("option", { key: option, value: option }, option)));
            } else if (field.type === "number") {
                control = h("input", { className: "os-input", type: "number", defaultValue: asText(value), min: field.min, max: field.max, disabled: props.busy, onBlur: (e) => commit(Number(e.target.value)), onKeyDown: (e) => { if (e.key === "Enter") e.target.blur(); } });
            } else if (field.type === "stringList") {
                control = h("input", { className: "os-input", type: "text", defaultValue: asText(value), disabled: props.busy, onBlur: (e) => commit(String(e.target.value).split(",").map((s) => s.trim()).filter(Boolean)), onKeyDown: (e) => { if (e.key === "Enter") e.target.blur(); } });
            } else {
                control = h("input", { className: "os-input", type: "text", defaultValue: asText(value), disabled: props.busy, onBlur: (e) => commit(String(e.target.value)), onKeyDown: (e) => { if (e.key === "Enter") e.target.blur(); } });
            }
            const meta = t.defaultLabel + asText(field.default) + t.sourceLabel + (field.source || "default");
            return h("div", { className: "os-row" },
                h("div", { className: "os-label" },
                    h("span", null, (zh ? (field.labelZh || field.label) : field.label) || field.key),
                    field.hint ? h("span", { className: "os-hint" }, zh ? (field.hintZh || field.hint) : field.hint) : null,
                    h("span", { className: "os-meta" }, meta)),
                control);
        }
        function Panel() {
            const t = STR[pickLocale()];
            ensureStyle();
            const [state, setState] = react.useState(null);
            const [error, setError] = react.useState(null);
            const [busy, setBusy] = react.useState(false);
            react.useEffect(() => {
                let live = true;
                fetch(API, { headers: { accept: "application/json" } })
                    .then((r) => r.json())
                    .then((json) => { if (live) setState(json); })
                    .catch((err) => { if (live) setError(String(err && err.message ? err.message : err)); });
                return () => { live = false; };
            }, []);
            if (error !== null) return h("div", { className: "os-card" }, h("div", { className: "os-err" }, error));
            if (state === null || state.ok !== true) return h("div", { className: "os-card" }, h("div", { className: "os-sub" }, t.loading));
            const save = (key, value) => {
                setBusy(true);
                post({ [key]: value }, (json) => {
                    setBusy(false);
                    if (json && json.ok === true) { setState(json); setError(null); }
                    else setError(String(json && json.error ? json.error : t.saveFailed));
                });
            };
            return h("div", { className: "os-card" },
                h("div", { className: "os-title" }, t.title),
                h("div", { className: "os-sub" }, t.sub),
                error !== null ? h("div", { className: "os-err" }, error) : null,
                state.fields.map((field) => h(Row, { key: field.key, field, value: state.values[field.key], onSave: save, busy, t })));
        }
        const inject = ["slots"];
        function apply(ctx) {
            if (!ctx || !ctx.slots) return;
            if (typeof ctx.effect === "function") ctx.effect(ensureStyle, "dsh-open-source-sentinel: styles");
            else ensureStyle();
            const label = STR[pickLocale()].section;
            ctx.slots.inject("settings.section", () =>
                ctx.slots.register({ name: "settings.section", id: "dsh-open-source-sentinel", order: 660, label }, () => h(Panel)));
        }
        return { inject, apply };
    },
});
