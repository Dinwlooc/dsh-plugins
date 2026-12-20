// Web routes for the Security Officer conversation-view panel.
import { unifiedChecks, runSecurityUpdate, scanUpdates } from './update.js';
import { buildReleaseNotes } from './release-notes.js';

function sendJson(response, status, value) {
    const body = JSON.stringify(value);
    response.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'content-length': Buffer.byteLength(body),
    });
    response.end(body);
}

function readJsonBody(request, limit = 64 * 1024) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        request.on('data', (chunk) => {
            size += chunk.length;
            if (size > limit) { reject(new Error('body too large')); request.destroy(); return; }
            chunks.push(chunk);
        });
        request.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8').trim();
            if (text === '') return resolve({});
            try { resolve(JSON.parse(text)); } catch { reject(new Error('invalid JSON body')); }
        });
        request.on('error', reject);
    });
}

export function createDashboardActions({ state, getPluginManager, runtimeProvider, env = process.env, envProvider, scanState, serviceProbe }) {
    const resolveEnv = () => (typeof envProvider === 'function' ? envProvider() : env);
    let lastUpdate = null;
    const eventClients = new Set();
    function broadcast() {
        const payload = 'event: overview\ndata: ' + JSON.stringify({ at: Date.now() }) + '\n\n';
        for (const response of [...eventClients]) {
            try { response.write(payload); }
            catch { eventClients.delete(response); }
        }
    }
    function attachEventClient(response) {
        eventClients.add(response);
        const cleanup = () => { eventClients.delete(response); };
        if (typeof response.on === 'function') {
            response.on('close', cleanup);
            response.on('error', cleanup);
        }
        try { response.write(': connected\n\n'); } catch { cleanup(); }
    }
    function closeEventClients() {
        for (const response of [...eventClients]) {
            try { if (typeof response.end === 'function') response.end(); } catch { /* best effort */ }
            eventClients.delete(response);
        }
    }
    function invalidate() {
        if (scanState) scanState.checkedAt = 0;
        broadcast();
    }
    function kickVersionScan(manager) {
        const ttl = Number(state.config.updateCheckTtlSeconds);
        if (!scanState || !(ttl > 0) || !manager || typeof manager.listBundles !== 'function' || typeof manager.listVersions !== 'function') return;
        if (scanState.pending) return;
        if (scanState.scan && scanState.checkedAt) return;
        scanState.pending = (async () => {
            try {
                const scan = await scanUpdates(manager, {
                    includePrerelease: state.config.includePrerelease === true,
                    onProgress: (partial) => { scanState.scan = partial; },
                });
                if (scan.ok) scanState.scan = scan;
            } catch { /* keep the previous scan */ }
            finally {
                scanState.checkedAt = Date.now();
                scanState.pending = null;
                broadcast();
            }
        })();
    }
    async function overview() {
        const manager = getPluginManager();
        // Version lookup is remote and slow; never block the cached/local overview on it.
        kickVersionScan(manager);
        const checks = await unifiedChecks({ pluginManager: manager, config: state.config, env: resolveEnv(), runtimeProvider, updateScan: scanState ? scanState.scan : undefined, serviceProbe });
        return {
            ok: checks.ok,
            schema: 'dsh-security-officer/overview@1',
            capturedAt: new Date().toISOString(),
            checks,
            lastUpdate,
            versionScan: {
                pending: Boolean(scanState && scanState.pending),
                checkedAt: scanState && scanState.checkedAt ? new Date(scanState.checkedAt).toISOString() : null,
                ttlSeconds: Number(state.config.updateCheckTtlSeconds) || 0,
                hasScan: Boolean(scanState && scanState.scan),
            },
        };
    }
    async function perform(action) {
        if (scanState && scanState.pending) {
            try { await scanState.pending; } catch { /* background scan best effort */ }
        }
        const result = await runSecurityUpdate({ action, pluginManager: getPluginManager(), config: state.config, env: resolveEnv(), runtimeProvider, scanState, serviceProbe });
        if (action === 'scan' || action === 'update' || action === 'full') {
            lastUpdate = {
                action,
                capturedAt: result.capturedAt,
                ok: result.ok === true,
                error: result.error ?? null,
                scanSummary: result.scan && result.scan.summary ? result.scan.summary : null,
                updateSummary: result.updates && result.updates.summary ? result.updates.summary : null,
            };
        }
        broadcast();
        return result;
    }
    async function releaseNotes(options = {}) {
        return buildReleaseNotes({
            force: options.force === true,
            env: resolveEnv(),
        });
    }
    return { overview, perform, releaseNotes, attachEventClient, closeEventClients, invalidate, broadcast };
}

export function mountRoutes(webServer, actions) {
    const disposers = [];
    disposers.push(webServer.register({
        kind: 'exact',
        path: '/security-officer/api/overview',
        handler: async (request, response) => {
            if (request.method !== 'GET') {
                response.writeHead(405, { allow: 'GET' });
                response.end();
                return;
            }
            try { sendJson(response, 200, await actions.overview()); }
            catch (error) { sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error) }); }
        },
    }));
    disposers.push(webServer.register({
        kind: 'exact',
        path: '/security-officer/api/update',
        handler: async (request, response) => {
            if (request.method !== 'POST') {
                response.writeHead(405, { allow: 'POST' });
                response.end();
                return;
            }
            let body;
            try { body = await readJsonBody(request); }
            catch (error) { sendJson(response, 400, { ok: false, error: String(error && error.message ? error.message : error) }); return; }
            const action = typeof body.action === 'string' ? body.action : 'scan';
            if (!['scan', 'update', 'check', 'full'].includes(action)) {
                sendJson(response, 400, { ok: false, error: 'unsupported update action: ' + action });
                return;
            }
            try { sendJson(response, 200, await actions.perform(action)); }
            catch (error) { sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error) }); }
        },
    }));
    disposers.push(webServer.register({
        kind: 'exact',
        path: '/security-officer/api/release-notes',
        handler: async (request, response) => {
            if (request.method !== 'GET') {
                response.writeHead(405, { allow: 'GET' });
                response.end();
                return;
            }
            try {
                const url = new URL(request.url || '/', 'http://localhost');
                const report = await actions.releaseNotes({ force: url.searchParams.get('force') === '1' });
                sendJson(response, 200, report);
            } catch (error) {
                sendJson(response, 502, { ok: false, error: 'release notes unavailable', detail: String(error && error.message ? error.message : error) });
            }
        },
    }));
    disposers.push(webServer.register({
        kind: 'exact',
        path: '/security-officer/api/events',
        handler: (request, response) => {
            if (request.method !== 'GET') {
                response.writeHead(405, { allow: 'GET' });
                response.end();
                return;
            }
            response.writeHead(200, {
                'content-type': 'text/event-stream; charset=utf-8',
                'cache-control': 'no-cache, no-transform',
                connection: 'keep-alive',
            });
            if (typeof response.flushHeaders === 'function') response.flushHeaders();
            if (actions && typeof actions.attachEventClient === 'function') actions.attachEventClient(response);
        },
    }));
    disposers.push(() => { if (actions && typeof actions.closeEventClients === 'function') actions.closeEventClients(); });
    return disposers;
}
