// Officer integration kit - read-only consumer helper for the open officer data channel.
import { createDiagnosticIssue } from './diagnostics.js';

export const READ_MODEL_SCHEMA = 'dsh-officer-platform/read-model@1';
export const PLATFORM_SERVICE_NAME = 'officerPlatform';
export const PLATFORM_SERVICE_SCHEMA = 'dsh-officer-platform/service@1';
export const PLATFORM_REGISTRY_SYMBOL = Symbol.for('dinwlooc.officer-platform.registry');

export function getOfficerPlatformService(ctx) {
    let service;
    try { service = typeof ctx?.get === 'function' ? ctx.get(PLATFORM_SERVICE_NAME) : undefined; } catch { service = undefined; }
    if (service && typeof service.getSnapshot === 'function') return service;
    const state = globalThis[PLATFORM_REGISTRY_SYMBOL];
    if (state && state.service && state.providers && state.providers.size > 0) return state.service;
    return null;
}

function unavailable(code, officerId, sectionId, detail) {
    const issue = createDiagnosticIssue({
        code, severity: 'warn', layer: 'officer', source: String(officerId || 'officer-platform'),
        user: {
            title: { zh: '集成数据通道不可用', en: 'Integration data channel unavailable' },
            summary: { zh: '优先数据源不可用，已回退本地数据', en: 'Preferred data source unavailable; using local fallback' },
            nextSteps: [],
        },
        developer: { observed: detail },
        llm: { summary: code + ': ' + detail, facts: { officerId, sectionId } },
    });
    return { ok: false, code, officerId, sectionId, issue };
}

/** Read one versioned section; incompatible, unavailable, or stale data returns ok:false for fallback. */
export async function readOfficerSection(ctx, officerId, sectionId, { expectedSchema, maxAgeMs, allowStale = false } = {}) {
    const service = getOfficerPlatformService(ctx);
    if (!service || typeof service.getSection !== 'function') {
        return unavailable('E_PLATFORM_UNAVAILABLE', officerId, sectionId, 'officerPlatform service unavailable');
    }
    let result;
    try {
        result = await service.getSection(officerId, sectionId, { expectedSchema, maxAgeMs });
    } catch (error) {
        return unavailable('E_PLATFORM_ERROR', officerId, sectionId, String(error && error.message ? error.message : error));
    }
    if (!result || result.ok !== true) {
        return result && typeof result === 'object'
            ? result
            : unavailable('E_SECTION_UNAVAILABLE', officerId, sectionId, 'empty section result');
    }
    if (result.stale === true && allowStale !== true) {
        return {
            ...unavailable('E_SECTION_STALE', officerId, sectionId, 'section stale: ' + String(result.observedAt || 'unknown')),
            section: result,
        };
    }
    return result;
}
