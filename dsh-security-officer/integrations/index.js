// Integration compatibility layer assembly and data dispatch.
import { INTEGRATION_ADAPTERS } from './descriptors.js';
import { runtimeState, probeService, probeTools, adapterSummary } from './probes.js';
import { collectAirlock, collectAirlockSignals } from './airlock.js';
import { collectScore } from './score.js';
import { collectTrust, collectTrustSignals } from './trust.js';
import { mergeTrustAudit } from './trust-merge.js';
import { collectSentinel } from './sentinel.js';
import { collectDimensionSources } from './dimension-sources.js';
import { aggregateFiveDimensions, SCORE_DIMENSION_IDS } from './five-dimension.js';
import { collectAupdateSnapshot } from '../update-agents/aupdate.js';
import { resolveHomeDir } from '../lib/officer-kit/index.js';

export { INTEGRATION_ADAPTERS };
export { SCORE_DIMENSION_IDS };
export const INTEGRATION_MECHANISMS = Object.freeze({ reviewAfterUpdate: 'review-after-update' });

const DEFAULT_REVIEW_AFTER_UPDATE_MESSAGE = Object.freeze({
    zh: '该联动插件已开启更新后审阅机制：更新完成后，仍需在该插件中完成审阅请求，更新过的插件才会真正启用。',
    en: 'This linked plugin reviews updated plugins: after the update, updated plugins stay off until its review request is completed.',
});

function declaredMechanism(descriptor, id) {
    const mechanisms = descriptor && descriptor.mechanisms && typeof descriptor.mechanisms === 'object' ? descriptor.mechanisms : null;
    if (!mechanisms || mechanisms[id] === undefined || mechanisms[id] === false) return null;
    return mechanisms[id] === true || typeof mechanisms[id] === 'object' ? mechanisms[id] : {};
}

/** Resolve active baseline mechanisms (for example review-after-update) from adapter declarations and collector data. */
export function collectUpdateMechanisms({ bundles = [], env = process.env, profileDir = null, providers = [] } = {}) {
    const out = [];
    const rows = Array.isArray(bundles) ? bundles : [];
    for (const [name, descriptor] of Object.entries(INTEGRATION_ADAPTERS)) {
        const declared = declaredMechanism(descriptor, 'reviewAfterUpdate');
        if (declared === null) continue;
        const bundle = rows.find((row) => row && row.name === name);
        if (!bundle || bundle.installed !== true || bundle.enabled !== true) continue;
        let data = null;
        try { data = collectIntegrationData(name, { env, profileDir }); } catch { data = null; }
        const conditional = data && data.mechanisms && typeof data.mechanisms === 'object' && data.mechanisms.reviewAfterUpdate && typeof data.mechanisms.reviewAfterUpdate === 'object' ? data.mechanisms.reviewAfterUpdate : null;
        const staticDetail = declared && typeof declared === 'object' ? declared : {};
        const active = conditional && typeof conditional.active === 'boolean' ? conditional.active : staticDetail.active !== false;
        if (!active) continue;
        const message = (conditional && conditional.message) || staticDetail.message || DEFAULT_REVIEW_AFTER_UPDATE_MESSAGE;
        out.push({
            id: INTEGRATION_MECHANISMS.reviewAfterUpdate,
            provider: name,
            active: true,
            effective: conditional && conditional.effective !== undefined ? conditional.effective : null,
            source: conditional && conditional.source ? conditional.source : null,
            message,
        });
    }
    for (const provider of Array.isArray(providers) ? providers : []) {
        const name = provider && typeof provider.name === 'string' ? provider.name : '';
        if (name === '' || out.some((item) => item.provider === name)) continue;
        const bundle = rows.find((row) => row && row.name === name);
        if (!bundle || bundle.installed !== true || bundle.enabled !== true) continue;
        const detail = provider.mechanisms && typeof provider.mechanisms === 'object' && provider.mechanisms.reviewAfterUpdate && typeof provider.mechanisms.reviewAfterUpdate === 'object' ? provider.mechanisms.reviewAfterUpdate : null;
        if (!detail || detail.active !== true) continue;
        const message = detail.message || DEFAULT_REVIEW_AFTER_UPDATE_MESSAGE;
        out.push({
            id: INTEGRATION_MECHANISMS.reviewAfterUpdate,
            provider: name,
            active: true,
            effective: detail.effective !== undefined ? detail.effective : null,
            source: detail.source || null,
            message,
        });
    }
    return out;
}
export { mergeTrustAudit } from './trust-merge.js';
export { buildTargetCatalog } from './target-catalog.js';

/** Assemble adapter observations and run the pure five-dimension core. */
export function buildFiveDimensionSummary(integrations = [], capturedAt = null, targetCatalog = []) {
    return aggregateFiveDimensions({ observations: collectDimensionSources(integrations), targetCatalog, capturedAt });
}

function collectAupdateIntegration(env) {
    const home = resolveHomeDir(env || {});
    const snapshot = collectAupdateSnapshot({ env: env || {}, home, bundles: [], capturedAt: new Date().toISOString() });
    const task = Array.isArray(snapshot.autoTasks) && snapshot.autoTasks[0] ? snapshot.autoTasks[0] : null;
    const plans = Array.isArray(snapshot.plans) ? snapshot.plans : [];
    if (snapshot.available !== true) return { available: false, installed: snapshot.installed === true, autoTasks: 0, plans: 0, records: 0, failures: 0, items: [], issues: [] };
    return {
        available: true,
        installed: snapshot.installed === true,
        version: snapshot.version || null,
        observedAt: snapshot.observedAt || null,
        source: { kind: 'files' },
        autoTasks: Array.isArray(snapshot.autoTasks) ? snapshot.autoTasks.length : 0,
        schedule: task ? task.schedule : null,
        lastRunAt: task ? task.lastRunAt : null,
        nextRunAt: task ? task.nextRunAt : null,
        lastResult: task ? task.lastResult : null,
        plans: plans.length,
        records: Array.isArray(snapshot.records) ? snapshot.records.length : 0,
        failures: Array.isArray(snapshot.failures) ? snapshot.failures.length : 0,
        items: plans.map((plan) => ({ name: plan.name, from: plan.from, to: plan.to, status: plan.status, observedAt: snapshot.observedAt || null })),
        issues: snapshot.issues || [],
    };
}

const COLLECTORS = Object.freeze({
    aupdate: ({ env }) => collectAupdateIntegration(env),
    airlock: ({ profileDir }) => collectAirlock(profileDir),
    score: ({ env }) => collectScore(env),
    trust: ({ env, profileDir }) => collectTrust(env, profileDir),
    sentinel: ({ env, service }) => collectSentinel({ env, service }),
});

const SIGNAL_COLLECTORS = Object.freeze({
    airlock: collectAirlockSignals,
    trust: collectTrustSignals,
});

export function collectIntegrationData(name, context = {}) {
    const { env = process.env, profileDir = null, probe = null, service = undefined } = context;
    try {
        const descriptor = Object.prototype.hasOwnProperty.call(INTEGRATION_ADAPTERS, name) ? INTEGRATION_ADAPTERS[name] : null;
        const collector = descriptor && typeof descriptor.collector === 'string' ? COLLECTORS[descriptor.collector] : null;
        return typeof collector === 'function' ? collector({ env, profileDir, probe, service }) : null;
    } catch {
        return { available: false };
    }
}

/** Normalize adapter data into provider-neutral decision and anomaly signals. */
export function collectIntegrationSignals({ integrations = [], inventory = [], capturedAt = null, airlockObservations = null } = {}) {
    const decisions = [];
    const anomalies = [];
    for (const item of integrations) {
        const key = item && item.adapter && typeof item.adapter.collector === 'string' ? item.adapter.collector : null;
        const collector = key ? SIGNAL_COLLECTORS[key] : null;
        if (typeof collector !== 'function') continue;
        try {
const result = collector(item, { inventory, capturedAt, airlockObservations }) || {};
            if (Array.isArray(result.decisions)) decisions.push(...result.decisions);
            if (Array.isArray(result.anomalies)) anomalies.push(...result.anomalies);
        } catch { /* adapter failure degrades to no signals */ }
    }
    return { decisions, anomalies };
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
    const hostErrorCode = bundle && bundle.error && typeof bundle.error === 'object' ? bundle.error.code : null;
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
    let service;
    if (installed && enabled && descriptor && descriptor.service && typeof serviceProbe === 'function') {
        try { service = serviceProbe(descriptor.service.name); } catch { service = undefined; }
    }
    const data = installed ? collectIntegrationData(name, { env, profileDir, probe, service }) : null;
    if (installed && enabled && data && data.incompatible === true) compatibility = 'mismatch';
    // A bundle rejected by the host version gate never loaded its tools; that is a version block, not an interface drift.
    if (installed && enabled && hostErrorCode === 'incompatible-version') compatibility = 'incompatible-version';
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
