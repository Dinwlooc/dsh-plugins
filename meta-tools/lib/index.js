/**
 * dsh-meta-tools — meta-layer library tools for DeepSeek Harness (v3).
 *
 * v3 (Owner rulings 2026-10-27):
 *   - NO model registry: .dsh/meta/registry.json is retired; the project meta
 *     folder carries a TASK-TYPE registry only (.dsh/meta/tasktypes.json).
 *   - Models self-register/remove task types via `meta_tasktype` (tombstoned
 *     types keep their folders but are not routed; harness presets untouched).
 *   - meta_file (custom read/write/delete/search) is REMOVED — native tools are
 *     better.
 *   - `meta_route` phase 2 returns PATHS ONLY (never inline bodies).
 *   - Provisioning happens in the meta_route inventory call (session root by
 *     construction) — the agent/created + turn/end hooks are gone.
 *
 * Still installed: one system-prompt section pointing to meta_route, the
 * session→model projection (lib/model-map.js), and meta_theme.
 *
 * v4 (Owner 2026-10-29) — settings surface: meta-tools configuration is its own
 * Settings section (`settings.section`) instead of a card under General.
 *
 * v5 (Owner 2026-11-13): the signing tool is removed entirely (no tool, no
 * config key, no revlog writer).
 * v6 (Owner 2026-11-14, removed 2026-11-30): no reasoning tool, and no outbound
 * reasoning rewriting either — the provider owns thinking replay. See README.
 */
import { Buffer } from "node:buffer";
import Schema from "@deepseek-ai/schemastery";
import {
    libRoot, metaSettingsState, modelLibraryPath, normalizeAliases, normalizeConfig, resolveModelIdentity, resolveRootCfg, setBootstrapSubagents,
    setPresetTheme, setSubagentPrompt, setSubagentPromptFile, setThemes, workspaceScopedCfg,
} from "./library.js";
import { modelMapProjection, modelOfSession } from "./model-map.js";
import { dirFor, installBootstrap } from "./bootstrap.js";
import { createMetaRouteTool } from "./route.js";
import { createMetaConfigTool } from "./config-tool.js";
import { createMetaSeatTool } from "./seat-tool.js";
import { createCustomToolTool } from "./tool-lib.js";
import { createMetaKbTool } from "./kb.js";
import { createMetaAttentionTool } from "./attention.js";
import { join } from "node:path";
import { installSeatPresets, lastSeatPresetReport } from "./seat-presets.js";
import { ensureLayer } from "./memory.js";
import { readFileSync } from "node:fs";
import { deleteSeat, readSeatFile, saveSeat, writeSeatPrompt } from "./seats.js";
import { createSkillGate, installSkillVisibility } from "./skill-visibility.js";

export const name = "dsh-meta-tools";
// sessionProjections is REQUIRED — the model map is the plugin's spine; without
// the service the plugin stays inactive. webServer serves the theme card.
export const inject = ["tools", "systemPrompt", "sessionProjections", "webServer"];

// Settings channel for the independent "Meta-tools" settings column: themes,
// active theme and the per-project sign switch (Owner 2026-10-29).
const SETTINGS_ROUTE = "/api/meta-tools/config";

/** Same-origin guard (verified host plugin pattern). */
function assertTrustedRequest(req) {
    const origin = req.headers.origin;
    if (typeof origin !== "string" || origin === "" || origin === "null") return;
    const host = req.headers.host;
    if (typeof host !== "string" || host === "") throw new Error("cross-origin requests are not allowed");
    let parsed;
    try {
        parsed = new URL(origin);
    } catch {
        throw new Error("cross-origin requests are not allowed");
    }
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.host !== host) {
        throw new Error("cross-origin requests are not allowed");
    }
}

function sendJson(res, status, value) {
    const body = JSON.stringify(value);
    res.writeHead(status, {
        "content-type": "application/json; charset=utf-8",
        "content-length": Buffer.byteLength(body),
        "cache-control": "no-store",
    });
    res.end(body);
}

// Real schemastery schema (loader applies `~standard.validate`). Volatile fields
// are the Settings-UI rows; the rest are patch-config editable (reinstall to change).
export const Config = Schema.object({
    enabled: Schema.boolean().default(true),
    scaffold: Schema.string().default("fill"),
    routeMaxFiles: Schema.natural().default(40), // route listing cap — deliberately NOT model-editable
    // v3.1 (Owner ask 2026-10-31): the zero-arg inventory also lists every type's
    // must-read paths, so a cold start usually needs ONE meta_route call.
    inventoryPlan: Schema.boolean().default(false),
    // v3.2 (Owner 2026-10-31): .dsh/public/meta/*.md are must-read for EVERY task
    // type, so they are injected into the system prompt per agent instead of being
    // re-read. bootstrapMaxChars caps the injected text (0 = no cap).
    bootstrap: Schema.boolean().default(true),
    bootstrapMaxChars: Schema.natural().default(64000),
    // v3.3: delegated children re-pay the same bootstrap prefix; default OFF for subagents.
    bootstrapSubagents: Schema.boolean().default(false),
    // Experimental cold-start channel: "system" keeps the section at the end of the system prompt;
    // "context" injects it as runtime context, before or after the deferred tool catalog.
    bootstrapChannel: Schema.string().default("system"),
    bootstrapContextPlacement: Schema.string().default("before"),
    // v4 (Owner 2026-11-04): CHILD-ONLY prompt file `.dsh/meta/SUBAGENTS.md` (the name
    // is config); a child receives it INSTEAD of the parent prefix. Project file wins.
    subagentPrompt: Schema.boolean().default(true),
    // v4: the FILE NAME is Owner config, editable in the Meta-tools settings column.
    subagentPromptFile: Schema.string().default("SUBAGENTS.md"),
    // custom_tool (v7): auto docs for .dsh/custom_tools. A page longer than
    // custToolOutlineChars comes back as an outline so it is not dumped whole.
    custToolOutlineChars: Schema.natural().default(4000),
    custToolTimeoutMs: Schema.natural().default(120000),
    custToolBackgroundAfterMs: Schema.natural().default(1000),
    custToolPython: Schema.string().default("python"),
    // Folder names of the cross-type area (Owner: 公共区). Anything else that is
    // not a registered task type is reported as unclassified, never silently accepted.
    custToolSharedDirs: Schema.string().default("shared"),
    // Session-frozen tools:sdk declaration pin: unlocks refresh the deferred catalog only.
    freezeSdk: Schema.boolean().default(false),
    // Experimental incremental deferred-catalog delivery: unlocks emit delta notices on an independent channel.
    incrementalCatalog: Schema.boolean().default(false),
    catalogNoticeChannel: Schema.string().default("context"),
    presetTheme: Schema.string().volatile(),
    // Group → tool-name patterns, injected after a successful `skill` call (see lib/skill-visibility.js).
    skillVisibility: Schema.dict(Schema.array(Schema.string())).default({}),
    themes: Schema.dict(Schema.object({ taskTypes: Schema.array(Schema.string()) })).volatile(),
    // v1.0.0: subagent transport provider used by meta_seat dispatch (multi-agent collaboration dispatch, no preset mode).
    seatProvider: Schema.string().default("spawn"),
    // Comma-separated LLM providers dispatched via ctx.agents.create/resume; empty disables direct dispatch.
    seatDirectProviders: Schema.string().default("antigravity-native"),
    // Business skill root for seat skill presets; relative paths resolve under `.dsh`.
    seatSkillsDir: Schema.string().default("business-skills"),
});

const ROUTE_SECTION = {
    name: "dsh-meta-tools:route-pointer",
    order: 3150, // after MCP_SERVERS, before TOOLS_SDK — library guidance sits with tool guidance
    // Only "what to do first". Project routing declarations live in meta_config,
    // seat browsing/dispatch/customization in meta_seat (read their descriptions at call time).
    text: [
        "## Meta library (this workspace)",
        "`.dsh/` holds this workspace's per-model prompt and knowledge library. At the start of a task, call `meta_route` with no arguments for the task types, then once more with your type for the must-read paths and open them with the native read tool. Papers are not preloaded — find them with grep or godot-files find. The workspace's reusable scripts (`.dsh/custom_tools`) are reachable through `custom_tool` by task type; do not open their sources to find out what they do. Every other mechanism is described by its own tool. Declare project routing form through `meta_config` (taskType | alias | theme). Browse, customize and dispatch seats through `meta_seat`; a seat dispatch starts at candidate 0 unless you pass `candidate` to roll to a fallback model.",
    ].join("\n"),
};

export function apply(ctx, rawConfig) {
    const cfg = normalizeConfig(rawConfig);
    if (cfg.enabled === false) return;
    // Skill-gated tool face (Owner 2026-12-08): a packaged group stays registered and
    // callable from run_code but leaves every discovery surface until its skill loads.
    const skillGate = createSkillGate(cfg);
    ctx.effect(() => installSkillVisibility(ctx, skillGate), "dsh-meta-tools: skill visibility");
    ctx.sessionProjections.register(modelMapProjection);
    // System-prompt pointer (own effect so a missing service cannot take the tools down).
    ctx.effect(() => ctx.systemPrompt.section(ROUTE_SECTION), "dsh-meta-tools: route section");

    // v3.2: the type-independent must-read set (public/meta bodies) is injected
    // per agent, so the model does not have to read it.
    installBootstrap(ctx, cfg);

    // Tool disclosure (vendored dsh-tool-search 0.1.8, see lib/tool-search.js):
    // the catalog manifest is frozen per agent scope, so one session pays the
    // runtime-context snapshot once and never again. Loaded lazily: a host that
    // cannot resolve the peer packages must not take the whole plugin down.
    ctx.effect(() => {
        import("./tool-search.js")
            .then(({ installToolSearch }) => installToolSearch(ctx, undefined, skillGate, cfg))
            .catch((error) => {
                try { ctx.logger?.warn?.("dsh-meta-tools: tool-search unavailable: " + (error?.message ?? error)); } catch { /* best-effort */ }
            });
        return () => {};
    }, "dsh-meta-tools: tool-search");

    // Model-facing tools (v3: no read ledger, no hooks, no registration).
    ctx.effect(() => ctx.tools.register(createMetaRouteTool(ctx, cfg)), "dsh-meta-tools: meta_route");
    overlayStored('meta-tools', SETTINGS_FIELDS, cfg);
    ctx.effect(() => ctx.webServer.register({
        kind: 'exact',
        auth: 'required',
        path: '/api/meta-tools/knobs',
        handler: (req, res) => handleSettings('meta-tools', SETTINGS_FIELDS, cfg, req, res),
    }), 'dsh-meta-tools: knobs');

ctx.effect(() => ctx.tools.register(createMetaConfigTool(ctx, cfg)), "dsh-meta-tools: meta_config");
    ctx.effect(() => ctx.tools.register(createMetaSeatTool(ctx, cfg)), "dsh-meta-tools: meta_seat");
    ctx.effect(() => ctx.tools.register(createCustomToolTool(ctx, cfg)), "dsh-meta-tools: custom_tool");
    ctx.effect(() => ctx.tools.register(createMetaKbTool(ctx, cfg)), "dsh-meta-tools: meta_kb");
    ctx.effect(() => ctx.tools.register(createMetaAttentionTool(ctx, cfg)), "dsh-meta-tools: meta_attention");

    // Seat tool faces (Owner 2026-12-03): one Agent preset per seat whose
    // seat.json declares `tools`, so the declared face is structural instead of
    // a dispatch-side promise. Feature-detected: a host without `agentPresets`
    // keeps every other feature. Affects NEW child agents only.
    ctx.effect(() => {
        const ensure = (dir) => {
            try {
                if (typeof dir === "string" && dir !== "") {
                    installSeatPresets(ctx, join(dir, ".dsh"), { seatSkillsDir: cfg.seatSkillsDir })
                        .catch((error) => { try { ctx.logger?.warn?.("dsh-meta-tools: seat presets unavailable: " + (error?.message ?? error)); } catch { /* best-effort */ } });
                }
            } catch (error) {
                try { ctx.logger?.warn?.("dsh-meta-tools: seat presets unavailable: " + (error?.message ?? error)); } catch { /* best-effort */ }
            }
        };
        let off;
        try {
            off = ctx.on?.("agent/created", ({ agent }) => ensure(dirFor(ctx, agent?.session)));
        } catch { off = undefined; }
        // Boot attempt: the plugin cwd is the workspace only when the host was started there.
        ensure(workspaceScopedCfg(cfg).root ?? process.cwd());
        return () => { try { off?.(); } catch { /* best-effort */ } };
    }, "dsh-meta-tools: seat presets");

    // Attention statistics layer (Owner ruling 2026-12-05): every model library
    // owns a merge point for its attention-lapse events. It is a required
    // meta-layer part of an integrated meta-tools deployment; the plugin only
    // guarantees the file exists (cold start never reads it, maintenance happens
    // at close-out through bin/attention.mjs).
    const aliasesOf = (dir) => {
        try {
            const raw = JSON.parse(readFileSync(join(dir, ".dsh", "meta", "config.json"), "utf8"));
            return normalizeAliases(raw?.modelAliases);
        } catch { return {}; }
    };
    ctx.effect(() => {
        const ensureMemory = (dir, agent) => {
            try {
                const model = modelOfSession(ctx, agent?.session);
                if (typeof model !== "string" || model === "") return;
                const identity = resolveModelIdentity(aliasesOf(dir), model).identity;
                const modelDir = modelLibraryPath(join(dir, ".dsh"), identity);
                ensureLayer(modelDir, identity);
            } catch (error) {
                try { ctx.logger?.warn?.("dsh-meta-tools: attention layer unavailable: " + (error?.message ?? error)); } catch { /* best-effort */ }
            }
        };
        let off;
        try { off = ctx.on?.("agent/created", ({ agent }) => ensureMemory(dirFor(ctx, agent?.session), agent)); } catch { off = undefined; }
        return () => { try { off?.(); } catch { /* best-effort */ } };
    }, "dsh-meta-tools: attention layer");


    // Settings UI channel: the client settings column polls this route (verified host plugin pattern).
    ctx.effect(() => {
        const disposeRoute = ctx.webServer.register({
            kind: "exact",
            auth: "required",
            path: SETTINGS_ROUTE,
            handler: async (req, res) => {
                try {
                    assertTrustedRequest(req);
                    if (req.method === "GET") {
                        sendJson(res, 200, { ...(await metaSettingsState(cfg)), seatPresets: lastSeatPresetReport() });
                        return;
                    }
                    if (req.method === "POST") {
                        const chunks = [];
                        for await (const chunk of req) chunks.push(chunk);
                        let body = {};
                        try {
                            body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
                        } catch {
                            sendJson(res, 400, { error: "invalid JSON body" });
                            return;
                        }
                        if (body.bootstrapSubagents !== undefined) {
                            sendJson(res, 200, await setBootstrapSubagents(cfg, body.bootstrapSubagents));
                            return;
                        }
                        if (body.subagentPromptFile !== undefined) {
                            sendJson(res, 200, await setSubagentPromptFile(cfg, body.subagentPromptFile));
                            return;
                        }
                        if (body.subagentPrompt !== undefined) {
                            sendJson(res, 200, await setSubagentPrompt(cfg, body.subagentPrompt));
                            return;
                        }
                        if (body.seat !== undefined) {
                            if (body.seat === null || typeof body.seat !== "object" || Array.isArray(body.seat)) {
                                sendJson(res, 400, { error: "seat must be an object" });
                                return;
                            }
                            const base = libRoot(workspaceScopedCfg(cfg));
                            const seat = saveSeat(base, body.seat.id, body.seat);
                            try { await installSeatPresets(ctx, base); } catch { /* report below */ }
                            sendJson(res, 200, { ...(await metaSettingsState(cfg)), seatPresets: lastSeatPresetReport(), seat });
                            return;
                        }
                        if (body.removeSeat !== undefined) {
                            const base = libRoot(workspaceScopedCfg(cfg));
                            const removed = deleteSeat(base, body.removeSeat);
                            try { await installSeatPresets(ctx, base); } catch { /* report below */ }
                            sendJson(res, 200, { ...(await metaSettingsState(cfg)), seatPresets: lastSeatPresetReport(), removed });
                            return;
                        }
                        if (body.seatPrompt !== undefined) {
                            const base = libRoot(workspaceScopedCfg(cfg));
                            const saved = writeSeatPrompt(base, body.seatPrompt.id, body.seatPrompt.text);
                            sendJson(res, 200, { ...(await metaSettingsState(cfg)), seatPresets: lastSeatPresetReport(), seatPrompt: saved });
                            return;
                        }
                        if (body.themes !== undefined) {
                            sendJson(res, 200, await setThemes(cfg, body.themes));
                            return;
                        }
                        sendJson(res, 200, await setPresetTheme(cfg, body.theme));
                        return;
                    }
                    sendJson(res, 405, { error: "method not allowed" });
                } catch (error) {
                    sendJson(res, 400, { error: error instanceof Error ? error.message : String(error) });
                }
            },
        });
        return disposeRoute;
    }, "dsh-meta-tools: settings route");

    // Seat prompt file channel: open/save the prompt file behind a seat row.
    ctx.effect(() => ctx.webServer.register({
        kind: "exact",
        auth: "required",
        path: "/api/meta-tools/seat-file",
        handler: async (req, res) => {
            try {
                assertTrustedRequest(req);
                const url = new URL(req.url ?? "", "http://localhost");
                const base = libRoot(workspaceScopedCfg(cfg));
                if (req.method === "GET") {
                    const file = readSeatFile(base, url.searchParams.get("id") ?? "");
                    if (file === null) { sendJson(res, 404, { ok: false, error: "seat not found" }); return; }
                    sendJson(res, 200, { ok: true, ...file });
                    return;
                }
                if (req.method === "POST") {
                    const chunks = [];
                    for await (const chunk of req) chunks.push(chunk);
                    let body = {};
                    try { body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch {
                        sendJson(res, 400, { ok: false, error: "invalid JSON body" });
                        return;
                    }
                    if (typeof body.id !== "string" || typeof body.text !== "string") {
                        sendJson(res, 400, { ok: false, error: "id and text are required" });
                        return;
                    }
                    const saved = writeSeatPrompt(base, body.id, body.text);
                    sendJson(res, 200, { ok: true, ...saved });
                    return;
                }
                sendJson(res, 405, { ok: false, error: "method not allowed" });
            } catch (error) {
                sendJson(res, 400, { ok: false, error: error instanceof Error ? error.message : String(error) });
            }
        },
    }), "dsh-meta-tools: seat file route");
}

// resolveRootCfg is re-exported for tests; keep the import used.
export { resolveRootCfg };

import { overlayStored, handleSettings } from '../settings.js';

/** Settings surface for the Web UI (persisted at ~/.dsh/meta-tools/config.json). */
export const SETTINGS_FIELDS = Object.freeze([
    { key: 'enabled', type: 'boolean', label: '总开关', hint: '关：插件整体不加载——路由、custom_tool、kb 等工具与提示词注入都不注册；改动需重载或重启会话后生效，运行中关闭不会立即注销已注册工具。' },
    { key: 'inventoryPlan', type: 'boolean', label: '清单计划（默认关）', hint: '关：零参 meta_route 只给目录级清单，必须再传 taskType；开：零参一并返回各类型必读路径计划，内容会明显变大。' },
    { key: 'bootstrap', type: 'boolean', label: '启动注入', hint: '会话创建时注入 public/meta 正文。' },
    { key: 'bootstrapMaxChars', type: 'number', min: 0, max: 500000, label: '注入上限字符' },
    { key: 'bootstrapSubagents', type: 'boolean', label: '子代理也注入', hint: '无子代理专用前言时，保留旧行为：子代理也收父会话的 public/meta 正文。' },
    { key: 'bootstrapChannel', type: 'enum', options: [{ value: 'system', label: '系统提示末尾（默认）' }, { value: 'context', label: '运行时上下文（实验）' }], label: '冷启动注入通道', hint: 'system=冷启动必读正文作为系统提示最后一段注入；context=改为运行时上下文注入，位置由下一项决定。对新会话生效。' },
    { key: 'bootstrapContextPlacement', type: 'enum', options: [{ value: 'before', label: '延迟工具面前（默认）' }, { value: 'after', label: '延迟工具面后' }], label: '实验通道注入位置', hint: '仅 context 通道生效：相对延迟工具目录（runtime-context 中的 tool-search:catalog）放在它之前（默认）或之后。' },
    { key: 'routeMaxFiles', type: 'number', min: 1, max: 500, label: '路由列文件上限' },
    { key: 'scaffold', type: 'enum', options: [{ value: 'fill', label: '仅补缺失目录' }, { value: 'off', label: '不预填' }], label: '目录预填', hint: '只补缺失目录，不动已有文件。' },
    { key: 'root', type: 'string', clearOnEmpty: true, label: '库根目录', hint: '留空=跟随会话工作目录；填错会整体指向别处。' },
    { key: 'custToolOutlineChars', type: 'number', min: 500, max: 200000, label: '工具文档大纲阈值', hint: '超过这个字符数的文档页改回大纲（只给标题与一行摘要）。' },
    { key: 'custToolTimeoutMs', type: 'number', min: 1000, max: 600000, label: '工具执行超时(ms)' },
    { key: 'custToolBackgroundAfterMs', type: 'number', min: 0, max: 600000, label: '工具自动转后台阈值(ms)', hint: 'custom_tool op=run 阻塞执行超过该毫秒数自动转入宿主后台任务（默认 1000，最小 0 表示立即转后台）；需重新加载或调整即时生效。' },
    { key: 'custToolPython', type: 'string', label: 'python 解释器', hint: 'run 执行 .py 工具时用的可执行名。' },
    { key: 'custToolSharedDirs', type: 'string', label: '工具库公共区目录名', hint: '跨类型工具的目录名（逗号分隔）；顶层既不是注册任务类型也不是公共区的，会在列表里标为未归类。' },
    { key: 'freezeSdk', type: 'boolean', label: '冻结 SDK 声明段', hint: '开：会话首次装配后 tools:sdk 声明文本永久冻结，技能解锁只刷新 deferred 清单、不重渲染 SDK 段；搜索与 tool_describe 不受影响。' },
    { key: 'incrementalCatalog', type: 'boolean', label: '延迟工具增量注入（实验）', hint: '开：延迟工具目录不写入 runtime-context；基线清单、后续解锁增量与压缩后的重建清单都走独立注入通道，逐行列出精确工具名；注入位于 time-context 之前，避免外部快照重建重复携带目录。' },
    { key: 'catalogNoticeChannel', type: 'enum', options: [{ value: 'context', label: '上下文注入（developer）' }, { value: 'user', label: '用户消息（user）' }], label: '增量通知通道', hint: '仅增量注入实验模式生效：context=developer/message 注入行；user=user/message 追加。两者在 agent/request 边界写入，早于 time-context 与系统提示，不改写系统提示。' },
    { key: 'seatProvider', type: 'string', label: '席位调遣传输', hint: 'meta_seat dispatch 调用的 subagents.startActivation provider 名，默认 spawn。' },
    { key: 'seatDirectProviders', type: 'string', label: '席位直连提供方', hint: '逗号分隔的 LLM provider 名；命中时 meta_seat dispatch 使用 ctx.agents.create/resume + followup 直连（人类消息来源），默认 antigravity-native；留空关闭直连。' },
    { key: 'seatSkillsDir', type: 'string', label: '席位业务技能目录', hint: '相对 .dsh 的目录名，或绝对路径；席位声明 skills 时只从该目录的隔离技能提供者读取。' },
]);
