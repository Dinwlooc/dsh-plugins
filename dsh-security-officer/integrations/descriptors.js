// Compatibility descriptors for watched integration plugins.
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
        service: Object.freeze({ name: 'pluginTrust', methods: Object.freeze(['declare', 'get', 'list', 'isReviewed']) }),
        routes: Object.freeze([
            '/plugin-trust/report.json',
            '/plugin-trust/review',
            '/plugin-trust/inspect',
            '/plugin-trust/audit',
            '/plugin-trust/enable',
        ]),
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
        redirect: null,
    }),
});

export const RUNTIME_ALIASES = Object.freeze({
    'dsh-dashcam': Object.freeze(['dsh-dashcam-host']),
});
