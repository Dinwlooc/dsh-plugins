// Thin compatibility descriptors for the watched integration matrix. Each
// adapter records the public surface observed in the candidate package; the
// security officer never re-implements candidate features and probes only
// optional host services when the candidate is installed.
import { collectIntegrationData } from './integration-data.js';

export const INTEGRATION_ADAPTERS = Object.freeze({
    'dsh-cert-mcp': Object.freeze({
        capability: 'certification',
        mode: 'matrix',
        surface: 'tools',
        testedVersion: '0.2.24',
        tools: Object.freeze(['get_certification', 'list_certified', 'certification_spec']),
        redirect: null,
    }),
    'dsh-score': Object.freeze({
        capability: 'quality',
        mode: 'matrix',
        surface: 'tools',
        testedVersion: '0.2.40',
        tools: Object.freeze(['score', 'score_report', 'score_badge']),
        redirect: null,
    }),
    'dsh-dashcam': Object.freeze({
        capability: 'ledger',
        mode: 'suggested',
        surface: 'routes+overlay',
        testedVersion: '2.2.0',
        routes: Object.freeze([
            '/api/dsh-dashcam/status',
            '/api/dsh-dashcam/records',
            '/api/dsh-dashcam/history',
            '/api/dsh-dashcam/sessions',
            '/api/dsh-dashcam/search',
        ]),
    }),
    'dsh-defend': Object.freeze({
        capability: 'defend',
        mode: 'matrix',
        surface: 'service+tools',
        testedVersion: '0.5.3',
        service: Object.freeze({ name: 'defend', methods: Object.freeze(['scan', 'registerScanner']) }),
        tools: Object.freeze(['defend_report']),
        redirect: null,
    }),
    'dsh-plugin-airlock': Object.freeze({
        capability: 'airlock',
        mode: 'matrix',
        surface: 'service+slots',
        testedVersion: '0.2.1',
        service: Object.freeze({ name: 'airlock', methods: Object.freeze(['registerScanner']) }),
        slots: Object.freeze(['plugins.install.gate', 'plugins.detail.badge', 'plugins.detail.section', 'plugins.add.actions', 'shell.overlay', 'plugins.bundle.config']),
        redirect: null,
    }),
});

const RUNTIME_ALIASES = Object.freeze({
    'dsh-dashcam': Object.freeze(['dsh-dashcam-host']),
});

function runtimeNamesFor(name) {
    const aliases = Object.prototype.hasOwnProperty.call(RUNTIME_ALIASES, name) ? RUNTIME_ALIASES[name] : [];
    return [name, ...aliases];
}

function runtimeState(runtime, name) {
    if (!runtime || typeof runtime !== 'object') return 'unknown';
    const names = runtimeNamesFor(name);
    if (Array.isArray(runtime.healthy) && names.some((candidate) => runtime.healthy.includes(candidate))) return 'healthy';
    if (Array.isArray(runtime.waiting) && runtime.waiting.some((item) => item && names.includes(item.name))) return 'waiting';
    if (Array.isArray(runtime.unhealthy) && runtime.unhealthy.some((item) => item && names.includes(item.name))) return 'unhealthy';
    if (Array.isArray(runtime.stopped) && names.some((candidate) => runtime.stopped.includes(candidate))) return 'stopped';
    return 'unknown';
}

function probeService(descriptor, serviceProbe) {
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

function adapterSummary(descriptor) {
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
    if (descriptor.service) summary.service = { name: descriptor.service.name, methods: [...descriptor.service.methods] };
    return summary;
}

/** Describe one watched plugin with its thin adapter compatibility reading. */
export function describeIntegration({ name, bundle, runtime, serviceProbe, env, profileDir } = {}) {
    const descriptor = Object.prototype.hasOwnProperty.call(INTEGRATION_ADAPTERS, name) ? INTEGRATION_ADAPTERS[name] : null;
    const installed = Boolean(bundle);
    const enabled = bundle ? bundle.enabled === true : false;
    const runtimeStateValue = runtimeState(runtime, name);
    const probe = installed && enabled ? probeService(descriptor, serviceProbe) : null;
    let compatibility;
    if (!installed) compatibility = 'missing';
    else if (!enabled) compatibility = 'disabled';
    else if (probe) {
        compatibility = probe.available && probe.missingMethods.length === 0 ? 'compatible' : 'mismatch';
        if (!probe.available && (runtimeStateValue === 'waiting' || runtimeStateValue === 'unknown')) compatibility = 'pending';
    } else if (runtimeStateValue === 'healthy') compatibility = 'compatible';
    else if (runtimeStateValue === 'waiting' || runtimeStateValue === 'unknown') compatibility = 'unverified';
    else if (runtimeStateValue === 'unhealthy') compatibility = 'unhealthy';
    else compatibility = 'unverified';
    const data = collectIntegrationData(name, { env, profileDir, probe });
    const item = {
        name,
        installed,
        enabled,
        version: bundle && bundle.version ? bundle.version : null,
        availability: bundle && bundle.availability ? bundle.availability : 'missing',
        error: bundle && bundle.error ? bundle.error : null,
        compatibility,
        runtimeState: runtimeStateValue,
        probe,
        mode: descriptor && descriptor.mode === 'matrix' ? 'matrix' : 'suggested',
        adapter: adapterSummary(descriptor),
        data,
    };
    return item;
}
