import { probePackage, buildDescriptor } from './shared.js';

export const id = 'dsh-os-quota';
export const descriptor = buildDescriptor({
    id, name: 'dsh-os-quota', role: 'control',
    capabilities: ['token-job-disk-budgets','admission','tool-pre-execute-enforcement','runtime-quota-set'],
    surface: ['tools:quota_status','tools:quota_set','tools:quota_admit','tools:quota_consume','tools:quota_enforce_status'], testedVersion: '0.2.6',
    summary: '探测 dsh-os-quota 安装与版本；硬控制方案仅作方案预览，运行时写入契约尚未实测。',
    install: 'dsh-os-quota',
    compatibility: 'unverified',
});

export function collect({ env = process.env } = {}) {
    const profile = probePackage(env, 'dsh-os-quota');
    return {
        descriptor: { ...descriptor, installed: profile.installed, enabled: profile.enabled, version: profile.version, source: profile.source, writable: false, switchable: false, compatibility: 'unverified' },
        data: {
            available: profile.installed,
            nativeUnit: 'rawTokens',
            writeSurface: 'tools:quota_set',
            readSurface: 'tools:quota_status',
            note: 'adapter skeleton ready; runtime tool invocation contract must pass the isolated probe before switchable=true',
        },
    };
}
