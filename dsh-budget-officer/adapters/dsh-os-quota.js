import { probePackage, buildDescriptor } from './shared.js';

export const id = 'dsh-os-quota';
export const descriptor = buildDescriptor({
    id, name: 'dsh-os-quota', role: 'control',
    capabilities: ['token-job-disk-budgets','admission','tool-pre-execute-enforcement','runtime-quota-set'],
    surface: ['tools:quota_status','tools:quota_set','tools:quota_admit','tools:quota_consume','tools:quota_enforce_status'], testedVersion: '0.2.6',
    summary: 'token/job/disk 预算准入与可选 tool 级 pre-execute 执行；首个硬控制适配器候选，运行时可通过 quota_set 写入 scope 限额。',
    install: 'dsh-os-quota',
});

export function collect({ env = process.env } = {}) {
    const profile = probePackage(env, 'dsh-os-quota');
    return {
        descriptor: { ...descriptor, installed: profile.installed, enabled: profile.enabled, version: profile.version, source: profile.source, writable: false, switchable: false },
        data: {
            available: profile.installed,
            nativeUnit: 'rawTokens',
            writeSurface: 'tools:quota_set',
            readSurface: 'tools:quota_status',
            note: 'adapter skeleton ready; runtime tool invocation contract must pass the isolated probe before switchable=true',
        },
    };
}
