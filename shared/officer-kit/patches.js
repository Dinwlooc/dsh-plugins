// Officer integration kit - Phase 1 declarative local patch channel (no executable code).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { resolveHomeDir, resolveProfileDir, writeAtomicJson } from './config.js';
import { createDiagnosticIssue, redactSecrets } from './diagnostics.js';
import { createSection } from './read-model.js';
import { normalizeAdapterDescriptor } from './adapters.js';

export const OFFICER_PATCH_SCHEMA = 'dsh-officer-kit/patch@1';
export const OFFICER_PATCH_STATE_SCHEMA = 'dsh-officer-kit/patch-state@1';
export const OFFICER_PATCH_SECTION_SCHEMA = 'dsh-officer-kit/officer.patches@1';
export const PATCH_LIMITS = Object.freeze({ maxBytes: 262144, maxPatches: 60, maxPathLength: 160, maxMetrics: 20, maxSignals: 20, maxActions: 10, maxString: 400, maxAudit: 50 });
const PATCH_ID = /^[a-z0-9][a-z0-9._-]{1,47}$/;
const FORBIDDEN_PATH = /(^|[\\/._-])(sessions?|auth|oauth|creds?|credentials?|secrets?|tokens?|cookies?|apikeys?|api[_-]?key|passwd|password|private|jwt|patches)([\\/._-]|$)|\.env(\.|$)|\.(key|pem|p12|pfx)$/i;
const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const badPatchId = (id) => typeof id !== 'string' || !PATCH_ID.test(id) || FORBIDDEN_KEYS.has(id);
const hasOwn = (object, key) => Boolean(object && typeof object === 'object' && Object.prototype.hasOwnProperty.call(object, key));
const stateEntryOf = (state, id) => (hasOwn(state.patches, id) ? state.patches[id] : null);
const SIGNAL_OPS = Object.freeze(['>', '>=', '<', '<=', '==', '!=', 'exists']);
const SEVERITIES = Object.freeze(['info', 'warn', 'error', 'critical']);
const LOCAL_TITLE = Object.freeze({ zh: '本地补丁', en: 'Local patch' });

function localize(value, maxLength = PATCH_LIMITS.maxString) {
    if (typeof value === 'string' && value.trim() !== '') {
        const text = redactSecrets(value.trim(), maxLength);
        return { zh: text, en: text };
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        const zh = typeof value.zh === 'string' ? value.zh.trim() : '';
        const en = typeof value.en === 'string' ? value.en.trim() : '';
        if (zh === '' && en === '') return null;
        return { zh: redactSecrets(zh || en, maxLength), en: redactSecrets(en || zh, maxLength) };
    }
    return null;
}

function issue(code, severity, source, observed, summary, facts = {}) {
    return createDiagnosticIssue({
        code,
        severity,
        layer: 'patch',
        source: source || 'officer-patch',
        user: { title: LOCAL_TITLE, summary: summary || observed, nextSteps: [] },
        developer: { observed: redactSecrets(observed, 400) },
        llm: { summary: redactSecrets(summary || observed, 240), facts: { origin: 'patch', ...facts } },
    });
}

function pathSegments(value) {
    if (typeof value !== 'string' || value.length === 0 || value.length > PATCH_LIMITS.maxPathLength) return null;
    const parts = value.split('.');
    if (parts.some((part) => part === '' || FORBIDDEN_KEYS.has(part))) return null;
    if (parts.some((part) => !/^(?:[A-Za-z_$][A-Za-z0-9_$-]*|0|[1-9]\d*)$/.test(part))) return null;
    return parts;
}

function extractPath(data, pathString) {
    const parts = pathSegments(pathString);
    if (!parts) return { ok: false, value: undefined };
    let current = data;
    for (const part of parts) {
        if (Array.isArray(current)) {
            if (!/^(0|[1-9]\d*)$/.test(part)) return { ok: true, value: undefined };
            current = current[Number(part)];
        } else if (current && typeof current === 'object' && Object.prototype.hasOwnProperty.call(current, part)) {
            current = current[part];
        } else {
            return { ok: true, value: undefined };
        }
    }
    return { ok: true, value: current };
}

function compareSignal(actual, op, expected) {
    if (op === 'exists') return actual !== undefined && actual !== null;
    if (op === '==' || op === '!=') return op === '==' ? actual === expected : actual !== expected;
    if (typeof actual !== 'number' || typeof expected !== 'number' || !Number.isFinite(actual) || !Number.isFinite(expected)) return false;
    if (op === '>') return actual > expected;
    if (op === '>=') return actual >= expected;
    if (op === '<') return actual < expected;
    if (op === '<=') return actual <= expected;
    return false;
}

function renderPatchText(value, replacement) {
    const text = typeof value === 'string' ? value : '';
    return redactSecrets(text.replace(/\{\s*value\s*\}/g, String(replacement ?? '')), PATCH_LIMITS.maxString);
}

function validateSourceSpec(source) {
    if (source === undefined || source === null) return { ok: true, spec: null };
    if (typeof source !== 'object' || Array.isArray(source)) return { ok: false, reason: 'source must be an object' };
    if (source.kind !== 'json-file') return { ok: false, reason: 'source.kind must be json-file' };
    if (!['dsh-home', 'profile-dir'].includes(source.root)) return { ok: false, reason: 'source.root must be dsh-home or profile-dir' };
    if (typeof source.relativePath !== 'string' || source.relativePath.trim() === '') return { ok: false, reason: 'source.relativePath is required' };
    const raw = source.relativePath.trim().replace(/\\/g, '/');
    if (path.isAbsolute(raw) || /^[a-zA-Z]:/.test(raw) || raw.startsWith('/')) return { ok: false, reason: 'source.relativePath must be relative' };
    const segments = raw.split('/').filter(Boolean);
    if (segments.length < 2) return { ok: false, reason: 'source.relativePath must stay inside a subdirectory' };
    if (segments.some((part) => part === '.' || part === '..' || part.length > 100)) return { ok: false, reason: 'source.relativePath contains an invalid segment' };
    if (segments.some((part) => /[:\u0000-\u001f]/.test(part))) return { ok: false, reason: 'source.relativePath contains a forbidden character' };
    if (!segments[segments.length - 1].toLowerCase().endsWith('.json')) return { ok: false, reason: 'source.relativePath must end with .json' };
    if (FORBIDDEN_PATH.test(segments.join('/'))) return { ok: false, reason: 'source.relativePath targets a forbidden sensitive location' };
    const maxBytes = Number.isInteger(source.maxBytes) && source.maxBytes > 0 ? Math.min(source.maxBytes, PATCH_LIMITS.maxBytes) : PATCH_LIMITS.maxBytes;
    return { ok: true, spec: { kind: 'json-file', root: source.root, relativePath: segments.join('/'), maxBytes } };
}

function resolveSourceFile(source, { env, profileDir }) {
    const base = source.root === 'profile-dir' ? (profileDir || resolveProfileDir(env)) : resolveHomeDir(env);
    if (!base) return { ok: false, reason: 'source root is unavailable' };
    const baseResolved = path.resolve(base);
    const target = path.resolve(baseResolved, ...source.relativePath.split('/'));
    const rel = path.relative(baseResolved, target);
    if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return { ok: false, reason: 'source path escapes root' };
    let targetReal = target;
    try {
        const baseReal = fs.existsSync(baseResolved) ? fs.realpathSync(baseResolved) : baseResolved;
        targetReal = fs.existsSync(target) ? fs.realpathSync(target) : path.join(fs.realpathSync(path.dirname(target)), path.basename(target));
        const realRel = path.relative(baseReal, targetReal);
        if (realRel === '' || realRel.startsWith('..') || path.isAbsolute(realRel)) return { ok: false, reason: 'source path escapes root through a link' };
    } catch (error) {
        return { ok: false, reason: 'source path cannot be resolved: ' + String(error && error.code ? error.code : error) };
    }
    return { ok: true, file: targetReal };
}

function validateProbeSpec(probe) {
    if (probe === undefined || probe === null) return { ok: true, probe: null };
    if (typeof probe !== 'object' || Array.isArray(probe)) return { ok: false, reason: 'probe must be an object' };
    const out = {};
    if (probe.service !== undefined) {
        if (!probe.service || typeof probe.service !== 'object' || typeof probe.service.name !== 'string' || probe.service.name.trim() === '') return { ok: false, reason: 'probe.service.name is required' };
        const methods = Array.isArray(probe.service.methods) ? probe.service.methods.filter((m) => typeof m === 'string' && m !== '') : [];
        out.service = { name: probe.service.name, methods };
    }
    if (probe.tools !== undefined) {
        if (!Array.isArray(probe.tools) || probe.tools.some((tool) => typeof tool !== 'string' || tool === '')) return { ok: false, reason: 'probe.tools must be string[]' };
        out.tools = [...probe.tools];
    }
    if (probe.runtimeAliases !== undefined) {
        if (!Array.isArray(probe.runtimeAliases) || probe.runtimeAliases.some((alias) => typeof alias !== 'string' || alias === '')) return { ok: false, reason: 'probe.runtimeAliases must be string[]' };
        out.runtimeAliases = [...probe.runtimeAliases];
    }
    return { ok: true, probe: out };
}

/** Normalize the declarative baseline-mechanism declarations a local patch may carry. */
function normalizePatchMechanisms(input, sourceAvailable) {
    if (input === undefined || input === null) return { ok: true, value: null };
    if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, reason: 'mechanisms must be an object' };
    const unknownMechanisms = Object.keys(input).filter((key) => key !== 'reviewAfterUpdate');
    if (unknownMechanisms.length > 0) return { ok: false, reason: 'unsupported mechanism: ' + unknownMechanisms.join(', ') };
    const raw = input.reviewAfterUpdate;
    if (raw === true) return { ok: true, value: { reviewAfterUpdate: { active: true } } };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'mechanisms.reviewAfterUpdate must be true or an object' };
    const allowed = ['active', 'whenPath', 'op', 'value', 'fromPath', 'effectivePath', 'message'];
    const unknown = Object.keys(raw).filter((key) => !allowed.includes(key));
    if (unknown.length > 0) return { ok: false, reason: 'unknown reviewAfterUpdate field: ' + unknown.join(', ') };
    const hasWhen = raw.whenPath !== undefined;
    const hasFrom = raw.fromPath !== undefined;
    if (hasWhen && hasFrom) return { ok: false, reason: 'reviewAfterUpdate cannot combine whenPath and fromPath' };
    const out = {};
    if (hasWhen) {
        if (raw.active !== undefined) return { ok: false, reason: 'active cannot be combined with whenPath' };
        if (!pathSegments(raw.whenPath)) return { ok: false, code: 'E_PATCH_PATH', reason: 'mechanism whenPath is invalid' };
        if (!SIGNAL_OPS.includes(raw.op)) return { ok: false, reason: 'mechanism op is invalid' };
        out.whenPath = raw.whenPath;
        out.op = raw.op;
        if (raw.value !== undefined) {
            if (raw.value === null || typeof raw.value === 'string' || typeof raw.value === 'number' || typeof raw.value === 'boolean') out.value = raw.value;
            else return { ok: false, reason: 'mechanism value must be a string, number or boolean' };
        }
        if (!sourceAvailable) return { ok: false, reason: 'conditional mechanism requires source' };
    } else if (hasFrom) {
        if (raw.active !== undefined) return { ok: false, reason: 'active cannot be combined with fromPath' };
        if (raw.op !== undefined || raw.value !== undefined) return { ok: false, reason: 'condition fields cannot be combined with fromPath' };
        if (!pathSegments(raw.fromPath)) return { ok: false, code: 'E_PATCH_PATH', reason: 'mechanism fromPath is invalid' };
        out.fromPath = raw.fromPath;
        if (!sourceAvailable) return { ok: false, reason: 'fromPath mechanism requires source' };
    } else {
        if (raw.active !== undefined && typeof raw.active !== 'boolean') return { ok: false, reason: 'active must be a boolean' };
        out.active = raw.active !== false;
    }
    if (raw.effectivePath !== undefined) {
        if (!pathSegments(raw.effectivePath)) return { ok: false, code: 'E_PATCH_PATH', reason: 'mechanism effectivePath is invalid' };
        out.effectivePath = raw.effectivePath;
    }
    if (raw.message !== undefined) {
        const message = localize(raw.message, 240);
        if (!message) return { ok: false, reason: 'mechanism message is invalid' };
        out.message = message;
    }
    return { ok: true, value: { reviewAfterUpdate: out } };
}

export function normalizeOfficerPatch(input, { officerId = '', allowOverrideBuiltin = false, existingAdapters = [] } = {}) {
    const issues = [];
    const reject = (code, reason) => { issues.push(issue(code, 'warn', 'officer-patch', reason, 'patch rejected: ' + reason)); return { ok: false, issues }; };
    if (!input || typeof input !== 'object' || Array.isArray(input)) return reject('E_PATCH_SCHEMA', 'patch root must be an object');
    if (input.schema !== OFFICER_PATCH_SCHEMA) return reject('E_PATCH_SCHEMA', 'patch schema must be ' + OFFICER_PATCH_SCHEMA);
    if (badPatchId(input.id)) return reject('E_PATCH_ID', 'patch id is invalid');
    if (officerId && input.officer !== officerId) return reject('E_PATCH_OFFICER', 'patch officer must match this officer');
    if (typeof input.targetPlugin !== 'string' || input.targetPlugin.trim() === '' || input.targetPlugin.length > 200) return reject('E_PATCH_TARGET', 'targetPlugin is required');
    const targetPlugin = input.targetPlugin.trim();
    const builtin = Array.isArray(existingAdapters) ? existingAdapters.find((entry) => (
        typeof entry === 'string' ? entry === targetPlugin : (entry && entry.name === targetPlugin && entry.origin !== 'patch')
    )) : null;
    if (builtin && !allowOverrideBuiltin) return reject('E_PATCH_OVERRIDE_BUILTIN', 'patch cannot override an active built-in adapter for ' + targetPlugin);
    const displaySource = input.display && typeof input.display === 'object' && !Array.isArray(input.display) ? input.display : {};
    const capabilityLabel = localize(displaySource.capabilityLabel, 80);
    if (!capabilityLabel) return reject('E_PATCH_DISPLAY', 'display.capabilityLabel is required');
    const display = { capabilityLabel };
    const role = localize(displaySource.role);
    const linkage = localize(displaySource.linkage);
    if (role) display.role = role;
    if (linkage) display.linkage = linkage;
    const mode = displaySource.mode === 'suggested' || input.mode === 'suggested' ? 'suggested' : 'matrix';
    if (input.maturity !== undefined && input.maturity !== 'experimental') return reject('E_PATCH_MATURITY', 'patch maturity must be experimental');
    const probeResult = validateProbeSpec(input.probe);
    if (!probeResult.ok) return reject('E_PATCH_PROBE', probeResult.reason);
    const sourceResult = validateSourceSpec(input.source);
    if (!sourceResult.ok) return reject('E_PATCH_SOURCE_PATH', sourceResult.reason);
    const projection = { metrics: [] };
    if (input.projection !== undefined) {
        if (!input.projection || typeof input.projection !== 'object' || Array.isArray(input.projection)) return reject('E_PATCH_PROJECTION', 'projection must be an object');
        const metrics = Array.isArray(input.projection.metrics) ? input.projection.metrics.slice(0, PATCH_LIMITS.maxMetrics) : [];
        for (const metric of metrics) {
            if (!metric || typeof metric !== 'object') continue;
            const label = localize(metric.label, 80);
            if (!label) return reject('E_PATCH_PROJECTION', 'projection metric label is required');
            if (!pathSegments(metric.path)) return reject('E_PATCH_PATH', 'projection metric path is invalid');
            projection.metrics.push({ label, path: metric.path, tone: ['info', 'warn', 'error', 'ok'].includes(metric.tone) ? metric.tone : 'info' });
        }
        const template = localize(input.projection.summaryTemplate, 240);
        if (template) projection.summaryTemplate = template;
    }
    const signals = [];
    for (const signal of Array.isArray(input.signals) ? input.signals.slice(0, PATCH_LIMITS.maxSignals) : []) {
        if (!signal || typeof signal !== 'object') continue;
        if (!pathSegments(signal.whenPath)) return reject('E_PATCH_PATH', 'signal whenPath is invalid');
        if (!SIGNAL_OPS.includes(signal.op) || !SEVERITIES.includes(signal.severity) || typeof signal.code !== 'string' || signal.code.trim() === '') return reject('E_PATCH_SIGNAL', 'signal definition is invalid');
        const message = localize(signal.message, 240);
        if (!message) return reject('E_PATCH_SIGNAL', 'signal message is required');
        const out = { whenPath: signal.whenPath, op: signal.op, severity: signal.severity, code: signal.code.trim().slice(0, 80), message };
        if (signal.value !== undefined) out.value = signal.value;
        signals.push(out);
    }
    const actions = [];
    for (const action of Array.isArray(input.actions) ? input.actions.slice(0, PATCH_LIMITS.maxActions) : []) {
        if (!action || typeof action !== 'object') continue;
        if (action.route !== undefined || action.rpc !== undefined || action.method !== undefined || action.body !== undefined) return reject('E_PATCH_ACTION_TRANSPORT', 'patch actions cannot declare routes, RPC or write requests');
        if (!['manual-command', 'external-link'].includes(action.transport)) return reject('E_PATCH_ACTION_TRANSPORT', 'patch action transport must be manual-command or external-link');
        if (badPatchId(action.id)) return reject('E_PATCH_ACTION_ID', 'patch action id is invalid');
        const label = localize(action.label, 80);
        if (!label) return reject('E_PATCH_ACTION_LABEL', 'patch action label is required');
        const out = { id: action.id, transport: action.transport, label, origin: 'patch', unofficial: true };
        if (action.transport === 'manual-command') {
            if (typeof action.command !== 'string' || action.command.trim() === '') return reject('E_PATCH_ACTION_COMMAND', 'manual-command action requires command');
            out.command = redactSecrets(action.command.trim(), PATCH_LIMITS.maxString);
        } else {
            let parsed = null;
            try { parsed = new URL(String(action.url || '')); } catch { parsed = null; }
            if (!parsed || parsed.protocol !== 'https:' || parsed.username || parsed.password) return reject('E_PATCH_ACTION_URL', 'external-link action requires an https URL without credentials');
            out.url = parsed.href;
        }
        const description = localize(action.description, 240);
        if (description) out.description = description;
        actions.push(out);
    }
    const mechanismResult = normalizePatchMechanisms(input.mechanisms, Boolean(sourceResult.spec));
    if (!mechanismResult.ok) return reject(mechanismResult.code || 'E_PATCH_MECHANISM', mechanismResult.reason);
    const patch = {
        schema: OFFICER_PATCH_SCHEMA,
        id: input.id,
        officer: officerId || input.officer || '',
        targetPlugin,
        version: typeof input.version === 'string' ? input.version.slice(0, 40) : null,
        maturity: 'experimental',
        origin: 'patch',
        mode,
        display,
        probe: probeResult.probe,
        source: sourceResult.spec,
        projection,
        signals,
        actions,
        mechanisms: mechanismResult.value,
    };
    return { ok: true, patch, issues };
}

export function serializeOfficerPatch(patch) {
    return JSON.stringify(patch, null, 2) + '\n';
}

export function hashPatchText(text) {
    return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex');
}

export function patchDirectory({ dirName, env }) {
    return path.join(resolveHomeDir(env), dirName, 'patches');
}

function readState(dir) {
    const file = path.join(dir, 'state.json');
    if (!fs.existsSync(file)) return { state: { schema: OFFICER_PATCH_STATE_SCHEMA, patches: {}, audit: [] }, issues: [] };
    try {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!raw || raw.schema !== OFFICER_PATCH_STATE_SCHEMA || !raw.patches || typeof raw.patches !== 'object' || Array.isArray(raw.patches)) throw new Error('unexpected state schema');
        return { state: { schema: OFFICER_PATCH_STATE_SCHEMA, patches: raw.patches, audit: Array.isArray(raw.audit) ? raw.audit.slice(-PATCH_LIMITS.maxAudit) : [] }, issues: [] };
    } catch (error) {
        const warn = issue('E_PATCH_STATE', 'warn', 'officer-patch', error && error.message ? error.message : String(error), 'patch state is invalid; all patches stay disabled');
        return { state: { schema: OFFICER_PATCH_STATE_SCHEMA, patches: {}, audit: [] }, issues: [warn] };
    }
}

function recordAudit(state, entry) {
    state.audit = Array.isArray(state.audit) ? state.audit : [];
    state.audit.push(entry);
    if (state.audit.length > PATCH_LIMITS.maxAudit) state.audit = state.audit.slice(-PATCH_LIMITS.maxAudit);
}

function operationIssue(code, summary, id, sha256, enabledBy) {
    return createDiagnosticIssue({
        code,
        severity: 'info',
        layer: 'patch',
        source: 'patch:' + id,
        user: { title: LOCAL_TITLE, summary, nextSteps: [] },
        developer: { observed: 'patch=' + id + ' sha256=' + sha256 + ' enabledBy=' + (enabledBy || 'none') },
        llm: { summary, facts: { origin: 'patch', patchId: id, sha256, enabledBy: enabledBy || null } },
    });
}

function probeFromContext(probe, serviceProbe) {
    const out = {};
    if (probe && probe.service) {
        let service;
        try { service = typeof serviceProbe === 'function' ? serviceProbe(probe.service.name) : undefined; } catch { service = undefined; }
        const expected = Array.isArray(probe.service.methods) ? probe.service.methods : [];
        const missingMethods = !service || typeof service !== 'object' ? [...expected] : expected.filter((method) => typeof service[method] !== 'function');
        out.service = { name: probe.service.name, available: Boolean(service && typeof service === 'object'), missingMethods };
    }
    if (Array.isArray(probe && probe.tools)) {
        let toolsService;
        try { toolsService = typeof serviceProbe === 'function' ? serviceProbe('tools') : undefined; } catch { toolsService = undefined; }
        const available = Boolean(toolsService && typeof toolsService === 'object' && typeof toolsService.get === 'function');
        const missingTools = available ? probe.tools.filter((name) => { try { return toolsService.get(name) === undefined; } catch { return true; } }) : [...probe.tools];
        out.tools = { available, missingTools };
    }
    return out;
}

/** Resolve a patch-declared review-after-update mechanism from its JSON source (no executable code). */
function evaluatePatchMechanisms(patch, sourceResult) {
    const mechanism = patch && patch.mechanisms && patch.mechanisms.reviewAfterUpdate ? patch.mechanisms.reviewAfterUpdate : null;
    if (!mechanism) return null;
    let active = mechanism.active !== false;
    let effective = null;
    let message = mechanism.message || null;
    if (mechanism.fromPath) {
        active = false;
        if (sourceResult && sourceResult.ok && sourceResult.data !== null) {
            const extracted = extractPath(sourceResult.data, mechanism.fromPath);
            const value = extracted.ok ? extracted.value : undefined;
            if (typeof value === 'boolean') active = value;
            else if (value && typeof value === 'object' && !Array.isArray(value)) {
                active = value.active !== false;
                if (typeof value.effective === 'string' || typeof value.effective === 'number' || typeof value.effective === 'boolean') effective = value.effective;
                if (value.message !== undefined) {
                    const localized = localize(value.message, 240);
                    if (localized) message = localized;
                }
            }
        }
    } else if (mechanism.whenPath) {
        active = false;
        if (sourceResult && sourceResult.ok && sourceResult.data !== null) {
            const extracted = extractPath(sourceResult.data, mechanism.whenPath);
            active = extracted.ok && compareSignal(extracted.value, mechanism.op, mechanism.value);
        }
    }
    if (active && mechanism.effectivePath && sourceResult && sourceResult.ok && sourceResult.data !== null) {
        const extracted = extractPath(sourceResult.data, mechanism.effectivePath);
        if (extracted.ok && (typeof extracted.value === 'string' || typeof extracted.value === 'number' || typeof extracted.value === 'boolean')) effective = extracted.value;
    }
    return { reviewAfterUpdate: { active, effective, source: 'patch:' + patch.id, message: active ? message : null } };
}

function readPatchSource(patch, context) {
    if (!patch.source) return { ok: true, data: null, metrics: [], issues: [] };
    const resolved = resolveSourceFile(patch.source, context);
    if (!resolved.ok) return { ok: false, data: null, metrics: [], issues: [issue('E_PATCH_SOURCE_PATH', 'warn', 'patch:' + patch.id, resolved.reason, 'patch source path rejected')] };
    try {
        const stat = fs.statSync(resolved.file);
        if (!stat.isFile()) throw new Error('source is not a regular file');
        if (stat.size > patch.source.maxBytes) throw new Error('source exceeds maxBytes');
        const data = JSON.parse(fs.readFileSync(resolved.file, 'utf8'));
        const values = {};
        const metrics = [];
        for (const metric of patch.projection.metrics) {
            const extracted = extractPath(data, metric.path);
            const raw = extracted.ok ? extracted.value : undefined;
            const displayValue = raw === undefined || raw === null ? '—' : (typeof raw === 'number' || typeof raw === 'boolean' ? String(raw) : redactSecrets(typeof raw === 'string' ? raw : JSON.stringify(raw), 120));
            values[metric.path] = displayValue;
            metrics.push({ label: metric.label, value: displayValue, tone: metric.tone });
        }
        const issues = [];
        for (const signal of patch.signals) {
            const extracted = extractPath(data, signal.whenPath);
            if (!extracted.ok) continue;
            if (!compareSignal(extracted.value, signal.op, signal.value)) continue;
            const value = typeof extracted.value === 'string' ? redactSecrets(extracted.value, 120) : extracted.value;
            const summary = { zh: renderPatchText(signal.message.zh, value), en: renderPatchText(signal.message.en, value) };
            issues.push(issue(signal.code, signal.severity, 'patch:' + patch.id, 'signal ' + signal.whenPath + ' ' + signal.op + (signal.value !== undefined ? ' ' + String(signal.value) : ''), summary, { patchId: patch.id, targetPlugin: patch.targetPlugin }));
        }
        return { ok: true, data, metrics, values, issues };
    } catch (error) {
        const reason = error && error.message ? error.message : String(error);
        return { ok: false, data: null, metrics: [], issues: [issue('E_PATCH_SOURCE_READ', 'warn', 'patch:' + patch.id, reason, 'patch source cannot be read')] };
    }
}

export function collectOfficerPatches({ officerId = '', dirName, env = process.env, profileDir = '', patchesEnabled = true, existingAdapters = [], serviceProbe = null, now = new Date() } = {}) {
    const observedAt = now instanceof Date ? now.toISOString() : new Date().toISOString();
    const dir = patchDirectory({ dirName, env });
    if (patchesEnabled !== true) return { enabled: false, dir, patches: [], adapters: [], issues: [], audit: [], observedAt };
    if (!fs.existsSync(dir)) return { enabled: true, dir, patches: [], adapters: [], issues: [], audit: [], observedAt };
    const stateRead = readState(dir);
    const state = stateRead.state;
    const issues = [...stateRead.issues];
    const patches = [];
    const adapters = [];
    let files = [];
    try { files = fs.readdirSync(dir).filter((name) => name.endsWith('.patch.json')).sort().slice(0, PATCH_LIMITS.maxPatches); } catch { files = []; }
    const activeTargets = new Set();
    for (const name of files) {
        const id = name.slice(0, -'.patch.json'.length);
        const file = path.join(dir, name);
        if (badPatchId(id)) { issues.push(issue('E_PATCH_ID', 'warn', 'patch:' + id, 'invalid patch file name', 'patch file ignored')); continue; }
        let text = '';
        let raw = null;
        try {
            const stat = fs.lstatSync(file);
            if (stat.isSymbolicLink() || !stat.isFile() || stat.size > PATCH_LIMITS.maxBytes) throw new Error('patch file is a link, too large, or not a regular file');
            text = fs.readFileSync(file, 'utf8');
            raw = JSON.parse(text);
        } catch (error) {
            issues.push(issue('E_PATCH_FILE', 'warn', 'patch:' + id, error && error.message ? error.message : String(error), 'patch file cannot be read; quarantined'));
            patches.push({ id, status: 'quarantined', enabled: false, targetPlugin: null });
            continue;
        }
        const sha256 = hashPatchText(text);
        const normalized = normalizeOfficerPatch(raw, { officerId, existingAdapters });
        if (!normalized.ok || normalized.patch.id !== id) {
            issues.push(...normalized.issues);
            if (normalized.ok) issues.push(issue('E_PATCH_ID_MISMATCH', 'warn', 'patch:' + id, 'file name does not match patch id', 'patch quarantined'));
            patches.push({ id, status: 'quarantined', enabled: false, targetPlugin: raw && raw.targetPlugin ? String(raw.targetPlugin) : null });
            continue;
        }
        const patch = normalized.patch;
        const stateEntry = stateEntryOf(state, id) || null;
        const wantsEnabled = Boolean(stateEntry && stateEntry.enabled === true);
        if (wantsEnabled && stateEntry.sha256 !== sha256) {
            issues.push(issue('E_PATCH_HASH_MISMATCH', 'warn', 'patch:' + id, 'enabled patch hash differs from saved digest', 'patch modified after enable; quarantined'));
            patches.push({ id, status: 'quarantined', enabled: false, targetPlugin: patch.targetPlugin, sha256, display: patch.display, origin: 'patch', maturity: 'experimental', canRollback: Boolean(stateEntry.previous) });
            continue;
        }
        if (!wantsEnabled) {
            patches.push({ id, status: 'disabled', enabled: false, targetPlugin: patch.targetPlugin, version: patch.version, sha256, display: patch.display, origin: 'patch', maturity: 'experimental', actions: patch.actions, enabledBy: stateEntry ? stateEntry.enabledBy : null, canRollback: Boolean(stateEntry && stateEntry.previous) });
            continue;
        }
        if (activeTargets.has(patch.targetPlugin)) {
            issues.push(issue('E_PATCH_DUPLICATE_TARGET', 'warn', 'patch:' + id, 'multiple enabled patches target ' + patch.targetPlugin, 'duplicate target plugin; patch quarantined'));
            patches.push({ id, status: 'quarantined', enabled: false, targetPlugin: patch.targetPlugin, sha256, display: patch.display, origin: 'patch', maturity: 'experimental', canRollback: Boolean(stateEntry.previous) });
            continue;
        }
        activeTargets.add(patch.targetPlugin);
        const sourceResult = readPatchSource(patch, { env, profileDir });
        issues.push(...sourceResult.issues);
        const mechanisms = evaluatePatchMechanisms(patch, sourceResult);
        const probe = probeFromContext(patch.probe, serviceProbe);
        const summaryValues = {};
        for (const [key, value] of Object.entries(sourceResult.values || {})) summaryValues[key.split('.').pop()] = value;
        let summary = null;
        if (patch.projection.summaryTemplate && sourceResult.ok) {
            const render = (template) => Object.entries(summaryValues).reduce((acc, [key, value]) => acc.split('{' + key + '}').join(String(value)), template);
            summary = { zh: redactSecrets(render(patch.projection.summaryTemplate.zh), 240), en: redactSecrets(render(patch.projection.summaryTemplate.en), 240) };
        }
        const status = sourceResult.ok ? 'enabled' : 'degraded';
        const record = {
            id,
            status,
            enabled: true,
            enabledBy: stateEntry.enabledBy || null,
            canRollback: Boolean(stateEntry.previous),
            targetPlugin: patch.targetPlugin,
            version: patch.version,
            sha256,
            origin: 'patch',
            maturity: 'experimental',
            display: patch.display,
            mode: patch.mode,
            source: patch.source ? { kind: patch.source.kind, root: patch.source.root, relativePath: patch.source.relativePath } : null,
            metrics: sourceResult.metrics,
            summary,
            actions: patch.actions,
            probe,
            mechanisms,
        };
        patches.push(record);
        adapters.push(normalizeAdapterDescriptor({
            name: patch.targetPlugin,
            capability: 'patch',
            mode: patch.mode,
            testedVersion: patch.version || null,
            maturity: 'experimental',
            origin: 'patch',
            patchId: id,
            display: patch.display,
            actions: patch.actions,
        }));
    }
    return { enabled: true, dir, patches, adapters, issues, audit: state.audit, observedAt };
}

export function createOfficerPatchesSection(collection, { observedAt } = {}) {
    const data = collection && typeof collection === 'object' ? collection : { enabled: false, patches: [], adapters: [], issues: [], audit: [] };
    const issues = Array.isArray(data.issues) ? data.issues : [];
    const patches = Array.isArray(data.patches) ? data.patches : [];
    return createSection({
        schema: OFFICER_PATCH_SECTION_SCHEMA,
        status: issues.length > 0 ? 'degraded' : 'ok',
        observedAt,
        source: 'patches',
        data: { enabled: data.enabled === true, patches, adapters: Array.isArray(data.adapters) ? data.adapters : [], audit: Array.isArray(data.audit) ? data.audit : [] },
        summary: { enabled: data.enabled === true, total: patches.length, active: patches.filter((entry) => entry && entry.status === 'enabled').length, quarantined: patches.filter((entry) => entry && entry.status === 'quarantined').length },
        issues,
    });
}

function writePatchState(dir, state) {
    writeAtomicJson(path.join(dir, 'state.json'), state);
}

function readPatchFile(dir, id) {
    const file = path.join(dir, id + '.patch.json');
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size > PATCH_LIMITS.maxBytes) throw new Error('patch file is a link, too large, or not a regular file');
    const text = fs.readFileSync(file, 'utf8');
    return { file, text, sha256: hashPatchText(text), raw: JSON.parse(text) };
}

export function saveOfficerPatch({ officerId = '', dirName, env = process.env, input, existingAdapters = [], allowOverrideBuiltin = false, enabledBy = 'llm', now = new Date() } = {}) {
    const normalized = normalizeOfficerPatch(input, { officerId, allowOverrideBuiltin, existingAdapters });
    if (!normalized.ok) return { ok: false, issues: normalized.issues };
    const patch = normalized.patch;
    const dir = patchDirectory({ dirName, env });
    const stateRead = readState(dir);
    const state = stateRead.state;
    const file = path.join(dir, patch.id + '.patch.json');
    let previous = null;
    if (fs.existsSync(file)) {
        try {
            const old = readPatchFile(dir, patch.id);
            const oldNormalized = normalizeOfficerPatch(old.raw, { officerId, allowOverrideBuiltin: true, existingAdapters });
            if (oldNormalized.ok) previous = { sha256: old.sha256, patch: oldNormalized.patch };
        } catch { previous = null; }
    }
    const text = serializeOfficerPatch(patch);
    const sha256 = hashPatchText(text);
    writeAtomicJson(file, patch);
    const written = fs.readFileSync(file, 'utf8');
    if (hashPatchText(written) !== sha256) return { ok: false, issues: [issue('E_PATCH_WRITE_READBACK', 'error', 'patch:' + patch.id, 'read-back hash mismatch after save', 'patch save could not be verified')] };
    state.patches[patch.id] = { enabled: false, sha256, enabledBy: null, updatedAt: now.toISOString(), previous };
    recordAudit(state, { at: now.toISOString(), action: 'save', id: patch.id, sha256, enabledBy });
    writePatchState(dir, state);
    const summary = { targetPlugin: patch.targetPlugin, source: patch.source, actions: patch.actions.map((action) => ({ id: action.id, transport: action.transport })) };
    return { ok: true, id: patch.id, sha256, enabled: false, summary, issues: [...stateRead.issues, operationIssue('E_PATCH_SAVED', { zh: '补丁已保存但尚未启用，请显式启用。', en: 'Patch saved but disabled; enable it explicitly.' }, patch.id, sha256, enabledBy)] };
}

export function enableOfficerPatch({ officerId = '', dirName, env = process.env, id, sha256, enabledBy = 'llm', patchesEnabled = true, existingAdapters = [], now = new Date() } = {}) {
    const fail = (code, summary, facts = {}) => ({ ok: false, id, issues: [issue(code, 'warn', 'patch:' + String(id || ''), summary, summary, facts)] });
    if (badPatchId(id)) return fail('E_PATCH_ID', 'patch id is invalid');
    if (typeof officerId !== 'string' || officerId === '') return fail('E_PATCH_OFFICER', 'officerId is required to enable a patch');
    if (patchesEnabled !== true) return fail('E_PATCH_DISABLED', 'patch channel is disabled in configuration');
    const dir = patchDirectory({ dirName, env });
    const stateRead = readState(dir);
    const state = stateRead.state;
    if (stateRead.issues.length > 0 && !stateEntryOf(state, id)) return { ok: false, id, issues: stateRead.issues };
    let file;
    try { file = readPatchFile(dir, id); } catch (error) { return fail('E_PATCH_MISSING', 'patch file cannot be read: ' + String(error && error.code ? error.code : error)); }
    if (typeof sha256 !== 'string' || sha256 === '' || sha256 !== file.sha256) return fail('E_PATCH_SHA_MISMATCH', 'enable requires the sha256 returned by save/validate for the current file');
    const normalized = normalizeOfficerPatch(file.raw, { officerId, existingAdapters });
    if (!normalized.ok) return { ok: false, id, issues: normalized.issues };
    if (normalized.patch.id !== id) return fail('E_PATCH_ID_MISMATCH', 'patch id does not match its file name');
    const prior = stateEntryOf(state, id);
    state.patches[id] = { enabled: true, sha256: file.sha256, enabledBy: enabledBy === 'ui' ? 'ui' : 'llm', updatedAt: now.toISOString(), previous: prior && prior.previous ? prior.previous : null };
    recordAudit(state, { at: now.toISOString(), action: 'enable', id, sha256: file.sha256, enabledBy: state.patches[id].enabledBy });
    writePatchState(dir, state);
    const confirm = readState(dir);
    if (!ownEnabled(confirm.state, id, file.sha256)) return fail('E_PATCH_WRITE_READBACK', 'patch state read-back mismatch after enable');
    return { ok: true, id, sha256: file.sha256, enabled: true, enabledBy: state.patches[id].enabledBy, issues: [operationIssue('E_PATCH_ENABLED', { zh: '本地补丁已启用。', en: 'Local patch enabled.' }, id, file.sha256, state.patches[id].enabledBy)] };
}

export function disableOfficerPatch({ dirName, env = process.env, id, enabledBy = 'llm', now = new Date() } = {}) {
    if (badPatchId(id)) return { ok: false, id, issues: [issue('E_PATCH_ID', 'warn', 'officer-patch', 'patch id is invalid', 'patch id invalid')] };
    const dir = patchDirectory({ dirName, env });
    const stateRead = readState(dir);
    const state = stateRead.state;
    const entry = stateEntryOf(state, id);
    if (!entry) return { ok: false, id, issues: [issue('E_PATCH_NOT_FOUND', 'warn', 'patch:' + id, 'patch is not registered in state', 'patch not found')] };
    entry.enabled = false;
    entry.enabledBy = enabledBy === 'ui' ? 'ui' : 'llm';
    entry.updatedAt = now.toISOString();
    recordAudit(state, { at: now.toISOString(), action: 'disable', id, sha256: entry.sha256, enabledBy: entry.enabledBy });
    writePatchState(dir, state);
    return { ok: true, id, sha256: entry.sha256, enabled: false, issues: [operationIssue('E_PATCH_DISABLED_BY_USER', { zh: '本地补丁已停用。', en: 'Local patch disabled.' }, id, entry.sha256, entry.enabledBy)] };
}

export function rollbackOfficerPatch({ officerId = '', dirName, env = process.env, id, enabledBy = 'llm', existingAdapters = [], now = new Date() } = {}) {
    if (badPatchId(id)) return { ok: false, id, issues: [issue('E_PATCH_ID', 'warn', 'officer-patch', 'patch id is invalid', 'patch id invalid')] };
    const dir = patchDirectory({ dirName, env });
    const stateRead = readState(dir);
    const state = stateRead.state;
    const entry = stateEntryOf(state, id);
    if (!entry) return { ok: false, id, issues: [issue('E_PATCH_ROLLBACK_MISSING', 'warn', 'patch:' + id, 'patch is not registered in state', 'patch not found')] };
    if (!entry.previous || !entry.previous.patch) return { ok: false, id, issues: [issue('E_PATCH_NO_PREVIOUS', 'warn', 'patch:' + id, 'no previous patch snapshot is available', 'no previous patch to roll back to')] };
    const normalized = normalizeOfficerPatch(entry.previous.patch, { officerId: officerId || (entry.previous.patch && entry.previous.patch.officer) || '', existingAdapters });
    if (!normalized.ok || normalized.patch.id !== id) return { ok: false, id, issues: normalized.ok ? [issue('E_PATCH_ID_MISMATCH', 'warn', 'patch:' + id, 'previous patch id mismatch', 'rollback rejected')] : normalized.issues };
    const restoredText = serializeOfficerPatch(normalized.patch);
    const restoredSha = hashPatchText(restoredText);
    if (entry.previous.sha256 !== restoredSha) return { ok: false, id, issues: [issue('E_PATCH_ROLLBACK_MISMATCH', 'warn', 'patch:' + id, 'previous patch snapshot hash mismatch', 'rollback snapshot is invalid')] };
    const file = path.join(dir, id + '.patch.json');
    writeAtomicJson(file, normalized.patch);
    const written = fs.readFileSync(file, 'utf8');
    if (hashPatchText(written) !== restoredSha) return { ok: false, id, issues: [issue('E_PATCH_WRITE_READBACK', 'error', 'patch:' + id, 'read-back hash mismatch after rollback', 'rollback could not be verified')] };
    state.patches[id] = { enabled: false, sha256: restoredSha, enabledBy: enabledBy === 'ui' ? 'ui' : 'llm', updatedAt: now.toISOString(), previous: null };
    recordAudit(state, { at: now.toISOString(), action: 'rollback', id, sha256: restoredSha, enabledBy: state.patches[id].enabledBy });
    writePatchState(dir, state);
    return { ok: true, id, sha256: restoredSha, enabled: false, issues: [operationIssue('E_PATCH_ROLLED_BACK', { zh: '本地补丁已回滚到上一版本（未启用）。', en: 'Local patch rolled back to previous version (disabled).' }, id, restoredSha, state.patches[id].enabledBy)] };
}

function ownEnabled(state, id, sha256) {
    const entry = stateEntryOf(state, id);
    return Boolean(entry && entry.enabled === true && entry.sha256 === sha256);
}
