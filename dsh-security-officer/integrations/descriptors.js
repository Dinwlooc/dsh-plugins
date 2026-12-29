// Compatibility descriptors for watched integration plugins.
// Baseline mechanism interface: an adapter may declare `mechanisms.reviewAfterUpdate`
// statically, or its collector may return a conditional `mechanisms.reviewAfterUpdate` state.
export const INTEGRATION_ADAPTERS = Object.freeze({
    'dsh-score': Object.freeze({
        capability: 'quality',
        mode: 'matrix',
        collector: 'score',
        surface: 'tools',
        testedVersion: '0.2.40',
        tools: Object.freeze(['score', 'score_report', 'score_badge']),
        redirect: null,
    }),
    'dsh-dashcam': Object.freeze({
        capability: 'ledger',
        mode: 'suggested',
        surface: 'routes+overlay',
        testedVersion: '2.2.0',
        routes: Object.freeze([
            '/api/dsh-dashcam/status',
            '/api/dsh-dashcam/records',
            '/api/dsh-dashcam/history',
            '/api/dsh-dashcam/sessions',
            '/api/dsh-dashcam/search',
        ]),
    }),
    'dsh-defend': Object.freeze({
        capability: 'defend',
        mode: 'suggested',
        surface: 'service+tools',
        testedVersion: '0.5.3',
    }),
    '@toryn899/dsh-plugin-trust': Object.freeze({
        capability: 'trust',
        mode: 'matrix',
        collector: 'trust',
        surface: 'service+routes',
        testedVersion: '0.9.2',
        maturity: 'experimental',
        maturityNote: Object.freeze({
            zh: '信任报告的路由与持久化结构仍在演进，联动可能随上游版本调整。',
            en: 'Trust report routes and persisted structure are still evolving; the linkage may change with upstream versions.',
        }),
        service: Object.freeze({ name: 'pluginTrust', methods: Object.freeze(['declare', 'get', 'list', 'isReviewed']) }),
        routes: Object.freeze([
            '/plugin-trust/report.json',
            '/plugin-trust/review',
            '/plugin-trust/inspect',
            '/plugin-trust/audit',
            '/plugin-trust/enable',
        ]),
        actions: Object.freeze([
            Object.freeze({ id: 'review', route: '/plugin-trust/review', body: Object.freeze({ reviewed: true }), primary: true }),
            Object.freeze({ id: 'enable', route: '/plugin-trust/enable' }),
        ]),
        redirect: null,
    }),
    '@dinwlooc/dsh-open-source-sentinel': Object.freeze({
        capability: 'open-source',
        mode: 'matrix',
        collector: 'sentinel',
        surface: 'service+tools',
        testedVersion: '0.1.0',
        service: Object.freeze({ name: 'openSourceSentinel', methods: Object.freeze(['refresh', 'getCache', 'scanRepository', 'checkPackage', 'describeConfig']) }),
        tools: Object.freeze(['sentinel_scan', 'sentinel_publish_check', 'sentinel_config']),
        redirect: null,
    }),
    'dsh-plugin-airlock': Object.freeze({
        capability: 'airlock',
        mode: 'matrix',
        collector: 'airlock',
        surface: 'service+slots',
        testedVersion: '0.2.1',
        service: Object.freeze({ name: 'airlock', methods: Object.freeze(['registerScanner']) }),
        slots: Object.freeze(['plugins.install.gate', 'plugins.detail.badge', 'plugins.detail.section', 'plugins.add.actions', 'shell.overlay', 'plugins.bundle.config']),
        rpc: Object.freeze(['scanInstalled', 'trust']),
        actions: Object.freeze([
            Object.freeze({ id: 'rescan', rpc: 'airlock.scanInstalled' }),
            Object.freeze({ id: 'trust', rpc: 'airlock.trust', primary: true }),
        ]),
        mechanisms: Object.freeze({ reviewAfterUpdate: true }),
        redirect: null,
    }),
    'dsh-aupdate': Object.freeze({
        capability: 'updater',
        mode: 'matrix',
        collector: 'aupdate',
        surface: 'files',
        testedVersion: '1.1.0',
        maturity: 'experimental',
        maturityNote: Object.freeze({
            zh: '单向只读其落盘状态文件（settings/lastrun/history/failures），只显示不改写；更新代理卡片与联动矩阵共用该适配数据。',
            en: 'Reads its persisted state files single direction (settings/lastrun/history/failures); display only, never writes. The update agents card and the matrix share this adapter data.',
        }),
        redirect: null,
    }),
});

export const RUNTIME_ALIASES = Object.freeze({
    'dsh-dashcam': Object.freeze(['dsh-dashcam-host']),
});
