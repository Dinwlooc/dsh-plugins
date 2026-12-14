/**
 * dsh-file-ops — client half: the compression meter as a Settings section.
 * Data path: GET/POST /api/file-ops/compression (snapshot, or {enabled, reset}).
 * The bottom bar is one line by contract: nowrap + ellipsis, never a wrapped paragraph.
 */
window.__ModuleLoader__.load({
    id: "@dinwlooc/dsh-file-ops",
    factory: (require) => {
        const react = require("react");
        const h = react.createElement;
        const API = "/api/file-ops/compression";
        const STYLE_ID = "dsh-file-ops/styles";
        const CSS = ".fo-card{display:flex;flex-direction:column;gap:12px;padding:18px 20px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.28));border-radius:12px}.fo-title{font-size:15px;font-weight:650}.fo-sub{font-size:12px;line-height:1.5;color:#e6ebf1}.fo-kpis{display:flex;gap:10px;flex-wrap:wrap}.fo-kpi{flex:1 1 110px;min-width:110px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.2));border-radius:9px}.fo-kpi b{display:block;font-size:16px;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.fo-kpi span{font-size:11px;color:#e6ebf1;white-space:nowrap}.fo-table{width:100%;border-collapse:collapse;font-size:12px}.fo-table th,.fo-table td{padding:6px 8px;border-top:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.18));white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left;max-width:220px}.fo-table th{font-weight:600;color:#e6ebf1}.fo-table td.num,.fo-table th.num{text-align:right;font-variant-numeric:tabular-nums}.fo-foot{margin-top:2px;font-size:11px;line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#e6ebf1}.fo-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.fo-btn{flex:none;padding:5px 12px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));border-radius:999px;background:transparent;cursor:pointer;font-size:12px;color:inherit}.fo-btn[data-on=true]{border-color:var(--dsw-alias-state-success-primary,#2f9e6b);color:var(--dsw-alias-state-success-primary,#2f9e6b)}.fo-err{font-size:12px;color:var(--dsw-alias-state-error-primary,#d2544d)}.fo-empty{font-size:12px;color:#e6ebf1;padding:6px 0}";
        function ensureStyle() {
            if (document.getElementById(STYLE_ID) !== null) return;
            const el = document.createElement("style");
            el.id = STYLE_ID;
            el.textContent = CSS;
            document.head.appendChild(el);
        }
        function bytes(value) {
            const n = typeof value === "number" && Number.isFinite(value) ? value : 0;
            if (n >= 1048576) return (n / 1048576).toFixed(1) + " MB";
            if (n >= 1024) return (n / 1024).toFixed(1) + " KB";
            return Math.round(n) + " B";
        }
        function num(value) {
            return typeof value === "number" && Number.isFinite(value) ? String(value) : "-";
        }
        function post(patch, done) {
            fetch(API, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(patch) })
                .then((r) => readJson(r, "保存"))
                .then((json) => done(json))
                .catch((error) => done({ ok: false, error: String(error && error.message ? error.message : error) }));
        }
        // The panel's route is answered by this plugin, but an unregistered route falls through to
        // the transport's plain-text 404 ("not found"); r.json() then reports a JSON syntax error
        // and hides the real cause. Read the body once and keep the status and the text.
        function readJson(response, what) {
            return response.text().then((body) => {
                const type = String(response.headers.get("content-type") || "").toLowerCase();
                const head = body.length > 160 ? body.slice(0, 160) + "…" : body;
                if (!response.ok) throw new Error(what + "失败：HTTP " + response.status + (head ? " · " + head : ""));
                if (type.indexOf("json") < 0) throw new Error(what + "失败：接口未返回 JSON（" + (type || "无 content-type") + "）· " + head);
                try {
                    return JSON.parse(body);
                } catch (error) {
                    throw new Error(what + "失败：响应无法解析 · " + head);
                }
            });
        }
        function Kpi(props) {
            return h("div", { className: "fo-kpi" }, h("b", null, props.value), h("span", null, props.label));
        }
        function ToolTable(props) {
            const rows = Array.isArray(props.rows) ? props.rows : [];
            if (rows.length === 0) return h("div", { className: "fo-empty" }, "还没有压缩记录：超过阈值的结果被整形后会在这里按工具汇总。");
            return h("table", { className: "fo-table" },
                h("thead", null, h("tr", null,
                    h("th", null, "工具"),
                    h("th", { className: "num" }, "候选"),
                    h("th", { className: "num" }, "已压缩"),
                    h("th", { className: "num" }, "压缩前"),
                    h("th", { className: "num" }, "压缩后"),
                    h("th", { className: "num" }, "节省"))),
                h("tbody", null, rows.map((row) => h("tr", { key: row.tool },
                    h("td", { title: row.tool }, row.tool),
                    h("td", { className: "num" }, num(row.attempts)),
                    h("td", { className: "num" }, num(row.adopted)),
                    h("td", { className: "num" }, bytes(row.bytesBefore)),
                    h("td", { className: "num" }, bytes(row.bytesAfter)),
                    h("td", { className: "num" }, bytes(row.savedBytes))))));
        }
        function RecentTable(props) {
            const rows = Array.isArray(props.rows) ? props.rows : [];
            if (rows.length === 0) return null;
            return h("table", { className: "fo-table" },
                h("thead", null, h("tr", null,
                    h("th", null, "时间"),
                    h("th", null, "工具"),
                    h("th", null, "内容 id"),
                    h("th", { className: "num" }, "原大小"),
                    h("th", { className: "num" }, "整形后"),
                    h("th", null, "方式"))),
                h("tbody", null, rows.map((row, at) => h("tr", { key: (row.id || "") + at },
                    h("td", null, String(row.at || "").replace("T", " ").replace("Z", "").slice(0, 19)),
                    h("td", null, row.tool),
                    h("td", { title: row.locator || "" }, row.id),
                    h("td", { className: "num" }, bytes(row.before)),
                    h("td", { className: "num" }, bytes(row.after)),
                    h("td", null, row.lossless === true ? "无损重编码" : "结构窗口")))));
        }
        function Panel() {
            ensureStyle();
            const [state, setState] = react.useState(null);
            const [error, setError] = react.useState(null);
            const [busy, setBusy] = react.useState(false);
            react.useEffect(() => {
                let live = true;
                const load = () => fetch(API, { headers: { accept: "application/json" } })
                    .then((r) => readJson(r, "读取"))
                    .then((json) => { if (live) { setState(json); setError(null); } })
                    .catch((err) => { if (live) setError(String(err && err.message ? err.message : err)); });
                load();
                const timer = setInterval(load, 5000);
                return () => { live = false; clearInterval(timer); };
            }, []);
            if (error !== null) return h("div", { className: "fo-card" }, h("div", { className: "fo-err" }, error));
            if (state === null || state.ok !== true) return h("div", { className: "fo-card" }, h("div", { className: "fo-sub" }, "读取中…"));
            const totals = state.totals || {};
            const save = (patch) => {
                setBusy(true);
                post(patch, (json) => {
                    setBusy(false);
                    if (json && json.ok === true) { setState(json); setError(null); }
                    else setError(String(json && json.error ? json.error : "保存失败"));
                });
            };
            return h("div", { className: "fo-card" },
                h("div", { className: "fo-title" }, "文件整形与输出压缩"),
                h("div", { className: "fo-sub" }, "超过阈值的结果先在磁盘留存全文，再以无损优先的方式整形；每一条替换都可通过 restore_tool_output 按内容 id 取回。"),
                h("div", { className: "fo-row" },
                    h("button", { className: "fo-btn", "data-on": state.enabled === true ? "true" : "false", disabled: busy, onClick: () => save({ enabled: state.enabled !== true }) }, state.enabled === true ? "整形已开" : "整形已关"),
                    h("button", { className: "fo-btn", disabled: busy, onClick: () => save({ reset: true }) }, "清零计量"),
                    h("span", { className: "fo-sub" }, "进程运行 " + num(state.uptimeSec) + " 秒")),
                h("div", { className: "fo-kpis" },
                    h(Kpi, { value: num(totals.adopted), label: "已压缩结果" }),
                    h(Kpi, { value: bytes(totals.savedBytes), label: "累计节省" }),
                    h(Kpi, { value: (totals.reliefPct || 0) + "%", label: "压掉的比例" }),
                    h(Kpi, { value: num(totals.lossless), label: "无损重编码" }),
                    h(Kpi, { value: num(totals.restores), label: "取回全文" }),
                    h(Kpi, { value: num(totals.spillFails), label: "留存失败" })),
                h(ToolTable, { rows: state.byTool }),
                h(RecentTable, { rows: state.recent }),
                h("div", { className: "fo-foot", title: "无损优先：均匀 JSON 数组确定性重编码，零信息损失；其余输出走结构感知窗口。前缀序号不参与去重。" },
                    "无损优先：均匀 JSON 数组先用确定性 TOON 式重编码，零信息损失；其余输出走结构感知窗口。取回：restore_tool_output id=…（分页 offset/limit），或直接读定位器文件。" + (typeof state.live === "number" && state.live > 1 ? " · 本进程有 " + state.live + " 个实例在跑，计数由实例共享" : "")),
            );
        }
        const inject = ["slots"];
        function apply(ctx) {
            if (!ctx || !ctx.slots) return;
            if (typeof ctx.effect === "function") ctx.effect(ensureStyle, "dsh-file-ops: styles");
            else ensureStyle();
            ctx.slots.inject("settings.section", () =>
                ctx.slots.register({ name: "settings.section", id: "dsh-file-ops", order: 640, label: "文件整形与压缩" }, () => h(Panel)));
        }
        return { inject, apply };
    },
});
