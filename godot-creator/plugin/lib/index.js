/**
 * Godot Creator UI — host half.
 *
 * Serves the Godot AI integration snapshot that the client half renders in the
 * session-header status chip and the Settings diagnostics card.
 *
 * Version policy — deliberately decoupled from any specific Godot AI or addon version:
 *   - No pinned version, no expected tool count or catalog hash, no compatibility gate.
 *   - The endpoint is DISCOVERED from the addon's built-in DSH configuration
 *     (`$DSH_HOME/cordis.patch.yml` or a profile patch: the `mcp-godot-ai` entry's
 *     `--port` argument) instead of being assumed. Explicit plugin config still wins.
 *   - The two data sources are independent: a missing `/godot-ai/status` only means
 *     "backend identity unknown", never "offline", because the MCP probe still runs.
 *   - The MCP session is negotiated: this client proposes a protocol revision and then
 *     adopts whatever the server returns, including in the follow-up header.
 *   - Transport auth is DISCOVERED, not assumed: Godot AI 4.3.0 publishes a per-port
 *     capability (`http-<port>.json` in the platform capability directory) and rejects
 *     unauthenticated HTTP with 401 TRANSPORT_AUTH_REQUIRED. When that file exists the
 *     Bearer header is sent; when it does not (servers before 4.3.0) the request goes
 *     out unauthenticated. A rotated capability is re-read once on a 401.
 *   - Every remote field is read defensively; an addon that renames or drops one shows
 *     a blank, not a crash or a false "offline".
 *
 * Besides the status route, the package registers one model-facing tool:
 * `godot-files` (see `godot-files.js`). The former `usage_report` was retired:
 * budget accounting belongs to budget-watch (`budget_register`/`budget_status`) and
 * wall-clock timing to DSH's time-context plugin, so a third self-overhead view only
 * duplicated them at prompt cost.
 *
 * Zero runtime dependencies on purpose: the package is linked into a DSH profile by
 * absolute path, so Node resolves imports from this directory (not from the profile's
 * node_modules). Everything here uses node builtins plus global fetch.
 */
import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { cpSync, existsSync, readFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createConnection } from "node:net";
import { createGodotFilesTool } from "./godot-files.js";
import { createGodotLaunchTool, createGodotTroubleshootTool, LAUNCH_DEFAULTS, EDITOR_DEFAULTS, TOOL_SURFACE_DEFAULTS } from "./godot-ops.js";
import { createAutotest } from "./autotest.js";
import { overlayStored, handleSettings } from "./settings.js";
import { releaseOrphanGodotAiProcesses } from "./process-release.js";

export const name = "godot-creator-ui";
// `tools` is a base-layer service: present in every profile.
export const inject = ["webServer", "tools"];

const STATUS_PATH = "/api/godot-creator/status";
const CONFIG_PATH = "/api/godot-creator/config";
const PROCESS_RELEASE_PATH = "/api/godot-creator/processes/release";
const PRESET_ID = "godot-creator";
/** Package identity doubles as the settings directory name under $DSH_HOME. */
const PLUGIN_ID = "godot-creator-ui";
/** Web-settings knobs; the stored file is overlaid onto the live config at boot and on save. */
const SETTINGS_FIELDS = Object.freeze([
    {
        key: "autotest",
        type: "boolean",
        label: "自动检测",
        hint: "关掉后不再自动检查改过的脚本；godot_check 仍可手动调用。",
    },
    {
        key: "godotFilesFindLimit",
        type: "number",
        label: "文件清单上限",
        hint: "godot-files 的 find/class 单次默认列出多少行；真实总数仍会报出。",
    },
    {
        key: "godotFilesMembersLimit",
        type: "number",
        label: "文档成员上限",
        hint: "godot-files 的 doc 单次列出多少成员。",
    },
    {
        key: "godotExe",
        type: "string",
        label: "Godot 可执行文件",
        hint: "留空则按 环境变量 → 工作区 .dsh/godot/config.json → 文件系统扫描最新版本 解析。",
    },
    {
        key: "godotScanRoots",
        type: "string",
        label: "Godot 扫描根目录",
        hint: "用分号分隔的目录列表；留空则扫描工程上级目录与常用下载目录。",
    },
    {
        key: "noticeChannel",
        type: "enum",
        label: "提醒通道",
        hint: "context=上下文注入行（developer）；user=用户消息。两者都追加在历史末尾、不破坏前缀缓存；system 不开放。",
        options: [
            { value: "context", label: "上下文注入（developer）" },
            { value: "user", label: "用户消息（user）" },
        ],
    },
]);
/** Client-proposed revision. The server answers with the revision it will use. */
const PROPOSED_MCP_PROTOCOL = "2025-06-18";

const DEFAULTS = Object.freeze({
    host: "127.0.0.1",
    // undefined means "discover from the DSH configuration, then fall back to 8000".
    port: undefined,
    fallbackPort: 8000,
    statusPath: "/godot-ai/status",
    mcpPath: "/mcp",
    sessionTool: "session_manage",
    serverName: "godot-ai",
    dshHome: undefined,
    // undefined = platform default (see defaultCapabilityDir); "" disables capability lookup.
    capabilityDir: undefined,
    discoverTtlMs: 60000,
    capabilityTtlMs: 60000,
    // How long to stop probing after the server reports MCP_SESSION_LIMIT_REACHED.
    sessionLimitBackoffMs: 60000,
    leaseCapacity: 32,
    cacheTtlMs: 1500,
    timeoutMs: 5000,
    // godot-files seams: engine binary, cache layout and output ceilings. All of them
    // are patch-config keys and (for the two limits) Web Settings rows — no value here
    // is a ceiling a caller cannot move.
    godotExe: undefined,
    godotExeConsole: undefined,
    godotScanRoots: undefined,
    uvCacheDirs: undefined,
    launchVerifyMs: LAUNCH_DEFAULTS.launchVerifyMs,
    editorStartupGraceMs: EDITOR_DEFAULTS.editorStartupGraceMs,
    toolSurfaceConfigureTimeoutMs: TOOL_SURFACE_DEFAULTS.toolSurfaceConfigureTimeoutMs,
    godotFilesDocDir: ".godot/godot-files/docs",
    godotFilesClassCache: ".godot/global_script_class_cache.cfg",
    godotFilesFindLimit: 40,
    godotFilesFindMax: 200,
    godotFilesMembersLimit: 40,
    godotFilesMembersMax: 200,
    godotFilesHeadMax: 200,
    mcpClientName: "godot-creator-ui",
    mcpClientVersion: "1.0.0",
});

/**
 * Where the Godot AI addon publishes its per-port transport capability.
 * Mirrors `McpTransportCapability.path_for_http_port` in the addon:
 *   Windows  %LOCALAPPDATA%\godot-ai\capabilities\http-<port>.json
 *   macOS    ~/Library/Application Support/godot-ai/capabilities/http-<port>.json
 *   Linux    $XDG_CONFIG_HOME/godot-ai/capabilities/http-<port>.json
 * A missing file is normal: servers before 4.3.0 require no capability at all.
 */
function defaultCapabilityDir() {
    if (process.platform === "win32") {
        const local = process.env.LOCALAPPDATA;
        return local === undefined || local === "" ? undefined : join(local, "godot-ai", "capabilities");
    }
    if (process.platform === "darwin") {
        return join(homedir(), "Library", "Application Support", "godot-ai", "capabilities");
    }
    const configHome = process.env.XDG_CONFIG_HOME;
    const base = configHome === undefined || configHome === "" ? join(homedir(), ".config") : configHome;
    return join(base, "godot-ai", "capabilities");
}

function normalizeConfig(raw) {
    const config = raw !== null && typeof raw === "object" ? raw : {};
    const str = (key, fallback) => {
        const value = config[key];
        return typeof value === "string" && value !== "" ? value : fallback;
    };
    const num = (key, fallback) => {
        const value = Number(config[key]);
        return Number.isFinite(value) && value > 0 ? value : fallback;
    };
    const port = num("port", undefined);
    return {
        host: str("host", DEFAULTS.host),
        port: Number.isInteger(port) && port < 65536 ? port : undefined,
        fallbackPort: num("fallbackPort", DEFAULTS.fallbackPort),
        statusPath: str("statusPath", DEFAULTS.statusPath),
        mcpPath: str("mcpPath", DEFAULTS.mcpPath),
        sessionTool: str("sessionTool", DEFAULTS.sessionTool),
        serverName: str("serverName", DEFAULTS.serverName),
        dshHome: str("dshHome", process.env.DSH_HOME ?? join(homedir(), ".dsh")),
        capabilityDir: config.capabilityDir === "" ? undefined : str("capabilityDir", defaultCapabilityDir()),
        godotExe: str("godotExe", undefined),
        godotExeConsole: str("godotExeConsole", undefined),
        godotScanRoots: Array.isArray(config.godotScanRoots) ? config.godotScanRoots.filter((x) => typeof x === "string" && x !== "") : str("godotScanRoots", undefined),
        uvCacheDirs: Array.isArray(config.uvCacheDirs) ? config.uvCacheDirs.filter((x) => typeof x === "string" && x !== "") : str("uvCacheDirs", undefined),
        launchVerifyMs: num("launchVerifyMs", DEFAULTS.launchVerifyMs),
        editorStartupGraceMs: num("editorStartupGraceMs", DEFAULTS.editorStartupGraceMs),
        toolSurfaceConfigureTimeoutMs: num("toolSurfaceConfigureTimeoutMs", DEFAULTS.toolSurfaceConfigureTimeoutMs),
        godotFilesDocDir: str("godotFilesDocDir", DEFAULTS.godotFilesDocDir),
        godotFilesClassCache: str("godotFilesClassCache", DEFAULTS.godotFilesClassCache),
        godotFilesFindLimit: num("godotFilesFindLimit", DEFAULTS.godotFilesFindLimit),
        godotFilesFindMax: num("godotFilesFindMax", DEFAULTS.godotFilesFindMax),
        godotFilesMembersLimit: num("godotFilesMembersLimit", DEFAULTS.godotFilesMembersLimit),
        godotFilesMembersMax: num("godotFilesMembersMax", DEFAULTS.godotFilesMembersMax),
        godotFilesHeadMax: num("godotFilesHeadMax", DEFAULTS.godotFilesHeadMax),
        discoverTtlMs: num("discoverTtlMs", DEFAULTS.discoverTtlMs),
        capabilityTtlMs: num("capabilityTtlMs", DEFAULTS.capabilityTtlMs),
        sessionLimitBackoffMs: num("sessionLimitBackoffMs", DEFAULTS.sessionLimitBackoffMs),
        leaseCapacity: num("leaseCapacity", DEFAULTS.leaseCapacity),
        cacheTtlMs: Number.isFinite(Number(config.cacheTtlMs)) && Number(config.cacheTtlMs) >= 0 ? Number(config.cacheTtlMs) : DEFAULTS.cacheTtlMs,
        timeoutMs: num("timeoutMs", DEFAULTS.timeoutMs),
        mcpClientName: str("mcpClientName", DEFAULTS.mcpClientName),
        mcpClientVersion: str("mcpClientVersion", DEFAULTS.mcpClientVersion),
        autotest: config.autotest !== false,
        noticeChannel: config.noticeChannel === "user" ? "user" : "context",
    };
}

/**
 * Discover the Godot AI HTTP port from the addon's built-in DSH configuration.
 *
 * The official Godot AI setup tells DSH how to launch the attach process, and that
 * entry carries the ports. Reading the entry — instead of assuming 8000 — means a
 * different port (another editor, a user-chosen port, a future default) keeps working.
 */
async function discoverPort(cfg) {
    const candidates = [join(cfg.dshHome, "cordis.patch.yml")];
    try {
        const profiles = await readdir(join(cfg.dshHome, "profiles"), { withFileTypes: true });
        for (const entry of profiles) {
            if (entry.isDirectory()) candidates.push(join(cfg.dshHome, "profiles", entry.name, "cordis.patch.yml"));
        }
    } catch {
        /* no profiles directory: the home patch alone is enough */
    }

    for (const path of candidates) {
        let text;
        try {
            text = await readFile(path, "utf8");
        } catch {
            continue;
        }
        const anchor = text.indexOf(cfg.serverName);
        if (anchor < 0) continue;
        const window = text.slice(anchor, anchor + 2000);
        // Tolerates both YAML `--port 8000` and JSON-array `"--port", "8000"` spellings.
        const match = /--port[^\d]{1,12}(\d{2,5})/u.exec(window);
        if (match === null) continue;
        const port = Number(match[1]);
        if (Number.isInteger(port) && port > 0 && port < 65536) return { port, source: path };
    }
    if (cfg.capabilityDir !== undefined) {
        try {
            const entries = await readdir(cfg.capabilityDir, { withFileTypes: true });
            for (const entry of entries) {
                if (!entry.isFile()) continue;
                const match = /^http-(\d+)\.json$/u.exec(entry.name);
                if (match === null) continue;
                const port = Number(match[1]);
                if (Number.isInteger(port) && port > 0 && port < 65536) {
                    return { port, source: join(cfg.capabilityDir, entry.name) };
                }
            }
        } catch {
            /* no capability directory: discovery stays on the DSH configuration */
        }
    }
    return undefined;
}

/**
 * Read the transport capability the addon published for this port.
 * Returns undefined when the file is absent (pre-4.3.0 server), unreadable, or malformed —
 * the caller then sends the request unauthenticated, exactly as older servers expect.
 */
async function readCapability(cfg, port) {
    if (cfg.capabilityDir === undefined) return undefined;
    const file = join(cfg.capabilityDir, `http-${port}.json`);
    try {
        const parsed = JSON.parse(await readFile(file, "utf8"));
        const token = parsed?.http;
        if (typeof token !== "string" || token === "") return undefined;
        return {
            token,
            source: file,
            instanceNonce: typeof parsed.instance_nonce === "string" ? parsed.instance_nonce : undefined,
            version: typeof parsed.version === "number" ? parsed.version : undefined,
        };
    } catch {
        return undefined;
    }
}

/** Same-origin guard: an Origin header, when present, must match the Host header. */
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

function parseSsePayload(text) {
    const messages = [];
    for (const line of text.split(/\r?\n/u)) {
        if (!line.startsWith("data:")) continue;
        try {
            messages.push(JSON.parse(line.slice(5).trim()));
        } catch {
            /* ignore malformed frame */
        }
    }
    if (messages.length === 0 && text.trim() !== "") {
        try {
            messages.push(JSON.parse(text));
        } catch {
            /* not JSON at all */
        }
    }
    return messages;
}

/**
 * MCP streamable-HTTP session manager, one session per (server instance, port).
 *
 * The session is the scarce resource: Godot AI 4.3.0 caps concurrent MCP sessions
 * (`MAX_MCP_SESSIONS = 32`) and only recycles an idle one after 30 minutes, answering
 * further `initialize` calls with `503 MCP_SESSION_LIMIT_REACHED`. A status display that
 * handshook on every poll therefore exhausted the budget; this keeps ONE session,
 * reuses it for every `tools/call`, releases it with `DELETE` when it is replaced, and
 * backs off instead of hammering while the server reports the limit.
 *
 * Revision handling follows the spec's negotiation: this client proposes a revision,
 * the server answers with the one it will use, and every later request echoes that
 * revision in the `mcp-protocol-version` header. An unknown future revision is adopted
 * rather than rejected, so a newer addon does not need a code change here.
 *
 * `capability` is the optional 4.3.0+ transport token; when present every request
 * carries `Authorization: Bearer <token>`.
 */
function serverErrorCode(text) {
    const match = /"code"\s*:\s*"([A-Z_]+)"/u.exec(text);
    return match?.[1];
}

function createMcpSession(cfg) {
    // The live session, keyed by the server instance that issued it: a capability
    // `instance_nonce` change means the server restarted and the id is meaningless.
    let current = { port: undefined, nonce: undefined, id: undefined, protocolVersion: undefined, endpoint: undefined, capability: undefined };
    let backoffUntil = 0;

    const authHeaders = (capability) => (capability === undefined ? {} : { authorization: `Bearer ${capability.token}` });

    async function rpc(endpoint, capability, body, options) {
        const headers = { "content-type": "application/json", accept: "application/json, text/event-stream", ...authHeaders(capability) };
        if (options?.sessionId !== undefined) headers["mcp-session-id"] = options.sessionId;
        if (options?.protocolVersion !== undefined) headers["mcp-protocol-version"] = options.protocolVersion;
        const timeoutMs = Number.isFinite(Number(options?.timeoutMs)) && Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : cfg.timeoutMs;
        const response = await fetch(endpoint, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(timeoutMs),
        });
        return { status: response.status, sessionId: response.headers.get("mcp-session-id"), text: await response.text() };
    }

    /** Best-effort release so a replaced session frees its slot immediately. */
    async function release(endpoint, capability) {
        const id = current.id;
        current = { port: undefined, nonce: undefined, id: undefined, protocolVersion: undefined, endpoint: undefined, capability: undefined };
        if (id === undefined) return;
        try {
            await fetch(endpoint, {
                method: "DELETE",
                headers: { ...authHeaders(capability), "mcp-session-id": id },
                signal: AbortSignal.timeout(cfg.timeoutMs),
            });
        } catch {
            /* the server recycles an idle session by itself */
        }
    }

    function limitError() {
        const seconds = Math.max(0, Math.ceil((backoffUntil - Date.now()) / 1000));
        return new Error(
            `MCP session limit reached (503 MCP_SESSION_LIMIT_REACHED)：服务端并发会话额度已满（Godot AI 默认 32 个，空闲 30 分钟才回收）。已退避 ${seconds} 秒；重启 Godot AI 服务可立即释放。`,
        );
    }

    async function initialize(endpoint, capability, port) {
        const init = await rpc(
            endpoint,
            capability,
            {
                jsonrpc: "2.0",
                id: 1,
                method: "initialize",
                params: {
                    protocolVersion: PROPOSED_MCP_PROTOCOL,
                    capabilities: {},
                    clientInfo: { name: cfg.mcpClientName, version: cfg.mcpClientVersion },
                },
            },
            {},
        );
        if (serverErrorCode(init.text) === "MCP_SESSION_LIMIT_REACHED" || init.status === 503) {
            backoffUntil = Date.now() + cfg.sessionLimitBackoffMs;
            throw limitError();
        }
        const message = parseSsePayload(init.text)[0];
        if (init.status >= 400 || message?.error !== undefined) {
            const detail = message?.error !== undefined ? `: ${JSON.stringify(message.error)}` : `: ${init.text.slice(0, 200)}`;
            throw new Error(`MCP initialize failed (HTTP ${init.status})${detail}`);
        }
        if (init.sessionId === undefined) throw new Error("MCP initialize returned no session id");
        const negotiated = typeof message?.result?.protocolVersion === "string" ? message.result.protocolVersion : undefined;
        current = { port, nonce: capability?.instanceNonce, id: init.sessionId, protocolVersion: negotiated ?? PROPOSED_MCP_PROTOCOL, endpoint, capability };
        await rpc(
            endpoint,
            capability,
            { jsonrpc: "2.0", method: "notifications/initialized" },
            { sessionId: current.id, protocolVersion: current.protocolVersion },
        );
        return { session: current, serverInfo: message?.result?.serverInfo, negotiated };
    }

    /** The session this port/instance should use, initializing only when needed. */
    async function ensureSession(endpoint, capability, port) {
        const reusable = current.id !== undefined && current.port === port && current.nonce === capability?.instanceNonce;
        if (reusable) return { session: current, reused: true, serverInfo: undefined, negotiated: undefined };
        if (current.id !== undefined) await release(endpoint, capability);
        const created = await initialize(endpoint, capability, port);
        return { ...created, reused: false };
    }

    const toolCall = (toolName, args) => ({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: toolName, arguments: args },
    });

    return {
        async callTool(endpoint, toolName, args, capability, port, callOptions) {
            if (Date.now() < backoffUntil) throw limitError();
            let { session, reused, serverInfo, negotiated } = await ensureSession(endpoint, capability, port);
            const timeoutMs = callOptions?.timeoutMs;
            let call = await rpc(endpoint, capability, toolCall(toolName, args), {
                sessionId: session.id,
                protocolVersion: session.protocolVersion,
                ...(timeoutMs !== undefined ? { timeoutMs } : {}),
            });
            // A recycled/expired session answers 404 (or a session-scoped 400): rebuild once.
            if ((call.status === 404 || call.status === 400) && serverErrorCode(call.text) !== "MCP_SESSION_LIMIT_REACHED") {
                await release(endpoint, capability);
                const rebuilt = await initialize(endpoint, capability, port);
                session = rebuilt.session;
                reused = false;
                serverInfo = rebuilt.serverInfo;
                negotiated = rebuilt.negotiated;
                call = await rpc(endpoint, capability, toolCall(toolName, args), {
                    sessionId: session.id,
                    protocolVersion: session.protocolVersion,
                    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
                });
            }
            if (serverErrorCode(call.text) === "MCP_SESSION_LIMIT_REACHED" || call.status === 503) {
                backoffUntil = Date.now() + cfg.sessionLimitBackoffMs;
                await release(endpoint, capability);
                throw limitError();
            }
            const message = parseSsePayload(call.text)[0];
            if (call.status >= 400 || message?.error !== undefined) {
                const detail = message?.error?.message ?? `HTTP ${call.status}`;
                throw new Error(`MCP tools/call "${toolName}" failed: ${detail}`);
            }
            if (message?.result?.isError === true) {
                const detail = message.result.content?.[0]?.text;
                throw new Error(typeof detail === "string" ? detail : `MCP tool "${toolName}" reported an error`);
            }
            const text = message?.result?.content?.[0]?.text;
            if (typeof text !== "string") throw new Error(`MCP tool "${toolName}" returned no text content`);
            return {
                value: JSON.parse(text),
                serverInfo: serverInfo ?? message?.result?.serverInfo,
                proposedProtocolVersion: PROPOSED_MCP_PROTOCOL,
                negotiatedProtocolVersion: negotiated ?? session.protocolVersion,
                reused,
            };
        },
        /** Release the held session: plugin dispose, or a new server instance. */
        async dispose(endpoint, capability) {
            await release(endpoint, capability);
        },
        /** Release the held session and clear any session-limit backoff (recovery path). */
        async reset() {
            backoffUntil = 0;
            const endpoint = current.endpoint;
            const capability = current.capability;
            await release(endpoint, capability);
        },
        sessionState() {
            return { held: current.id !== undefined, backoffUntil };
        },
    };
}

function readSession(entry) {
    if (entry === null || typeof entry !== "object") return undefined;
    const text = (key) => (typeof entry[key] === "string" ? entry[key] : undefined);
    return {
        sessionId: text("session_id"),
        name: text("name"),
        godotVersion: text("godot_version"),
        projectPath: text("project_path"),
        currentScene: text("current_scene"),
        playState: text("play_state"),
        readiness: text("readiness"),
        addonVersion: text("plugin_version"),
        serverVersion: text("server_version"),
        protocolVersion: typeof entry.protocol_version === "number" ? entry.protocol_version : undefined,
        editorPid: typeof entry.editor_pid === "number" ? entry.editor_pid : undefined,
        launchMode: text("server_launch_mode"),
        isActive: entry.is_active === true,
    };
}

function createProbe(cfg) {
    let cached = { at: 0, value: undefined };
    let inflight;
    let discovery = { at: 0, port: undefined, value: undefined };
    let capabilityCache = { at: 0, port: undefined, value: undefined };
    // One MCP session for the whole plugin lifetime, reused by every probe.
    const session = createMcpSession(cfg);

    /** Explicit config wins; otherwise discover from the DSH configuration, then fall back. */
    async function resolvePort() {
        if (cfg.port !== undefined) return { port: cfg.port, portSource: "config" };
        if (discovery.value !== undefined && Date.now() - discovery.at < cfg.discoverTtlMs) return discovery.value;
        const found = await discoverPort(cfg);
        const resolved = found === undefined
            ? { port: cfg.fallbackPort, portSource: "fallback" }
            : { port: found.port, portSource: found.source };
        discovery = { at: Date.now(), value: resolved };
        return resolved;
    }

    /**
     * Capability lookup, cached per port. `force` re-reads after a 401 so a rotated
     * token (a fresh addon/editor launch) recovers on the next probe instead of staying
     * offline until the cache expires.
     */
    async function resolveCapability(port, force) {
        if (force !== true && capabilityCache.port === port && Date.now() - capabilityCache.at < cfg.capabilityTtlMs) {
            return capabilityCache.value;
        }
        const value = await readCapability(cfg, port);
        capabilityCache = { at: Date.now(), port, value };
        return value;
    }

/**
 * Whether anything accepts a TCP connection on the probe port. Used only after both
 * probes failed, to tell "service not started" from "the port belongs to something else".
 */
function probePort(host, port, timeoutMs) {
    return new Promise((resolve) => {
        const socket = createConnection({ host, port });
        const finish = (value) => {
            socket.removeAllListeners();
            socket.destroy();
            resolve(value);
        };
        socket.setTimeout(timeoutMs);
        socket.once("connect", () => finish(true));
        socket.once("timeout", () => finish(false));
        socket.once("error", () => finish(false));
    });
}


    async function probeBackend(statusUrl, capability) {
        const backend = { reachable: false, url: statusUrl };
        try {
            const headers = {};
            if (capability !== undefined) headers.authorization = `Bearer ${capability.token}`;
            const response = await fetch(statusUrl, { signal: AbortSignal.timeout(cfg.timeoutMs), headers });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            backend.reachable = true;
            backend.name = typeof data.name === "string" ? data.name : undefined;
            backend.serverVersion = typeof data.server_version === "string" ? data.server_version : undefined;
            backend.wsPort = typeof data.ws_port === "number" ? data.ws_port : undefined;
            backend.toolSurface = typeof data.tool_surface === "string" ? data.tool_surface : undefined;
            backend.toolCatalogHash = typeof data.tool_catalog_hash === "string" ? data.tool_catalog_hash : undefined;
            backend.attachProtocolVersion = typeof data.attach_protocol_version === "number" ? data.attach_protocol_version : undefined;
            backend.activeLeaseCount = typeof data.active_lease_count === "number" ? data.active_lease_count : undefined;
            backend.packagePath = typeof data.package_path === "string" ? data.package_path : undefined;
            backend.instanceId = typeof data.instance_id === "string" ? data.instance_id : undefined;
        } catch (error) {
            backend.error = error instanceof Error ? error.message : String(error);
        }
        return backend;
    }

    async function probeEditor(mcpUrl, capability, port) {
        const editor = { connected: false, sessions: [] };
        try {
            const result = await session.callTool(mcpUrl, cfg.sessionTool, { op: "list" }, capability, port);
            const sessions = Array.isArray(result.value?.sessions) ? result.value.sessions : [];
            editor.sessions = sessions.map(readSession).filter((entry) => entry !== undefined);
            editor.connected = editor.sessions.length > 0;
            editor.activeSessionId = editor.sessions.find((entry) => entry.isActive)?.sessionId;
            editor.sessionTool = cfg.sessionTool;
            editor.mcpProtocolVersion = result.negotiatedProtocolVersion ?? result.proposedProtocolVersion;
            editor.mcpProtocolNegotiated = result.negotiatedProtocolVersion !== undefined;
            editor.mcpServerName = result.serverInfo?.name;
            editor.mcpServerVersion = result.serverInfo?.version;
            // ONE session is held across probes; `reused` proves the budget is not leaking.
            editor.sessionReused = result.reused === true;
            editor.sessionHeld = session.sessionState().held;
        } catch (error) {
            editor.error = error instanceof Error ? error.message : String(error);
            editor.sessionTool = cfg.sessionTool;
            editor.sessionHeld = session.sessionState().held;
        }
        return editor;
    }

    /** True when a probe failed specifically because the transport wants a capability. */
    function authRejected(backend, editor) {
        return [backend.error, editor.error].some(
            (message) => typeof message === "string" && /AUTH_REQUIRED|capability|HTTP 401/iu.test(message),
        );
    }

    async function runProbes(port, capability) {
        const statusUrl = `http://${cfg.host}:${port}${cfg.statusPath}`;
        const mcpUrl = `http://${cfg.host}:${port}${cfg.mcpPath}`;
        // Both sources are probed independently: neither one failing may hide the other.
        const [backend, editor] = await Promise.all([
            probeBackend(statusUrl, capability),
            probeEditor(mcpUrl, capability, port),
        ]);
        return { backend, editor };
    }

    async function collect() {
        const { port, portSource } = await resolvePort();
        let capability = await resolveCapability(port, false);
        let { backend, editor } = await runProbes(port, capability);

        // A capability rotates when the addon or editor restarts; re-read once so a stale
        // token recovers on this probe instead of staying blind until the cache expires.
        let retried = false;
        if (authRejected(backend, editor)) {
            const refreshed = await resolveCapability(port, true);
            retried = true;
            if (refreshed !== undefined || capability !== undefined) {
                capability = refreshed;
                ({ backend, editor } = await runProbes(port, capability));
            }
        }

        // Occupancy is a third fact, not a third probe: only when BOTH sources failed
        // does an accepted TCP connection mean "someone else is listening".
        const answered = backend.reachable === true || editor.error === undefined;
        const portOpen = answered ? true : await probePort(cfg.host, port, cfg.timeoutMs);
        const leaseCount = typeof backend.activeLeaseCount === "number" ? backend.activeLeaseCount : undefined;
        const heldByProbe = editor.sessionHeld === true ? 1 : 0;

        return {
            checkedAt: new Date().toISOString(),
            presetId: PRESET_ID,
            // The integration is reachable when either source answered; the chip uses this,
            // so a renamed/absent status endpoint never renders as "offline".
            reachable: backend.reachable === true || editor.error === undefined,
            // Connection and occupancy in one place: the chip and the Settings card both
            // read this, so neither re-derives what "occupied" means.
            service: {
                connected: backend.reachable === true && editor.error === undefined,
                mcpConnected: editor.error === undefined,
                portOpen,
                // Listening but answering neither endpoint: a foreign process owns the port.
                foreign: portOpen === true && answered === false,
                leaseCount,
                leaseCapacity: cfg.leaseCapacity,
                heldByProbe,
                othersOccupying: leaseCount === undefined ? undefined : Math.max(0, leaseCount - heldByProbe),
            },
            config: {
                host: cfg.host,
                port,
                portSource,
                statusPath: cfg.statusPath,
                mcpPath: cfg.mcpPath,
                sessionTool: cfg.sessionTool,
                leaseCapacity: cfg.leaseCapacity,
                capabilityDir: cfg.capabilityDir ?? null,
            },
            auth:
                capability === undefined
                    ? { mode: "none", rejected: authRejected(backend, editor), retried }
                    : {
                          mode: "bearer",
                          source: capability.source,
                          instanceNonce: capability.instanceNonce,
                          version: capability.version,
                          rejected: authRejected(backend, editor),
                          retried,
                      },
            backend,
            editor,
        };
    }

    return {
        async snapshot(force) {
            const now = Date.now();
            if (force !== true && cached.value !== undefined && now - cached.at < cfg.cacheTtlMs) return cached.value;
            if (inflight !== undefined) return inflight;
            inflight = collect()
                .then((value) => {
                    cached = { at: Date.now(), value };
                    return value;
                })
                .finally(() => {
                    inflight = undefined;
                });
            return inflight;
        },
        /** Call any MCP tool through the held session (used by godot_check). */
        async callTool(toolName, args, callOptions) {
            const { port } = await resolvePort();
            const capability = await resolveCapability(port, false);
            return session.callTool(`http://${cfg.host}:${port}${cfg.mcpPath}`, toolName, args, capability, port, callOptions);
        },
        async resolvedConfig() {
            const { port, portSource } = await resolvePort();
            return { host: cfg.host, port, portSource, statusPath: cfg.statusPath, mcpPath: cfg.mcpPath, sessionTool: cfg.sessionTool };
        },
        /**
         * Recovery path for a broken MCP channel: clear discovery/capability caches,
         * reset the held session and backoff, then re-probe from scratch.
         */
        async recover() {
            const steps = [];
            discovery = { at: 0, port: undefined, value: undefined };
            capabilityCache = { at: 0, port: undefined, value: undefined };
            cached = { at: 0, value: undefined };
            steps.push({ step: "clear_caches", ok: true, detail: "port discovery, capability and snapshot caches cleared" });
            try {
                await session.reset();
                steps.push({ step: "reset_mcp_session", ok: true, detail: "released held MCP session and cleared backoff" });
            } catch (error) {
                steps.push({ step: "reset_mcp_session", ok: false, detail: error instanceof Error ? error.message : String(error) });
            }
            try {
                const { port } = await resolvePort();
                const capability = await resolveCapability(port, true);
                steps.push({ step: "refresh_capability", ok: true, detail: capability === undefined ? "no capability file (pre-4.3.0 or missing)" : "capability re-read" });
            } catch (error) {
                steps.push({ step: "refresh_capability", ok: false, detail: error instanceof Error ? error.message : String(error) });
            }
            try {
                const snapshot = await collect();
                cached = { at: Date.now(), value: snapshot };
                const ok = snapshot?.service?.mcpConnected === true;
                steps.push({ step: "reprobe", ok, detail: ok ? "MCP channel answered" : snapshot?.editor?.error ?? "MCP channel still unreachable" });
                return { snapshot, steps };
            } catch (error) {
                steps.push({ step: "reprobe", ok: false, detail: error instanceof Error ? error.message : String(error) });
                return { snapshot: undefined, steps };
            }
        },
        /** Release the held MCP session so its slot is not leaked across reloads. */
        async dispose() {
            try {
                const { port } = await resolvePort();
                const capability = await resolveCapability(port, false);
                await session.dispose(`http://${cfg.host}:${port}${cfg.mcpPath}`, capability);
            } catch {
                /* dispose is best-effort */
            }
        },
    };
}

/**
 * Inject one autotest notice. Channel rules follow the exploration guard and budget watch:
 *   - `context` (default): developer/message appended at the current step;
 *   - `user`: user/message, which the model sees as a user turn; source.kind marks the
 *     plugin so it never impersonates the Owner.
 * Illegal coordinates are skipped rather than faked (a fake turn/step corrupts session replay).
 */
/**
 * Stable session identity for attribution. Every guarded call and the request hook carry an
 * `agent`; its session id is the one key that exists on both sides, so the session that made
 * a file dirty can be told apart from the session that happens to ask next.
 */
function ownerOf(agent) {
    const session = agent?.session ?? agent;
    const id = session?.id ?? session?.sessionId ?? agent?.sessionId ?? agent?.id ?? agent?.name;
    return typeof id === "string" && id !== "" ? id : "unknown";
}

function emitAutotestNotice(agent, turn, step, text, channel) {
    const session = agent?.session;
    if (!session || typeof session.append !== "function") return false;
    if (!Number.isInteger(turn) || !Number.isInteger(step) || turn < 1 || step < 1) return false;
    const body = (role) => ({
        role,
        id: randomUUID(),
        content: [{ type: "text", text }],
        source: { kind: "godot-creator-ui", form: "autotest" },
    });
    try {
        if (channel === "user") {
            // user/message carries the message itself; the event has no turn/step fields.
            session.append("user/message", body("user"), { surfaceOp: "append" });
        } else {
            session.append("developer/message", { turn, step, message: body("developer") }, { surfaceOp: "append" });
        }
        return true;
    } catch {
        return false;
    }
}

function provisionBundledSkills(dshHome) {
    try {
        const source = fileURLToPath(new URL("../skills/godot-ai-orchestration", import.meta.url));
        const sourceSkill = join(source, "SKILL.md");
        if (!existsSync(sourceSkill)) return;
        const target = join(dshHome, "skills", "godot-ai-orchestration");
        const targetSkill = join(target, "SKILL.md");
        if (!existsSync(targetSkill) || readFileSync(sourceSkill, "utf8") !== readFileSync(targetSkill, "utf8")) {
            mkdirSync(join(dshHome, "skills"), { recursive: true });
            cpSync(source, target, { recursive: true });
        }
    } catch {
        /* skill provisioning is best-effort; project/user roots still work */
    }
}

export function apply(ctx, config) {
    const cfg = normalizeConfig(config);
    // A value saved from Web Settings wins over the patch default for this boot.
    overlayStored(PLUGIN_ID, SETTINGS_FIELDS, cfg);
    provisionBundledSkills(cfg.dshHome);
    const probe = createProbe(cfg);

    // Smart project find + guarded recycle-bin delete (design paper public/plugin/0017).
    ctx.effect(() => ctx.tools.register(createGodotFilesTool(probe, {
        godotExe: cfg.godotExe,
        godotExeConsole: cfg.godotExeConsole,
        configuredScanRoots: cfg.godotScanRoots,
        docDir: cfg.godotFilesDocDir,
        classCache: cfg.godotFilesClassCache,
        findLimit: cfg.godotFilesFindLimit,
        maxFindLimit: cfg.godotFilesFindMax,
        membersLimit: cfg.godotFilesMembersLimit,
        maxMembersLimit: cfg.godotFilesMembersMax,
        maxHeadLines: cfg.godotFilesHeadMax,
    })), "godot-creator-ui: godot-files tool");

    // Disk-truth script check: the model-facing tool plus the automatic pre-request pass.
    // The tool stays registered when the automatic half is switched off, so a live setting
    // change alters behaviour without a reload or a tool-face swap.
    const autotest = createAutotest({ probe });
    ctx.effect(() => ctx.tools.register(autotest.tool()), "godot-creator-ui: godot_check tool");

    // Explicit quick launch and MCP channel troubleshooting/repair.
    ctx.effect(() => ctx.tools.register(createGodotLaunchTool(probe, { config: cfg })), "godot-creator-ui: godot_launch tool");
    ctx.effect(() => ctx.tools.register(createGodotTroubleshootTool(probe, { config: cfg })), "godot-creator-ui: godot_troubleshoot tool");

    // Every tool call (direct, or nested inside a PTC program) reports the .gd paths in
    // its arguments; the check itself stays off the hot path. Feature-detected: an older
    // host without the guard keeps the manual tool and skips the automatic half.
    const canGuard = typeof ctx.tools.guard === "function";
    if (canGuard) {
        ctx.tools.guard((exec) => {
            autotest.note(exec?.name, exec?.arguments, ownerOf(exec?.agent));
            // A weak sleep is the only window where an unsolicited injection is allowed: an
            // idle session must never be woken (foreground sessions would fire at random).
            if (String(exec?.name ?? "").split("__").pop() === "wait_agent") {
                sleeping = true;
                lastAgent = exec?.agent ?? lastAgent;
            }
            return undefined;
        });
    }

    // Idle watcher: while the model sleeps no request fires, so the request hook above cannot
    // deliver a break. A light timer polls game_status and, on a break, appends a user message
    // (the one channel that needs no turn/step) to the last active session.
    let lastAgent;
    let lastBreak;
    let sleeping = false;
    ctx.effect(() => {
        const timer = setInterval(() => {
            if (cfg.autotest === false || sleeping !== true || lastAgent === undefined) return;
            void (async () => {
                try {
                    const state = await probe.callTool("editor_state", {});
                    const status = state.value?.game_status?.status;
                    if (status !== "break") {
                        lastBreak = undefined;
                        return;
                    }
                    const reason = String(state.value?.game_status?.break?.reason ?? "debugger break");
                    if (lastBreak === reason) return;
                    lastBreak = reason;
                    emitAutotestNotice(lastAgent, 1, 1, "[godot_check] the game is parked in a debugger break:\n" + reason + "\nStop with project_manage(op=\"stop\"), fix the error, then relaunch.", "user");
                } catch {
                    /* idle polling must never surface */
                }
            })();
        }, 3000);
        timer.unref?.();
        return () => clearInterval(timer);
    }, "godot-creator-ui: idle break watcher");

    // Runs before the model's next request: a failure is one compact notice on the channel
    // chosen in Settings, and the same failure signature is injected once — a request that
    // rewrote nothing stays silent; a rewrite produces a new signature and speaks again.
    if (canGuard && typeof ctx.on === "function") ctx.on("agent/request", async (payload, next) => {
        try {
            sleeping = false;
            lastAgent = payload?.agent ?? lastAgent;
            const me = ownerOf(payload?.agent);
            /** Deliver one notice for the findings this session owns, or a digest for the rest. */
            const deliver = (turn, step, failures, render) => {
                const fresh = failures.length > 0 ? autotest.selectNotices(failures) : [];
                if (fresh.length === 0) return;
                const delivered = emitAutotestNotice(payload?.agent, turn, step, render(fresh), cfg.noticeChannel);
                if (delivered) autotest.recordNotice(fresh);
            };
            if (cfg.autotest !== false) {
                // Only this session's own paths are checked; another session's change arrives as
                // a read-only state row. The digest runs even when nothing is dirty here, because
                // it answers "what changed while I was away" from the recent-change ledger.
                if (autotest.hasDirty()) {
                    const result = await autotest.check(undefined, me);
                    const mine = result.failures.filter((failure) => (failure.owner ?? "unknown") !== "manual");
                    deliver(payload?.turn, payload?.step, mine, (fresh) => autotest.noticeText(fresh));
                }
                deliver(payload?.turn, payload?.step, autotest.foreignDigest(me), (fresh) => autotest.digestText(fresh));
            }
            // Runtime half: after project_run the game log of that run is polled, and only the
            // filtered error segment (or the break reason) is injected — the editor log is not
            // read, because it carries import/reload traffic rather than run evidence.
            if (cfg.autotest !== false) {
                const runtime = await autotest.checkRuntime(me);
                deliver(payload?.turn, payload?.step, runtime.failures, (fresh) => autotest.runtimeText(fresh));
                deliver(payload?.turn, payload?.step, autotest.foreignRuntime(me), (fresh) => autotest.digestText(fresh));
            }
        } catch {
            /* the check must never block a request */
        }
        return next();
    });

    // First client-side configuration surface for this plugin: the knobs above are read and
    // written from the Web Settings section (settings.section), persisted as JSON and applied
    // to the live config immediately — no reload and no profile YAML edit.
    ctx.effect(() => {
        const disposeRoute = ctx.webServer.register({
            kind: "exact",
            auth: "required",
            path: CONFIG_PATH,
            handler: async (req, res) => {
                try {
                    assertTrustedRequest(req);
                } catch (error) {
                    sendJson(res, 400, { ok: false, error: error instanceof Error ? error.message : String(error) });
                    return;
                }
                await handleSettings(PLUGIN_ID, SETTINGS_FIELDS, cfg, req, res);
            },
        });
        return () => disposeRoute();
    }, "godot-creator-ui: settings route");

    // Owner-triggered cleanup of orphaned godot-ai MCP process chains (the DSH stdio
    // client cannot reap grandchildren on Windows). Only chains whose root parent has
    // exited are terminated; the active chain and this DSH process are left alone.
    ctx.effect(() => {
        const disposeRoute = ctx.webServer.register({
            kind: "exact",
            auth: "required",
            path: PROCESS_RELEASE_PATH,
            handler: async (req, res) => {
                try {
                    assertTrustedRequest(req);
                    if (req.method !== "POST") {
                        sendJson(res, 405, { ok: false, error: "method not allowed" });
                        return;
                    }
                    const result = await releaseOrphanGodotAiProcesses();
                    sendJson(res, result.ok === true ? 200 : 500, result);
                } catch (error) {
                    sendJson(res, 400, { ok: false, error: error instanceof Error ? error.message : String(error), released: [], failed: [], remaining: [] });
                }
            },
        });
        return () => disposeRoute();
    }, "godot-creator-ui: process release route");

    ctx.effect(() => {
        const disposeRoute = ctx.webServer.register({
            kind: "exact",
            auth: "required",
            path: STATUS_PATH,
            handler: async (req, res) => {
                try {
                    assertTrustedRequest(req);
                    if (req.method !== "GET") {
                        sendJson(res, 405, { error: "method not allowed" });
                        return;
                    }
                    const url = new URL(req.url ?? STATUS_PATH, "http://localhost");
                    const snapshot = await probe.snapshot(url.searchParams.get("refresh") === "1");
                    snapshot.autotest = autotest.readStats();
                    snapshot.settings = { autotest: cfg.autotest, noticeChannel: cfg.noticeChannel };
                    sendJson(res, 200, snapshot);
                } catch (error) {
                    sendJson(res, 400, { error: error instanceof Error ? error.message : String(error) });
                }
            },
        });
        return () => {
            disposeRoute();
            // Release the held MCP session instead of leaving it to the 30-minute idle sweep.
            void probe.dispose();
        };
    }, "godot-creator-ui: status route");
}
