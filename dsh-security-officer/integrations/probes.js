// Compatibility probes for host services and tool surfaces.
import { RUNTIME_ALIASES } from './descriptors.js';

function runtimeNamesFor(name) {
    const aliases = Object.prototype.hasOwnProperty.call(RUNTIME_ALIASES, name) ? RUNTIME_ALIASES[name] : [];
    return [name, ...aliases];
}

export function runtimeState(runtime, name) {
    if (!runtime || typeof runtime !== 'object') return 'unknown';
    const names = runtimeNamesFor(name);
    if (Array.isArray(runtime.healthy) && names.some((candidate) => runtime.healthy.includes(candidate))) return 'healthy';
    if (Array.isArray(runtime.waiting) && runtime.waiting.some((item) => item && names.includes(item.name))) return 'waiting';
    if (Array.isArray(runtime.unhealthy) && runtime.unhealthy.some((item) => item && names.includes(item.name))) return 'unhealthy';
    if (Array.isArray(runtime.stopped) && names.some((candidate) => runtime.stopped.includes(candidate))) return 'stopped';
    return 'unknown';
}

export function probeService(descriptor, serviceProbe) {
    if (!descriptor || !descriptor.service) return null;
    const expected = descriptor.service;
    let service = undefined;
    if (typeof serviceProbe === 'function') {
        try { service = serviceProbe(expected.name); } catch { service = undefined; }
    }
    if (!service || typeof service !== 'object') {
        return { kind: 'service', name: expected.name, available: false, missingMethods: [...expected.methods] };
    }
    const missingMethods = expected.methods.filter((method) => typeof service[method] !== 'function');
    return { kind: 'service', name: expected.name, available: true, missingMethods };
}

export function probeTools(descriptor, serviceProbe) {
    if (!descriptor || !Array.isArray(descriptor.tools) || descriptor.tools.length === 0) return null;
    let service = undefined;
    if (typeof serviceProbe === 'function') {
        try { service = serviceProbe('tools'); } catch { service = undefined; }
    }
    if (!service || typeof service !== 'object' || typeof service.get !== 'function') {
        return { kind: 'tools', available: false, missingTools: [...descriptor.tools] };
    }
    const missingTools = descriptor.tools.filter((name) => {
        try { return service.get(name) === undefined; } catch { return true; }
    });
    return { kind: 'tools', available: true, missingTools };
}
export function adapterSummary(descriptor) {
    if (!descriptor) return null;
    const summary = {
        capability: descriptor.capability,
        mode: descriptor.mode ?? 'matrix',
        surface: descriptor.surface,
        testedVersion: descriptor.testedVersion ?? null,
        maturity: ['stable', 'experimental', 'deprecated'].includes(descriptor.maturity) ? descriptor.maturity : 'stable',
        origin: descriptor.origin === 'patch' ? 'patch' : 'builtin',
    };
    if (descriptor.maturityNote && typeof descriptor.maturityNote === 'object' && !Array.isArray(descriptor.maturityNote)) {
        summary.maturityNote = { zh: String(descriptor.maturityNote.zh ?? descriptor.maturityNote.en ?? ''), en: String(descriptor.maturityNote.en ?? descriptor.maturityNote.zh ?? '') };
    } else if (typeof descriptor.maturityNote === 'string' && descriptor.maturityNote !== '') {
        summary.maturityNote = descriptor.maturityNote;
    }
    if (descriptor.display && typeof descriptor.display === 'object' && !Array.isArray(descriptor.display)) {
        summary.display = JSON.parse(JSON.stringify(descriptor.display));
    }
    if (typeof descriptor.patchId === 'string') summary.patchId = descriptor.patchId;
    if (typeof descriptor.collector === 'string') summary.collector = descriptor.collector;
    if (Array.isArray(descriptor.tools)) summary.tools = [...descriptor.tools];
    if (Array.isArray(descriptor.routes)) summary.routes = [...descriptor.routes];
    if (Array.isArray(descriptor.slots)) summary.slots = [...descriptor.slots];
    if (Array.isArray(descriptor.rpc)) summary.rpc = [...descriptor.rpc];
    if (Array.isArray(descriptor.actions)) summary.actions = descriptor.actions.map((action) => ({ ...action }));
    if (descriptor.service) summary.service = { name: descriptor.service.name, methods: [...descriptor.service.methods] };
    return summary;
}
