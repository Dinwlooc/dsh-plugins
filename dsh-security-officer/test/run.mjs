// Fixtures for dsh-security-officer. Anchor: docs/plugin-rulebook.md 4.3 (positive + negative samples,
// bad sample must fail) and rulebook 8.10 (config key changes behaviour, independent disable).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createDashboardActions, mountRoutes, OFFICER_VERSION } from '../routes.js';
import { collectRuntimeHealth, createTransitionTracker } from '../runtime.js';
import { scanUpdates, applyUpdates, unifiedChecks, runSecurityUpdate } from '../update.js';
import { DEFAULTS, createConfigState, describeFields } from '../config.js';
import { apply } from '../index.js';
import { MESSAGES, render } from '../messages.js';
import { integrationCliIssue, anomalyIssue } from '../issues.js';
import { mergeTrustAudit } from '../integrations/trust-merge.js';
import { collectTrust, collectTrustSignals } from '../integrations/trust.js';
import { buildReleaseNotes, compareVersions } from '../release-notes.js';
import { getOfficerPlatformService, readOfficerSection, registerOfficerPlatform, createOfficerReadModel, createSection, collectOfficerPatches, normalizeOfficerPatch, serializeOfficerPatch, hashPatchText, saveOfficerPatch, enableOfficerPatch, disableOfficerPatch, rollbackOfficerPatch, createOfficerPatchesSection, readOfficerChangelogFile, normalizeAdapterDescriptor } from '../lib/officer-kit/index.js';
import { INTEGRATION_ADAPTERS } from '../integrations/descriptors.js';
import { buildFiveDimensionSummary, buildTargetCatalog, describeIntegration, collectIntegrationData } from '../integrations/index.js';
import { aggregateFiveDimensions } from '../integrations/five-dimension.js';
import { collectSentinel } from '../integrations/sentinel.js';
import { createSentinelLink, discoverInstalledPluginDirs, SENTINEL_SERVICE_NAME } from '../sentinel-link.js';
import { buildBackfillPlan, evaluateBackfill } from '../backfill.js';
import { collectUpdateAgents, describeUpdateAgents } from '../update-agents/index.js';
import { evaluateNotices, ackNotice } from '../notices.js';
import { findRecoveryDecisions, recoverUpdate, recordRecovery, readRecoveryRecords } from '../recovery.js';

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

    await test('apply registers config, update and patch tools without security_audit', async () => {
        process.env.DSH_HOME = path.join(tmp, 'tool-home');
        delete process.env.DSH_PROFILE_DIR;
        delete process.env.DSH_PROFILE;
        const registered = [];
        const fakeCtx = {
            tools: { register(definition) { registered.push(definition); return () => {}; } },
            effect(fn) { fn(); },
        };
        apply(fakeCtx, {});
        const names = registered.map((tool) => tool.name).sort();
        assert.deepEqual(names, ['security_officer_config', 'security_officer_patch', 'security_officer_update']);
        assert.equal(names.includes('security_audit'), false);
    });

    await test('overview?panel=open awaits the real sentinel link local check; plain overview does not', async () => {
        const home = path.join(tmp, 'panel-sentinel-home');
        const prof = path.join(home, 'profiles', 'panelp');
        write(path.join(prof, 'package.json'), JSON.stringify({ name: 'panel-profile', dependencies: { 'dsh-local-a': '1.0.0' } }));
        write(path.join(prof, 'node_modules', 'dsh-local-a', 'package.json'), JSON.stringify({ name: 'dsh-local-a', dsh: {} }));
        const calls = [];
        const service = {
            async refresh(options) { calls.push(options); await new Promise((resolve) => setTimeout(resolve, 10)); return { ok: true, scanned: options.paths.length, changed: 1, errors: [], ts: 't' }; },
            describeConfig() { return { keys: [] }; },
            getCache() { return null; },
        };
        const link = createSentinelLink({ serviceProbe: (name) => (name === SENTINEL_SERVICE_NAME ? service : undefined), envProvider: () => ({ DSH_HOME: home, DSH_PROFILE_DIR: prof }), getConfig: () => ({ ...DEFAULTS, sentinelRefreshTtlSeconds: 1800 }) });
        const actions = createDashboardActions({ state: { config: { ...DEFAULTS, sentinelPanelWaitMs: 1000 } }, getPluginManager: () => undefined, envProvider: () => ({ DSH_HOME: home, DSH_PROFILE_DIR: prof }), scanState: { scan: null, checkedAt: 0 }, sentinelLink: link });
        const registrations = [];
        mountRoutes({ register(entry) { registrations.push(entry); return () => {}; } }, actions);
        const observed = [];
        actions.overview = async () => { observed.push(calls.length); return { ok: true }; };
        const route = registrations.find((entry) => entry.path === '/security-officer/api/overview');
        const request = (url) => ({ method: 'GET', url, headers: {} });
        const response = () => ({ statusCode: 0, body: '', writeHead(status) { this.statusCode = status; }, end(body) { this.body = body || ''; } });
        const openRes = response();
        await route.handler(request('/security-officer/api/overview?panel=open'), openRes);
        assert.equal(openRes.statusCode, 200);
        assert.equal(calls.length, 1, 'panel open drove the sentinel local check');
        assert.equal(calls[0].force, true);
        assert.equal(calls[0].paths.length, 1);
        assert.match(calls[0].paths[0], /dsh-local-a$/);
        assert.deepEqual(observed, [1], 'overview is computed after the sentinel check finishes');
        const plainRes = response();
        await route.handler(request('/security-officer/api/overview'), plainRes);
        assert.equal(calls.length, 1, 'plain overview does not trigger another sentinel check');
        let release;
        const slow = { async refresh() { await new Promise((resolve) => { release = resolve; }); return { ok: true }; }, describeConfig() { return { keys: [] }; }, getCache() { return null; } };
        const slowLink = createSentinelLink({ serviceProbe: (name) => (name === SENTINEL_SERVICE_NAME ? slow : undefined), envProvider: () => ({ DSH_HOME: home, DSH_PROFILE_DIR: prof }), getConfig: () => ({ ...DEFAULTS, sentinelRefreshTtlSeconds: 1800 }) });
        const zeroWait = createDashboardActions({ state: { config: { ...DEFAULTS, sentinelPanelWaitMs: 0 } }, getPluginManager: () => undefined, envProvider: () => ({ DSH_HOME: home, DSH_PROFILE_DIR: prof }), scanState: { scan: null, checkedAt: 0 }, sentinelLink: slowLink });
        const settled = await Promise.race([zeroWait.waitForPanelSentinel().then(() => true), new Promise((resolve) => setTimeout(() => resolve(false), 50))]);
        assert.equal(settled, true, 'sentinelPanelWaitMs=0 returns without waiting for a slow sentinel check');
        assert.equal(createConfigState({}, {}).config.sentinelPanelWaitMs, 6000, 'sentinelPanelWaitMs is a registered config key with its default');
        release();
    });

    await test('config list/set rejects removed audit/risk keys and toggles enabled/sentinel keys', async () => {
        process.env.DSH_HOME = path.join(tmp, 'config-home');
        const state = createConfigState({}, process.env);
        const registered = [];
        const fakeCtx = {
            tools: { register(definition) { registered.push(definition); return () => {}; } },
            effect(fn) { fn(); },
        };
        apply(fakeCtx, {});
        const configTool = registered.find((tool) => tool.name === 'security_officer_config');
        const updateTool = registered.find((tool) => tool.name === 'security_officer_update');
        const listed = await configTool.execute({ action: 'list' });
        assert.equal(listed.ok, true);
        const enabledField = listed.keys.find((field) => field.key === 'enabled');
        assert.equal(enabledField.value, true);
        assert.equal(enabledField.source, 'default');
        for (const removedKey of ['maxFiles', 'categories', 'riskWeights']) {
            assert.equal(listed.keys.some((field) => field.key === removedKey), false, removedKey);
            const rejected = await configTool.execute({ action: 'set', key: removedKey, value: removedKey === 'maxFiles' ? 10 : [] });
            assert.equal(rejected.ok, false, removedKey);
        }
        const setIdle = await configTool.execute({ action: 'set', key: 'sentinelRefreshOnIdle', value: false });
        assert.equal(setIdle.ok, true);
        assert.equal(setIdle.source, 'persisted');
        assert.ok(fs.existsSync(path.join(tmp, 'config-home', 'security-officer', 'config.json')));
        const badRange = await configTool.execute({ action: 'set', key: 'updateCheckTtlSeconds', value: 86401 });
        assert.equal(badRange.ok, false);
        const unknown = await configTool.execute({ action: 'set', key: 'nope', value: 1 });
        assert.equal(unknown.ok, false);
        assert.equal(state.config.enabled, true);
        const off = await configTool.execute({ action: 'set', key: 'enabled', value: false });
        assert.equal(off.ok, true);
        const disabled = await updateTool.execute({ action: 'scan' });
        assert.equal(disabled.ok, false);
        assert.equal(disabled.disabled, true);
        assert.equal(disabled.error, MESSAGES.disabled);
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
        const configTool = registered.find((tool) => tool.name === 'security_officer_config');
        const updateTool = registered.find((tool) => tool.name === 'security_officer_update');
        const badAction = await configTool.execute({ action: 'nope' });
        assert.equal(badAction.ok, false);
        const badKey = await configTool.execute({ action: 'get', key: 'nope' });
        assert.equal(badKey.ok, false);
        const badUpdate = await updateTool.execute({ action: 'nope' });
        assert.equal(badUpdate.ok, false);
        assert.equal(badUpdate.error, render(MESSAGES.invalidUpdateAction, { action: 'nope' }));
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
        assert.equal(pre.bundles.find((bundle) => bundle.name === 'upd').latest.version, '1.5.0', 'prerelease candidates follow the host native rule and are never selected');
        assert.deepEqual(scan.bundles.find((bundle) => bundle.name === 'upd').candidates.map((version) => version.version), ['1.5.0', '1.4.0']);
        assert.equal(scan.bundles.find((bundle) => bundle.name === 'upd').omitted, 0);
        assert.deepEqual(scan.bundles.find((bundle) => bundle.name === 'upd').attempts, []);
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

    await test('host update metadata and pinned Git candidates are forwarded completely', async () => {
        const calls = [];
        const manager = {
            async listBundles() {
                return [
                    { name: 'upd-meta', version: '1.0.0', enabled: true, installed: true, availability: 'profile', update: 'registry', source: 'upd-meta@1.0.0' },
                    { name: 'gitpkg2', version: '1.0.0', enabled: true, installed: true, availability: 'profile', update: 'git', source: 'git+https://github.com/acme/gitpkg2.git#old' },
                ];
            },
            async listVersions() {
                return {
                    status: 'listed', installed: '1.0.0', registry: REGISTRY_URL, omitted: 3,
                    attempts: [{ registry: 'https://r1.example', ok: false }],
                    versions: [
                        { version: '1.2.0', publishedAt: '2026-01-02T00:00:00Z', tags: ['latest'], prerelease: false, bundle: true },
                        { version: '1.1.0', publishedAt: '2026-01-01T00:00:00Z', tags: [], prerelease: false, bundle: true },
                    ],
                };
            },
            async updateBundle(name, version, options) {
                calls.push({ name, version, options });
                return { from: '1.0.0', to: version, step: 'install', result: { changed: false, application: 'failed', stage: 'install', target: name, failedAt: 'registry', pendingBuilds: ['esbuild'], error: { code: 'stale-approval', diagnostic: 'approve build scripts' } } };
            },
        };
        const pluginMarket = {
            async listIndexes() { return [{ url: 'https://market.example/index.json' }]; },
            async search(url, query) {
                if (query.text !== 'gitpkg2') return { entries: [] };
                return {
                    entries: [{
                        name: 'gitpkg2',
                        versions: [{
                            version: '1.1.0', update: true, compatibility: { compatible: true },
                            install: { spec: 'git+https://github.com/acme/gitpkg2.git#newsha' },
                            source: { type: 'git', url: 'https://github.com/acme/gitpkg2', commit: 'newsha' },
                            publishTimestamp: 1767225600,
                        }],
                    }],
                };
            },
        };
        const scan = await scanUpdates(manager, { pluginMarket });
        const registryRow = scan.bundles.find((bundle) => bundle.name === 'upd-meta');
        assert.equal(registryRow.omitted, 3);
        assert.deepEqual(registryRow.attempts, [{ registry: 'https://r1.example', ok: false }]);
        assert.deepEqual(registryRow.candidates.map((version) => version.version), ['1.2.0', '1.1.0']);
        assert.equal(registryRow.latest.version, '1.2.0');
        const gitRow = scan.bundles.find((bundle) => bundle.name === 'gitpkg2');
        assert.equal(gitRow.status, 'update-available');
        assert.equal(gitRow.latest.version, '1.1.0');
        assert.equal(gitRow.latest.spec, 'git+https://github.com/acme/gitpkg2.git#newsha');
        assert.equal(gitRow.sourceKind, 'git');
        const applied = await applyUpdates(manager, scan, { selected: ['upd-meta', 'gitpkg2'] });
        assert.equal(applied.ok, true);
        assert.deepEqual(calls[0], { name: 'upd-meta', version: '1.2.0', options: { registry: REGISTRY_URL } });
        assert.deepEqual(calls[1], { name: 'gitpkg2', version: '1.1.0', options: { spec: 'git+https://github.com/acme/gitpkg2.git#newsha' } });
        const failedEntry = applied.updates.find((entry) => entry.name === 'upd-meta');
        assert.equal(failedEntry.failedAt, 'registry');
        assert.deepEqual(failedEntry.pendingBuilds, ['esbuild']);
        assert.deepEqual(failedEntry.approvedBuilds, []);
        assert.equal(failedEntry.error.code, 'stale-approval');
    });

    await test('full update runs scan, host update and unified checks with sentinel capabilities and risk mapping', async () => {
    await test('incompatible-version bundles classify as version blocked and exemption grants the exact pair', async () => {
        const exemptions = {};
        const bundles = [
            { name: 'dsh-score', version: '0.2.42', enabled: true, installed: true, availability: 'profile', rows: [], error: { code: 'incompatible-version', incompatible: [{ name: 'dsh-score', version: '0.2.42', runtimeVersion: '0.4.0-alpha.1', requirements: { 'engines.dsh': '>=0.3.0-rc.4 <0.4.0-0' } }] } },
            { name: 'normal', version: '1.0.0', enabled: true, installed: true, availability: 'profile', rows: [] },
        ];
        const calls = [];
        const manager = {
            async listBundles() { return bundles; },
            listVersionExemptions() { return { exemptions, warnings: [] }; },
            async setVersionExemption(target, runtimeVersion, enabled, risk) {
                calls.push({ target, runtimeVersion, enabled, risk });
                if (target === 'dsh-score@0.2.42' && (runtimeVersion === '0.4.0-alpha.1' || runtimeVersion === '0.5.0-rc.1') && enabled === true && risk === true) {
                    exemptions[target] = [...new Set([...(exemptions[target] || []), runtimeVersion])];
                    delete bundles[0].error;
                    return { changed: true, application: 'applied' };
                }
                return { changed: false, application: 'failed' };
            },
        };
        const toolsProbe = (name) => name === 'tools' ? { get: (tool) => (['score', 'score_report', 'score_badge'].includes(tool) ? { name: tool } : undefined) } : undefined;
        const state = createConfigState({ profile: 'testp', watchedPlugins: ['dsh-score'] }, { DSH_HOME: home });
        const actions = createDashboardActions({ state, getPluginManager: () => manager, env: { DSH_HOME: home, DSH_PROFILE: 'testp' }, serviceProbe: toolsProbe });
        const before = await unifiedChecks({ pluginManager: manager, config: state.config, env: { DSH_HOME: home, DSH_PROFILE: 'testp' }, serviceProbe: toolsProbe });
        assert.equal(before.integrations[0].compatibility, 'incompatible-version');
        assert.equal(before.integrations[0].toolProbe.missingTools.length, 0);
        assert.equal(before.issues.some((issue) => issue.code === 'E_INTEGRATION_MISMATCH'), false);
        assert.equal(before.inventory.find((item) => item.name === 'dsh-score').exempted, false);
        const denied = await actions.exemptInstall({ name: 'normal' });
        assert.equal(denied.ok, false);
        assert.equal(denied.issues[0].code, 'E_EXEMPTION_NOT_APPLICABLE');
        assert.equal(calls.length, 0);
        const granted = await actions.exemptInstall({ name: 'dsh-score' });
        assert.equal(granted.ok, true);
        assert.deepEqual(calls[0], { target: 'dsh-score@0.2.42', runtimeVersion: '0.4.0-alpha.1', enabled: true, risk: true });
        const after = await unifiedChecks({ pluginManager: manager, config: state.config, env: { DSH_HOME: home, DSH_PROFILE: 'testp' }, serviceProbe: toolsProbe });
        assert.equal(after.inventory.find((item) => item.name === 'dsh-score').exempted, true);
        assert.equal(after.inventory.find((item) => item.name === 'dsh-score').error, null);
        // Host runtime updated: the old exact exemption no longer applies, so the badge must clear and re-exemption must work.
        bundles[0].error = { code: 'incompatible-version', incompatible: [{ name: 'dsh-score', version: '0.2.42', runtimeVersion: '0.5.0-rc.1', requirements: { 'engines.dsh': '>=0.5.0-rc.1' } }] };
        const stale = await unifiedChecks({ pluginManager: manager, config: state.config, env: { DSH_HOME: home, DSH_PROFILE: 'testp' }, serviceProbe: toolsProbe });
        const staleItem = stale.inventory.find((item) => item.name === 'dsh-score');
        assert.equal(staleItem.exempted, false, 'stale runtime exemption is not shown as active');
        assert.deepEqual(staleItem.exemptionRuntimes, ['0.4.0-alpha.1'], 'historical exemption runtimes stay visible');
        assert.equal(staleItem.error.code, 'incompatible-version');
        const regranted = await actions.exemptInstall({ name: 'dsh-score' });
        assert.equal(regranted.ok, true, 'stale exemption can be re-granted for the new runtime');
        assert.equal(calls[calls.length - 1].runtimeVersion, '0.5.0-rc.1');
        const fixed = await unifiedChecks({ pluginManager: manager, config: state.config, env: { DSH_HOME: home, DSH_PROFILE: 'testp' }, serviceProbe: toolsProbe });
        assert.equal(fixed.inventory.find((item) => item.name === 'dsh-score').exempted, true);
        assert.equal(fixed.inventory.find((item) => item.name === 'dsh-score').error, null);
        const registrations = [];
        mountRoutes({ register(entry) { registrations.push(entry); return () => {}; } }, actions);
        const actionRoute = registrations.find((entry) => entry.path === '/security-officer/api/action');
        assert.equal(actionRoute.auth, 'required', 'action route requires host authentication');
        assert.ok(registrations.every((entry) => entry.auth === 'required'), 'every officer route requires host authentication');
        const req = Readable.from([Buffer.from(JSON.stringify({ actionId: 'exempt-install', params: { name: 'dsh-score' } }))]);
        req.method = 'POST';
        req.headers = { origin: 'http://127.0.0.1:4321', host: '127.0.0.1:4321' };
        const res = { statusCode: 0, headers: {}, body: '', writeHead(status, headers) { this.statusCode = status; this.headers = headers || {}; }, end(body) { this.body = body || ''; } };
        await actionRoute.handler(req, res);
        assert.equal(res.statusCode, 200);
        assert.equal(JSON.parse(res.body).ok, false);
        assert.equal(JSON.parse(res.body).issues[0].code, 'E_EXEMPTION_NOT_APPLICABLE');
    });

        const manager = fakeManager();
        const sentinelManager = {
            async listBundles() {
                return [
                    ...(await manager.listBundles()),
                    { name: '@dinwlooc/dsh-open-source-sentinel', version: '0.1.0', enabled: true, installed: true, availability: 'profile', source: '@dinwlooc/dsh-open-source-sentinel@0.1.0' },
                ];
            },
            listVersions: manager.listVersions,
            updateBundle: manager.updateBundle,
        };
        const runtimeSample = { schema: 'dsh-security-officer/runtime-health@1', capturedAt: '2026-01-02T03:04:05.000Z', healthy: ['a'], waiting: [], unhealthy: [], stopped: [], summary: { plugins: 1, fibers: 1, healthy: 1, waiting: 0, unhealthy: 0, stopped: 0 } };
        const fakeSentinel = {
            getCache() {
                return {
                    schema: 'dsh-open-source-sentinel/cache@1',
                    ts: '2026-01-02T03:04:05.000Z',
                    paths: ['/plugins/demo'],
                    entries: {
                        '/plugins/demo': {
                            ts: '2026-01-02T03:04:05.000Z',
                            report: {
                                ok: false,
                                root: '/plugins/demo',
                                repositoryType: 'single-plugin',
                                summary: { plugins: 1, ready: 0, errors: 1, warnings: 1, truncated: false },
                                findings: [
                                    { ruleId: 'admission-cors-wildcard', severity: 'warn', message: 'cors wildcard', file: 'routes.js', package: '@test/bad', line: 3, audience: 'user', tone: 'yellow' },
                                    { ruleId: 'release-missing-license', severity: 'error', message: 'missing license', file: 'package.json', package: '@test/bad', audience: 'developer', tone: 'purple' },
                                    { ruleId: 'local-test-string', severity: 'warn', message: 'test substring', file: 'test/sample.js', package: '@test/bad', line: 1, audience: 'developer', tone: 'blue' },
                                ],
                            },
                        },
                    },
                };
            },
        };
        const serviceProbe = (name) => (name === SENTINEL_SERVICE_NAME ? fakeSentinel : undefined);
        const checks = await unifiedChecks({
            pluginManager: sentinelManager,
            config: { ...DEFAULTS, profile: 'testp', watchedPlugins: ['dsh-score', 'dsh-defend', '@dinwlooc/dsh-open-source-sentinel'] },
            env: { DSH_HOME: home, DSH_PROFILE: 'testp' },
            runtimeProvider: () => runtimeSample,
            serviceProbe,
        });
        assert.equal(checks.runtime.summary.healthy, 1);
        assert.equal(checks.ok, true);
        assert.equal(checks.host.summary.bundles, 5);
        assert.equal(checks.integrations.find((item) => item.name === 'dsh-score').installed, true);
        assert.equal(checks.integrations.find((item) => item.name === 'dsh-defend').installed, false);
        assert.equal(checks.inventory.length, 5);
        assert.equal(checks.inventory.find((item) => item.name === 'upd').update, 'registry');
        assert.equal(checks.inventory.find((item) => item.name === 'dsh-score').installed, true);
        assert.equal(checks.inventory.find((item) => item.name === 'dsh-score').sourceKind, 'npm');
        assert.equal(checks.inventory.find((item) => item.name === 'dsh-score').author, 'Score Author');
        assert.equal(checks.inventory.find((item) => item.name === 'linked').sourceKind, 'local');
        assert.ok(checks.capabilities.scannedPlugins.includes('@test/bad'));
        assert.ok(checks.capabilities.findings.some((finding) => finding.name === '@test/bad'));
        const badFinding = checks.capabilities.findings.find((finding) => finding.name === '@test/bad');
        const riskById = Object.fromEntries(badFinding.categories.map((category) => [category.id, category.risk]));
        assert.equal(riskById.admission, 'low');
        assert.equal(riskById.release, 'high');
        const releaseCategory = badFinding.categories.find((category) => category.id === 'release');
        assert.equal(releaseCategory.tone, 'purple');
        assert.equal(releaseCategory.audience, 'developer');
        const admissionCategory = badFinding.categories.find((category) => category.id === 'admission');
        assert.equal(admissionCategory.tone, 'yellow');
        assert.equal(admissionCategory.audience, 'user');
        assert.equal(checks.risk.source, 'open-source-sentinel');
        assert.equal(checks.risk.scope, 'total');
        assert.equal(checks.risk.low.score, 2);
        assert.equal(checks.risk.high.score, 4);
        assert.equal(checks.risk.developerAdvice, 2);
        assert.deepEqual(checks.risk.scopes.external, { low: 1, high: 0, total: 1, lowCategories: 1, highCategories: 0, hostErrors: 0, categories: { admission: 1 } });
        assert.deepEqual(checks.risk.scopes.local, { low: 1, high: 4, total: 5, lowCategories: 1, highCategories: 1, hostErrors: 0, categories: { release: 1, 'local-test': 1 } });
        assert.deepEqual(checks.risk.scopes.total, { low: 2, high: 4, total: 6, lowCategories: 2, highCategories: 1, hostErrors: 0, categories: { admission: 1, release: 1, 'local-test': 1 } });
        const localTestCategory = badFinding.categories.find((category) => category.id === 'local-test');
        assert.ok(localTestCategory);
        assert.equal(localTestCategory.tone, 'blue');
        assert.equal(localTestCategory.audience, 'developer');
        assert.equal(checks.risk.total, 6);
        assert.deepEqual(checks.privacy.signals, []);
        assert.deepEqual(checks.privacy.testUnverifiedSignals, []);
        assert.deepEqual(checks.privacy.testSignals, []);

        const managerWithError = {
            async listBundles() {
                return [
                    { name: '@dinwlooc/dsh-open-source-sentinel', version: '0.1.0', enabled: true, installed: true, availability: 'profile' },
                    { name: 'broken-bundle', version: '0.0.1', enabled: false, installed: false, availability: 'profile', error: { code: 'E_LOAD' } },
                ];
            },
        };
        const errorChecks = await unifiedChecks({
            pluginManager: managerWithError,
            config: { ...DEFAULTS, profile: 'testp', watchedPlugins: ['@dinwlooc/dsh-open-source-sentinel'] },
            env: { DSH_HOME: home, DSH_PROFILE: 'testp' },
            serviceProbe,
        });
        assert.equal(errorChecks.risk.hostErrors, 1);
        assert.equal(errorChecks.risk.low.score, 2);
        assert.equal(errorChecks.risk.high.score, 12);
        assert.equal(errorChecks.risk.total, 14);
        assert.equal(errorChecks.risk.scopes.external.total, 9);
        assert.equal(errorChecks.risk.scopes.local.total, 5);
        assert.equal(errorChecks.risk.scopes.total.total, 14);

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

    await test('security_officer_update handles disabled state, missing host service and invalid actions', async () => {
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

        const disabledTools = [];
        apply({ tools: { register(definition) { disabledTools.push(definition); return () => {}; } }, effect(fn) { fn(); } }, { enabled: false });
        const disabledUpdate = disabledTools.find((tool) => tool.name === 'security_officer_update');
        const disabledRes = await disabledUpdate.execute({ action: 'scan' });
        assert.equal(disabledRes.ok, false);
        assert.equal(disabledRes.disabled, true);
        assert.equal(disabledRes.error, MESSAGES.disabled);

        const manager = fakeManager();
        const withService = [];
        apply({ tools: { register(definition) { withService.push(definition); return () => {}; } }, effect(fn) { fn(); }, get(name) { return name === 'pluginManager' ? manager : undefined; } }, {});
        const updateWithService = withService.find((tool) => tool.name === 'security_officer_update');
        const scanResult = await updateWithService.execute({ action: 'scan' });
        assert.equal(scanResult.ok, true);
        assert.equal(scanResult.scan.bundles.find((bundle) => bundle.name === 'upd').latest.version, '1.5.0');
        const updateAttempt = await updateWithService.execute({ action: 'update' });
        assert.equal(updateAttempt.ok, false);
        assert.equal(updateAttempt.issues[0].code, 'E_TOOL_UPDATE_DISABLED');
        assert.equal(updateAttempt.error, MESSAGES.toolUpdateDisabled);
        const fullAttempt = await updateWithService.execute({ action: 'full' });
        assert.equal(fullAttempt.ok, false);
        assert.equal(fullAttempt.issues[0].code, 'E_TOOL_UPDATE_DISABLED');
        assert.equal(manager.calls.length, 0, 'the model tool never installs updates');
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
        assert.equal(JSON.parse(afterRes.body).lastUpdate.updates.length, 1);
        assert.equal(JSON.parse(afterRes.body).lastUpdate.updates[0].name, 'upd');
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
        assert.equal(slotCalls.length, 4);
        const overlayCall = slotCalls.find((call) => call.meta.name === 'shell.overlay');
        assert.ok(overlayCall, 'notice overlay registers on the host shell.overlay slot');
        assert.equal(overlayCall.meta.id, 'security-officer-notices');
        assert.equal(typeof overlayCall.component, 'function');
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
                    findings: [{ name: 'p', version: '1', dir: '.', categories: [{ id: 'admission', risk: 'low', files: ['a.js'], matches: [{ file: 'a.js', line: 3, column: 1, snippet: 'cors' }] }, { id: 'release', risk: 'high', files: ['package.json'], matches: [{ file: 'package.json', line: null, column: null, snippet: 'missing license' }] }] }],
                },
                host: { ok: true, summary: { bundles: 0, enabled: 0, missing: 0, errors: 1 }, errors: [{ name: 'blocked-plugin', error: { code: 'incompatible-version', incompatible: [{ name: 'blocked-plugin', version: '0.2.42', runtimeVersion: '0.4.0-alpha.1', requirements: {} }] } }] },
                integrations: [{ name: 'dsh-plugin-airlock', installed: true, enabled: true, version: '0.2.1', compatibility: 'compatible', mode: 'matrix', adapter: { capability: 'airlock', collector: 'airlock', surface: 'service+slots', rpc: ['scanInstalled', 'trust'], actions: [{ id: 'rescan', rpc: 'airlock.scanInstalled' }, { id: 'trust', rpc: 'airlock.trust', primary: true }] }, data: { available: true, reports: [{ packageName: 'demo-plugin', version: '1.0.0', score: 91, level: 'pass', checkedAt: '2026-01-02T03:00:00Z', reasons: [] }] } }, { name: 'dsh-dashcam', installed: true, enabled: true, version: '2.2.0', compatibility: 'compatible', mode: 'suggested', adapter: { capability: 'ledger', surface: 'routes+overlay' } }, { name: 'dsh-score', installed: true, enabled: true, version: '0.2.39', compatibility: 'compatible', mode: 'matrix', adapter: { capability: 'quality', surface: 'tools' }, data: { available: true, count: 1, latest: { target: 'demo-pkg', total: 88, grade: 'A' }, scores: [{ target: 'demo-plugin', total: 88, grade: 'A', dimensions: { install: { status: 'pass', score: 90 }, maintenance: { status: 'pass', score: 80 }, documentation: { status: 'pass', score: 85 }, security: { status: 'pass', score: 92 }, compliance: { status: 'pass', score: 88 } } }] } }],
                inventory: [{ name: 'demo-plugin', version: '1.0.0', installed: true, enabled: true, sourceKind: 'local', availability: 'profile' }, { name: 'broken-plugin', version: '0.1.0', installed: true, enabled: false, error: { code: 'failed' }, sourceKind: 'local', availability: 'profile' }],
                inventory: [{ name: 'demo-plugin', version: '1.0.0', installed: true, enabled: true, sourceKind: 'local', availability: 'profile' }, { name: 'broken-plugin', version: '0.1.0', installed: true, enabled: false, error: { code: 'failed' }, sourceKind: 'local', availability: 'profile' }, { name: 'blocked-plugin', version: '0.2.42', installed: true, enabled: true, error: { code: 'incompatible-version', incompatible: [{ name: 'blocked-plugin', version: '0.2.42', runtimeVersion: '0.4.0-alpha.1', requirements: {} }] }, exempted: false, exemptionRuntimes: [], sourceKind: 'local', availability: 'profile' }, { name: 'exempt-plugin', version: '2.2.0', installed: true, enabled: true, exempted: true, exemptionRuntimes: ['0.4.0-alpha.1'], sourceKind: 'local', availability: 'profile' }],
                fiveDimensions: { schema: 'dsh-security-officer/five-dimension-summary@2', dimensionIds: ['install', 'maintenance', 'documentation', 'security', 'compliance'], targets: [{ targetId: 'pkg:demo-plugin', target: 'demo-plugin', aliases: ['demo-plugin'], dimensionIds: ['install', 'maintenance', 'documentation', 'security', 'compliance'], dimensions: {install:{status:'single-source',verdict:'pass',score:90,sources:[{provider:'dsh-score',status:'pass',verdict:'pass',score:90}],crossCheck:{status:'single-source',providers:['dsh-score']}}, maintenance:{status:'single-source',verdict:'pass',score:80,sources:[{provider:'dsh-score',status:'pass',verdict:'pass',score:80}],crossCheck:{status:'single-source',providers:['dsh-score']}}, documentation:{status:'single-source',verdict:'pass',score:85,sources:[{provider:'dsh-score',status:'pass',verdict:'pass',score:85}],crossCheck:{status:'single-source',providers:['dsh-score']}}, security:{status:'single-source',verdict:'pass',score:92,sources:[{provider:'dsh-score',status:'pass',verdict:'pass',score:92}],crossCheck:{status:'single-source',providers:['dsh-score']}}, compliance:{status:'single-source',verdict:'pass',score:88,sources:[{provider:'dsh-score',status:'pass',verdict:'pass',score:88}],crossCheck:{status:'single-source',providers:['dsh-score']}}}, crossCheck: { status: 'single-source', dimensions: { install: 'single-source', maintenance: 'single-source', documentation: 'single-source', security: 'single-source', compliance: 'single-source' } } }] },
                runtime: null,
                risk: { schema: 'dsh-security-officer/risk@1', low: { score: 1, counts: {} }, high: { score: 4, counts: {} }, total: 5, source: 'open-source-sentinel' },
                decisions: [{ packageName: 'demo-pkg', version: '1.2.3', score: 72, level: 'review', reasons: ['scanner missing'], enabled: false, provider: 'dsh-plugin-airlock', actions: [{ id: 'rescan', rpc: 'airlock.scanInstalled' }, { id: 'trust', rpc: 'airlock.trust', primary: true }] }],
                anomalies: [{ packageName: 'dsh-defend', version: '0.5.3', score: 80, level: 'review', reasons: ['scanner missing'], enabled: true, provider: 'dsh-plugin-airlock', actions: [{ id: 'rescan', rpc: 'airlock.scanInstalled' }] }],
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
        assert.ok(serialized.includes('pulse.scope.total'));
        assert.ok(serialized.includes('pulse.scope.external'));
        assert.ok(serialized.includes('pulse.scope.local'));
        assert.ok(serialized.includes('so-gauge-num'));
        assert.ok(serialized.includes('so-panel-main'));
        assert.ok(serialized.includes('integrations.role.ledger'));
        assert.ok(serialized.includes('integrations.role.quality'));
        assert.ok(serialized.includes('integrations.suggested.title'));
        assert.ok(serialized.includes('integrations.data.score'));
        assert.ok(serialized.includes('so-dim-chart'));
        assert.ok(serialized.includes('score.dim.install'));
        assert.ok(serialized.includes('pulse.admission'));
        assert.ok(serialized.includes('pulse.release'));
        assert.ok(serialized.includes('inventory.stats'));
        assert.ok(serialized.includes('so-legend'));
        assert.ok(serialized.includes('inventory.legend.ok'));
        assert.ok(serialized.includes('inventory.legend.warn'));
        assert.ok(serialized.includes('inventory.legend.off'));
        assert.ok(serialized.includes('inventory.group.stats'));
        assert.ok(serialized.includes('inventory.legend.err'));
        assert.ok(serialized.includes('inventory.exemptAction'));
        assert.ok(serialized.includes('inventory.exempted'));
        assert.ok(serialized.includes('so-int-state exempt'));
        assert.ok(serialized.includes('so-btn-exempt'));
        assert.ok(serialized.includes('host.exemptHint'));
        assert.equal(serialized.includes('inventory.airlock.badge'), false);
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
        assert.equal(serialized.includes('privacy.title'), false);
        assert.equal(serialized.includes('privacyReview.title'), false);
        assert.equal(serialized.includes('privacyTest.title'), false);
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
    });

    await test('client renders score five-dimension chart on inventory row and CLI repair hint', () => {
        const code = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client.js'), 'utf8');
        const scoreDims = { install: { status: 'pass', score: 90 }, maintenance: { status: 'pass', score: 80 }, documentation: { status: 'pass', score: 85 }, security: { status: 'pass', score: 92 }, compliance: { status: 'pass', score: 88 } };
        const fiveDimDims = Object.fromEntries(Object.entries(scoreDims).map(([id, dim]) => [id, { status: 'single-source', verdict: dim.status, score: dim.score, sources: [{ provider: 'dsh-score', status: dim.status, verdict: dim.status, score: dim.score }], crossCheck: { status: 'single-source', providers: ['dsh-score'] } }]));
        fiveDimDims.install = { status: 'agree', verdict: 'pass', score: 93, sources: [{ provider: 'dsh-score', status: 'pass', verdict: 'pass', score: 90 }, { provider: 'dsh-plugin-airlock', status: 'pass', verdict: 'pass', score: 95 }], crossCheck: { status: 'agree', providers: ['dsh-score', 'dsh-plugin-airlock'] } };
        const cachedBody = {
            ok: true, schema: 'dsh-security-officer/overview@1', capturedAt: '2026-01-02T03:04:05.000Z',
            checks: {
                ok: true, capabilities: { summary: { plugins: 2, scannedFiles: 0, categories: {} }, scannedPlugins: [], findings: [], trustAudit: { available: true, metrics: { total: 1, high: 1, medium: 0, undeclared: 1, pendingReview: 1, reviewed: 0, reviewStale: 0, contract: 1, auditEnabled: false }, dedupe: { suppressedTrustFindings: 2, mergedCategories: 1, addedCategories: 1, introducedPlugins: 1 }, findings: [{ name: 'trust-only', version: '1.0.0', dir: '.', categories: [{ id: 'credentials', label: 'Credentials', risk: 'high', files: ['auth.js'], matches: [{ file: 'auth.js', line: 1, column: null, snippet: '' }], trust: { declared: false, severity: 'high', count: 1 } }], trust: { provider: 'trust', risk: 'high', reviewed: false, reviewStale: false, contract: { ok: false, issues: [{ code: 'icon', message: 'missing' }] }, declaredOnly: [{ key: 'process', value: 'cli:exit' }], scan: null } }] } },
                host: { ok: true, summary: { bundles: 2, enabled: 2, missing: 0, errors: 0 }, errors: [] },
                integrations: [
                    { name: 'dsh-score', installed: true, enabled: true, version: '0.2.41', compatibility: 'compatible', runtimeState: 'healthy', mode: 'matrix', adapter: { capability: 'quality', surface: 'tools', tools: ['score', 'score_report', 'score_badge'] }, data: { available: true, count: 1, latest: { target: 'demo-plugin', total: 88, grade: 'A' }, scores: [{ target: 'demo-plugin', total: 88, grade: 'A', dimensions: scoreDims }], cli: { ok: false, missing: ['gh'], invalid: [], tools: { gh: { status: 'missing' }, npm: { status: 'ok' } } } } },
                    { name: 'dsh-plugin-airlock', installed: true, enabled: true, version: '0.2.0', compatibility: 'compatible', runtimeState: 'healthy', mode: 'matrix', adapter: { capability: 'airlock', surface: 'service+slots', slots: ['plugins.install.gate'], rpc: ['scanInstalled', 'trust'] }, data: { available: true, reports: [{ packageName: 'demo-plugin', version: '1.0.0', score: 95, level: 'pass', checkedAt: '2026-01-02T02:00:00Z', reasons: [] }] } },
                    { name: '@toryn899/dsh-plugin-trust', installed: true, enabled: true, version: '0.9.2', compatibility: 'compatible', runtimeState: 'healthy', mode: 'matrix', adapter: { capability: 'trust', surface: 'service+routes', service: { name: 'pluginTrust', methods: ['declare', 'get', 'list', 'isReviewed'] } }, data: { available: true, summary: { total: 1, high: 1, medium: 0, undeclared: 1, pendingReview: 1, contract: 0 }, audit: { enabled: false, wrapped: 0, calls: 0 }, plugins: [{ name: 'demo-plugin', version: '1.0.0', risk: 'high', reviewed: false, reviewStale: false, findings: [{ id: 'exec', severity: 'high', count: 2, declared: false, files: [{ file: 'index.js', line: 1 }] }] }] } },
                ],
                fiveDimensions: { schema: 'dsh-security-officer/five-dimension-summary@2', dimensionIds: ['install', 'maintenance', 'documentation', 'security', 'compliance'], targets: [{ target: 'demo-plugin', dimensionIds: ['install', 'maintenance', 'documentation', 'security', 'compliance'], dimensions: fiveDimDims, crossCheck: { status: 'agree', dimensions: { install: 'agree', maintenance: 'single-source', documentation: 'single-source', security: 'single-source', compliance: 'single-source' } } }] },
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
        assert.ok(serialized.includes('dsh-score 90'));
        assert.ok(serialized.includes('dsh-plugin-airlock 95'));
        assert.equal((serialized.match(/so-dim-chart/g) || []).length, 1);
        assert.ok(serialized.includes('93'));
        assert.equal(serialized.includes('fiveDim.cross.'), false);
        assert.ok(serialized.includes('so-inv-item has-chart'));
        assert.ok(code.includes('.so-inv-item > .so-int-data{flex:0 0 auto;width:100%;'));
        assert.ok(code.includes('.so-dim-chart{flex:0 0 auto;width:100%;max-width:100%;'));
        assert.equal(serialized.includes('cert'), false);
        assert.equal(serialized.includes('fiveDim.cross.conflict'), false);
        assert.equal(code.includes('scoreByTarget'), false);
        assert.equal(code.includes("split('/').pop()"), false);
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
                    { name: 'changed-local', version: '1.0.0', enabled: false, installed: true, availability: 'profile' },
                    { name: 'never-scanned', version: '2.0.0', enabled: false, installed: true, availability: 'profile' },
                ];
            },
        };
        const runtimeSample = { healthy: ['dsh-defend', 'dsh-plugin-airlock', 'dsh-dashcam-host', 'dsh-score', 'security-officer'], waiting: [], unhealthy: [], stopped: [], summary: {} };
        write(path.join(profileDir, '.airlock', 'ledger.json'), JSON.stringify({ version: 1, approved: { a: {}, b: {}, 'changed-local': { digest: 'old-digest', how: 'scan' } }, disabled: { 'changed-local': 'new-digest', 'never-scanned': 'abc', 'ledger-ghost': 'xyz' } }));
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
        const fdDemo = checks.fiveDimensions.targets.find((entry) => entry.target === 'demo-pkg');
        assert.ok(fdDemo);
        assert.equal(fdDemo.dimensions.install.status, 'conflict');
        assert.equal(fdDemo.dimensions.install.verdict, 'mixed');
        assert.equal(fdDemo.dimensions.install.score, 81);
        assert.equal(fdDemo.dimensions.install.sources.length, 2);
        assert.deepEqual(fdDemo.dimensions.install.sources.map((source) => source.provider), ['dsh-plugin-airlock', 'dsh-score']);
        assert.deepEqual(fdDemo.dimensions.install.sources.map((source) => source.verdict), ['warn', 'pass']);
        assert.deepEqual(fdDemo.dimensions.install.sources.map((source) => source.score), [72, 90]);
        assert.equal(fdDemo.dimensions.install.crossCheck.status, 'conflict');
        assert.equal(fdDemo.dimensions.maintenance.status, 'single-source');
        assert.equal(fdDemo.dimensions.maintenance.sources.length, 1);
        assert.equal(fdDemo.dimensions.maintenance.sources[0].provider, 'dsh-score');
        assert.equal(fdDemo.crossCheck.status, 'conflict');
        const fdAirlockOnly = checks.fiveDimensions.targets.find((entry) => entry.target === 'dsh-defend');
        assert.ok(fdAirlockOnly);
        assert.equal(fdAirlockOnly.dimensions.install.status, 'single-source');
        assert.equal(fdAirlockOnly.dimensions.install.sources[0].provider, 'dsh-plugin-airlock');
        assert.equal(fdAirlockOnly.dimensions.install.sources[0].score, 80);
        assert.equal(fdAirlockOnly.dimensions.maintenance.status, 'no-evidence');
        assert.equal(checks.fiveDimensions.sources.some((source) => source.name === 'dsh-plugin-airlock' && source.dimensions.includes('install')), true);
        assert.equal(checks.decisions.length, 2);
        const demoDecision = checks.decisions.find((entry) => entry.packageName === 'demo-pkg');
        assert.ok(demoDecision);
        assert.equal(demoDecision.level, 'review');
        assert.equal(demoDecision.enabled, false);
        assert.deepEqual(demoDecision.actions.map((action) => action.id), ['rescan', 'trust']);
        const changedDecision = checks.decisions.find((entry) => entry.packageName === 'changed-local');
        assert.ok(changedDecision, 'airlock ledger.disabled changed local plugin surfaces as a decision');
        assert.equal(changedDecision.enabled, false);
        assert.equal(changedDecision.level, 'review');
        assert.equal(changedDecision.reasons[0], 'files changed since Airlock approval');
        assert.deepEqual(changedDecision.actions.map((action) => action.id), ['rescan', 'trust']);
        assert.equal(checks.decisions.some((entry) => entry.packageName === 'never-scanned'), false, 'disabled plugins without an approved digest are not treated as Airlock-closed decisions');
        assert.equal(checks.decisions.some((entry) => entry.packageName === 'ledger-ghost'), false, 'ledger-only names not installed are ignored');
        assert.equal(checks.anomalies.length, 1);
        assert.equal(checks.anomalies[0].packageName, 'dsh-defend');
        assert.equal(checks.anomalies[0].provider, 'dsh-plugin-airlock');
        assert.deepEqual(checks.anomalies[0].actions.map((action) => action.id), ['rescan']);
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

    await test('Airlock decisions exclude plugins the operator disabled manually after a stale ledger entry', async () => {
        const obsHome = path.join(tmp, 'airlock-obs-home');
        const obsProfile = path.join(obsHome, 'profiles', 'obsp');
        write(path.join(obsProfile, 'package.json'), JSON.stringify({ name: 'obs-profile', version: '1.0.0' }));
        const ledgerFile = path.join(obsProfile, '.airlock', 'ledger.json');
        write(ledgerFile, JSON.stringify({ version: 1, approved: { 'manual-off': { digest: 'old-manual', how: 'user' }, 'auto-closed': { digest: 'old-auto', how: 'user' } }, disabled: { 'manual-off': 'new-manual' } }));
        let enabledManual = true;
        let autoClosed = false;
        const manager = {
            async listBundles() {
                return [
                    { name: 'dsh-plugin-airlock', version: '0.2.1', enabled: true, installed: true, availability: 'profile' },
                    { name: 'manual-off', version: '1.0.0', enabled: enabledManual, installed: true, availability: 'profile' },
                    { name: 'auto-closed', version: '1.0.0', enabled: !autoClosed, installed: true, availability: 'profile' },
                ];
            },
        };
        const env = { DSH_HOME: obsHome, DSH_PROFILE: 'obsp', DSH_PROFILE_DIR: obsProfile };
        const run = () => unifiedChecks({ pluginManager: manager, config: { ...DEFAULTS, profile: 'obsp', watchedPlugins: ['dsh-plugin-airlock'], patchesEnabled: false }, env, runtimeProvider: () => ({ healthy: ['dsh-plugin-airlock'], waiting: [], unhealthy: [], stopped: [], summary: {} }), serviceProbe: (name) => (name === 'airlock' ? { registerScanner() {} } : undefined) });
        const first = await run();
        assert.equal(first.decisions.some((entry) => entry.packageName === 'manual-off'), false, 'enabled plugin with a stale ledger entry is not a decision');
        assert.equal(first.decisions.some((entry) => entry.packageName === 'auto-closed'), false, 'enabled plugin is not a decision');
        enabledManual = false;
        autoClosed = true;
        const ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
        ledger.disabled['auto-closed'] = 'new-auto';
        write(ledgerFile, JSON.stringify(ledger));
        const second = await run();
        assert.equal(second.decisions.some((entry) => entry.packageName === 'manual-off'), false, 'manually disabled plugin is not misreported as an Airlock decision');
        assert.equal(second.decisions.some((entry) => entry.packageName === 'auto-closed'), true, 'newly Airlock-closed plugin is a decision');
    });
    });

    await test('five-dimension summary cross-checks multiple sources per dimension and accepts generic adapter items', () => {
        const summary = buildFiveDimensionSummary([
            { name: 'sandbox-a', adapter: { capability: 'sandbox', collector: 'generic-a' }, data: { items: [{ name: 'pkg-x', grade: 'B', dimensions: { install: { status: 'pass', score: 100 }, security: { status: 'warn', score: 60 } } }] } },
            { name: 'sandbox-b', adapter: { capability: 'sandbox', collector: 'generic-b' }, data: { items: [{ name: 'pkg-x', grade: 'B', dimensions: { install: { status: 'pass', score: 90 }, security: { status: 'fail', score: 20 } } }] } },
        ], '2026-01-02T03:04:05.000Z');
        assert.equal(summary.schema, 'dsh-security-officer/five-dimension-summary@2');
        const target = summary.targets.find((entry) => entry.target === 'pkg-x');
        assert.ok(target);
        assert.equal(target.dimensions.install.status, 'agree');
        assert.equal(target.dimensions.install.verdict, 'pass');
        assert.equal(target.dimensions.install.score, 95);
        assert.deepEqual(target.dimensions.install.crossCheck.providers, ['sandbox-a', 'sandbox-b']);
        assert.equal(target.dimensions.security.status, 'conflict');
        assert.equal(target.dimensions.security.verdict, 'mixed');
        assert.equal(target.dimensions.security.score, 40);
        assert.equal(target.dimensions.maintenance.status, 'no-evidence');
        assert.equal(target.dimensions.maintenance.score, null);
        assert.equal(target.crossCheck.status, 'conflict');
        assert.equal(summary.dimensionIds.includes('install'), true);
        assert.equal(summary.sources.length, 2);
        assert.equal(JSON.stringify(summary).includes('undefined'), false);
    });

    await test('five-dimension summary resolves target aliases deterministically and keeps ambiguous aliases apart', () => {
        const catalog = [
            { targetId: 'pkg:dsh-mobile', target: 'dsh-mobile', aliases: ['dsh-mobile', 'saya-ch/dsh-mobile'] },
            { targetId: 'pkg:@a/foo', target: '@a/foo', aliases: ['@a/foo'] },
            { targetId: 'pkg:@b/foo', target: '@b/foo', aliases: ['@b/foo'] },
            { targetId: 'pkg:mono-a', target: 'mono-a', aliases: ['mono-a', 'owner/mono'] },
            { targetId: 'pkg:mono-b', target: 'mono-b', aliases: ['mono-b', 'owner/mono'] },
        ];
        const observations = [
            { provider: 'dsh-score', capability: 'quality', target: 'saya-ch/dsh-mobile', targetHints: { repo: 'saya-ch/dsh-mobile' }, dimension: 'install', status: 'pass', score: 90, observedAt: '2026-01-01T00:00:00Z' },
            { provider: 'dsh-score', capability: 'quality', target: 'saya-ch/dsh-mobile', targetHints: { repo: 'saya-ch/dsh-mobile' }, dimension: 'maintenance', status: 'warn', score: 60, observedAt: '2026-01-01T00:00:00Z' },
            { provider: 'dsh-plugin-airlock', capability: 'airlock', target: 'dsh-mobile', targetHints: { packageName: 'dsh-mobile' }, dimension: 'install', status: 'warn', score: 75, observedAt: '2026-01-02T00:00:00Z' },
            { provider: 'dsh-plugin-airlock', capability: 'airlock', target: 'dsh-mobile', targetHints: { packageName: 'dsh-mobile' }, dimension: 'maintenance', status: 'no-evidence', score: 0, observedAt: '2026-01-03T00:00:00Z' },
            { provider: 'a', capability: 'sandbox', target: 'owner/mono', dimension: 'install', status: 'pass', score: 100, observedAt: '2026-01-01T00:00:00Z' },
        ];
        const summary = aggregateFiveDimensions({ observations, targetCatalog: catalog, capturedAt: '2026-01-04T00:00:00Z' });
        const mobile = summary.targets.find((entry) => entry.targetId === 'pkg:dsh-mobile');
        assert.ok(mobile);
        assert.equal(mobile.target, 'dsh-mobile');
        assert.equal(mobile.dimensions.install.status, 'conflict');
        assert.equal(mobile.dimensions.install.score, 83);
        assert.deepEqual(mobile.dimensions.install.sources.map((source) => source.provider), ['dsh-plugin-airlock', 'dsh-score']);
        assert.equal(mobile.dimensions.maintenance.status, 'single-source');
        assert.equal(mobile.dimensions.maintenance.score, 60);
        assert.ok(mobile.aliases.includes('dsh-mobile'));
        assert.ok(mobile.aliases.includes('saya-ch/dsh-mobile'));
        const mono = summary.targets.find((entry) => entry.target === 'owner/mono');
        assert.ok(mono);
        assert.notEqual(mono.targetId, 'pkg:mono-a');
        assert.notEqual(mono.targetId, 'pkg:mono-b');
        const reversed = aggregateFiveDimensions({ observations: [...observations].reverse(), targetCatalog: [...catalog].reverse(), capturedAt: '2026-01-04T00:00:00Z' });
        assert.deepEqual(reversed, summary);
        assert.equal(summary.targets.some((entry) => entry.targetId === 'pkg:@a/foo' || entry.targetId === 'pkg:@b/foo'), false);
    });

    await test('target catalog keeps package names and drops shared monorepo aliases', () => {
        const catHome = path.join(tmp, 'catalog-home');
        const catProfile = path.join(catHome, 'profiles', 'catp');
        write(path.join(catProfile, 'node_modules', 'demo-pkg', 'package.json'), JSON.stringify({ name: 'demo-pkg', repository: { type: 'git', url: 'git+https://github.com/Owner/Demo.git' } }));
        write(path.join(catProfile, 'node_modules', 'mono-a', 'package.json'), JSON.stringify({ name: 'mono-a', repository: { type: 'git', url: 'https://github.com/Owner/Mono.git' } }));
        write(path.join(catProfile, 'node_modules', 'mono-b', 'package.json'), JSON.stringify({ name: 'mono-b', repository: { type: 'git', url: 'https://github.com/Owner/Mono.git' } }));
        write(path.join(catProfile, 'node_modules', '@a/foo', 'package.json'), JSON.stringify({ name: '@a/foo', repository: { type: 'git', url: 'https://github.com/Owner/Foo.git', directory: 'packages/foo' } }));
        const catalog = buildTargetCatalog({ inventory: [{ name: 'demo-pkg' }, { name: 'mono-a' }, { name: 'mono-b' }, { name: '@a/foo' }], profileDir: catProfile, home: catHome });
        const byId = Object.fromEntries(catalog.map((entry) => [entry.targetId, entry]));
        assert.deepEqual(byId['pkg:demo-pkg'].aliases, ['demo-pkg', 'owner/demo']);
        assert.equal(byId['pkg:mono-a'].aliases.includes('owner/mono'), false);
        assert.equal(byId['pkg:mono-b'].aliases.includes('owner/mono'), false);
        assert.deepEqual(byId['pkg:mono-a'].aliases, ['mono-a']);
        assert.deepEqual(byId['pkg:@a/foo'].aliases, ['@a/foo']);
        assert.equal(byId['pkg:demo-pkg'].target, 'demo-pkg');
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
        assert.equal(checks.fiveDimensions.schema, 'dsh-security-officer/five-dimension-summary@2');
        const fdTarget = checks.fiveDimensions.targets.find((entry) => entry.target === 'github:PerryLink/dsh-auto-review');
        assert.ok(fdTarget);
        assert.equal(fdTarget.dimensions.compliance.status, 'single-source');
        assert.equal(fdTarget.dimensions.compliance.verdict, 'pass');
        assert.equal(fdTarget.dimensions.compliance.score, 88);
        assert.equal(fdTarget.dimensions.compliance.sources.length, 1);
        assert.equal(fdTarget.dimensions.compliance.sources[0].provider, 'dsh-score');
        assert.equal(fdTarget.dimensions.compliance.sources[0].grade, 'A');
        assert.equal(fdTarget.crossCheck.status, 'single-source');
        assert.equal(fdTarget.crossCheck.dimensions.compliance, 'single-source');
        assert.equal(checks.fiveDimensions.sources.find((source) => source.name === 'dsh-score').dimensions.length, 5);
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
        assert.equal(model.sections['security.privacy'], undefined);
        for (const sectionId of ['security.checks', 'security.host', 'security.integrations', 'security.inventory', 'security.risks']) {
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

    await test('Airlock anomalies, host errors and integration mismatches yield unified tri-party issues with empty privacy signals', async () => {
        const sepHome = path.join(tmp, 'sep-home');
        const sepProfile = path.join(sepHome, 'profiles', 'sep');
        write(path.join(sepProfile, 'package.json'), JSON.stringify({ name: 'sep-profile', version: '1.0.0' }));
        write(path.join(sepProfile, '.airlock', 'ledger.json'), JSON.stringify({ version: 1, approved: {} }));
        write(path.join(sepProfile, '.airlock', 'reports', 'a.json'), JSON.stringify({ packageName: 'airlock-anomaly-plugin', version: '1.0.0', score: 40, level: 'review', checkedAt: '2026-01-02T00:00:00Z', reasons: [{ en: 'scanner missing' }], checks: [] }));
        const manager = {
            async listBundles() {
                return [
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
        assert.deepEqual(checks.privacy.signals, []);
        assert.deepEqual(checks.privacy.testUnverifiedSignals, []);
        assert.deepEqual(checks.privacy.testSignals, []);
        const codes = new Set(checks.issues.map((item) => item.code));
        assert.ok(codes.has('E_INTEGRATION_ANOMALY'));
        const anomalyEntry = checks.issues.find((item) => item.code === 'E_INTEGRATION_ANOMALY');
        assert.ok(anomalyEntry.developer.channels['dsh-plugin-airlock']);
        assert.equal(Object.prototype.hasOwnProperty.call(anomalyEntry.developer.channels, 'airlock'), false);
        const fallbackIssue = anomalyIssue({ packageName: 'no-provider', level: 'warn', reasons: [] }, '2026-01-01T00:00:00.000Z');
        assert.ok(fallbackIssue.developer.channels.integration);
        const trustIssue = anomalyIssue({ packageName: 'trust-pkg', level: 'warn', provider: '@toryn899/dsh-plugin-trust', reasons: [] }, '2026-01-01T00:00:00.000Z');
        assert.ok(trustIssue.developer.channels['@toryn899/dsh-plugin-trust']);
        assert.equal(codes.has('E_PRIVACY_SECRET_FOUND'), false);
        assert.ok(codes.has('E_INTEGRATION_MISMATCH'));
        assert.ok(codes.has('E_HOST_BUNDLE_ERROR'));
        for (const issue of checks.issues) {
            assert.equal(issue.schema, 'dsh-officer-kit/diagnostic-issue@1');
            assert.equal(issue.redacted, true);
            assert.equal(typeof issue.user, 'object');
            assert.equal(typeof issue.developer, 'object');
            assert.equal(typeof issue.llm, 'object');
            assert.equal(typeof issue.llm.summary, 'string');
        }
        assert.ok(checks.issues.every((item) => item.schema === 'dsh-officer-kit/diagnostic-issue@1'));
    });

    await test('model tools carry DiagnosticIssue arrays for success and failure returns', async () => {
        process.env.DSH_HOME = path.join(tmp, 'issue-tool-home');
        delete process.env.DSH_PROFILE_DIR;
        delete process.env.DSH_PROFILE;
        const registered = [];
        apply({ tools: { register(definition) { registered.push(definition); return () => {}; } }, effect(fn) { fn(); } }, {});
        const configTool = registered.find((tool) => tool.name === 'security_officer_config');
        const updateTool = registered.find((tool) => tool.name === 'security_officer_update');
        const patchTool = registered.find((tool) => tool.name === MESSAGES.patchToolName);
        for (const result of [
            await configTool.execute({ action: 'list' }),
            await configTool.execute({ action: 'set', key: 'nope', value: 1 }),
            await updateTool.execute({ action: 'nope' }),
            await updateTool.execute({ action: 'scan' }),
            await patchTool.execute({ action: 'list' }),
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
    await test('panel open triggers a forced sentinel refresh with in-flight dedupe', async () => {
        const calls = [];
        const actions = createDashboardActions({
            state: { config: { ...DEFAULTS } },
            getPluginManager: () => undefined,
            env: { DSH_HOME: tmp, DSH_PROFILE: 'testp' },
            scanState: { scan: null, checkedAt: 0 },
            sentinelLink: { refresh: async (options) => { calls.push(options); return { ok: true }; } },
        });
        assert.equal(typeof actions.refreshSentinelForPanel, 'function');
        actions.refreshSentinelForPanel();
        actions.refreshSentinelForPanel();
        await new Promise((resolve) => setTimeout(resolve, 0));
        assert.equal(calls.length, 1, 'concurrent panel opens reuse one in-flight refresh');
        assert.deepEqual(calls[0], { reason: 'panel', force: true });
        actions.refreshSentinelForPanel();
        await new Promise((resolve) => setTimeout(resolve, 0));
        assert.equal(calls.length, 2, 'a later panel open refreshes again');
    });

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
            const set = first.set('updateCheckTtlSeconds', 600);
            assert.equal(set.ok, true);
            assert.equal(set.source, 'persisted');
            const file = path.join(tmp, 'persist-home', 'security-officer', 'config.json');
            assert.ok(fs.existsSync(file));
            assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).updateCheckTtlSeconds, 600);
            const second = createConfigState({}, process.env);
            assert.equal(second.config.updateCheckTtlSeconds, 600);
            assert.equal(second.sources.updateCheckTtlSeconds, 'persisted');
            const fields = describeFields(second);
            assert.equal(fields.find((field) => field.key === 'updateCheckTtlSeconds').value, 600);
            assert.equal(fields.find((field) => field.key === 'updateCheckTtlSeconds').source, 'persisted');
            assert.ok(Array.isArray(fields));
        } finally {
            if (savedHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = savedHome;
        }
    });

    await test('client renders sentinel capabilities, open-source linkage and issues without privacy cards', () => {
        const code = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client.js'), 'utf8');
        const body = {
            ok: true,
            schema: 'dsh-security-officer/overview@1',
            capturedAt: '2026-01-02T03:04:05.000Z',
            checks: {
                ok: true,
                capabilities: {
                    summary: { plugins: 2, scannedFiles: 1, categories: {} },
                    findings: [{
                        name: 'sentinel-demo',
                        version: '1.0.0',
                        dir: '/tmp/sentinel-demo',
                        categories: [
                            { id: 'admission', label: 'admission', risk: 'low', files: ['routes.js'], matches: [{ file: 'routes.js', line: 8, column: null, snippet: 'cors wildcard' }] },
                            { id: 'release', label: 'release', risk: 'high', files: ['package.json'], matches: [{ file: 'package.json', line: null, column: null, snippet: 'missing license' }] },
                        ],
                    }],
                },
                host: { ok: true, summary: { bundles: 0, enabled: 0, missing: 0, errors: 0 }, errors: [] },
                integrations: [{ name: '@dinwlooc/dsh-open-source-sentinel', installed: false, enabled: false, version: '0.1.0', compatibility: 'missing', mode: 'matrix', adapter: { capability: 'open-source', surface: 'service+tools', testedVersion: '0.1.0', maturity: 'experimental', origin: 'builtin' }, data: { available: true, source: 'service', summary: { repositories: 2, plugins: 3, ready: 2, errors: 1, warnings: 4, findings: 5 } } }], inventory: [], runtime: null, risk: { schema: 'dsh-security-officer/risk@1', low: { score: 1, counts: {} }, high: { score: 4, counts: {} }, total: 5, source: 'open-source-sentinel' }, decisions: [], anomalies: [],
                issues: [{ schema: 'dsh-officer-kit/diagnostic-issue@1', issueId: 'x', code: 'E_TEST_ISSUE', severity: 'warn', redacted: true, user: { title: { zh: '测试问题', en: 'Test finding' }, summary: { zh: '哨兵检查告警', en: 'sentinel check warning' }, nextSteps: [] }, developer: {}, llm: {} }],
            },
            issues: [{ schema: 'dsh-officer-kit/diagnostic-issue@1', issueId: 'x', code: 'E_TEST_ISSUE', severity: 'warn', redacted: true, user: { title: { zh: '测试问题', en: 'Test finding' }, summary: { zh: '哨兵检查告警', en: 'sentinel check warning' }, nextSteps: [] }, developer: {}, llm: {} }],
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
        assert.ok(serialized.includes('integrations.capability.open-source'));
        assert.ok(serialized.includes('integrations.role.open-source'));
        assert.ok(serialized.includes('integrations.data.sentinel'));
        assert.ok(serialized.includes('pulse.admission'));
        assert.ok(serialized.includes('pulse.release'));
        assert.ok(serialized.includes('findings.title'));
        assert.ok(serialized.includes('sentinel-demo'));
        assert.ok(serialized.includes('routes.js:8'));
        assert.equal(serialized.includes('privacy.title'), false);
        assert.equal(serialized.includes('privacyReview.title'), false);
        assert.equal(serialized.includes('privacyTest.title'), false);
        assert.ok(serialized.includes('issues.title'));
        assert.ok(serialized.includes('issues.item'));
        assert.ok(serialized.includes('os-collapsible'));
        assert.ok(serialized.includes('os-card-toggle'));
        assert.ok(serialized.includes('"aria-expanded":true'));
        assert.ok(serialized.includes('Scan updates'));
        assert.ok(serialized.includes('Disabled by test'));
        assert.ok(serialized.includes('"data-action-id":"scan"'));
        assert.ok(serialized.includes('"disabled":true'));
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
        assert.equal(fallbackText.includes('provider-b'), false);
        assert.equal(fallbackText.includes('decisions.airlockState.disabled'), false);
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
        assert.equal(INTEGRATION_ADAPTERS['@dinwlooc/dsh-open-source-sentinel'].maturity, undefined);
        const sentinelAdapter = normalizeAdapterDescriptor(INTEGRATION_ADAPTERS['@dinwlooc/dsh-open-source-sentinel']);
        assert.equal(sentinelAdapter.maturity, 'stable');
        assert.equal(sentinelAdapter.maturityNote, undefined);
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


    await test('sentinel collector reads service cache and disk cache with bounded findings', () => {
        const home = path.join(tmp, 'sentinel-collect-home');
        const findings = Array.from({ length: 60 }, (_, i) => ({ ruleId: 'admission-cors-wildcard', severity: 'warn', message: 'm' + i, file: 'index.js', package: 'dsh-x' }));
        write(path.join(home, 'open-source-sentinel', 'cache.json'), JSON.stringify({
            schema: 'dsh-open-source-sentinel/cache@1', ts: '2026-01-02T00:00:00.000Z', paths: ['/p'],
            entries: { '/p': { ts: '2026-01-02T00:00:00.000Z', report: { ok: true, root: '/p', repositoryType: 'single-plugin', summary: { plugins: 1, ready: 1, errors: 0, warnings: 0 }, findings } } },
        }));
        const disk = collectSentinel({ env: { DSH_HOME: home } });
        assert.equal(disk.available, true);
        assert.equal(disk.source, 'cache');
        assert.equal(disk.entries.length, 1);
        assert.equal(disk.entries[0].findings.length, 50);
        assert.equal(disk.entries[0].truncated, true);
        assert.equal(disk.summary.repositories, 1);
        const live = collectSentinel({ env: {}, service: { getCache() { return { schema: 'dsh-open-source-sentinel/cache@1', ts: 't', paths: [], entries: {} }; } } });
        assert.equal(live.available, true);
        assert.equal(live.source, 'service');
        const customHome = path.join(tmp, 'sentinel-custom-home');
        write(path.join(customHome, 'cache.json'), JSON.stringify({ schema: 'dsh-open-source-sentinel/cache@1', ts: 't', paths: [], entries: {} }));
        const custom = collectSentinel({ env: { DSH_HOME: path.join(tmp, 'ignored-home'), OPEN_SOURCE_SENTINEL_HOME: customHome } });
        assert.equal(custom.available, true);
        assert.equal(custom.source, 'cache');
        const missing = collectSentinel({ env: { DSH_HOME: path.join(tmp, 'no-such-sentinel-home') } });
        assert.equal(missing.available, false);
        assert.equal(missing.source, 'none');
    });

    await test('sentinel link discovers plugin dirs, throttles idle refresh and degrades safely', async () => {
        const home = path.join(tmp, 'sentinel-link-home');
        const prof = path.join(home, 'profiles', 'linkp');
        write(path.join(prof, 'package.json'), JSON.stringify({ name: 'link-profile', dependencies: { 'dsh-a': '1.0.0', '@scope/dsh-b': '1.0.0', 'plain-dep': '1.0.0' } }));
        write(path.join(prof, 'node_modules', 'dsh-a', 'package.json'), JSON.stringify({ name: 'dsh-a', dsh: {} }));
        write(path.join(prof, 'node_modules', '@scope', 'dsh-b', 'package.json'), JSON.stringify({ name: '@scope/dsh-b', dsh: {} }));
        write(path.join(prof, 'node_modules', 'plain-dep', 'package.json'), JSON.stringify({ name: 'plain-dep' }));
        const dirs = discoverInstalledPluginDirs({ DSH_HOME: home, DSH_PROFILE_DIR: prof });
        assert.equal(dirs.length, 2, JSON.stringify(dirs));
        const multiHome = path.join(tmp, 'sentinel-multi-profile-home');
        for (const profileName of ['linkp', 'otherp']) {
            const profileDir = path.join(multiHome, 'profiles', profileName);
            write(path.join(profileDir, 'package.json'), JSON.stringify({ name: profileName, dependencies: { 'dsh-a': '1.0.0' } }));
            write(path.join(profileDir, 'node_modules', 'dsh-a', 'package.json'), JSON.stringify({ name: 'dsh-a', dsh: {} }));
        }
        assert.equal(discoverInstalledPluginDirs({ DSH_HOME: multiHome }).length, 0);
        assert.equal(discoverInstalledPluginDirs({ DSH_HOME: multiHome }, { profile: 'linkp' }).length, 1);
        const calls = [];
        const service = {
            async refresh(opts) { calls.push(opts); return { schema: 'dsh-open-source-sentinel/cache@1', ok: true, scanned: 2, changed: 1, errors: [], ts: 't' }; },
            getCache() { return { schema: 'dsh-open-source-sentinel/cache@1', ts: 't', paths: [], entries: {} }; },
        };
        let cfg = { sentinelRefreshOnIdle: true, sentinelRefreshTtlSeconds: 1800 };
        let clock = 1000;
        const link = createSentinelLink({ serviceProbe: (name) => (name === SENTINEL_SERVICE_NAME ? service : undefined), envProvider: () => ({ DSH_HOME: home, DSH_PROFILE_DIR: prof }), getConfig: () => cfg, now: () => clock });
        const first = await link.refresh({ reason: 'idle' });
        assert.equal(first.ok, true);
        assert.equal(calls.length, 1);
        assert.equal(calls[0].paths.length, 2);
        const throttled = await link.refresh({ reason: 'idle' });
        assert.equal(throttled.skipped, true);
        assert.equal(throttled.reason, 'ttl');
        clock += 1900000;
        const second = await link.refresh({ reason: 'idle' });
        assert.equal(second.ok, true);
        assert.equal(calls.length, 2);
        const forced = await link.refresh({ reason: 'manual', force: true });
        assert.equal(forced.ok, true);
        assert.equal(calls.length, 3);
        cfg = { sentinelRefreshOnIdle: false, sentinelRefreshTtlSeconds: 1800 };
        const disabled = await link.refresh({ reason: 'idle' });
        assert.equal(disabled.skipped, true);
        assert.equal(disabled.reason, 'disabled');
        const missing = await createSentinelLink({ serviceProbe: () => undefined, envProvider: () => ({ DSH_HOME: home }), getConfig: () => ({ ...cfg, sentinelRefreshOnIdle: true }), now: () => clock }).refresh({ reason: 'idle', force: true });
        assert.equal(missing.ok, false);
        const noPlugins = await createSentinelLink({ serviceProbe: () => service, envProvider: () => ({ DSH_HOME: path.join(tmp, 'sentinel-empty-home') }), getConfig: () => ({ sentinelRefreshOnIdle: true, sentinelRefreshTtlSeconds: 0 }), now: () => clock }).refresh({ reason: 'idle' });
        assert.equal(noPlugins.skipped, true);
        assert.equal(noPlugins.reason, 'no-plugins');
        let cooldownClock = 1000;
        const failing = createSentinelLink({ serviceProbe: () => undefined, envProvider: () => ({ DSH_HOME: home }), getConfig: () => ({ sentinelRefreshOnIdle: true, sentinelRefreshTtlSeconds: 1800 }), now: () => cooldownClock });
        const fail1 = await failing.refresh({ reason: 'idle' });
        assert.equal(fail1.ok, false);
        cooldownClock += 1000;
        const fail2 = await failing.refresh({ reason: 'idle' });
        assert.equal(fail2.skipped, true);
        assert.equal(fail2.reason, 'ttl');
        let release;
        const gate = new Promise((resolve) => { release = resolve; });
        let activeCalls = 0;
        const slow = { async refresh() { activeCalls += 1; await gate; return { ok: true }; } };
        const single = createSentinelLink({ serviceProbe: () => slow, envProvider: () => ({ DSH_HOME: home }), getConfig: () => ({ sentinelRefreshOnIdle: true, sentinelRefreshTtlSeconds: 0 }), now: () => clock });
        const p1 = single.refresh({ reason: 'idle', force: true });
        const p2 = single.refresh({ reason: 'idle', force: true });
        assert.equal(p1, p2);
        release();
        const [r1, r2] = await Promise.all([p1, p2]);
        assert.equal(activeCalls, 1);
        assert.deepEqual(r1, r2);
    });

    await test('sentinel integration appears in unified checks and idle event schedules refresh', async () => {
        const savedHome = process.env.DSH_HOME;
        const savedProfile = process.env.DSH_PROFILE;
        const savedDir = process.env.DSH_PROFILE_DIR;
        try {
            const home = path.join(tmp, 'sentinel-checks-home');
            const prof = path.join(home, 'profiles', 'testp');
            process.env.DSH_HOME = home;
            process.env.DSH_PROFILE = 'testp';
            delete process.env.DSH_PROFILE_DIR;
            write(path.join(prof, 'package.json'), JSON.stringify({ name: 'p', dependencies: { 'dsh-a': '1.0.0' } }));
            write(path.join(prof, 'node_modules', 'dsh-a', 'package.json'), JSON.stringify({ name: 'dsh-a', dsh: {} }));
            let refreshCalls = 0;
            const sentinelService = {
                async refresh() { refreshCalls += 1; return { schema: 'dsh-open-source-sentinel/cache@1', ok: true, scanned: 1, changed: 0, errors: [], ts: 't' }; },
                getCache() { return { schema: 'dsh-open-source-sentinel/cache@1', ts: 't', paths: [], entries: {} }; },
                scanRepository() {}, checkPackage() {}, describeConfig() {},
            };
            const toolMap = new Map([['sentinel_scan', {}], ['sentinel_publish_check', {}], ['sentinel_config', {}]]);
            const serviceProbe = (name) => (name === SENTINEL_SERVICE_NAME ? sentinelService : (name === 'tools' ? { get: (toolName) => toolMap.get(toolName) } : undefined));
            const manager = {
                async listBundles() { return [{ name: '@dinwlooc/dsh-open-source-sentinel', version: '0.1.0', enabled: true, installed: true, availability: 'profile', rows: [] }]; },
                async listVersions() { return []; },
            };
            const checks = await unifiedChecks({ pluginManager: manager, config: { ...DEFAULTS, profile: 'testp', watchedPlugins: ['@dinwlooc/dsh-open-source-sentinel'], updateCheckTtlSeconds: 0 }, env: { DSH_HOME: home, DSH_PROFILE: 'testp' }, serviceProbe });
            const item = checks.integrations.find((entry) => entry.name === '@dinwlooc/dsh-open-source-sentinel');
            assert.ok(item, 'sentinel integration item present');
            assert.equal(item.compatibility, 'compatible');
            assert.equal(item.data.available, true);
            assert.equal(item.data.source, 'service');

            const listeners = new Map();
            const ctx = {
                tools: { register() { return () => {}; }, get: (toolName) => toolMap.get(toolName) },
                effect(fn) { return fn(); },
                on(event, fn) { listeners.set(event, fn); return () => {}; },
                get(name) { if (name === 'pluginManager') return manager; if (name === SENTINEL_SERVICE_NAME) return sentinelService; return undefined; },
                provide() {},
            };
            apply(ctx, { profile: 'testp', watchedPlugins: ['@dinwlooc/dsh-open-source-sentinel'], sentinelRefreshTtlSeconds: 0 });
            const onStatus = listeners.get('agent/status');
            assert.equal(typeof onStatus, 'function');
            onStatus({ status: 'idle' });
            await new Promise((resolve) => setTimeout(resolve, 20));
            assert.ok(refreshCalls >= 1, 'idle event scheduled sentinel refresh');
        } finally {
            if (savedHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = savedHome;
            if (savedProfile === undefined) delete process.env.DSH_PROFILE; else process.env.DSH_PROFILE = savedProfile;
            if (savedDir === undefined) delete process.env.DSH_PROFILE_DIR; else process.env.DSH_PROFILE_DIR = savedDir;
        }
    });

    await test('backfill plan selects installed gap targets with explicit repo and obeys config', () => {
        const checks = {
            capturedAt: '2026-01-01T00:00:00Z',
            integrations: [{ name: 'dsh-score', installed: true, enabled: true, compatibility: 'compatible', adapter: { collector: 'score' }, toolProbe: { available: true, missingTools: [] } }],
            inventory: [
                { name: 'gap-full', installed: true },
                { name: 'gap-none', installed: true },
                { name: 'no-repo', installed: true },
                { name: 'complete', installed: true },
                { name: 'not-installed', installed: false },
            ],
            targetCatalog: [
                { targetId: 'pkg:gap-full', target: 'gap-full', aliases: ['gap-full', 'owner/gap-full'], repo: 'owner/gap-full' },
                { targetId: 'pkg:gap-none', target: 'gap-none', aliases: ['gap-none', 'owner/gap-none'], repo: 'owner/gap-none' },
                { targetId: 'pkg:no-repo', target: 'no-repo', aliases: ['no-repo'], repo: null },
                { targetId: 'pkg:complete', target: 'complete', aliases: ['complete', 'owner/complete'], repo: 'owner/complete' },
                { targetId: 'pkg:not-installed', target: 'not-installed', aliases: ['not-installed', 'owner/not-installed'], repo: 'owner/not-installed' },
            ],
            fiveDimensions: { targets: [
                { targetId: 'pkg:gap-full', target: 'gap-full', aliases: ['gap-full'], dimensions: { install: { status: 'single-source', verdict: 'pass' }, maintenance: { status: 'single-source', verdict: 'pass' }, documentation: { status: 'single-source', verdict: 'pass' }, security: { status: 'no-evidence', verdict: null }, compliance: { status: 'single-source', verdict: 'pass' } } },
                { targetId: 'pkg:no-repo', target: 'no-repo', aliases: ['no-repo'], dimensions: { install: { status: 'no-evidence', verdict: null } } },
                { targetId: 'pkg:complete', target: 'complete', aliases: ['complete'], dimensions: { install: { status: 'single-source', verdict: 'pass' }, maintenance: { status: 'single-source', verdict: 'pass' }, documentation: { status: 'single-source', verdict: 'pass' }, security: { status: 'single-source', verdict: 'pass' }, compliance: { status: 'single-source', verdict: 'pass' } } },
            ] },
        };
        const evaluated = evaluateBackfill({ checks, config: { ...DEFAULTS, backfillEnabled: true, backfillMaxTargets: 10 }, managerReady: true });
        assert.equal(evaluated.availability, 'ready');
        assert.equal(evaluated.plan.schema, 'dsh-security-officer/backfill-plan@1');
        assert.equal(evaluated.plan.totalGaps, 2);
        assert.deepEqual(evaluated.plan.targets.map((target) => target.targetId), ['pkg:gap-full', 'pkg:gap-none']);
        assert.deepEqual(evaluated.plan.targets[0].missingDimensions, ['security']);
        assert.deepEqual(evaluated.plan.targets[1].missingDimensions, ['install', 'maintenance', 'documentation', 'security', 'compliance']);
        assert.deepEqual(evaluated.plan.commands, ['/score owner/gap-full', '/score owner/gap-none']);

        const limited = buildBackfillPlan({ checks, config: { ...DEFAULTS, backfillEnabled: true, backfillMaxTargets: 1 } });
        assert.equal(limited.totalGaps, 2);
        assert.equal(limited.targets.length, 1);
        assert.deepEqual(limited.commands, ['/score owner/gap-full']);

        const off = evaluateBackfill({ checks, config: { ...DEFAULTS, backfillEnabled: false }, managerReady: true });
        assert.equal(off.availability, 'disabled');
        assert.equal(off.disabledIssue.code, 'E_BACKFILL_DISABLED');
        assert.deepEqual(off.plan.commands, []);

        const noProvider = evaluateBackfill({ checks: { ...checks, integrations: [] }, config: { ...DEFAULTS, backfillEnabled: true }, managerReady: true });
        assert.equal(noProvider.availability, 'disabled');
        assert.equal(noProvider.disabledIssue.code, 'E_BACKFILL_PROVIDER_UNAVAILABLE');

        const noGaps = evaluateBackfill({ checks: { ...checks, inventory: [{ name: 'complete', installed: true }] }, config: { ...DEFAULTS, backfillEnabled: true }, managerReady: true });
        assert.equal(noGaps.availability, 'disabled');
        assert.equal(noGaps.disabledIssue.code, 'E_BACKFILL_NO_TARGETS');
    });

    await test('target catalog exposes explicit repo only for unambiguous non-monorepo packages', () => {
        const repoHome = path.join(tmp, 'repo-catalog-home');
        const repoProfile = path.join(repoHome, 'profiles', 'repop');
        write(path.join(repoProfile, 'node_modules', 'demo-pkg', 'package.json'), JSON.stringify({ name: 'demo-pkg', repository: { type: 'git', url: 'git+https://github.com/Owner/Demo.git' } }));
        write(path.join(repoProfile, 'node_modules', 'homepage-pkg', 'package.json'), JSON.stringify({ name: 'homepage-pkg', homepage: 'https://github.com/Owner/Homepage' }));
        write(path.join(repoProfile, 'node_modules', 'mono-a', 'package.json'), JSON.stringify({ name: 'mono-a', repository: { type: 'git', url: 'https://github.com/Owner/Mono.git' } }));
        write(path.join(repoProfile, 'node_modules', 'mono-b', 'package.json'), JSON.stringify({ name: 'mono-b', repository: { type: 'git', url: 'https://github.com/Owner/Mono.git' } }));
        write(path.join(repoProfile, 'node_modules', '@a/foo', 'package.json'), JSON.stringify({ name: '@a/foo', repository: { type: 'git', url: 'https://github.com/Owner/Foo.git', directory: 'packages/foo' } }));
        const catalog = buildTargetCatalog({ inventory: [{ name: 'demo-pkg' }, { name: 'homepage-pkg' }, { name: 'mono-a' }, { name: 'mono-b' }, { name: '@a/foo' }], profileDir: repoProfile, home: repoHome });
        const byId = Object.fromEntries(catalog.map((entry) => [entry.targetId, entry]));
        assert.equal(byId['pkg:demo-pkg'].repo, 'owner/demo');
        assert.equal(byId['pkg:homepage-pkg'].repo, null);
        assert.equal(byId['pkg:mono-a'].repo, null);
        assert.equal(byId['pkg:mono-b'].repo, null);
        assert.equal(byId['pkg:@a/foo'].repo, null);
    });

    await test('backfill action returns fallback commands without executing any plugin tool', async () => {
        const bfHome = path.join(tmp, 'backfill-home');
        const bfProfile = path.join(bfHome, 'profiles', 'testp');
        write(path.join(bfProfile, 'package.json'), JSON.stringify({ name: 'p', dependencies: { 'dsh-score': '0.2.41', 'demo-plugin': '1.0.0' } }));
        write(path.join(bfProfile, 'node_modules', 'dsh-score', 'package.json'), JSON.stringify({ name: 'dsh-score', version: '0.2.41' }));
        write(path.join(bfProfile, 'node_modules', 'demo-plugin', 'package.json'), JSON.stringify({ name: 'demo-plugin', version: '1.0.0', repository: { type: 'git', url: 'https://github.com/Owner/Demo.git' } }));
        const manager = {
            async listBundles() { return [
                { name: 'dsh-score', version: '0.2.41', enabled: true, installed: true, availability: 'profile', rows: [] },
                { name: 'demo-plugin', version: '1.0.0', enabled: true, installed: true, availability: 'profile', rows: [] },
            ]; },
            async listVersions() { return []; },
        };
        let scoreExecuteCalls = 0;
        const scoreTools = new Map(['score', 'score_report', 'score_badge'].map((name) => [name, { execute: async () => { scoreExecuteCalls += 1; throw new Error('must not execute'); } }]));
        const serviceProbe = (serviceName) => (serviceName === 'tools' ? { get: (toolName) => scoreTools.get(toolName) } : undefined);
        const state = createConfigState({ profile: 'testp', watchedPlugins: ['dsh-score'], updateCheckTtlSeconds: 0 }, { DSH_HOME: bfHome });
        const actions = createDashboardActions({ state, getPluginManager: () => manager, env: { DSH_HOME: bfHome, DSH_PROFILE: 'testp' }, scanState: { scan: null, checkedAt: 0 }, serviceProbe });
        const registrations = [];
        mountRoutes({ register(entry) { registrations.push(entry); return () => {}; } }, actions);
        const overviewRoute = registrations.find((entry) => entry.path === '/security-officer/api/overview');
        const actionRoute = registrations.find((entry) => entry.path === '/security-officer/api/action');
        const makeResponse = () => ({ statusCode: 0, headers: {}, body: '', writeHead(status, headers) { this.statusCode = status; this.headers = headers || {}; }, end(body) { this.body = body || ''; } });

        const overviewRes = makeResponse();
        await overviewRoute.handler({ method: 'GET' }, overviewRes);
        const overview = JSON.parse(overviewRes.body);
        const ids = overview.actions.map((action) => action.id);
        assert.ok(ids.includes('backfill'));
        assert.equal(ids.indexOf('backfill'), ids.indexOf('scan') + 1);
        const descriptor = overview.actions.find((action) => action.id === 'backfill');
        assert.deepEqual(descriptor.label, { zh: '补全安全信息', en: 'Backfill security info' });
        assert.equal(descriptor.availability, 'ready');
        assert.deepEqual(descriptor.fallbackCommands, ['/score owner/demo']);
        assert.equal(descriptor.rpc, '/security-officer/api/action');
        assert.equal(overview.checks.targetCatalog.find((entry) => entry.targetId === 'pkg:demo-plugin').repo, 'owner/demo');

        const postRes = makeResponse();
        const postReq = Readable.from([Buffer.from(JSON.stringify({ actionId: 'backfill' }))]);
        postReq.method = 'POST';
        await actionRoute.handler(postReq, postRes);
        const body = JSON.parse(postRes.body);
        assert.equal(postRes.statusCode, 200);
        assert.equal(body.ok, true);
        assert.equal(body.status, 'completed');
        assert.equal(body.summary.kind, 'backfill');
        assert.deepEqual(body.summary.commands, ['/score owner/demo']);
        assert.equal(body.summary.targets[0].repo, 'owner/demo');
        assert.deepEqual(body.summary.targets[0].missingDimensions, ['install', 'maintenance', 'documentation', 'security', 'compliance']);
        assert.equal(scoreExecuteCalls, 0);

        const offState = createConfigState({ profile: 'testp', watchedPlugins: ['dsh-score'], updateCheckTtlSeconds: 0, backfillEnabled: false }, { DSH_HOME: bfHome });
        const offActions = createDashboardActions({ state: offState, getPluginManager: () => manager, env: { DSH_HOME: bfHome, DSH_PROFILE: 'testp' }, scanState: { scan: null, checkedAt: 0 }, serviceProbe });
        const offOverview = await offActions.overview();
        const offDescriptor = offOverview.actions.find((action) => action.id === 'backfill');
        assert.equal(offDescriptor.availability, 'disabled');
        assert.equal(offDescriptor.disabledIssue.code, 'E_BACKFILL_DISABLED');
        assert.deepEqual(offDescriptor.fallbackCommands, []);
        assert.equal(scoreExecuteCalls, 0);
    });

    await test('backfill action submits /score through the host command channel for a live session', async () => {
        const bcHome = path.join(tmp, 'backfill-command-home');
        const bcProfile = path.join(bcHome, 'profiles', 'testp');
        write(path.join(bcProfile, 'package.json'), JSON.stringify({ name: 'p', dependencies: { 'dsh-score': '0.2.41', 'demo-plugin': '1.0.0' } }));
        write(path.join(bcProfile, 'node_modules', 'dsh-score', 'package.json'), JSON.stringify({ name: 'dsh-score', version: '0.2.41' }));
        write(path.join(bcProfile, 'node_modules', 'demo-plugin', 'package.json'), JSON.stringify({ name: 'demo-plugin', version: '1.0.0', repository: { type: 'git', url: 'https://github.com/Owner/Demo.git' } }));
        const manager = {
            async listBundles() { return [
                { name: 'dsh-score', version: '0.2.41', enabled: true, installed: true, availability: 'profile', rows: [] },
                { name: 'demo-plugin', version: '1.0.0', enabled: true, installed: true, availability: 'profile', rows: [] },
            ]; },
            async listVersions() { return []; },
        };
        let scoreExecuteCalls = 0;
        const scoreTools = new Map(['score', 'score_report', 'score_badge'].map((name) => [name, { execute: async () => { scoreExecuteCalls += 1; throw new Error('must not execute'); } }]));
        const serviceProbe = (serviceName) => (serviceName === 'tools' ? { get: (toolName) => scoreTools.get(toolName) } : undefined);
        const agent = { id: 'sess-1', session: {} };
        const calls = [];
        const commands = {
            find(targetAgent, name) { return targetAgent === agent && name === 'score' ? { name: 'score' } : undefined; },
            async execute(targetAgent, line, attachments, signal) { calls.push({ agent: targetAgent, line, attachments, signal }); return { commandId: 'cmd-1', result: { kind: 'success', text: 'Started background scoring job job-1 for 1 target(s).' } }; },
        };
        const agents = new Map([['sess-1', agent]]);
        const state = createConfigState({ profile: 'testp', watchedPlugins: ['dsh-score'], updateCheckTtlSeconds: 0 }, { DSH_HOME: bcHome });
        const actions = createDashboardActions({ state, getPluginManager: () => manager, env: { DSH_HOME: bcHome, DSH_PROFILE: 'testp' }, scanState: { scan: null, checkedAt: 0 }, serviceProbe, getAgents: () => agents, getCommands: () => commands });
        const registrations = [];
        mountRoutes({ register(entry) { registrations.push(entry); return () => {}; } }, actions);
        const actionRoute = registrations.find((entry) => entry.path === '/security-officer/api/action');
        const makeResponse = () => ({ statusCode: 0, headers: {}, body: '', writeHead(status, headers) { this.statusCode = status; this.headers = headers || {}; }, end(body) { this.body = body || ''; } });
        const post = async (params) => {
            const res = makeResponse();
            const req = Readable.from([Buffer.from(JSON.stringify({ actionId: 'backfill', params }))]);
            req.method = 'POST';
            await actionRoute.handler(req, res);
            return { status: res.statusCode, body: JSON.parse(res.body) };
        };
        const sent = await post({ sessionId: 'sess-1' });
        assert.equal(sent.status, 200);
        assert.equal(sent.body.ok, true);
        assert.equal(sent.body.status, 'completed');
        assert.equal(sent.body.summary.mode, 'command');
        assert.equal(sent.body.summary.command, '/score owner/demo');
        assert.equal(sent.body.summary.count, 1);
        assert.equal(calls.length, 1);
        assert.equal(calls[0].agent, agent);
        assert.equal(calls[0].line, '/score owner/demo');
        assert.deepEqual(calls[0].attachments, []);
        assert.ok(calls[0].signal);
        assert.equal(scoreExecuteCalls, 0);

        const missingSession = await post({ sessionId: 'missing' });
        assert.equal(missingSession.body.ok, false);
        assert.equal(missingSession.body.summary.mode, 'command');
        assert.equal(missingSession.body.issues[0].code, 'E_BACKFILL_SESSION_UNAVAILABLE');
        assert.equal(calls.length, 1);

        const noCommandActions = createDashboardActions({ state, getPluginManager: () => manager, env: { DSH_HOME: bcHome, DSH_PROFILE: 'testp' }, scanState: { scan: null, checkedAt: 0 }, serviceProbe, getAgents: () => agents, getCommands: () => ({ find: () => undefined, execute: commands.execute }) });
        const noCommandResult = await noCommandActions.backfill({ sessionId: 'sess-1' });
        assert.equal(noCommandResult.ok, false);
        assert.equal(noCommandResult.issues[0].code, 'E_BACKFILL_COMMAND_MISSING');
        assert.equal(scoreExecuteCalls, 0);
    });

    await test('full plugin update previews ticked updates and installs only the confirmed selection with mechanism reminder', async () => {
        const flowHome = path.join(tmp, 'flow-home');
        const flowProfile = path.join(flowHome, 'profiles', 'flowp');
        write(path.join(flowProfile, 'package.json'), JSON.stringify({ name: 'flow-profile' }));
        write(path.join(flowProfile, '.airlock', 'settings.json'), JSON.stringify({ enforcement: { unscanned: 'disable' } }));
        const calls = [];
        const bundles = [
            { name: 'upd-a', version: '1.0.0', enabled: true, installed: true, availability: 'profile', update: 'registry', source: 'upd-a@1.0.0' },
            { name: 'upd-b', version: '1.0.0', enabled: true, installed: true, availability: 'profile', update: 'registry', source: 'upd-b@1.0.0' },
            { name: 'dsh-plugin-airlock', version: '0.2.1', enabled: true, installed: true, availability: 'profile', source: 'dsh-plugin-airlock@0.2.1' },
        ];
        const manager = {
            async listBundles() { return bundles; },
            async listVersions(name) {
                if (name === 'upd-a' || name === 'upd-b') return { status: 'listed', installed: '1.0.0', registry: REGISTRY_URL, attempts: [], versions: [{ version: '1.1.0', publishedAt: '2026-01-01T00:00:00Z', tags: ['latest'], prerelease: false, bundle: true }] };
                return { status: 'refused', problem: 'not-updatable', reason: 'no versions', attempts: [] };
            },
            async updateBundle(name, version) { calls.push({ name, version }); return { from: '1.0.0', to: version, step: 'install', result: { changed: true, application: 'applied' } }; },
        };
        const env = { DSH_HOME: flowHome, DSH_PROFILE: 'flowp' };
        const config = { ...DEFAULTS, profile: 'flowp', watchedPlugins: [] };
        const preview = await runSecurityUpdate({ action: 'full', preview: true, pluginManager: manager, config, env });
        assert.equal(preview.ok, true);
        assert.equal(preview.preview, true);
        assert.equal(calls.length, 0, 'preview downloads or installs nothing');
        assert.deepEqual(preview.scan.bundles.filter((bundle) => bundle.status === 'update-available').map((bundle) => bundle.name).sort(), ['upd-a', 'upd-b']);
        assert.equal(preview.mechanisms.some((item) => item.id === 'review-after-update' && item.provider === 'dsh-plugin-airlock' && item.active === true), true);
        assert.ok(preview.mechanisms[0].message.zh.includes('审阅请求'));
        assert.deepEqual(preview.mechanisms[0].targets.sort(), ['upd-a', 'upd-b']);
        const partial = await runSecurityUpdate({ action: 'full', selected: ['upd-a'], pluginManager: manager, config, env });
        assert.equal(partial.ok, true);
        assert.deepEqual(calls, [{ name: 'upd-a', version: '1.1.0' }]);
        assert.equal(partial.updates.summary.targets, 1);
        assert.equal(partial.updates.summary.updated, 1);
        assert.deepEqual(partial.mechanisms[0].targets, ['upd-a']);
        const invalid = await runSecurityUpdate({ action: 'full', selected: 'upd-a', pluginManager: manager, config, env });
        assert.equal(invalid.ok, false);
        assert.equal(invalid.issues[0].code, 'E_INVALID_UPDATE_SELECTION');
        const badPreview = await runSecurityUpdate({ action: 'full', preview: 'true', pluginManager: manager, config, env });
        assert.equal(badPreview.ok, false);
        assert.equal(badPreview.issues[0].code, 'E_INVALID_UPDATE_PREVIEW');
        const updatePreview = await runSecurityUpdate({ action: 'update', preview: true, pluginManager: manager, config, env });
        assert.equal(updatePreview.ok, false);
        assert.equal(updatePreview.issues[0].code, 'E_INVALID_UPDATE_PREVIEW');
        assert.equal(calls.length, 1);
        write(path.join(flowProfile, '.airlock', 'settings.json'), JSON.stringify({ enforcement: { unscanned: 'flag' } }));
        const flagged = await runSecurityUpdate({ action: 'full', preview: true, pluginManager: manager, config, env });
        assert.equal(flagged.mechanisms.some((item) => item.provider === 'dsh-plugin-airlock'), false);
        write(path.join(flowProfile, '.airlock', 'settings.json'), JSON.stringify({ enforcement: { unscanned: 'disable' } }));
        const noAirlock = await runSecurityUpdate({ action: 'full', preview: true, pluginManager: { ...manager, async listBundles() { return bundles.filter((bundle) => bundle.name !== 'dsh-plugin-airlock'); } }, config, env });
        assert.equal(noAirlock.mechanisms.some((item) => item.provider === 'dsh-plugin-airlock'), false);
    });

    await test('action route previews full updates and records mechanism reminder after confirmed apply', async () => {
        const flowHome = path.join(tmp, 'flow-route-home');
        const flowProfile = path.join(flowHome, 'profiles', 'flowp');
        write(path.join(flowProfile, 'package.json'), JSON.stringify({ name: 'flow-profile' }));
        write(path.join(flowProfile, '.airlock', 'settings.json'), JSON.stringify({ enforcement: { unscanned: 'disable' } }));
        const calls = [];
        const bundles = [
            { name: 'upd-a', version: '1.0.0', enabled: true, installed: true, availability: 'profile', update: 'registry', source: 'upd-a@1.0.0' },
            { name: 'upd-b', version: '1.0.0', enabled: true, installed: true, availability: 'profile', update: 'registry', source: 'upd-b@1.0.0' },
            { name: 'dsh-plugin-airlock', version: '0.2.1', enabled: true, installed: true, availability: 'profile', source: 'dsh-plugin-airlock@0.2.1' },
        ];
        const manager = {
            async listBundles() { return bundles; },
            async listVersions(name) {
                if (name === 'upd-a' || name === 'upd-b') return { status: 'listed', installed: '1.0.0', registry: REGISTRY_URL, attempts: [], versions: [{ version: '1.1.0', publishedAt: '2026-01-01T00:00:00Z', tags: ['latest'], prerelease: false, bundle: true }] };
                return { status: 'refused', problem: 'not-updatable', reason: 'no versions', attempts: [] };
            },
            async updateBundle(name, version) { calls.push({ name, version }); return { from: '1.0.0', to: version, step: 'install', result: { changed: true, application: 'applied' } }; },
        };
        const env = { DSH_HOME: flowHome, DSH_PROFILE: 'flowp' };
        const state = createConfigState({ profile: 'flowp', watchedPlugins: [] }, env);
        const actions = createDashboardActions({ state, getPluginManager: () => manager, env, scanState: { scan: null, checkedAt: 0, pending: new Promise(() => {}) } });
        const registrations = [];
        mountRoutes({ register(entry) { registrations.push(entry); return () => {}; } }, actions);
        const actionRoute = registrations.find((entry) => entry.path === '/security-officer/api/action');
        const makeResponse = () => ({ statusCode: 0, headers: {}, body: '', writeHead(status, headers) { this.statusCode = status; this.headers = headers || {}; }, end(body) { this.body = body || ''; } });
        const post = async (payload) => {
            const req = Readable.from([Buffer.from(JSON.stringify(payload))]);
            req.method = 'POST';
            req.headers = { origin: 'http://127.0.0.1:4321', host: '127.0.0.1:4321' };
            const res = makeResponse();
            await actionRoute.handler(req, res);
            return { status: res.statusCode, body: JSON.parse(res.body) };
        };
        const preview = await Promise.race([
            post({ actionId: 'full', params: { preview: true } }),
            new Promise((resolve) => setTimeout(() => resolve({ timeout: true }), 500)),
        ]);
        assert.equal(preview.timeout, undefined, 'preview must not wait for the background overview scan');
        assert.equal(preview.status, 200);
        assert.equal(preview.body.ok, true);
        assert.equal(preview.body.summary.preview, true);
        assert.equal(calls.length, 0);
        assert.deepEqual(preview.body.data.scan.bundles.filter((bundle) => bundle.status === 'update-available').map((bundle) => bundle.name).sort(), ['upd-a', 'upd-b']);
        assert.ok(preview.body.data.mechanisms.some((item) => item.provider === 'dsh-plugin-airlock'));
        const confirmed = await post({ actionId: 'full', params: { selected: ['upd-b'] } });
        assert.equal(confirmed.status, 200);
        assert.equal(confirmed.body.ok, true);
        assert.deepEqual(calls.map((call) => call.name), ['upd-b']);
        const overview = await actions.overview();
        const fullAction = overview.actions.find((action) => action.id === 'full');
        assert.equal(fullAction.label.zh, '全面插件更新');
        assert.equal(fullAction.label.en, 'Update plugins');
        assert.equal(overview.lastUpdate.action, 'full');
        assert.ok(overview.lastUpdate.mechanisms.some((item) => item.provider === 'dsh-plugin-airlock'));
        const bad = await post({ actionId: 'full', params: { selected: 'upd-b' } });
        assert.equal(bad.body.ok, false);
        assert.equal(bad.body.issues[0].code, 'E_INVALID_UPDATE_SELECTION');
    });

    await test('client update dialog offers per-plugin checkboxes, cancel and confirmation before apply', () => {
        const code = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client.js'), 'utf8');
        assert.ok(code.includes("'updates.dialog.title': '全面插件更新'"));
        assert.ok(code.includes("type: 'checkbox'"));
        assert.ok(code.includes('preview: true'));
        assert.ok(code.includes('params: { selected, ...(updateDialog.cached === true ? { cached: true } : {}) }'));
        assert.ok(code.includes('renderMechanismNotices'));
        assert.ok(code.includes("updates.dialog.cancel"));
        assert.equal(code.includes('全面检查'), false);
    });
    await test('client update dialog renders mechanism notices and only applies ticked plugins after confirmation', async () => {
        const code = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client.js'), 'utf8');
        const mechanism = { id: 'review-after-update', provider: 'dsh-plugin-airlock', active: true, targets: ['alpha', 'beta'], message: { zh: '更新后仍需完成审阅请求。', en: 'Complete the review request after updating.' } };
        const bundles = [
            { name: 'alpha', status: 'update-available', installedVersion: '1.0.0', registry: 'https://registry.example/', latest: { version: '2.0.0' }, candidates: [{ version: '2.0.0' }, { version: '1.9.0' }], omitted: 2, attempts: [{ registry: 'https://registry.example/' }], installed: true, enabled: true },
            { name: 'beta', status: 'update-available', installedVersion: '1.0.0', sourceKind: 'git', latest: { version: '1.5.0', spec: 'git+https://github.com/acme/beta.git#abc' }, candidates: [{ version: '1.5.0' }], omitted: 0, attempts: [], installed: true, enabled: true },
        ];
        const cachedBody = {
            ok: true, schema: 'dsh-security-officer/overview@1', capturedAt: '2026-01-02T03:04:05.000Z',
            checks: {
                ok: true,
                capabilities: { summary: { plugins: 0, scannedFiles: 0, categories: {} }, scannedPlugins: [], findings: [] },
                host: { ok: true, summary: { bundles: 0, enabled: 0, missing: 0, errors: 0 }, errors: [] },
                integrations: [], fiveDimensions: { schema: 'dsh-security-officer/five-dimension-summary@2', dimensionIds: [], targets: [] },
                inventory: [], runtime: null, risk: null, decisions: [], anomalies: [], privacy: { signals: [], testUnverifiedSignals: [], testSignals: [] },
            },
            actions: [{ id: 'full', label: { zh: '全面插件更新', en: 'Update plugins' }, description: { zh: '', en: '' }, availability: 'ready', tone: 'primary', rpc: '/security-officer/api/action' }],
            lastUpdate: null, versionScan: { pending: false, checkedAt: null, ttlSeconds: 60, hasScan: false },
        };
        const storage = new Map([['dinwlooc.security-officer.overview.v2', JSON.stringify(cachedBody)]]);
        const localStorage = { getItem: (key) => (storage.has(key) ? storage.get(key) : null), setItem: (key, value) => { storage.set(key, String(value)); } };
        const actionCalls = [];
        const fetchMock = async (url, options = {}) => {
            if (String(url).includes('/security-officer/api/overview')) return { ok: true, json: async () => cachedBody };
            const payload = JSON.parse(options.body || '{}');
            actionCalls.push(payload);
            if (payload.params && payload.params.preview === true) {
                return { ok: true, json: async () => ({ ok: true, actionId: 'full', status: 'completed', summary: { preview: true, mechanisms: [mechanism] }, data: { scan: { bundles }, mechanisms: [mechanism] } }) };
            }
            return { ok: true, json: async () => ({ ok: true, actionId: 'full', status: 'completed', summary: { preview: false, mechanisms: [mechanism] }, data: { scan: { bundles }, updates: { summary: { updated: 0, failed: 1 }, updates: [{ name: 'beta', from: '1.0.0', to: '1.5.0', step: 'install', changed: false, application: 'failed', failedAt: 'registry', pendingBuilds: ['esbuild'], approvedBuilds: [], error: { code: 'stale-approval', diagnostic: 'approve build scripts' }, restore: null }] }, mechanisms: [mechanism] } }) };
        };
        let loaded = null;
        const sandbox = { window: { __ModuleLoader__: { load(config) { loaded = config; } } }, localStorage, fetch: fetchMock };
        vm.runInNewContext(code, sandbox);
        const stores = new Map();
        let currentHooks = [];
        let hookIndex = 0;
        const getStore = (key) => { if (!stores.has(key)) stores.set(key, []); return stores.get(key); };
        const reactStub = {
            Component: class Component { constructor(props) { this.props = props; } setState() {} },
            createElement: (type, props, ...children) => {
                const fullProps = { ...(props || {}), children };
                if (typeof type === 'function') {
                    if (type.prototype && type.prototype.isReactComponent) { const instance = new type(fullProps); instance.props = fullProps; return instance.render(); }
                    const previousHooks = currentHooks;
                    const previousIndex = hookIndex;
                    currentHooks = getStore(type);
                    hookIndex = 0;
                    try { return type(fullProps); } finally { currentHooks = previousHooks; hookIndex = previousIndex; }
                }
                return [type, props, ...children];
            },
            useState: (initial) => {
                const hooks = currentHooks;
                const index = hookIndex++;
                if (!(index in hooks)) hooks[index] = typeof initial === 'function' ? initial() : initial;
                const set = (value) => { hooks[index] = typeof value === 'function' ? value(hooks[index]) : value; };
                return [hooks[index], set];
            },
            useEffect: () => {},
            useCallback: (fn) => fn,
        };
        reactStub.Component.prototype.isReactComponent = {};
        const client = loaded.factory((name) => { if (name === 'react') return reactStub; throw new Error('unexpected require ' + name); });
        const tTemplate = (key) => ({
            'updates.meta.registry': 'registry:{registry}',
            'updates.meta.gitSpec': 'gitSpec:{spec}',
            'updates.meta.candidates': 'candidates:{count}:{versions}',
            'updates.meta.omitted': 'omitted:{count}',
            'updates.meta.attempts': 'attempts:{count}',
            'updates.result.failed': 'failed:{name}:{from}->{to}:{step}',
            'updates.result.failedAt': 'failedAt:{stage}',
            'updates.result.error': 'error:{error}',
            'updates.result.pendingBuilds': 'pendingBuilds:{names}',
            'updates.result.restore': 'restore:{application}',
            'updates.result.updated': 'updated:{name}:{from}->{to}:{application}',
        }[key] || key);
        const slotCalls = [];
        client.apply({ effect(fn) { fn(); }, locale: { register() {}, bind() { return tTemplate; } }, slots: { inject(namespace, fn) { fn(); }, register(meta, component) { slotCalls.push({ meta, component }); } } });
        const mainComponent = slotCalls.find((call) => call.meta.name === 'main').component;
        const panelStore = getStore('panel');
        const renderTree = () => {
            currentHooks = panelStore;
            hookIndex = 0;
            return mainComponent({ t: tTemplate });
        };
        const findAll = (node, predicate, out = []) => {
            if (Array.isArray(node)) {
                if (predicate(node)) out.push(node);
                if (typeof node[0] === 'string') {
                    for (const item of node.slice(2)) findAll(item, predicate, out);
                } else {
                    for (const item of node) findAll(item, predicate, out);
                }
            } else if (node && typeof node === 'object') {
                if (predicate(node)) out.push(node);
                if (node.children) findAll(node.children, predicate, out);
            }
            return out;
        };
        const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
        const findButton = (tree, matcher) => findAll(tree, (node) => Array.isArray(node) && node[0] === 'button' && node[1] && matcher(node))[0];
        let tree = renderTree();
        const fullButton = findAll(tree, (node) => Array.isArray(node) && node[0] === 'button' && node[1] && node[1]['data-action-id'] === 'full')[0];
        assert.ok(fullButton);
        fullButton[1].onClick();
        tree = renderTree();
        assert.equal(JSON.stringify(tree).includes('so-update-dialog'), true, 'update panel opens immediately on click');
        assert.ok(JSON.stringify(tree).includes('updates.dialog.loading'));
        await flush(); await flush();
        tree = renderTree();
        let serialized = JSON.stringify(tree);
        assert.ok(serialized.includes('so-update-dialog'));
        assert.ok(serialized.includes('so-update-mechanism'));
        assert.ok(serialized.includes('Complete the review request'));
        assert.ok(serialized.includes('registry:https://registry.example/'));
        assert.ok(serialized.includes('candidates:2:2.0.0, 1.9.0'));
        assert.ok(serialized.includes('omitted:2'));
        assert.ok(serialized.includes('attempts:1'));
        assert.ok(serialized.includes('gitSpec:git+https://github.com/acme/beta.git#abc'));
        assert.equal(actionCalls.length, 1);
        assert.deepEqual(actionCalls[0], { actionId: 'full', params: { preview: true } });
        const checkboxes = findAll(tree, (node) => Array.isArray(node) && node[0] === 'input' && node[1] && node[1].type === 'checkbox');
        assert.equal(checkboxes.length, 2);
        assert.equal(checkboxes.every((box) => box[1].checked === true), true);
        checkboxes[0][1].onChange();
        await flush();
        tree = renderTree();
        const checkboxesAfter = findAll(tree, (node) => Array.isArray(node) && node[0] === 'input' && node[1] && node[1].type === 'checkbox');
        assert.equal(checkboxesAfter[0][1].checked, false);
        assert.equal(checkboxesAfter[1][1].checked, true);
        const cancelButton = findButton(tree, (node) => node[2] === 'updates.dialog.cancel');
        assert.ok(cancelButton);
        cancelButton[1].onClick();
        await flush();
        tree = renderTree();
        assert.equal(JSON.stringify(tree).includes('so-update-dialog'), false);
        assert.equal(actionCalls.length, 1, 'cancel sends no install request');
        const fullAgain = findAll(tree, (node) => Array.isArray(node) && node[0] === 'button' && node[1] && node[1]['data-action-id'] === 'full')[0];
        fullAgain[1].onClick();
        await flush(); await flush();
        tree = renderTree();
        assert.equal(JSON.stringify(tree).includes('so-update-dialog'), true);
        assert.equal(actionCalls.length, 2);
        const boxes = findAll(tree, (node) => Array.isArray(node) && node[0] === 'input' && node[1] && node[1].type === 'checkbox');
        boxes[0][1].onChange();
        await flush();
        tree = renderTree();
        const confirmButton = findButton(tree, (node) => String(node[2] || '').includes('updates.dialog.confirm'));
        assert.ok(confirmButton);
        confirmButton[1].onClick();
        await flush(); await flush(); await flush();
        tree = renderTree();
        serialized = JSON.stringify(tree);
        assert.equal(actionCalls.length, 3);
        assert.equal(actionCalls[2].actionId, 'full');
        assert.deepEqual(actionCalls[2].params, { selected: ['beta'] });
        assert.equal(serialized.includes('so-update-dialog'), false);
        assert.ok(serialized.includes('Complete the review request'));
        assert.ok(serialized.includes('failed:beta:1.0.0->1.5.0:install'));
        assert.ok(serialized.includes('failedAt:registry'));
        assert.ok(serialized.includes('error:stale-approval: approve build scripts'));
        assert.ok(serialized.includes('pendingBuilds:esbuild'));
    });

    await test('declarative local patch weakly links review-after-update mechanisms into the update flow', async () => {
        const patchHome = path.join(tmp, 'patch-mech-home');
        const profileDir = path.join(patchHome, 'profiles', 'patchp');
        write(path.join(profileDir, 'package.json'), JSON.stringify({ name: 'patch-profile' }));
        write(path.join(patchHome, 'weak-guard', 'settings.json'), JSON.stringify({ enforcement: { unscanned: 'disable' } }));
        const env = { DSH_HOME: patchHome, DSH_PROFILE: 'patchp' };
        const conditionalPatch = {
            schema: 'dsh-officer-kit/patch@1',
            id: 'weak-review',
            officer: 'security-officer',
            targetPlugin: 'weak-guard',
            version: '1.0.0',
            display: { capabilityLabel: { zh: '更新审阅闸', en: 'Update review gate' } },
            source: { kind: 'json-file', root: 'dsh-home', relativePath: 'weak-guard/settings.json', maxBytes: 4096 },
            mechanisms: { reviewAfterUpdate: { whenPath: 'enforcement.unscanned', op: '!=', value: 'flag', effectivePath: 'enforcement.unscanned', message: { zh: '弱耦合插件提醒：更新后需完成审阅请求。', en: 'Weakly linked plugin: complete the review request after updating.' } } },
        };
        const badMissingSource = normalizeOfficerPatch({ ...conditionalPatch, id: 'bad-source', source: undefined }, { officerId: 'security-officer', existingAdapters: Object.keys(INTEGRATION_ADAPTERS) });
        assert.equal(badMissingSource.ok, false);
        assert.ok(badMissingSource.issues.some((issue) => issue.code === 'E_PATCH_MECHANISM'));
        const badUnknown = normalizeOfficerPatch({ ...conditionalPatch, id: 'bad-unknown', mechanisms: { installDisable: true } }, { officerId: 'security-officer', existingAdapters: Object.keys(INTEGRATION_ADAPTERS) });
        assert.equal(badUnknown.ok, false);
        const normalized = normalizeOfficerPatch(conditionalPatch, { officerId: 'security-officer', existingAdapters: Object.keys(INTEGRATION_ADAPTERS) });
        assert.equal(normalized.ok, true);
        assert.equal(normalized.patch.mechanisms.reviewAfterUpdate.whenPath, 'enforcement.unscanned');
        const saved = saveOfficerPatch({ officerId: 'security-officer', dirName: 'security-officer', env, input: conditionalPatch, existingAdapters: Object.keys(INTEGRATION_ADAPTERS), enabledBy: 'llm' });
        assert.equal(saved.ok, true);
        const enabled = enableOfficerPatch({ officerId: 'security-officer', existingAdapters: Object.keys(INTEGRATION_ADAPTERS), dirName: 'security-officer', env, id: 'weak-review', sha256: saved.sha256, enabledBy: 'llm', patchesEnabled: true });
        assert.equal(enabled.ok, true);
        const staticPatch = { ...conditionalPatch, id: 'weak-static', targetPlugin: 'weak-guard-static', mechanisms: { reviewAfterUpdate: true } };
        delete staticPatch.source;
        const savedStatic = saveOfficerPatch({ officerId: 'security-officer', dirName: 'security-officer', env, input: staticPatch, existingAdapters: Object.keys(INTEGRATION_ADAPTERS), enabledBy: 'llm' });
        assert.equal(savedStatic.ok, true);
        const enabledStatic = enableOfficerPatch({ officerId: 'security-officer', existingAdapters: Object.keys(INTEGRATION_ADAPTERS), dirName: 'security-officer', env, id: 'weak-static', sha256: savedStatic.sha256, enabledBy: 'llm', patchesEnabled: true });
        assert.equal(enabledStatic.ok, true);
        const manager = {
            async listBundles() {
                return [
                    { name: 'weak-guard', version: '1.0.0', enabled: true, installed: true, availability: 'profile', update: 'registry', source: 'weak-guard@1.0.0' },
                    { name: 'weak-guard-static', version: '1.0.0', enabled: true, installed: true, availability: 'profile', update: 'registry', source: 'weak-guard-static@1.0.0' },
                ];
            },
            async listVersions() { return { status: 'listed', installed: '1.0.0', registry: REGISTRY_URL, attempts: [], versions: [{ version: '1.1.0', publishedAt: '2026-01-01T00:00:00Z', tags: ['latest'], prerelease: false, bundle: true }] }; },
            async updateBundle() { throw new Error('preview must not install'); },
        };
        const config = { ...DEFAULTS, profile: 'patchp', watchedPlugins: [], patchesEnabled: true };
        const preview = await runSecurityUpdate({ action: 'full', preview: true, pluginManager: manager, config, env });
        assert.equal(preview.ok, true);
        const byProvider = new Map(preview.mechanisms.map((item) => [item.provider, item]));
        assert.equal(byProvider.get('weak-guard').source, 'patch:weak-review');
        assert.equal(byProvider.get('weak-guard').effective, 'disable');
        assert.ok(byProvider.get('weak-guard').message.zh.includes('审阅请求'));
        assert.ok(byProvider.get('weak-guard').targets.includes('weak-guard'));
        assert.ok(byProvider.has('weak-guard-static'));
        assert.ok(byProvider.get('weak-guard-static').message.en.length > 0);
        write(path.join(patchHome, 'weak-guard', 'settings.json'), JSON.stringify({ enforcement: { unscanned: 'flag' } }));
        const flagged = await runSecurityUpdate({ action: 'full', preview: true, pluginManager: manager, config, env });
        assert.equal(flagged.mechanisms.some((item) => item.provider === 'weak-guard'), false);
        assert.equal(flagged.mechanisms.some((item) => item.provider === 'weak-guard-static'), true);
        disableOfficerPatch({ dirName: 'security-officer', env, id: 'weak-static', enabledBy: 'llm' });
        const offStatic = await runSecurityUpdate({ action: 'full', preview: true, pluginManager: manager, config, env });
        assert.equal(offStatic.mechanisms.some((item) => item.provider === 'weak-guard-static'), false);
        const checks = await unifiedChecks({ pluginManager: manager, config, env });
        const patchItem = checks.integrations.find((item) => item.name === 'weak-guard');
        assert.ok(patchItem);
        assert.equal(patchItem.data.mechanisms.reviewAfterUpdate.source, 'patch:weak-review');
    });

    await test('client decision enable reports activation failure from runtime health instead of success', async () => {
        const code = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client.js'), 'utf8');
        const airlock = { name: 'dsh-plugin-airlock', installed: true, enabled: true, version: '0.2.1', compatibility: 'compatible', mode: 'matrix', adapter: { capability: 'airlock', surface: 'service+slots', rpc: ['scanInstalled', 'trust'], actions: [{ id: 'trust', rpc: 'airlock.trust', primary: true }] }, data: { available: true, reports: [] } };
        const body = (runtimeHealthy) => ({
            ok: true, schema: 'dsh-security-officer/overview@1', capturedAt: '2026-01-02T03:04:05.000Z',
            checks: {
                ok: true,
                capabilities: { summary: { plugins: 0, scannedFiles: 0, categories: {} }, scannedPlugins: [], findings: [] },
                host: { ok: true, summary: { bundles: 1, enabled: 1, missing: 0, errors: 0 }, errors: [] },
                integrations: [airlock],
                fiveDimensions: { schema: 'dsh-security-officer/five-dimension-summary@2', dimensionIds: [], targets: [] },
                inventory: [{ name: 'dsh-score', version: '0.2.44', installed: true, enabled: true, sourceKind: 'npm', availability: 'profile' }],
                runtime: {
                    schema: 'dsh-security-officer/runtime-health@1', capturedAt: '2026-01-02T03:04:05.000Z',
                    healthy: runtimeHealthy ? ['dsh-score'] : [], waiting: [], stopped: [],
                    unhealthy: runtimeHealthy ? [] : [{ name: 'dsh-score', fibers: [{ uid: 658, state: 'FAILED', error: null }], transitions: [] }],
                    summary: { plugins: 1, fibers: 1, healthy: runtimeHealthy ? 1 : 0, waiting: 0, unhealthy: runtimeHealthy ? 0 : 1, stopped: 0 },
                },
                risk: null, decisions: [{ packageName: 'dsh-score', version: '0.2.44', enabled: false, provider: 'dsh-plugin-airlock', actions: [{ id: 'trust', rpc: 'airlock.trust', primary: true }] }],
                anomalies: [], privacy: { signals: [], testUnverifiedSignals: [], testSignals: [] }, issues: [],
            },
            actions: [], lastUpdate: null, versionScan: { pending: false, checkedAt: null, ttlSeconds: 60, hasScan: false },
        });
        let current = body(false);
        let nextBody = body(false);
        let rpcCalls = 0;
        const fetchMock = async (url) => {
            if (String(url).includes('/security-officer/api/overview')) return { ok: true, json: async () => current };
            return { ok: true, json: async () => ({ ok: true }) };
        };
        const storage = new Map([['dinwlooc.security-officer.overview.v2', JSON.stringify(current)]]);
        const localStorage = { getItem: (key) => (storage.has(key) ? storage.get(key) : null), setItem: (key, value) => { storage.set(key, String(value)); } };
        let loaded = null;
        vm.runInNewContext(code, { window: { __ModuleLoader__: { load(config) { loaded = config; } } }, localStorage, fetch: fetchMock });
        const stores = new Map();
        let currentHooks = [];
        let hookIndex = 0;
        const getStore = (key) => { if (!stores.has(key)) stores.set(key, []); return stores.get(key); };
        const reactStub = {
            Component: class Component { constructor(props) { this.props = props; } setState() {} },
            createElement: (type, props, ...children) => {
                const fullProps = { ...(props || {}), children };
                if (typeof type === 'function') {
                    if (type.prototype && type.prototype.isReactComponent) { const instance = new type(fullProps); instance.props = fullProps; return instance.render(); }
                    const previousHooks = currentHooks;
                    const previousIndex = hookIndex;
                    currentHooks = getStore(type);
                    hookIndex = 0;
                    try { return type(fullProps); } finally { currentHooks = previousHooks; hookIndex = previousIndex; }
                }
                return [type, props, ...children];
            },
            useState: (initial) => {
                const hooks = currentHooks;
                const index = hookIndex++;
                if (!(index in hooks)) hooks[index] = typeof initial === 'function' ? initial() : initial;
                const set = (value) => { hooks[index] = typeof value === 'function' ? value(hooks[index]) : value; };
                return [hooks[index], set];
            },
            useEffect: () => {},
            useCallback: (fn) => fn,
        };
        reactStub.Component.prototype.isReactComponent = {};
        const client = loaded.factory((name) => { if (name === 'react') return reactStub; throw new Error('unexpected require ' + name); });
        const slotCalls = [];
        const t = (key) => (key === 'decisions.actionFailed' ? 'decisionFailed:{name}:{message}' : key === 'decisions.activationUnhealthy' ? 'activationFailed:{state}' : key);
        client.apply({
            effect(fn) { fn(); },
            locale: { register() {}, bind() { return t; } },
            connection: { rpc: { call: async () => { rpcCalls += 1; current = nextBody; return { ok: true, value: { ok: true } }; } } },
            slots: { inject(namespace, fn) { fn(); }, register(meta, component) { slotCalls.push({ meta, component }); } },
        });
        const panelStore = getStore('panel');
        const mainComponent = slotCalls.find((call) => call.meta.name === 'main').component;
        const renderTree = () => {
            currentHooks = panelStore;
            hookIndex = 0;
            return mainComponent({ t });
        };
        const findAll = (node, predicate, out = []) => {
            if (Array.isArray(node)) {
                if (predicate(node)) out.push(node);
                if (typeof node[0] === 'string') {
                    for (const item of node.slice(2)) findAll(item, predicate, out);
                } else {
                    for (const item of node) findAll(item, predicate, out);
                }
            } else if (node && typeof node === 'object') {
                if (predicate(node)) out.push(node);
                if (node.children) findAll(node.children, predicate, out);
            }
            return out;
        };
        const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
        let tree = renderTree();
        let trustButton = findAll(tree, (node) => Array.isArray(node) && node[0] === 'button' && node[2] === 'decisions.approve')[0];
        assert.ok(trustButton, 'decision approve action is rendered');
        trustButton[1].onClick();
        await flush(); await flush(); await flush();
        tree = renderTree();
        let serialized = JSON.stringify(tree);
        assert.equal(rpcCalls, 1);
        assert.ok(serialized.includes('decisionFailed:dsh-score:activationFailed:FAILED'), 'failed activation is reported instead of success');
        assert.equal(serialized.includes('decisions.trustOk'), false);
        nextBody = body(true);
        trustButton = findAll(tree, (node) => Array.isArray(node) && node[0] === 'button' && node[2] === 'decisions.approve')[0];
        trustButton[1].onClick();
        await flush(); await flush(); await flush();
        tree = renderTree();
        serialized = JSON.stringify(tree);
        assert.equal(rpcCalls, 2);
        assert.ok(serialized.includes('decisions.trustOk'));
        assert.equal(serialized.includes('activationFailed:FAILED'), false);
    });

    await test('update activation failure rolls back, persists failure and ack route clears anomalies', async () => {
        const failHome = path.join(tmp, 'update-failure-home');
        const env = { DSH_HOME: failHome, DSH_PROFILE: 'testp' };
        const calls = { update: [], remove: [], install: [] };
        let runtimeBody = { unhealthy: [] };
        const manager = {
            async listBundles() { return [{ name: 'upd', version: '1.0.0', enabled: true, installed: true, availability: 'profile', update: 'registry', source: 'upd@1.0.0' }]; },
            async listVersions() { return { status: 'listed', installed: '1.0.0', registry: REGISTRY_URL, attempts: [], omitted: 0, versions: [{ version: '1.5.0', publishedAt: '2026-01-04T00:00:00Z', tags: ['latest'], prerelease: false, bundle: true }] }; },
            async updateBundle(name, version, options) {
                calls.update.push({ name, version, options });
                runtimeBody = { unhealthy: [{ name, fibers: [{ uid: 1, state: 'FAILED', error: 'boom' }], transitions: [] }] };
                return { from: '1.0.0', to: version, step: 'install', result: { changed: true, application: 'applied', stage: 'install', target: name, version } };
            },
            async removeBundle(name) { calls.remove.push(name); },
            async installBundle(spec, options) { calls.install.push({ spec, options }); return { result: { changed: true, application: 'applied' } }; },
        };
        const scanState = { scan: null, checkedAt: 0 };
        const result = await runSecurityUpdate({ action: 'update', pluginManager: manager, config: {}, env, runtimeProvider: () => runtimeBody, scanState });
        assert.equal(result.ok, true);
        const entry = result.updates.updates[0];
        assert.equal(entry.rolledBack, true);
        assert.equal(entry.failureReason, 'activation-failed');
        assert.deepEqual(calls.remove, ['upd']);
        assert.deepEqual(calls.install, [{ spec: 'upd@1.0.0', options: { enabled: true, registry: REGISTRY_URL } }]);
        assert.equal(result.updates.summary.updated, 0);
        assert.equal(result.updates.summary.failed, 1);
        assert.equal(result.updates.summary.rolledBack, 1);
        assert.equal(scanState.scan.bundles.find((bundle) => bundle.name === 'upd').status, 'update-available');
        const stored = JSON.parse(fs.readFileSync(path.join(failHome, 'security-officer', 'update-failures.json'), 'utf8'));
        assert.equal(stored.schema, 'dsh-security-officer/update-failures@1');
        assert.equal(stored.failures.length, 1);
        assert.equal(stored.failures[0].name, 'upd');
        assert.equal(stored.failures[0].rolledBack, true);
        assert.equal(stored.failures[0].reason, 'activation-failed');
        const runtimeAfter = () => ({ unhealthy: [] });
        const checks = await unifiedChecks({ pluginManager: manager, env, runtimeProvider: runtimeAfter, config: {} });
        const anomaly = checks.anomalies.find((item) => item.provider === 'security-officer' && item.packageName === 'upd');
        assert.ok(anomaly, 'failure anomaly is surfaced');
        assert.equal(anomaly.actions[0].id, 'ack-update-failure');
        assert.equal(anomaly.actions[0].body.failureId, stored.failures[0].id);
        assert.equal(anomaly.actions[0].primary, true);
        assert.equal(anomaly.level, 'review');
        const state = createConfigState({ watchedPlugins: [] }, env);
        const actions = createDashboardActions({ state, getPluginManager: () => manager, env, runtimeProvider: runtimeAfter });
        const registrations = [];
        mountRoutes({ register(entry) { registrations.push(entry); return () => {}; } }, actions);
        const ackRoute = registrations.find((entry) => entry.path === '/security-officer/api/update-failures/ack');
        assert.ok(ackRoute, 'ack route is mounted');
        const makeResponse = () => ({ statusCode: 0, headers: {}, body: '', writeHead(status, headers) { this.statusCode = status; this.headers = headers || {}; }, end(body) { this.body = body || ''; } });
        const ackRes = makeResponse();
        const ackReq = Readable.from([Buffer.from(JSON.stringify({ failureId: stored.failures[0].id }))]);
        ackReq.method = 'POST';
        await ackRoute.handler(ackReq, ackRes);
        assert.equal(ackRes.statusCode, 200);
        assert.deepEqual(JSON.parse(ackRes.body), { ok: true });
        const checksAfter = await unifiedChecks({ pluginManager: manager, env, runtimeProvider: runtimeAfter, config: {} });
        assert.equal(checksAfter.anomalies.some((item) => item.provider === 'security-officer' && item.packageName === 'upd'), false);
        const missingRes = makeResponse();
        const missingReq = Readable.from([Buffer.from(JSON.stringify({ failureId: stored.failures[0].id }))]);
        missingReq.method = 'POST';
        await ackRoute.handler(missingReq, missingRes);
        assert.equal(missingRes.statusCode, 404);
        const missingBody = JSON.parse(missingRes.body);
        assert.equal(missingBody.ok, false);
        assert.ok(Array.isArray(missingBody.issues) && missingBody.issues.length > 0);
    });

    await test('host restore success is treated as rolled back without a second rollback and still records the failure', async () => {
        const homeDir = path.join(tmp, 'update-restore-home');
        const env = { DSH_HOME: homeDir, DSH_PROFILE: 'testp' };
        const calls = { remove: [], install: [] };
        const manager = {
            async listBundles() { return [{ name: 'upd', version: '1.0.0', enabled: true, installed: true, availability: 'profile', update: 'registry', source: 'upd@1.0.0' }]; },
            async listVersions() { return { status: 'listed', installed: '1.0.0', registry: REGISTRY_URL, attempts: [], omitted: 0, versions: [{ version: '1.5.0', publishedAt: '2026-01-04T00:00:00Z', tags: ['latest'], prerelease: false, bundle: true }] }; },
            async updateBundle(name, version) { return { from: '1.0.0', to: version, step: 'install', result: { changed: true, application: 'applied', target: name }, restore: { changed: true, application: 'applied' } }; },
            async removeBundle(name) { calls.remove.push(name); },
            async installBundle(spec, options) { calls.install.push({ spec, options }); return { result: { changed: true, application: 'applied' } }; },
        };
        const runtimeProvider = () => ({ unhealthy: [{ name: 'upd', fibers: [{ state: 'FAILED' }] }] });
        const result = await runSecurityUpdate({ action: 'update', pluginManager: manager, config: {}, env, runtimeProvider, scanState: { scan: null, checkedAt: 0 } });
        const entry = result.updates.updates[0];
        assert.equal(entry.rolledBack, true);
        assert.equal(entry.rollbackError, null);
        assert.deepEqual(calls.remove, []);
        assert.deepEqual(calls.install, []);
        assert.equal(result.updates.summary.updated, 0);
        assert.equal(result.updates.summary.rolledBack, 1);
        const stored = JSON.parse(fs.readFileSync(path.join(homeDir, 'security-officer', 'update-failures.json'), 'utf8'));
        assert.equal(stored.failures.length, 1);
        assert.equal(stored.failures[0].rolledBack, true);
        const checks = await unifiedChecks({ pluginManager: manager, env, runtimeProvider: () => ({ unhealthy: [] }), config: {} });
        assert.ok(checks.anomalies.some((item) => item.provider === 'security-officer' && item.packageName === 'upd'));
    });

    await test('failed rollback keeps rolledBack false and records rollbackError in the anomaly', async () => {
        const homeDir = path.join(tmp, 'update-rollback-fail-home');
        const env = { DSH_HOME: homeDir, DSH_PROFILE: 'testp' };
        const manager = {
            async listBundles() { return [
                { name: 'upd', version: '1.0.0', enabled: true, installed: true, availability: 'profile', update: 'registry', source: 'upd@1.0.0' },
                { name: 'gitpkg', version: '1.0.0', enabled: true, installed: true, availability: 'profile', update: 'git', source: 'git+https://github.com/acme/gitpkg.git#old' },
            ]; },
            async listVersions() { return { status: 'listed', installed: '1.0.0', registry: REGISTRY_URL, attempts: [], omitted: 0, versions: [{ version: '1.5.0', publishedAt: '2026-01-04T00:00:00Z', tags: ['latest'], prerelease: false, bundle: true }] }; },
            async updateBundle(name, version) { return { from: '1.0.0', to: version, step: 'install', result: { changed: true, application: 'applied', target: name } }; },
            async removeBundle() {},
            async installBundle(spec) { if (spec.startsWith('upd@')) throw new Error('install boom'); return { result: { changed: true, application: 'applied' } }; },
        };
        const pluginMarket = {
            async listIndexes() { return [{ url: 'https://market.example/index.json' }]; },
            async search(url, query) {
                if (query.text !== 'gitpkg') return { entries: [] };
                return { entries: [{ name: 'gitpkg', versions: [{ version: '1.1.0', update: true, compatibility: { compatible: true }, install: { spec: 'git+https://github.com/acme/gitpkg.git#new' }, publishTimestamp: 1767225600 }] }] };
            },
        };
        const runtimeProvider = () => ({ unhealthy: [{ name: 'upd', fibers: [{ state: 'FAILED' }] }, { name: 'gitpkg', fibers: [{ state: 'error' }] }] });
        const result = await runSecurityUpdate({ action: 'update', pluginManager: manager, pluginMarket, config: {}, env, runtimeProvider, scanState: { scan: null, checkedAt: 0 }, selected: ['upd', 'gitpkg'] });
        const updEntry = result.updates.updates.find((entry) => entry.name === 'upd');
        assert.equal(updEntry.rolledBack, false);
        assert.ok(updEntry.rollbackError, 'rollback error is recorded on the entry');
        assert.match(String(updEntry.rollbackError.diagnostic || ''), /install boom/);
        const gitEntry = result.updates.updates.find((entry) => entry.name === 'gitpkg');
        assert.equal(gitEntry.rolledBack, true);
        assert.equal(result.updates.summary.rolledBack, 1);
        assert.equal(result.updates.summary.failed, 2);
        const stored = JSON.parse(fs.readFileSync(path.join(homeDir, 'security-officer', 'update-failures.json'), 'utf8'));
        const updFailure = stored.failures.find((failure) => failure.name === 'upd');
        assert.equal(updFailure.rolledBack, false);
        assert.ok(updFailure.rollbackError);
        const checks = await unifiedChecks({ pluginManager: manager, env, runtimeProvider: () => ({ unhealthy: [] }), config: {} });
        const updAnomaly = checks.anomalies.find((item) => item.provider === 'security-officer' && item.packageName === 'upd');
        assert.ok(updAnomaly);
        assert.ok(updAnomaly.reasons.some((reason) => String(reason).includes('rollback failed')));
    });

    await test('client renders the ack update-failure button and posts the failureId to the ack route', async () => {
        const code = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client.js'), 'utf8');
        const makeBody = (hasAnomaly) => ({
            ok: true, schema: 'dsh-security-officer/overview@1', capturedAt: '2026-01-02T03:04:05.000Z',
            checks: {
                ok: true,
                capabilities: { summary: { plugins: 0, scannedFiles: 0, categories: {} }, scannedPlugins: [], findings: [] },
                host: { ok: true, summary: { bundles: 1, enabled: 1, missing: 0, errors: 0 }, errors: [] },
                integrations: [],
                fiveDimensions: { schema: 'dsh-security-officer/five-dimension-summary@2', dimensionIds: [], targets: [] },
                inventory: [{ name: 'upd', version: '1.5.0', installed: true, enabled: true, sourceKind: 'npm', availability: 'profile' }],
                runtime: { schema: 'dsh-security-officer/runtime-health@1', capturedAt: '2026-01-02T03:04:05.000Z', healthy: [], waiting: [], stopped: [], unhealthy: [], summary: { plugins: 0, fibers: 0, healthy: 0, waiting: 0, unhealthy: 0, stopped: 0 } },
                risk: null, decisions: [],
                anomalies: hasAnomaly ? [{ packageName: 'upd', version: '1.5.0', level: 'review', checkedAt: '2026-01-02T03:00:00.000Z', reasons: ['activation-failed'], summary: '1.0.0 → 1.5.0 · activation-failed · rolled back', enabled: true, provider: 'security-officer', actions: [{ id: 'ack-update-failure', route: '/security-officer/api/update-failures/ack', body: { failureId: 'upd-failure-1' }, primary: true }] }] : [],
                privacy: { signals: [], testUnverifiedSignals: [], testSignals: [] }, issues: [],
            },
            actions: [], lastUpdate: null, versionScan: { pending: false, checkedAt: null, ttlSeconds: 60, hasScan: false },
        });
        let current = makeBody(true);
        const fetchCalls = [];
        const fetchMock = async (url, options) => {
            fetchCalls.push({ url: String(url), options });
            if (String(url).includes('/security-officer/api/overview')) return { ok: true, json: async () => current };
            if (String(url).includes('/security-officer/api/update-failures/ack')) { current = makeBody(false); return { ok: true, json: async () => ({ ok: true }) }; }
            return { ok: true, json: async () => ({ ok: true }) };
        };
        const storage = new Map([['dinwlooc.security-officer.overview.v2', JSON.stringify(current)]]);
        const localStorage = { getItem: (key) => (storage.has(key) ? storage.get(key) : null), setItem: (key, value) => { storage.set(key, String(value)); } };
        let loaded = null;
        vm.runInNewContext(code, { window: { __ModuleLoader__: { load(config) { loaded = config; } } }, localStorage, fetch: fetchMock });
        const stores = new Map();
        let currentHooks = [];
        let hookIndex = 0;
        const getStore = (key) => { if (!stores.has(key)) stores.set(key, []); return stores.get(key); };
        const reactStub = {
            Component: class Component { constructor(props) { this.props = props; } setState() {} },
            createElement: (type, props, ...children) => {
                const fullProps = { ...(props || {}), children };
                if (typeof type === 'function') {
                    if (type.prototype && type.prototype.isReactComponent) { const instance = new type(fullProps); instance.props = fullProps; return instance.render(); }
                    const previousHooks = currentHooks;
                    const previousIndex = hookIndex;
                    currentHooks = getStore(type);
                    hookIndex = 0;
                    try { return type(fullProps); } finally { currentHooks = previousHooks; hookIndex = previousIndex; }
                }
                return [type, props, ...children];
            },
            useState: (initial) => {
                const hooks = currentHooks;
                const index = hookIndex++;
                if (!(index in hooks)) hooks[index] = typeof initial === 'function' ? initial() : initial;
                const set = (value) => { hooks[index] = typeof value === 'function' ? value(hooks[index]) : value; };
                return [hooks[index], set];
            },
            useEffect: () => {},
            useCallback: (fn) => fn,
        };
        reactStub.Component.prototype.isReactComponent = {};
        const client = loaded.factory((name) => { if (name === 'react') return reactStub; throw new Error('unexpected require ' + name); });
        const slotCalls = [];
        const t = (key) => key;
        client.apply({
            effect(fn) { fn(); },
            locale: { register() {}, bind() { return t; } },
            connection: { rpc: { call: async () => ({ ok: true, value: { ok: true } }) } },
            slots: { inject(namespace, fn) { fn(); }, register(meta, component) { slotCalls.push({ meta, component }); } },
        });
        const panelStore = getStore('panel');
        const mainComponent = slotCalls.find((call) => call.meta.name === 'main').component;
        const renderTree = () => { currentHooks = panelStore; hookIndex = 0; return mainComponent({ t }); };
        const findAll = (node, predicate, out = []) => {
            if (Array.isArray(node)) {
                if (predicate(node)) out.push(node);
                if (typeof node[0] === 'string') { for (const item of node.slice(2)) findAll(item, predicate, out); } else { for (const item of node) findAll(item, predicate, out); }
            } else if (node && typeof node === 'object') {
                if (predicate(node)) out.push(node);
                if (node.children) findAll(node.children, predicate, out);
            }
            return out;
        };
        const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
        let tree = renderTree();
        let ackButton = findAll(tree, (node) => Array.isArray(node) && node[0] === 'button' && node[2] === 'decisions.ackUpdateFailure')[0];
        assert.ok(ackButton, 'ack button is rendered for a security-officer anomaly');
        assert.equal(ackButton[1].disabled, false);
        ackButton[1].onClick();
        await flush(); await flush(); await flush();
        const ackCall = fetchCalls.find((call) => call.url.includes('/security-officer/api/update-failures/ack'));
        assert.ok(ackCall, 'ack route was called');
        assert.equal(ackCall.options.method, 'POST');
        assert.equal(JSON.parse(ackCall.options.body).failureId, 'upd-failure-1');
        tree = renderTree();
        const serialized = JSON.stringify(tree);
        assert.equal(serialized.includes('decisions.actionFailed'), false, 'acknowledgement does not report an error');
        assert.equal(findAll(tree, (node) => Array.isArray(node) && node[0] === 'button' && node[2] === 'decisions.ackUpdateFailure').length, 0);
    });
    await test('delayed host-side disable after update is detected as activation failure and rolled back', async () => {
        const homeDir = path.join(tmp, 'update-delayed-disable-home');
        const env = { DSH_HOME: homeDir, DSH_PROFILE: 'testp' };
        const calls = { remove: [], install: [] };
        let enabled = true;
        const manager = {
            async listBundles() { return [{ name: 'upd', version: '1.0.0', enabled, installed: true, availability: 'profile', update: 'registry', source: 'upd@1.0.0' }]; },
            async listVersions() { return { status: 'listed', installed: '1.0.0', registry: REGISTRY_URL, attempts: [], omitted: 0, versions: [{ version: '1.5.0', publishedAt: '2026-01-04T00:00:00Z', tags: ['latest'], prerelease: false, bundle: true }] }; },
            async updateBundle(name, version) {
                setTimeout(() => { enabled = false; }, 150);
                return { from: '1.0.0', to: version, step: 'install', result: { changed: true, application: 'applied', target: name } };
            },
            async removeBundle(name) { calls.remove.push(name); },
            async installBundle(spec, options) { calls.install.push({ spec, options }); enabled = true; return { result: { changed: true, application: 'applied' } }; },
        };
        const runtimeProvider = () => ({ unhealthy: [] });
        const result = await runSecurityUpdate({ action: 'update', pluginManager: manager, config: {}, env, runtimeProvider, scanState: { scan: null, checkedAt: 0 } });
        const entry = result.updates.updates[0];
        assert.equal(entry.rolledBack, true);
        assert.equal(entry.failureReason, 'activation-failed');
        assert.deepEqual(calls.remove, ['upd']);
        assert.deepEqual(calls.install, [{ spec: 'upd@1.0.0', options: { enabled: true, registry: REGISTRY_URL } }]);
        assert.equal(enabled, true);
        const stored = JSON.parse(fs.readFileSync(path.join(homeDir, 'security-officer', 'update-failures.json'), 'utf8'));
        assert.equal(stored.failures.length, 1);
        assert.equal(stored.failures[0].rolledBack, true);
    });

    await test('delayed runtime unhealthy fiber after update is detected and rolled back', async () => {
        const homeDir = path.join(tmp, 'update-delayed-unhealthy-home');
        const env = { DSH_HOME: homeDir, DSH_PROFILE: 'testp' };
        const calls = { remove: [], install: [] };
        const manager = {
            async listBundles() { return [{ name: 'upd', version: '1.0.0', enabled: true, installed: true, availability: 'profile', update: 'registry', source: 'upd@1.0.0' }]; },
            async listVersions() { return { status: 'listed', installed: '1.0.0', registry: REGISTRY_URL, attempts: [], omitted: 0, versions: [{ version: '1.5.0', publishedAt: '2026-01-04T00:00:00Z', tags: ['latest'], prerelease: false, bundle: true }] }; },
            async updateBundle(name, version) { return { from: '1.0.0', to: version, step: 'install', result: { changed: true, application: 'applied', target: name } }; },
            async removeBundle(name) { calls.remove.push(name); },
            async installBundle(spec, options) { calls.install.push({ spec, options }); return { result: { changed: true, application: 'applied' } }; },
        };
        let runtimeCalls = 0;
        const runtimeProvider = () => { runtimeCalls += 1; return runtimeCalls < 4 ? { unhealthy: [] } : { unhealthy: [{ name: 'upd', fibers: [{ state: 'FAILED' }] }] }; };
        const result = await runSecurityUpdate({ action: 'update', pluginManager: manager, config: {}, env, runtimeProvider, scanState: { scan: null, checkedAt: 0 } });
        const entry = result.updates.updates[0];
        assert.equal(entry.rolledBack, true);
        assert.equal(entry.failureReason, 'activation-failed');
        assert.ok(runtimeCalls >= 4);
        assert.deepEqual(calls.remove, ['upd']);
        assert.deepEqual(calls.install, [{ spec: 'upd@1.0.0', options: { enabled: true, registry: REGISTRY_URL } }]);
        const stored = JSON.parse(fs.readFileSync(path.join(homeDir, 'security-officer', 'update-failures.json'), 'utf8'));
        assert.equal(stored.failures.length, 1);
        assert.equal(stored.failures[0].rolledBack, true);
    });
    await test('updateAgent config key defaults to host and rejects unknown agents', async () => {
        const state = createConfigState({ profile: 'testp', updateCheckTtlSeconds: 0 }, { DSH_HOME: path.join(tmp, 'ua-config-home') });
        assert.equal(state.config.updateAgent, 'host');
        assert.deepEqual(describeUpdateAgents().map((item) => item.id).sort(), ['aupdate', 'host']);
        const rejected = state.set('updateAgent', 'nope');
        assert.equal(rejected.ok, false);
        const accepted = state.set('updateAgent', 'aupdate');
        assert.equal(accepted.ok, true);
        assert.equal(accepted.value, 'aupdate');
        assert.equal(state.config.updateAgent, 'aupdate');
    });
    await test('aupdate adapter normalizes persisted settings, plan, history and failures', async () => {
        const uaHome = path.join(tmp, 'ua-aupdate-home');
        write(path.join(uaHome, 'aupdate-settings.json'), JSON.stringify({ enabled: true, autoApply: true, scheduleMode: 'hours', everyHours: 6, exclude: ['left-pkg'], allowMajor: false }));
        write(path.join(uaHome, 'aupdate-lastrun.json'), JSON.stringify({ at: '2026-12-29T20:00:00.000Z', status: 'checked', checked: 5, updates: [{ name: 'alpha', from: '1.0.0', to: '2.0.0' }], installed: [], reload: 'none' }));
        write(path.join(uaHome, 'aupdate-history.json'), JSON.stringify({ entries: [{ at: '2026-12-28T10:00:00.000Z', name: 'beta', from: '1.0.0', to: '1.1.0', profile: 'testp', rolledBack: false }, { at: '2026-12-27T10:00:00.000Z', name: 'gamma', from: '1.0.0', to: '1.2.0', profile: 'testp', rolledBack: true }] }));
        write(path.join(uaHome, 'aupdate-failures.json'), JSON.stringify({ entries: [{ key: 'delta@3.0.0', at: '2026-12-29T19:00:00.000Z' }] }));
        const aggregated = await collectUpdateAgents({ selected: 'aupdate', env: { DSH_HOME: uaHome }, home: uaHome, bundles: [], capturedAt: '2026-12-30T00:00:00.000Z' });
        assert.equal(aggregated.schema, 'dsh-security-officer/update-agents@1');
        assert.equal(aggregated.selected, 'aupdate');
        assert.deepEqual(aggregated.events, { select: 'update-agent-select', refresh: 'update-agent-refresh' });
        assert.equal(aggregated.agents[0].id, 'aupdate');
        assert.equal(aggregated.agents[0].available, true);
        assert.equal(aggregated.agents[0].maturity, 'experimental');
        assert.equal(aggregated.agents[0].origin, 'adapter');
        assert.equal(aggregated.tasks.length, 1);
        const task = aggregated.tasks[0];
        assert.equal(task.agent, 'aupdate');
        assert.equal(task.enabled, true);
        assert.equal(task.schedule.mode, 'hours');
        assert.equal(task.schedule.delayMinutes, 360);
        assert.equal(task.schedule.autoApply, true);
        assert.ok(task.nextRunAt);
        assert.equal(task.lastRunAt, '2026-12-29T20:00:00.000Z');
        assert.equal(task.lastResult.status, 'checked');
        assert.deepEqual(task.lastResult.updates, [{ name: 'alpha', from: '1.0.0', to: '2.0.0' }]);
        assert.deepEqual(task.details.exclude, ['left-pkg']);
        assert.deepEqual(aggregated.items.map((item) => item.key), ['alpha@2.0.0']);
        assert.equal(aggregated.items[0].status, 'reported');
        assert.equal(aggregated.items[0].agents.includes('aupdate'), true);
        assert.equal(aggregated.records.length, 2);
        assert.equal(aggregated.records.find((record) => record.name === 'gamma').status, 'rolled-back');
        assert.equal(aggregated.failures.length, 1);
        assert.equal(aggregated.failures[0].name, 'delta');
        assert.equal(aggregated.failures[0].version, '3.0.0');
        const hostAgent = aggregated.agents.find((agent) => agent.id === 'host');
        assert.equal(hostAgent.available, false);
        assert.ok(aggregated.issues.some((issue) => issue.code === 'E_UPDATE_AGENT_HOST_UNAVAILABLE'));
    });
    await test('update agents aggregate dedupes the same name@to across host and aupdate', async () => {
        const uaHome = path.join(tmp, 'ua-aupdate-home');
        const manager = { async listBundles() { return []; } };
        const hostScan = { ok: true, schema: 'dsh-security-officer/update-scan@1', bundles: [
            { name: 'alpha', installedVersion: '1.0.0', status: 'update-available', latest: { version: '2.0.0' } },
            { name: 'omega', installedVersion: '1.0.0', status: 'update-available', latest: { version: '3.0.0' } },
        ] };
        const merged = await collectUpdateAgents({ selected: 'host', pluginManager: manager, hostScan, env: { DSH_HOME: uaHome }, home: uaHome, bundles: [], capturedAt: '2026-12-30T00:00:00.000Z' });
        assert.deepEqual(merged.items.map((item) => item.key).sort(), ['alpha@2.0.0', 'omega@3.0.0']);
        const shared = merged.items.find((item) => item.key === 'alpha@2.0.0');
        assert.deepEqual(shared.agents, ['host', 'aupdate']);
        assert.equal(shared.details.length, 2);
        assert.equal(merged.agents[0].id, 'host');
        assert.equal(merged.summary.plans, 2);
        assert.equal(merged.summary.autoTasks, 1);
    });

    await test('aupdate adapter degrades on corrupt state files and unknown selection falls back to host', async () => {
        const brokenHome = path.join(tmp, 'ua-broken-home');
        write(path.join(brokenHome, 'aupdate-settings.json'), '{not json');
        const broken = await collectUpdateAgents({ selected: 'aupdate', env: { DSH_HOME: brokenHome }, home: brokenHome, bundles: [], capturedAt: '2026-12-30T00:00:00.000Z' });
        const agent = broken.agents.find((item) => item.id === 'aupdate');
        assert.equal(agent.installed, true);
        assert.equal(agent.available, true);
        assert.ok(broken.issues.some((issue) => issue.code === 'E_UPDATE_AGENT_AUPDATE_UNREADABLE'));
        const fallback = await collectUpdateAgents({ selected: 'nope', env: { DSH_HOME: brokenHome }, home: brokenHome, bundles: [], capturedAt: '2026-12-30T00:00:00.000Z' });
        assert.equal(fallback.selected, 'host');
        const emptyHome = path.join(tmp, 'ua-empty-home');
        const missing = await collectUpdateAgents({ selected: 'aupdate', env: { DSH_HOME: emptyHome }, home: emptyHome, bundles: [], capturedAt: '2026-12-30T00:00:00.000Z' });
        const unavailable = missing.agents.find((item) => item.id === 'aupdate');
        assert.equal(unavailable.available, false);
        assert.ok(missing.issues.some((issue) => issue.code === 'E_UPDATE_AGENT_UNAVAILABLE'));
    });
    await test('update agent switch action persists selection and shows up in overview and read model', async () => {
        const uaHome = path.join(tmp, 'ua-route-home');
        const state = createConfigState({ profile: 'testp', updateCheckTtlSeconds: 0 }, { DSH_HOME: uaHome });
        const actions = createDashboardActions({ state, getPluginManager: () => undefined, envProvider: () => ({ DSH_HOME: uaHome }), scanState: { scan: null, checkedAt: 0 } });
        const registrations = [];
        mountRoutes({ register(entry) { registrations.push(entry); return () => {}; } }, actions);
        const actionRoute = registrations.find((entry) => entry.path === '/security-officer/api/action');
        const readModelRoute = registrations.find((entry) => entry.path === '/security-officer/api/read-model');
        assert.ok(actionRoute && readModelRoute);
        const makeResponse = () => ({ statusCode: 0, headers: {}, body: '', writeHead(status, headers) { this.statusCode = status; this.headers = headers || {}; }, end(body) { this.body = body || ''; } });
        const post = async (body) => {
            const req = Readable.from([Buffer.from(JSON.stringify(body))]);
            req.method = 'POST';
            const res = makeResponse();
            await actionRoute.handler(req, res);
            return { status: res.statusCode, body: JSON.parse(res.body) };
        };
        const bad = await post({ actionId: 'update-agent-select', params: { agentId: 'nope' } });
        assert.equal(bad.status, 200);
        assert.equal(bad.body.ok, false);
        assert.equal(bad.body.issues[0].code, 'E_UPDATE_AGENT_UNKNOWN');
        const good = await post({ actionId: 'update-agent-select', params: { agentId: 'aupdate' } });
        assert.equal(good.body.ok, true);
        assert.equal(state.config.updateAgent, 'aupdate');
        const refreshed = await post({ actionId: 'update-agent-refresh', params: {} });
        assert.equal(refreshed.body.ok, true);
        const overview = await actions.overview();
        assert.equal(overview.updateAgents.selected, 'aupdate');
        assert.equal(overview.updateAgents.agents[0].id, 'aupdate');
        const rmRes = makeResponse();
        await readModelRoute.handler({ method: 'GET' }, rmRes);
        const model = JSON.parse(rmRes.body);
        assert.ok(model.sections['security.updateAgents']);
        assert.equal(model.sections['security.updateAgents'].data.selected, 'aupdate');
    });
    await test('client update agent card renders agents, deduped items and auto task details and switches agent', async () => {
        const code = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client.js'), 'utf8');
        const updateAgents = {
            schema: 'dsh-security-officer/update-agents@1', capturedAt: '2026-12-30T00:00:00.000Z', selected: 'host',
            events: { select: 'update-agent-select', refresh: 'update-agent-refresh' },
            agents: [
                { id: 'host', kind: 'host', maturity: 'stable', origin: 'builtin', label: { zh: '宿主插件管理器', en: 'Host plugin manager' }, description: { zh: '', en: '' }, installed: true, version: null, available: true, pending: false, observedAt: '2026-12-30T00:00:00.000Z', source: null, error: null, selected: true, counts: {} },
                { id: 'aupdate', kind: 'third-party', maturity: 'experimental', origin: 'adapter', label: { zh: 'dsh-aupdate', en: 'dsh-aupdate' }, description: { zh: '只读', en: 'read only' }, installed: true, version: '1.1.0', available: true, pending: false, observedAt: '2026-12-30T00:00:00.000Z', source: null, error: null, selected: false, counts: {} },
            ],
            items: [{ key: 'alpha@2.0.0', name: 'alpha', from: '1.0.0', to: '2.0.0', status: 'update-available', agents: ['host', 'aupdate'], details: [] }],
            tasks: [{ key: 'aupdate:scheduled-update', agent: 'aupdate', taskId: 'scheduled-update', title: { zh: '定时检查与自动更新', en: 'Scheduled check and auto-update' }, enabled: true, schedule: { mode: 'hours', everyHours: 6, delayMinutes: 360 }, nextRunAt: '2026-12-30T06:00:00.000Z', lastRunAt: '2026-12-29T20:00:00.000Z', lastResult: { status: 'checked', checked: 5, installed: ['x'] }, details: { exclude: ['left-pkg'] }, sources: ['aupdate'] }],
            records: [{ at: '2026-12-28T10:00:00.000Z', name: 'beta', from: '1.0.0', to: '1.1.0', status: 'installed', agent: 'aupdate' }],
            failures: [{ key: 'delta@3.0.0', name: 'delta', version: '3.0.0', at: '2026-12-29T19:00:00.000Z', agent: 'aupdate' }],
            summary: { agents: 2, selected: 'host', selectedAvailable: true, plans: 1, autoTasks: 1, records: 1, failures: 1 }, issues: [],
        };
        const cachedBody = {
            ok: true, schema: 'dsh-security-officer/overview@1', capturedAt: '2026-12-30T00:00:00.000Z', updateAgents,
            checks: { ok: true, capabilities: { summary: { plugins: 0, scannedFiles: 0, categories: {} }, scannedPlugins: [], findings: [] }, host: { ok: true, summary: { bundles: 0, enabled: 0, missing: 0, errors: 0 }, errors: [] }, integrations: [], fiveDimensions: { schema: 'dsh-security-officer/five-dimension-summary@2', dimensionIds: [], targets: [] }, inventory: [], runtime: null, risk: null, decisions: [], anomalies: [], privacy: { signals: [], testUnverifiedSignals: [], testSignals: [] } },
            actions: [], lastUpdate: null, versionScan: { pending: false, checkedAt: null, ttlSeconds: 60, hasScan: false },
        };
        const storage = new Map([['dinwlooc.security-officer.overview.v2', JSON.stringify(cachedBody)]]);
        const localStorage = { getItem: (key) => (storage.has(key) ? storage.get(key) : null), setItem: (key, value) => { storage.set(key, String(value)); } };
        const actionCalls = [];
        const fetchMock = async (url, options = {}) => {
            if (String(url).includes('/security-officer/api/overview')) return { ok: true, json: async () => cachedBody };
            const payload = JSON.parse(options.body || '{}');
            actionCalls.push(payload);
            return { ok: true, json: async () => ({ ok: true, actionId: payload.actionId, status: 'completed', summary: {}, data: {} }) };
        };
        let loaded = null;
        vm.runInNewContext(code, { window: { __ModuleLoader__: { load(config) { loaded = config; } } }, localStorage, fetch: fetchMock });
        const stores = new Map();
        let currentHooks = [];
        let hookIndex = 0;
        const getStore = (key) => { if (!stores.has(key)) stores.set(key, []); return stores.get(key); };
        const reactStub = {
            Component: class Component { constructor(props) { this.props = props; } setState() {} },
            createElement: (type, props, ...children) => {
                const fullProps = { ...(props || {}), children };
                if (typeof type === 'function') {
                    if (type.prototype && type.prototype.isReactComponent) { const instance = new type(fullProps); instance.props = fullProps; return instance.render(); }
                    const previousHooks = currentHooks;
                    const previousIndex = hookIndex;
                    currentHooks = getStore(type);
                    hookIndex = 0;
                    try { return type(fullProps); } finally { currentHooks = previousHooks; hookIndex = previousIndex; }
                }
                return [type, props, ...children];
            },
            useState: (initial) => { const hooks = currentHooks; const index = hookIndex++; if (!(index in hooks)) hooks[index] = typeof initial === 'function' ? initial() : initial; const set = (value) => { hooks[index] = typeof value === 'function' ? value(hooks[index]) : value; }; return [hooks[index], set]; },
            useEffect: () => {},
            useCallback: (fn) => fn,
        };
        reactStub.Component.prototype.isReactComponent = {};
        const client = loaded.factory((name) => { if (name === 'react') return reactStub; throw new Error('unexpected require ' + name); });
        const tTemplate = (key) => ({ 'updateAgents.taskSchedule': 'schedule:{schedule}', 'updateAgents.taskNext': 'next:{time}', 'updateAgents.taskLast': 'last:{time}', 'updateAgents.taskResult': 'result:{status}:{checked}:{installed}', 'updateAgents.taskExclude': 'exclude:{list}', 'updateAgents.sources': 'sources:{agents}', 'updateAgents.noticeSelect': 'switched:{agent}', 'updateAgents.noticeSelectFailed': 'failed:{message}' }[key] || key);
        const slotCalls = [];
        client.apply({ effect(fn) { fn(); }, locale: { register() {}, bind() { return tTemplate; } }, slots: { inject(namespace, fn) { fn(); }, register(meta, component) { slotCalls.push({ meta, component }); } } });
        const mainComponent = slotCalls.find((call) => call.meta.name === 'main').component;
        const panelStore = getStore('panel');
        const renderTree = () => { currentHooks = panelStore; hookIndex = 0; return mainComponent({ t: tTemplate }); };
        const findAll = (node, predicate, out = []) => {
            if (Array.isArray(node)) {
                if (predicate(node)) out.push(node);
                if (typeof node[0] === 'string') { for (const item of node.slice(2)) findAll(item, predicate, out); }
                else { for (const item of node) findAll(item, predicate, out); }
            } else if (node && typeof node === 'object') {
                if (predicate(node)) out.push(node);
                if (node.children) findAll(node.children, predicate, out);
            }
            return out;
        };
        const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
        let tree = renderTree();
        let serialized = JSON.stringify(tree);
        assert.ok(serialized.includes('updateAgents.title'));
        assert.ok(serialized.includes('Host plugin manager'));
        assert.ok(serialized.includes('dsh-aupdate'));
        assert.ok(serialized.includes('updateAgents.experimental'));
        assert.ok(serialized.includes('so-int-state'));
        assert.ok(serialized.includes('alpha'));
        assert.ok(serialized.includes('sources:host, aupdate'));
        assert.ok(serialized.includes('schedule:every 6h'));
        assert.ok(serialized.includes('next:2026-12-30T06:00:00.000Z'));
        assert.ok(serialized.includes('last:2026-12-29T20:00:00.000Z'));
        assert.ok(serialized.includes('result:checked:5:1'));
        assert.ok(serialized.includes('exclude:left-pkg'));
        const switchButton = findAll(tree, (node) => Array.isArray(node) && node[0] === 'button' && node[2] === 'updateAgents.switch')[0];
        assert.ok(switchButton);
        switchButton[1].onClick();
        await flush(); await flush();
        tree = renderTree();
        serialized = JSON.stringify(tree);
        assert.equal(actionCalls.length, 1);
        assert.deepEqual(actionCalls[0], { actionId: 'update-agent-select', params: { agentId: 'aupdate' } });
        assert.ok(serialized.includes('switched:aupdate'));
        const agentCard = findAll(tree, (node) => Array.isArray(node) && node[0] === 'div' && node[1] && typeof node[1].className === 'string' && node[1].className.indexOf('so-card so-collapsible') === 0)[0];
        assert.ok(agentCard, 'update agent card is a collapsible card');
        assert.equal(agentCard[1].className.includes('is-open'), false, 'update agent card is collapsed by default');
        const agentToggle = findAll(agentCard, (node) => Array.isArray(node) && node[0] === 'button' && node[1] && node[1]['aria-expanded'] === false)[0];
        assert.ok(agentToggle);
        agentToggle[1].onClick();
        tree = renderTree();
        const agentCardOpen = findAll(tree, (node) => Array.isArray(node) && node[0] === 'div' && node[1] && typeof node[1].className === 'string' && node[1].className.indexOf('so-card so-collapsible') === 0)[0];
        assert.equal(agentCardOpen[1].className.includes('is-open'), true, 'toggling expands the update agent card');
    });
    await test('notices keep a silent baseline, report new decisions/anomalies/updates and stop after ack', async () => {
        const nHome = path.join(tmp, 'notice-home');
        const env = { DSH_HOME: nHome };
        const baseChecks = { decisions: [{ packageName: 'alpha', version: '1.0.0', provider: 'airlock', level: 'review' }], anomalies: [] };
        const first = evaluateNotices({ checks: baseChecks, scan: null, env });
        assert.equal(first.schema, 'dsh-security-officer/notices@1');
        assert.equal(first.baseline, true);
        assert.equal(first.pending.length, 0);
        const nextChecks = { decisions: [...baseChecks.decisions, { packageName: 'beta', version: '2.0.0', provider: 'airlock', level: 'review' }], anomalies: [{ packageName: 'dsh-defend', version: '0.5.3', reasons: ['scanner missing'] }] };
        const scan = { bundles: [{ name: 'gamma', status: 'update-available', installedVersion: '1.0.0', latest: { version: '1.1.0' } }] };
        const second = evaluateNotices({ checks: nextChecks, scan, env });
        assert.equal(second.baseline, false);
        assert.deepEqual(second.pending.map((item) => item.kind).sort(), ['anomaly', 'decision', 'update']);
        const target = second.pending.find((item) => item.kind === 'decision' && String(item.text.zh).includes('beta'));
        assert.ok(target);
        assert.equal(ackNotice(target.id, env).ok, true);
        assert.equal(ackNotice('', env).ok, false);
        const third = evaluateNotices({ checks: nextChecks, scan, env });
        assert.equal(third.pending.some((item) => item.id === target.id), false);
        assert.equal(third.pending.length, 2);
    });

    await test('config route writes a key, notices route serves pending notices and cached full preview/apply uses the cached scan', async () => {
        const uaHome = path.join(tmp, 'cached-full-home');
        const state = createConfigState({ profile: 'testp', updateCheckTtlSeconds: 0 }, { DSH_HOME: uaHome });
        const calls = { listBundles: 0, listVersions: 0, updateBundle: [] };
        const manager = {
            async listBundles() { calls.listBundles += 1; return [{ name: 'upd', version: '1.0.0', enabled: true, installed: true, availability: 'profile', update: 'registry', source: 'upd@1.0.0' }]; },
            async listVersions() { calls.listVersions += 1; return { status: 'listed', registry: REGISTRY_URL, attempts: [], omitted: 0, versions: [{ version: '1.5.0', bundle: true, prerelease: false }] }; },
            async updateBundle(name, version) { calls.updateBundle.push({ name, version }); return { from: '1.0.0', to: version, step: 'install', result: { changed: true, application: 'applied', target: name } }; },
        };
        const cachedScan = { ok: true, schema: 'dsh-security-officer/update-scan@1', capturedAt: '2026-12-30T00:00:00.000Z', bundles: [{ name: 'upd', installedVersion: '1.0.0', status: 'update-available', latest: { version: '1.5.0' } }], summary: { totalBundles: 1, updatable: 1, updateAvailable: 1, upToDate: 0, refused: 0, needsSpec: 0, skipped: 0 }, issues: [] };
        const scanState = { scan: cachedScan, checkedAt: Date.now() };
        const actions = createDashboardActions({ state, getPluginManager: () => manager, getPluginMarket: () => undefined, envProvider: () => ({ DSH_HOME: uaHome }), runtimeProvider: () => ({ unhealthy: [] }), scanState });
        const registrations = [];
        mountRoutes({ register(entry) { registrations.push(entry); return () => {}; } }, actions);
        const routeOf = (p) => registrations.find((entry) => entry.path === p);
        const makeResponse = () => ({ statusCode: 0, headers: {}, body: '', writeHead(status, headers) { this.statusCode = status; this.headers = headers || {}; }, end(body) { this.body = body || ''; } });
        const post = async (route, body) => { const req = Readable.from([Buffer.from(JSON.stringify(body))]); req.method = 'POST'; const res = makeResponse(); await route.handler(req, res); return { status: res.statusCode, body: JSON.parse(res.body) }; };
        const get = async (route) => { const res = makeResponse(); await route.handler({ method: 'GET' }, res); return { status: res.statusCode, body: JSON.parse(res.body) }; };
        const overview = await actions.overview();
        assert.ok(Array.isArray(overview.config));
        assert.equal(overview.config.find((field) => field.key === 'updateAgent').value, 'host');
        const saved = await post(routeOf('/security-officer/api/config'), { key: 'updateAgent', value: 'aupdate' });
        assert.equal(saved.status, 200);
        assert.equal(saved.body.ok, true);
        assert.equal(state.config.updateAgent, 'aupdate');
        assert.ok(Array.isArray(saved.body.fields));
        const rejected = await post(routeOf('/security-officer/api/config'), { key: 'updateAgent', value: 'nope' });
        assert.equal(rejected.status, 400);
        assert.equal(rejected.body.ok, false);
        const noticesRes = await get(routeOf('/security-officer/api/notices'));
        assert.equal(noticesRes.status, 200);
        assert.equal(noticesRes.body.schema, 'dsh-security-officer/notices@1');
        assert.ok(Array.isArray(noticesRes.body.pending));
        const ackRes = await post(routeOf('/security-officer/api/notices/ack'), { id: 'decision|airlock|upd|1.0.0' });
        assert.equal(ackRes.status, 200);
        assert.equal(ackRes.body.ok, true);
        const preview = await post(routeOf('/security-officer/api/action'), { actionId: 'full', params: { preview: true } });
        assert.equal(preview.body.ok, true);
        assert.equal(preview.body.data.cached, true);
        assert.equal(preview.body.data.scan.bundles[0].latest.version, '1.5.0');
        if (scanState.pending) await scanState.pending;
        const applied = await post(routeOf('/security-officer/api/action'), { actionId: 'full', params: { selected: ['upd'], cached: true } });
        assert.equal(applied.body.ok, true);
        assert.deepEqual(calls.updateBundle, [{ name: 'upd', version: '1.5.0' }]);
        assert.equal(applied.body.data.cached, true);
    });

    await test('client shows a collapsed config card below local patches and a host-Toast notice overlay', () => {
        const code = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client.js'), 'utf8');
        assert.ok(code.includes("require('@deepseek-ai/dsh-client-ui-primitives')"));
        assert.ok(code.includes('officerShell.NoticeOverlay'));
        assert.ok(code.includes('/security-officer/api/notices'));
        assert.ok(code.includes('/security-officer/api/notices/ack'));
        assert.ok(code.includes("name: 'shell.overlay'"));
        const patchesAt = code.indexOf("safeCard('patches', t('patches.title'), patchesCard)");
        const configAt = code.indexOf("safeCard('config', t('config.title'), configCard)");
        assert.ok(patchesAt > 0 && configAt > patchesAt, 'config card renders below the local patches card');
        assert.ok(code.includes('function ConfigCard(props)'));
        assert.ok(code.includes('props && props.defaultOpen === true'), 'config card is collapsed by default');
        assert.ok(code.includes("'config.title': '配置'"));
        assert.ok(code.includes("'updates.dialog.cachedHint'"));
    });
    await test('client update agent card only appears for an available linked agent, sits above anomalies and starts collapsed', () => {
        const code = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client.js'), 'utf8');
        assert.ok(code.includes("agent.kind === 'third-party' && agent.available === true"));
        assert.ok(code.includes('linkedAgents.length === 0 ? null'));
        assert.ok(code.includes('const [updateAgentsOpen, setUpdateAgentsOpen] = react.useState(false);'));
        assert.ok(code.includes("so-card so-collapsible' + (updateAgentsOpen ? ' is-open' : '')"));
        const agentIdx = code.indexOf("safeCard('update-agents', t('updateAgents.title'), updateAgentCard)");
        const anomaliesIdx = code.indexOf("safeCard('anomalies', t('anomalies.title'), anomaliesCard)");
        assert.ok(agentIdx > 0 && anomaliesIdx > agentIdx, 'update agent card sits above the anomalies card');
        assert.ok(anomaliesIdx - agentIdx < 200, 'no other card between update agents and anomalies');
    });
    await test('dsh-aupdate is linked into the matrix through a read-only file collector', async () => {
        assert.equal(DEFAULTS.watchedPlugins.includes('dsh-aupdate'), true);
        assert.equal(INTEGRATION_ADAPTERS['dsh-aupdate'].mode, 'matrix');
        assert.equal(INTEGRATION_ADAPTERS['dsh-aupdate'].maturity, 'experimental');
        assert.equal(INTEGRATION_ADAPTERS['dsh-aupdate'].collector, 'aupdate');
        const mHome = path.join(tmp, 'matrix-aupdate-home');
        write(path.join(mHome, 'aupdate-settings.json'), JSON.stringify({ enabled: true, scheduleMode: 'daily', dailyAt: '04:30', autoApply: true }));
        write(path.join(mHome, 'aupdate-lastrun.json'), JSON.stringify({ at: '2026-12-29T20:00:00.000Z', status: 'done', checked: 4, updates: [{ name: 'alpha', from: '1.0.0', to: '2.0.0' }], installed: [] }));
        const data = collectIntegrationData('dsh-aupdate', { env: { DSH_HOME: mHome } });
        assert.equal(data.available, true);
        assert.equal(data.installed, true);
        assert.equal(data.autoTasks, 1);
        assert.equal(data.schedule.mode, 'daily');
        assert.equal(data.schedule.dailyAt, '04:30');
        assert.equal(data.records, 0);
        assert.equal(data.failures, 0);
        assert.equal(data.items.length, 1);
        assert.equal(data.items[0].name, 'alpha');
        const described = describeIntegration({ name: 'dsh-aupdate', bundle: { name: 'dsh-aupdate', version: '1.1.0', enabled: true, installed: true, availability: 'profile' }, runtime: { healthy: ['dsh-aupdate'], waiting: [], unhealthy: [], stopped: [] }, serviceProbe: () => undefined, env: { DSH_HOME: mHome }, profileDir: null });
        assert.equal(described.mode, 'matrix');
        assert.equal(described.compatibility, 'compatible');
        assert.equal(described.adapter.capability, 'updater');
        assert.equal(described.adapter.maturity, 'experimental');
        assert.equal(described.data.available, true);
        const emptyHome = path.join(tmp, 'matrix-aupdate-empty');
        const missing = describeIntegration({ name: 'dsh-aupdate', bundle: null, runtime: null, serviceProbe: () => undefined, env: { DSH_HOME: emptyHome }, profileDir: null });
        assert.equal(missing.compatibility, 'missing');
        assert.equal(missing.data, null);
    });
    await test('recovery decisions only attribute update-caused failures and skip switches, gatekeepers and version gates', async () => {
        const rHome = path.join(tmp, 'recovery-home');
        const now = new Date('2026-12-30T03:00:00.000Z');
        const records = [
            { at: '2026-12-30T02:00:00.000Z', name: 'dsh-score', from: '0.2.43', to: '0.2.44', status: 'installed' },
            { at: '2026-12-30T02:05:00.000Z', name: 'held-pkg', from: '1.0.0', to: '1.1.0', status: 'installed' },
            { at: '2026-12-30T02:06:00.000Z', name: 'gate-pkg', from: '1.0.0', to: '1.1.0', status: 'installed' },
            { at: '2026-12-30T02:07:00.000Z', name: 'quiet-pkg', from: '1.0.0', to: '1.1.0', status: 'installed' },
            { at: '2026-12-30T02:10:00.000Z', name: 'back-pkg', from: '1.0.0', to: '1.1.0', status: 'rolled-back' },
            { at: '2026-12-29T01:00:00.000Z', name: 'old-pkg', from: '1.0.0', to: '1.1.0', status: 'installed' },
        ];
        const runtime = { unhealthy: [
            { name: 'dsh-score', fibers: [{ state: 'FAILED', error: null }] },
            { name: 'held-pkg', fibers: [{ state: 'FAILED' }] },
            { name: 'gate-pkg', fibers: [{ state: 'FAILED' }] },
            { name: 'quiet-pkg', fibers: [{ state: 'ACTIVE' }] },
            { name: 'back-pkg', fibers: [{ state: 'FAILED' }] },
            { name: 'old-pkg', fibers: [{ state: 'FAILED' }] },
        ] };
        const bundles = [
            { name: 'dsh-score', enabled: true },
            { name: 'held-pkg', enabled: false },
            { name: 'gate-pkg', enabled: true, error: { code: 'incompatible-version' } },
            { name: 'quiet-pkg', enabled: true },
            { name: 'back-pkg', enabled: true },
            { name: 'old-pkg', enabled: true },
        ];
        const decisions = findRecoveryDecisions({ records, runtime, bundles, env: { DSH_HOME: rHome }, now, windowHours: 24 });
        assert.deepEqual(decisions.map((item) => item.key), ['dsh-score@0.2.44@2026-12-30T02:00:00.000Z']);
        assert.equal(decisions[0].from, '0.2.43');
        assert.equal(decisions[0].actions[0].id, 'recover-approve');
        assert.equal(decisions[0].actions[1].id, 'recover-dismiss');
        assert.equal(decisions[0].evidence.fibers[0].state, 'FAILED');
        recordRecovery({ schema: 'dsh-security-officer/recovery@1', key: 'dsh-score@0.2.44@2026-12-30T02:00:00.000Z', name: 'dsh-score', from: '0.2.43', to: '0.2.44', ok: true }, { DSH_HOME: rHome });
        assert.deepEqual(findRecoveryDecisions({ records, runtime, bundles, env: { DSH_HOME: rHome }, now, windowHours: 24 }), []);
    });

    await test('fallback recovery rolls back through host pluginManager and reports failures with diagnostics', async () => {
        const calls = { remove: [], install: [] };
        const manager = {
            async removeBundle(name) { calls.remove.push(name); },
            async installBundle(spec, options) { calls.install.push({ spec, options }); return { result: { changed: true, application: 'applied' } }; },
        };
        const target = { key: 'dsh-score@0.2.44', name: 'dsh-score', from: '0.2.43', to: '0.2.44' };
        const ok = await recoverUpdate({ pluginManager: manager, target, now: new Date('2026-12-30T03:00:00.000Z'), runtimeProvider: () => ({ unhealthy: [] }) });
        assert.equal(ok.ok, true);
        assert.deepEqual(calls.remove, ['dsh-score']);
        assert.deepEqual(calls.install, [{ spec: 'dsh-score@0.2.43', options: { enabled: true } }]);
        const stillBad = await recoverUpdate({ pluginManager: manager, target, runtimeProvider: () => ({ unhealthy: [{ name: 'dsh-score' }] }) });
        assert.equal(stillBad.ok, false);
        assert.equal(stillBad.issues[0].code, 'E_RECOVERY_FAILED');
        const failedInstall = await recoverUpdate({ pluginManager: { async removeBundle() {}, async installBundle() { return { result: { application: 'failed', error: { code: 'install-failed' } } }; } }, target });
        assert.equal(failedInstall.ok, false);
        assert.equal(failedInstall.detail.code, 'install-failed');
        const noHost = await recoverUpdate({ pluginManager: null, target });
        assert.equal(noHost.ok, false);
        assert.equal(noHost.issues[0].code, 'E_RECOVERY_HOST_UNAVAILABLE');
    });

    await test('recovery config keys default to decisions with a 24h window and validate', async () => {
        assert.equal(DEFAULTS.recoveryEnabled, true);
        assert.equal(DEFAULTS.recoveryWindowHours, 24);
        assert.equal(DEFAULTS.recoveryAutoApprove, false);
        const state = createConfigState({ profile: 'testp', updateCheckTtlSeconds: 0 }, { DSH_HOME: path.join(tmp, 'recovery-config-home') });
        assert.equal(state.set('recoveryEnabled', false).ok, true);
        assert.equal(state.config.recoveryEnabled, false);
        assert.equal(state.set('recoveryEnabled', 'yes').ok, false);
        assert.equal(state.set('recoveryWindowHours', 168).ok, true);
        assert.equal(state.set('recoveryWindowHours', 169).ok, false);
        assert.equal(state.set('recoveryWindowHours', 0).ok, false);
        assert.equal(state.set('recoveryAutoApprove', true).ok, true);
        assert.equal(state.config.recoveryAutoApprove, true);
        assert.equal(state.set('recoveryAutoApprove', 'yes').ok, false);
    });

    await test('overview offers a pending rollback decision and auto-approves only when recoveryAutoApprove is on', async () => {
        const recHome = path.join(tmp, 'recovery-route-home');
        write(path.join(recHome, 'aupdate-history.json'), JSON.stringify({ entries: [{ at: new Date(Date.now() - 3600000).toISOString(), name: 'dsh-score', from: '0.2.43', to: '0.2.44', profile: 'desktop', rolledBack: false }] }));
        const calls = { remove: [], install: [] };
        let unhealthy = [{ name: 'dsh-score', fibers: [{ state: 'FAILED' }] }];
        const manager = {
            async listBundles() { return [{ name: 'dsh-score', version: '0.2.44', enabled: true, installed: true, availability: 'profile' }]; },
            async listVersions() { return { status: 'listed', versions: [], attempts: [], omitted: 0, registry: REGISTRY_URL }; },
            async removeBundle(name) { calls.remove.push(name); },
            async installBundle(spec, options) { calls.install.push({ spec, options }); unhealthy = []; return { result: { changed: true, application: 'applied' } }; },
        };
        const state = createConfigState({ profile: 'testp', watchedPlugins: [], updateCheckTtlSeconds: 0 }, { DSH_HOME: recHome });
        const actions = createDashboardActions({ state, getPluginManager: () => manager, envProvider: () => ({ DSH_HOME: recHome }), runtimeProvider: () => ({ unhealthy }), scanState: { scan: null, checkedAt: 0 } });
        const registrations = [];
        mountRoutes({ register(entry) { registrations.push(entry); return () => {}; } }, actions);
        const actionRoute = registrations.find((entry) => entry.path === '/security-officer/api/action');
        evaluateNotices({ checks: { decisions: [], anomalies: [] }, scan: null, env: { DSH_HOME: recHome } });
        const overview = await actions.overview();
        assert.equal(overview.recovery.schema, 'dsh-security-officer/recovery@1');
        assert.equal(overview.recovery.enabled, true);
        assert.equal(overview.recovery.autoApprove, false);
        assert.equal(overview.recovery.decisions.length, 1);
        assert.equal(overview.recovery.decisions[0].name, 'dsh-score');
        await new Promise((resolve) => setTimeout(resolve, 30));
        assert.equal(calls.install.length, 0, 'a pending decision is not executed without approval');
        assert.equal(readRecoveryRecords({ DSH_HOME: recHome }).length, 0);
        const preNotices = evaluateNotices({ checks: { decisions: [], anomalies: [], inventory: [{ name: 'dsh-score', enabled: true }], runtime: { unhealthy } }, scan: null, env: { DSH_HOME: recHome } });
        assert.ok(preNotices.pending.some((item) => item.kind === 'recovery' && String(item.text.zh).includes('更新引入未激活：dsh-score 0.2.44')));
        const req = Readable.from([Buffer.from(JSON.stringify({ actionId: 'recover', params: { name: 'dsh-score' } }))]);
        req.method = 'POST';
        const res = { statusCode: 0, headers: {}, body: '', writeHead(status, headers) { this.statusCode = status; this.headers = headers || {}; }, end(body) { this.body = body || ''; } };
        await actionRoute.handler(req, res);
        const manual = JSON.parse(res.body);
        assert.equal(manual.ok, true);
        assert.deepEqual(calls.install, [{ spec: 'dsh-score@0.2.43', options: { enabled: true } }]);
        const records = readRecoveryRecords({ DSH_HOME: recHome });
        assert.equal(records.length, 1);
        assert.equal(records[0].ok, true);
        const autoHome = path.join(tmp, 'recovery-auto-home');
        write(path.join(autoHome, 'aupdate-history.json'), JSON.stringify({ entries: [{ at: new Date(Date.now() - 3600000).toISOString(), name: 'dsh-score', from: '0.2.43', to: '0.2.44', profile: 'desktop', rolledBack: false }] }));
        const autoCalls = { install: [] };
        let autoUnhealthy = [{ name: 'dsh-score', fibers: [{ state: 'FAILED' }] }];
        const autoManager = {
            async listBundles() { return [{ name: 'dsh-score', version: '0.2.44', enabled: true, installed: true, availability: 'profile' }]; },
            async listVersions() { return { status: 'listed', versions: [], attempts: [], omitted: 0, registry: REGISTRY_URL }; },
            async removeBundle() {},
            async installBundle(spec, options) { autoCalls.install.push({ spec, options }); autoUnhealthy = []; return { result: { changed: true, application: 'applied' } }; },
        };
        const autoState = createConfigState({ profile: 'testp', watchedPlugins: [], updateCheckTtlSeconds: 0, recoveryAutoApprove: true }, { DSH_HOME: autoHome });
        const autoActions = createDashboardActions({ state: autoState, getPluginManager: () => autoManager, envProvider: () => ({ DSH_HOME: autoHome }), runtimeProvider: () => ({ unhealthy: autoUnhealthy }), scanState: { scan: null, checkedAt: 0 } });
        await autoActions.overview();
        for (let i = 0; i < 20 && readRecoveryRecords({ DSH_HOME: autoHome }).length === 0; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
        assert.equal(readRecoveryRecords({ DSH_HOME: autoHome }).length, 1);
        assert.deepEqual(autoCalls.install, [{ spec: 'dsh-score@0.2.43', options: { enabled: true } }]);
    });

    await test('client shows recovery decisions inside the pending decisions card, not the update card', () => {
        const code = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client.js'), 'utf8');
        assert.equal(code.includes('const recoveryNode'), false, 'the update card no longer carries a recovery block');
        assert.ok(code.includes('const recoveryDecisions = data.recovery && Array.isArray(data.recovery.decisions)'));
        assert.ok(code.includes('decisions.length === 0 && recoveryDecisions.length === 0'));
        assert.ok(code.includes("...recoveryDecisions.map((decision) => h('div', { className: 'so-int so-int-node'"));
        assert.ok(code.includes("recoveryAction('recover', String(decision.name))"));
        assert.ok(code.includes("recoveryAction('recover-dismiss', String(decision.name))"));
        assert.ok(code.includes("'recovery.decision': '更新引入未激活：{name} {from} → {to}'"));
        assert.ok(code.includes("'recovery.approve'"));
        assert.ok(code.includes("'recovery.dismiss'"));
        const cardAt = code.indexOf('const decisionsCard =');
        const recAt = code.indexOf('...recoveryDecisions.map(');
        assert.ok(cardAt > 0 && recAt > cardAt, 'recovery decision rows live inside the pending decisions card');
        const updateCardAt = code.indexOf('const updateCard = h(');
        const recoveryHelpersAt = code.indexOf('const recoveryAction =');
        assert.ok(updateCardAt > 0 && recoveryHelpersAt > updateCardAt);
        assert.equal(code.slice(updateCardAt, recoveryHelpersAt).includes('recovery'), false, 'the update card carries no recovery rows');
    });
    await test('recovery result notices only fire when the installed version agrees with the outcome', async () => {
        const nHome = path.join(tmp, 'recovery-notice-home');
        evaluateNotices({ checks: { decisions: [], anomalies: [], inventory: [], runtime: null }, scan: null, env: { DSH_HOME: nHome } });
        recordRecovery({ schema: 'dsh-security-officer/recovery@1', key: 'dsh-score@0.2.44@t1', name: 'dsh-score', from: '0.2.43', to: '0.2.44', attemptedAt: '2026-12-30T01:00:00.000Z', action: 'rollback', ok: true }, { DSH_HOME: nHome });
        const stale = evaluateNotices({ checks: { decisions: [], anomalies: [], inventory: [{ name: 'dsh-score', version: '0.2.44', enabled: true }], runtime: null }, scan: null, env: { DSH_HOME: nHome } });
        assert.equal(stale.pending.some((item) => item.kind === 'recovery'), false, 'a stale success record must not notify while the newer version is installed');
        const good = evaluateNotices({ checks: { decisions: [], anomalies: [], inventory: [{ name: 'dsh-score', version: '0.2.43', enabled: true }], runtime: null }, scan: null, env: { DSH_HOME: nHome } });
        assert.ok(good.pending.some((item) => item.kind === 'recovery' && String(item.text.zh).includes('已自动回退 dsh-score 0.2.44 → 0.2.43')));
        recordRecovery({ schema: 'dsh-security-officer/recovery@1', key: 'other@2.0.0@t2', name: 'other', from: '1.0.0', to: '2.0.0', attemptedAt: '2026-12-30T01:05:00.000Z', action: 'rollback', ok: false }, { DSH_HOME: nHome });
        const failedOn = evaluateNotices({ checks: { decisions: [], anomalies: [], inventory: [{ name: 'other', version: '2.0.0', enabled: true }], runtime: null }, scan: null, env: { DSH_HOME: nHome } });
        assert.ok(failedOn.pending.some((item) => item.kind === 'recovery' && String(item.text.zh).includes('自动回退未完成：other 2.0.0')));
        const failedOff = evaluateNotices({ checks: { decisions: [], anomalies: [], inventory: [{ name: 'other', version: '1.0.0', enabled: true }], runtime: null }, scan: null, env: { DSH_HOME: nHome } });
        assert.equal(failedOff.pending.some((item) => item.kind === 'recovery' && String(item.text.zh).includes('other')), false);
    });
    await test('pending recovery decision notices persist and repeat after the snooze window until handled', async () => {
        const sHome = path.join(tmp, 'decision-snooze-home');
        const emptyChecks = { decisions: [], anomalies: [], inventory: [], runtime: null };
        evaluateNotices({ checks: emptyChecks, scan: null, env: { DSH_HOME: sHome } });
        write(path.join(sHome, 'aupdate-history.json'), JSON.stringify({ entries: [{ at: new Date().toISOString(), name: 'dsh-score', from: '0.2.43', to: '0.2.44', profile: 'desktop', rolledBack: false }] }));
        const checks = { decisions: [], anomalies: [], inventory: [{ name: 'dsh-score', version: '0.2.44', enabled: true }], runtime: { unhealthy: [{ name: 'dsh-score', fibers: [{ state: 'FAILED' }] }] } };
        const t0 = Date.now();
        const first = evaluateNotices({ checks, scan: null, env: { DSH_HOME: sHome }, now: t0, remindMinutes: 30 });
        const decision = first.pending.find((item) => item.kind === 'recovery');
        assert.ok(decision);
        const decisionId = decision.id;
        assert.ok(decisionId.startsWith('recovery-decision|'));
        assert.equal(ackNotice(decisionId, { DSH_HOME: sHome }, { remindMinutes: 30 }).ok, true);
        const snoozed = evaluateNotices({ checks, scan: null, env: { DSH_HOME: sHome }, now: t0 + 1000, remindMinutes: 30 });
        assert.equal(snoozed.pending.some((item) => item.id === decisionId), false);
        const again = evaluateNotices({ checks, scan: null, env: { DSH_HOME: sHome }, now: Date.now() + 31 * 60000, remindMinutes: 30 });
        assert.equal(again.pending.some((item) => item.id === decisionId), true);
        const onceHome = path.join(tmp, 'decision-once-home');
        evaluateNotices({ checks: emptyChecks, scan: null, env: { DSH_HOME: onceHome } });
        write(path.join(onceHome, 'aupdate-history.json'), JSON.stringify({ entries: [{ at: new Date().toISOString(), name: 'dsh-score', from: '0.2.43', to: '0.2.44', profile: 'desktop', rolledBack: false }] }));
        const onceFirst = evaluateNotices({ checks, scan: null, env: { DSH_HOME: onceHome }, now: Date.now(), remindMinutes: 0 });
        const onceId = onceFirst.pending.find((item) => item.kind === 'recovery').id;
        ackNotice(onceId, { DSH_HOME: onceHome }, { remindMinutes: 0 });
        const onceLater = evaluateNotices({ checks, scan: null, env: { DSH_HOME: onceHome }, now: Date.now() + 365 * 24 * 3600000, remindMinutes: 0 });
        assert.equal(onceLater.pending.some((item) => item.id === onceId), false);
    });
    await test('dsh-aupdate matrix row has localized capability, role and data copy in both languages', () => {
        const code = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client.js'), 'utf8');
        assert.ok(code.includes("'integrations.capability.updater': '插件更新器'"));
        assert.ok(code.includes("'integrations.capability.updater': 'Plugin updater'"));
        assert.ok(code.includes("'integrations.role.updater'"));
        assert.ok(code.includes("'integrations.data.updaterSummary'"));
        assert.ok(code.includes("'integrations.data.updaterSchedule'"));
        assert.ok(code.includes("integrations.data.updaterNone"));
        const dataBranchAt = code.indexOf("if (capability === 'updater') {");
        const airlockAt = code.indexOf("if (capability === 'airlock') {");
        assert.ok(dataBranchAt > 0 && airlockAt > dataBranchAt, 'updater data lines render in the integration matrix');
        assert.equal(code.includes("integrations) {'}"), false);
    });
} finally {
    for (const [key, value] of Object.entries(savedEnv)) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    fs.rmSync(tmp, { recursive: true, force: true });
}

process.stdout.write(`RESULT security-officer: pass=${pass} fail=${fail}\n`);
process.exitCode = fail === 0 ? 0 : 1;
