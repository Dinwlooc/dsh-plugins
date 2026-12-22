// Officer integration kit - shared integration contributor probes and compatibility states.
import { redactSecrets } from './diagnostics.js';
export const COMPATIBILITY_STATES = Object.freeze(['missing', 'disabled', 'pending', 'compatible', 'degraded', 'mismatch', 'unhealthy', 'unverified']);
export const ADAPTER_MATURITY = Object.freeze(['stable', 'experimental', 'deprecated']);
export const ADAPTER_ORIGINS = Object.freeze(['builtin', 'patch']);

export function normalizeAdapterDescriptor(descriptor) {
    const source = descriptor && typeof descriptor === 'object' && !Array.isArray(descriptor) ? descriptor : {};
    const out = { ...source };
    out.maturity = ADAPTER_MATURITY.includes(source.maturity) ? source.maturity : 'stable';
    out.origin = ADAPTER_ORIGINS.includes(source.origin) ? source.origin : 'builtin';
    if (source.maturityNote && typeof source.maturityNote === 'object' && !Array.isArray(source.maturityNote)) {
        out.maturityNote = {
            zh: redactSecrets(source.maturityNote.zh ?? source.maturityNote.en ?? '', 240),
            en: redactSecrets(source.maturityNote.en ?? source.maturityNote.zh ?? '', 240),
        };
    } else if (typeof source.maturityNote === 'string' && source.maturityNote.trim() !== '') {
        const text = redactSecrets(source.maturityNote.trim(), 240);
        out.maturityNote = { zh: text, en: text };
    } else {
        delete out.maturityNote;
    }
    return out;
}

export function probeService(serviceProbe, name, requiredMethods = []) {
    let service;
    if (typeof serviceProbe === 'function') {
        try { service = serviceProbe(name); } catch { service = undefined; }
    }
    const expected = Array.isArray(requiredMethods) ? requiredMethods : [];
    if (!service || typeof service !== 'object') {
        return { kind: 'service', name, available: false, compatible: false, missingMethods: [...expected], reason: name + ' service unavailable' };
    }
    const missingMethods = expected.filter((method) => typeof service[method] !== 'function');
    return {
        kind: 'service', name, available: true, compatible: missingMethods.length === 0,
        missingMethods, reason: missingMethods.length === 0 ? '' : name + ' missing method(s): ' + missingMethods.join(', '),
    };
}

/** Resolve a live host service separately from serializable probe results. */
export function resolveService(serviceProbe, name) {
    if (typeof serviceProbe !== 'function') return null;
    try {
        const service = serviceProbe(name);
        return service && typeof service === 'object' ? service : null;
    } catch { return null; }
}

export function probeTools(serviceProbe, toolNames = []) {
    const expected = Array.isArray(toolNames) ? toolNames : [];
    let service;
    if (typeof serviceProbe === 'function') {
        try { service = serviceProbe('tools'); } catch { service = undefined; }
    }
    if (!service || typeof service !== 'object' || typeof service.get !== 'function') {
        return { kind: 'tools', available: false, compatible: false, missingTools: [...expected] };
    }
    const missingTools = expected.filter((name) => {
        try { return service.get(name) === undefined; } catch { return true; }
    });
    return { kind: 'tools', available: true, compatible: missingTools.length === 0, missingTools };
}

export function deriveCompatibility({ installed = false, enabled = false, runtimeState = 'unknown', serviceProbe = null, toolProbe = null, dataIncompatible = false } = {}) {
    if (!installed) return 'missing';
    if (!enabled) return 'disabled';
    if (dataIncompatible) return 'mismatch';
    if (serviceProbe) {
        if (serviceProbe.available && serviceProbe.missingMethods.length === 0) {
            if (toolProbe && !(toolProbe.available && toolProbe.missingTools.length === 0)) return 'mismatch';
            return 'compatible';
        }
        if (!serviceProbe.available && (runtimeState === 'waiting' || runtimeState === 'unknown')) return 'pending';
        return 'mismatch';
    }
    if (toolProbe) return toolProbe.available && toolProbe.missingTools.length === 0 ? 'compatible' : 'mismatch';
    if (runtimeState === 'healthy') return 'compatible';
    if (runtimeState === 'waiting' || runtimeState === 'unknown') return 'unverified';
    if (runtimeState === 'unhealthy' || runtimeState === 'stopped') return 'unhealthy';
    return 'unverified';
}
