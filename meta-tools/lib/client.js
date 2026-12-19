/**
 * dsh-meta-tools — client half: the INDEPENDENT "Meta-tools" settings column.
 *
 * Owner ruling 2026-10-29: meta-tools configuration used to be one card inside
 * Settings → General (`settings.general.item`); it is now its own settings
 * section (`settings.section`) holding every meta-tools setting: the knob rows
 * (routing/boot knobs + the reasoning-summary switch, served by /api/meta-tools/knobs)
 * and the theme presets (switch / add / remove).
 *
 * Pattern copied from the verified dsh-exploration-guard client (HTTP poll +
 * settings.section slot, hand-written module loader handshake, no host
 * primitives).
 */
window.__ModuleLoader__.load({
    id: "@dinwlooc/dsh-meta-tools",
    factory: (require) => {
        var module = { exports: {} };
        var exports = module.exports;

        const react = require("react");
        const h = react.createElement;

        const API = "/api/meta-tools/config";
        const STYLE_ID = "dsh-meta-tools/styles";
        const POLL_MS = 4000;

        const STR = {
            zh: {
                section: "Meta-tools 配置",
                title: "Meta-tools",
                subtitle: "元层库（.dsh）的工具与服务配置：路由与注入开关、子代理前言、注册席位、库主题预设。改动即时生效，不需要重装插件。",
                subagentPromptTitle: "子代理专用提示词",
                subagentFileTitle: "提示词文件名",
                subagentFileHint: "…/.dsh/meta/ 下的文件名（单个 .md，不可写路径；非法名回退 SUBAGENTS.md）",
                subagentFilePresent: "已检测到文件，子代理收到该提示词",
                subagentFileMissing: "未检测到文件：子代理当前不会收到任何提示词",
                subagentPromptHint: "开启后，子代理改为注入 .dsh/meta/ 下指定文件的正文（默认 SUBAGENTS.md，可在本栏改名），并整体替换父会话的提示词集。该文件是全英文前言，声明 SEAT: <id> 协议：席位正文随任务提示词下发，缺 SEAT 标记即 SEAT-UNKNOWN。只影响新建子代理，主会话始终注入。",
                knobsTitle: "开关与数值",
                tsTitle: "工具检索",
                tsHint: "读取运行中的实时值（非配置文件）。来源优先级：项目 .dsh/dsh-tool-search.json → 用户 ~/.dsh/dsh-tool-search.json → 默认表；环境变量目前只有 DSH_HOME（决定用户文件位置），没有 core 的环境变量入口。",
                tsCoreMode: "core 模式",
                tsModeExtend: "extend：默认表 + 配置 core",
                tsModeReplace: "replace：只保留配置 core",
                tsCore: "有效 core",
                tsCoreSource: "core 来源",
                tsSrcDefault: "默认表",
                tsSrcProject: "项目文件",
                tsSrcUser: "用户文件",
                tsForced: "始终直接声明",
                tsDeferred: "延迟工具数",
                tsGroups: "groups",
                tsNoGroups: "（无）",
                tsMatcher: "rerank matcher",
                tsMatcherOff: "未配置（关键词回退）",
                tsPreload: "preload",
                tsFrozen: "当前会话",
                tsFrozenYes: "已冻结：改动只对新会话生效",
                tsFrozenNo: "未冻结",
                tsFrozenUnknown: "无会话上下文（全局视图）",
                tsLayers: "配置文件",
                tsAbsent: "不存在",
                tsPresent: "已读取",
                tsNotes: "未生效原因",
                tsNoNotes: "无",
                tsEnv: "环境变量",
                seatsTitle: "注册席位",
                seatsHint: "席位注册在 .dsh/meta/seats/<id>/：这里可直接编辑模型候选（名称与推理强度）、工具面与用途；点「跳转到提示词文件」打开并保存对应的 SEAT.md。候选按顺序滚动，第 0 项为默认模型。",
                noSeats: "（尚未注册席位）",
                seatMissing: "正文缺失",
                seatEdit: "编辑",
                seatDescription: "用途",
                seatRole: "角色",
                seatRoleNone: "（未指定）",
                seatCandidates: "模型候选（顺序即滚动顺序）",
                seatCandidate: "候选",
                seatProvider: "提供方",
                seatModel: "模型名",
                seatEffort: "推理强度",
                seatEffortNone: "（默认）",
                seatAddCandidate: "新增候选",
                seatRemoveCandidate: "移除",
                seatTools: "工具面（白名单，逗号分隔；留空=不挂预设）",
                seatSave: "保存席位",
                seatDelete: "删除席位",
                seatDeleteConfirm: "确认删除该席位？",
                seatPromptJump: "跳转到提示词文件",
                seatPromptPath: "提示词文件",
                seatPromptMissing: "提示词文件尚未创建，保存后将生成",
                seatPromptSave: "保存提示词",
                seatPromptLoadFailed: "提示词读取失败",
                seatPromptSaved: "提示词已保存",
                newSeat: "新建席位",
                newSeatId: "席位 id（小写字母/数字/-）",
                newSeatPrompt: "# 新席位\n\n在这里写席位正文。",
                subagentInjectOff: "注入关闭：子代理只收任务提示词，席位正文随派单下发",
                knobOn: "已开",
                knobOff: "已关",
                on: "ON",
                off: "OFF",
                loading: "读取中…",
                refresh: "刷新",
                themesTitle: "库主题预设",
                themesHint: "主题只在没有 .dsh 的新工作区自动应用生成文件；已有库只采纳、不重构。",
                active: "当前",
                enable: "启用",
                remove: "删除",
                currentTheme: "当前主题",
                none: "（未选）",
                noThemes: "暂无主题：在 bundle patch 配置的 themes 里声明（theme → taskTypes），或用下方表单新增。",
                newName: "主题名",
                newTypes: "任务类型，逗号分隔",
                addTheme: "新增主题",
                storage: "存储",
                saved: "已保存（即时生效）",
                saving: "保存中…",
                loadFailed: "读取失败",
                saveFailed: "保存失败",
                hasDshYes: "是（主题不自动应用）",
                hasDshNo: "否（首次构建时应用主题）",
                activeUndeletable: "激活中的主题不可删除：先切换再删",
                dshExists: "本工作区已有 .dsh",
            },
            en: {
                section: "Meta Tools",
                title: "Meta-tools",
                subtitle: "Tools and services for the meta library (.dsh): routing and injection switches, the subagent preamble, registered seats and theme presets. Changes apply immediately; no reinstall needed.",
                subagentPromptTitle: "Subagent-only prompt",
                subagentFileTitle: "Prompt file name",
                subagentFileHint: "a single .md name under …/.dsh/meta/ (no path; an invalid name falls back to SUBAGENTS.md)",
                subagentFilePresent: "file found — children receive this prompt",
                subagentFileMissing: "file missing — children currently receive no prompt",
                subagentPromptHint: "ON: children receive the configured file under .dsh/meta/ (default SUBAGENTS.md) instead of the parent prompt set. That file is the English preamble declaring the SEAT: <id> protocol; the seat body arrives in the task prompt, and a missing SEAT marker means SEAT-UNKNOWN. Applies to newly created children; the main agent is always injected.",
                knobsTitle: "Switches and values",
                tsTitle: "Tool search",
                tsHint: "Live runtime values (not the files). Precedence: project .dsh/dsh-tool-search.json → user ~/.dsh/dsh-tool-search.json → default table; the only environment variable is DSH_HOME (locates the user file) — there is no core environment key.",
                tsCoreMode: "core mode",
                tsModeExtend: "extend: default table + configured core",
                tsModeReplace: "replace: configured core only",
                tsCore: "Effective core",
                tsCoreSource: "core source",
                tsSrcDefault: "default table",
                tsSrcProject: "project file",
                tsSrcUser: "user file",
                tsForced: "Always declared",
                tsDeferred: "Deferred tools",
                tsGroups: "groups",
                tsNoGroups: "(none)",
                tsMatcher: "rerank matcher",
                tsMatcherOff: "not configured (keyword fallback)",
                tsPreload: "preload",
                tsFrozen: "Current session",
                tsFrozenYes: "frozen: changes apply to new sessions only",
                tsFrozenNo: "not frozen",
                tsFrozenUnknown: "no session context (global view)",
                tsLayers: "Config files",
                tsAbsent: "absent",
                tsPresent: "read",
                tsNotes: "Why a config may not apply",
                tsNoNotes: "none",
                tsEnv: "Environment",
                seatsTitle: "Registered seats",
                seatsHint: "Seats live in .dsh/meta/seats/<id>/: edit ordered model candidates (model name and reasoning effort), tool face and purpose here; click \"Open prompt file\" to view and save the seat's SEAT.md. Candidates roll in order; index 0 is the default model.",
                noSeats: "(no seats registered)",
                seatMissing: "body missing",
                seatEdit: "Edit",
                seatDescription: "Purpose",
                seatRole: "Role",
                seatRoleNone: "(unset)",
                seatCandidates: "Model candidates (roll order)",
                seatCandidate: "Candidate",
                seatProvider: "Provider",
                seatModel: "Model",
                seatEffort: "Reasoning effort",
                seatEffortNone: "(default)",
                seatAddCandidate: "Add candidate",
                seatRemoveCandidate: "Remove",
                seatTools: "Tool face (whitelist, comma separated; empty = no preset)",
                seatSave: "Save seat",
                seatDelete: "Delete seat",
                seatDeleteConfirm: "Delete this seat?",
                seatPromptJump: "Open prompt file",
                seatPromptPath: "Prompt file",
                seatPromptMissing: "Prompt file missing; saving creates it",
                seatPromptSave: "Save prompt",
                seatPromptLoadFailed: "Prompt read failed",
                seatPromptSaved: "Prompt saved",
                newSeat: "New seat",
                newSeatId: "Seat id (lowercase/digits/-)",
                newSeatPrompt: "# New seat\n\nWrite the seat body here.",
                subagentInjectOff: "Injection off: children receive only the task prompt; the seat body travels with the dispatch",
                knobOn: "ON",
                knobOff: "OFF",
                on: "ON",
                off: "OFF",
                loading: "Loading…",
                refresh: "Refresh",
                themesTitle: "Library theme presets",
                themesHint: "Presets only auto-apply (generate files) in a workspace without .dsh; an existing library is adopted, not restructured.",
                active: "Active",
                enable: "Activate",
                remove: "Remove",
                currentTheme: "Active theme",
                none: "(none)",
                noThemes: "No themes yet: declare them in the bundle patch config (theme → taskTypes), or add one below.",
                newName: "Theme name",
                newTypes: "Task types, comma separated",
                addTheme: "Add theme",
                storage: "Stored in",
                saved: "Saved (applies immediately)",
                saving: "Saving…",
                loadFailed: "Load failed",
                saveFailed: "Save failed",
                hasDshYes: "yes (presets do not auto-apply)",
                hasDshNo: "no (presets apply on first scaffold)",
                activeUndeletable: "The active theme cannot be removed: switch first",
                dshExists: ".dsh in this workspace",
            },
        };

        function pickLocale() {
            try {
                const lang = (document.documentElement.getAttribute("lang") || navigator.language || "en").toLowerCase();
                return lang.startsWith("zh") ? "zh" : "en";
            } catch {
                return "en";
            }
        }

        const CSS = `
.dmt-card{display:flex;flex-direction:column;gap:20px;padding:22px 24px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.25));border-radius:12px;background:var(--dsw-alias-bg-l1,transparent)}
.dmt-head{display:flex;align-items:flex-start;gap:10px}
.dmt-head-text{min-width:0;flex:1;display:flex;flex-direction:column;gap:3px}
.dmt-title{font-size:15px;font-weight:650;color:var(--dsw-alias-label-primary,#1c2430)}
.dmt-sub{font-size:12px;line-height:1.5;color:#e6ebf1;overflow-wrap:anywhere}
.dmt-row{display:flex;align-items:flex-start;justify-content:space-between;gap:20px}
.dmt-group{display:flex;flex-direction:column;gap:12px;padding-top:18px;border-top:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.18))}
.dmt-knobs{display:flex;flex-direction:column;gap:16px}
.dmt-knob{display:flex;align-items:flex-start;justify-content:space-between;gap:20px}
.dmt-seats{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;list-style:none}
.dmt-seat{display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.10));border-radius:8px;font-size:12px}
.dmt-seat-id{font-weight:650;flex:none}
.dmt-seat-model{flex:1;min-width:0;color:#e6ebf1;overflow-wrap:anywhere}
.dmt-seat-state{flex:none;font-size:11px;color:#e6ebf1}
.dmt-seat-edit{display:flex;flex-direction:column;gap:10px;padding:10px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.10));border-radius:8px}
.dmt-seat-edit summary{cursor:pointer;display:flex;align-items:center;gap:10px;font-size:12px}
.dmt-seat-grid{display:flex;flex-direction:column;gap:8px}
.dmt-seat-line{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.dmt-seat-candidate{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:6px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.18));border-radius:7px}
.dmt-seat-candidate-index{font-size:11px;color:#e6ebf1;min-width:54px}
.dmt-seat-prompt{display:flex;flex-direction:column;gap:6px;padding:8px;border:1px solid rgba(71,140,191,.45);border-radius:8px}
.dmt-textarea{min-height:180px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.16));border-radius:7px;font:inherit;font-size:12px;padding:8px;background:transparent;color:inherit;font-family:ui-monospace,Consolas,monospace;width:100%;box-sizing:border-box}
.dmt-label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--dsw-alias-label-primary,#1c2430)}
.dmt-hint{font-size:11px;line-height:1.6;color:#e6ebf1;max-width:72ch}
.dmt-toggle{flex:none;min-width:64px;padding:6px 14px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));border-radius:999px;background:transparent;color:inherit;font:inherit;font-size:12px;cursor:pointer}
.dmt-toggle[data-on=true]{border-color:var(--dsw-alias-state-success-primary,#2f9e6b);color:var(--dsw-alias-state-success-primary,#2f9e6b)}
.dmt-toggle:disabled{opacity:.5;cursor:default}
.dmt-btn{flex:none;height:26px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.16));border-radius:7px;background:transparent;color:inherit;font:inherit;font-size:12px;cursor:pointer}
.dmt-btn:hover{background:rgba(127,127,127,.10)}
.dmt-btn:disabled{opacity:.5;cursor:default}
.dmt-section-title{font-size:13px;font-weight:650;color:var(--dsw-alias-label-primary,#1c2430)}
.dmt-themes{display:flex;flex-direction:column;gap:6px;margin:0;padding:0;list-style:none}
.dmt-theme{display:flex;align-items:center;gap:8px;padding:7px 9px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.10));border-radius:9px;font-size:12px}
.dmt-theme[data-active=true]{border-color:rgba(71,140,191,.55);background:rgba(71,140,191,.10)}
.dmt-theme-name{font-weight:650;flex:none}
.dmt-theme-types{min-width:0;flex:1;color:#e6ebf1;overflow-wrap:anywhere}
.dmt-badge{flex:none;font-size:11px;color:#e6ebf1}
.dmt-form{display:flex;gap:6px;flex-wrap:wrap}
.dmt-input{height:26px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.16));border-radius:7px;font:inherit;font-size:12px;padding:0 8px;background:transparent;color:inherit}
.dmt-footer{display:flex;align-items:center;gap:12px;justify-content:space-between;font-size:11px;color:#e6ebf1;overflow-wrap:anywhere}
.dmt-error{font-size:12px;color:var(--dsw-alias-state-error-primary,#d2544d);overflow-wrap:anywhere}
`;

        function installStyles() {
            if (typeof document === "undefined") return;
            if (document.getElementById(STYLE_ID) !== null) return;
            const style = document.createElement("style");
            style.id = STYLE_ID;
            style.textContent = CSS;
            document.head.appendChild(style);
        }

        function useSettings() {
            const t = STR[pickLocale()];
            const [state, setState] = react.useState(undefined);
            const [error, setError] = react.useState(undefined);
            const [busy, setBusy] = react.useState(false);
            const [status, setStatus] = react.useState("");

            const load = react.useCallback(async () => {
                try {
                    const response = await fetch(API, { headers: { accept: "application/json" } });
                    const body = await response.json();
                    if (!response.ok) throw new Error(body?.error ?? `HTTP ${response.status}`);
                    setState(body);
                    setError(undefined);
                } catch (cause) {
                    setError(cause instanceof Error ? cause.message : String(cause));
                }
            }, []);

            react.useEffect(() => {
                let stopped = false;
                const tick = () => {
                    if (stopped) return;
                    if (typeof document === "undefined" || !document.hidden) void load();
                };
                void load();
                const timer = setInterval(tick, POLL_MS);
                return () => {
                    stopped = true;
                    clearInterval(timer);
                };
            }, [load]);

            const post = react.useCallback(async (payload) => {
                setBusy(true);
                setStatus(t.saving);
                try {
                    const response = await fetch(API, {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify(payload),
                    });
                    const body = await response.json();
                    if (!response.ok) throw new Error(body?.error ?? `HTTP ${response.status}`);
                    setState(body);
                    setError(undefined);
                    setStatus(t.saved);
                    return body;
                } catch (cause) {
                    setError(cause instanceof Error ? cause.message : String(cause));
                    setStatus(t.saveFailed);
                    return null;
                } finally {
                    setBusy(false);
                }
            }, [t]);

            return { state, error, busy, status, reload: load, post };
        }

        function KnobsInline({ t }) {
            const st = react.useState(null); const state = st[0]; const setState = st[1];
            const er = react.useState(undefined); const error = er[0]; const setError = er[1];
            react.useEffect(() => {
                let live = true;
                fetch("/api/meta-tools/knobs", { headers: { accept: "application/json" } })
                    .then((r) => r.json())
                    .then((json) => { if (live) setState(json); })
                    .catch((e) => { if (live) setError(String(e && e.message ? e.message : e)); });
                return () => { live = false; };
            }, []);
            const save = (key, value) => {
                fetch("/api/meta-tools/knobs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ [key]: value }) })
                    .then((r) => r.json())
                    .then((json) => { if (json && json.ok === true) { setState(json); setError(undefined); } else setError(String(json && json.error ? json.error : "save failed")); })
                    .catch((e) => setError(String(e && e.message ? e.message : e)));
            };
            if (state === null || state.ok !== true) return error === undefined ? h("div", { className: "dmt-hint" }, t.loading) : h("div", { className: "dmt-error" }, error);
            return h("div", { className: "dmt-group" },
                h("div", { className: "dmt-section-title" }, t.knobsTitle),
                error !== undefined ? h("div", { className: "dmt-error" }, error) : null,
                h("div", { className: "dmt-knobs" }, state.fields.map((f) => h("div", { key: f.key, className: "dmt-knob" },
                    h("div", { className: "dmt-label" },
                        h("span", null, f.label || f.key),
                        f.hint ? h("span", { className: "dmt-hint" }, f.hint) : null),
                    f.type === "boolean"
                        ? h("button", { className: "dmt-toggle", "data-on": state.values[f.key] === true ? "true" : "false", onClick: () => save(f.key, !(state.values[f.key] === true)) }, state.values[f.key] === true ? t.knobOn : t.knobOff)
                        : f.type === "enum"
                            ? h("select", { className: "dmt-input", defaultValue: state.values[f.key] ?? "", onChange: (e) => save(f.key, e.target.value) }, (f.options ?? []).map((o) => h("option", { key: o.value, value: o.value }, o.label ?? o.value)))
                            : f.type === "string"
                                ? h("input", { className: "dmt-input", defaultValue: state.values[f.key] === null ? "" : String(state.values[f.key]), onBlur: (e) => save(f.key, e.target.value) })
                                : h("input", { className: "dmt-input", type: "number", defaultValue: state.values[f.key] === null ? "" : String(state.values[f.key]), onBlur: (e) => save(f.key, Number(e.target.value)) })))));
        }

        function ToolSearchInline() {
            const t = STR[pickLocale()];
            const st = react.useState(null); const state = st[0]; const setState = st[1];
            const er = react.useState(undefined); const error = er[0]; const setError = er[1];
            react.useEffect(() => {
                let live = true;
                fetch("/api/meta-tools/tool-search", { headers: { accept: "application/json" } })
                    .then((r) => r.json())
                    .then((json) => { if (live) (json && json.ok === true ? setState(json) : setError(String(json && json.error ? json.error : "load failed"))); })
                    .catch((e) => { if (live) setError(String(e && e.message ? e.message : e)); });
                return () => { live = false; };
            }, []);
            const row = (label, value) => h("div", { className: "dmt-knob" },
                h("div", { className: "dmt-label" }, h("span", null, label)),
                h("div", { className: "dmt-hint" }, value));
            const list = (items) => (items ?? []).length === 0 ? t.tsNoGroups : (items ?? []).join(", ");
            if (state === null) return error === undefined ? h("div", { className: "dmt-hint" }, t.loading) : h("div", { className: "dmt-error" }, error);
            const src = { default: t.tsSrcDefault, project: t.tsSrcProject, user: t.tsSrcUser };
            const frozenText = state.sessionFrozen === null ? t.tsFrozenUnknown : (state.sessionFrozen === true ? t.tsFrozenYes : t.tsFrozenNo);
            return h("div", { className: "dmt-group" },
                h("div", { className: "dmt-section-title" }, t.tsTitle),
                h("div", { className: "dmt-hint" }, t.tsHint),
                h("div", { className: "dmt-knobs" },
                    row(t.tsCoreMode, state.coreMode === "replace" ? t.tsModeReplace : t.tsModeExtend),
                    row(t.tsCore + " (" + state.core.length + ")", list(state.core)),
                    row(t.tsCoreSource, (src[state.coreSource] ?? state.coreSource) + " · " + state.configPath),
                    row(t.tsForced, list(state.forcedEager)),
                    row(t.tsDeferred, String(state.deferredCount)),
                    row(t.tsGroups, state.groups.length === 0 ? t.tsNoGroups : state.groups.map((g) => g.name + " (" + g.tools + ")").join(", ")),
                    row(t.tsMatcher, state.matcherConfigured ? state.matcherModel : t.tsMatcherOff),
                    row(t.tsPreload, state.preloadEnabled ? "ON · topK " + state.preloadTopK : "OFF"),
                    row(t.tsFrozen, frozenText + " (" + state.frozenScopes + ")"),
                    row(t.tsEnv, "DSH_HOME=" + (state.env.DSH_HOME ?? t.tsAbsent)),
                    row(t.tsLayers, state.layers.map((l) => (src[l.scope] ?? l.scope) + ": " + (l.path ?? "—") + " " + (l.present ? t.tsPresent + (l.error ? " ✗ " + l.error : "") : t.tsAbsent)).join(" | ")),
                    row(t.tsNotes, state.notes.length === 0 ? t.tsNoNotes : state.notes.join(" | "))));
        }

        const EFFORTS = ["", "off", "minimal", "low", "medium", "high", "xhigh", "max"];

        function draftFromSeat(seat) {
            const rawCandidates = Array.isArray(seat.candidates) && seat.candidates.length > 0
                ? seat.candidates
                : [{ provider: seat.provider, model: seat.model, reasoning_effort: seat.reasoning_effort }];
            return {
                id: seat.id ?? "",
                description: seat.description ?? "",
                provider: seat.provider ?? "",
                candidates: rawCandidates.map((c) => ({
                    provider: c.provider ?? seat.provider ?? "",
                    model: c.model ?? "",
                    reasoning_effort: c.think === false ? "off" : (c.reasoning_effort ?? ""),
                })),
                tools: (seat.tools ?? []).join(", "),
                role: seat.role ?? "",
                template: seat.template ?? (".dsh/meta/seats/" + (seat.id ?? "") + "/SEAT.md"),
            };
        }

        function SeatEditor({ t, seat, busy, post, reload, isNew, onSaved }) {
            const [draftState, setDraftState] = react.useState(null);
            const draft = draftState ?? draftFromSeat(seat);
            const [fileState, setFileState] = react.useState(null);
            const [fileStatus, setFileStatus] = react.useState("");

            const update = (patch) => setDraftState({ ...draft, ...patch });
            const updateCandidate = (index, patch) => {
                const candidates = draft.candidates.map((c, i) => (i === index ? { ...c, ...patch } : c));
                setDraftState({ ...draft, candidates });
            };
            const addCandidate = () => update({ candidates: [...draft.candidates, { provider: draft.provider, model: "", reasoning_effort: "" }] });
            const removeCandidate = (index) => {
                if (draft.candidates.length <= 1) return;
                update({ candidates: draft.candidates.filter((_, i) => i !== index) });
            };

            const saveSeat = async () => {
                const payload = {
                    id: draft.id.trim(),
                    description: draft.description,
                    provider: draft.provider.trim(),
                    models: draft.candidates.map((c) => ({
                        provider: (c.provider || draft.provider).trim(),
                        model: c.model.trim(),
                        ...(c.reasoning_effort ? { reasoning_effort: c.reasoning_effort } : {}),
                    })),
                    tools: draft.tools.split(/[\s,，、]+/u).map((s) => s.trim()).filter(Boolean),
                    role: draft.role,
                };
                const res = await post({ seat: payload });
                if (res) {
                    setDraftState(null);
                    if (typeof onSaved === "function") onSaved();
                }
            };
            const removeSeat = async () => {
                if (typeof window !== "undefined" && typeof window.confirm === "function" && !window.confirm(t.seatDeleteConfirm)) return;
                await post({ removeSeat: seat.id });
            };
            const openPrompt = async () => {
                setFileStatus("");
                setFileState({ loading: true, path: draft.template, text: "", present: seat.present !== false });
                try {
                    const response = await fetch("/api/meta-tools/seat-file?id=" + encodeURIComponent(seat.id), { headers: { accept: "application/json" } });
                    const body = await response.json();
                    if (!response.ok || body.ok !== true) throw new Error(body?.error ?? ("HTTP " + response.status));
                    setFileState({ loading: false, path: body.path, text: body.text ?? "", present: body.present === true });
                    if (typeof document !== "undefined") {
                        const el = document.getElementById("dmt-seat-prompt-" + seat.id);
                        if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ behavior: "smooth", block: "nearest" });
                    }
                } catch (error) {
                    setFileState({ loading: false, path: draft.template, text: "", present: false, error: t.seatPromptLoadFailed + ": " + (error instanceof Error ? error.message : String(error)) });
                }
            };
            const savePrompt = async () => {
                if (!fileState) return;
                setFileStatus(t.saving);
                try {
                    const response = await fetch("/api/meta-tools/seat-file", {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify({ id: seat.id, text: fileState.text }),
                    });
                    const body = await response.json();
                    if (!response.ok || body.ok !== true) throw new Error(body?.error ?? ("HTTP " + response.status));
                    setFileState({ ...fileState, present: true, path: body.path ?? fileState.path });
                    setFileStatus(t.seatPromptSaved);
                    if (typeof reload === "function") await reload();
                } catch (error) {
                    setFileStatus(t.saveFailed + ": " + (error instanceof Error ? error.message : String(error)));
                }
            };

            const summary = (isNew ? t.newSeat : seat.id) + " — " + (seat.description || "") + " | " + (seat.candidates ?? []).map((c, i) => i + ": " + c.provider + "/" + c.model + (c.reasoning_effort ? " [" + c.reasoning_effort + "]" : "")).join("; ") + (seat.present === false ? " | " + t.seatMissing : "");
            return h("details", { className: "dmt-seat-edit", open: isNew ? true : undefined },
                h("summary", null, summary),
                h("div", { className: "dmt-seat-grid" },
                    h("div", { className: "dmt-seat-line" },
                        h("span", { className: "dmt-seat-id" }, draft.id),
                        h("input", { className: "dmt-input", style: { flex: "1 1 240px" }, placeholder: t.seatDescription, value: draft.description, onChange: (ev) => update({ description: ev.target.value }) }),
                        h("select", { className: "dmt-input", value: draft.role, onChange: (ev) => update({ role: ev.target.value }) },
                            h("option", { value: "" }, t.seatRoleNone),
                            h("option", { value: "leader" }, "leader"),
                            h("option", { value: "worker" }, "worker"),
                            h("option", { value: "expert" }, "expert"))),
                    h("div", { className: "dmt-label" }, h("span", null, t.seatCandidates)),
                    draft.candidates.map((c, index) => h("div", { className: "dmt-seat-candidate", key: index },
                        h("span", { className: "dmt-seat-candidate-index" }, t.seatCandidate + " " + index),
                        h("input", { className: "dmt-input", style: { flex: "0 0 130px" }, placeholder: t.seatProvider, value: c.provider, onChange: (ev) => updateCandidate(index, { provider: ev.target.value }) }),
                        h("input", { className: "dmt-input", style: { flex: "1 1 180px" }, placeholder: t.seatModel, value: c.model, onChange: (ev) => updateCandidate(index, { model: ev.target.value }) }),
                        h("select", { className: "dmt-input", value: c.reasoning_effort ?? "", onChange: (ev) => updateCandidate(index, { reasoning_effort: ev.target.value }) },
                            EFFORTS.map((eff) => h("option", { key: eff, value: eff }, eff === "" ? t.seatEffortNone : eff))),
                        h("button", { type: "button", className: "dmt-btn", disabled: draft.candidates.length <= 1, onClick: () => removeCandidate(index) }, t.seatRemoveCandidate))),
                    h("div", { className: "dmt-seat-line" },
                        h("button", { type: "button", className: "dmt-btn", onClick: addCandidate }, t.seatAddCandidate)),
                    h("div", { className: "dmt-seat-line" },
                        h("span", { className: "dmt-hint" }, t.seatTools),
                        h("input", { className: "dmt-input", style: { flex: "1 1 240px" }, value: draft.tools, onChange: (ev) => update({ tools: ev.target.value }) })),
                    h("div", { className: "dmt-seat-line" },
                        h("button", { type: "button", className: "dmt-btn", disabled: busy, onClick: () => void saveSeat() }, t.seatSave),
                        isNew ? null : h("button", { type: "button", className: "dmt-btn", disabled: busy, onClick: () => void openPrompt() }, t.seatPromptJump),
                        isNew ? null : h("button", { type: "button", className: "dmt-btn", disabled: busy, onClick: () => void removeSeat() }, t.seatDelete),
                        h("span", { className: "dmt-hint" }, draft.template)),
                    fileState === null ? null : h("div", { className: "dmt-seat-prompt", id: "dmt-seat-prompt-" + seat.id },
                        h("div", { className: "dmt-seat-line" },
                            h("span", { className: "dmt-seat-id" }, t.seatPromptPath + ": " + (fileState.path ?? draft.template)),
                            h("span", { className: "dmt-hint" }, fileState.present ? "" : t.seatPromptMissing)),
                        fileState.error ? h("div", { className: "dmt-error" }, fileState.error) : null,
                        fileState.loading
                            ? h("div", { className: "dmt-hint" }, t.loading)
                            : h("textarea", { className: "dmt-textarea", value: fileState.text, onChange: (ev) => setFileState({ ...fileState, text: ev.target.value }) }),
                        h("div", { className: "dmt-seat-line" },
                            h("button", { type: "button", className: "dmt-btn", disabled: fileState.loading || busy, onClick: () => void savePrompt() }, t.seatPromptSave),
                            h("span", { className: "dmt-hint" }, fileStatus)))));
        }

        function Panel() {
            const t = STR[pickLocale()];
            const { state, error, busy, status, reload, post } = useSettings();
            const themes = state?.themes ?? {};
            const active = state?.presetTheme ?? "";
            const names = Object.keys(themes);
            const [newName, setNewName] = react.useState("");
            const [newTypes, setNewTypes] = react.useState("");
            const [newSeatId, setNewSeatId] = react.useState("");
            const [creatingSeat, setCreatingSeat] = react.useState(false);

const subOn = state?.bootstrapSubagents === true;
            const subPromptOn = state?.subagentPrompt !== false;
            // File-name field: type-ahead autosave (700 ms idle) + Enter/blur save, with a
            // visible state so the column never looks "saved" when it is not.
            const [fileDraft, setFileDraft] = react.useState(null);
            const [fileSave, setFileSave] = react.useState("");
            react.useEffect(() => {
                if (fileDraft === null) return;
                const value = fileDraft.trim();
                const current = state?.subagentPromptFile ?? "";
                if (value === "" || value === current) return;
                const id = setTimeout(() => {
                    setFileSave(t.saving);
                    void post({ subagentPromptFile: value }).then(() => setFileSave(t.saved)).catch(() => setFileSave(t.saveFailed));
                }, 700);
                return () => clearTimeout(id);
            }, [fileDraft, state?.subagentPromptFile, t, post]);
            const addTheme = () => {
                const name = newName.trim();
                const types = newTypes.split(/[,，、]/u).map((v) => v.trim()).filter(Boolean);
                if (name === "" || types.length === 0) return;
                void post({ themes: { ...themes, [name]: { taskTypes: types } } });
                setNewName("");
                setNewTypes("");
            };
            const removeTheme = (name) => {
                const next = { ...themes };
                delete next[name];
                void post({ themes: next });
            };

            const inputStyle = { flex: "0 0 110px" };
            const typesStyle = { flex: "1 1 160px" };

            return h(
                "div",
                { className: "dmt-card" },
                h(KnobsInline, { t }),
                h(ToolSearchInline),
                h(
                    "div",
                    { className: "dmt-head" },
                    h("div", { className: "dmt-head-text" },
                        h("div", { className: "dmt-title" }, t.title),
                        h("div", { className: "dmt-sub" }, t.subtitle),
                    ),
                    h("button", { type: "button", className: "dmt-btn", onClick: reload }, t.refresh),
                ),

                h("div", { className: "dmt-section-title" }, t.subagentPromptTitle),
                h("div", { className: "dmt-row" },
                    h("div", { className: "dmt-label" },
                        h("span", { className: "dmt-hint" }, t.subagentPromptHint)),
                    h("div", { className: "dmt-form" },
                        h("input", {
                            className: "dmt-input",
                            style: { flex: "0 0 180px" },
                            value: fileDraft ?? state?.subagentPromptFile ?? "SUBAGENTS.md",
                            placeholder: "SUBAGENTS.md",
                            title: t.subagentFileHint,
                            onChange: (e) => { setFileDraft(e.target.value); setFileSave(""); },
                            onBlur: (e) => {
                                const value = e.target.value.trim();
                                if (value !== "" && value !== (state?.subagentPromptFile ?? "")) {
                                    setFileSave(t.saving);
                                    void post({ subagentPromptFile: value }).then(() => setFileSave(t.saved)).catch(() => setFileSave(t.saveFailed));
                                }
                            },
                            onKeyDown: (e) => { if (e.key === "Enter") { e.currentTarget.blur(); } },
                        }),
                        h("button", {
                            type: "button",
                            className: "dmt-toggle",
                            "data-on": subPromptOn,
                            disabled: busy || state === undefined,
                            onClick: () => void post({ subagentPrompt: !subPromptOn }),
                        }, subPromptOn ? t.on : t.off)),
                    h("span", { className: "dmt-hint" }, (!subPromptOn ? t.subagentInjectOff : (state?.subagentPromptPresent === true ? t.subagentFilePresent : t.subagentFileMissing)) + (fileSave ? " · " + fileSave : ""))),

                h("div", { className: "dmt-section-title" }, t.seatsTitle),
                h("div", { className: "dmt-hint" }, t.seatsHint),
                (state?.seats?.length ?? 0) === 0
                    ? h("div", { className: "dmt-hint" }, t.noSeats)
                    : h("div", { className: "dmt-seats" },
                        state.seats.map((seat) => h(SeatEditor, { t, seat, busy, post, reload, key: seat.id }))),
                h("div", { className: "dmt-seat-line" },
                    h("input", { className: "dmt-input", style: { flex: "0 0 200px" }, placeholder: t.newSeatId, value: newSeatId, onChange: (ev) => { setNewSeatId(ev.target.value); setCreatingSeat(false); } }),
                    h("button", { type: "button", className: "dmt-btn", disabled: !/^[a-z][a-z0-9-]{0,31}$/.test(newSeatId), onClick: () => setCreatingSeat(true) }, t.newSeat)),
                creatingSeat && /^[a-z][a-z0-9-]{0,31}$/.test(newSeatId)
                    ? h(SeatEditor, {
                        t, busy, post, reload, isNew: true,
                        key: "new-" + newSeatId,
                        seat: { id: newSeatId, description: "", provider: "", candidates: [{ provider: "", model: "", reasoning_effort: "" }], tools: [], role: "", present: false, template: ".dsh/meta/seats/" + newSeatId + "/SEAT.md" },
                        onSaved: () => { setCreatingSeat(false); setNewSeatId(""); },
                    })
                    : null,

                h("div", { className: "dmt-label" },
                    h("span", { className: "dmt-section-title" }, t.themesTitle),
                    h("span", { className: "dmt-hint" }, t.themesHint)),

                names.length === 0
                    ? h("div", { className: "dmt-hint" }, t.noThemes)
                    : h("ul", { className: "dmt-themes" },
                        names.map((name) => h("li", { className: "dmt-theme", key: name, "data-active": name === active },
                            h("span", { className: "dmt-theme-name" }, name),
                            h("span", { className: "dmt-theme-types" }, (themes[name]?.taskTypes ?? []).join("、") || "-"),
                            name === active
                                ? h("span", { className: "dmt-badge" }, t.active)
                                : h("button", { type: "button", className: "dmt-btn", disabled: busy, onClick: () => void post({ theme: name }) }, t.enable),
                            h("button", {
                                type: "button",
                                className: "dmt-btn",
                                disabled: busy || name === active,
                                title: name === active ? t.activeUndeletable : t.remove,
                                onClick: () => removeTheme(name),
                            }, t.remove),
                        ))),

                h("div", { className: "dmt-form" },
                    h("input", { className: "dmt-input", style: inputStyle, value: newName, placeholder: t.newName, onChange: (e) => setNewName(e.target.value) }),
                    h("input", { className: "dmt-input", style: typesStyle, value: newTypes, placeholder: t.newTypes, onChange: (e) => setNewTypes(e.target.value) }),
                    h("button", { type: "button", className: "dmt-btn", disabled: busy, onClick: addTheme }, t.addTheme)),

                h("div", { className: "dmt-footer" },
                    h("span", null, state === undefined
                        ? t.loading
                        : `${t.currentTheme}: ${active || t.none} · ${t.dshExists}: ${state.hasDsh ? t.hasDshYes : t.hasDshNo} · ${t.storage}: ${state.storage ?? ".dsh/meta/config.json"}`),
                    h("span", null, status)),

                error !== undefined ? h("div", { className: "dmt-error" }, `${t.loadFailed} / ${t.saveFailed}: ${error}`) : null,
            );
        }

        function apply(ctx) {
            ctx.effect(installStyles, "dsh-meta-tools: styles");
            const label = STR[pickLocale()].section;
            ctx.slots.inject("settings.section", () =>
                ctx.slots.register({ name: "settings.section", id: "dsh-meta-tools", order: 630, label }, () => h(Panel)),
            );
        }

        exports.apply = apply;
        exports.inject = ["slots"];
        exports.name = "dsh-meta-tools/client";
        return module.exports;
    },
});
