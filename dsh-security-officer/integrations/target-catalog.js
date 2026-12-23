// Build the target identity catalog from installed package metadata for the five-dimension summary.
// Only unambiguous aliases are emitted; shared repository URLs and monorepo packages stay separate.
import fs from 'node:fs';
import path from 'node:path';

function normalizeRepo(value) {
    let text = String(value || '').trim().toLowerCase();
    if (!text) return null;
    text = text.replace(/^git\+/, '').replace(/^github:/, '');
    text = text.replace(/^git@github\.com:/, '');
    text = text.replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//, '');
    text = text.replace(/\.git$/, '').replace(/^\/+|\/+$/g, '');
    const parts = text.split('/').filter(Boolean);
    if (parts.length !== 2) return null;
    return parts.join('/');
}

function readPackageJson(name, profileDir, home) {
    const candidates = [
        profileDir ? path.join(profileDir, 'node_modules', name, 'package.json') : null,
        home ? path.join(home, 'profiles', 'node_modules', name, 'package.json') : null,
    ].filter(Boolean);
    for (const file of candidates) {
        try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* keep looking */ }
    }
    return null;
}

export function buildTargetCatalog({ inventory = [], profileDir = null, home = null } = {}) {
    const entries = [];
    const repoUses = new Map();
    const explicitRepoUses = new Map();
    for (const item of Array.isArray(inventory) ? inventory : []) {
        if (!item || typeof item.name !== 'string' || item.name.trim() === '') continue;
        const name = item.name.trim();
        const pkg = readPackageJson(name, profileDir, home) || {};
        const packageName = typeof pkg.name === 'string' && pkg.name.trim() !== '' ? pkg.name.trim() : name;
        const rawRepository = typeof pkg.repository === 'string' ? pkg.repository : (pkg.repository && typeof pkg.repository.url === 'string' ? pkg.repository.url : '');
        const directory = pkg.repository && typeof pkg.repository.directory === 'string' ? pkg.repository.directory.trim() : '';
        const repo = !directory && rawRepository ? normalizeRepo(rawRepository) : null;
        if (repo) explicitRepoUses.set(repo, (explicitRepoUses.get(repo) || 0) + 1);
        const homepageRepo = !directory && !repo ? normalizeRepo(pkg.homepage) : null;
        const repoAlias = repo || homepageRepo;
        const aliases = [name];
        if (packageName !== name) aliases.push(packageName);
        if (repoAlias) { aliases.push(repoAlias); repoUses.set(repoAlias, (repoUses.get(repoAlias) || 0) + 1); }
        entries.push({ targetId: 'pkg:' + packageName.toLowerCase(), target: packageName, aliases, explicitRepo: repo });
    }
    for (const entry of entries) {
        entry.aliases = [...new Set(entry.aliases)].filter((alias) => !(repoUses.get(alias) > 1));
    }
    const byId = new Map();
    for (const entry of entries) {
        const existing = byId.get(entry.targetId);
        if (!existing) byId.set(entry.targetId, entry);
        else existing.aliases = [...new Set([...existing.aliases, ...entry.aliases])];
    }
    return [...byId.values()].map((entry) => ({
        targetId: entry.targetId,
        target: entry.target,
        aliases: entry.aliases.sort((a, b) => a.localeCompare(b)),
        repo: entry.explicitRepo && (explicitRepoUses.get(entry.explicitRepo) || 0) <= 1 ? entry.explicitRepo : null,
    })).sort((a, b) => a.targetId.localeCompare(b.targetId));
}
