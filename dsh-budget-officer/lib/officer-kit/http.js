// Officer integration kit - same-origin HTTP control plane helpers and SSE hub.
export function sendJson(response, status, value) {
    const body = JSON.stringify(value);
    response.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'content-length': Buffer.byteLength(body),
    });
    response.end(body);
}

export function assertTrustedRequest(request) {
    const headers = request && request.headers ? request.headers : {};
    const origin = headers.origin;
    if (origin === undefined) return;
    if (typeof origin !== 'string' || origin === '' || origin === 'null') throw new Error('cross-origin requests are not allowed');
    const host = headers.host;
    if (typeof host !== 'string' || host === '') throw new Error('cross-origin requests are not allowed');
    let parsed;
    try { parsed = new URL(origin); } catch { throw new Error('cross-origin requests are not allowed'); }
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.host !== host) {
        throw new Error('cross-origin requests are not allowed');
    }
}

export function rejectCrossOrigin(request, response) {
    try {
        assertTrustedRequest(request);
        return false;
    } catch (error) {
        sendJson(response, 403, { ok: false, error: String(error && error.message ? error.message : error) });
        return true;
    }
}

export function readJsonBody(request, limit = 64 * 1024) {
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

export function sendJsonError(response, status, error, extra = {}) {
    const message = error && error.message ? error.message : String(error);
    sendJson(response, status, { ok: false, error: message, ...extra });
}

/** Shared SSE hub: one text/event-stream endpoint per officer. */
export function createSseHub({ eventName = 'overview' } = {}) {
    const clients = new Set();
    function writeAll(payload = {}) {
        const frame = 'event: ' + eventName + '\ndata: ' + JSON.stringify(payload) + '\n\n';
        for (const response of [...clients]) {
            try { response.write(frame); } catch { clients.delete(response); }
        }
    }
    return {
        broadcast(payload = {}) { writeAll(payload); },
        attach(response) {
            clients.add(response);
            const cleanup = () => { clients.delete(response); };
            if (typeof response.on === 'function') {
                response.on('close', cleanup);
                response.on('error', cleanup);
            }
            try { response.write(': connected\n\n'); } catch { cleanup(); }
        },
        close() {
            for (const response of [...clients]) {
                try { if (typeof response.end === 'function') response.end(); } catch { /* best effort */ }
                clients.delete(response);
            }
        },
        size() { return clients.size; },
    };
}

export function registerExactRoute(webServer, disposers, path, handler, auth = 'required') {
    const dispose = webServer.register({ kind: 'exact', path, handler, auth });
    if (Array.isArray(disposers)) disposers.push(dispose);
    return dispose;
}
