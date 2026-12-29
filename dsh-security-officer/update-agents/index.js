// Update-agent kernel: one read-only data interface every updater source is
// translated into. Adapters under ./ only read their own storage; the security
// officer never commands a third-party updater (single-direction linkage).
// Kernel defines the data contract, the aggregation/dedupe rules and the
// interaction event names; adapters only translate.
import { officerErrorIssue } from '../issues.js';
import { hostUpdateAgent } from './host.js';
import { aupdateUpdateAgent } from './aupdate.js';

export const UPDATE_AGENT_SCHEMA = 'dsh-security-officer/update-agent@1';
export const UPDATE_AGENTS_SCHEMA = 'dsh-security-officer/update-agents@1';
export const UPDATE_AGENT_EVENTS = Object.freeze({
    select: 'update-agent-select',
    refresh: 'update-agent-refresh',
});
export const UPDATE_AGENT_ADAPTERS = Object.freeze({
    host: hostUpdateAgent,
    aupdate: aupdateUpdateAgent,
});
export const UPDATE_AGENT_IDS = Object.freeze(Object.keys(UPDATE_AGENT_ADAPTERS));
export const DEFAULT_UPDATE_AGENT = 'host';

export function isUpdateAgentId(value) {
    return typeof value === 'string' && Object.prototype.hasOwnProperty.call(UPDATE_AGENT_ADAPTERS, value);
}

export function describeUpdateAgents() {
    return UPDATE_AGENT_IDS.map((id) => {
        const adapter = UPDATE_AGENT_ADAPTERS[id];
        return {
            id,
            kind: adapter.kind,
            maturity: adapter.maturity || 'stable',
            origin: adapter.origin || 'builtin',
            label: adapter.label,
            description: adapter.description,
        };
    });
}

function stringOrNull(value) {
    return typeof value === 'string' && value !== '' ? value : null;
}

function issueList(value) {
    return Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') : [];
}

function normalizePlans(value) {
    const out = [];
    for (const item of Array.isArray(value) ? value : []) {
        if (!item || typeof item !== 'object' || typeof item.name !== 'string' || item.name === '') continue;
        out.push({
            name: item.name,
            from: stringOrNull(item.from),
            to: stringOrNull(item.to),
            status: stringOrNull(item.status) || 'update-available',
        });
    }
    return out;
}

function normalizeRecords(value) {
    const out = [];
    for (const item of Array.isArray(value) ? value : []) {
        if (!item || typeof item !== 'object' || typeof item.name !== 'string' || item.name === '') continue;
        out.push({
            at: stringOrNull(item.at),
            name: item.name,
            from: stringOrNull(item.from),
            to: stringOrNull(item.to),
            status: stringOrNull(item.status) || 'installed',
            profile: stringOrNull(item.profile),
        });
    }
    return out;
}

function normalizeFailures(value) {
    const out = [];
    for (const item of Array.isArray(value) ? value : []) {
        if (!item || typeof item !== 'object') continue;
        const name = stringOrNull(item.name);
        const version = stringOrNull(item.version);
        const key = stringOrNull(item.key) || (name !== null ? (version !== null ? name + '@' + version : name) : null);
        if (key === null) continue;
        out.push({ key, name, version, at: stringOrNull(item.at), until: stringOrNull(item.until) });
    }
    return out;
}

function normalizeAutoTasks(value, agentId) {
    const out = [];
    for (const item of Array.isArray(value) ? value : []) {
        if (!item || typeof item !== 'object') continue;
        const taskId = stringOrNull(item.taskId);
        if (taskId === null) continue;
        out.push({
            key: agentId + ':' + taskId,
            agent: agentId,
            taskId,
            title: item.title && typeof item.title === 'object' ? { ...item.title } : { zh: String(item.title || taskId), en: String(item.title || taskId) },
            enabled: item.enabled !== false,
            schedule: item.schedule && typeof item.schedule === 'object' ? { ...item.schedule } : {},
            nextRunAt: stringOrNull(item.nextRunAt),
            lastRunAt: stringOrNull(item.lastRunAt),
            lastResult: item.lastResult && typeof item.lastResult === 'object' ? { ...item.lastResult } : null,
            details: item.details && typeof item.details === 'object' ? { ...item.details } : null,
            sources: [agentId],
        });
    }
    return out;
}

function normalizeAgent(adapter, raw, error, observedAt) {
    const base = {
        schema: UPDATE_AGENT_SCHEMA,
        id: adapter.id,
        kind: adapter.kind,
        maturity: adapter.maturity || 'stable',
        origin: adapter.origin || 'builtin',
        label: adapter.label,
        description: adapter.description || null,
        installed: false,
        version: null,
        available: false,
        pending: false,
        observedAt,
        source: null,
        autoTasks: [],
        plans: [],
        records: [],
        failures: [],
        issues: [],
    };
    if (error !== null) {
        return { ...base, error, issues: [officerErrorIssue('update agent adapter failed: ' + error, { code: 'E_UPDATE_AGENT_ADAPTER_FAILED', severity: 'warn', facts: { agent: adapter.id } })] };
    }
    const snapshot = raw && typeof raw === 'object' ? raw : {};
    return {
        ...base,
        installed: snapshot.installed === true,
        version: stringOrNull(snapshot.version),
        available: snapshot.available === true,
        pending: snapshot.pending === true,
        observedAt: stringOrNull(snapshot.observedAt) || observedAt,
        source: snapshot.source && typeof snapshot.source === 'object' ? { ...snapshot.source } : null,
        autoTasks: normalizeAutoTasks(snapshot.autoTasks, adapter.id),
        plans: normalizePlans(snapshot.plans),
        records: normalizeRecords(snapshot.records),
        failures: normalizeFailures(snapshot.failures),
        issues: issueList(snapshot.issues),
    };
}

/** Collect every agent snapshot, put the configured one first, then aggregate and dedupe. */
export async function collectUpdateAgents(context = {}) {
    const capturedAt = typeof context.capturedAt === 'string' && context.capturedAt !== '' ? context.capturedAt : new Date().toISOString();
    const selected = isUpdateAgentId(context.selected) ? context.selected : DEFAULT_UPDATE_AGENT;
    const agents = [];
    for (const id of UPDATE_AGENT_IDS) {
        const adapter = UPDATE_AGENT_ADAPTERS[id];
        let raw = null;
        let error = null;
        try { raw = await adapter.collect({ ...context, capturedAt }); }
        catch (caught) { error = String(caught && caught.message ? caught.message : caught); }
        agents.push(normalizeAgent(adapter, raw, error, capturedAt));
    }
    agents.sort((a, b) => (a.id === selected ? 0 : 1) - (b.id === selected ? 0 : 1));
    const selectedAgent = agents.find((agent) => agent.id === selected) || null;
    const issues = [];
    for (const agent of agents) issues.push(...agent.issues);
    if (selectedAgent && selectedAgent.installed !== true && selectedAgent.available !== true) {
        const message = 'selected update agent is unavailable: ' + selected;
        issues.push(officerErrorIssue(message, { code: 'E_UPDATE_AGENT_UNAVAILABLE', severity: 'warn', facts: { selected } }));
    }
    const items = new Map();
    const tasks = [];
    const records = new Map();
    const failures = new Map();
    for (const agent of agents) {
        tasks.push(...agent.autoTasks);
        for (const plan of agent.plans) {
            const key = plan.name + '@' + String(plan.to === null ? '' : plan.to);
            let item = items.get(key);
            if (!item) {
                item = { key, name: plan.name, from: plan.from, to: plan.to, status: plan.status, agents: [], details: [] };
                items.set(key, item);
            }
            if (!item.agents.includes(agent.id)) item.agents.push(agent.id);
            item.details.push({ agent: agent.id, status: plan.status, from: plan.from, to: plan.to });
            if (agent.id === selected || item.from === null) {
                item.from = plan.from;
                item.to = plan.to;
                item.status = plan.status;
            }
        }
        for (const record of agent.records) {
            const key = [agent.id, record.at || '', record.name, record.from || '', record.to || ''].join('|');
            if (!records.has(key)) records.set(key, { ...record, agent: agent.id });
        }
        for (const failure of agent.failures) {
            const key = agent.id + '|' + String(failure.key || failure.name || '');
            if (!failures.has(key)) failures.set(key, { ...failure, agent: agent.id });
        }
    }
    const itemList = [...items.values()];
    return {
        schema: UPDATE_AGENTS_SCHEMA,
        capturedAt,
        selected,
        events: { ...UPDATE_AGENT_EVENTS },
        agents: agents.map((agent) => ({
            id: agent.id,
            kind: agent.kind,
            maturity: agent.maturity,
            origin: agent.origin,
            label: agent.label,
            description: agent.description,
            installed: agent.installed,
            version: agent.version,
            available: agent.available,
            pending: agent.pending,
            observedAt: agent.observedAt,
            source: agent.source,
            error: agent.error || null,
            selected: agent.id === selected,
            counts: { autoTasks: agent.autoTasks.length, plans: agent.plans.length, records: agent.records.length, failures: agent.failures.length },
        })),
        items: itemList,
        tasks,
        records: [...records.values()].sort((a, b) => String(b.at || '').localeCompare(String(a.at || ''))),
        failures: [...failures.values()],
        summary: {
            agents: agents.length,
            selected,
            selectedAvailable: Boolean(selectedAgent && selectedAgent.available === true),
            plans: itemList.length,
            autoTasks: tasks.length,
            records: records.size,
            failures: failures.size,
        },
        issues,
    };
}
