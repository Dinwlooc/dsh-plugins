// Internal runtime-health collector. Reads the live Cordis registry and fiber
// status transitions; adapted from dsh-xray lib/collect/runtime.js and the
// health() classification in lib/model.js (MIT, Copyright (c) 2026 alloevil).
// The classification is structural (fiber state/error), not heuristic.

export const STATE_NAMES = Object.freeze(['PENDING', 'LOADING', 'ACTIVE', 'FAILED', 'DISPOSED', 'UNLOADING']);
export const TRANSITION_LIMIT = 20;

export function stateName(state) {
    if (typeof state === 'string') return state;
    return STATE_NAMES[state] ?? String(state);
}

export function injectNames(inject) {
    if (!inject) return [];
    if (Array.isArray(inject)) return inject.map((name) => String(name));
    const names = new Set();
    for (let proto = inject; proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
        for (const key of Object.keys(proto)) names.add(key);
    }
    return [...names];
}

function fiberInfo(fiber) {
    const info = { uid: null, state: null, error: null };
    try { info.uid = fiber.uid ?? null; } catch { info.error = 'uid unreadable'; }
    try { info.state = stateName(fiber.state); } catch (error) { info.error = 'state unreadable: ' + String(error && error.message ? error.message : error); }
    try {
        if (fiber.error) info.error = String(fiber.error && fiber.error.message ? fiber.error.message : fiber.error);
    } catch { /* error getter failed: keep prior value */ }
    return info;
}

export function createTransitionTracker(ctx, limit = TRANSITION_LIMIT) {
    const transitions = new Map();
    let off = null;
    if (ctx && typeof ctx.on === 'function') {
        try {
            off = ctx.on('internal/status', (fiber) => {
                try {
                    const key = fiber && fiber.name ? String(fiber.name) : 'unknown';
                    if (!transitions.has(key)) transitions.set(key, []);
                    const log = transitions.get(key);
                    log.push({ state: stateName(fiber && fiber.state), at: Date.now() });
                    while (log.length > limit) log.shift();
                } catch { /* never break the host on a diagnostic path */ }
            });
        } catch { off = null; }
    }
    return {
        transitions,
        dispose() {
            try { if (typeof off === 'function') off(); } catch { /* already disposed */ }
            transitions.clear();
        },
    };
}

export function collectRuntimeHealth(ctx, transitions = new Map(), now = new Date()) {
    const plugins = [];
    try {
        const registry = ctx && ctx.registry;
        const values = registry && typeof registry.values === 'function' ? registry.values() : [];
        for (const runtime of values) {
            let name = null;
            try {
                const candidate = runtime.name || runtime.callback?.name || null;
                name = candidate === null || candidate === undefined ? null : String(candidate).trim();
            } catch { /* unreadable runtime name */ }
            let inject = [];
            try { inject = injectNames(runtime.callback?.inject); } catch { /* unreadable inject */ }
            let fibers = [];
            try { fibers = [...(runtime.fibers || [])].map(fiberInfo); } catch { /* unreadable fibers */ }
            if (name !== null && name !== '') plugins.push({ name, inject, fibers });
        }
    } catch { /* registry unavailable */ }
    const healthy = [];
    const waiting = [];
    const unhealthy = [];
    const stopped = [];
    for (const plugin of plugins) {
        const bad = plugin.fibers.some((fiber) => fiber.error || fiber.state === 'FAILED');
        const pending = plugin.fibers.some((fiber) => fiber.state === 'PENDING' || fiber.state === 'LOADING' || fiber.state === 'UNLOADING');
        const allDisposed = plugin.fibers.length > 0 && plugin.fibers.every((fiber) => fiber.state === 'DISPOSED');
        if (bad) {
            unhealthy.push({ name: plugin.name, fibers: plugin.fibers, transitions: transitions?.get?.(plugin.name) ?? [] });
        } else if (pending) {
            waiting.push({ name: plugin.name, inject: plugin.inject });
        } else if (allDisposed) {
            stopped.push(plugin.name);
        } else {
            healthy.push(plugin.name);
        }
    }
    const fiberCount = plugins.reduce((sum, plugin) => sum + plugin.fibers.length, 0);
    return {
        schema: 'dsh-security-officer/runtime-health@1',
        capturedAt: now.toISOString(),
        healthy,
        waiting,
        unhealthy,
        stopped,
        summary: {
            plugins: plugins.length,
            fibers: fiberCount,
            healthy: healthy.length,
            waiting: waiting.length,
            unhealthy: unhealthy.length,
            stopped: stopped.length,
        },
    };
}
