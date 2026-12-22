// Officer integration kit - host facade: runtime env, service probe, tool and panel registration.
import path from 'node:path';

export function resolveRuntimeEnv(ctx, baseEnv = process.env) {
    const env = { ...(baseEnv && typeof baseEnv === 'object' ? baseEnv : {}) };
    let profileContext;
    try { profileContext = typeof ctx?.get === 'function' ? ctx.get('profileContext') : undefined; } catch { profileContext = undefined; }
    const dir = profileContext && typeof profileContext.dir === 'string' ? profileContext.dir : '';
    if (dir !== '') {
        env.DSH_PROFILE_DIR = dir;
        if (!env.DSH_HOME) env.DSH_HOME = path.resolve(dir, '..', '..');
    }
    return env;
}

export function serviceProbeOf(ctx, overrides = {}) {
    return (serviceName) => {
        if (Object.prototype.hasOwnProperty.call(overrides, serviceName)) {
            try { return overrides[serviceName]; } catch { return undefined; }
        }
        if (serviceName === 'tools' && ctx && typeof ctx.tools === 'object' && ctx.tools !== null) {
            try { return ctx.tools; } catch { /* fall through */ }
        }
        try { return typeof ctx?.get === 'function' ? ctx.get(serviceName) : undefined; } catch { return undefined; }
    };
}

export function registerOwnedTool(ctx, tool, label) {
    if (typeof ctx?.effect === 'function') return ctx.effect(() => ctx.tools.register(tool), label || ('officer-kit: ' + tool.name));
    return ctx.tools.register(tool);
}

export function mountOfficerPanel(ctx, { name, inject = ['webServer'], mountRoutes, label = 'officer-kit: panel routes' }) {
    if (typeof ctx?.plugin !== 'function') return false;
    ctx.plugin({
        name,
        inject,
        apply: (wctx) => {
            wctx.effect(() => {
                const disposers = typeof mountRoutes === 'function' ? mountRoutes(wctx.webServer) : [];
                return () => {
                    for (const dispose of Array.isArray(disposers) ? disposers : []) {
                        try { if (typeof dispose === 'function') dispose(); } catch { /* best effort */ }
                    }
                };
            }, label);
        },
    });
    return true;
}
