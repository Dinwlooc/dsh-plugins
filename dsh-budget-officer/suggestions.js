import { probePackage } from './adapters/shared.js';

/**
 * Standalone scheme suggestions: plugins that are NOT part of the linked
 * integration matrix. The matrix lists supported linkage sources (uninstalled
 * ones are optional installs by default); these entries are independent
 * install recommendations that fill control gaps without an adapter.
 */
export const STANDALONE_SUGGESTIONS = Object.freeze([
    {
        id: 'dsh-context',
        package: 'dsh-context',
        role: 'data',
        capabilities: ['context-composition'],
        summary: 'Linked by dsh-cost-meter for finer usage detail based on context composition; Budget Officer does not link it directly.',
    },
]);

export function collectSuggestions({ env = process.env, adapterIds = [], watchedPlugins = null } = {}) {
    const ids = new Set(adapterIds);
    const watched = Array.isArray(watchedPlugins) ? new Set(watchedPlugins) : null;
    return STANDALONE_SUGGESTIONS
        .filter((item) => !ids.has(item.id))
        .filter((item) => !watched || watched.has(item.package))
        .map((item) => {
            const profile = probePackage(env, item.package);
            return { ...item, installed: profile.installed, enabled: profile.enabled, version: profile.version };
        });
}
