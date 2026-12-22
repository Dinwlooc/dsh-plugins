// Read-only capability audit collector. Ported and extended from dsh-xray
// lib/collect/audit.js (MIT, Copyright (c) 2026 alloevil); see THIRD_PARTY_NOTICES.md.
// Heuristic by design: a flag means the pattern appears in shipped source,
// not that the plugin is malicious. Never executes scanned code.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { redactSecrets } from './lib/officer-kit/index.js';
import { auditIssues } from './issues.js';

export const CATEGORIES = Object.freeze([
    {
        id: 'network',
        label: 'network egress',
        patterns: Object.freeze([
            /\bfetch\s*\(/,
            /require\(['"](?:node:)?https?['"]\)/,
            /from\s+['"](?:node:)?https?['"]/,
            /\bWebSocket\b/,
            /\baxios\b/,
            /\bnode-fetch\b/,
        ]),
    },
    {
        id: 'shell',
        label: 'subprocess / shell',
        patterns: Object.freeze([
            /require\(['"](?:node:)?child_process['"]\)/,
            /from\s+['"](?:node:)?child_process['"]/,
            /\bexecSync|\bexecFile|\bspawnSync?\b/,
            /\bnode-pty\b/,
        ]),
    },
    {
        id: 'fs',
        label: 'filesystem',
        patterns: Object.freeze([
            /require\(['"](?:node:)?fs(?:\/promises)?['"]\)/,
            /from\s+['"](?:node:)?fs(?:\/promises)?['"]/,
        ]),
    },
    {
        id: 'env',
        label: 'environment variables',
        patterns: Object.freeze([/\bprocess\.env\b/]),
    },
    {
        id: 'eval',
        label: 'dynamic code evaluation',
        patterns: Object.freeze([/\beval\s*\(/, /new\s+Function\s*\(/]),
    },
]);

const DEFAULT_SCAN_EXTENSIONS = Object.freeze(['.js', '.cjs', '.mjs', '.ts']);
const DEFAULT_CATEGORIES = Object.freeze(CATEGORIES.map((category) => category.id));

export const PRIVACY_RULES = Object.freeze([
    { id: 'private-key', label: 'private key block', pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
    { id: 'aws-key', label: 'AWS access key', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
    { id: 'github-token', label: 'GitHub token', pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
    { id: 'api-key', label: 'API secret key', pattern: /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,}\b/ },
    { id: 'bearer-token', label: 'Bearer token', pattern: /Authorization\s*[:=]\s*['"`]?Bearer\s+[A-Za-z0-9._-]{16,}/i },
    { id: 'credential-assignment', label: 'hardcoded credential', pattern: /\b(?:api[_-]?key|secret(?:[_-]?key)?|token|password|passwd|private[_-]?key|access[_-]?key|client[_-]?secret)\b\s*[:=]\s*['"`][A-Za-z0-9_\-./+]{12,}['"`]/i },
]);

function snippetOf(line) {
    // Never emit raw credential text: mask known secret shapes, then truncate to 160 chars.
    return redactSecrets(line.trim(), 160);
}

function homeDir(env = process.env) {
    const value = env && env.DSH_HOME;
    if (typeof value === 'string' && value.length > 0) return value;
    return path.join(os.homedir(), '.dsh');
}

function readJson(file) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
        return null;
    }
}

function* walkFiles(dir, options, depth = 0) {
    if (depth > options.maxDepth) return;
    let entries;
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
        return;
    }
    for (const entry of entries) {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) yield* walkFiles(full, options, depth + 1);
        else if (entry.isFile() && options.scanExtensions.has(path.extname(entry.name))) yield full;
    }
}

function normalizeOptions(options = {}) {
    const categories = Array.isArray(options.categories) && options.categories.length > 0
        ? options.categories.filter((id) => DEFAULT_CATEGORIES.includes(id))
        : [...DEFAULT_CATEGORIES];
    const extensions = Array.isArray(options.scanExtensions) && options.scanExtensions.length > 0
        ? options.scanExtensions
        : [...DEFAULT_SCAN_EXTENSIONS];
    return {
        maxFiles: Number.isInteger(options.maxFiles) && options.maxFiles > 0 ? options.maxFiles : 400,
        maxFileBytes: Number.isInteger(options.maxFileBytes) && options.maxFileBytes > 0 ? options.maxFileBytes : 1024 * 1024,
        maxDepth: Number.isInteger(options.maxDepth) && options.maxDepth >= 0 ? options.maxDepth : 6,
        maxHitsPerCategory: Number.isInteger(options.maxHitsPerCategory) && options.maxHitsPerCategory > 0 ? options.maxHitsPerCategory : 5,
        categories: new Set(categories),
        scanExtensions: new Set(extensions),
    };
}

/** Scan one plugin package directory. Returns per-category file hits. */
export function auditPackage(dir, rawOptions = {}) {
    const options = normalizeOptions(rawOptions);
    const hits = new Map();
    const matches = new Map();
    let scanned = 0;
    let truncated = false;
    const selected = CATEGORIES.filter((category) => options.categories.has(category.id));
    for (const file of walkFiles(dir, options)) {
        if (scanned >= options.maxFiles) {
            truncated = true;
            break;
        }
        scanned += 1;
        let text;
        try {
            if (fs.statSync(file).size > options.maxFileBytes) continue;
            text = fs.readFileSync(file, 'utf8');
        } catch {
            continue;
        }
        for (const category of selected) {
            const found = hits.get(category.id);
            if (found && found.size >= options.maxHitsPerCategory) continue;
            const lines = text.split(/\r?\n/);
            let fileMatched = false;
            for (let index = 0; index < lines.length; index += 1) {
                const line = lines[index];
                for (const pattern of category.patterns) {
                    const match = pattern.exec(line);
                    if (!match) continue;
                    fileMatched = true;
                    if (!matches.has(category.id)) matches.set(category.id, []);
                    const list = matches.get(category.id);
                    if (list.length < options.maxHitsPerCategory * 4) {
                        list.push({ file: path.relative(dir, file).split(path.sep).join('/'), line: index + 1, column: match.index + 1, snippet: snippetOf(line) });
                    }
                }
            }
            if (fileMatched) {
                if (!found) hits.set(category.id, new Set());
                hits.get(category.id).add(path.relative(dir, file).split(path.sep).join('/'));
            }
        }
    }
    return {
        scannedFiles: scanned,
        truncated,
        categories: selected
            .filter((category) => hits.has(category.id))
            .map((category) => ({
                id: category.id,
                label: category.label,
                files: [...hits.get(category.id)],
                matches: matches.get(category.id) || [],
            })),
    };
}

/** Scan one plugin directory for hardcoded private credentials/keys. */
export function scanPrivacy(dir, rawOptions = {}) {
    const options = normalizeOptions(rawOptions);
    const findings = [];
    let scanned = 0;
    let truncated = false;
    for (const file of walkFiles(dir, options)) {
        if (scanned >= options.maxFiles) { truncated = true; break; }
        scanned += 1;
        let text;
        try {
            if (fs.statSync(file).size > options.maxFileBytes) continue;
            text = fs.readFileSync(file, 'utf8');
        } catch { continue; }
        const lines = text.split(/\r?\n/);
        for (let index = 0; index < lines.length; index += 1) {
            const line = lines[index];
            for (const rule of PRIVACY_RULES) {
                const match = rule.pattern.exec(line);
                if (!match) continue;
                findings.push({ file: path.relative(dir, file).split(path.sep).join('/'), line: index + 1, column: match.index + 1, type: rule.id, label: rule.label, snippet: snippetOf(line) });
                if (findings.length >= options.maxHitsPerCategory * 4) return { scannedFiles: scanned, truncated, findings };
            }
        }
    }
    return { scannedFiles: scanned, truncated, findings };
}

function profileCandidate(home, profile, source) {
    if (typeof profile !== 'string' || profile.trim() === '') return null;
    const dir = path.join(home, 'profiles', profile.trim());
    if (!fs.existsSync(path.join(dir, 'package.json'))) return null;
    return { dir, profile: profile.trim(), source };
}

export function resolveProfile(env = process.env, config = {}) {
    const home = homeDir(env);
    const envDir = env && env.DSH_PROFILE_DIR;
    if (typeof envDir === 'string' && envDir.length > 0) {
        const dir = path.resolve(envDir);
        if (fs.existsSync(path.join(dir, 'package.json'))) {
            return { home, dir, profile: path.basename(dir), source: 'env:DSH_PROFILE_DIR' };
        }
    }
    const fromEnv = profileCandidate(home, env && env.DSH_PROFILE, 'env:DSH_PROFILE');
    if (fromEnv) return { home, ...fromEnv };
    const fromConfig = profileCandidate(home, config.profile, 'config.profile');
    if (fromConfig) return { home, ...fromConfig };
    try {
        const profilesDir = path.join(home, 'profiles');
        const candidates = fs.readdirSync(profilesDir, { withFileTypes: true })
            .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(profilesDir, entry.name, 'package.json')));
        if (candidates.length === 1) {
            return { home, dir: path.join(profilesDir, candidates[0].name), profile: candidates[0].name, source: 'auto-profile' };
        }
    } catch { /* no profiles directory */ }
    return null;
}

function resolveDependencyDir(home, profileDir, name) {
    const candidates = [
        path.join(profileDir, 'node_modules', name),
        path.join(home, 'profiles', 'node_modules', name),
    ];
    for (const dir of candidates) {
        if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
    }
    return null;
}

export function resolvePackageDir(home, profileDir, name) {
    return resolveDependencyDir(home, profileDir, name);
}

function readTarget(dir, warnings) {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
        warnings.push('target is not a readable directory: ' + dir);
        return null;
    }
    const pkg = readJson(path.join(dir, 'package.json'));
    return { name: pkg && typeof pkg.name === 'string' ? pkg.name : path.basename(dir), version: pkg && typeof pkg.version === 'string' ? pkg.version : null, dir };
}

function collectTargets(paths, config, env, warnings) {
    if (Array.isArray(paths) && paths.length > 0) {
        const targets = [];
        for (const raw of paths) {
            if (typeof raw !== 'string' || raw.trim() === '') { warnings.push('ignored empty path'); continue; }
            const target = readTarget(path.resolve(raw), warnings);
            if (target) targets.push(target);
        }
        return { scope: { kind: 'paths', source: 'argument' }, targets };
    }
    const resolved = resolveProfile(env, config);
    if (!resolved) {
        warnings.push('no active DSH profile found; pass paths to scan explicit package directories or configure profile');
        return { scope: { kind: 'profile', source: 'none', profile: null, dir: null }, targets: [] };
    }
    const manifest = readJson(path.join(resolved.dir, 'package.json')) || {};
    const targets = [];
    for (const name of Object.keys(manifest.dependencies || {})) {
        const dir = resolveDependencyDir(resolved.home, resolved.dir, name);
        if (!dir) { warnings.push('dependency not installed: ' + name); continue; }
        const pkg = readJson(path.join(dir, 'package.json'));
        if (!pkg || !pkg.dsh) continue;
        targets.push({ name, version: pkg.version ?? null, dir });
    }
    return {
        scope: { kind: 'profile', source: resolved.source, profile: resolved.profile, dir: resolved.dir },
        targets,
    };
}

export function collectAudit({ paths, config = {}, env = process.env, now = new Date() } = {}) {
    const warnings = [];
    const { scope, targets } = collectTargets(paths, config, env, warnings);
    const options = {
        maxFiles: config.maxFiles,
        maxFileBytes: config.maxFileBytes,
        maxDepth: config.maxDepth,
        maxHitsPerCategory: config.maxHitsPerCategory,
        categories: config.categories,
        scanExtensions: config.scanExtensions,
    };
    const plugins = targets.map((target) => ({
        name: target.name,
        version: target.version,
        dir: target.dir,
        ...auditPackage(target.dir, options),
    }));
    const summary = { plugins: plugins.length, scannedFiles: 0, categories: {} };
    for (const category of CATEGORIES) summary.categories[category.id] = { packages: 0, files: 0 };
    for (const plugin of plugins) {
        summary.scannedFiles += plugin.scannedFiles;
        for (const hit of plugin.categories) {
            summary.categories[hit.id].packages += 1;
            summary.categories[hit.id].files += hit.files.length;
        }
    }
    const capturedAt = now.toISOString();
    const result = {
        ok: true,
        schema: 'dsh-security-officer/audit@1',
        capturedAt,
        scope,
        summary,
        plugins,
        warnings,
    };
    result.issues = auditIssues(result, capturedAt);
    return result;
}
