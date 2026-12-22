// Officer integration kit - versioned read model and open read-only data channel.
// Other local plugins consume the stable host service (ctx.get('officerPlatform'))
// or the process-wide registry fallback; never read an officer's private files.
import { createDiagnosticIssue } from './diagnostics.js';

export const READ_MODEL_SCHEMA = 'dsh-officer-platform/read-model@1';
export const READ_MODEL_CONTRACT_VERSION = '1';
export const PLATFORM_SERVICE_NAME = 'officerPlatform';
export const PLATFORM_SERVICE_SCHEMA = 'dsh-officer-platform/service@1';
export const PLATFORM_REGISTRY_SYMBOL = Symbol.for('dinwlooc.officer-platform.registry');

export function createSection({ schema, status = 'ok', observedAt, stale = false, source = '', data = null, summary = null, issues = [] } = {}) {
    return {
        schema: typeof schema === 'string' ? schema : 'dsh-officer-platform/section@1',
        status: ['ok', 'degraded', 'unavailable'].includes(status) ? status : 'degraded',
        observedAt: typeof observedAt === 'string' ? observedAt : new Date().toISOString(),
        stale: stale === true,
        source: String(source || ''),
        data,
        summary: summary ?? null,
        issues: Array.isArray(issues) ? issues : [],
    };
}

export function createOfficerReadModel({ officerId, displayName = '', version = '', status = 'ok', capturedAt, capabilities = [], sections = {}, actions = [], issues = [] } = {}) {
    return {
        schema: READ_MODEL_SCHEMA,
        contractVersion: READ_MODEL_CONTRACT_VERSION,
        officerId: typeof officerId === 'string' ? officerId : '',
        displayName: typeof displayName === 'string' ? displayName : '',
        version: typeof version === 'string' ? version : '',
        status: ['ok', 'degraded', 'unavailable', 'disabled'].includes(status) ? status : 'ok',
        capturedAt: typeof capturedAt === 'string' ? capturedAt : new Date().toISOString(),
        capabilities: Array.isArray(capabilities) ? [...capabilities] : [],
        sections: sections && typeof sections === 'object' && !Array.isArray(sections) ? sections : {},
        actions: Array.isArray(actions) ? actions : [],
        issues: Array.isArray(issues) ? issues : [],
    };
}

function platformState() {
    let state = globalThis[PLATFORM_REGISTRY_SYMBOL];
    if (!state || typeof state !== 'object') {
        state = { providers: new Map(), listeners: new Set() };
        const service = {
            schema: PLATFORM_SERVICE_SCHEMA,
            platform: READ_MODEL_SCHEMA,
            contractVersion: READ_MODEL_CONTRACT_VERSION,
            describe() {
                return {
                    schema: PLATFORM_SERVICE_SCHEMA,
                    platform: READ_MODEL_SCHEMA,
                    contractVersion: READ_MODEL_CONTRACT_VERSION,
                    officers: [...state.providers.keys()].map((id) => state.providers.get(id).describe()),
                };
            },
            async getSnapshot(officerId) {
                const provider = state.providers.get(officerId);
                if (!provider) return null;
                const model = await provider.getSnapshot();
                return model && typeof model === 'object' ? model : null;
            },
            async getSection(officerId, sectionId, options = {}) {
                const provider = state.providers.get(officerId);
                if (!provider) {
                    return {
                        ok: false, officerId, sectionId, code: 'E_OFFICER_UNAVAILABLE',
                        issue: createDiagnosticIssue({
                            code: 'E_OFFICER_UNAVAILABLE', severity: 'warn', layer: 'officer', source: String(officerId || 'officer-platform'),
                            user: { title: { zh: '集成官未就绪', en: 'Officer unavailable' }, summary: { zh: '请求的数据通道不可用', en: 'Requested officer data channel is unavailable' }, nextSteps: [] },
                            developer: { observed: 'officer not registered: ' + String(officerId) },
                            llm: { summary: 'officer unavailable: ' + String(officerId) },
                        }),
                    };
                }
                let model = null;
                let section = null;
                try {
                    if (typeof provider.getSection === 'function') {
                        const direct = await provider.getSection(sectionId, options);
                        if (direct && typeof direct === 'object' && direct.schema) {
                            section = direct;
                            model = { schema: READ_MODEL_SCHEMA, contractVersion: READ_MODEL_CONTRACT_VERSION, officerId, displayName: provider.displayName || '', version: provider.version || '', status: 'ok', capturedAt: direct.observedAt };
                        } else if (direct && direct.model && direct.section) {
                            model = direct.model;
                            section = direct.section;
                        }
                    }
                    if (!section) {
                        model = await this.getSnapshot(officerId);
                        if (!model) {
                            return {
                                ok: false, officerId, sectionId, code: 'E_OFFICER_UNAVAILABLE',
                                issue: createDiagnosticIssue({
                                    code: 'E_OFFICER_UNAVAILABLE', severity: 'warn', layer: 'officer', source: String(officerId || 'officer-platform'),
                                    user: { title: { zh: '集成官未就绪', en: 'Officer unavailable' }, summary: { zh: '请求的数据通道不可用', en: 'Requested officer data channel is unavailable' }, nextSteps: [] },
                                    developer: { observed: 'empty snapshot: ' + String(officerId) },
                                    llm: { summary: 'officer unavailable: ' + String(officerId) },
                                }),
                            };
                        }
                    }
                } catch (error) {
                    return {
                        ok: false, officerId, sectionId, code: 'E_OFFICER_ERROR',
                        issue: createDiagnosticIssue({
                            code: 'E_OFFICER_ERROR', severity: 'error', layer: 'officer', source: String(officerId || 'officer-platform'),
                            user: { title: { zh: '集成官异常', en: 'Officer error' }, summary: { zh: '数据通道运行异常，已回退', en: 'Data channel failed; consumer should fall back' }, nextSteps: [] },
                            developer: { observed: String(error && error.message ? error.message : error) },
                            llm: { summary: 'officer snapshot error: ' + String(error && error.message ? error.message : error) },
                        }),
                    };
                }
                if (model && (model.schema !== READ_MODEL_SCHEMA || model.contractVersion !== READ_MODEL_CONTRACT_VERSION)) {
                    return { ok: false, officerId, sectionId, code: 'E_READ_MODEL_SCHEMA_MISMATCH', issue: createDiagnosticIssue({ code: 'E_READ_MODEL_SCHEMA_MISMATCH', severity: 'warn', layer: 'officer', source: String(officerId || 'officer-platform'), user: { summary: { zh: '读模型契约不匹配，已回退', en: 'Read model schema mismatch; fell back' }, nextSteps: [] }, developer: { expectedContract: READ_MODEL_SCHEMA + '@' + READ_MODEL_CONTRACT_VERSION, observed: String(model.schema) + '@' + String(model.contractVersion) }, llm: { summary: 'read model schema mismatch' } }) };
                }
                if (model && (model.status === 'unavailable' || model.status === 'disabled')) {
                    return { ok: false, officerId, sectionId, code: 'E_OFFICER_UNAVAILABLE', issue: createDiagnosticIssue({ code: 'E_OFFICER_UNAVAILABLE', severity: 'warn', layer: 'officer', source: String(officerId || 'officer-platform'), user: { summary: { zh: '集成官当前不可用，已回退', en: 'Officer unavailable; fell back' }, nextSteps: [] }, developer: { observed: 'officer status: ' + String(model.status) }, llm: { summary: 'officer status ' + String(model.status) } }) };
                }
                section = section || (model.sections && model.sections[sectionId]);
                if (!section) {
                    return {
                        ok: false, officerId, sectionId, code: 'E_SECTION_UNAVAILABLE',
                        issue: createDiagnosticIssue({
                            code: 'E_SECTION_UNAVAILABLE', severity: 'warn', layer: 'officer', source: String(officerId || 'officer-platform'),
                            user: { title: { zh: '数据段不可用', en: 'Section unavailable' }, summary: { zh: '请求的数据段未提供', en: 'Requested data section is not exposed' }, nextSteps: [] },
                            developer: { observed: 'missing section: ' + String(sectionId) },
                            llm: { summary: 'section unavailable: ' + String(officerId) + '/' + String(sectionId) },
                        }),
                    };
                }
                if (section.status === 'unavailable') {
                    return { ok: false, officerId, sectionId, code: 'E_SECTION_UNAVAILABLE', issue: createDiagnosticIssue({ code: 'E_SECTION_UNAVAILABLE', severity: 'warn', layer: 'officer', source: String(officerId || 'officer-platform'), user: { summary: { zh: '数据段当前不可用，已回退', en: 'Section unavailable; fell back' }, nextSteps: [] }, developer: { observed: 'section status unavailable: ' + String(sectionId) }, llm: { summary: 'section status unavailable: ' + String(sectionId) } }) };
                }
                if (options && typeof options.expectedSchema === 'string' && section.schema !== options.expectedSchema) {
                    return {
                        ok: false, officerId, sectionId, code: 'E_SCHEMA_MISMATCH',
                        issue: createDiagnosticIssue({
                            code: 'E_SCHEMA_MISMATCH', severity: 'warn', layer: 'officer', source: String(officerId || 'officer-platform'),
                            user: { title: { zh: '数据契约不匹配', en: 'Schema mismatch' }, summary: { zh: '数据段版本与调用方要求不一致，已回退', en: 'Section schema differs from the consumer contract; fell back' }, nextSteps: [] },
                            developer: { expectedContract: options.expectedSchema, observed: String(section.schema) },
                            llm: { summary: 'schema mismatch: expected ' + options.expectedSchema + ', got ' + String(section.schema), facts: { expected: options.expectedSchema, actual: String(section.schema) } },
                        }),
                    };
                }
                const observedAt = typeof section.observedAt === 'string' ? section.observedAt : (model && model.capturedAt);
                const observedMs = Date.parse(observedAt);
                const maxAgeMs = Number(options && options.maxAgeMs);
                const expired = Number.isFinite(maxAgeMs) && maxAgeMs > 0 && (!Number.isFinite(observedMs) || (Date.now() - observedMs > maxAgeMs));
                return {
                    ok: true,
                    officerId,
                    sectionId,
                    schema: section.schema,
                    status: section.status || 'ok',
                    observedAt,
                    stale: section.stale === true || expired,
                    source: section.source || '',
                    data: section.data,
                    summary: section.summary ?? null,
                    issues: Array.isArray(section.issues) ? section.issues : [],
                    officer: { displayName: (model && model.displayName) || '', version: (model && model.version) || '', status: (model && model.status) || 'ok' },
                };
            },
            subscribe(listener) {
                if (typeof listener !== 'function') return () => {};
                state.listeners.add(listener);
                return () => state.listeners.delete(listener);
            },
            notify(officerId, model) {
                for (const listener of [...state.listeners]) {
                    try { listener({ officerId, schema: READ_MODEL_SCHEMA, capturedAt: model && model.capturedAt ? model.capturedAt : new Date().toISOString() }); } catch { /* best effort */ }
                }
            },
            _reset() { state.providers.clear(); state.listeners.clear(); },
        };
        state.service = service;
        try {
            Object.defineProperty(globalThis, PLATFORM_REGISTRY_SYMBOL, { value: state, enumerable: false, configurable: true });
        } catch { globalThis[PLATFORM_REGISTRY_SYMBOL] = state; }
    }
    return state;
}

export function getOfficerPlatformService(ctx) {
    let service;
    try { service = typeof ctx?.get === 'function' ? ctx.get(PLATFORM_SERVICE_NAME) : undefined; } catch { service = undefined; }
    if (service && typeof service.getSnapshot === 'function') return service;
    const state = globalThis[PLATFORM_REGISTRY_SYMBOL];
    return state && state.providers && state.providers.size > 0 ? state.service : null;
}

export function registerOfficerPlatform(ctx, { officerId, version = '', displayName = '', capabilities = [], getSnapshot, getSection } = {}) {
    if (typeof officerId !== 'string' || officerId === '') throw new Error('officer platform registration requires officerId');
    if (typeof getSnapshot !== 'function') throw new Error('officer platform registration requires getSnapshot');
    const state = platformState();
    const service = state.service;
    if (typeof ctx?.provide === 'function') {
        try { ctx.provide(PLATFORM_SERVICE_NAME, service); } catch { /* already provided on this root */ }
    }
    const provider = {
        officerId,
        version,
        displayName,
        capabilities: Array.isArray(capabilities) ? [...capabilities] : [],
        getSnapshot,
        ...(typeof getSection === 'function' ? { getSection } : {}),
        describe: () => ({ officerId, version, displayName, capabilities: Array.isArray(capabilities) ? [...capabilities] : [] }),
    };
    state.providers.set(officerId, provider);
    let disposed = false;
    const registration = {
        officerId,
        publish(model) {
            if (disposed) return;
            service.notify(officerId, model);
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            if (state.providers.get(officerId) === provider) state.providers.delete(officerId);
        },
    };
    if (typeof ctx?.effect === 'function') {
        ctx.effect(() => () => registration.dispose(), 'officer-kit: platform provider ' + officerId);
    }
    return registration;
}
