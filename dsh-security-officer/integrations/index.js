// Integration compatibility layer assembly and data dispatch.
import { INTEGRATION_ADAPTERS } from './descriptors.js';
import { runtimeState, probeService, probeTools, adapterSummary } from './probes.js';
import { collectAirlock } from './airlock.js';
import { collectScore } from './score.js';
import { collectCert } from './cert.js';
import { collectDefend } from './defend.js';

export { INTEGRATION_ADAPTERS };

export function collectIntegrationData(name, context = {}) {
    const { env = process.env, profileDir = null, probe = null } = context;
    try {
        switch (name) {
            case 'dsh-plugin-airlock': return collectAirlock(profileDir);
            case 'dsh-score': return collectScore(env);
            case 'dsh-cert-mcp': return collectCert(profileDir);
            case 'dsh-defend': return collectDefend(probe);
            default: return null;
        }
    } catch {
        return { available: false };
    }
}

/** Describe one watched plugin with its thin adapter compatibility reading. */
export function describeIntegration({ name, bundle, runtime, serviceProbe, env, profileDir } = {}) {
    const descriptor = Object.prototype.hasOwnProperty.call(INTEGRATION_ADAPTERS, name) ? INTEGRATION_ADAPTERS[name] : null;
    const installed = Boolean(bundle);
    const enabled = bundle ? bundle.enabled === true : false;
    const runtimeStateValue = runtimeState(runtime, name);
    const probe = installed && enabled ? probeService(descriptor, serviceProbe) : null;
    const toolProbe = installed && enabled ? probeTools(descriptor, serviceProbe) : null;
    let compatibility;
    if (!installed) compatibility = 'missing';
    else if (!enabled) compatibility = 'disabled';
    else if (probe) {
        compatibility = probe.available && probe.missingMethods.length === 0 ? 'compatible' : 'mismatch';
        if (!probe.available && (runtimeStateValue === 'waiting' || runtimeStateValue === 'unknown')) compatibility = 'pending';
        if (compatibility === 'compatible' && toolProbe && !(toolProbe.available && toolProbe.missingTools.length === 0)) compatibility = 'mismatch';
    } else if (toolProbe) {
        compatibility = toolProbe.available && toolProbe.missingTools.length === 0 ? 'compatible' : 'mismatch';
    } else if (runtimeStateValue === 'healthy') compatibility = 'compatible';
    else if (runtimeStateValue === 'waiting' || runtimeStateValue === 'unknown') compatibility = 'unverified';
    else if (runtimeStateValue === 'unhealthy') compatibility = 'unhealthy';
    else compatibility = 'unverified';
    const data = collectIntegrationData(name, { env, profileDir, probe });
    if (installed && enabled && data && data.incompatible === true) compatibility = 'mismatch';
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
        toolProbe,
        mode: descriptor && descriptor.mode === 'matrix' ? 'matrix' : 'suggested',
        adapter: adapterSummary(descriptor),
        data,
    };
    return item;
}
