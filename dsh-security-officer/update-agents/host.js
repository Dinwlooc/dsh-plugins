// Host update agent: wraps the built-in update path (host pluginManager scan)
// into the kernel data interface. It never starts a network scan itself; the
// overview passes the cached scan, so opening the panel stays local.
import { officerErrorIssue } from '../issues.js';

export const hostUpdateAgent = Object.freeze({
    id: 'host',
    kind: 'host',
    maturity: 'stable',
    origin: 'builtin',
    label: Object.freeze({ zh: '宿主插件管理器', en: 'Host plugin manager' }),
    description: Object.freeze({
        zh: '安全官内置更新链路：经宿主 pluginManager 查询版本，用户在面板确认后安装。',
        en: 'Built-in update path: queries versions through the host pluginManager and installs after user confirmation in the panel.',
    }),
    async collect(context = {}) {
        const observedAt = typeof context.capturedAt === 'string' ? context.capturedAt : new Date().toISOString();
        const manager = context.pluginManager;
        const base = {
            observedAt,
            installed: true,
            version: null,
            available: false,
            pending: false,
            source: { kind: 'host-service', detail: 'pluginManager' },
            autoTasks: [],
            plans: [],
            records: [],
            failures: [],
            issues: [],
        };
        if (!manager || typeof manager.listBundles !== 'function') {
            return { ...base, issues: [officerErrorIssue('host pluginManager is unavailable', { code: 'E_UPDATE_AGENT_HOST_UNAVAILABLE', severity: 'warn', facts: { agent: 'host' } })] };
        }
        const scan = context.hostScan && context.hostScan.ok === true ? context.hostScan : null;
        const plans = [];
        if (scan && Array.isArray(scan.bundles)) {
            for (const bundle of scan.bundles) {
                if (!bundle || bundle.status !== 'update-available' || !bundle.latest) continue;
                plans.push({
                    name: bundle.name,
                    from: bundle.installedVersion ?? null,
                    to: bundle.latest.version ?? null,
                    status: 'update-available',
                });
            }
        }
        return { ...base, available: true, pending: context.hostScanPending === true && plans.length === 0, plans, issues: [] };
    },
});
