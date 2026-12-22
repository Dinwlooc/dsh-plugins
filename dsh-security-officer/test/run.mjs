// Fixtures for dsh-security-officer. Anchor: docs/plugin-rulebook.md 4.3 (positive + negative samples,
// bad sample must fail) and rulebook 8.10 (config key changes behaviour, independent disable).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { auditPackage, collectAudit, CATEGORIES, scanPrivacy } from '../audit.js';
import { createDashboardActions, mountRoutes, OFFICER_VERSION } from '../routes.js';
import { collectRuntimeHealth, createTransitionTracker } from '../runtime.js';
import { scanUpdates, applyUpdates, unifiedChecks, runSecurityUpdate } from '../update.js';
import { DEFAULTS, createConfigState, describeFields } from '../config.js';
import { apply } from '../index.js';
import { MESSAGES, render } from '../messages.js';
import { integrationCliIssue, anomalyIssue } from '../issues.js';
import { mergeTrustAudit } from '../integrations/trust-merge.js';
import { collectTrust, collectTrustSignals } from '../integrations/trust.js';
const SK_SECRET = 'sk-1234567890abcdefghij'; // privacy-test
import { computeRisk, riskLevelForCategory, validateRiskWeights, DEFAULT_RISK_WEIGHTS } from '../risk.js';
import { buildReleaseNotes, compareVersions } from '../release-notes.js';
import { getOfficerPlatformService, readOfficerSection, registerOfficerPlatform, createOfficerReadModel, createSection, collectOfficerPatches, normalizeOfficerPatch, serializeOfficerPatch, hashPatchText, saveOfficerPatch, enableOfficerPatch, disableOfficerPatch, rollbackOfficerPatch, createOfficerPatchesSection, readOfficerChangelogFile, normalizeAdapterDescriptor } from '../lib/officer-kit/index.js';
import { INTEGRATION_ADAPTERS } from '../integrations/descriptors.js';

const REMOTE_HOST_URL = 'https://' + 'remote-service.example';
const HIDDEN_HOST_URL = 'https://' + 'hidden.example';
const REGISTRY_URL = 'https://' + 'registry.example/';

let pass = 0;
let fail = 0;
async function test(name, fn) {
    try {
        await fn();
        pass += 1;
    } catch (error) {
        fail += 1;
        process.stderr.write('FAIL ' + name + ': ' + (error && error.stack ? error.stack : error) + '\n');
    }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-security-officer-test-'));
const savedEnv = { DSH_HOME: process.env.DSH_HOME, DSH_PROFILE_DIR: process.env.DSH_PROFILE_DIR, DSH_PROFILE: process.env.DSH_PROFILE };

function write(file, text) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, 'utf8');
}
function pkg(dir, name, body, extra = {}) {
    write(path.join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0', ...extra }, null, 2));
    write(path.join(dir, 'index.js'), body);
}

try {
    const good = path.join(tmp, 'good');
    pkg(good, 'good-plugin', 'export const value = 1;\n');

    const bad = path.join(tmp, 'bad');
    pkg(bad, 'bad-plugin', [
        "import fs from 'node:fs';",
        "import cp from 'node:child_process';",
        "export async function go() { return fetch('" + REMOTE_HOST_URL + "'); }",
        "export function env() { return process.env.SECRET; }",
        "export function run() { cp.execSync('echo'); eval('1'); }",
    ].join('\n'));
    write(path.join(bad, 'node_modules', 'dep', 'index.js'), "fetch('" + HIDDEN_HOST_URL + "');\n");
    write(path.join(bad, '.hidden.js'), "fetch('" + HIDDEN_HOST_URL + "');\n");

    const many = path.join(tmp, 'many');
    write(path.join(many, 'package.json'), JSON.stringify({ name: 'many-plugin', version: '1.0.0' }));
    for (const name of ['a.js', 'b.js', 'c.js']) write(path.join(many, name), "fetch('" + REMOTE_HOST_URL + "');\n");

    const big = path.join(tmp, 'big');
    write(path.join(big, 'package.json'), JSON.stringify({ name: 'big-plugin', version: '1.0.0' }));
    write(path.join(big, 'index.js'), "fetch('x');\n" + 'x'.repeat(600));

    const home = path.join(tmp, 'home');
    const profileDir = path.join(home, 'profiles', 'testp');
    const profileDeps = { '@test/good': '1.0.0', '@test/bad': '1.0.0', '@test/no-dsh': '1.0.0', '@test/missing': '1.0.0' };
    write(path.join(profileDir, 'package.json'), JSON.stringify({ name: 'test-profile', dependencies: profileDeps }, null, 2));
    pkg(path.join(profileDir, 'node_modules', '@test', 'good'), '@test/good', 'export const ok = true;\n', { dsh: { bundle: { patch: './cordis.patch.yml' } } });
    pkg(path.join(profileDir, 'node_modules', '@test', 'bad'), '@test/bad', "import fs from 'node:fs';\nfetch('" + REMOTE_HOST_URL + "');\n", { dsh: { bundle: { patch: './cordis.patch.yml' } } });
    pkg(path.join(profileDir, 'node_modules', '@test', 'no-dsh'), '@test/no-dsh', "fetch('x');\n");
    pkg(path.join(profileDir, 'node_modules', 'dsh-score'), 'dsh-score', 'export const score = 1;\n', { author: { name: 'Score Author' } });

    // Anchor: dsh-xray audit categories include network, shell, fs, env and eval.
    await test('audit categories cover the five dsh-xray categories', () => {
        assert.deepEqual(CATEGORIES.map((category) => category.id), ['network', 'shell', 'fs', 'env', 'eval']);
    });

    await test('good sample has no capability hits', () => {
        const result = auditPackage(good, DEFAULTS);
        assert.equal(result.scannedFiles, 1);
        assert.deepEqual(result.categories, []);
        assert.equal(result.truncated, false);
    });

    await test('bad sample reports all five categories with the offending file', () => {
        const result = auditPackage(bad, DEFAULTS);
        const ids = result.categories.map((category) => category.id).sort();
        assert.deepEqual(ids, ['env', 'eval', 'fs', 'network', 'shell']);
        for (const category of result.categories) {
            assert.deepEqual(category.files, ['index.js']);
            assert.equal(typeof category.label, 'string');
        }
    });

    await test('node_modules and dot entries are excluded', () => {
        const result = auditPackage(bad, DEFAULTS);
        const network = result.categories.find((category) => category.id === 'network');
        assert.deepEqual(network.files, ['index.js']);
        assert.equal(result.scannedFiles, 1);
    });

    await test('category filter changes the reported categories', () => {
        const result = auditPackage(bad, { ...DEFAULTS, categories: ['fs'] });
        assert.deepEqual(result.categories.map((category) => category.id), ['fs']);
    });

    await test('maxHitsPerCategory bounds the evidence files', () => {
        const result = auditPackage(many, { ...DEFAULTS, maxHitsPerCategory: 2 });
        assert.equal(result.categories[0].files.length, 2);
    });

    await test('maxFiles bounds scanned files and flags truncation', () => {
        const result = auditPackage(many, { ...DEFAULTS, maxFiles: 2 });
        assert.equal(result.scannedFiles, 2);
        assert.equal(result.truncated, true);
    });

    await test('maxFileBytes skips an oversized source file', () => {
        const result = auditPackage(big, { ...DEFAULTS, maxFileBytes: 256 });
        assert.deepEqual(result.categories, []);
        const broad = auditPackage(big, DEFAULTS);
        assert.deepEqual(broad.categories.map((category) => category.id), ['network']);
    });

    await test('explicit paths scope returns stable JSON-safe audit', () => {
        const result = collectAudit({ paths: [good, bad], config: DEFAULTS, env: {} , now: new Date('2026-01-02T03:04:05.000Z') });
        assert.equal(result.ok, true);
        assert.equal(result.schema, 'dsh-security-officer/audit@1');
        assert.equal(result.capturedAt, '2026-01-02T03:04:05.000Z');
        assert.equal(result.plugins.length, 2);
        assert.equal(result.plugins[0].name, 'good-plugin');
        assert.equal(result.plugins[1].name, 'bad-plugin');
        assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
    });

    await test('profile scope scans dependencies carrying a dsh field', () => {
        const saved = { home: process.env.DSH_HOME, dir: process.env.DSH_PROFILE_DIR, profile: process.env.DSH_PROFILE };
        try {
            process.env.DSH_HOME = home;
            delete process.env.DSH_PROFILE_DIR;
            delete process.env.DSH_PROFILE;
            const result = collectAudit({ config: { ...DEFAULTS, profile: 'testp' }, env: process.env });
            assert.equal(result.scope.kind, 'profile');
            assert.equal(result.scope.profile, 'testp');
            assert.equal(result.scope.source, 'config.profile');
            assert.deepEqual(result.plugins.map((plugin) => plugin.name).sort(), ['@test/bad', '@test/good']);
            assert.ok(result.warnings.includes('dependency not installed: @test/missing'));
        } finally {
            if (saved.home === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = saved.home;
            if (saved.dir === undefined) delete process.env.DSH_PROFILE_DIR; else process.env.DSH_PROFILE_DIR = saved.dir;
            if (saved.profile === undefined) delete process.env.DSH_PROFILE; else process.env.DSH_PROFILE = saved.profile;
        }
    });

    await test('DSH_PROFILE_DIR env beats configured profile', () => {
        const otherDir = path.join(home, 'profiles', 'other');
        write(path.join(otherDir, 'package.json'), JSON.stringify({ name: 'other', dependencies: {} }));
        const result = collectAudit({ config: { ...DEFAULTS, profile: 'testp' }, env: { DSH_HOME: home, DSH_PROFILE_DIR: otherDir } });
        assert.equal(result.scope.profile, 'other');
        assert.equal(result.scope.source, 'env:DSH_PROFILE_DIR');
    });

    await test('security_audit and security_officer_config register and audit works', async () => {
        process.env.DSH_HOME = path.join(tmp, 'tool-home');
        delete process.env.DSH_PROFILE_DIR;
        delete process.env.DSH_PROFILE;
        const registered = [];
        const fakeCtx = {
            tools: { register(definition) { registered.push(definition); return () => {}; } },
            effect(fn) { fn(); },
        };
        apply(fakeCtx, {});
        assert.deepEqual(registered.map((tool) => tool.name).sort(), ['security_audit', 'security_officer_config', 'security_officer_patch', 'security_officer_update']);
        const audit = registered.find((tool) => tool.name === 'security_audit');
        const result = await audit.execute({ paths: [good, bad] });
        assert.equal(result.ok, true);
        assert.deepEqual(result.plugins.map((plugin) => plugin.name), ['good-plugin', 'bad-plugin']);
        assert.deepEqual(result.plugins[1].categories.map((category) => category.id).sort(), ['env', 'eval', 'fs', 'network', 'shell']);
        const rendered = audit.output.render({}, result);
        assert.equal(JSON.parse(rendered[0].text).schema, 'dsh-security-officer/audit@1');
    });

    await test('config list/set changes audit behaviour and writes persisted config', async () => {
        process.env.DSH_HOME = path.join(tmp, 'config-home');
        const state = createConfigState({}, process.env);
        const registered = [];
        const fakeCtx = {
            tools: { register(definition) { registered.push(definition); return () => {}; } },
            effect(fn) { fn(); },
        };
        apply(fakeCtx, {});
        const configTool = registered.find((tool) => tool.name === 'security_officer_config');
        const audit = registered.find((tool) => tool.name === 'security_audit');
        const listed = await configTool.execute({ action: 'list' });
        assert.equal(listed.ok, true);
        const enabledField = listed.keys.find((field) => field.key === 'enabled');
        assert.equal(enabledField.value, true);
        assert.equal(enabledField.source, 'default');
        const setHits = await configTool.execute({ action: 'set', key: 'maxHitsPerCategory', value: 1 });
        assert.equal(setHits.ok, true);
        assert.equal(setHits.source, 'persisted');
        assert.ok(fs.existsSync(path.join(tmp, 'config-home', 'security-officer', 'config.json')));
        const limited = await audit.execute({ paths: [many] });
        assert.equal(limited.plugins[0].categories[0].files.length, 1);
        const badRange = await configTool.execute({ action: 'set', key: 'maxHitsPerCategory', value: 101 });
        assert.equal(badRange.ok, false);
        const unknown = await configTool.execute({ action: 'set', key: 'nope', value: 1 });
        assert.equal(unknown.ok, false);
        assert.equal(state.config.enabled, true);
        const off = await configTool.execute({ action: 'set', key: 'enabled', value: false });
        assert.equal(off.ok, true);
        const disabled = await audit.execute({ paths: [bad] });
        assert.equal(disabled.ok, false);
        assert.equal(disabled.disabled, true);
        const backOn = await configTool.execute({ action: 'set', key: 'enabled', value: true });
        assert.equal(backOn.ok, true);
        const get = await configTool.execute({ action: 'get', key: 'enabled' });
        assert.equal(get.key.value, true);
        assert.equal(get.key.source, 'persisted');
    });

    await test('bad tool arguments are rejected with stable errors', async () => {
        process.env.DSH_HOME = path.join(tmp, 'arg-home');
        const registered = [];
        apply({ tools: { register(definition) { registered.push(definition); return () => {}; } }, effect(fn) { fn(); } }, {});
        const audit = registered.find((tool) => tool.name === 'security_audit');
        const badCategories = await audit.execute({ paths: [good], categories: ['nope'] });
        assert.equal(badCategories.ok, false);
        assert.equal(badCategories.error, MESSAGES.invalidCategories);
        const badPaths = await audit.execute({ paths: 'not-an-array' });
        assert.equal(badPaths.ok, false);
        const badMax = await audit.execute({ paths: [good], maxFiles: 0 });
        assert.equal(badMax.ok, false);
        assert.equal(render('x {a} {b}', { a: 1 }), 'x 1 {b}');
    });

    function fakeManager() {
        const calls = [];
        const bundles = [
            { name: 'upd', version: '1.0.0', enabled: true, installed: true, availability: 'profile', update: 'registry', source: 'upd@1.0.0' },
            { name: 'gitpkg', version: '1.0.0', enabled: true, installed: true, availability: 'profile', update: 'git', source: 'gitpkg@1.0.0' },
            { name: 'linked', version: '1.0.0', enabled: true, installed: true, availability: 'profile', source: 'link:D:\\tmp\\linked' },
            { name: 'dsh-score', version: '0.2.40', enabled: true, installed: true, availability: 'profile', source: 'dsh-score@0.2.40' },
        ];
        return {
            calls,
            async listBundles() { return bundles; },
            async listVersions(name) {
                if (name === 'upd') {
                    return {
                        status: 'listed', installed: '1.0.0', registry: REGISTRY_URL, attempts: [], omitted: 0,
                        versions: [
                            { version: '2.0.0-beta.1', publishedAt: '2026-01-05T00:00:00Z', tags: ['next'], prerelease: true, bundle: true },
                            { version: '1.5.0', publishedAt: '2026-01-04T00:00:00Z', tags: ['latest'], prerelease: false, bundle: true },
                            { version: '1.4.0', publishedAt: '2026-01-03T00:00:00Z', tags: [], prerelease: false, bundle: true },
                            { version: '1.3.0', publishedAt: '2026-01-02T00:00:00Z', tags: [], prerelease: false, bundle: true, incompatible: { reason: 'engine' } },
                            { version: '1.2.0', publishedAt: '2026-01-01T00:00:00Z', tags: [], prerelease: false, bundle: true, deprecated: 'old' },
                        ],
                    };
                }
                return { status: 'refused', problem: 'not-updatable', reason: 'no versions', attempts: [] };
            },
            async updateBundle(name, version, options) {
                calls.push({ name, version, options });
                return { from: '1.0.0', to: version, step: 'install', result: { changed: true, application: 'applied', stage: 'install', target: name, version } };
            },
        };
    }

    await test('scanUpdates delegates to host and picks the newest stable compatible version', async () => {
        const manager = fakeManager();
        const scan = await scanUpdates(manager, { includePrerelease: false });
        assert.equal(scan.ok, true);
        assert.equal(scan.schema, 'dsh-security-officer/update-scan@1');
        const upd = scan.bundles.find((bundle) => bundle.name === 'upd');
        assert.equal(upd.status, 'update-available');
        assert.equal(upd.latest.version, '1.5.0');
        assert.equal(upd.registry, REGISTRY_URL);
        assert.equal(scan.bundles.find((bundle) => bundle.name === 'gitpkg').status, 'needs-spec');
        assert.equal(scan.bundles.find((bundle) => bundle.name === 'linked').status, 'not-updatable');
        assert.deepEqual(scan.summary, { totalBundles: 4, updatable: 2, updateAvailable: 1, upToDate: 0, refused: 0, needsSpec: 1, skipped: 2 });
        const pre = await scanUpdates(manager, { includePrerelease: true });
        assert.equal(pre.bundles.find((bundle) => bundle.name === 'upd').latest.version, '2.0.0-beta.1');
    });

    await test('applyUpdates calls host updateBundle only for update-available targets', async () => {
        const manager = fakeManager();
        const scan = await scanUpdates(manager, {});
        const applied = await applyUpdates(manager, scan);
        assert.equal(applied.ok, true);
        assert.deepEqual(manager.calls, [{ name: 'upd', version: '1.5.0', options: { registry: REGISTRY_URL } }]);
        assert.equal(applied.summary.updated, 1);
        assert.equal(applied.summary.failed, 0);
        assert.equal(applied.updates[0].application, 'applied');
        assert.equal(JSON.stringify(applied).includes('undefined'), false);
    });

    await test('full update runs scan, host update and unified checks with integration status', async () => {
        const manager = fakeManager();
        const runtimeSample = { schema: 'dsh-security-officer/runtime-health@1', capturedAt: '2026-01-02T03:04:05.000Z', healthy: ['a'], waiting: [], unhealthy: [], stopped: [], summary: { plugins: 1, fibers: 1, healthy: 1, waiting: 0, unhealthy: 0, stopped: 0 } };
        const checks = await unifiedChecks({
            pluginManager: manager,
            config: { ...DEFAULTS, profile: 'testp', watchedPlugins: ['dsh-score', 'dsh-defend'] },
            env: { DSH_HOME: home, DSH_PROFILE: 'testp' },
            runtimeProvider: () => runtimeSample,
        });
        assert.equal(checks.runtime.summary.healthy, 1);
        assert.equal(checks.ok, true);
        assert.equal(checks.host.summary.bundles, 4);
        assert.equal(checks.integrations.find((item) => item.name === 'dsh-score').installed, true);
        assert.equal(checks.integrations.find((item) => item.name === 'dsh-defend').installed, false);
        assert.equal(checks.inventory.length, 4);
        assert.equal(checks.inventory.find((item) => item.name === 'upd').update, 'registry');
        assert.equal(checks.inventory.find((item) => item.name === 'dsh-score').installed, true);
        assert.equal(checks.inventory.find((item) => item.name === 'dsh-score').sourceKind, 'npm');
        assert.equal(checks.inventory.find((item) => item.name === 'dsh-score').author, 'Score Author');
        assert.equal(checks.inventory.find((item) => item.name === 'linked').sourceKind, 'local');
        assert.ok(checks.capabilities.scannedPlugins.includes('@test/bad'));
        assert.ok(checks.capabilities.findings.some((finding) => finding.name === '@test/bad'));
        const badFinding = checks.capabilities.findings.find((finding) => finding.name === '@test/bad');
        const riskById = Object.fromEntries(badFinding.categories.map((category) => [category.id, category.risk]));
        assert.equal(riskById.network, 'high');
        assert.equal(riskById.fs, 'low');
        assert.equal(riskLevelForCategory({ id: 'shell', files: [] }, '', DEFAULTS.riskWeights), 'high');
        assert.equal(riskLevelForCategory({ id: 'eval', files: [] }, '', DEFAULTS.riskWeights), 'high');
        assert.equal(riskLevelForCategory({ id: 'env', files: [] }, '', DEFAULTS.riskWeights), 'low');
        const full = await runSecurityUpdate({
            action: 'full', pluginManager: manager,
            config: { ...DEFAULTS, profile: 'testp', watchedPlugins: ['dsh-score'] },
            env: { DSH_HOME: home, DSH_PROFILE: 'testp' },
        });
        assert.equal(full.ok, true);
        assert.equal(full.schema, 'dsh-security-officer/security-update@1');
        assert.equal(full.updates.summary.updated, 1);
        assert.equal(full.checks.integrations.length, 1);
        assert.equal(JSON.stringify(full).includes('undefined'), false);
    });

    await test('security_officer_update handles missing host service and invalid actions', async () => {
        const registered = [];
        const fakeCtx = {
            tools: { register(definition) { registered.push(definition); return () => {}; } },
            effect(fn) { fn(); },
        };
        apply(fakeCtx, {});
        const updateTool = registered.find((tool) => tool.name === 'security_officer_update');
        const missing = await updateTool.execute({ action: 'scan' });
        assert.equal(missing.ok, false);
        assert.equal(missing.error, MESSAGES.pluginManagerUnavailable);
        const invalid = await updateTool.execute({ action: 'nope' });
        assert.equal(invalid.ok, false);
        assert.equal(invalid.error, MESSAGES.invalidUpdateAction.replace('{action}', 'nope'));
        const manager = fakeManager();
        const withService = [];
        apply({ tools: { register(definition) { withService.push(definition); return () => {}; } }, effect(fn) { fn(); }, get(name) { return name === 'pluginManager' ? manager : undefined; } }, {});
        const updateWithService = withService.find((tool) => tool.name === 'security_officer_update');
        const scanResult = await updateWithService.execute({ action: 'scan' });
        assert.equal(scanResult.ok, true);
        assert.equal(scanResult.scan.bundles.find((bundle) => bundle.name === 'upd').latest.version, '1.5.0');
    });


    await test('dashboard routes serve overview and perform full update', async () => {
        const manager = fakeManager();
        const state = createConfigState({ profile: 'testp', watchedPlugins: ['dsh-score'] }, { DSH_HOME: home });
        const scanState = { scan: null, checkedAt: 0 };
        const actions = createDashboardActions({ state, getPluginManager: () => manager, env: { DSH_HOME: home, DSH_PROFILE: 'testp' }, scanState });
        const registrations = [];
        mountRoutes({ register(entry) { registrations.push(entry); return () => {}; } }, actions);
        const overviewRoute = registrations.find((entry) => entry.path === '/security-officer/api/overview');
        const updateRoute = registrations.find((entry) => entry.path === '/security-officer/api/update');
        assert.ok(overviewRoute && updateRoute);
        const makeResponse = () => ({ statusCode: 0, headers: {}, body: '', writeHead(status, headers) { this.statusCode = status; this.headers = headers || {}; }, end(body) { this.body = body || ''; } });
        const getRes = makeResponse();
        await overviewRoute.handler({ method: 'GET' }, getRes);
        const overview = JSON.parse(getRes.body);
        assert.equal(getRes.statusCode, 200);
        assert.equal(overview.schema, 'dsh-security-officer/overview@1');
        assert.equal(overview.checks.ok, true);
        assert.equal(overview.lastUpdate, null);
        assert.equal(overview.checks.inventory.find((item) => item.name === 'linked').updateAvailable, false);
        assert.equal(overview.versionScan.ttlSeconds, 1800);
        if (scanState.pending) await scanState.pending;
        const refreshedRes = makeResponse();
        await overviewRoute.handler({ method: 'GET' }, refreshedRes);
        const refreshed = JSON.parse(refreshedRes.body);
        assert.equal(refreshed.checks.inventory.find((item) => item.name === 'upd').updateAvailable, true);
        assert.equal(refreshed.checks.inventory.find((item) => item.name === 'upd').latestVersion, '1.5.0');
        const postRes2 = makeResponse();
        const postReq2 = Readable.from([Buffer.from(JSON.stringify({ action: 'full' }))]);
        postReq2.method = 'POST';
        await updateRoute.handler(postReq2, postRes2);
        const afterFullRes = makeResponse();
        await overviewRoute.handler({ method: 'GET' }, afterFullRes);
        const afterFull = JSON.parse(afterFullRes.body);
        assert.equal(afterFull.checks.inventory.find((item) => item.name === 'upd').updateAvailable, false);
        const postReq = Readable.from([Buffer.from(JSON.stringify({ action: 'full' }))]);
        postReq.method = 'POST';
        const postRes = makeResponse();
        await updateRoute.handler(postReq, postRes);
        const full = JSON.parse(postRes.body);
        assert.equal(postRes.statusCode, 200);
        assert.equal(full.ok, true);
        assert.equal(full.updates.summary.updated, 1);
        const afterRes = makeResponse();
        await overviewRoute.handler({ method: 'GET' }, afterRes);
        assert.equal(JSON.parse(afterRes.body).lastUpdate.action, 'full');
        const badRes = makeResponse();
        await overviewRoute.handler({ method: 'POST' }, badRes);
        assert.equal(badRes.statusCode, 405);
        const eventsRoute = registrations.find((entry) => entry.path === '/security-officer/api/events');
        assert.ok(eventsRoute);
        const writes = [];
        const eventRes = { statusCode: 0, headers: {}, writeHead(status, headers) { this.statusCode = status; this.headers = headers || {}; }, flushHeaders() {}, write(chunk) { writes.push(String(chunk)); }, on() {}, end() {} };
        eventsRoute.handler({ method: 'GET' }, eventRes);
        assert.equal(eventRes.statusCode, 200);
        assert.ok(String(eventRes.headers['content-type']).includes('text/event-stream'));
        assert.ok(writes[0].includes(': connected'));
        actions.invalidate();
        assert.ok(writes.some((chunk) => chunk.includes('event: overview')));
    });

    await test('client module registers the Security Officer conversation view, sidebar entry and main panel', () => {
        const code = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client.js'), 'utf8');
        let loaded = null;
        vm.runInNewContext(code, { window: { __ModuleLoader__: { load(config) { loaded = config; } } } });
        assert.equal(loaded.id, '@dinwlooc/dsh-security-officer');
        const reactStub = { createElement: (...args) => args, useState: () => [], useEffect: () => {}, useCallback: (fn) => fn };
        const client = loaded.factory((name) => { if (name === 'react') return reactStub; throw new Error('unexpected require ' + name); });
        assert.equal(typeof client.apply, 'function');
        assert.ok(code.includes("new EventSource('/security-officer/api/events')"));
        assert.equal(code.includes('setTimeout(() => { load(); }'), false);
        assert.deepEqual(Array.from(client.inject), ['slots', 'locale', 'connection']);
        const slotCalls = [];
        const localeCalls = [];
        client.apply({
            effect(fn) { fn(); },
            locale: { register(ns, dictionaries) { localeCalls.push({ ns, dictionaries }); }, bind() { return (key) => key; } },
            slots: { inject(namespace, fn) { fn(); }, register(meta, component) { slotCalls.push({ meta, component }); } },
        });
        assert.equal(localeCalls[0].ns, 'security-officer');
        assert.ok(localeCalls[0].dictionaries.zh && localeCalls[0].dictionaries.en);
        assert.equal(slotCalls.length, 3);
        const tabCall = slotCalls.find((call) => call.meta.name === 'conversation.view');
        assert.ok(tabCall);
        assert.equal(tabCall.meta.id, 'security-officer');
        assert.equal(tabCall.meta.label(), 'view.label');
        assert.equal(typeof tabCall.component, 'function');
        const mainCall = slotCalls.find((call) => call.meta.name === 'main');
        assert.ok(mainCall);
        assert.equal(mainCall.meta.key, 'security-officer');
        assert.equal(typeof mainCall.component, 'function');
        const sidebarCall = slotCalls.find((call) => call.meta.name === 'sidebar.panellist');
        assert.ok(sidebarCall);
        assert.equal(sidebarCall.meta.id, 'security-officer');
        assert.equal(sidebarCall.meta.label(), 'view.label');
        assert.equal(typeof sidebarCall.component, 'function');
        const icon = sidebarCall.component({ size: 18, active: true });
        assert.equal(icon[0], 'svg');
        assert.equal(icon[1].width, 18);
    });


    await test('client renders the cached overview before the network refresh finishes', () => {
        const code = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client.js'), 'utf8');
        const cachedBody = {
            ok: true,
            schema: 'dsh-security-officer/overview@1',
            capturedAt: '2026-01-02T03:04:05.000Z',
            checks: {
                ok: true,
                capabilities: {
                    summary: { plugins: 1, scannedFiles: 1, categories: {} },
                    scannedPlugins: ['p'],
                    findings: [{ name: 'p', version: '1', dir: '.', categories: [{ id: 'network', risk: 'high', files: ['a.js'], matches: [{ file: 'a.js', line: 3, column: 1, snippet: 'fetch(\'x\')' }] }] }],
                },
                host: { ok: true, summary: { bundles: 0, enabled: 0, missing: 0, errors: 0 }, errors: [] },
                integrations: [{ name: 'dsh-plugin-airlock', installed: true, enabled: true, version: '0.2.1', compatibility: 'compatible', mode: 'matrix', adapter: { capability: 'airlock', collector: 'airlock', surface: 'service+slots', rpc: ['scanInstalled', 'trust'], actions: [{ id: 'rescan', rpc: 'airlock.scanInstalled' }, { id: 'trust', rpc: 'airlock.trust', primary: true }] }, data: { available: true, reports: [{ packageName: 'demo-plugin', version: '1.0.0', score: 91, level: 'pass', checkedAt: '2026-01-02T03:00:00Z', reasons: [] }] } }, { name: 'dsh-dashcam', installed: true, enabled: true, version: '2.2.0', compatibility: 'compatible', mode: 'suggested', adapter: { capability: 'ledger', surface: 'routes+overlay' } }, { name: 'dsh-score', installed: true, enabled: true, version: '0.2.39', compatibility: 'compatible', mode: 'matrix', adapter: { capability: 'quality', surface: 'tools' }, data: { available: true, count: 1, latest: { target: 'demo-pkg', total: 88, grade: 'A' }, scores: [{ target: 'demo-plugin', total: 88, grade: 'A', dimensions: { install: { status: 'pass', score: 90 }, maintenance: { status: 'pass', score: 80 }, documentation: { status: 'pass', score: 85 }, security: { status: 'pass', score: 92 }, compliance: { status: 'pass', score: 88 } } }] } }],
                inventory: [{ name: 'demo-plugin', version: '1.0.0', installed: true, enabled: true, sourceKind: 'local', availability: 'profile' }, { name: 'broken-plugin', version: '0.1.0', installed: true, enabled: false, error: { code: 'failed' }, sourceKind: 'local', availability: 'profile' }],
                runtime: null,
                risk: { schema: 'dsh-security-officer/risk@1', low: { score: 2, counts: {} }, high: { score: 18, counts: {} }, total: 20, counts: { network: { local: 0, intranet: 1, common: 2, update: 0, remote: 4, unknown: 1 } } },
                decisions: [{ packageName: 'demo-pkg', version: '1.2.3', score: 72, level: 'review', reasons: ['scanner missing'], enabled: false, provider: 'dsh-plugin-airlock', actions: [{ id: 'rescan', rpc: 'airlock.scanInstalled' }, { id: 'trust', rpc: 'airlock.trust', primary: true }] }],
                anomalies: [{ packageName: 'dsh-defend', version: '0.5.3', score: 80, level: 'review', reasons: ['scanner missing'], enabled: true, provider: 'dsh-plugin-airlock', actions: [{ id: 'rescan', rpc: 'airlock.scanInstalled' }] }, { packageName: 'demo-plugin', version: '1.0.0', level: 'privacy', reasons: ['隐私密钥 API secret key (index.js:1)'], enabled: true, privacy: true, matches: [{ file: 'index.js', line: 1, column: 10, label: 'API secret key', snippet: 'const key = "<redacted>";' }] }],
            },
            lastUpdate: null,
            versionScan: { pending: false, checkedAt: null, ttlSeconds: 60, hasScan: false },
        };
        cachedBody.checks.integrations.push({ name: 'dsh-missing', installed: false, enabled: false, version: '—', mode: 'matrix', compatibility: 'missing', adapter: { capability: 'defend' } });
        const storage = new Map([['dinwlooc.security-officer.overview.v2', JSON.stringify(cachedBody)]]);
        const localStorage = { getItem: (key) => (storage.has(key) ? storage.get(key) : null), setItem: (key, value) => { storage.set(key, String(value)); } };
        let loaded = null;
        const sandbox = { window: { __ModuleLoader__: { load(config) { loaded = config; } } }, localStorage };
        vm.runInNewContext(code, sandbox);
        const reactStub = {
            Component: class Component { constructor(props) { this.props = props; } setState() {} },
            createElement: (type, props, ...children) => {
                const fullProps = { ...(props || {}), children };
                if (typeof type === 'function') {
                    if (type.prototype && type.prototype.isReactComponent) { const instance = new type(fullProps); instance.props = fullProps; return instance.render(); }
                    return type(fullProps);
                }
                return [type, props, ...children];
            },
            useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
            useEffect: () => {},
            useCallback: (fn) => fn,
        };
        reactStub.Component.prototype.isReactComponent = {};
        const client = loaded.factory((name) => { if (name === 'react') return reactStub; throw new Error('unexpected require ' + name); });
        const slotCalls = [];
        client.apply({
            effect(fn) { fn(); },
            locale: { register() {}, bind() { return (key) => key; } },
            slots: { inject(namespace, fn) { fn(); }, register(meta, component) { slotCalls.push({ meta, component }); } },
        });
        const tree = slotCalls.find((call) => call.meta.name === 'main').component({ t: (key) => key });
        const serialized = JSON.stringify(tree);
        assert.ok(serialized.includes('pulse.title'));
        assert.ok(serialized.includes('status.refreshing'));
        assert.ok(serialized.includes('pulse.lowRisk'));
        assert.ok(serialized.includes('pulse.highRisk'));
        assert.ok(serialized.includes('so-gauge-num'));
        assert.ok(serialized.includes('so-panel-main'));
        assert.ok(serialized.includes('integrations.role.ledger'));
        assert.ok(serialized.includes('integrations.role.quality'));
        assert.ok(serialized.includes('integrations.suggested.title'));
        assert.ok(serialized.includes('integrations.data.score'));
        assert.ok(serialized.includes('so-dim-chart'));
        assert.ok(serialized.includes('score.dim.install'));
        assert.ok(serialized.includes('pulse.networkBreakdown'));
        assert.ok(serialized.includes('inventory.stats'));
        assert.ok(serialized.includes('so-legend'));
        assert.ok(serialized.includes('inventory.legend.ok'));
        assert.ok(serialized.includes('inventory.legend.warn'));
        assert.ok(serialized.includes('inventory.legend.off'));
        assert.ok(serialized.includes('inventory.group.stats'));
        assert.ok(serialized.includes('inventory.legend.err'));
        assert.ok(serialized.includes('inventory.airlock.badge'));
        assert.ok(serialized.includes('so-inv-head'));
        assert.ok(serialized.includes('so-inv-details'));
        assert.ok(serialized.includes('"so-dot err"'));
        assert.ok(serialized.includes('so-int-state err'));
        assert.ok(serialized.includes('decisions.title'));
        assert.ok(serialized.includes('decisions.confirm'));
        assert.ok(serialized.includes('decisions.rescan'));
        assert.ok(serialized.includes('decisions.approve'));
        assert.ok(serialized.includes('anomalies.title'));
        assert.ok(serialized.includes('anomalies.enabled'));
        assert.ok(serialized.includes('anomalies.note'));
        assert.ok(serialized.includes('findings.matches'));
        assert.ok(serialized.includes('a.js:3:1'));
        assert.ok(serialized.includes('findings.risk.high'));
        assert.ok(serialized.includes('so-privacy'));
        assert.ok(serialized.includes('anomalies.privacyBadge'));
        assert.ok(serialized.includes('inventory.privacy'));
        assert.ok(serialized.includes('so-int-capsule is-open'));
        assert.ok(serialized.includes('integrations.role.defend'));
        assert.ok(serialized.includes('so-decision-actions'));
        assert.equal(serialized.includes('integrations.redirect.dashcam'), false);
        assert.equal(serialized.includes('decisions.fallback'), false);
        const airlockItem = cachedBody.checks.integrations.find((item) => item.name === 'dsh-plugin-airlock');
        airlockItem.compatibility = 'mismatch';
        storage.set('dinwlooc.security-officer.overview.v2', JSON.stringify(cachedBody));
        let loaded2 = null;
        const sandbox2 = { window: { __ModuleLoader__: { load(config) { loaded2 = config; } } }, localStorage };
        vm.runInNewContext(code, sandbox2);
        const client2 = loaded2.factory((name) => { if (name === 'react') return { ...reactStub, useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}] }; throw new Error('unexpected require ' + name); });
        const slotCalls2 = [];
        client2.apply({ effect(fn) { fn(); }, locale: { register() {}, bind() { return (key) => key; } }, slots: { inject(namespace, fn) { fn(); }, register(meta, component) { slotCalls2.push({ meta, component }); } } });
        const serialized2 = JSON.stringify(slotCalls2.find((call) => call.meta.name === 'main').component({ t: (key) => (key === 'decisions.fallback' ? 'decisions.fallback {state}' : key) }));
        assert.ok(serialized2.includes('decisions.fallback'));
        assert.ok(serialized2.includes('decisions.airlockState.mismatch'));
        assert.ok(serialized2.includes('decisions.issue'));
        airlockItem.installed = false;
        airlockItem.enabled = false;
        airlockItem.compatibility = 'missing';
        storage.set('dinwlooc.security-officer.overview.v2', JSON.stringify(cachedBody));
        let loaded3 = null;
        const sandbox3 = { window: { __ModuleLoader__: { load(config) { loaded3 = config; } } }, localStorage };
        vm.runInNewContext(code, sandbox3);
        const client3 = loaded3.factory((name) => { if (name === 'react') return { ...reactStub, useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}] }; throw new Error('unexpected require ' + name); });
        const slotCalls3 = [];
        client3.apply({ effect(fn) { fn(); }, locale: { register() {}, bind() { return (key) => key; } }, slots: { inject(namespace, fn) { fn(); }, register(meta, component) { slotCalls3.push({ meta, component }); } } });
        const serialized3 = JSON.stringify(slotCalls3.find((call) => call.meta.name === 'main').component({ t: (key) => (key === 'decisions.fallback' ? 'decisions.fallback {state}' : key) }));
        assert.equal(serialized3.includes('decisions.fallback'), false);
        assert.equal(serialized3.includes('anomalies.privacyBadge'), true);
    });

    await test('client renders score five-dimension chart on inventory row and CLI repair hint', () => {
        const code = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client.js'), 'utf8');
        const scoreDims = { install: { status: 'pass', score: 90 }, maintenance: { status: 'pass', score: 80 }, documentation: { status: 'pass', score: 85 }, security: { status: 'pass', score: 92 }, compliance: { status: 'pass', score: 88 } };
        const cachedBody = {
            ok: true, schema: 'dsh-security-officer/overview@1', capturedAt: '2026-01-02T03:04:05.000Z',
            checks: {
                ok: true, capabilities: { summary: { plugins: 2, scannedFiles: 0, categories: {} }, scannedPlugins: [], findings: [], trustAudit: { available: true, metrics: { total: 1, high: 1, medium: 0, undeclared: 1, pendingReview: 1, reviewed: 0, reviewStale: 0, contract: 1, auditEnabled: false }, dedupe: { suppressedTrustFindings: 2, mergedCategories: 1, addedCategories: 1, introducedPlugins: 1 }, findings: [{ name: 'trust-only', version: '1.0.0', dir: '.', categories: [{ id: 'credentials', label: 'Credentials', risk: 'high', files: ['auth.js'], matches: [{ file: 'auth.js', line: 1, column: null, snippet: '' }], trust: { declared: false, severity: 'high', count: 1 } }], trust: { provider: 'trust', risk: 'high', reviewed: false, reviewStale: false, contract: { ok: false, issues: [{ code: 'icon', message: 'missing' }] }, declaredOnly: [{ key: 'process', value: 'cli:exit' }], scan: null } }] } },
                host: { ok: true, summary: { bundles: 2, enabled: 2, missing: 0, errors: 0 }, errors: [] },
                integrations: [
                    { name: 'dsh-score', installed: true, enabled: true, version: '0.2.41', compatibility: 'compatible', runtimeState: 'healthy', mode: 'matrix', adapter: { capability: 'quality', surface: 'tools', tools: ['score', 'score_report', 'score_badge'] }, data: { available: true, count: 1, latest: { target: 'demo-plugin', total: 88, grade: 'A' }, scores: [{ target: 'demo-plugin', total: 88, grade: 'A', dimensions: scoreDims }], cli: { ok: false, missing: ['gh'], invalid: [], tools: { gh: { status: 'missing' }, npm: { status: 'ok' } } } } },
                    { name: '@toryn899/dsh-plugin-trust', installed: true, enabled: true, version: '0.9.2', compatibility: 'compatible', runtimeState: 'healthy', mode: 'matrix', adapter: { capability: 'trust', surface: 'service+routes', service: { name: 'pluginTrust', methods: ['declare', 'get', 'list', 'isReviewed'] } }, data: { available: true, summary: { total: 1, high: 1, medium: 0, undeclared: 1, pendingReview: 1, contract: 0 }, audit: { enabled: false, wrapped: 0, calls: 0 }, plugins: [{ name: 'demo-plugin', version: '1.0.0', risk: 'high', reviewed: false, reviewStale: false, findings: [{ id: 'exec', severity: 'high', count: 2, declared: false, files: [{ file: 'index.js', line: 1 }] }] }] } },
                ],
                fiveDimensions: { schema: 'dsh-security-officer/five-dimension-summary@1', targets: [{ target: 'demo-plugin', score: { target: 'demo-plugin', total: 88, grade: 'A', dimensions: scoreDims }, supplement: null, crossCheck: { status: 'single-source', sources: ['score'], grade: { score: 'A', supplement: null }, compared: ['grade'], scoreEvidence: 5, supplementEvidence: 0 } }] },
                inventory: [{ name: 'demo-plugin', version: '1.0.0', installed: true, enabled: true, sourceKind: 'npm', availability: 'profile' }], runtime: null, risk: null, decisions: [], anomalies: [], privacy: { signals: [], testUnverifiedSignals: [], testSignals: [] },
            },
            lastUpdate: null, versionScan: { pending: false, checkedAt: null, ttlSeconds: 60, hasScan: false },
        };
        const storage = new Map([['dinwlooc.security-officer.overview.v2', JSON.stringify(cachedBody)]]);
        const localStorage = { getItem: (key) => (storage.has(key) ? storage.get(key) : null), setItem: (key, value) => { storage.set(key, String(value)); } };
        let loaded = null;
        vm.runInNewContext(code, { window: { __ModuleLoader__: { load(config) { loaded = config; } } }, localStorage });
        const reactStub = {
            Component: class Component { constructor(props) { this.props = props; } setState() {} },
            createElement: (type, props, ...children) => {
                const fullProps = { ...(props || {}), children };
                if (typeof type === 'function') {
                    if (type.prototype && type.prototype.isReactComponent) { const instance = new type(fullProps); instance.props = fullProps; return instance.render(); }
                    return type(fullProps);
                }
                return [type, props, ...children];
            },
            useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
            useEffect: () => {}, useCallback: (fn) => fn,
        };
        reactStub.Component.prototype.isReactComponent = {};
        const client = loaded.factory((name) => { if (name === 'react') return reactStub; throw new Error('unexpected require ' + name); });
        const slotCalls = [];
        client.apply({ effect(fn) { fn(); }, locale: { register() {}, bind() { return (key) => key; } }, slots: { inject(namespace, fn) { fn(); }, register(meta, component) { slotCalls.push({ meta, component }); } } });
        const serialized = JSON.stringify(slotCalls.find((call) => call.meta.name === 'main').component({ t: (key) => key }));
        assert.ok(serialized.includes('integrations.data.scoreCli'));
        assert.ok(serialized.includes('integrations.role.trust'));
        assert.ok(serialized.includes('integrations.data.trust'));
        assert.ok(serialized.includes('inventory.trust.badge'));
        assert.ok(serialized.includes('inventory.trust.pending'));
        assert.ok(serialized.includes('findings.trustSummary'));
        assert.ok(serialized.includes('pulse.credentials'));
        assert.ok(serialized.includes('findings.trustUndeclared'));
        assert.ok(serialized.includes('findings.trustContract'));
        assert.ok(serialized.includes('findings.trustState'));
        assert.ok(serialized.includes('stat.trust'));
        assert.ok(serialized.includes('score.dim.install'));
        assert.ok(serialized.includes('fiveDim.scoreDims'));
        assert.ok(serialized.includes('so-inv-item has-chart'));
        assert.equal(serialized.includes('cert'), false);
        assert.equal(serialized.includes('fiveDim.cross.conflict'), false);
        assert.ok(serialized.includes('so-dim-fill bad') === false);
    });

    await test('collectRuntimeHealth classifies fiber states and keeps transition history', () => {
        const registry = new Map([
            ['a', { name: 'healthy-plugin', callback: { inject: ['tools'] }, fibers: [{ uid: 1, state: 2 }] }],
            ['b', { name: 'waiting-plugin', callback: { inject: ['network'] }, fibers: [{ uid: 2, state: 0 }] }],
            ['c', { name: 'failed-plugin', callback: { inject: [] }, fibers: [{ uid: 3, state: 3 }] }],
            ['d', { name: 'errored-plugin', callback: { inject: [] }, fibers: [{ uid: 4, state: 2, error: 'boom' }] }],
            ['e', { name: 'disposed-plugin', callback: { inject: [] }, fibers: [{ uid: 5, state: 4 }] }],
            ['f', { name: 'loading-plugin', callback: { inject: [] }, fibers: [{ uid: 6, state: 1 }] }],
            ['g', { name: '', callback: { inject: [] }, fibers: [{ uid: 7, state: 2 }] }],
        ]);
        const transitions = new Map([['failed-plugin', [{ state: 'FAILED', at: 1 }]]]);
        const result = collectRuntimeHealth({ registry }, transitions, new Date('2026-01-02T03:04:05.000Z'));
        assert.equal(result.schema, 'dsh-security-officer/runtime-health@1');
        assert.equal(result.capturedAt, '2026-01-02T03:04:05.000Z');
        assert.deepEqual(result.healthy, ['healthy-plugin']);
        assert.deepEqual(result.waiting.map((item) => item.name), ['waiting-plugin', 'loading-plugin']);
        assert.deepEqual(result.waiting[0].inject, ['network']);
        assert.deepEqual(result.unhealthy.map((item) => item.name), ['failed-plugin', 'errored-plugin']);
        assert.equal(result.unhealthy[0].transitions.length, 1);
        assert.deepEqual(result.stopped, ['disposed-plugin']);
        assert.deepEqual(result.summary, { plugins: 6, fibers: 6, healthy: 1, waiting: 2, unhealthy: 2, stopped: 1 });
        assert.equal(JSON.stringify(result).includes('undefined'), false);
    });

    await test('transition tracker keeps a bounded ring buffer and disposes its listener', () => {
        let handler = null;
        let disposed = 0;
        const tracker = createTransitionTracker({ on(event, fn) { assert.equal(event, 'internal/status'); handler = fn; return () => { disposed += 1; }; } }, 2);
        handler({ name: 'p', state: 0 });
        handler({ name: 'p', state: 1 });
        handler({ name: 'p', state: 2 });
        assert.deepEqual(Array.from(tracker.transitions.get('p')).map((item) => item.state), ['LOADING', 'ACTIVE']);
        assert.equal(tracker.transitions.get('p').length, 2);
        tracker.dispose();
        assert.equal(disposed, 1);
        assert.equal(tracker.transitions.size, 0);
        const noListener = createTransitionTracker({});
        assert.equal(noListener.transitions.size, 0);
        noListener.dispose();
    });


    await test('inventory classifies official, npm author and local sources', async () => {
        write(path.join(profileDir, 'node_modules', 'author-a-plugin', 'package.json'), JSON.stringify({ name: 'author-a-plugin', version: '1.0.0', author: 'Author A <a@example.com>' }));
        const manager = {
            async listBundles() {
                return [
                    { name: '@deepseek-ai/dsh-base', version: '0.3.0', enabled: true, installed: false, availability: 'installation', official: false, rows: [], error: null },
                    { name: 'author-a-plugin', version: '1.0.0', enabled: true, installed: true, availability: 'profile', source: 'author-a-plugin@1.0.0', rows: [], error: null },
                    { name: 'linked-plugin', version: '0.1.0', enabled: true, installed: true, availability: 'profile', source: '@scope/linked@link:C:\\tmp\\linked', rows: [], error: null },
                    { name: 'unknown-author-plugin', version: '1.0.0', enabled: true, installed: true, availability: 'profile', source: 'unknown-author-plugin@1.0.0', rows: [], error: null },
                    { name: '@scope/noauthor-plugin', version: '1.0.0', enabled: true, installed: true, availability: 'profile', source: '@scope/noauthor-plugin@1.0.0', rows: [], error: null },
                ];
            },
        };
        const result = await unifiedChecks({ pluginManager: manager, config: { ...DEFAULTS, profile: 'testp', watchedPlugins: [] }, env: { DSH_HOME: home, DSH_PROFILE: 'testp' } });
        const byName = Object.fromEntries(result.inventory.map((item) => [item.name, item]));
        assert.equal(byName['@deepseek-ai/dsh-base'].sourceKind, 'official');
        assert.equal(byName['author-a-plugin'].sourceKind, 'npm');
        assert.equal(byName['author-a-plugin'].author, 'Author A');
        assert.equal(byName['linked-plugin'].sourceKind, 'local');
        assert.equal(byName['unknown-author-plugin'].sourceKind, 'npm');
        assert.equal(byName['unknown-author-plugin'].author, null);
        assert.equal(byName['@scope/noauthor-plugin'].author, '@scope');
    });


    await test('updateCheckTtlSeconds=0 disables automatic version scan on overview', async () => {
        const manager = fakeManager();
        let listed = 0;
        const original = manager.listVersions;
        manager.listVersions = async (name) => { listed += 1; return original(name); };
        const state = createConfigState({ profile: 'testp', updateCheckTtlSeconds: 0 }, { DSH_HOME: home });
        const actions = createDashboardActions({ state, getPluginManager: () => manager, env: { DSH_HOME: home, DSH_PROFILE: 'testp' }, scanState: { scan: null, checkedAt: 0 } });
        const overview = await actions.overview();
        assert.equal(listed, 0);
        assert.equal(overview.checks.inventory.find((item) => item.name === 'upd').updateAvailable, false);
    });

    await test('weighted risk splits low and high scores and weights host errors separately', () => {
        const findings = [{
            name: 'bad-plugin',
            dir: bad,
            categories: [
                { id: 'network', files: ['index.js'] },
                { id: 'shell', files: ['index.js'] },
                { id: 'fs', files: ['index.js'] },
                { id: 'env', files: ['index.js'] },
                { id: 'eval', files: ['index.js'] },
            ],
        }];
        const risk = computeRisk({ findings, errors: [] });
        assert.equal(risk.schema, 'dsh-security-officer/risk@1');
        assert.equal(risk.counts.fs, 1);
        assert.equal(risk.counts.env, 1);
        assert.equal(risk.counts.shell, 1);
        assert.equal(risk.counts.eval, 1);
        assert.equal(risk.counts.network.remote, 1);
        assert.equal(risk.low.score, 1 + 1);
        assert.equal(risk.high.score, 6 + 8 + 4);
        assert.equal(risk.total, 20);
        const withErrors = computeRisk({ findings, errors: [{ name: 'x', error: {} }, { name: 'y', error: {} }] });
        assert.equal(withErrors.hostErrors, 2);
        assert.equal(withErrors.low.score, 2);
        assert.equal(withErrors.high.score, 18 + 2 * 8);
        const light = computeRisk({ findings: [{ name: 'fs-only', dir: good, categories: [{ id: 'fs', files: ['index.js'] }] }], errors: [] });
        assert.equal(light.low.score, 1);
        assert.equal(light.high.score, 0);
    });

    await test('network findings are classified by purpose and weighted separately', () => {
        const netDir = path.join(tmp, 'net-purpose');
        write(path.join(netDir, 'local.js'), "fetch('http://localhost:3000/data');\n");
        write(path.join(netDir, 'intranet.js'), "fetch('http://192.168.1.10/api');\n");
        write(path.join(netDir, 'common.js'), "fetch('https://api.openai.com/v1/models');\n");
        write(path.join(netDir, 'example.js'), "fetch('https://example.com/docs');\n");
        write(path.join(netDir, 'update.js'), "fetch('https://registry.npmjs.org/pkg');\n");
        write(path.join(netDir, 'remote.js'), "fetch('" + REMOTE_HOST_URL + "/api');\n");
        write(path.join(netDir, 'unknown.js'), "fetch(endpoint);\n");
        const findings = [
            { name: 'local-net', dir: netDir, categories: [{ id: 'network', files: ['local.js'] }] },
            { name: 'intranet-net', dir: netDir, categories: [{ id: 'network', files: ['intranet.js'] }] },
            { name: 'common-net', dir: netDir, categories: [{ id: 'network', files: ['common.js'] }] },
            { name: 'example-net', dir: netDir, categories: [{ id: 'network', files: ['example.js'] }] },
            { name: 'update-net', dir: netDir, categories: [{ id: 'network', files: ['update.js'] }] },
            { name: 'remote-net', dir: netDir, categories: [{ id: 'network', files: ['remote.js'] }] },
            { name: 'unknown-net', dir: netDir, categories: [{ id: 'network', files: ['unknown.js'] }] },
        ];
        const risk = computeRisk({ findings, errors: [] });
        assert.deepEqual(risk.counts.network, { local: 1, intranet: 1, common: 2, update: 1, remote: 1, unknown: 1 });
        assert.equal(risk.low.score, 1 + 1 + 2 + 2 + 2);
        assert.equal(risk.high.score, 4 + 3);
        assert.equal(risk.total, 15);
        assert.equal(riskLevelForCategory({ id: 'network', files: ['example.js'] }, netDir), 'low');
    });

    await test('relative same-origin network calls are classified as local while unknown stays high risk', () => {
        const relDir = path.join(tmp, 'net-relative');
        write(path.join(relDir, 'literal.js'), "export const load = () => fetch('/api/demo/config');\n");
        write(path.join(relDir, 'constant.js'), "const API = \"/api/demo/config\";\nexport const load = () => fetch(API, { method: 'POST' });\n");
        write(path.join(relDir, 'query.js'), "export const load = () => fetch(PANEL + (id ? '?id=' + id : ''));\nconst PANEL = '/api/demo/panel';\n");
        write(path.join(relDir, 'import-only.js'), "import helper from './helper.js';\nexport const load = () => fetch(endpoint);\n");
        write(path.join(relDir, 'unknown.js'), "export const load = () => fetch(endpoint);\n");
        const findings = [
            { name: 'literal', dir: relDir, categories: [{ id: 'network', files: ['literal.js'] }] },
            { name: 'constant', dir: relDir, categories: [{ id: 'network', files: ['constant.js'] }] },
            { name: 'query', dir: relDir, categories: [{ id: 'network', files: ['query.js'] }] },
            { name: 'import-only', dir: relDir, categories: [{ id: 'network', files: ['import-only.js'] }] },
            { name: 'unknown', dir: relDir, categories: [{ id: 'network', files: ['unknown.js'] }] },
        ];
        const risk = computeRisk({ findings, errors: [] });
        assert.deepEqual(risk.counts.network, { local: 3, intranet: 0, common: 0, update: 0, remote: 0, unknown: 2 });
        assert.equal(risk.low.score, 3);
        assert.equal(risk.high.score, 6);
        assert.equal(riskLevelForCategory({ id: 'network', files: ['literal.js'] }, relDir), 'low');
        assert.equal(riskLevelForCategory({ id: 'network', files: ['unknown.js'] }, relDir), 'high');
    });

    await test('riskWeights is configurable, validated and reflected in unified checks', async () => {
        const state = createConfigState({ profile: 'testp', watchedPlugins: [] }, { DSH_HOME: home });
        assert.equal(state.config.riskWeights.fs, DEFAULT_RISK_WEIGHTS.fs);
        const set = state.set('riskWeights', { fs: 0, shell: 10, network: { local: 0 } });
        assert.equal(set.ok, true);
        assert.equal(state.config.riskWeights.fs, 0);
        assert.equal(state.config.riskWeights.shell, 10);
        assert.equal(state.config.riskWeights.network.local, 0);
        assert.equal(state.config.riskWeights.network.remote, DEFAULT_RISK_WEIGHTS.network.remote);
        assert.equal(state.set('riskWeights', { network: { remote: 101 } }).ok, false);
        assert.equal(state.set('riskWeights', { nope: 1 }).ok, false);
        assert.equal(state.set('riskWeights', 5).ok, false);
        assert.equal(validateRiskWeights({ eval: 12 }).value.eval, 12);
        const checks = await unifiedChecks({ pluginManager: fakeManager(), config: state.config, env: { DSH_HOME: home, DSH_PROFILE: 'testp' } });
        assert.equal(checks.risk.schema, 'dsh-security-officer/risk@1');
        assert.deepEqual(checks.risk, computeRisk({ findings: checks.capabilities.findings, errors: checks.host.errors, weights: state.config.riskWeights }));
        assert.ok(checks.risk.total > 0);
        assert.equal(JSON.stringify(checks).includes('undefined'), false);
    });

    await test('integration compatibility reports mismatch when linked tools or data contracts change', async () => {
        const cHome = path.join(tmp, 'contract-home');
        const cProfile = path.join(cHome, 'profiles', 'contract');
        write(path.join(cProfile, 'package.json'), JSON.stringify({ name: 'contract-profile', version: '1.0.0' }));
        write(path.join(cHome, 'storages', 'score.json'), JSON.stringify({ tables: { scores: 'changed' } }));
        write(path.join(cProfile, '.airlock', 'reports', 'broken.json'), JSON.stringify({ packageName: 'x', level: 'pass' }));
        const manager = {
            async listBundles() {
                return [
                    { name: 'dsh-score', version: '0.2.40', enabled: true, installed: true, availability: 'profile' },
                    { name: 'dsh-defend', version: '0.5.3', enabled: true, installed: true, availability: 'profile' },
                    { name: 'dsh-plugin-airlock', version: '0.2.1', enabled: true, installed: true, availability: 'profile' },
                ];
            },
        };
        const tools = { get: (name) => ({ name }) };
        const badDefend = { scan() {}, registerScanner() {}, rulePackVersion: 123, scannerIds: 'changed' };
        const airlockService = { registerScanner() {} };
        const checks = await unifiedChecks({
            pluginManager: manager,
            config: { ...DEFAULTS, profile: 'contract', watchedPlugins: ['dsh-score', 'dsh-defend', 'dsh-plugin-airlock'] },
            env: { DSH_HOME: cHome, DSH_PROFILE: 'contract', DSH_PROFILE_DIR: cProfile },
            serviceProbe: (name) => (name === 'tools' ? tools : name === 'defend' ? badDefend : name === 'airlock' ? airlockService : undefined),
        });
        for (const name of ['dsh-score', 'dsh-plugin-airlock']) {
            const item = checks.integrations.find((entry) => entry.name === name);
            assert.equal(item.compatibility, 'mismatch', name);
            assert.equal(item.data.incompatible, true, name);
        }
        const defend = checks.integrations.find((entry) => entry.name === 'dsh-defend');
        assert.equal(defend.mode, 'suggested');
        assert.equal(defend.probe, null);
        assert.equal(defend.data, null);
    });

    await test('overview returns local checks before a slow version scan finishes', async () => {
        let release;
        const gate = new Promise((resolve) => { release = resolve; });
        const manager = fakeManager();
        const original = manager.listVersions;
        let listed = 0;
        manager.listVersions = async (name) => { listed += 1; if (listed === 1) await gate; return original(name); };
        const state = createConfigState({ profile: 'testp', watchedPlugins: [] }, { DSH_HOME: home });
        const scanState = { scan: null, checkedAt: 0 };
        const actions = createDashboardActions({ state, getPluginManager: () => manager, env: { DSH_HOME: home, DSH_PROFILE: 'testp' }, scanState });
        const startedAt = Date.now();
        const first = await actions.overview();
        assert.ok(Date.now() - startedAt < 1000);
        assert.equal(first.ok, true);
        assert.equal(first.versionScan.pending, true);
        assert.equal(first.checks.inventory.find((item) => item.name === 'upd').updateAvailable, false);
        assert.ok(listed >= 1);
        const pending = scanState.pending;
        assert.ok(pending);
        release();
        await pending;
        const second = await actions.overview();
        assert.equal(second.versionScan.pending, false);
        assert.equal(second.checks.inventory.find((item) => item.name === 'upd').updateAvailable, true);
        assert.equal(second.checks.inventory.find((item) => item.name === 'upd').latestVersion, '1.5.0');
    });

    await test('integration matrix probes thin adapters and reports compatibility', async () => {
        const manager = {
            async listBundles() {
                return [
                    { name: 'dsh-defend', version: '0.5.3', enabled: true, installed: true, availability: 'profile' },
                    { name: 'dsh-plugin-airlock', version: '0.2.1', enabled: true, installed: true, availability: 'profile' },
                    { name: 'dsh-dashcam', version: '2.2.0', enabled: true, installed: true, availability: 'profile' },
                    { name: 'dsh-score', version: '0.2.40', enabled: true, installed: true, availability: 'profile' },
                    { name: 'demo-pkg', version: '1.2.3', enabled: false, installed: true, availability: 'profile' },
                ];
            },
        };
        const runtimeSample = { healthy: ['dsh-defend', 'dsh-plugin-airlock', 'dsh-dashcam-host', 'dsh-score', 'security-officer'], waiting: [], unhealthy: [], stopped: [], summary: {} };
        write(path.join(profileDir, '.airlock', 'ledger.json'), JSON.stringify({ version: 1, approved: { a: {}, b: {} } }));
        write(path.join(profileDir, '.airlock', 'reports', 'pass.json'), JSON.stringify({ packageName: 'dsh-score', version: '0.2.40', score: 96, level: 'pass', checkedAt: '2026-01-01T00:00:00Z', reasons: [], checks: [] }));
        write(path.join(profileDir, '.airlock', 'reports', 'review-defend.json'), JSON.stringify({ packageName: 'dsh-defend', version: '0.5.3', score: 80, level: 'review', checkedAt: '2026-01-01T01:00:00Z', reasons: [{ en: 'scanner missing' }], checks: [] }));
        write(path.join(profileDir, '.airlock', 'reports', 'scan.json'), JSON.stringify({
            packageName: 'demo-pkg', version: '1.2.3', score: 72, level: 'review', checkedAt: '2026-01-02T00:00:00Z', reasons: [{ en: 'missing scanner' }],
            checks: [
                { id: 'osv-scanner', name: 'OSV-Scanner', status: 'clean', detail: '' },
                { id: 'trivy', name: 'Trivy', status: 'unavailable', detail: 'trivy was not found' },
            ],
        }));
        write(path.join(home, 'storages', 'score.json'), JSON.stringify({ tables: { scores: { sc_demo: { scoreId: 'sc_demo', target: { kind: 'npm', spec: 'demo-pkg' }, scoredAt: '2026-01-02T03:00:00Z', total: 88, grade: 'A', dimensions: { install: { status: 'pass', score: 90 }, maintenance: { status: 'pass', score: 80 }, documentation: { status: 'pass', score: 85 }, security: { status: 'pass', score: 92 }, compliance: { status: 'pass', score: 88 } } } } } }));
        const defendService = { scan() {}, registerScanner() {}, rulePackVersion: '1.0.0', scannerIds: ['custom'] };
        const airlockService = { registerScanner() {} };
        const watchedPlugins = ['dsh-defend', 'dsh-plugin-airlock', 'dsh-dashcam', 'dsh-score', 'dsh-unknown'];
        const checks = await unifiedChecks({
            pluginManager: manager,
            config: { ...DEFAULTS, profile: 'testp', watchedPlugins },
            env: { DSH_HOME: home, DSH_PROFILE: 'testp' },
            runtimeProvider: () => runtimeSample,
            serviceProbe: (name) => (name === 'defend' ? defendService : name === 'airlock' ? airlockService : name === 'tools' ? { get: (tool) => (['score', 'score_report', 'score_badge', 'defend_report'].includes(tool) ? { name: tool } : undefined) } : undefined),
        });
        const byName = Object.fromEntries(checks.integrations.map((item) => [item.name, item]));
        assert.equal(byName['dsh-defend'].compatibility, 'compatible');
        assert.equal(byName['dsh-defend'].mode, 'suggested');
        assert.equal(byName['dsh-defend'].probe, null);
        assert.equal(byName['dsh-defend'].toolProbe, null);
        assert.equal(byName['dsh-defend'].data, null);
        assert.equal(byName['dsh-defend'].adapter.tools, undefined);
        assert.equal(byName['dsh-plugin-airlock'].compatibility, 'compatible');
        assert.equal(byName['dsh-plugin-airlock'].adapter.slots.length, 6);
        assert.deepEqual(byName['dsh-plugin-airlock'].adapter.rpc, ['scanInstalled', 'trust']);
        assert.equal(byName['dsh-score'].toolProbe.missingTools.length, 0);
        assert.equal(byName['dsh-plugin-airlock'].data.available, true);
        assert.equal(byName['dsh-plugin-airlock'].data.totalScanners, 2);
        assert.equal(byName['dsh-plugin-airlock'].data.readyScanners, 1);
        assert.equal(byName['dsh-plugin-airlock'].data.missing[0].name, 'Trivy');
        assert.equal(byName['dsh-plugin-airlock'].data.latestReport.packageName, 'demo-pkg');
        assert.equal(byName['dsh-dashcam'].compatibility, 'compatible');
        assert.equal(byName['dsh-dashcam'].mode, 'suggested');
        assert.equal(byName['dsh-dashcam'].adapter.redirect, undefined);
        assert.equal(byName['dsh-score'].compatibility, 'compatible');
        assert.equal(byName['dsh-score'].mode, 'matrix');
        assert.equal(byName['dsh-score'].data.count, 1);
        assert.equal(byName['dsh-score'].data.latest.target, 'demo-pkg');
        assert.equal(byName['dsh-score'].data.latest.grade, 'A');
        assert.equal(byName['dsh-score'].data.scores.length, 1);
        assert.equal(byName['dsh-score'].data.scores[0].dimensions.install.score, 90);
        assert.equal(byName['dsh-score'].data.scores[0].dimensions.compliance.status, 'pass');
        assert.equal(byName['dsh-unknown'].compatibility, 'missing');
        assert.equal(byName['dsh-unknown'].mode, 'suggested');
        assert.equal(checks.decisions.length, 1);
        assert.equal(checks.decisions[0].packageName, 'demo-pkg');
        assert.equal(checks.decisions[0].level, 'review');
        assert.equal(checks.decisions[0].enabled, false);
        assert.equal(checks.anomalies.length, 1);
        assert.equal(checks.anomalies[0].packageName, 'dsh-defend');
        assert.equal(checks.anomalies[0].provider, 'dsh-plugin-airlock');
        assert.deepEqual(checks.anomalies[0].actions.map((action) => action.id), ['rescan']);
        assert.deepEqual(checks.decisions[0].actions.map((action) => action.id), ['rescan', 'trust']);
        assert.equal(checks.anomalies[0].enabled, true);
        const mismatch = await unifiedChecks({
            pluginManager: manager,
            config: { ...DEFAULTS, profile: 'testp', watchedPlugins: ['dsh-plugin-airlock'] },
            env: { DSH_HOME: home, DSH_PROFILE: 'testp' },
            runtimeProvider: () => runtimeSample,
            serviceProbe: () => ({ scan() {} }),
        });
        assert.equal(mismatch.integrations[0].compatibility, 'mismatch');
        assert.deepEqual(mismatch.integrations[0].probe.missingMethods, ['registerScanner']);
        assert.equal(JSON.stringify(checks).includes('undefined'), false);
    });

    await test('score adapter surfaces CLI repair hints and cert-mcp is not a supported linkage', async () => {
        const fiveHome = path.join(tmp, 'five-home');
        const fiveProfile = path.join(fiveHome, 'profiles', 'fivep');
        const scoreRecord = {
            scoreId: 'sc_cross',
            target: { kind: 'repo', spec: 'github:PerryLink/dsh-auto-review' },
            scoredAt: '2026-01-02T03:00:00Z',
            total: 88,
            grade: 'A',
            dimensions: {
                install: { status: 'pass', score: 90 },
                maintenance: { status: 'pass', score: 80 },
                documentation: { status: 'pass', score: 85 },
                security: { status: 'pass', score: 92 },
                compliance: { status: 'pass', score: 88 },
            },
        };
        write(path.join(fiveProfile, 'package.json'), JSON.stringify({ name: 'five-profile', dependencies: { 'dsh-score': '0.2.41' } }));
        write(path.join(fiveHome, 'storages', 'score.json'), JSON.stringify({ tables: { scores: { sc_cross: scoreRecord } } }));
        const manager = { listBundles: async () => [
            { name: 'dsh-score', version: '0.2.41', enabled: true, installed: true, availability: 'profile' },
        ] };
        const toolsProbe = (name) => name === 'tools' ? { get: (tool) => (['score', 'score_report', 'score_badge'].includes(tool) ? { name: tool } : undefined) } : undefined;
        const runtimeSample = { healthy: ['dsh-score'], waiting: [], unhealthy: [], stopped: [], summary: {} };
        const binOk = path.join(tmp, 'bin-five-ok');
        write(path.join(binOk, 'gh.cmd'), '@echo off\n');
        write(path.join(binOk, 'npm.cmd'), '@echo off\n');
        const checks = await unifiedChecks({
            pluginManager: manager,
            config: { ...DEFAULTS, profile: 'fivep', watchedPlugins: ['dsh-score'] },
            env: { DSH_HOME: fiveHome, DSH_PROFILE: 'fivep', PATH: binOk, PATHEXT: '.CMD' },
            runtimeProvider: () => runtimeSample,
            serviceProbe: toolsProbe,
        });
        assert.equal(DEFAULTS.watchedPlugins.includes('dsh-cert-mcp'), false);
        assert.equal(checks.integrations.some((item) => item.name === 'dsh-cert-mcp'), false);
        assert.equal(checks.fiveDimensions.schema, 'dsh-security-officer/five-dimension-summary@1');
        const fdTarget = checks.fiveDimensions.targets.find((entry) => entry.target === 'github:PerryLink/dsh-auto-review');
        assert.ok(fdTarget);
        assert.equal(fdTarget.score.grade, 'A');
        assert.equal(fdTarget.crossCheck.status, 'single-source');
        const score = checks.integrations.find((item) => item.name === 'dsh-score');
        assert.equal(score.data.cli.ok, true);
        assert.deepEqual(score.data.cli.missing, []);
        assert.equal(score.data.latest.grade, 'A');
        assert.equal((checks.issues || []).some((issue) => issue.code === 'E_INTEGRATION_CLI_MISSING'), false);
        const binMissing = path.join(tmp, 'bin-five-missing');
        write(path.join(binMissing, 'npm.cmd'), '@echo off\n');
        const badChecks = await unifiedChecks({
            pluginManager: manager,
            config: { ...DEFAULTS, profile: 'fivep', watchedPlugins: ['dsh-score'] },
            env: { DSH_HOME: fiveHome, DSH_PROFILE: 'fivep', PATH: binMissing, PATHEXT: '.CMD' },
            runtimeProvider: () => runtimeSample,
            serviceProbe: toolsProbe,
        });
        const badScore = badChecks.integrations.find((item) => item.name === 'dsh-score');
        assert.equal(badScore.data.cli.ok, false);
        assert.deepEqual(badScore.data.cli.missing, ['gh']);
        const cliIssue = (badChecks.issues || []).find((issue) => issue.code === 'E_INTEGRATION_CLI_MISSING');
        assert.ok(cliIssue);
        assert.equal(cliIssue.severity, 'warn');
        assert.ok(cliIssue.user.summary.zh.includes('gh'));
        assert.ok(cliIssue.user.copyableCommands.some((command) => command.includes('gh auth login')));
        const authIssue = integrationCliIssue({ name: 'dsh-score', version: '0.2.41', data: { cli: { ok: false, missing: [], invalid: [], auth: { status: 'required' }, tools: {} } } }, '2026-01-01T00:00:00Z');
        assert.equal(authIssue.code, 'E_INTEGRATION_CLI_MISSING');
        assert.ok(authIssue.user.summary.zh.includes('gh auth login'));
        assert.ok(authIssue.user.summary.en.includes('gh auth login'));
    });

    await test('trust integration probes pluginTrust service and summarizes persisted trust report', async () => {
        const trustHome = path.join(tmp, 'trust-home');
        const trustProfile = path.join(trustHome, 'profiles', 'trustp');
        write(path.join(trustProfile, 'package.json'), JSON.stringify({ name: 'trust-profile', dependencies: { '@toryn899/dsh-plugin-trust': '0.9.2' } }));
        write(path.join(trustHome, 'plugin-trust', 'last-report.json'), JSON.stringify({
            generatedAt: 1766400000000,
            runtimeVersion: '0.3.0-rc.4',
            summary: { total: 1, high: 1, medium: 0, undeclared: 1, declaredOnly: 0, reviewed: 0, reviewStale: 0, pendingReview: 1, contract: 0, scannedFiles: 12, shipped: 0, warnings: 0 },
            audit: { enabled: true, wrapped: ['webServer.register'], calls: [{ label: 'credentials.resolve' }] },
            plugins: [{
                name: 'demo-plugin',
                version: '1.0.0',
                directory: '/tmp/demo-plugin',
                risk: 'high',
                reviewed: false,
                reviewStale: false,
                runtime: { enabled: true, fiberPhase: 'active', diagnostic: null },
                contract: { ok: true, issues: [] },
                findings: [{ id: 'exec', label: 'Child process / command execution', severity: 'high', count: 2, declared: false, files: [{ file: 'index.js', line: 1 }] }],
                scan: { files: 12, bytes: 400, truncated: false, durationMs: 3 },
                errors: [],
            }],
        }));
        const manager = { listBundles: async () => [{ name: '@toryn899/dsh-plugin-trust', version: '0.9.2', enabled: true, installed: true, availability: 'profile' }] };
        const pluginTrustService = { declare() {}, get() {}, list() { return []; }, isReviewed() { return false; } };
        const checks = await unifiedChecks({
            pluginManager: manager,
            config: { ...DEFAULTS, profile: 'trustp', watchedPlugins: ['@toryn899/dsh-plugin-trust'] },
            env: { DSH_HOME: trustHome, DSH_PROFILE: 'trustp' },
            runtimeProvider: () => ({ healthy: ['@toryn899/dsh-plugin-trust'], waiting: [], unhealthy: [], stopped: [], summary: {} }),
            serviceProbe: (name) => (name === 'pluginTrust' ? pluginTrustService : undefined),
        });
        assert.equal(DEFAULTS.watchedPlugins.includes('@toryn899/dsh-plugin-trust'), true);
        const trust = checks.integrations.find((item) => item.name === '@toryn899/dsh-plugin-trust');
        assert.ok(trust);
        assert.equal(trust.compatibility, 'compatible');
        assert.equal(trust.mode, 'matrix');
        assert.equal(trust.adapter.capability, 'trust');
        assert.equal(trust.adapter.service.name, 'pluginTrust');
        assert.equal(trust.probe.available, true);
        assert.deepEqual(trust.probe.missingMethods, []);
        assert.equal(trust.data.available, true);
        assert.equal(trust.data.summary.high, 1);
        assert.equal(trust.data.audit.enabled, true);
        assert.equal(trust.data.plugins[0].risk, 'high');
        assert.equal(trust.data.plugins[0].findings[0].id, 'exec');
        assert.equal(trust.data.plugins[0].findings[0].declared, false);
        assert.equal(checks.capabilities.trustAudit.available, true);
        assert.equal(checks.capabilities.trustAudit.findings.some((item) => item.name === 'demo-plugin'), true);
        assert.equal(checks.capabilities.trustAudit.findings.find((item) => item.name === 'demo-plugin').categories.some((category) => category.trust && category.trust.declared === false), true);
        write(path.join(trustHome, 'plugin-trust', 'last-report.json'), JSON.stringify({ summary: 'changed' }));
        const bad = await unifiedChecks({
            pluginManager: manager,
            config: { ...DEFAULTS, profile: 'trustp', watchedPlugins: ['@toryn899/dsh-plugin-trust'] },
            env: { DSH_HOME: trustHome, DSH_PROFILE: 'trustp' },
            runtimeProvider: () => ({ healthy: ['@toryn899/dsh-plugin-trust'], waiting: [], unhealthy: [], stopped: [], summary: {} }),
            serviceProbe: (name) => (name === 'pluginTrust' ? pluginTrustService : undefined),
        });
        const badTrust = bad.integrations.find((item) => item.name === '@toryn899/dsh-plugin-trust');
        assert.equal(badTrust.data.incompatible, true);
        assert.equal(badTrust.compatibility, 'mismatch');
        assert.ok((bad.issues || []).some((issue) => issue.code === 'E_INTEGRATION_MISMATCH' && issue.user.summary.zh.includes('@toryn899/dsh-plugin-trust')));
    });

    await test('trust policy overlay clears review warnings immediately without regenerating last report', async () => {
        const overlayHome = path.join(tmp, 'trust-overlay-home');
        write(path.join(overlayHome, 'plugin-trust', 'last-report.json'), JSON.stringify({
            generatedAt: 1766400000000,
            runtimeVersion: '0.3.0-rc.4',
            summary: { total: 1, high: 1, medium: 0, undeclared: 1, declaredOnly: 0, reviewed: 0, reviewStale: 0, pendingReview: 1, contract: 0, scannedFiles: 1, shipped: 0, warnings: 0 },
            plugins: [{ name: 'reviewed-demo', version: '1.0.0', risk: 'high', reviewed: false, reviewStale: false, contract: { ok: true, issues: [] }, findings: [], errors: [] }],
        }));
        const env = { DSH_HOME: overlayHome };
        const itemOf = (data) => ({ name: '@toryn899/dsh-plugin-trust', adapter: { actions: [{ id: 'review', route: '/plugin-trust/review', body: { reviewed: true } }] }, data });
        const inventory = [{ name: 'reviewed-demo', version: '1.0.0', installed: true, enabled: true }];
        write(path.join(overlayHome, 'plugin-trust', 'policy.json'), JSON.stringify({ plugins: { 'reviewed-demo': { reviewed: true, at: 1, version: '1.0.0' } } }));
        const fresh = collectTrust(env);
        assert.equal(fresh.plugins[0].reviewed, true);
        assert.equal(fresh.plugins[0].reviewStale, false);
        assert.equal(fresh.summary.reviewed, 1);
        assert.equal(fresh.summary.pendingReview, 0);
        assert.deepEqual(collectTrustSignals(itemOf(fresh), { inventory }), { decisions: [], anomalies: [] });
        write(path.join(overlayHome, 'plugin-trust', 'policy.json'), JSON.stringify({ plugins: { 'reviewed-demo': { reviewed: true, at: 1, version: '0.9.0' } } }));
        const stale = collectTrust(env);
        assert.equal(stale.plugins[0].reviewStale, true);
        assert.equal(stale.summary.reviewStale, 1);
        const signals = collectTrustSignals(itemOf(stale), { inventory });
        assert.equal(signals.anomalies.length, 1);
        assert.deepEqual(signals.anomalies[0].actions.map((action) => action.id), ['review']);
        write(path.join(overlayHome, 'plugin-trust', 'policy.json'), '{broken');
        const fallback = collectTrust(env);
        assert.equal(fallback.plugins[0].reviewed, false);
    });

    await test('trust live capabilities override stale report declared flags', async () => {
        const liveHome = path.join(tmp, 'trust-live-home');
        const liveProfile = path.join(liveHome, 'profiles', 'livep');
        write(path.join(liveHome, 'custom', 'live-demo', 'package.json'), JSON.stringify({ name: 'live-demo', version: '1.0.0', dsh: { capabilities: { exec: ['cli:test'] } } }));
        write(path.join(liveHome, 'plugin-trust', 'last-report.json'), JSON.stringify({
            generatedAt: 1,
            summary: { total: 1, high: 1, medium: 0, undeclared: 1, declaredOnly: 0, reviewed: 1, reviewStale: 0, pendingReview: 0, contract: 0, scannedFiles: 1, shipped: 0, warnings: 0 },
            plugins: [{ name: 'live-demo', version: '1.0.0', directory: path.join(liveHome, 'custom', 'live-demo'), risk: 'high', reviewed: true, reviewStale: false, findings: [{ id: 'exec', label: 'exec', severity: 'high', count: 1, declared: false, files: [] }], contract: { ok: true, issues: [] }, declaredOnly: [] }],
        }));
        const data = collectTrust({ DSH_HOME: liveHome, DSH_PROFILE: 'livep' });
        assert.equal(data.plugins[0].findings[0].declared, true);
        assert.equal(data.summary.undeclared, 0);
    });

    await test('trust audit merge deduplicates overlapping scopes and adds trust-only findings', () => {
        const auditFindings = [{ name: 'demo-plugin', version: '1.0.0', dir: '.', categories: [
            { id: 'shell', label: 'subprocess / shell', risk: 'high', files: ['index.js'], matches: [{ file: 'index.js', line: 1, column: 1, snippet: 'child_process' }] },
            { id: 'network', label: 'network egress', risk: 'high', files: ['client.js'], matches: [{ file: 'client.js', line: 2, column: 1, snippet: 'fetch(' }] },
            { id: 'fs', label: 'filesystem', risk: 'low', files: ['fs.js'], matches: [{ file: 'fs.js', line: 3, column: 1, snippet: 'fs' }] },
        ] }];
        const trustData = { available: true, summary: { total: 2, high: 1, medium: 1, undeclared: 1, pendingReview: 1, contract: 1 }, audit: { enabled: true }, plugins: [
            { name: 'demo-plugin', version: '1.0.0', risk: 'high', reviewed: false, reviewStale: false, contract: { ok: false, issues: [{ code: 'icon', message: 'missing' }] }, declaredOnly: [], findings: [
                { id: 'exec', label: 'Child process', severity: 'high', count: 2, declared: false, files: [{ file: 'index.js', line: 1 }] },
                { id: 'network', label: 'Network', severity: 'medium', count: 1, declared: true, files: [{ file: 'client.js', line: 2 }] },
                { id: 'fsRead', label: 'FS read', severity: 'low', count: 1, declared: true, files: [{ file: 'fs.js', line: 3 }] },
                { id: 'credentials', label: 'Credentials', severity: 'high', count: 1, declared: false, files: [{ file: 'auth.js', line: 4 }] },
                { id: 'uiDom', label: 'DOM', severity: 'low', count: 1, declared: true, files: [{ file: 'client.js', line: 5 }] },
            ] },
            { name: 'trust-only', version: '2.0.0', risk: 'medium', reviewed: false, reviewStale: false, contract: { ok: true, issues: [] }, declaredOnly: [], findings: [
                { id: 'process', label: 'Process', severity: 'medium', count: 1, declared: false, files: [{ file: 'main.js', line: 6 }] },
                { id: 'sessionRead', label: 'Session', severity: 'medium', count: 1, declared: true, files: [{ file: 'main.js', line: 7 }] },
            ] },
        ] };
        const merged = mergeTrustAudit(auditFindings, trustData);
        assert.equal(merged.available, true);
        const demo = merged.findings.find((entry) => entry.name === 'demo-plugin');
        assert.equal(demo.categories.filter((category) => category.id === 'shell').length, 1);
        assert.equal(demo.categories.find((category) => category.id === 'shell').trust.declared, false);
        assert.equal(demo.categories.find((category) => category.id === 'network').trust.declared, true);
        assert.equal(demo.categories.filter((category) => category.id === 'fs').length, 1);
        assert.equal(demo.categories.find((category) => category.id === 'fs').trust.declared, true);
        assert.equal(demo.categories.some((category) => category.id === 'credentials'), true);
        assert.equal(demo.categories.some((category) => category.id === 'ui'), true);
        assert.equal(demo.trust.contract.ok, false);
        assert.equal(merged.dedupe.suppressedTrustFindings, 3);
        assert.equal(merged.dedupe.mergedCategories, 3);
        const only = merged.findings.find((entry) => entry.name === 'trust-only');
        assert.ok(only);
        assert.equal(only.categories.some((category) => category.id === 'process'), true);
        assert.equal(only.categories.some((category) => category.id === 'session'), true);
        assert.equal(merged.dedupe.introducedPlugins, 1);
        const none = mergeTrustAudit(auditFindings, null);
        assert.equal(none.available, false);
        assert.equal(none.findings, auditFindings);
    });

    await test('trust signals only surface pending or stale review, not reviewed disabled plugins', async () => {
        const item = {
            name: '@toryn899/dsh-plugin-trust',
            adapter: { actions: [
                { id: 'review', route: '/plugin-trust/review', body: { reviewed: true }, primary: true },
                { id: 'enable', route: '/plugin-trust/enable' },
            ] },
            data: { generatedAt: 1000, plugins: [
                { name: 'pending-enabled', version: '1.0.0', risk: 'high', reviewed: false, reviewStale: false },
                { name: 'quarantined', version: '1.0.0', risk: 'high', reviewed: false, reviewStale: false },
                { name: 'stale-disabled', version: '2.0.0', risk: 'medium', reviewed: true, reviewStale: true },
                { name: 'reviewed-disabled', version: '4.0.0', risk: 'low', reviewed: true, reviewStale: false },
                { name: 'reviewed-enabled', version: '3.0.0', risk: 'low', reviewed: true, reviewStale: false },
            ] },
        };
        const inventory = [
            { name: 'pending-enabled', version: '1.0.0', installed: true, enabled: true },
            { name: 'quarantined', version: '1.0.0', installed: true, enabled: false },
            { name: 'stale-disabled', version: '2.0.0', installed: true, enabled: false },
            { name: 'reviewed-disabled', version: '4.0.0', installed: true, enabled: false },
            { name: 'reviewed-enabled', version: '3.0.0', installed: true, enabled: true },
        ];
        const signals = collectTrustSignals(item, { inventory });
        assert.equal(signals.anomalies.length, 1);
        assert.equal(signals.anomalies[0].packageName, 'pending-enabled');
        assert.equal(signals.anomalies[0].provider, '@toryn899/dsh-plugin-trust');
        assert.deepEqual(signals.anomalies[0].actions.map((action) => action.id), ['review']);
        assert.deepEqual(signals.decisions.map((entry) => entry.packageName).sort(), ['quarantined', 'stale-disabled']);
        const quarantined = signals.decisions.find((entry) => entry.packageName === 'quarantined');
        assert.deepEqual(quarantined.actions.map((action) => action.id), ['review']);
        const stale = signals.decisions.find((entry) => entry.packageName === 'stale-disabled');
        assert.deepEqual(stale.actions.map((action) => action.id), ['review']);
        assert.equal(stale.actions.some((action) => action.route === '/plugin-trust/enable'), false);
        assert.ok(stale.summary.includes('review stale'));
        assert.equal(signals.decisions.some((entry) => entry.packageName === 'reviewed-disabled'), false);
        assert.equal(signals.anomalies.some((entry) => entry.packageName === 'reviewed-disabled'), false);
    });

    await test('release notes keep the latest entry and flag risk-related updates', async () => {
        const cacheFile = path.join(tmp, 'rn-cache.json');
        const releases = [
            { tag_name: 'dsh-v1.0.0', published_at: '2026-01-01T00:00:00Z', body: '- Initial release\n- Stable baseline' },
            { tag_name: 'dsh-v1.2.0', published_at: '2026-01-03T00:00:00Z', body: '- Breaking change: config moved\n- Security fix for CVE-2026-0001\n- Add dashboard card' },
        ];
        let fetches = 0;
        const fetchImpl = async () => { fetches += 1; return { ok: true, status: 200, json: async () => releases }; };
        const first = await buildReleaseNotes({ current: '1.0.0', cacheFile, fetchImpl, now: 1000 });
        assert.equal(first.schema, 'dsh-security-officer/release-notes@1');
        assert.equal(first.newest, '1.2.0');
        assert.equal(first.behind, 1);
        assert.equal(first.entries.length, 1);
        assert.equal(first.entries[0].tag, '1.2.0');
        assert.equal(first.latest.tag, '1.2.0');
        assert.equal(first.entries[0].risk.level, 'high');
        assert.equal(first.riskUpdates.count, 2);
        assert.deepEqual(first.riskUpdates.releases, ['1.2.0']);
        const cached = await buildReleaseNotes({ current: '1.2.0', cacheFile, fetchImpl, now: 2000 });
        assert.equal(fetches, 1);
        assert.equal(cached.cached, true);
        assert.equal(cached.upToDate, true);
        assert.equal(cached.behind, 0);
        assert.equal(cached.entries.length, 1);
        assert.equal(cached.entries[0].tag, '1.2.0');
        assert.equal(cached.latest.tag, '1.2.0');
        assert.equal(cached.riskUpdates.count, 2);
        const gap = await buildReleaseNotes({ current: '1.0.0', cacheFile, fetchImpl, now: 3000, force: true });
        assert.equal(fetches, 2);
        assert.equal(gap.entries[0].tag, '1.2.0');
        assert.ok(compareVersions('1.2.0', '1.1.0') > 0);
    });

    await test('scanUpdates checks npm sources first and reports progressive results', async () => {
        const calls = [];
        const manager = {
            async listBundles() {
                return [
                    { name: 'official-bundle', version: '1.0.0', enabled: true, installed: false, availability: 'installation', official: false, update: 'registry', rows: [] },
                    { name: 'npm-plugin', version: '1.0.0', enabled: true, installed: true, availability: 'profile', source: 'npm-plugin@1.0.0', update: 'registry', rows: [] },
                ];
            },
            async listVersions(name) {
                calls.push(name);
                return { status: 'listed', installed: '1.0.0', registry: REGISTRY_URL, attempts: [], versions: [{ version: '2.0.0', bundle: true }] };
            },
        };
        const progress = [];
        const scan = await scanUpdates(manager, { onProgress: (partial) => progress.push(partial.bundles.map((row) => row.name)) });
        assert.deepEqual(calls, ['npm-plugin', 'official-bundle']);
        assert.equal(scan.ok, true);
        assert.equal(progress.length, 2);
        assert.deepEqual(progress[0], ['npm-plugin']);
        assert.equal(scan.summary.updateAvailable, 2);
    });


    await test('audit matches record field location and snippet', () => {
        const result = auditPackage(bad, DEFAULTS);
        const network = result.categories.find((category) => category.id === 'network');
        assert.ok(network.matches.length >= 1);
        assert.equal(network.matches[0].file, 'index.js');
        assert.equal(typeof network.matches[0].line, 'number');
        assert.equal(typeof network.matches[0].column, 'number');
        assert.ok(network.matches[0].snippet.includes('fetch'));
    });

    await test('scanPrivacy detects hardcoded keys and clean plugin stays empty', () => {
        const secret = path.join(tmp, 'secret');
        write(path.join(secret, 'index.js'), "const key = '" + SK_SECRET + "';\nconst ok = 1;\n");
        const scan = scanPrivacy(secret, DEFAULTS);
        assert.ok(scan.findings.some((hit) => hit.type === 'api-key' && hit.file === 'index.js' && hit.line === 1));
        assert.deepEqual(scanPrivacy(good, DEFAULTS).findings, []);
    });

    await test('local plugin privacy secrets stay separate from Airlock anomalies and are redacted', async () => {
        const local = path.join(tmp, 'local-secret');
        pkg(local, 'local-secret-plugin', "const token = '" + SK_SECRET + "';\n", { dsh: { bundle: { patch: './cordis.patch.yml' } } });
        const manager = {
            async listBundles() { return [{ name: 'local-secret-plugin', version: '1.0.0', enabled: true, installed: true, availability: 'profile', source: 'link:' + local, rows: [] }]; },
            async listVersions() { return { status: 'refused' }; },
        };
        const checks = await unifiedChecks({ pluginManager: manager, config: { ...DEFAULTS, profile: 'testp', watchedPlugins: [] }, env: { DSH_HOME: home, DSH_PROFILE: 'testp' } });
        assert.equal(checks.anomalies.some((item) => item.packageName === 'local-secret-plugin'), false);
        const signal = checks.privacy.signals.find((item) => item.packageName === 'local-secret-plugin');
        assert.ok(signal);
        assert.ok(signal.findings.some((hit) => hit.file === 'index.js' && hit.line === 1));
        assert.ok(signal.findings.every((hit) => !String(hit.snippet).includes(SK_SECRET)));
        const issue = checks.issues.find((item) => item.code === 'E_PRIVACY_SECRET_FOUND' && item.llm.facts.packageName === 'local-secret-plugin');
        assert.ok(issue);
        assert.equal(issue.redacted, true);
        assert.equal(JSON.stringify(checks).includes(SK_SECRET), false);
        assert.equal(checks.inventory.find((item) => item.name === 'local-secret-plugin').sourceKind, 'local');
    });
    await test('cross-origin POST to update is rejected with 403 while same-origin succeeds', async () => {
        const manager = fakeManager();
        const state = createConfigState({ profile: 'testp', watchedPlugins: [] }, { DSH_HOME: home });
        const actions = createDashboardActions({ state, getPluginManager: () => manager, env: { DSH_HOME: home, DSH_PROFILE: 'testp' }, scanState: { scan: null, checkedAt: 0 } });
        const registrations = [];
        mountRoutes({ register(entry) { registrations.push(entry); return () => {}; } }, actions);
        const updateRoute = registrations.find((entry) => entry.path === '/security-officer/api/update');
        const readModelRoute = registrations.find((entry) => entry.path === '/security-officer/api/read-model');
        assert.ok(updateRoute && readModelRoute);
        const makeResponse = () => ({ statusCode: 0, headers: {}, body: '', writeHead(status, headers) { this.statusCode = status; this.headers = headers || {}; }, end(body) { this.body = body || ''; } });
        const crossReq = Readable.from([Buffer.from(JSON.stringify({ action: 'check' }))]);
        crossReq.method = 'POST';
        crossReq.headers = { origin: 'http://evil.example', host: '127.0.0.1:4321' };
        const crossRes = makeResponse();
        await updateRoute.handler(crossReq, crossRes);
        assert.equal(crossRes.statusCode, 403);
        const crossBody = JSON.parse(crossRes.body);
        assert.equal(crossBody.ok, false);
        assert.ok(String(crossBody.error).includes('cross-origin'));
        const sameReq = Readable.from([Buffer.from(JSON.stringify({ action: 'check' }))]);
        sameReq.method = 'POST';
        sameReq.headers = { origin: 'http://127.0.0.1:4321', host: '127.0.0.1:4321' };
        const sameRes = makeResponse();
        await updateRoute.handler(sameReq, sameRes);
        assert.equal(sameRes.statusCode, 200);
        assert.equal(JSON.parse(sameRes.body).ok, true);
        assert.ok(Array.isArray(JSON.parse(sameRes.body).issues));
        const readRes = makeResponse();
        await readModelRoute.handler({ method: 'GET' }, readRes);
        assert.equal(readRes.statusCode, 200);
        const model = JSON.parse(readRes.body);
        assert.equal(model.schema, 'dsh-officer-platform/read-model@1');
        assert.equal(model.officerId, 'security-officer');
        for (const sectionId of ['security.checks', 'security.host', 'security.integrations', 'security.inventory', 'security.risks', 'security.privacy']) {
            const section = model.sections[sectionId];
            assert.ok(section, sectionId);
            assert.equal(section.schema, 'dsh-security-officer/' + sectionId + '@1');
            for (const field of ['observedAt', 'stale', 'source', 'status', 'data', 'summary', 'issues']) assert.ok(Object.prototype.hasOwnProperty.call(section, field), sectionId + '.' + field);
            assert.ok(Array.isArray(section.issues));
        }
        assert.ok(Array.isArray(model.actions));
        assert.ok(model.actions.some((action) => action.id === 'scan'));
        assert.ok(model.actions.some((action) => action.id === 'full'));
        assert.ok(model.actions.every((action) => action.schema === 'dsh-officer-kit/action-descriptor@1'));
        assert.ok(Array.isArray(model.issues));
    });

    await test('security action route executes declared actions and rejects unknown actionId with DiagnosticIssue', async () => {
        const manager = fakeManager();
        const state = createConfigState({ profile: 'testp', watchedPlugins: [] }, { DSH_HOME: home });
        const actions = createDashboardActions({ state, getPluginManager: () => manager, env: { DSH_HOME: home, DSH_PROFILE: 'testp' }, scanState: { scan: null, checkedAt: 0 } });
        const registrations = [];
        mountRoutes({ register(entry) { registrations.push(entry); return () => {}; } }, actions);
        const actionRoute = registrations.find((entry) => entry.path === '/security-officer/api/action');
        assert.ok(actionRoute);
        const makeResponse = () => ({ statusCode: 0, headers: {}, body: '', writeHead(status, headers) { this.statusCode = status; this.headers = headers || {}; }, end(body) { this.body = body || ''; } });
        const post = async (payload) => {
            const req = Readable.from([Buffer.from(JSON.stringify(payload))]);
            req.method = 'POST';
            req.headers = { origin: 'http://127.0.0.1:4321', host: '127.0.0.1:4321' };
            const res = makeResponse();
            await actionRoute.handler(req, res);
            return { status: res.statusCode, body: JSON.parse(res.body) };
        };
        const refreshed = await post({ actionId: 'refresh' });
        assert.equal(refreshed.status, 200);
        assert.equal(refreshed.body.ok, true);
        assert.equal(refreshed.body.schema, 'dsh-officer-kit/action-result@1');
        assert.equal(refreshed.body.actionId, 'refresh');
        const unknown = await post({ actionId: 'nope' });
        assert.equal(unknown.status, 400);
        assert.equal(unknown.body.ok, false);
        assert.ok(Array.isArray(unknown.body.issues));
        assert.equal(unknown.body.issues[0].code, 'E_UNKNOWN_ACTION');
        assert.equal(unknown.body.issues[0].schema, 'dsh-officer-kit/diagnostic-issue@1');
    });

    await test('privacy scan snippets are redacted and truncated before output', () => {
        const secretDir = path.join(tmp, 'privacy-redact');
        const rawSecret = SK_SECRET;
        write(path.join(secretDir, 'index.js'), "const key = '" + rawSecret + "';\n" + 'const pad = ' + JSON.stringify('x'.repeat(300)) + ';\n');
        const scan = scanPrivacy(secretDir, DEFAULTS);
        const hit = scan.findings.find((item) => item.type === 'api-key');
        assert.ok(hit);
        assert.equal(String(hit.snippet).includes(rawSecret), false);
        assert.ok(String(hit.snippet).includes('[REDACTED]'));
        assert.ok(String(hit.snippet).length <= 160);
        const longDir = path.join(tmp, 'privacy-long');
        write(path.join(longDir, 'index.js'), "// " + 'y'.repeat(300) + " " + SK_SECRET + "\n");
        const longScan = scanPrivacy(longDir, DEFAULTS);
        assert.ok(longScan.findings.length > 0);
        assert.ok(longScan.findings.every((item) => String(item.snippet).length <= 160 && !String(item.snippet).includes(SK_SECRET)));
    });

    await test('privacy test-string classification keeps confirmed test strings out of red alerts and redacts them', () => {
        const dir = path.join(tmp, 'privacy-classify');
        write(path.join(dir, 'test', 'annotated.js'), 'const key = ' + JSON.stringify(SK_SECRET) + '; // privacy-test\n');
        write(path.join(dir, 'src', 'aws-example.js'), 'const aws = "AKIAIOSFODNN7EXAMPLE";\n');
        write(path.join(dir, 'src', 'stripe-test.js'), 'const stripe = "sk_test_1234567890abcdefghij";\n');
        const scan = scanPrivacy(dir, DEFAULTS);
        assert.equal(scan.findings.length, 0);
        assert.equal(scan.testUnverifiedFindings.length, 0);
        assert.ok(scan.testFindings.some((hit) => hit.file === 'test/annotated.js' && hit.type === 'api-key'));
        assert.ok(scan.testFindings.some((hit) => hit.file === 'src/aws-example.js' && hit.type === 'aws-key'));
        assert.ok(scan.testFindings.some((hit) => hit.file === 'src/stripe-test.js' && hit.type === 'api-key'));
        assert.ok(scan.testFindings.every((hit) => !String(hit.snippet).includes(SK_SECRET)));
        assert.ok(scan.testFindings.some((hit) => String(hit.snippet).includes('[REDACTED]')));
        assert.ok(scan.testFindings.every((hit) => !String(hit.snippet).includes('sk_test_1234567890abcdefghij')));
    });

    await test('privacy test-string classification rejects evasion bad samples', () => {
        const dir = path.join(tmp, 'privacy-bad');
        write(path.join(dir, 'test', 'real.js'), 'const key = ' + JSON.stringify(SK_SECRET) + ';\n');
        write(path.join(dir, 'src', 'bypass.js'), 'const key = ' + JSON.stringify(SK_SECRET) + '; // privacy-test\n');
        write(path.join(dir, 'src', 'net.js'), 'const key = ' + JSON.stringify(SK_SECRET) + '; // https://example.com localhost\n');
        write(path.join(dir, 'src', 'fake-name.js'), 'const fakeKey = ' + JSON.stringify(SK_SECRET) + ';\n');
        const scan = scanPrivacy(dir, DEFAULTS);
        const redFiles = scan.findings.map((hit) => hit.file);
        for (const expected of ['src/bypass.js', 'src/net.js', 'src/fake-name.js']) {
            assert.ok(redFiles.includes(expected), expected);
        }
        assert.equal(redFiles.includes('test/real.js'), false);
        assert.ok(scan.testUnverifiedFindings.some((hit) => hit.file === 'test/real.js' && hit.type === 'api-key'));
        assert.equal(scan.testFindings.length, 0);
    });

    await test('test string findings do not crowd out production privacy findings', () => {
        const dir = path.join(tmp, 'privacy-quota');
        const manyTests = Array.from({ length: 120 }, (_, index) => 'const k' + index + ' = ' + JSON.stringify(SK_SECRET) + '; // privacy-test').join('\n') + '\n';
        write(path.join(dir, 'a', 'test', 'crowd.js'), manyTests);
        write(path.join(dir, 'z', 'live.js'), 'const key = ' + JSON.stringify(SK_SECRET) + ';\n');
        const scan = scanPrivacy(dir, DEFAULTS);
        assert.equal(scan.testFindings.length, 20);
        assert.ok(scan.findings.some((hit) => hit.file === 'z/live.js'));
        assert.ok(scan.testFindings.every((hit) => !String(hit.snippet).includes(SK_SECRET)));
    });

    await test('privacy test path configuration changes classification', () => {
        const dir = path.join(tmp, 'privacy-config');
        write(path.join(dir, 'custom-tests', 'x.js'), 'const key = ' + JSON.stringify(SK_SECRET) + '; // privacy-test\n');
        const defaultScan = scanPrivacy(dir, DEFAULTS);
        assert.ok(defaultScan.findings.some((hit) => hit.file === 'custom-tests/x.js'));
        assert.equal(defaultScan.testFindings.length, 0);
        const configured = scanPrivacy(dir, { ...DEFAULTS, privacyTestPaths: ['custom-tests'] });
        assert.equal(configured.findings.length, 0);
        assert.ok(configured.testFindings.some((hit) => hit.file === 'custom-tests/x.js'));
        const state = createConfigState({ privacyTestPaths: ['custom-tests'], privacyTestMarker: 'test-string' }, { DSH_HOME: path.join(tmp, 'privacy-config-home') });
        assert.deepEqual(state.config.privacyTestPaths, ['custom-tests']);
        assert.equal(state.config.privacyTestMarker, 'test-string');
    });

    await test('unified checks and read model bucket confirmed test strings outside red privacy findings', async () => {
        const local = path.join(tmp, 'local-test-string');
        write(path.join(local, 'package.json'), JSON.stringify({ name: 'local-test-string-plugin', version: '1.0.0', dsh: { bundle: { patch: './cordis.patch.yml' } } }, null, 2));
        write(path.join(local, 'test', 'sample.js'), 'const key = ' + JSON.stringify(SK_SECRET) + '; // privacy-test\n');
        const manager = {
            async listBundles() { return [{ name: 'local-test-string-plugin', version: '1.0.0', enabled: true, installed: true, availability: 'profile', source: 'link:' + local, rows: [] }]; },
            async listVersions() { return { status: 'refused' }; },
        };
        const state = createConfigState({ profile: 'testp', watchedPlugins: [], updateCheckTtlSeconds: 0 }, { DSH_HOME: home });
        const actions = createDashboardActions({ state, getPluginManager: () => manager, env: { DSH_HOME: home, DSH_PROFILE: 'testp' }, scanState: { scan: null, checkedAt: 0 } });
        const model = await actions.readModel();
        const section = model.sections['security.privacy'];
        assert.equal(section.status, 'ok');
        assert.equal(section.summary.packages, 0);
        assert.equal(section.summary.findings, 0);
        assert.equal(section.summary.testUnverifiedPackages, 0);
        assert.equal(section.summary.testUnverifiedFindings, 0);
        assert.equal(section.summary.testPackages, 1);
        assert.ok(section.summary.testFindings >= 1);
        assert.equal(section.data.signals.length, 0);
        assert.ok(section.data.testSignals.some((signal) => signal.packageName === 'local-test-string-plugin'));
        assert.equal(section.issues.some((issue) => issue.code === 'E_PRIVACY_SECRET_FOUND'), false);
        assert.equal(JSON.stringify(model).includes(SK_SECRET), false);
    });

    await test('unified checks and read model emit independent review alert for unverified test-directory secrets', async () => {
        const local = path.join(tmp, 'local-test-unverified');
        write(path.join(local, 'package.json'), JSON.stringify({ name: 'local-test-unverified-plugin', version: '1.0.0', dsh: { bundle: { patch: './cordis.patch.yml' } } }, null, 2));
        write(path.join(local, 'test', 'real.js'), 'const key = ' + JSON.stringify(SK_SECRET) + ';\n');
        const manager = {
            async listBundles() { return [{ name: 'local-test-unverified-plugin', version: '1.0.0', enabled: true, installed: true, availability: 'profile', source: 'link:' + local, rows: [] }]; },
            async listVersions() { return { status: 'refused' }; },
        };
        const state = createConfigState({ profile: 'testp', watchedPlugins: [], updateCheckTtlSeconds: 0 }, { DSH_HOME: home });
        const actions = createDashboardActions({ state, getPluginManager: () => manager, env: { DSH_HOME: home, DSH_PROFILE: 'testp' }, scanState: { scan: null, checkedAt: 0 } });
        const model = await actions.readModel();
        const section = model.sections['security.privacy'];
        assert.equal(section.status, 'degraded');
        assert.equal(section.summary.packages, 0);
        assert.equal(section.summary.findings, 0);
        assert.equal(section.summary.testUnverifiedPackages, 1);
        assert.ok(section.summary.testUnverifiedFindings >= 1);
        assert.equal(section.data.signals.length, 0);
        assert.equal(section.data.testSignals.length, 0);
        assert.ok(section.data.testUnverifiedSignals.some((signal) => signal.packageName === 'local-test-unverified-plugin'));
        const codes = new Set(section.issues.map((issue) => issue.code));
        assert.equal(codes.has('E_PRIVACY_SECRET_FOUND'), false);
        assert.equal(codes.has('E_PRIVACY_TEST_UNVERIFIED'), true);
        const issue = section.issues.find((item) => item.code === 'E_PRIVACY_TEST_UNVERIFIED');
        assert.equal(issue.severity, 'warn');
        assert.equal(issue.redacted, true);
        assert.equal(JSON.stringify(model).includes(SK_SECRET), false);
    });

    await test('Airlock anomalies, privacy signals, host errors and integration mismatches yield unified tri-party issues', async () => {
        const sepHome = path.join(tmp, 'sep-home');
        const sepProfile = path.join(sepHome, 'profiles', 'sep');
        write(path.join(sepProfile, 'package.json'), JSON.stringify({ name: 'sep-profile', version: '1.0.0' }));
        const local = path.join(tmp, 'sep-secret');
        pkg(local, 'sep-local-secret', "const token = '" + SK_SECRET + "';\n", { dsh: { bundle: { patch: './cordis.patch.yml' } } });
        write(path.join(sepProfile, '.airlock', 'ledger.json'), JSON.stringify({ version: 1, approved: {} }));
        write(path.join(sepProfile, '.airlock', 'reports', 'a.json'), JSON.stringify({ packageName: 'airlock-anomaly-plugin', version: '1.0.0', score: 40, level: 'review', checkedAt: '2026-01-02T00:00:00Z', reasons: [{ en: 'scanner missing' }], checks: [] }));
        const manager = {
            async listBundles() {
                return [
                    { name: 'sep-local-secret', version: '1.0.0', enabled: true, installed: true, availability: 'profile', source: 'link:' + local, rows: [] },
                    { name: 'airlock-anomaly-plugin', version: '1.0.0', enabled: true, installed: true, availability: 'profile', rows: [] },
                    { name: 'dsh-plugin-airlock', version: '0.2.1', enabled: true, installed: true, availability: 'profile', rows: [] },
                    { name: 'dsh-score', version: '0.2.40', enabled: true, installed: true, availability: 'profile', rows: [] },
                    { name: 'broken-bundle', version: '0.0.1', enabled: false, installed: false, availability: 'profile', error: { code: 'failed' }, rows: [] },
                ];
            },
            async listVersions() { return { status: 'refused' }; },
        };
        const checks = await unifiedChecks({
            pluginManager: manager,
            config: { ...DEFAULTS, profile: 'sep', watchedPlugins: ['dsh-plugin-airlock', 'dsh-score'] },
            env: { DSH_HOME: sepHome, DSH_PROFILE: 'sep' },
            serviceProbe: (name) => (name === 'airlock' ? { registerScanner() {} } : undefined),
        });
        const anomaly = checks.anomalies.find((item) => item.packageName === 'airlock-anomaly-plugin');
        assert.ok(anomaly);
        assert.equal(checks.anomalies.some((item) => item.packageName === 'sep-local-secret'), false);
        assert.ok(checks.privacy.signals.some((item) => item.packageName === 'sep-local-secret'));
        const codes = new Set(checks.issues.map((item) => item.code));
        assert.ok(codes.has('E_INTEGRATION_ANOMALY'));
        const anomalyEntry = checks.issues.find((item) => item.code === 'E_INTEGRATION_ANOMALY');
        assert.ok(anomalyEntry.developer.channels['dsh-plugin-airlock']);
        assert.equal(Object.prototype.hasOwnProperty.call(anomalyEntry.developer.channels, 'airlock'), false);
        const fallbackIssue = anomalyIssue({ packageName: 'no-provider', level: 'warn', reasons: [] }, '2026-01-01T00:00:00.000Z');
        assert.ok(fallbackIssue.developer.channels.integration);
        const trustIssue = anomalyIssue({ packageName: 'trust-pkg', level: 'warn', provider: '@toryn899/dsh-plugin-trust', reasons: [] }, '2026-01-01T00:00:00.000Z');
        assert.ok(trustIssue.developer.channels['@toryn899/dsh-plugin-trust']);
        assert.ok(codes.has('E_PRIVACY_SECRET_FOUND'));
        assert.ok(codes.has('E_INTEGRATION_MISMATCH'));
        assert.ok(codes.has('E_HOST_BUNDLE_ERROR'));
        for (const issue of checks.issues) {
            assert.equal(issue.schema, 'dsh-officer-kit/diagnostic-issue@1');
            assert.equal(issue.redacted, true);
            assert.equal(typeof issue.user, 'object');
            assert.equal(typeof issue.developer, 'object');
            assert.equal(typeof issue.llm, 'object');
            assert.equal(typeof issue.llm.summary, 'string');
            assert.equal(JSON.stringify(issue).includes(SK_SECRET), false);
        }
        assert.ok(checks.issues.every((item) => item.schema === 'dsh-officer-kit/diagnostic-issue@1'));
    });

    await test('model tools carry DiagnosticIssue arrays for success and failure returns', async () => {
        process.env.DSH_HOME = path.join(tmp, 'issue-tool-home');
        delete process.env.DSH_PROFILE_DIR;
        delete process.env.DSH_PROFILE;
        const registered = [];
        apply({ tools: { register(definition) { registered.push(definition); return () => {}; } }, effect(fn) { fn(); } }, {});
        const audit = registered.find((tool) => tool.name === 'security_audit');
        const configTool = registered.find((tool) => tool.name === 'security_officer_config');
        const updateTool = registered.find((tool) => tool.name === 'security_officer_update');
        for (const result of [
            await audit.execute({ paths: [good] }),
            await audit.execute({ paths: 'bad' }),
            await configTool.execute({ action: 'list' }),
            await configTool.execute({ action: 'set', key: 'nope', value: 1 }),
            await updateTool.execute({ action: 'nope' }),
            await updateTool.execute({ action: 'scan' }),
        ]) {
            assert.ok(Array.isArray(result.issues), JSON.stringify(result).slice(0, 200));
            for (const issue of result.issues) {
                assert.equal(issue.schema, 'dsh-officer-kit/diagnostic-issue@1');
                assert.equal(issue.redacted, true);
                assert.ok(issue.user && issue.developer && issue.llm);
            }
        }
    });

    await test('platform service exposes versioned sections with schema, stale and absent fallbacks', async () => {
        const savedHome = process.env.DSH_HOME;
        const savedProfile = process.env.DSH_PROFILE;
        const savedDir = process.env.DSH_PROFILE_DIR;
        try {
            process.env.DSH_HOME = home;
            process.env.DSH_PROFILE = 'testp';
            delete process.env.DSH_PROFILE_DIR;
            const provided = {};
            const manager = fakeManager();
            const ctx = {
                tools: { register() { return () => {}; } },
                effect(fn) { fn(); },
                get(name) { if (name === 'pluginManager') return manager; return provided[name]; },
                provide(name, value) { provided[name] = value; },
            };
            apply(ctx, { profile: 'testp', watchedPlugins: [] });
            const service = getOfficerPlatformService(ctx);
            assert.ok(service);
            assert.ok(service.describe().officers.some((officer) => officer.officerId === 'security-officer'));
            const good = await readOfficerSection(ctx, 'security-officer', 'security.checks', { expectedSchema: 'dsh-security-officer/security.checks@1' });
            assert.equal(good.ok, true);
            assert.equal(good.data.schema, 'dsh-security-officer/checks@1');
            assert.ok(Array.isArray(good.issues));
            const mismatch = await readOfficerSection(ctx, 'security-officer', 'security.checks', { expectedSchema: 'dsh-security-officer/security.checks@2' });
            assert.equal(mismatch.ok, false);
            assert.equal(mismatch.code, 'E_SCHEMA_MISMATCH');
            assert.equal(mismatch.issue.schema, 'dsh-officer-kit/diagnostic-issue@1');
            const missing = await readOfficerSection(ctx, 'security-officer', 'security.nope', {});
            assert.equal(missing.ok, false);
            assert.equal(missing.code, 'E_SECTION_UNAVAILABLE');
            const absent = await readOfficerSection(ctx, 'nobody-officer', 'security.checks', {});
            assert.equal(absent.ok, false);
            assert.equal(absent.code, 'E_OFFICER_UNAVAILABLE');
            let snapshot = createOfficerReadModel({
                officerId: 'stale-probe',
                version: '1.0.0',
                sections: { 'probe.x': createSection({ schema: 'probe-officer/probe.x@1', observedAt: '2020-01-01T00:00:00.000Z', stale: true, data: { value: 1 } }) },
            });
            registerOfficerPlatform(ctx, { officerId: 'stale-probe', version: '1.0.0', capabilities: ['probe'], getSnapshot: async () => snapshot });
            const stale = await readOfficerSection(ctx, 'stale-probe', 'probe.x', { expectedSchema: 'probe-officer/probe.x@1' });
            assert.equal(stale.ok, false);
            assert.equal(stale.code, 'E_SECTION_STALE');
            const staleAllowed = await readOfficerSection(ctx, 'stale-probe', 'probe.x', { expectedSchema: 'probe-officer/probe.x@1', allowStale: true });
            assert.equal(staleAllowed.ok, true);
            assert.equal(staleAllowed.stale, true);
        } finally {
            if (savedHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = savedHome;
            if (savedProfile === undefined) delete process.env.DSH_PROFILE; else process.env.DSH_PROFILE = savedProfile;
            if (savedDir === undefined) delete process.env.DSH_PROFILE_DIR; else process.env.DSH_PROFILE_DIR = savedDir;
        }
    });

    await test('config writes persist atomically and a fresh config state reads them back', async () => {
        const savedHome = process.env.DSH_HOME;
        try {
            process.env.DSH_HOME = path.join(tmp, 'persist-home');
            delete process.env.DSH_PROFILE_DIR;
            delete process.env.DSH_PROFILE;
            const first = createConfigState({}, process.env);
            const set = first.set('maxDepth', 9);
            assert.equal(set.ok, true);
            assert.equal(set.source, 'persisted');
            const file = path.join(tmp, 'persist-home', 'security-officer', 'config.json');
            assert.ok(fs.existsSync(file));
            assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).maxDepth, 9);
            const second = createConfigState({}, process.env);
            assert.equal(second.config.maxDepth, 9);
            assert.equal(second.sources.maxDepth, 'persisted');
            const fields = describeFields(second);
            assert.equal(fields.find((field) => field.key === 'maxDepth').value, 9);
            assert.equal(fields.find((field) => field.key === 'maxDepth').source, 'persisted');
            assert.ok(Array.isArray(fields));
        } finally {
            if (savedHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = savedHome;
        }
    });

    await test('client renders redacted privacy signals and issues from the new overview shape', () => {
        const code = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client.js'), 'utf8');
        const rawSecret = SK_SECRET;
        const body = {
            ok: true,
            schema: 'dsh-security-officer/overview@1',
            capturedAt: '2026-01-02T03:04:05.000Z',
            checks: {
                ok: true,
                capabilities: { summary: { plugins: 0, scannedFiles: 0, categories: {} }, findings: [] },
                host: { ok: true, summary: { bundles: 0, enabled: 0, missing: 0, errors: 0 }, errors: [] },
                integrations: [], inventory: [], runtime: null, risk: null, decisions: [], anomalies: [],
                privacy: { schema: 'dsh-security-officer/privacy@1', capturedAt: '2026-01-02T03:04:05.000Z', signals: [{ schema: 'dsh-security-officer/privacy-signal@1', packageName: 'local-x', version: '1.0.0', enabled: true, findings: [{ file: 'index.js', line: 1, column: 10, type: 'api-key', label: 'API secret key', snippet: "const key = '" + rawSecret + "';" }] }], testUnverifiedSignals: [{ schema: 'dsh-security-officer/privacy-signal@1', packageName: 'local-review', version: '1.0.0', enabled: true, findings: [{ file: 'test/real.js', line: 1, column: 10, type: 'api-key', label: 'API secret key', snippet: "const key = '" + rawSecret + "';" }] }], testSignals: [{ schema: 'dsh-security-officer/privacy-signal@1', packageName: 'local-test', version: '1.0.0', enabled: true, findings: [{ file: 'test/x.js', line: 1, column: 10, type: 'api-key', label: 'API secret key', snippet: "const key = '" + rawSecret + "'; // privacy-test" }] }] },
                issues: [{ schema: 'dsh-officer-kit/diagnostic-issue@1', issueId: 'x', code: 'E_PRIVACY_SECRET_FOUND', severity: 'warn', redacted: true, user: { title: { zh: '隐私发现', en: 'Privacy finding' }, summary: { zh: '发现疑似密钥', en: 'secret-like value found' }, nextSteps: [] }, developer: {}, llm: {} }],
            },
            issues: [{ schema: 'dsh-officer-kit/diagnostic-issue@1', issueId: 'x', code: 'E_PRIVACY_SECRET_FOUND', severity: 'warn', redacted: true, user: { title: { zh: '隐私发现', en: 'Privacy finding' }, summary: { zh: '发现疑似密钥', en: 'secret-like value found' }, nextSteps: [] }, developer: {}, llm: {} }],
            actions: [
                { schema: 'dsh-officer-kit/action-descriptor@1', id: 'scan', availability: 'ready', tone: 'default', rpc: '/security-officer/api/action', label: { zh: '扫描更新', en: 'Scan updates' }, description: { zh: '扫描更新', en: 'Scan updates' } },
                { schema: 'dsh-officer-kit/action-descriptor@1', id: 'check', availability: 'disabled', tone: 'default', rpc: '/security-officer/api/action', label: { zh: '本地检查', en: 'Run checks' }, description: { zh: '检查', en: 'Run checks' }, disabledIssue: { schema: 'dsh-officer-kit/diagnostic-issue@1', code: 'E_TEST_DISABLED', severity: 'warn', redacted: true, user: { title: { zh: '不可用', en: 'Unavailable' }, summary: { zh: '已停用', en: 'Disabled by test' }, nextSteps: [] }, developer: {}, llm: {} } },
            ],
            lastUpdate: null,
            versionScan: { pending: false, checkedAt: null, ttlSeconds: 60, hasScan: false },
        };
        const storage = new Map([['dinwlooc.security-officer.overview.v2', JSON.stringify(body)]]);
        const localStorage = { getItem: (key) => (storage.has(key) ? storage.get(key) : null), setItem: (key, value) => { storage.set(key, String(value)); } };
        let loaded = null;
        const sandbox = { window: { __ModuleLoader__: { load(config) { loaded = config; } } }, localStorage };
        vm.runInNewContext(code, sandbox);
        const reactStub = {
            Component: class Component { constructor(props) { this.props = props; } setState() {} },
            createElement: (type, props, ...children) => {
                const fullProps = { ...(props || {}), children };
                if (typeof type === 'function') {
                    if (type.prototype && type.prototype.isReactComponent) { const instance = new type(fullProps); instance.props = fullProps; return instance.render(); }
                    return type(fullProps);
                }
                return [type, props, ...children];
            },
            useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
            useEffect: () => {},
            useCallback: (fn) => fn,
        };
        reactStub.Component.prototype.isReactComponent = {};
        const client = loaded.factory((name) => { if (name === 'react') return reactStub; throw new Error('unexpected require ' + name); });
        const slotCalls = [];
        client.apply({ effect(fn) { fn(); }, locale: { register() {}, bind() { return (key) => key; } }, slots: { inject(namespace, fn) { fn(); }, register(meta, component) { slotCalls.push({ meta, component }); } } });
        const tree = slotCalls.find((call) => call.meta.name === 'main').component({ t: (key) => key });
        const serialized = JSON.stringify(tree);
        assert.ok(serialized.includes('privacy.title'));
        assert.ok(serialized.includes('privacy.sub'));
        assert.ok(serialized.includes('privacyTest.title'));
        assert.ok(serialized.includes('privacyTest.badge'));
        assert.ok(serialized.includes('privacy-test-signal:local-test'));
        assert.ok(serialized.includes('privacyReview.title'));
        assert.ok(serialized.includes('privacyReview.badge'));
        assert.ok(serialized.includes('privacy-review-signal:local-review'));
        assert.ok(serialized.includes('issues.title'));
        assert.ok(serialized.includes('issues.item'));
        assert.ok(serialized.includes('os-collapsible'));
        assert.ok(serialized.includes('os-card-toggle'));
        assert.ok(serialized.includes('"aria-expanded":true'));
        assert.ok(serialized.includes('Scan updates'));
        assert.ok(serialized.includes('Disabled by test'));
        assert.ok(serialized.includes('"data-action-id":"scan"'));
        assert.ok(serialized.includes('"disabled":true'));
        assert.ok(serialized.includes('local-x'));
        assert.ok(serialized.includes('[REDACTED]'));
        assert.equal(serialized.includes(rawSecret), false);
    });

    await test('client decisions keep provider-scoped state, distinct keys and guarded routes', async () => {
        const code = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client.js'), 'utf8');
        const body = {
            ok: true,
            schema: 'dsh-security-officer/overview@1',
            capturedAt: '2026-01-02T03:04:05.000Z',
            checks: {
                ok: true,
                capabilities: { summary: { plugins: 0, scannedFiles: 0, categories: {} }, findings: [] },
                host: { ok: true, summary: { bundles: 0, enabled: 0, missing: 0, errors: 0 }, errors: [] },
                integrations: [
                    { name: 'provider-a', installed: true, enabled: true, version: '1.0.0', compatibility: 'compatible', mode: 'matrix', adapter: { capability: 'trust', collector: 'trust', surface: 'service+routes', rpc: [], actions: [{ id: 'review', route: 'https://evil.example/review', primary: true }] }, data: { available: true, plugins: [] } },
                    { name: 'provider-b', installed: true, enabled: false, version: '1.0.0', compatibility: 'disabled', mode: 'matrix', adapter: { capability: 'trust', collector: 'trust', surface: 'service+routes', rpc: [], actions: [{ id: 'review', route: '//evil.example/review' }] }, data: { available: true, plugins: [] } },
                    { name: 'provider-c', installed: true, enabled: true, version: '1.0.0', compatibility: 'mismatch', mode: 'matrix', adapter: { capability: 'airlock', collector: 'airlock', surface: 'service', rpc: [], actions: [{ id: 'rescan', rpc: 'airlock.scanInstalled' }] }, data: { available: true, reports: [] } },
                    { name: 'provider-d', installed: true, enabled: true, version: '1.0.0', compatibility: 'compatible', mode: 'matrix', adapter: { capability: 'trust', collector: 'trust', surface: 'service+routes', rpc: [], actions: [{ id: 'enable', route: '/provider-d/enable' }] }, data: { available: true, plugins: [] } },
                ],
                inventory: [], runtime: null, risk: null,
                decisions: [
                    { packageName: 'same-pkg', version: '1.0.0', provider: 'provider-a', actions: [{ id: 'review', route: 'https://evil.example/review', primary: true }] },
                    { packageName: 'same-pkg', version: '2.0.0', provider: 'provider-b', actions: [{ id: 'review', route: '//evil.example/review' }] },
                    { packageName: 'unknown-pkg', version: '1.0.0', provider: 'provider-z', actions: [{ id: 'review', route: '/provider-z/review' }] },
                    { packageName: 'req-pkg', version: '1.0.0', provider: 'provider-d', actions: [{ id: 'enable', route: '/provider-d/enable' }] },
                ],
                anomalies: [],
                privacy: { signals: [], testUnverifiedSignals: [], testSignals: [] },
                issues: [],
            },
            actions: [], lastUpdate: null, versionScan: { pending: false, checkedAt: null, ttlSeconds: 60, hasScan: false },
        };
        const storage = new Map([['dinwlooc.security-officer.overview.v2', JSON.stringify(body)]]);
        const localStorage = { getItem: (key) => (storage.has(key) ? storage.get(key) : null), setItem: (key, value) => { storage.set(key, String(value)); } };
        const fetches = [];
        const sandbox = {
            window: { __ModuleLoader__: { load(config) { sandbox.loaded = config; } } },
            localStorage,
            fetch: async (url, options) => {
                fetches.push({ url, options });
                if (url === '/provider-d/enable') return { ok: false, status: 500, json: async () => ({ error: 'denied by test' }) };
                return { ok: true, status: 200, json: async () => ({ ok: true }) };
            },
        };
        vm.runInNewContext(code, sandbox);
        const hookStates = [];
        let cursor = 0;
        const reactStub = {
            Component: class Component { constructor(props) { this.props = props; } setState() {} },
            createElement: (type, props, ...children) => {
                const fullProps = { ...(props || {}), children };
                if (typeof type === 'function') {
                    if (type.prototype && type.prototype.isReactComponent) { const instance = new type(fullProps); instance.props = fullProps; return instance.render(); }
                    return type(fullProps);
                }
                return [type, props, ...children];
            },
            useState: (initial) => {
                const index = cursor++;
                if (!(index in hookStates)) hookStates[index] = typeof initial === 'function' ? initial() : initial;
                return [hookStates[index], (next) => { hookStates[index] = typeof next === 'function' ? next(hookStates[index]) : next; }];
            },
            useEffect: () => {},
            useCallback: (fn) => fn,
        };
        reactStub.Component.prototype.isReactComponent = {};
        const client = sandbox.loaded.factory((name) => { if (name === 'react') return reactStub; throw new Error('unexpected require ' + name); });
        const slotCalls = [];
        client.apply({ effect(fn) { fn(); }, locale: { register() {}, bind() { return (key) => key; } }, slots: { inject(namespace, fn) { fn(); }, register(meta, component) { slotCalls.push({ meta, component }); } } });
        const main = slotCalls.find((call) => call.meta.name === 'main').component;
        const t = (key) => key === 'decisions.fallback' ? 'decisions.fallback {provider} {state}' : key === 'decisions.actionFailed' ? 'decisions.actionFailed {name}: {message}' : key;
        const render = () => { cursor = 0; return main({ t }); };
        const walk = (node, visit) => {
            if (!Array.isArray(node)) return;
            visit(node);
            for (const child of node) if (Array.isArray(child)) walk(child, visit);
        };
        const buttonsIn = (tree) => {
            const out = [];
            walk(tree, (node) => { if (node[0] === 'button' && node[1] && typeof node[1] === 'object') out.push(node); });
            return out;
        };
        const elementWithKey = (tree, key) => {
            let found = null;
            walk(tree, (node) => { if (!found && node[1] && typeof node[1] === 'object' && node[1].key === key) found = node; });
            return found;
        };
        const elementWithClass = (tree, className) => {
            let found = null;
            walk(tree, (node) => { if (!found && node[1] && typeof node[1] === 'object' && node[1].className === className) found = node; });
            return found;
        };
        const tree = render();
        const serialized = JSON.stringify(tree);
        const keys = [];
        walk(tree, (node) => { if (node[1] && typeof node[1] === 'object' && typeof node[1].key === 'string') keys.push(node[1].key); });
        assert.ok(keys.includes('provider-a:same-pkg'));
        assert.ok(keys.includes('provider-b:same-pkg'));
        assert.notEqual(keys.indexOf('provider-a:same-pkg'), keys.indexOf('provider-b:same-pkg'));
        const fallbackNode = elementWithClass(tree, 'so-fallback-list');
        assert.ok(fallbackNode);
        const fallbackText = JSON.stringify(fallbackNode);
        assert.ok(fallbackText.includes('provider-b'));
        assert.ok(fallbackText.includes('decisions.airlockState.disabled'));
        assert.ok(fallbackText.includes('provider-c'));
        assert.ok(fallbackText.includes('decisions.airlockState.mismatch'));
        assert.equal(fallbackText.includes('provider-a'), false);
        assert.equal(fallbackText.includes('provider-d'), false);
        const buttonsByLabel = (label) => buttonsIn(tree).filter((button) => JSON.stringify(button.slice(2)).includes(label));
        const providerAButton = buttonsByLabel('decisions.review').find((button) => button[1].disabled === false);
        assert.ok(providerAButton);
        const providerBButton = buttonsIn(elementWithKey(tree, 'provider-b:same-pkg')).find((button) => button[0] === 'button');
        assert.equal(providerBButton[1].disabled, true);
        const unknownButton = buttonsIn(elementWithKey(tree, 'provider-z:unknown-pkg')).find((button) => button[0] === 'button');
        assert.equal(unknownButton[1].disabled, true);
        await providerAButton[1].onClick();
        assert.equal(fetches.length, 0);
        const failedTree = render();
        const failedText = JSON.stringify(failedTree);
        assert.ok(failedText.includes('decisions.actionFailed'));
        assert.ok(failedText.includes('Invalid action route'));
        const enableButton = buttonsByLabel('decisions.enable').find((button) => button[1].disabled === false);
        assert.ok(enableButton);
        await enableButton[1].onClick();
        assert.equal(fetches.length, 1);
        assert.equal(fetches[0].url, '/provider-d/enable');
        assert.equal(fetches[0].options.method, 'POST');
        assert.equal(JSON.parse(fetches[0].options.body).name, 'req-pkg');
        const requestFailedText = JSON.stringify(render());
        assert.ok(requestFailedText.includes('decisions.actionFailed'));
        assert.ok(requestFailedText.includes('denied by test'));
    });


    await test('plugin changelog section and route expose the package changelog separately', async () => {
        const manager = { async listBundles() { return []; }, async listVersions() { return { status: 'refused' }; } };
        const state = createConfigState({ profile: 'testp', watchedPlugins: [], updateCheckTtlSeconds: 0, patchesEnabled: false }, { DSH_HOME: home });
        const actions = createDashboardActions({ state, getPluginManager: () => manager, env: { DSH_HOME: home, DSH_PROFILE: 'testp' }, scanState: { scan: null, checkedAt: 0 } });
        const registrations = [];
        mountRoutes({ register(entry) { registrations.push(entry); return () => {}; } }, actions);
        const route = registrations.find((entry) => entry.path === '/security-officer/api/changelog');
        assert.ok(route);
        const makeResponse = () => ({ statusCode: 0, headers: {}, body: '', writeHead(status, headers) { this.statusCode = status; this.headers = headers || {}; }, end(body) { this.body = body || ''; } });
        const res = makeResponse();
        await route.handler({ method: 'GET' }, res);
        assert.equal(res.statusCode, 200);
        const body = JSON.parse(res.body);
        assert.equal(body.ok, true);
        assert.equal(body.section.schema, 'dsh-officer-kit/officer.changelog@1');
        assert.ok(body.section.data.entries.some((entry) => entry.version === OFFICER_VERSION));
        assert.equal(body.section.issues.some((issue) => issue.code === 'E_CHANGELOG_MISSING'), false);
        const model = await actions.readModel();
        assert.ok(model.sections['officer.changelog']);
        assert.equal(model.sections['officer.changelog'].schema, 'dsh-officer-kit/officer.changelog@1');
        assert.ok(model.sections['officer.patches']);
        assert.equal(model.sections['officer.patches'].schema, 'dsh-officer-kit/officer.patches@1');
        const post = makeResponse();
        await route.handler({ method: 'POST' }, post);
        assert.equal(post.statusCode, 405);
        const missing = readOfficerChangelogFile(path.join(tmp, 'no-such-changelog.json'), { pluginName: 'demo', currentVersion: '1.0.0', now: new Date('2026-01-01T00:00:00.000Z') });
        assert.equal(missing.section.status, 'unavailable');
        assert.ok(missing.issues.some((issue) => issue.code === 'E_CHANGELOG_MISSING'));
    });

    await test('trust adapter is experimental and adapter summaries carry maturity and origin', async () => {
        assert.equal(INTEGRATION_ADAPTERS['@toryn899/dsh-plugin-trust'].maturity, 'experimental');
        assert.equal(INTEGRATION_ADAPTERS['dsh-score'].maturity, undefined);
        const normalized = normalizeAdapterDescriptor({ capability: 'patch', maturity: 'experimental', origin: 'patch', display: { capabilityLabel: { zh: '能力', en: 'Capability' } } });
        assert.equal(normalized.maturity, 'experimental');
        assert.equal(normalized.origin, 'patch');
        assert.equal(normalized.display.capabilityLabel.en, 'Capability');
        const isoHome = path.join(tmp, 'maturity-home');
        const manager = { async listBundles() { return [{ name: '@toryn899/dsh-plugin-trust', version: '0.9.2', enabled: true, installed: true, availability: 'profile', rows: [] }]; }, async listVersions() { return { status: 'refused' }; } };
        const checks = await unifiedChecks({ pluginManager: manager, config: { ...DEFAULTS, profile: 'testp', watchedPlugins: ['@toryn899/dsh-plugin-trust'], patchesEnabled: false }, env: { DSH_HOME: isoHome, DSH_PROFILE: 'testp' } });
        const item = checks.integrations.find((entry) => entry.name === '@toryn899/dsh-plugin-trust');
        assert.ok(item && item.adapter);
        assert.equal(item.adapter.maturity, 'experimental');
        assert.equal(item.adapter.origin, 'builtin');
        assert.ok(item.adapter.maturityNote);
    });

    await test('declarative patches validate, save, enable, quarantine bad files and gate actions', async () => {
        const patchHome = path.join(tmp, 'patch-home');
        const sourceDir = path.join(patchHome, 'security-officer-demo');
        write(path.join(sourceDir, 'report.json'), JSON.stringify({ score: 42, healthy: false, name: 'Demo' }));
        const patchDef = {
            schema: 'dsh-officer-kit/patch@1',
            id: 'demo-patch',
            officer: 'security-officer',
            targetPlugin: 'demo-tool',
            version: '1.0.0',
            display: { capabilityLabel: { zh: '演示能力', en: 'Demo capability' }, role: { zh: '演示角色', en: 'Demo role' }, linkage: { zh: '演示联动', en: 'Demo linkage' } },
            source: { kind: 'json-file', root: 'dsh-home', relativePath: 'security-officer-demo/report.json', maxBytes: 4096 },
            projection: { metrics: [{ label: { zh: '分数', en: 'Score' }, path: 'score', tone: 'warn' }], summaryTemplate: { zh: '分数 {score}', en: 'Score {score}' } },
            signals: [{ whenPath: 'score', op: '<', value: 50, severity: 'warn', code: 'E_DEMO_LOW', message: { zh: '分数偏低 {value}', en: 'Low score {value}' } }],
            actions: [
                { id: 'open-report', transport: 'manual-command', label: { zh: '查看报告', en: 'Show report' }, command: 'cat report.json' },
                { id: 'docs', transport: 'external-link', label: { zh: '文档', en: 'Docs' }, url: 'https://example.com/docs' },
            ],
        };
        const savedHome = process.env.DSH_HOME;
        const savedProfile = process.env.DSH_PROFILE;
        const savedDir = process.env.DSH_PROFILE_DIR;
        process.env.DSH_HOME = patchHome;
        delete process.env.DSH_PROFILE;
        delete process.env.DSH_PROFILE_DIR;
        try {
            assert.equal(DEFAULTS.patchesEnabled, true);
            const defaultState = createConfigState({}, { DSH_HOME: patchHome });
            assert.equal(defaultState.config.patchesEnabled, true);
            assert.equal(defaultState.set('patchesEnabled', 'yes').ok, false);
            const registered = [];
            apply({ tools: { register(definition) { registered.push(definition); return () => {}; } }, effect(fn) { fn(); } }, {});
            const patchTool = registered.find((tool) => tool.name === MESSAGES.patchToolName);
            assert.ok(patchTool);
            const validated = await patchTool.execute({ action: 'validate', patch: patchDef });
            assert.equal(validated.ok, true);
            assert.equal(validated.enabled, false);
            assert.ok(Array.isArray(validated.issues));
            assert.match(validated.sha256, /^[0-9a-f]{64}$/);
            const escaped = await patchTool.execute({ action: 'validate', patch: { ...patchDef, id: 'escape-patch', source: { kind: 'json-file', root: 'dsh-home', relativePath: '../outside.json' } } });
            assert.equal(escaped.ok, false);
            assert.ok(escaped.issues.some((issue) => issue.code === 'E_PATCH_SOURCE_PATH'));
            const overrideBuiltin = await patchTool.execute({ action: 'save', patch: { ...patchDef, id: 'override-score', targetPlugin: 'dsh-score' } });
            assert.equal(overrideBuiltin.ok, false);
            assert.ok(overrideBuiltin.issues.some((issue) => issue.code === 'E_PATCH_OVERRIDE_BUILTIN'));
            const invalidAction = await patchTool.execute({ action: 'nope' });
            assert.equal(invalidAction.ok, false);
            assert.ok(invalidAction.issues.length > 0);
            const saved = await patchTool.execute({ action: 'save', patch: patchDef });
            assert.equal(saved.ok, true);
            assert.equal(saved.enabled, false);
            assert.equal(saved.sha256, validated.sha256);
            const patchDef2 = { ...patchDef, version: '1.0.1' };
            const saved2 = await patchTool.execute({ action: 'save', patch: patchDef2 });
            assert.equal(saved2.ok, true);
            assert.equal(saved2.enabled, false);
            const listed = await patchTool.execute({ action: 'list' });
            assert.equal(listed.ok, true);
            assert.equal(listed.enabled, true);
            const disabledRecord = listed.patches.find((entry) => entry.id === 'demo-patch');
            assert.equal(disabledRecord.status, 'disabled');
            assert.equal(disabledRecord.sha256, saved2.sha256);
            write(path.join(patchHome, 'security-officer', 'patches', 'bad-patch.patch.json'), '{ not json');
            const badList = await patchTool.execute({ action: 'list' });
            assert.ok(badList.patches.some((entry) => entry.id === 'bad-patch' && entry.status === 'quarantined'));
            assert.ok((badList.issues || []).some((issue) => issue.code === 'E_PATCH_FILE'));
            const wrong = await patchTool.execute({ action: 'enable', id: 'demo-patch', sha256: '0'.repeat(64) });
            assert.equal(wrong.ok, false);
            assert.ok(wrong.issues.some((issue) => issue.code === 'E_PATCH_SHA_MISMATCH'));
            const enabled = await patchTool.execute({ action: 'enable', id: 'demo-patch', sha256: saved2.sha256 });
            assert.equal(enabled.ok, true);
            assert.equal(enabled.enabled, true);
            const offTools = [];
            apply({ tools: { register(definition) { offTools.push(definition); return () => {}; } }, effect(fn) { fn(); } }, { patchesEnabled: false });
            const offPatchTool = offTools.find((tool) => tool.name === MESSAGES.patchToolName);
            const offEnable = await offPatchTool.execute({ action: 'enable', id: 'demo-patch', sha256: saved2.sha256 });
            assert.equal(offEnable.ok, false);
            assert.ok(offEnable.issues.some((issue) => issue.code === 'E_PATCH_DISABLED'));
            const manager = { async listBundles() { return [{ name: 'demo-tool', version: '1.0.0', enabled: true, installed: true, availability: 'profile', rows: [] }]; }, async listVersions() { return { status: 'refused' }; } };
            const stateOn = createConfigState({ profile: 'testp', watchedPlugins: [], patchesEnabled: true }, { DSH_HOME: patchHome });
            const routeActions = createDashboardActions({ state: stateOn, getPluginManager: () => manager, env: { DSH_HOME: patchHome, DSH_PROFILE: 'testp' }, scanState: { scan: null, checkedAt: 0 } });
            const registrations = [];
            mountRoutes({ register(entry) { registrations.push(entry); return () => {}; } }, routeActions);
            const actionRoute = registrations.find((entry) => entry.path === '/security-officer/api/action');
            const makeResponse = () => ({ statusCode: 0, headers: {}, body: '', writeHead(status, headers) { this.statusCode = status; this.headers = headers || {}; }, end(body) { this.body = body || ''; } });
            const callAction = async (payload, headers) => {
                const request = Readable.from([Buffer.from(JSON.stringify(payload))]);
                request.method = 'POST';
                request.headers = headers || { origin: 'http://127.0.0.1:4321', host: '127.0.0.1:4321' };
                const response = makeResponse();
                await actionRoute.handler(request, response);
                return { response, body: response.body ? JSON.parse(response.body) : null };
            };
            const cross = await callAction({ actionId: 'patch-disable', params: { id: 'demo-patch' } }, { origin: 'http://evil.example', host: '127.0.0.1:4321' });
            assert.equal(cross.response.statusCode, 403);
            const routeDisable = await callAction({ actionId: 'patch-disable', params: { id: 'demo-patch' } });
            assert.equal(routeDisable.response.statusCode, 200);
            assert.equal(routeDisable.body.schema, 'dsh-officer-kit/action-result@1');
            assert.equal(routeDisable.body.ok, true);
            assert.equal(routeDisable.body.refresh, true);
            assert.ok(Array.isArray(routeDisable.body.issues));
            const routeEnable = await callAction({ actionId: 'patch-enable', params: { id: 'demo-patch', sha256: saved2.sha256 } });
            assert.equal(routeEnable.body.ok, true);
            const stateOff = createConfigState({ profile: 'testp', watchedPlugins: [], patchesEnabled: false }, { DSH_HOME: patchHome });
            const offActions = createDashboardActions({ state: stateOff, getPluginManager: () => manager, env: { DSH_HOME: patchHome, DSH_PROFILE: 'testp' }, scanState: { scan: null, checkedAt: 0 } });
            const offRegistrations = [];
            mountRoutes({ register(entry) { offRegistrations.push(entry); return () => {}; } }, offActions);
            const offRoute = offRegistrations.find((entry) => entry.path === '/security-officer/api/action');
            const offRequest = Readable.from([Buffer.from(JSON.stringify({ actionId: 'patch-enable', params: { id: 'demo-patch', sha256: saved2.sha256 } }))]);
            offRequest.method = 'POST';
            offRequest.headers = { origin: 'http://127.0.0.1:4321', host: '127.0.0.1:4321' };
            const offResponse = makeResponse();
            await offRoute.handler(offRequest, offResponse);
            const offBody = JSON.parse(offResponse.body);
            assert.equal(offBody.ok, false);
            assert.ok(offBody.issues.some((issue) => issue.code === 'E_PATCH_DISABLED'));
            const disabled = await patchTool.execute({ action: 'disable', id: 'demo-patch' });
            assert.equal(disabled.ok, true);
            assert.equal(disabled.enabled, false);
            const rolledBack = await patchTool.execute({ action: 'rollback', id: 'demo-patch' });
            assert.equal(rolledBack.ok, true);
            assert.equal(rolledBack.enabled, false);
            const afterRollback = await patchTool.execute({ action: 'list' });
            assert.equal(afterRollback.patches.find((entry) => entry.id === 'demo-patch').version, '1.0.0');
        } finally {
            if (savedHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = savedHome;
            if (savedProfile === undefined) delete process.env.DSH_PROFILE; else process.env.DSH_PROFILE = savedProfile;
            if (savedDir === undefined) delete process.env.DSH_PROFILE_DIR; else process.env.DSH_PROFILE_DIR = savedDir;
        }
    });

    await test('enabled declarative patch collects metrics, signals and a patch integration adapter', async () => {
        const patchHome = path.join(tmp, 'patch-home-collect');
        const sourceDir = path.join(patchHome, 'security-officer-demo');
        write(path.join(sourceDir, 'report.json'), JSON.stringify({ score: 42, healthy: false, name: 'Demo' }));
        const patchDef = {
            schema: 'dsh-officer-kit/patch@1',
            id: 'demo-patch',
            officer: 'security-officer',
            targetPlugin: 'demo-tool',
            version: '1.0.0',
            display: { capabilityLabel: { zh: '演示能力', en: 'Demo capability' }, role: { zh: '演示角色', en: 'Demo role' }, linkage: { zh: '演示联动', en: 'Demo linkage' } },
            source: { kind: 'json-file', root: 'dsh-home', relativePath: 'security-officer-demo/report.json', maxBytes: 4096 },
            projection: { metrics: [{ label: { zh: '分数', en: 'Score' }, path: 'score', tone: 'warn' }], summaryTemplate: { zh: '分数 {score}', en: 'Score {score}' } },
            signals: [{ whenPath: 'score', op: '<', value: 50, severity: 'warn', code: 'E_DEMO_LOW', message: { zh: '分数偏低 {value}', en: 'Low score {value}' } }],
            actions: [
                { id: 'open-report', transport: 'manual-command', label: { zh: '查看报告', en: 'Show report' }, command: 'cat report.json' },
                { id: 'docs', transport: 'external-link', label: { zh: '文档', en: 'Docs' }, url: 'https://example.com/docs' },
            ],
        };
        const env = { DSH_HOME: patchHome, DSH_PROFILE: 'testp' };
        const saved = saveOfficerPatch({ officerId: 'security-officer', dirName: 'security-officer', env, input: patchDef, existingAdapters: Object.keys(INTEGRATION_ADAPTERS), enabledBy: 'llm' });
        assert.equal(saved.ok, true);
        const enabled = enableOfficerPatch({ officerId: 'security-officer', existingAdapters: Object.keys(INTEGRATION_ADAPTERS), dirName: 'security-officer', env, id: 'demo-patch', sha256: saved.sha256, enabledBy: 'llm', patchesEnabled: true });
        assert.equal(enabled.ok, true);
        const manager = { async listBundles() { return [{ name: 'demo-tool', version: '1.0.0', enabled: true, installed: true, availability: 'profile', rows: [] }]; }, async listVersions() { return { status: 'refused' }; } };
        const checks = await unifiedChecks({ pluginManager: manager, config: { ...DEFAULTS, profile: 'testp', watchedPlugins: [], patchesEnabled: true }, env, now: new Date('2026-01-02T03:04:05.000Z') });
        assert.equal(checks.patches.enabled, true);
        const record = checks.patches.patches.find((entry) => entry.id === 'demo-patch');
        assert.ok(record);
        assert.equal(record.status, 'enabled');
        assert.equal(record.canRollback, false);
        assert.ok(record.metrics.some((metric) => String(metric.value) === '42'));
        assert.ok(JSON.stringify(record.summary).includes('42'));
        assert.equal(record.actions.length, 2);
        assert.ok(record.controls.some((control) => control.id === 'patch-disable'));
        const patchItem = checks.integrations.find((entry) => entry.name === 'demo-tool');
        assert.ok(patchItem);
        assert.equal(patchItem.adapter.origin, 'patch');
        assert.equal(patchItem.adapter.maturity, 'experimental');
        assert.equal(patchItem.adapter.patchId, 'demo-patch');
        assert.equal(patchItem.adapter.display.capabilityLabel.en, 'Demo capability');
        assert.equal(patchItem.compatibility, 'compatible');
        assert.equal(patchItem.data.status, 'enabled');
        assert.equal(patchItem.data.metrics.length, 1);
        assert.equal(patchItem.data.actions.length, 2);
        assert.equal(patchItem.data.source.relativePath, 'security-officer-demo/report.json');
        const signalIssue = checks.issues.find((issue) => issue.code === 'E_DEMO_LOW');
        assert.ok(signalIssue);
        assert.equal(signalIssue.layer, 'patch');
        assert.equal(checks.patchSection.schema, 'dsh-officer-kit/officer.patches@1');
        assert.equal(checks.patchSection.data.patches.find((entry) => entry.id === 'demo-patch').status, 'enabled');
        const offChecks = await unifiedChecks({ pluginManager: manager, config: { ...DEFAULTS, profile: 'testp', watchedPlugins: [], patchesEnabled: false }, env });
        assert.equal(offChecks.patches.enabled, false);
        assert.equal(offChecks.patches.patches.length, 0);
        assert.equal(offChecks.integrations.some((entry) => entry.adapter && entry.adapter.origin === 'patch'), false);
    });

    await test('client renders experimental/patch badges, patch controls and the distinct plugin changelog card', async () => {
        const code = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client.js'), 'utf8');
        assert.ok(code.includes("fetch('/security-officer/api/changelog'"));
        assert.ok(code.includes('officerShell.ChangelogCard'));
        assert.ok(code.includes('defaultOpen: true'));
        assert.ok(code.includes('.so-main > .os-card.is-open{contain:size;align-self:stretch;}'));
        assert.ok(code.includes('.so-main > .os-card.is-open .os-group-body{min-height:0;flex:1;overflow-y:auto;}'));
        assert.ok(code.includes("t('changelog.title')"));
        assert.ok(code.includes("safeCard('patches', t('patches.title'), patchesCard)"));
        assert.ok(code.includes('const [patchesOpen, setPatchesOpen] = react.useState(false);'));
        assert.ok(code.includes("className: 'so-card so-collapsible' + (patchesOpen ? ' is-open' : '')"));
        assert.ok(code.indexOf("safeCard('patches'") > code.indexOf("safeCard('updates'"));
        assert.ok(code.indexOf("safeCard('changelog'") > 0 && code.indexOf("safeCard('changelog'") < code.indexOf("safeCard('release'"));
        assert.ok(code.indexOf("safeCard('changelog'") > code.indexOf("safeCard('pulse'") && code.indexOf("safeCard('changelog'") < code.indexOf("safeCard('runtime'"));
        assert.ok(code.indexOf("safeCard('host'") > code.indexOf("safeCard('runtime'") && code.indexOf("safeCard('host'") < code.indexOf("safeCard('findings'"));
        const body = {
            ok: true,
            schema: 'dsh-security-officer/overview@1',
            capturedAt: '2026-01-02T03:04:05.000Z',
            checks: {
                ok: true,
                capabilities: { summary: { plugins: 0, scannedFiles: 0, categories: {} }, findings: [] },
                host: { ok: true, summary: { bundles: 0, enabled: 0, missing: 0, errors: 0 }, errors: [] },
                integrations: [
                    { name: '@toryn899/dsh-plugin-trust', installed: true, enabled: true, version: '0.9.2', compatibility: 'compatible', mode: 'matrix', adapter: { capability: 'trust', mode: 'matrix', surface: 'service+routes', maturity: 'experimental', origin: 'builtin', maturityNote: { zh: '实验性说明', en: 'Experimental note' } }, data: { available: true, summary: { total: 0 }, audit: { enabled: false } } },
                    { name: 'demo-tool', installed: true, enabled: true, version: '1.0.0', compatibility: 'compatible', mode: 'matrix', patchId: 'demo-patch', adapter: { capability: 'patch', mode: 'matrix', maturity: 'experimental', origin: 'patch', patchId: 'demo-patch', display: { capabilityLabel: { zh: '演示能力', en: 'Demo capability' }, role: { zh: '演示角色', en: 'Demo role' }, linkage: { zh: '演示联动', en: 'Demo linkage' } } }, data: { status: 'enabled', metrics: [{ label: { zh: '分数', en: 'Score' }, value: '42', tone: 'warn' }], summary: { zh: '摘要文本', en: 'Summary text' }, source: { root: 'dsh-home', relativePath: 'security-officer-demo/report.json' }, actions: [{ id: 'open-report', transport: 'manual-command', label: { zh: '查看报告', en: 'Show report' }, command: 'cat report.json' }, { id: 'docs', transport: 'external-link', label: { zh: '文档', en: 'Docs' }, url: 'https://example.com/docs' }] } },
                ],
                inventory: [], runtime: null, risk: null, decisions: [], anomalies: [],
                privacy: { signals: [], testUnverifiedSignals: [], testSignals: [] },
                issues: [],
                patches: {
                    enabled: true,
                    patches: [
                        { id: 'enabled-patch', status: 'enabled', enabled: true, targetPlugin: 'demo-tool', version: '1.0.0', sha256: 'a'.repeat(64), canRollback: true, origin: 'patch', maturity: 'experimental', metrics: [{ label: { zh: '分数', en: 'Score' }, value: '42' }], summary: { zh: '补丁摘要', en: 'Patch summary' }, source: { root: 'dsh-home', relativePath: 'security-officer-demo/report.json' }, actions: [{ id: 'open-report', transport: 'manual-command', label: { zh: '查看报告', en: 'Show report' }, command: 'cat report.json' }], controls: [{ id: 'patch-disable', label: { zh: '停用补丁', en: 'Disable patch' }, params: { id: 'enabled-patch' } }, { id: 'patch-rollback', label: { zh: '回滚补丁', en: 'Rollback patch' }, params: { id: 'enabled-patch' } }] },
                        { id: 'disabled-patch', status: 'disabled', enabled: false, targetPlugin: 'other-tool', sha256: 'b'.repeat(64), canRollback: false, controls: [{ id: 'patch-enable', label: { zh: '启用补丁', en: 'Enable patch' }, params: { id: 'disabled-patch', sha256: 'b'.repeat(64) } }] },
                        { id: 'quarantined-patch', status: 'quarantined', enabled: false, targetPlugin: null, canRollback: true, controls: [{ id: 'patch-rollback', label: { zh: '回滚补丁', en: 'Rollback patch' }, params: { id: 'quarantined-patch' } }] },
                    ],
                    adapters: [], issues: [], audit: [],
                },
            },
            actions: [], lastUpdate: null, versionScan: { pending: false, checkedAt: null, ttlSeconds: 60, hasScan: false },
        };
        const storage = new Map([['dinwlooc.security-officer.overview.v2', JSON.stringify(body)]]);
        const localStorage = { getItem: (key) => (storage.has(key) ? storage.get(key) : null), setItem: (key, value) => { storage.set(key, String(value)); } };
        const fetches = [];
        let actionFails = false;
        const sandbox = {
            window: { __ModuleLoader__: { load(config) { sandbox.loaded = config; } } },
            localStorage,
            fetch: async (url, options) => {
                fetches.push({ url, options });
                if (url === '/security-officer/api/action') {
                    if (actionFails) return { ok: false, status: 200, json: async () => ({ ok: false, schema: 'dsh-officer-kit/action-result@1', actionId: 'patch-enable', issues: [{ user: { summary: { zh: '失败原因', en: 'action failure reason' }, title: { zh: '失败', en: 'failed' } }, developer: {}, llm: {} }] }) };
                    return { ok: true, status: 200, json: async () => ({ ok: true, schema: 'dsh-officer-kit/action-result@1', actionId: 'patch-disable', refresh: true, issues: [] }) };
                }
                if (url === '/security-officer/api/overview') return { ok: true, status: 200, json: async () => body };
                return { ok: true, status: 200, json: async () => ({ ok: true }) };
            },
        };
        vm.runInNewContext(code, sandbox);
        const hookStates = [];
        let cursor = 0;
        const reactStub = {
            Component: class Component { constructor(props) { this.props = props; } setState() {} },
            createElement: (type, props, ...children) => {
                const fullProps = { ...(props || {}), children };
                if (typeof type === 'function') {
                    if (type.prototype && type.prototype.isReactComponent) { const instance = new type(fullProps); instance.props = fullProps; return instance.render(); }
                    return type(fullProps);
                }
                return [type, props, ...children];
            },
            useState: (initial) => {
                const index = cursor++;
                if (!(index in hookStates)) hookStates[index] = typeof initial === 'function' ? initial() : initial;
                return [hookStates[index], (next) => { hookStates[index] = typeof next === 'function' ? next(hookStates[index]) : next; }];
            },
            useEffect: () => {},
            useCallback: (fn) => fn,
        };
        reactStub.Component.prototype.isReactComponent = {};
        const client = sandbox.loaded.factory((name) => { if (name === 'react') return reactStub; throw new Error('unexpected require ' + name); });
        const slotCalls = [];
        client.apply({ effect(fn) { fn(); }, locale: { register() {}, bind() { return (key) => key; } }, slots: { inject(namespace, fn) { fn(); }, register(meta, component) { slotCalls.push({ meta, component }); } } });
        const main = slotCalls.find((call) => call.meta.name === 'main').component;
        const t = (key) => {
            if (key === 'integrations.data.patchSummary') return 'integrations.data.patchSummary {summary}';
            if (key === 'integrations.data.patchMetric') return 'integrations.data.patchMetric {label} {value}';
            if (key === 'integrations.data.patchAction') return 'integrations.data.patchAction {label} {detail}';
            if (key === 'patches.actionOk') return 'patches.actionOk {id}';
            if (key === 'patches.actionFailed') return 'patches.actionFailed {id}: {message}';
            return key;
        };
        const render = () => { cursor = 0; return main({ t }); };
        const walk = (node, visit) => { if (!Array.isArray(node)) return; visit(node); for (const child of node) if (Array.isArray(child)) walk(child, visit); };
        const buttonsIn = (tree) => { const out = []; walk(tree, (node) => { if (node[0] === 'button' && node[1] && typeof node[1] === 'object') out.push(node); }); return out; };
        const tree = render();
        const serialized = JSON.stringify(tree);
        assert.ok(serialized.includes('integrations.maturity.experimental'));
        assert.ok(serialized.includes('integrations.origin.patch'));
        assert.ok(serialized.includes('Demo capability'));
        assert.ok(serialized.includes('Demo role'));
        assert.ok(serialized.includes('Demo linkage'));
        assert.ok(serialized.includes('Summary text'));
        assert.ok(serialized.includes('cat report.json'));
        assert.ok(serialized.includes('https://example.com/docs'));
        assert.ok(serialized.includes('integrations.data.patchLocal'));
        assert.ok(serialized.includes('patches.title'));
        assert.ok(serialized.includes('patches.localBadge'));
        assert.ok(serialized.includes('Patch summary'));
        assert.ok(serialized.includes('changelog.loading'));
        assert.ok(serialized.includes('release.title'));
        const buttons = buttonsIn(tree);
        const disableButton = buttons.find((button) => JSON.stringify(button.slice(2)).includes('Disable patch'));
        assert.ok(disableButton);
        assert.equal(disableButton[1].disabled, false);
        await disableButton[1].onClick();
        const actionCall = fetches.find((entry) => entry.url === '/security-officer/api/action');
        assert.ok(actionCall);
        assert.equal(actionCall.options.method, 'POST');
        assert.deepEqual(JSON.parse(actionCall.options.body), { actionId: 'patch-disable', params: { id: 'enabled-patch' } });
        const okText = JSON.stringify(render());
        assert.ok(okText.includes('patches.actionOk'));
        actionFails = true;
        const enableButton = buttonsIn(okText ? render() : tree).find((button) => JSON.stringify(button.slice(2)).includes('Enable patch'));
        assert.ok(enableButton);
        await enableButton[1].onClick();
        const enableCall = fetches.filter((entry) => entry.url === '/security-officer/api/action').pop();
        assert.deepEqual(JSON.parse(enableCall.options.body), { actionId: 'patch-enable', params: { id: 'disabled-patch', sha256: 'b'.repeat(64) } });
        const failedText = JSON.stringify(render());
        assert.ok(failedText.includes('patches.actionFailed'));
        assert.ok(failedText.includes('action failure reason'));
    });


} finally {
    for (const [key, value] of Object.entries(savedEnv)) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    fs.rmSync(tmp, { recursive: true, force: true });
}

process.stdout.write(`RESULT security-officer: pass=${pass} fail=${fail}\n`);
process.exitCode = fail === 0 ? 0 : 1;
