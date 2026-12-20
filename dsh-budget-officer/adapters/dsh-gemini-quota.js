import { probePackage, buildDescriptor } from './shared.js';

export const id = 'dsh-gemini-quota';
export const descriptor = buildDescriptor({
    id, name: 'dsh-gemini-quota', role: 'data',
    capabilities: ['gemini-account-pool','quota','actual-model-guard'],
    surface: ['routes:/plugins/dsh-gemini-quota/quota','routes:/plugins/dsh-gemini-quota/pool','routes:/plugins/dsh-gemini-quota/actual'], testedVersion: '0.3.2',
    summary: 'Gemini 多号池、逐号额度/冷却与实际模型降级守卫；预算官同源读取其只读路由并纳入额度与交叉核验。',
    install: 'dsh-gemini-quota',
});

export function collect({ env = process.env } = {}) {
    const profile = probePackage(env, 'dsh-gemini-quota');
    return {
        descriptor: { ...descriptor, installed: profile.installed, enabled: profile.enabled, version: profile.version, source: profile.source },
        data: { available: profile.installed, mode: 'client-route', routes: ['/plugins/dsh-gemini-quota/quota','/plugins/dsh-gemini-quota/pool','/plugins/dsh-gemini-quota/actual'], note: 'same-origin read-only routes; account credentials never leave the host' },
    };
}
