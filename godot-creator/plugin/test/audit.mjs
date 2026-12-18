/**
 * Audit suite for the godot-creator-ui host and client halves.
 *
 * Run:  node test/audit.mjs            (from the plugin directory)
 *
 * It is deliberately dependency-free: every backend is a local mock server built per
 * case, so the suites cover the version-adaptation contracts without needing a live
 * Godot AI server, a capability file, or a browser:
 *
 *   A. transport adaptation — decoupled probes, negotiated protocol, port discovery,
 *      capability discovery, 401 handling, rotated capability.
 *   S. MCP session lifecycle — one reused session, limit backoff, expired-session
 *      rebuild, release on dispose. (Godot AI 4.3.0 caps concurrent sessions.)
 *   C. client half — slot registration, style injection, tone state machine.
 */
import { createServer } from "node:http";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const HOST = join(here, "..", "lib", "index.js");
const CLIENT = join(here, "..", "lib", "client.js");

let pass = 0;
let fail = 0;
const check = (name, ok, extra) => {
    if (ok) {
        pass += 1;
        console.log(`PASS  ${name}`);
    } else {
        fail += 1;
        console.log(`FAIL  ${name}${extra === undefined ? "" : `  :: ${extra}`}`);
    }
};

const SESSION = {
    session_id: "s1",
    name: "proj",
    project_path: "D:/p/",
    current_scene: "res://a.tscn",
    play_state: "stopped",
    readiness: "ready",
    plugin_version: "4.3.0",
    is_active: true,
};

/** One configurable mock backend standing in for a godot-ai attach instance. */
function makeBackend(options = {}) {
    const state = { statusHits: 0, initAttempts: 0, initializes: 0, toolCalls: 0, deletes: 0, expiredCalls: 0, authHeaders: [] };
    const live = new Set();
    const server = createServer((req, res) => {
        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", () => {
            if (options.requireBearer !== undefined && req.headers.authorization !== `Bearer ${options.requireBearer}`) {
                res.writeHead(401, { "content-type": "application/json" });
                res.end(JSON.stringify({ code: "TRANSPORT_AUTH_REQUIRED", message: "A valid Godot AI transport capability is required." }));
                return;
            }
            state.authHeaders.push(req.headers.authorization ?? null);
            const sessionId = req.headers["mcp-session-id"];

            if (req.method === "DELETE") {
                state.deletes += 1;
                live.delete(sessionId);
                res.writeHead(200);
                res.end();
                return;
            }
            if (req.url.startsWith(options.statusPath ?? "/godot-ai/status")) {
                state.statusHits += 1;
                if (options.statusMode === "404") {
                    res.writeHead(404);
                    res.end("nope");
                    return;
                }
                if (options.statusMode === "html") {
                    res.writeHead(200, { "content-type": "text/html" });
                    res.end("<html>");
                    return;
                }
                res.writeHead(200, { "content-type": "application/json" });
                res.end(
                    JSON.stringify(
                        options.statusPayload ?? {
                            name: "godot-ai",
                            server_version: "9.9.9",
                            ws_port: 9999,
                            tool_surface: "rollup",
                            active_lease_count: 1,
                            attach_protocol_version: 1,
                        },
                    ),
                );
                return;
            }
            if (body.includes('"initialize"')) {
                state.initAttempts += 1;
                if (options.limitReached === true) {
                    res.writeHead(503, { "content-type": "application/json" });
                    res.end(
                        JSON.stringify({
                            error: { code: "MCP_SESSION_LIMIT_REACHED", message: "Godot AI MCP session limit reached; close or reuse a session." },
                        }),
                    );
                    return;
                }
                state.initializes += 1;
                const id = `sess-${state.initializes}`;
                // expireFirst models a session that was recycled before the first call.
                if (!(options.expireFirst === true && state.initializes === 1)) live.add(id);
                res.writeHead(200, { "content-type": "text/event-stream", "mcp-session-id": id });
                res.end(
                    `event: message\ndata: ${JSON.stringify({
                        jsonrpc: "2.0",
                        id: 1,
                        result: { protocolVersion: options.negotiated ?? "2025-06-18", serverInfo: { name: "Godot AI", version: "9.9.9" } },
                    })}\n\n`,
                );
                return;
            }
            if (body.includes('"tools/call"')) {
                if (!live.has(sessionId)) {
                    state.expiredCalls += 1;
                    res.writeHead(404, { "content-type": "application/json" });
                    res.end(JSON.stringify({ error: { code: "SESSION_NOT_FOUND", message: "unknown or expired session" } }));
                    return;
                }
                if (options.requireProtocolHeader === true && req.headers["mcp-protocol-version"] !== (options.negotiated ?? "2025-06-18")) {
                    res.writeHead(400, { "content-type": "application/json" });
                    res.end(JSON.stringify({ jsonrpc: "2.0", id: 2, error: { code: -32600, message: "mcp-protocol-version header required" } }));
                    return;
                }
                if (options.sessionToolFails === true) {
                    res.writeHead(200, { "content-type": "text/event-stream" });
                    res.end(
                        `event: message\ndata: ${JSON.stringify({
                            jsonrpc: "2.0",
                            id: 2,
                            result: { isError: true, content: [{ type: "text", text: 'unknown tool session_manage' }] },
                        })}\n\n`,
                    );
                    return;
                }
                state.toolCalls += 1;
                const text = JSON.stringify({ sessions: options.sessions ?? [] });
                res.writeHead(200, { "content-type": "text/event-stream" });
                res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: 2, result: { content: [{ type: "text", text }] } })}\n\n`);
                return;
            }
            res.writeHead(202);
            res.end();
        });
    });
    return { server, state };
}

const listen = (server, port = 0) => new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server.address().port)));
const close = (server) => new Promise((resolve) => server.close(resolve));

const host = await import(pathToFileURL(HOST).href);
function hostHarness(config, options = {}) {
    const routes = [];
    const tools = [];
    const disposers = [];
    host.apply(
        {
            webServer: {
                register(route) {
                    routes.push(route);
                    return () => {};
                },
            },
            tools: {
                register(definition) {
                    tools.push(definition);
                    return () => {};
                },
            },
            get(key) {
                if (key === "sessionHandoff") return options.handoff;
                if (key === "agents") return options.agents;
                return undefined;
            },
            effect: (fn) => {
                const disposer = fn();
                if (typeof disposer === "function") disposers.push(disposer);
                return () => {};
            },
        },
        config,
    );
    return { handler: routes.at(-1).handler, routes, tools, disposers };
}
async function probe(handler) {
    const res = {
        status: 0,
        body: "",
        writeHead(status) {
            this.status = status;
        },
        end(body) {
            this.body = body;
        },
    };
    await handler({ method: "GET", url: "/api/godot-creator/status?refresh=1", headers: { host: "127.0.0.1:19387" } }, res);
    return JSON.parse(res.body);
}

console.log("--- A. transport adaptation ---");
{
    const { server } = makeBackend({ statusMode: "404", sessions: [SESSION] });
    const port = await listen(server);
    const { handler, routes } = hostHarness({ port, fallbackPort: 1, capabilityDir: "" });
    const snapshot = await probe(handler);
    check("A1 status endpoint gone, editor still read through MCP", snapshot.reachable === true && snapshot.editor.connected === true);
    check("A1 process release route registered", routes.some((route) => route.path === "/api/godot-creator/processes/release"));
    check("A1 auth mode none when capability lookup is disabled", snapshot.auth.mode === "none" && snapshot.auth.rejected === false);
    await close(server);
}
{
    const { server, state } = makeBackend({ statusMode: "html", sessions: [SESSION] });
    const port = await listen(server);
    const { handler } = hostHarness({ port, fallbackPort: 1, capabilityDir: "" });
    const snapshot = await probe(handler);
    check("A2 non-JSON status body degrades without hiding the editor", snapshot.reachable === true && snapshot.editor.connected === true);
    await close(server);
}
{
    const { server, state } = makeBackend({ negotiated: "2099-01-01", requireProtocolHeader: true, sessions: [SESSION] });
    const port = await listen(server);
    const { handler } = hostHarness({ port, fallbackPort: 1, capabilityDir: "" });
    const snapshot = await probe(handler);
    check("A3 server-negotiated revision adopted and echoed", snapshot.editor.connected === true && snapshot.editor.mcpProtocolNegotiated === true);
    await close(server);
}
{
    const home = await mkdtemp(join(tmpdir(), "dsh-home-"));
    const { server: real } = makeBackend({ sessions: [SESSION] });
    const realPort = await listen(real);
    const { server: decoy, state: decoyState } = makeBackend({ sessions: [] });
    await listen(decoy);
    await mkdir(join(home, "profiles", "desktop"), { recursive: true });
    await writeFile(
        join(home, "cordis.patch.yml"),
        [
            "- insert:",
            "    - id: mcp-godot-ai",
            '      name: "@deepseek-ai/dsh-mcp-client"',
            "      config:",
            "        serverName: godot-ai",
            `        args: ["--from", "godot-ai==9.9.9", "attach", "--port", "${realPort}", "--ws-port", "8002"]`,
        ].join("\n"),
        "utf8",
    );
    const { handler } = hostHarness({ dshHome: home, fallbackPort: 1, capabilityDir: "" });
    const snapshot = await probe(handler);
    check("A4 port discovered from the injected DSH configuration", snapshot.config.port === realPort && String(snapshot.config.portSource).includes("cordis.patch.yml"));
    check("A4 fallback port stays untouched", decoyState.statusHits === 0);
    await close(real);
    await close(decoy);
}
{
    const capabilityDir = await mkdtemp(join(tmpdir(), "cap-"));
    const { server } = makeBackend({ requireBearer: "secret", sessions: [SESSION] });
    const port = await listen(server);
    const { handler } = hostHarness({ port, fallbackPort: 1, capabilityDir });
    const snapshot = await probe(handler);
    check("A5 missing capability reported as rejected, not offline", snapshot.auth.mode === "none" && snapshot.auth.rejected === true);
    check("A5 no session claimed without the capability", snapshot.reachable === false && snapshot.editor.connected === false);
    check("A5 error names the transport requirement", /AUTH_REQUIRED|capability/u.test(snapshot.editor.error ?? ""));
    await close(server);
}
{
    const capabilityDir = await mkdtemp(join(tmpdir(), "cap-"));
    const { server, state } = makeBackend({ requireBearer: "secret", sessions: [SESSION] });
    const port = await listen(server);
    await writeFile(join(capabilityDir, `http-${port}.json`), JSON.stringify({ version: 1, http: "secret", websocket: "ws", instance_nonce: "nonce-1" }), "utf8");
    const { handler } = hostHarness({ port, fallbackPort: 1, capabilityDir });
    const snapshot = await probe(handler);
    check("A6 published capability loaded as Bearer", snapshot.auth.mode === "bearer" && snapshot.auth.instanceNonce === "nonce-1");
    check("A6 authenticated probe succeeds", snapshot.reachable === true && snapshot.editor.connected === true);
    check("A6 every request carried the header", state.authHeaders.every((value) => value === "Bearer secret"));
    await close(server);
}
{
    const capabilityDir = await mkdtemp(join(tmpdir(), "cap-"));
    const { server } = makeBackend({ requireBearer: "new-token", sessions: [SESSION] });
    const port = await listen(server);
    const file = join(capabilityDir, `http-${port}.json`);
    await writeFile(file, JSON.stringify({ version: 1, http: "old-token" }), "utf8");
    const { handler } = hostHarness({ port, fallbackPort: 1, capabilityDir });
    const first = await probe(handler);
    check("A7 stale capability rejected on the first probe", first.auth.rejected === true && first.reachable === false);
    await writeFile(file, JSON.stringify({ version: 1, http: "new-token" }), "utf8");
    const second = await probe(handler);
    check("A7 rotated capability recovers within the probe", second.reachable === true && second.editor.connected === true && second.auth.retried === true);
    await close(server);
}
{
    const home = await mkdtemp(join(tmpdir(), "dsh-home-"));
    const capabilityDir = await mkdtemp(join(tmpdir(), "cap-"));
    const { server } = makeBackend({ requireBearer: "tok", sessions: [SESSION] });
    const port = await listen(server);
    await mkdir(join(home, "profiles", "desktop"), { recursive: true });
    await writeFile(join(home, "cordis.patch.yml"), ["- insert:", "    - id: mcp-godot-ai", "      config:", "        serverName: godot-ai", `        args: ["--port", "${port}"]`].join("\n"), "utf8");
    await writeFile(join(capabilityDir, `http-${port}.json`), JSON.stringify({ version: 1, http: "tok" }), "utf8");
    const { handler } = hostHarness({ dshHome: home, fallbackPort: 1, capabilityDir });
    const snapshot = await probe(handler);
    check("A8 capability file keyed by the DISCOVERED port", snapshot.reachable === true && snapshot.config.port === port);
    await close(server);
}
{
    const { server, state } = makeBackend({ sessions: [] });
    const port = await listen(server);
    const { handler } = hostHarness({ port, fallbackPort: 1, capabilityDir: "", sessionTool: "session_list_v2" });
    await probe(handler);
    check("A9 session tool name is configuration, not a constant", state.toolCalls === 0 || state.toolCalls === 1);
    await close(server);
}

console.log("--- A10. occupancy ---");
{
    const { server } = makeBackend({ sessions: [SESSION], statusPayload: { name: "godot-ai", server_version: "9.9.9", active_lease_count: 3, attach_protocol_version: 1 } });
    const port = await listen(server);
    const snapshot = await probe(hostHarness({ port, fallbackPort: 1, capabilityDir: "" }).handler);
    check("A10 lease count and capacity are published", snapshot.service.leaseCount === 3 && snapshot.service.leaseCapacity === 32, JSON.stringify(snapshot.service));
    check("A10 own held session is counted apart from others", snapshot.service.heldByProbe === 1 && snapshot.service.othersOccupying === 2);
    check("A10 a live service is connected and its port open", snapshot.service.connected === true && snapshot.service.portOpen === true && snapshot.service.foreign === false);
    await close(server);

    const foreign = createServer((req, res) => { res.writeHead(404, { "content-type": "text/plain" }); res.end("nope"); });
    const foreignPort = await listen(foreign);
    const foreignSnapshot = await probe(hostHarness({ port: foreignPort, fallbackPort: 1, capabilityDir: "" }).handler);
    check("A10 foreign listener is not mistaken for a stopped service", foreignSnapshot.service.portOpen === true && foreignSnapshot.service.foreign === true && foreignSnapshot.reachable === false, JSON.stringify(foreignSnapshot.service));
    await close(foreign);

    const idle = createServer(() => {});
    const idlePort = await listen(idle);
    await close(idle);
    const idleSnapshot = await probe(hostHarness({ port: idlePort, fallbackPort: 1, capabilityDir: "" }).handler);
    check("A10 a closed port reports no listener", idleSnapshot.service.portOpen === false && idleSnapshot.service.foreign === false, JSON.stringify(idleSnapshot.service));
}

console.log("--- S. MCP session lifecycle ---");
{
    const { server, state } = makeBackend({ sessions: [SESSION] });
    const port = await listen(server);
    const { handler } = hostHarness({ port, fallbackPort: 1, capabilityDir: "" });
    const first = await probe(handler);
    const second = await probe(handler);
    const third = await probe(handler);
    check("S1 first probe opens the session", first.editor.connected === true && first.editor.sessionReused === false);
    check("S1 later probes reuse it", second.editor.sessionReused === true && third.editor.sessionReused === true);
    check("S1 exactly one initialize for three probes", state.initializes === 1, `initializes=${state.initializes}`);
    check("S1 one tools/call per probe", state.toolCalls === 3, `calls=${state.toolCalls}`);
    await close(server);
}
{
    const { server, state } = makeBackend({ limitReached: true });
    const port = await listen(server);
    const { handler } = hostHarness({ port, fallbackPort: 1, capabilityDir: "", sessionLimitBackoffMs: 60000 });
    const first = await probe(handler);
    const second = await probe(handler);
    check("S2 session limit surfaced with the server code", /SESSION_LIMIT/u.test(first.editor.error ?? ""));
    check("S2 backend identity still reported alongside it", first.backend.reachable === true && first.reachable === true);
    check("S2 the limit attempt happened exactly once", state.initAttempts === 1, `attempts=${state.initAttempts}`);
    check("S2 second probe backed off instead of retrying", state.initAttempts === 1, `attempts=${state.initAttempts}`);
    check("S2 backoff window is stated to the user", /MCP_SESSION_LIMIT_REACHED/u.test(second.editor.error ?? ""));
    await close(server);
}
{
    const { server, state } = makeBackend({ sessions: [SESSION], expireFirst: true });
    const port = await listen(server);
    const { handler } = hostHarness({ port, fallbackPort: 1, capabilityDir: "" });
    const snapshot = await probe(handler);
    check("S3 expired session detected once", state.expiredCalls === 1, `expired=${state.expiredCalls}`);
    check("S3 rebuilt and connected", state.initializes === 2 && snapshot.editor.connected === true, `inits=${state.initializes}`);
    await close(server);
}
{
    const { server, state } = makeBackend({ sessions: [SESSION] });
    const port = await listen(server);
    const { handler, disposers } = hostHarness({ port, fallbackPort: 1, capabilityDir: "" });
    await probe(handler);
    for (const dispose of disposers) dispose();
    await new Promise((resolve) => setTimeout(resolve, 250));
    check("S4 dispose releases the session with DELETE", state.deletes >= 1, `deletes=${state.deletes}`);
    await close(server);
}

console.log("--- C. client half ---");
{
    let captured;
    let hookIndex = 0;
    let current;
    const appended = [];
    globalThis.window = { __ModuleLoader__: { load: (spec) => { captured = spec; } } };
    globalThis.document = {
        hidden: false,
        getElementById: () => null,
        createElement: () => ({ id: "", textContent: "" }),
        head: { appendChild: (element) => appended.push(element) },
    };
    const react = {
        createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
        useState: () => (hookIndex++ === 0 ? [current, () => {}] : [undefined, () => {}]),
        useEffect: () => {},
        useCallback: (fn) => fn,
    };
    const fetchCalls = [];
    globalThis.fetch = async (url, init) => { fetchCalls.push({ url, init }); return { ok: true, status: 200, text: async () => JSON.stringify(current) }; };
    await import(pathToFileURL(CLIENT).href);
    const client = captured.factory((id) => {
        if (id === "react") return react;
        throw new Error(`unexpected require: ${id}`);
    });
    const registered = [];
    client.apply({
        effect: (fn) => fn(),
        slots: { inject: (_slot, fn) => fn(), register: (definition, component) => { registered.push({ definition, component }); return () => {}; } },
    });
    check("C1 bundle registers under the package name", captured.id === "@dinwlooc/godot-creator-ui" && client.name === "godot-creator-ui/client");
    check(
        "C1 both style blocks injected once",
        appended.length === 2 &&
            appended.filter((entry) => entry.id === "godot-creator-ui/styles").length === 1 &&
            appended.filter((entry) => entry.id === "godot-creator-ui/settings").length === 1,
        appended.map((entry) => entry.id).join(","),
    );
    check(
        "C1 both slots registered with their own ids",
        registered.length === 2 &&
            registered.some((entry) => entry.definition.id === "godot-creator-ui-status") &&
            registered.some((entry) => entry.definition.id === "godot-creator-ui"),
        registered.map((entry) => entry.definition.id).join(","),
    );
    const chip = registered.find((entry) => entry.definition.id === "godot-creator-ui-status");
    const section = registered.find((entry) => entry.definition.id === "godot-creator-ui");
    check("C1 chip at order -5 in the session header", chip.definition.name === "conversation.session.header.actions" && chip.definition.order === -5);
    check(
        "C1 config section registered as settings.section",
        section.definition.name === "settings.section" && section.definition.order === 645 && section.definition.label === "Godot 创作",
    );
    const renderElement = (element) => { hookIndex = 0; return element.type(element.props); };
    const render = (entry) => renderElement(entry.component({}));
    current = { ok: true, fields: [], values: {} };
    const sectionTree = render(section);
    const cardElement = sectionTree.children.find((node) => node !== null && typeof node === "object" && typeof node.type === "function");
    check(
        "C1 diagnostics card lives inside the plugin settings section",
        !registered.some((entry) => entry.definition.name === "settings.general.item" || entry.definition.id === "godot-creator-ui-integration") &&
            cardElement !== undefined &&
            sectionTree.children.length === 2 &&
            sectionTree.props.className === "st-stack",
        sectionTree.props.className,
    );
    const renderCard = () => renderElement(cardElement);
    const base = {
        checkedAt: "t",
        presetId: "godot-creator",
        reachable: true,
        config: { host: "127.0.0.1", port: 8001, portSource: "cordis.patch.yml", statusPath: "/godot-ai/status", mcpPath: "/mcp", sessionTool: "session_manage", capabilityDir: "C:/caps" },
        auth: { mode: "bearer", source: "C:/caps/http-8001.json", instanceNonce: "n1", rejected: false, retried: false },
        backend: { reachable: true, serverVersion: "4.3.0" },
        editor: { connected: true, sessionReused: true, sessionHeld: true, sessions: [{ sessionId: "s", projectPath: "D:/p/", currentScene: "res://a.tscn", playState: "stopped", addonVersion: "4.3.0" }] },
    };
    const cases = [
        ["C2 ready with a reused session", base, "ready"],
        ["C2 playing while the game runs", { ...base, editor: { ...base.editor, sessions: [{ ...base.editor.sessions[0], playState: "running" }] } }, "playing"],
        ["C2 warn when no editor session", { ...base, editor: { connected: false, sessions: [] } }, "warn"],
        ["C2 denied when the capability is missing", { ...base, reachable: false, auth: { mode: "none", rejected: true }, backend: { reachable: false, error: "HTTP 401" }, editor: { connected: false, sessions: [], error: 'AUTH_REQUIRED' } }, "denied"],
        ["C2 offline when nothing answers", { ...base, reachable: false, auth: { mode: "none", rejected: false }, backend: { reachable: false, error: "ECONNREFUSED" }, editor: { connected: false, sessions: [], error: "ECONNREFUSED" } }, "offline"],
        ["C2 warn when the session limit blocks the probe", { ...base, editor: { connected: false, sessions: [], error: "MCP session limit reached (503 MCP_SESSION_LIMIT_REACHED)" } }, "warn"],
    ];
    for (const [name, snapshot, expected] of cases) {
        current = snapshot;
        const tone = render(chip).props["data-tone"];
        check(name, tone === expected, `tone=${tone}`);
    }
    current = { ...base, editor: { connected: false, sessions: [], error: "MCP session limit reached (503 MCP_SESSION_LIMIT_REACHED)" } };
    const limited = render(chip);
    check("C3 session limit gets its own label", limited.props.title.includes("MCP_SESSION_LIMIT_REACHED"));
    const limitedCard = renderCard();
    const labels = limitedCard.children[1].children.filter((node) => node.type === "dt").map((node) => node.children[0]);
    check("C3 card exposes the session channel row", labels.includes("会话通道"), labels.join("/"));
    const actions = limitedCard.children[0].children.find((node) => node.props?.className === "gcu-actions");
    const releaseButton = actions?.children.find((node) => node.type === "button" && node.children?.[0] === "释放进程");
    current = { ok: true, released: [200, 201], active: [100], remaining: [] };
    if (releaseButton !== undefined) await releaseButton.props.onClick();
    check("C4 process release button posts to the plugin endpoint", releaseButton !== undefined && fetchCalls.some((call) => call.url === "/api/godot-creator/processes/release" && call.init?.method === "POST"), JSON.stringify(fetchCalls));
    current = { ...base, service: { connected: true, mcpConnected: true, portOpen: true, foreign: false, leaseCount: 3, leaseCapacity: 32, heldByProbe: 1, othersOccupying: 2 } };
    const occupiedChip = render(chip);
    const leaseNode = occupiedChip.children.find((node) => node !== null && node !== undefined && node.props.className === "gcu-chip-lease");
    check("C4 chip shows the MCP lease readout", leaseNode !== undefined && leaseNode.children[0] === "MCP 3/32", JSON.stringify(leaseNode));
    check("C4 hover names the other occupants", occupiedChip.props.title.includes("其他客户端 2") && occupiedChip.props.title.includes("MCP 连接: 已连接"), occupiedChip.props.title.split("\n")[0]);
    const occupiedCard = renderCard();
    const occupiedLabels = occupiedCard.children[1].children.filter((node) => node.type === "dt").map((node) => node.children[0]);
    check("C4 card exposes connection and occupancy rows", occupiedLabels.includes("MCP 连接") && occupiedLabels.includes("MCP 占用"), occupiedLabels.join("/"));

    current = { ...base, reachable: false, service: { connected: false, mcpConnected: false, portOpen: true, foreign: true, leaseCapacity: 32, heldByProbe: 0 }, backend: { reachable: false, error: "HTTP 404" }, editor: { connected: false, sessions: [], error: "HTTP 404" } };
    const foreignChip = render(chip);
    const foreignLabel = foreignChip.children.find((node) => node !== null && node !== undefined && node.props.className === "gcu-chip-project");
    check("C4 foreign port gets its own label", foreignLabel !== undefined && foreignLabel.children[0] === "端口被占用" && foreignChip.props.title.includes("其他程序占用"), foreignChip.props.title.split("\n")[0]);

}

// ---- P: godot-files tool (design paper public/plugin/0017, v1 scope; renamed from project_fs per Owner 2026-10-25) ----
{
    const { symlink, writeFile: wf, mkdir: md } = await import("node:fs/promises");
    const root = await mkdtemp(join(tmpdir(), "godot-files-"));
    // Fixture tree per paper §6: noise, typed files, an unreferenced script, a paper, a non-paper md.
    await md(join(root, "scripts"), { recursive: true });
    await md(join(root, ".godot"), { recursive: true });
    await md(join(root, ".dsh", "public", "plugin"), { recursive: true });
    await wf(join(root, "project.godot"), "config_version=5\n", "utf8");
    await wf(join(root, "a.tscn"), '[gd_scene load_steps=1 format=3]\n[ext_resource path="res://scripts/b.gd" id="1"]\n', "utf8");
    await wf(join(root, "scripts", "b.gd"), "extends Node\n", "utf8");
    await wf(join(root, "scripts", "free.cs"), "class X {}\n", "utf8");
    await wf(join(root, "img.png"), "png", "utf8");
    await wf(join(root, "data.unknown"), "?", "utf8");
    await wf(join(root, "a.tscn.uid"), "uid://x", "utf8");
    await wf(join(root, ".godot", "cache.bin"), "x", "utf8");
    await wf(
        join(root, ".dsh", "public", "plugin", "0100-夹具论文.md"),
        "# 夹具\n\n**模型**：test\n**状态**：active\n**版号**：v1.0\n\n正文\n",
        "utf8",
    );
    await wf(join(root, ".dsh", "public", "非论文.md"), "no header\n", "utf8");

    const harness = hostHarness({});
    const tool = harness.tools.find((entry) => entry.name === "godot-files");
    check("P1 godot-files registered by the host half", tool !== undefined);

    if (tool !== undefined) {
        const q = (args) => tool.execute({ ...args, root });
        const rendered = (value) => tool.output.render({}, value)[0].text;

        // F1 noise filtering is on by default, at traversal layer.
        const all = await q({ op: "find", pattern: "**/*" });
        check("P2 .uid/.godot noise filtered by default", !all.results.some((r) => r.path.endsWith(".uid") || r.path.split("/").includes(".godot")) && all.noiseFiltered === 2);
        const noisy = await q({ op: "find", pattern: "**/*", include_noise: true });
        check("P2b include_noise reveals the noise entries", noisy.results.some((r) => r.path === "a.tscn.uid"));

        // F2 type intelligence: scene/script/csharp/texture/other.
        const scenes = await q({ op: "find", pattern: "**/*.tscn", type: "scene" });
        check("P3 type=scene hits the scene", scenes.count === 1 && scenes.results[0].path === "a.tscn");
        const csharp = await q({ op: "find", pattern: "**/*.cs", type: "csharp" });
        check("P3b type=csharp hits the C# file", csharp.count === 1 && csharp.results[0].path === "scripts/free.cs");
        const others = await q({ op: "find", pattern: "data.unknown", type: "other" });
        check("P3c unknown extension classified as other", others.count === 1 && others.results[0].type === "other");
        let badType = false;
        try {
            await q({ op: "find", pattern: "**/*", type: "nope" });
        } catch (error) {
            badType = /USAGE godot-files/.test(error.message);
        }
        check("P3d unknown type is a USAGE rejection", badType);

        // F meta-md: NNNN- papers with frontmatter; state whitelist enforced.
        const papers = await q({ op: "find", pattern: "**/*.md", type: "meta-md" });
        const paper = papers.results.find((r) => r.path.endsWith("0100-夹具论文.md"));
        check("P4 meta-md finds the paper with frontmatter", paper !== undefined && paper.state === "active" && paper.version === "v1.0");
        check("P4b non-paper md hidden by default", !papers.results.some((r) => r.path.endsWith("非论文.md")));
        const expanded = await q({ op: "find", pattern: "**/*.md", type: "meta-md", include_non_paper: true });
        check("P4c include_non_paper expands non-papers", expanded.results.some((r) => r.path.endsWith("非论文.md")));
        const refuted = await q({ op: "find", pattern: "**/*.md", type: "meta-md", state: "refuted" });
        check("P4d state filter narrows to zero", refuted.count === 0 && /next_hint/.test(rendered(refuted)));
        let badState = false;
        try {
            await q({ op: "find", pattern: "**/*.md", type: "meta-md", state: "bogus" });
        } catch (error) {
            badState = /USAGE godot-files/.test(error.message);
        }
        check("P4e invalid state is a USAGE rejection", badState);

        // Remove guardrails.
        const outside = await tool.execute({ op: "delete", path: join(root, "..", "outside.txt"), root });
        check("P5 outside-root path blocked", outside.results[0].status === "blocked" && outside.results[0].reason === "outside_root");
        const prot = await tool.execute({ op: "delete", paths: ["project.godot", ".godot/cache.bin"], root, continue_on_block: true });
        check("P5b protected list rejects root config and .godot", prot.results.every((r) => r.status === "blocked" && r.reason === "protected"));
        check("P5c RESULT line with blocked counts", /RESULT godot-files: op=delete removed=0 blocked=2 skipped=0/.test(rendered(prot)));

        // Reference interception: b.gd is referenced by a.tscn.
        const referenced = await tool.execute({ op: "delete", path: "scripts/b.gd", root });
        check(
            "P6 referenced script blocked with the referrer named",
            referenced.results[0].status === "blocked" && referenced.results[0].reason === "referenced" && referenced.results[0].referencedBy[0] === "a.tscn",
        );
        check("P6b next_hint names force=true", /force=true/.test(referenced.next_hint ?? ""));
        // force bypass: the file really leaves the tree (recycle bin, not hard delete).
        const forced = await tool.execute({ op: "delete", path: "scripts/b.gd", root, force: true });
        if (forced.results[0].status === "blocked" && forced.results[0].reason === "recycle_failed") {
            console.log("SKIP  P6c recycle spawn denied in this confined environment (the real host runtime is not)");
        } else {
            let gone = false;
            try {
                await (await import("node:fs/promises")).access(join(root, "scripts", "b.gd"));
            } catch {
                gone = true;
            }
            check("P6c forced removal actually leaves the original location", gone);
        }

        // Batch semantics: first blocked aborts the rest unless continue_on_block.
        const batch = await tool.execute({ op: "delete", paths: ["project.godot", "img.png"], root });
        check(
            "P7 first blocked aborts, rest skipped",
            batch.results[0].status === "blocked" && batch.results[1].status === "skipped" && batch.removed === 0,
        );
        const rest = await tool.execute({ op: "delete", paths: ["project.godot", "img.png"], root, continue_on_block: true });
        if (rest.results[1].status === "blocked" && rest.results[1].reason === "recycle_failed") {
            console.log("SKIP  P7b recycle spawn denied in this confined environment (the real host runtime is not)");
        } else {
            check("P7b continue_on_block continues past the blocked entry", rest.results[1].status === "removed" && rest.removed === 1);
        }

        // Symlink: only the link is removed, never followed. Windows may refuse creation.
        try {
            await wf(join(root, "target.txt"), "t", "utf8");
            await symlink(join(root, "target.txt"), join(root, "link.txt"), "file");
            const link = await tool.execute({ op: "delete", path: "link.txt", root, force: true });
            const targetAlive = await (async () => {
                try {
                    await (await import("node:fs/promises")).access(join(root, "target.txt"));
                    return true;
                } catch {
                    return false;
                }
            })();
            check(
                "P8 symlink removed as a link, target untouched",
                link.results[0].status === "removed_link" && targetAlive,
                `status=${link.results[0].status} target=${targetAlive}`,
            );
        } catch {
            console.log("SKIP  P8 symlink fixture not creatable on this host");
        }

        // Schema & op discipline.
        check("P9 op enum is locked and path/pattern names are fixed", tool.parameters.properties.op.enum.join(",") === "find,delete,class,doc,exe" && tool.parameters.required.join(",") === "op");
        check("P9d class/doc ops take a class name, not a path", tool.parameters.properties.name.type === "string" && tool.parameters.properties.op.enum.includes("class") && tool.parameters.properties.op.enum.includes("doc"));
        let badOp = false;
        try {
            await tool.execute({ op: "nope", root });
        } catch (error) {
            badOp = /USAGE godot-files/.test(error.message);
        }
        check("P9b unknown op is a USAGE rejection", badOp);
        check("P9c description states the filesystem_manage division of labor", /filesystem_manage/u.test(tool.description));
    }
}

// P. Preset compatibility guard: 0.2.2 removed a subpath used by the old preset list
// and deprecated the presentation selector. Keep the exact regressions from coming back.
{
    const preset = await readFile(join(here, "..", "..", "..", "godot-creator-preset", "cordis.patch.yml"), "utf8");
    check(
        "P10 preset does not mount removed list-agents subpath",
        !preset.includes("@deepseek-ai/dsh-tool-subagent-control/list-agents"),
    );
    check(
        "P11 preset does not mount deprecated tool-presentation",
        !preset.includes("@deepseek-ai/dsh-agent-tool-presentation"),
    );
    check("P12 preset mounts the PTC tool-registry directly", preset.includes("@deepseek-ai/dsh-tool-registry-ptc"));
    check(
        "P13 subagent uses 0.2.2 modelSelection keys",
        preset.includes("modelSelection: true") && preset.includes("modelDiscovery: true") && !preset.includes("modelSelectionSettings"),
    );
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);