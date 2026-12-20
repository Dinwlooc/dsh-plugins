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
    const probe = { kind: 'service', name: expected.name, available: true, missingMethods };
    if (expected.name === 'defend') {
        probe.rulePackVersion = typeof service.rulePackVersion === 'string' ? service.rulePackVersion : null;
        probe.scannerIds = Array.isArray(service.scannerIds) ? service.scannerIds.map(String) : null;
    }
    return probe;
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
    };
    if (Array.isArray(descriptor.tools)) summary.tools = [...descriptor.tools];
    if (Array.isArray(descriptor.routes)) summary.routes = [...descriptor.routes];
    if (Array.isArray(descriptor.slots)) summary.slots = [...descriptor.slots];
    if (Array.isArray(descriptor.rpc)) summary.rpc = [...descriptor.rpc];
    if (descriptor.service) summary.service = { name: descriptor.service.name, methods: [...descriptor.service.methods] };
    return summary;
}
