// Officer kit self-test: config kernel, HTTP same-origin, diagnostics redaction, adapters, read model, platform client.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import {
    createConfigStore, writeAtomicJson, readJsonFile,
    sendJson, readJsonBody, assertTrustedRequest, rejectCrossOrigin, createSseHub,
    createDiagnosticIssue, issueFromError, redactSecrets,
    createActionDescriptor, createActionResult,
    probeService, probeTools, deriveCompatibility,
    createSection, createOfficerReadModel, registerOfficerPlatform, getOfficerPlatformService,
    readOfficerSection,
} from './index.js';

const SK_SECRET = ['sk', 'proj-ABCDEFGHIJKLMNOPQRSTUV'].join('-');
const GHP_SECRET = ['ghp', '1234567890abcdefghijklmnopqrstuvwxyz'].join('_');
let pass = 0;
let fail = 0;
const check = (name, ok, detail = '') => {
    if (ok) { pass += 1; console.log('PASS ' + name); }
    else { fail += 1; console.log('FAIL ' + name + (detail ? ' :: ' + detail : '')); }
};
const rejects = (name, fn) => {
    try { fn(); check(name, false, 'accepted'); } catch { check(name, true); }
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'officer-kit-'));
try {
    // config kernel
    const store = createConfigStore({
        dirName: 'probe-officer',
        home: tmp,
        rawConfig: { count: 3, bad: 'ignored' },
        fields: [
            { key: 'enabled', defaultValue: true, validate: (v) => typeof v === 'boolean' ? { ok: true, value: v } : { ok: false, error: 'expected boolean' } },
            { key: 'count', defaultValue: 1, validate: (v) => Number.isInteger(v) && v > 0 ? { ok: true, value: v } : { ok: false, error: 'expected positive integer' } },
            { key: 'mode', defaultValue: 'safe', validate: (v) => ['safe', 'fast'].includes(v) ? { ok: true, value: v } : { ok: false, error: 'bad mode' } },
        ],
    });
    check('config raw config overrides default', store.config.count === 3 && store.sources.count === 'config');
    check('config invalid raw value falls back to default', store.config.mode === 'safe' && store.sources.mode === 'default');
    const saved = store.set('mode', 'fast');
    check('config set persists and returns source', saved.ok === true && saved.source === 'persisted' && store.config.mode === 'fast');
    check('config persisted value reaches disk', readJsonFile(store.configFile, {}).mode === 'fast');
    const bad = store.set('count', -1);
    check('config invalid set rejected', bad.ok === false && /invalid value/.test(bad.error));
    const unknown = store.set('nope', 1);
    check('config unknown key rejected', unknown.ok === false && /unknown key/.test(unknown.error));
    const reloaded = createConfigStore({ dirName: 'probe-officer', home: tmp, rawConfig: { mode: 'safe' }, fields: [
        { key: 'mode', defaultValue: 'safe', validate: (v) => ['safe', 'fast'].includes(v) ? { ok: true, value: v } : { ok: false, error: 'bad' } },
    ] });
    check('config persisted overrides raw config', reloaded.config.mode === 'fast' && reloaded.sources.mode === 'persisted');
    check('config describe exposes default/value/source', reloaded.describeFields()[0].value === 'fast' && reloaded.describeFields()[0].defaultValue === 'safe');

    // http same-origin / body / SSE
    const req = { headers: { origin: 'http://127.0.0.1:1234', host: '127.0.0.1:1234' } };
    let trusted = true;
    try { assertTrustedRequest(req); } catch { trusted = false; }
    check('same-origin request accepted', trusted);
    rejects('cross-origin request rejected', () => assertTrustedRequest({ headers: { origin: 'http://evil.example', host: '127.0.0.1:1234' } }));
    rejects('null origin rejected', () => assertTrustedRequest({ headers: { origin: 'null', host: '127.0.0.1:1234' } }));
    check('no Origin header (CLI/test client) accepted', (() => { try { assertTrustedRequest({ headers: { host: '127.0.0.1:1234' } }); return true; } catch { return false; } })());
    let seen = null;
    const fakeRes = { writeHead(s, h) { this.status = s; this.headers = h; }, end(b) { seen = { status: this.status, body: JSON.parse(b) }; } };
    const blocked = rejectCrossOrigin({ headers: { origin: 'http://evil.example', host: '127.0.0.1:1234' } }, fakeRes);
    check('rejectCrossOrigin writes 403 JSON', blocked === true && seen.status === 403 && seen.body.ok === false);
    const bodyReq = new EventEmitter();
    const bodyPromise = readJsonBody(bodyReq);
    bodyReq.emit('data', Buffer.from('{"a":1}'));
    bodyReq.emit('end');
    check('readJsonBody parses JSON', (await bodyPromise).a === 1);
    const hub = createSseHub();
    const writes = [];
    const client = { write(t) { writes.push(t); }, on() {}, end() { writes.push('END'); } };
    hub.attach(client);
    hub.broadcast({ ok: true });
    hub.close();
    check('SSE hub broadcasts and closes clients', writes.some((w) => w.includes('event: overview')) && writes.some((w) => w.includes('"ok":true')) && writes.includes('END'));

    // diagnostics + redaction
    const secretLine = 'const api_key = "' + SK_SECRET + '"; const token = "' + GHP_SECRET + '";';
    const masked = redactSecrets(secretLine);
    check('redactSecrets hides sk- and ghp- tokens', !masked.includes(SK_SECRET) && !masked.includes(GHP_SECRET) && masked.includes('[REDACTED]'));
    check('redactSecrets hides Authorization Bearer', !redactSecrets('Authorization: Bearer abcdefghijklmnopqrstuvwxyz').includes('abcdefghijklmnopqrstuvwxyz'));
    const issue = createDiagnosticIssue({ code: 'E_TEST', severity: 'warn', source: 'probe', user: { summary: { zh: '测试', en: 'test' }, nextSteps: [{ zh: '重试', en: 'retry' }] }, developer: { observed: secretLine }, llm: { summary: 'test', facts: { x: 1 } } });
    check('issue carries tri-party projection and redaction', issue.schema === 'dsh-officer-kit/diagnostic-issue@1' && issue.redacted === true && issue.user.summary.en === 'test' && !issue.developer.observed.includes(SK_SECRET) && issue.llm.facts.x === 1);
    const fromError = issueFromError(new Error('failed with ' + SK_SECRET), { code: 'E_BOOM', source: 'probe' });
    check('issueFromError redacts raw error', fromError.code === 'E_BOOM' && !fromError.developer.rawError.includes(SK_SECRET));

    // actions + adapters
    const action = createActionDescriptor({ id: 'rescan', label: { zh: '重扫', en: 'Rescan' }, tone: 'primary', transport: 'host-rpc', rpc: 'x.y', availability: 'disabled', disabledIssue: issue });
    check('action descriptor normalized', action.schema.endsWith('action-descriptor@1') && action.tone === 'primary' && action.availability === 'disabled' && action.disabledIssue === issue);
    const result = createActionResult({ ok: true, actionId: 'rescan', summary: 'done' });
    check('action result normalized', result.ok === true && result.status === 'completed' && result.refresh === true);
    const svcProbe = probeService((name) => name === 'svc' ? { a() {}, b: 1 } : undefined, 'svc', ['a', 'b']);
    check('probeService reports missing methods', svcProbe.available === true && svcProbe.compatible === false && svcProbe.missingMethods.join(',') === 'b');
    check('deriveCompatibility missing/disabled/compatible', deriveCompatibility({ installed: false }) === 'missing' && deriveCompatibility({ installed: true, enabled: false }) === 'disabled' && deriveCompatibility({ installed: true, enabled: true, serviceProbe: { available: true, missingMethods: [] } }) === 'compatible');

    // read model + platform service + consumer fallback
    let snapshot = createOfficerReadModel({
        officerId: 'probe-officer',
        version: '1.0.0',
        sections: {
            'probe.data': createSection({ schema: 'probe-officer/probe.data@1', observedAt: new Date().toISOString(), source: 'probe', data: { value: 42 } }),
        },
    });
    const provided = {};
    const fakeCtx = {
        provide(name, value) { provided[name] = value; },
        get(name) { return provided[name]; },
        effect() {},
    };
    const reg = registerOfficerPlatform(fakeCtx, { officerId: 'probe-officer', version: '1.0.0', capabilities: ['probe'], getSnapshot: async () => snapshot });
    check('platform service provided and discoverable', getOfficerPlatformService(fakeCtx) !== null && provided.officerPlatform.describe().officers.some((o) => o.officerId === 'probe-officer'));
    const good = await readOfficerSection(fakeCtx, 'probe-officer', 'probe.data', { expectedSchema: 'probe-officer/probe.data@1' });
    check('platform client reads matching section', good.ok === true && good.data.value === 42);
    const mismatch = await readOfficerSection(fakeCtx, 'probe-officer', 'probe.data', { expectedSchema: 'probe-officer/probe.data@2' });
    check('platform client rejects schema mismatch', mismatch.ok === false && mismatch.code === 'E_SCHEMA_MISMATCH' && mismatch.issue.code === 'E_SCHEMA_MISMATCH');
    const missing = await readOfficerSection(fakeCtx, 'probe-officer', 'probe.missing', {});
    check('platform client reports missing section', missing.ok === false && missing.code === 'E_SECTION_UNAVAILABLE');
    snapshot = createOfficerReadModel({ officerId: 'probe-officer', sections: { 'probe.data': createSection({ schema: 'probe-officer/probe.data@1', observedAt: '2020-01-01T00:00:00.000Z', stale: true, data: { value: 1 } }) } });
    const stale = await readOfficerSection(fakeCtx, 'probe-officer', 'probe.data', { expectedSchema: 'probe-officer/probe.data@1', maxAgeMs: 1000 });
    check('platform client rejects stale section for business use', stale.ok === false && stale.code === 'E_SECTION_STALE');
    const staleAllowed = await readOfficerSection(fakeCtx, 'probe-officer', 'probe.data', { expectedSchema: 'probe-officer/probe.data@1', allowStale: true });
    check('platform client can read stale with explicit allowStale', staleAllowed.ok === true && staleAllowed.stale === true);
    const absent = await readOfficerSection({ get() { return undefined; } }, 'nobody', 'x', {});
    check('platform client returns fallback result when officer absent', absent.ok === false && absent.code === 'E_OFFICER_UNAVAILABLE');
    reg.dispose();
    check('platform provider dispose removes officer', provided.officerPlatform.describe().officers.length === 0);
} finally {
    fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('RESULT officer-kit-selftest: pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
