import fs from 'node:fs';
import path from 'node:path';
import { homeDir, profileDir } from '../config.js';
import { normalizeAdapterDescriptor } from '../lib/officer-kit/index.js';

export function readJson(file) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}
export function listJson(dir) {
    try { return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => path.join(dir, f)); } catch { return []; }
}
export function resolveProfile(env = process.env) {
    const dir = profileDir(env);
    const pkg = dir ? readJson(path.join(dir, 'package.json')) : null;
    const deps = pkg && pkg.dependencies && typeof pkg.dependencies === 'object' ? pkg.dependencies : {};
    const bundles = pkg && pkg.dsh && pkg.dsh.profile && Array.isArray(pkg.dsh.profile.bundles) ? pkg.dsh.profile.bundles : [];
    return { dir, deps, bundles };
}
export function probePackage(env, pkgName) {
    const prof = resolveProfile(env);
    const nodeModules = prof.dir ? path.join(prof.dir, 'node_modules', ...pkgName.split('/')) : '';
    const pkgFile = nodeModules ? path.join(nodeModules, 'package.json') : '';
    const meta = pkgFile ? readJson(pkgFile) : null;
    const inDeps = Object.prototype.hasOwnProperty.call(prof.deps, pkgName);
    const inBundles = prof.bundles.includes(pkgName);
    const exists = nodeModules ? fs.existsSync(nodeModules) : false;
    return {
        name: pkgName,
        installed: Boolean(meta || exists || inDeps || inBundles),
        enabled: inBundles,
        version: meta && typeof meta.version === 'string' ? meta.version : null,
        source: inDeps ? 'dependency' : (inBundles ? 'bundle' : (exists ? 'node_modules' : 'absent')),
        profileDir: prof.dir,
    };
}
export function clampPct(n) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return null;
    return Math.max(0, Math.min(999, n));
}
export function isoOrNull(value) {
    if (typeof value !== 'string' || value === '') return null;
    return value;
}
export function buildDescriptor(overrides) {
    return normalizeAdapterDescriptor({
        id: overrides.id,
        name: overrides.name,
        role: overrides.role || 'data',
        capabilities: overrides.capabilities || [],
        surface: overrides.surface || [],
        testedVersion: overrides.testedVersion || null,
        summary: overrides.summary || '',
        install: overrides.install || null,
        suggested: Boolean(overrides.suggested),
        compatibility: overrides.compatibility || 'compatible',
        maturity: overrides.maturity || 'stable',
        origin: overrides.origin || 'builtin',
        ...(overrides.maturityNote ? { maturityNote: overrides.maturityNote } : {}),
    });
}
export { homeDir, profileDir };
