/**
 * dsh-file-ops — client half: atomic shaping/compression toggles + collapsible meter in one Settings section.
 * Data path: GET/POST /api/file-ops/compression (snapshot with features/defaults/source, or {enabled, features, reset}).
 * The bottom bar is one line by contract: nowrap + ellipsis, never a wrapped paragraph.
 */
window.__ModuleLoader__.load({
    id: "@dinwlooc/dsh-file-ops",
    factory: (require) => {
        const react = require("react");
        const h = react.createElement;
        const NS = "@dinwlooc/dsh-file-ops";
        const API = "/api/file-ops/compression";
        const STYLE_ID = "dsh-file-ops/styles";
        const FEATURE_IDS = [
            "mdOutline",
            "gdOutline",
            "verifyRegion",
            "grepSummary",
            "compression",
            "dedupe",
            "intraDedupe",
            "ordinalPrefix",
        ];
        const CSS = [
            ".fo-card{display:flex;flex-direction:column;gap:12px;padding:18px 20px;border:1px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-default,rgba(127,127,127,.28)));border-radius:12px;color:var(--dsw-alias-label-primary,inherit);background:var(--dsw-alias-bg-layer-2,transparent)}",
            ".fo-title{font-size:15px;font-weight:650}",
            ".fo-sub{font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary,inherit);opacity:.85}",
            ".fo-section-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap}",
            ".fo-section-title{font-size:13px;font-weight:600}",
            ".fo-features{display:flex;flex-direction:column;gap:2px;border:1px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-default,rgba(127,127,127,.2)));border-radius:10px;padding:4px 12px}",
            ".fo-feature-row{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:8px 0;border-top:1px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-default,rgba(127,127,127,.16)))}",
            ".fo-feature-row:first-child{border-top:none}",
            ".fo-feature-info{display:flex;flex-direction:column;gap:2px;min-width:0}",
            ".fo-feature-name{font-size:13px;font-weight:500}",
            ".fo-feature-desc{font-size:11px;line-height:1.45;color:var(--dsw-alias-label-secondary,inherit);opacity:.85}",
            ".fo-feature-meta{font-size:10px;line-height:1.4;color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary,inherit));opacity:.75}",
            ".fo-collapse{border:1px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-default,rgba(127,127,127,.2)));border-radius:10px;overflow:hidden}",
            ".fo-collapse-toggle{appearance:none;width:100%;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}",
            ".fo-collapse-left{display:flex;align-items:center;gap:8px;min-width:0}",
            ".fo-chevron{display:inline-block;font-size:11px;transition:transform .18s ease}",
            ".fo-collapse[data-open=true] .fo-chevron{transform:rotate(90deg)}",
            ".fo-collapse-summary{font-size:11px;color:var(--dsw-alias-label-secondary,inherit);opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
            ".fo-collapse-body{display:flex;flex-direction:column;gap:12px;padding:0 12px 12px;border-top:1px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-default,rgba(127,127,127,.16)))}",
            ".fo-kpis{display:flex;gap:10px;flex-wrap:wrap}",
            ".fo-kpi{flex:1 1 110px;min-width:110px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-default,rgba(127,127,127,.2)));border-radius:9px;background:var(--dsw-alias-bg-layer-3,transparent)}",
            ".fo-kpi b{display:block;font-size:16px;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
            ".fo-kpi span{font-size:11px;color:var(--dsw-alias-label-secondary,inherit);opacity:.85;white-space:nowrap}",
            ".fo-table{width:100%;border-collapse:collapse;font-size:12px}",
            ".fo-table th,.fo-table td{padding:6px 8px;border-top:1px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-default,rgba(127,127,127,.18)));white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left;max-width:220px}",
            ".fo-table th{font-weight:600;color:var(--dsw-alias-label-secondary,inherit);opacity:.85}",
            ".fo-table td.num,.fo-table th.num{text-align:right;font-variant-numeric:tabular-nums}",
            ".fo-foot{margin-top:2px;font-size:11px;line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--dsw-alias-label-secondary,inherit);opacity:.85}",
            ".fo-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-top:10px}",
            ".fo-btn{flex:none;padding:5px 12px;border:1px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-default,rgba(127,127,127,.35)));border-radius:999px;background:transparent;cursor:pointer;font-size:12px;color:inherit}",
            ".fo-btn[data-on=true]{border-color:var(--dsw-alias-state-success-primary,currentColor);color:var(--dsw-alias-state-success-primary,inherit)}",
            ".fo-err{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid var(--dsw-alias-state-error-primary,currentColor);border-radius:8px;font-size:12px;color:var(--dsw-alias-state-error-primary,inherit)}",
            ".fo-empty{font-size:12px;color:var(--dsw-alias-label-secondary,inherit);opacity:.85;padding:6px 0}",
        ].join("");

        const zh = {
            "section.label": "文件整形与压缩",
            "panel.title": "文件整形与输出压缩",
            "panel.sub": "开关变更即时生效并持久化到 {file}；超大结果先在磁盘留存全文，再以无损优先的方式整形，可通过 restore_tool_output 按内容 id 取回。",
            "loading": "读取中…",
            "action.read": "读取",
            "action.save": "保存",
            "action.retry": "重试",
            "err.http": "{what}失败：HTTP {status}{tail}",
            "err.notJson": "{what}失败：接口未返回 JSON（{type}）{tail}",
            "err.parse": "{what}失败：响应无法解析{tail}",
            "err.saveFailed": "保存失败",
            "err.noContentType": "无 content-type",
            "toggle.on": "已开",
            "toggle.off": "已关",
            "meta.line": "默认：{defaultVal} · 来源：{source} · 生效方式：{applyMode}",
            "apply.live": "工具调用实时生效（无需重载）",
            "source.default": "默认表",
            "source.config": "组合配置",
            "source.persisted": "本地持久化",
            "features.title": "原子功能开关",
            "features.sub": "可按需独立启停各项读写整形与压缩去重；通过 skill 加载的 .md 内容始终旁路大纲、压缩与去重。",
            "feature.mdOutline.label": "Markdown 大纲（mdOutline）",
            "feature.mdOutline.desc": "作用：将大体积 .md/.mdx 全文读取转为标题大纲（含行区间）；显式 offset/limit 与 skill 加载不受影响。",
            "feature.gdOutline.label": "GDScript 大纲（gdOutline）",
            "feature.gdOutline.desc": "作用：将大体积 .gd 全文读取转为成员声明大纲及上方 ## 文档注释。",
            "feature.verifyRegion.label": "编辑后验窗（verifyRegion）",
            "feature.verifyRegion.desc": "作用：刚编辑或写入后的紧邻读取仅返回对应编辑窗口与指纹。",
            "feature.grepSummary.label": "Grep 命中摘要（grepSummary）",
            "feature.grepSummary.desc": "作用：大量 grep 命中时折叠为按文件索引并把完整列表写入 spill 存储。",
            "feature.compression.label": "结果压缩（compression）",
            "feature.compression.desc": "作用：超大工具结果按无损 TOON 优先与结构窗口可逆压缩并附内容 id。",
            "feature.dedupe.label": "跨结果去重（dedupe）",
            "feature.dedupe.desc": "作用：开启序数时用 [same as ⟦k⟧] 指针替换重复结果；关闭序数时将相邻全同输出替换为「与前步输出全部正文一致」；关闭本项后不缓存正文也不注入 ⟦n⟧。",
            "feature.intraDedupe.label": "输出内去重（intraDedupe）",
            "feature.intraDedupe.desc": "作用：折叠单次 run_code 输出内部的连续重复行与重复块（改写前先落盘留存原文）。",
            "feature.ordinalPrefix.label": "序数前缀（ordinalPrefix）",
            "feature.ordinalPrefix.desc": "作用：开启 dedupe 时在工具输出首行追加 ⟦n⟧ 序号以支持跨结果指针与局部 span 去重；关闭后若开启 dedupe 则仅对相邻全同输出去重。",
            "metrics.title": "压缩计量",
            "metrics.summary": "已压缩 {adopted} · 累计节省 {saved}",
            "metrics.expand": "展开",
            "metrics.collapse": "收起",
            "metrics.reset": "清零计量",
            "metrics.uptime": "进程运行 {sec} 秒",
            "kpi.adopted": "已压缩结果",
            "kpi.savedBytes": "累计节省",
            "kpi.reliefPct": "压掉的比例",
            "kpi.lossless": "无损重编码",
            "kpi.restores": "取回全文",
            "kpi.spillFails": "留存失败",
            "table.byTool.empty": "还没有压缩记录：超过阈值的结果被整形后会在这里按工具汇总。",
            "table.byTool.tool": "工具",
            "table.byTool.attempts": "候选",
            "table.byTool.adopted": "已压缩",
            "table.byTool.before": "压缩前",
            "table.byTool.after": "压缩后",
            "table.byTool.saved": "节省",
            "table.recent.time": "时间",
            "table.recent.tool": "工具",
            "table.recent.id": "内容 id",
            "table.recent.before": "原大小",
            "table.recent.after": "整形后",
            "table.recent.mode": "方式",
            "table.recent.lossless": "无损重编码",
            "table.recent.window": "结构窗口",
            "footer.noteTitle": "无损优先：均匀 JSON 数组确定性重编码，零信息损失；其余输出走结构感知窗口。前缀序号不参与去重。",
            "footer.note": "无损优先：均匀 JSON 数组先用确定性 TOON 式重编码，零信息损失；其余输出走结构感知窗口。取回：restore_tool_output id=…（分页 offset/limit），或直接读定位器文件。",
            "footer.multiLive": " · 本进程有 {live} 个实例在跑，计数由实例共享",
        };

        const en = {
            "section.label": "File Shaping & Compression",
            "panel.title": "File Shaping & Output Compression",
            "panel.sub": "Toggles take effect immediately and persist to {file}; oversized results spill full text to disk first, then shape lossless-first for restore_tool_output.",
            "loading": "Loading…",
            "action.read": "Load",
            "action.save": "Save",
            "action.retry": "Retry",
            "err.http": "{what} failed: HTTP {status}{tail}",
            "err.notJson": "{what} failed: non-JSON response ({type}){tail}",
            "err.parse": "{what} failed: invalid JSON{tail}",
            "err.saveFailed": "Save failed",
            "err.noContentType": "no content-type",
            "toggle.on": "On",
            "toggle.off": "Off",
            "meta.line": "Default: {defaultVal} · Source: {source} · Apply: {applyMode}",
            "apply.live": "Live on tool calls (no reload)",
            "source.default": "default",
            "source.config": "bundle config",
            "source.persisted": "persisted",
            "features.title": "Atomic Feature Switches",
            "features.sub": "Toggle read/write shaping and compression/dedupe independently; skill-loaded .md content always bypasses outline, compression, and dedupe.",
            "feature.mdOutline.label": "Markdown Outline (mdOutline)",
            "feature.mdOutline.desc": "Effect: collapse large full-file .md/.mdx reads into a heading outline; explicit offset/limit and skill loads stay raw.",
            "feature.gdOutline.label": "GDScript Outline (gdOutline)",
            "feature.gdOutline.desc": "Effect: collapse large full-file .gd reads into member declarations with ## doc comments.",
            "feature.verifyRegion.label": "Edit Verification Window (verifyRegion)",
            "feature.verifyRegion.desc": "Effect: return only the edited window and fingerprint on an immediate re-read after edit/write.",
            "feature.grepSummary.label": "Grep Summary (grepSummary)",
            "feature.grepSummary.desc": "Effect: condense large grep results into a per-file index with full matches saved to spill storage.",
            "feature.compression.label": "Result Compression (compression)",
            "feature.compression.desc": "Effect: reversibly compress oversized tool results (lossless TOON first, then structural window) with content id.",
            "feature.dedupe.label": "Cross-Result Dedupe (dedupe)",
            "feature.dedupe.desc": "Effect: replace repeated outputs with [same as ⟦k⟧] pointers when ordinalPrefix is on, or replace adjacent identical bodies with a fixed notice when off; when off, neither ⟦n⟧ nor body caches are emitted.",
            "feature.intraDedupe.label": "Intra-Output Dedupe (intraDedupe)",
            "feature.intraDedupe.desc": "Effect: collapse repeated blocks and identical line runs inside a single run_code output after spilling raw text.",
            "feature.ordinalPrefix.label": "Ordinal Prefix (ordinalPrefix)",
            "feature.ordinalPrefix.desc": "Effect: prepend ⟦n⟧ ordinals when dedupe is on to enable cross-result pointers and span dedupe; when off with dedupe on, only adjacent identical bodies dedupe without ⟦n⟧.",
            "metrics.title": "Compression Metrics",
            "metrics.summary": "{adopted} compressed · {saved} saved",
            "metrics.expand": "Expand",
            "metrics.collapse": "Collapse",
            "metrics.reset": "Reset Counters",
            "metrics.uptime": "Process uptime {sec}s",
            "kpi.adopted": "Compressed",
            "kpi.savedBytes": "Total Saved",
            "kpi.reliefPct": "Reduction",
            "kpi.lossless": "Lossless",
            "kpi.restores": "Restores",
            "kpi.spillFails": "Spill Failures",
            "table.byTool.empty": "No compression records yet: reshaped results above threshold will appear here by tool.",
            "table.byTool.tool": "Tool",
            "table.byTool.attempts": "Candidates",
            "table.byTool.adopted": "Compressed",
            "table.byTool.before": "Before",
            "table.byTool.after": "After",
            "table.byTool.saved": "Saved",
            "table.recent.time": "Time",
            "table.recent.tool": "Tool",
            "table.recent.id": "Content ID",
            "table.recent.before": "Original",
            "table.recent.after": "Shaped",
            "table.recent.mode": "Mode",
            "table.recent.lossless": "Lossless TOON",
            "table.recent.window": "Structural Window",
            "footer.noteTitle": "Lossless-first: uniform JSON arrays use deterministic TOON encoding with zero information loss; other outputs use structure-aware windows.",
            "footer.note": "Lossless-first: uniform JSON arrays use deterministic TOON encoding; other oversized outputs use structural windows. Restore via restore_tool_output id=… or the locator path.",
            "footer.multiLive": " · {live} live instances in this process sharing counters",
        };

        function pickLocale() {
            try {
                const docLang = typeof document !== "undefined" && document.documentElement
                    ? (typeof document.documentElement.getAttribute === "function"
                        ? document.documentElement.getAttribute("lang")
                        : "") || document.documentElement.lang || ""
                    : "";
                const navLang = typeof navigator !== "undefined"
                    ? (navigator.language || (Array.isArray(navigator.languages) ? navigator.languages[0] : "") || "")
                    : "";
                const lang = String(docLang || navLang || "en").trim().toLowerCase();
                return lang.startsWith("zh") ? "zh" : "en";
            } catch {
                return "en";
            }
        }

        function formatMsg(template, values) {
            if (!values || typeof values !== "object") return String(template);
            return String(template).replace(/\{(\w+)\}/g, (match, key) => (
                Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match
            ));
        }

        function fallbackTranslate(key) {
            const dict = pickLocale() === "zh" ? zh : en;
            if (Object.prototype.hasOwnProperty.call(dict, key)) return dict[key];
            if (Object.prototype.hasOwnProperty.call(en, key)) return en[key];
            return key;
        }

        function createTranslator(boundT) {
            return (key, values) => {
                let raw = typeof boundT === "function" ? boundT(key) : null;
                if (typeof raw !== "string" || raw === key) raw = fallbackTranslate(key);
                return formatMsg(raw, values);
            };
        }

        function ensureStyle() {
            if (typeof document === "undefined" || !document.head) return;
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

        function post(patch, t, done) {
            fetch(API, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(patch) })
                .then((r) => readJson(r, t("action.save"), t))
                .then((json) => done(json))
                .catch((error) => done({ ok: false, error: String(error && error.message ? error.message : error) }));
        }

        // The panel's route is answered by this plugin, but an unregistered route falls through to
        // the transport's plain-text 404 ("not found"); r.json() then reports a JSON syntax error
        // and hides the real cause. Read the body once and keep the status and the text.
        function readJson(response, what, t) {
            return response.text().then((body) => {
                const type = String(response.headers.get("content-type") || "").toLowerCase();
                const head = body.length > 160 ? body.slice(0, 160) + "…" : body;
                const tail = head ? " · " + head : "";
                if (!response.ok) throw new Error(t("err.http", { what, status: response.status, tail }));
                if (type.indexOf("json") < 0) throw new Error(t("err.notJson", { what, type: type || t("err.noContentType"), tail }));
                try {
                    return JSON.parse(body);
                } catch {
                    throw new Error(t("err.parse", { what, tail }));
                }
            });
        }

        function Kpi(props) {
            return h("div", { className: "fo-kpi" }, h("b", null, props.value), h("span", null, props.label));
        }

        function ToolTable(props) {
            const t = props.t;
            const rows = Array.isArray(props.rows) ? props.rows : [];
            if (rows.length === 0) return h("div", { className: "fo-empty" }, t("table.byTool.empty"));
            return h("table", { className: "fo-table" },
                h("thead", null, h("tr", null,
                    h("th", null, t("table.byTool.tool")),
                    h("th", { className: "num" }, t("table.byTool.attempts")),
                    h("th", { className: "num" }, t("table.byTool.adopted")),
                    h("th", { className: "num" }, t("table.byTool.before")),
                    h("th", { className: "num" }, t("table.byTool.after")),
                    h("th", { className: "num" }, t("table.byTool.saved")))),
                h("tbody", null, rows.map((row) => h("tr", { key: row.tool },
                    h("td", { title: row.tool }, row.tool),
                    h("td", { className: "num" }, num(row.attempts)),
                    h("td", { className: "num" }, num(row.adopted)),
                    h("td", { className: "num" }, bytes(row.bytesBefore)),
                    h("td", { className: "num" }, bytes(row.bytesAfter)),
                    h("td", { className: "num" }, bytes(row.savedBytes))))));
        }

        function RecentTable(props) {
            const t = props.t;
            const rows = Array.isArray(props.rows) ? props.rows : [];
            if (rows.length === 0) return null;
            return h("table", { className: "fo-table" },
                h("thead", null, h("tr", null,
                    h("th", null, t("table.recent.time")),
                    h("th", null, t("table.recent.tool")),
                    h("th", null, t("table.recent.id")),
                    h("th", { className: "num" }, t("table.recent.before")),
                    h("th", { className: "num" }, t("table.recent.after")),
                    h("th", null, t("table.recent.mode")))),
                h("tbody", null, rows.map((row, at) => h("tr", { key: (row.id || "") + at },
                    h("td", null, String(row.at || "").replace("T", " ").replace("Z", "").slice(0, 19)),
                    h("td", null, row.tool),
                    h("td", { title: row.locator || "" }, row.id),
                    h("td", { className: "num" }, bytes(row.before)),
                    h("td", { className: "num" }, bytes(row.after)),
                    h("td", null, row.lossless === true ? t("table.recent.lossless") : t("table.recent.window"))))));
        }

        function Panel(props) {
            ensureStyle();
            const t = createTranslator(props && props.t);
            const [state, setState] = react.useState(null);
            const [error, setError] = react.useState(null);
            const [busy, setBusy] = react.useState(false);
            const [metricsOpen, setMetricsOpen] = react.useState(false);

            const loadSnapshot = () => fetch(API, { headers: { accept: "application/json" } })
                .then((r) => readJson(r, t("action.read"), t));

            // Fetch once on mount so switches & lightweight summary render immediately without polling.
            react.useEffect(() => {
                let live = true;
                loadSnapshot()
                    .then((json) => { if (live) { setState(json); setError(null); } })
                    .catch((err) => { if (live) setError(String(err && err.message ? err.message : err)); });
                return () => { live = false; };
            }, []);

            // Poll and refresh only while the compression metrics drawer is expanded.
            react.useEffect(() => {
                if (!metricsOpen) return undefined;
                let live = true;
                const tick = () => loadSnapshot()
                    .then((json) => { if (live) { setState(json); setError(null); } })
                    .catch((err) => { if (live) setError(String(err && err.message ? err.message : err)); });
                tick();
                const timer = setInterval(tick, 5000);
                return () => { live = false; clearInterval(timer); };
            }, [metricsOpen]);

            const totals = (state && state.totals) || {};
            const features = state && state.features && typeof state.features === "object" ? state.features : {};
            const defaults = state && state.defaults && typeof state.defaults === "object" ? state.defaults : {};
            const sources = state && state.source && typeof state.source === "object" ? state.source : {};
            const configFile = (state && typeof state.configFile === "string" && state.configFile) || "$DSH_HOME/dsh-file-ops/config.json";
            const ready = state !== null && state.ok === true;

            const isFeatureOn = (id) => (
                typeof features[id] === "boolean" ? features[id] : (id === "compression" && state ? state.enabled === true : true)
            );
            const sourceText = (src) => {
                if (src === "persisted") return t("source.persisted");
                if (src === "config") return t("source.config");
                return t("source.default");
            };
            const save = (patch) => {
                setBusy(true);
                post(patch, t, (json) => {
                    setBusy(false);
                    if (json && json.ok === true) { setState(json); setError(null); }
                    else setError(String(json && json.error ? json.error : t("err.saveFailed")));
                });
            };
            const retryLoad = () => {
                setBusy(true);
                loadSnapshot()
                    .then((json) => { setBusy(false); setState(json); setError(null); })
                    .catch((err) => { setBusy(false); setError(String(err && err.message ? err.message : err)); });
            };

            return h("div", { className: "fo-card" },
                h("div", { className: "fo-title" }, t("panel.title")),
                h("div", { className: "fo-sub" }, t("panel.sub", { file: configFile })),
                error !== null ? h("div", { className: "fo-err", role: "alert" },
                    h("span", null, error),
                    h("button", { type: "button", className: "fo-btn", disabled: busy, onClick: retryLoad }, t("action.retry"))) : null,
                !ready && error === null ? h("div", { className: "fo-sub" }, t("loading")) : null,
                ready ? h("div", { className: "fo-section-head" },
                    h("span", { className: "fo-section-title" }, t("features.title")),
                    h("span", { className: "fo-sub" }, t("features.sub"))) : null,
                ready ? h("div", { className: "fo-features" }, FEATURE_IDS.map((id) => {
                    const on = isFeatureOn(id);
                    const defVal = typeof defaults[id] === "boolean" ? defaults[id] : true;
                    return h("div", { className: "fo-feature-row", key: id },
                        h("div", { className: "fo-feature-info" },
                            h("span", { className: "fo-feature-name" }, t("feature." + id + ".label")),
                            h("span", { className: "fo-feature-desc" }, t("feature." + id + ".desc")),
                            h("span", { className: "fo-feature-meta" }, t("meta.line", {
                                defaultVal: defVal ? t("toggle.on") : t("toggle.off"),
                                source: sourceText(sources[id]),
                                applyMode: t("apply.live"),
                            }))),
                        h("button", {
                            type: "button",
                            className: "fo-btn",
                            "data-feature": id,
                            "data-on": on ? "true" : "false",
                            "aria-pressed": on ? "true" : "false",
                            disabled: busy,
                            onClick: () => save({ features: { [id]: !on } }),
                        }, on ? t("toggle.on") : t("toggle.off")));
                })) : null,
                ready ? h("div", { className: "fo-collapse", "data-section": "compression-metrics", "data-open": metricsOpen ? "true" : "false" },
                    h("button", {
                        type: "button",
                        className: "fo-collapse-toggle",
                        "aria-expanded": metricsOpen ? "true" : "false",
                        onClick: () => setMetricsOpen((prev) => !prev),
                    },
                    h("span", { className: "fo-collapse-left" },
                        h("span", { className: "fo-chevron", "aria-hidden": "true" }, "▸"),
                        h("span", { className: "fo-section-title" }, t("metrics.title"))),
                    h("span", { className: "fo-collapse-summary" },
                        t("metrics.summary", { adopted: num(totals.adopted), saved: bytes(totals.savedBytes) })
                        + " · " + (metricsOpen ? t("metrics.collapse") : t("metrics.expand")))),
                    metricsOpen ? h("div", { className: "fo-collapse-body" },
                        h("div", { className: "fo-row" },
                            h("button", { type: "button", className: "fo-btn", disabled: busy, onClick: () => save({ reset: true }) }, t("metrics.reset")),
                            h("span", { className: "fo-sub" }, t("metrics.uptime", { sec: num(state.uptimeSec) }))),
                        h("div", { className: "fo-kpis" },
                            h(Kpi, { value: num(totals.adopted), label: t("kpi.adopted") }),
                            h(Kpi, { value: bytes(totals.savedBytes), label: t("kpi.savedBytes") }),
                            h(Kpi, { value: (totals.reliefPct || 0) + "%", label: t("kpi.reliefPct") }),
                            h(Kpi, { value: num(totals.lossless), label: t("kpi.lossless") }),
                            h(Kpi, { value: num(totals.restores), label: t("kpi.restores") }),
                            h(Kpi, { value: num(totals.spillFails), label: t("kpi.spillFails") })),
                        h(ToolTable, { rows: state.byTool, t }),
                        h(RecentTable, { rows: state.recent, t }),
                        h("div", { className: "fo-foot", title: t("footer.noteTitle") },
                            t("footer.note") + (typeof state.live === "number" && state.live > 1 ? t("footer.multiLive", { live: state.live }) : ""))) : null) : null);
        }

        const inject = ["slots"];
        function lookupLocale(scope) {
            if (!scope) return null;
            try {
                if (scope.locale) return scope.locale;
            } catch { /* uninjected direct property in strict Cordis */ }
            try {
                if (typeof scope.get === "function") return scope.get("locale") || null;
            } catch { /* ignore */ }
            return null;
        }

        function apply(ctx) {
            if (!ctx || !ctx.slots) return;
            if (typeof ctx.effect === "function") ctx.effect(ensureStyle, "dsh-file-ops: styles");
            else ensureStyle();

            let boundLocale = null;
            let localeAttached = false;
            const bindLocaleService = (scope) => {
                if (localeAttached) return;
                const svc = lookupLocale(scope);
                if (!svc || typeof svc.register !== "function" || typeof svc.bind !== "function") return;
                localeAttached = true;
                const registerDict = () => svc.register(NS, { zh, en });
                if (typeof scope.effect === "function") scope.effect(registerDict, "dsh-file-ops: dictionaries");
                else registerDict();
                boundLocale = svc.bind(NS);
            };
            bindLocaleService(ctx);
            if (!localeAttached && typeof ctx.inject === "function") {
                ctx.inject(["locale"], (scoped) => bindLocaleService(scoped));
            }
            const t = createTranslator((key) => (typeof boundLocale === "function" ? boundLocale(key) : key));

            ctx.slots.inject("settings.section", () =>
                ctx.slots.register(
                    {
                        name: "settings.section",
                        id: "dsh-file-ops",
                        order: 640,
                        label: () => t("section.label"),
                        locale: NS,
                    },
                    (props) => h(Panel, { ...(props || {}), t: (props && typeof props.t === "function") ? props.t : t }),
                ));
        }

        return {
            inject,
            apply,
            __internals: { NS, FEATURE_IDS, CSS, zh, en, pickLocale, createTranslator, Panel },
        };
    },
});
