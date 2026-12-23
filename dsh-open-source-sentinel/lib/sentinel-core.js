// Zero-dependency ESM analysis engine for @dinwlooc/dsh-open-source-sentinel.
// Synchronous, pure analysis over provided paths: no network, no disk writes, no process.env reads.

import fs from 'node:fs';
import path from 'node:path';
import { RULES, DISABLEABLE_GROUPS, redactSecrets, scanStaticText, resolveDisabledRuleIds } from './rules.js';

export const DEFAULT_OPTIONS = Object.freeze({
    maxFiles: 400,
    maxFileBytes: 1048576,
    maxDepth: 6,
    scanExtensions: Object.freeze(['.js', '.mjs', '.cjs', '.ts', '.json', '.yml', '.yaml']),
    scanIgnores: Object.freeze([
        'node_modules',
        '.git',
        'coverage',
        'test',
        'tests',
        '__tests__',
        'spec',
        'specs',
        'fixtures',
    ]),
    includeStatic: true,
    disabledRules: Object.freeze([]),
    fullEcosystemScan: false,
    disabledRuleGroups: Object.freeze([]),
    publishIgnorePolicy: 'explicit',
    ignoredPublishPackages: Object.freeze([]),
    pluginOrigin: 'auto',
});

const ALLOWED_CAPABILITY_KEYS = new Set([
    'filesystem',
    'network',
    'env',
    'exec',
    'process',
    'credentials',
    'session',
    'ui',
    'host',
]);

const RULE_SEVERITY = new Map(RULES.map((rule) => [rule.id, rule.severity]));
const RULE_GROUP_MAP = new Map(RULES.map((rule) => [rule.id, rule.group]));
const SUPPRESSED_BY_TARGET = new WeakMap();
function beginSuppression(target) { const rec = { total: 0, byGroup: {} }; SUPPRESSED_BY_TARGET.set(target, rec); return rec; }
function getSuppressed(target) { return SUPPRESSED_BY_TARGET.get(target) || { total: 0, byGroup: {} }; }
function mergeSuppressed(into, from) { if (!from) return; into.total += from.total || 0; for (const [key, value] of Object.entries(from.byGroup || {})) into.byGroup[key] = (into.byGroup[key] || 0) + value; }
function recordSuppressed(target, ruleId) { const rec = SUPPRESSED_BY_TARGET.get(target); if (!rec) return; rec.total += 1; const group = RULE_GROUP_MAP.get(ruleId) || 'other'; rec.byGroup[group] = (rec.byGroup[group] || 0) + 1; }

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function toPosix(relPath) {
    return String(relPath || '').split(path.sep).join('/');
}

function normalizeRelPath(relPath) {
    const posix = toPosix(relPath).replace(/\/+/g, '/');
    if (!posix) return '.';
    const cleaned = path.posix.normalize(posix).replace(/^\.\//, '').replace(/\/$/, '');
    return cleaned || '.';
}

function joinRelPath(base, file) {
    const cleanBase = normalizeRelPath(base);
    const cleanFile = normalizeRelPath(file);
    if (!cleanBase || cleanBase === '.') return cleanFile;
    if (!cleanFile || cleanFile === '.') return cleanBase;
    return normalizeRelPath(`${cleanBase}/${cleanFile}`);
}

function normalizeOptions(raw = {}) {
    const opts = isPlainObject(raw) ? raw : {};
    const maxFiles = Number.isInteger(opts.maxFiles) && opts.maxFiles > 0 ? opts.maxFiles : DEFAULT_OPTIONS.maxFiles;
    const maxFileBytes = Number.isInteger(opts.maxFileBytes) && opts.maxFileBytes > 0 ? opts.maxFileBytes : DEFAULT_OPTIONS.maxFileBytes;
    const maxDepth = Number.isInteger(opts.maxDepth) && opts.maxDepth >= 0 ? opts.maxDepth : DEFAULT_OPTIONS.maxDepth;
    const scanExtensions = Array.isArray(opts.scanExtensions) && opts.scanExtensions.length > 0
        ? opts.scanExtensions.filter((e) => typeof e === 'string' && e.trim() !== '').map((e) => e.trim().toLowerCase())
        : [...DEFAULT_OPTIONS.scanExtensions];
    const scanIgnores = Array.isArray(opts.scanIgnores)
        ? opts.scanIgnores.filter((e) => typeof e === 'string' && e.trim() !== '').map((e) => e.trim())
        : [...DEFAULT_OPTIONS.scanIgnores];
    const includeStatic = typeof opts.includeStatic === 'boolean' ? opts.includeStatic : DEFAULT_OPTIONS.includeStatic;
    const fullEcosystemScan = typeof opts.fullEcosystemScan === 'boolean' ? opts.fullEcosystemScan : DEFAULT_OPTIONS.fullEcosystemScan;
    const pluginOrigin = ['auto', 'local', 'external'].includes(opts.pluginOrigin) ? opts.pluginOrigin : DEFAULT_OPTIONS.pluginOrigin;
    const disabledRules = Array.isArray(opts.disabledRules)
        ? opts.disabledRules.filter((e) => typeof e === 'string' && e.trim() !== '')
        : [];
    const disabledRuleGroups = Array.isArray(opts.disabledRuleGroups)
        ? [...new Set(opts.disabledRuleGroups.filter((e) => DISABLEABLE_GROUPS.includes(e)))]
        : [];
    const expandedDisabled = resolveDisabledRuleIds({ disabledRules, disabledRuleGroups });
    const publishIgnorePolicy = ['explicit', 'private-skip-publish'].includes(opts.publishIgnorePolicy) ? opts.publishIgnorePolicy : DEFAULT_OPTIONS.publishIgnorePolicy;
    const ignoredPublishPackages = Array.isArray(opts.ignoredPublishPackages)
        ? opts.ignoredPublishPackages.filter((e) => typeof e === 'string' && e.trim() !== '').map((e) => e.trim())
        : [];
    return {
        maxFiles, maxFileBytes, maxDepth, scanExtensions: new Set(scanExtensions), scanIgnores: new Set(scanIgnores),
        includeStatic, disabledRules, disabledRuleGroups, disabledSet: new Set(expandedDisabled),
        fullEcosystemScan, pluginOrigin, publishIgnorePolicy, ignoredPublishPackages,
    };
}

function safeRealpath(targetPath) {
    try {
        return fs.realpathSync(targetPath);
    } catch {
        return null;
    }
}

function isWithinRealRoot(targetPath, realRoot) {
    if (!realRoot) return false;
    const realTarget = safeRealpath(targetPath);
    if (!realTarget) return false;
    const rel = path.relative(realRoot, realTarget);
    if (rel === '') return true;
    return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

function isFileWithinRoot(filePath, realRoot) {
    if (!isWithinRealRoot(filePath, realRoot)) return false;
    try {
        return fs.statSync(filePath).isFile();
    } catch {
        return false;
    }
}

function readJsonSafe(filePath, realRoot) {
    if (realRoot && !isFileWithinRoot(filePath, realRoot)) return null;
    try {
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw);
        return isPlainObject(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

function readTextSafe(filePath, realRoot, maxBytes = DEFAULT_OPTIONS.maxFileBytes) {
    if (realRoot && !isFileWithinRoot(filePath, realRoot)) return null;
    try {
        const stat = fs.statSync(filePath);
        if (!stat.isFile() || stat.size > maxBytes) return null;
        return fs.readFileSync(filePath, 'utf8');
    } catch {
        return null;
    }
}

function findLicenseFiles(dir, realRoot) {
    let entries;
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
        return [];
    }
    const priority = ['license', 'license.md', 'license.txt', 'licence', 'licence.md', 'licence.txt'];
    const matches = [];
    for (const entry of entries) {
        const lower = entry.name.toLowerCase();
        if (!/^licen[cs]e(?:\b|[._-]|$)/.test(lower)) continue;
        if (lower.includes('upstream') || lower.includes('third_party')) continue;
        const full = path.join(dir, entry.name);
        if (isFileWithinRoot(full, realRoot)) {
            matches.push({ name: entry.name, full, lower });
        }
    }
    matches.sort((a, b) => {
        const ia = priority.indexOf(a.lower);
        const ib = priority.indexOf(b.lower);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return a.name.localeCompare(b.name);
    });
    return matches;
}

const KNOWN_SPDX_MAP = new Map([
    ['mit', 'MIT'],
    ['apache-2.0', 'Apache-2.0'],
    ['apache 2.0', 'Apache-2.0'],
    ['apache2', 'Apache-2.0'],
    ['bsd-3-clause', 'BSD-3-Clause'],
    ['bsd 3-clause', 'BSD-3-Clause'],
    ['bsd-2-clause', 'BSD-2-Clause'],
    ['bsd 2-clause', 'BSD-2-Clause'],
    ['isc', 'ISC'],
    ['mpl-2.0', 'MPL-2.0'],
    ['gpl-3.0', 'GPL-3.0-only'],
    ['gpl-3.0-only', 'GPL-3.0-only'],
    ['gplv3', 'GPL-3.0-only'],
    ['agpl-3.0', 'AGPL-3.0-only'],
    ['agpl-3.0-only', 'AGPL-3.0-only'],
    ['agplv3', 'AGPL-3.0-only'],
    ['unlicensed', 'UNLICENSED'],
]);

function normalizeLicenseString(raw) {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const lower = trimmed.toLowerCase();
    if (KNOWN_SPDX_MAP.has(lower)) return KNOWN_SPDX_MAP.get(lower);
    const seeMatch = /^see\s+licen[cs]e\s+in\s+(.+)$/i.exec(trimmed);
    if (seeMatch) return 'SEE LICENSE IN ' + seeMatch[1].trim();
    return trimmed;
}

function detectSpdxFromText(text) {
    if (typeof text !== 'string') return null;
    const trimmed = text.trim();
    if (!trimmed) return null;

    if (/GNU AFFERO GENERAL PUBLIC LICENSE/i.test(trimmed) && /Version\s+3\b/i.test(trimmed)) {
        return 'AGPL-3.0-only';
    }
    if (/GNU GENERAL PUBLIC LICENSE/i.test(trimmed) && /Version\s+3\b/i.test(trimmed)) {
        return 'GPL-3.0-only';
    }
    if (/Mozilla Public License/i.test(trimmed) && /\b2\.0\b/.test(trimmed)) {
        return 'MPL-2.0';
    }
    if (/Apache License/i.test(trimmed) && /Version\s+2\.0/i.test(trimmed)) {
        return 'Apache-2.0';
    }
    if (/Redistribution and use in source and binary forms/i.test(trimmed)) {
        if (/Neither the name of/i.test(trimmed)) return 'BSD-3-Clause';
        return 'BSD-2-Clause';
    }
    if (/\bMIT License\b/i.test(trimmed) || (/Permission is hereby granted, free of charge/i.test(trimmed) && /without restriction/i.test(trimmed))) {
        return 'MIT';
    }
    if (/\bISC License\b/i.test(trimmed) || /Permission to use, copy, modify, and\/or distribute this software for any purpose with or without fee/i.test(trimmed)) {
        return 'ISC';
    }
    if (/\bUNLICENSED\b|\bAll rights reserved\b/i.test(trimmed) && !/MIT|Apache|BSD|ISC|GPL|MPL/i.test(trimmed)) {
        return 'UNLICENSED';
    }

    const firstLine = trimmed.split(/\r?\n/).find((line) => line.trim().length > 0) || trimmed;
    const normalizedFirst = normalizeLicenseString(firstLine);
    return normalizedFirst ? normalizedFirst.slice(0, 120) : null;
}

function isKnownSpdxId(value) {
    if (!value) return false;
    return [
        'MIT',
        'Apache-2.0',
        'BSD-3-Clause',
        'BSD-2-Clause',
        'ISC',
        'MPL-2.0',
        'GPL-3.0-only',
        'AGPL-3.0-only',
        'UNLICENSED',
    ].includes(value);
}

/**
 * Resolve effective license for a package against its repoRoot.
 * Precedence: package.json license > local LICENSE* > upward/root LICENSE*.
 */
export function resolveLicense(packageDir, repoRoot, options = {}) {
    const opts = normalizeOptions(options);
    const resolvedPkgDir = path.resolve(packageDir);
    const resolvedRepoRoot = repoRoot ? path.resolve(repoRoot) : resolvedPkgDir;
    const realPkgDir = safeRealpath(resolvedPkgDir);
    const realRepoRoot = safeRealpath(resolvedRepoRoot) || realPkgDir;

    if (!realPkgDir) {
        return {
            spdx: null,
            effective: null,
            source: 'none',
            path: null,
            overridden: false,
            localSpdx: null,
            rootSpdx: null,
            conflicts: [],
        };
    }

    const sameAsRoot = realRepoRoot === realPkgDir;
    const pkgJsonPath = path.join(realPkgDir, 'package.json');
    const pkg = readJsonSafe(pkgJsonPath, realPkgDir);

    let pkgFieldRaw = null;
    if (pkg) {
        if (typeof pkg.license === 'string') pkgFieldRaw = pkg.license;
        else if (isPlainObject(pkg.license) && typeof pkg.license.type === 'string') pkgFieldRaw = pkg.license.type;
    }
    const pkgSpdx = normalizeLicenseString(pkgFieldRaw);

    const localFiles = findLicenseFiles(realPkgDir, realPkgDir);
    const localFile = localFiles[0] || null;
    const localFileText = localFile ? readTextSafe(localFile.full, realPkgDir, opts.maxFileBytes) : null;
    const localSpdx = localFileText ? detectSpdxFromText(localFileText) : null;

    // Walk upward from parent of packageDir up to repoRoot to find root/inherited LICENSE*
    let rootSpdx = null;
    let rootLicensePath = null;
    if (realRepoRoot) {
        const rootFiles = findLicenseFiles(realRepoRoot, realRepoRoot);
        if (rootFiles[0]) {
            const rootText = readTextSafe(rootFiles[0].full, realRepoRoot, opts.maxFileBytes);
            rootSpdx = rootText ? detectSpdxFromText(rootText) : null;
            rootLicensePath = toPosix(path.relative(realRepoRoot, rootFiles[0].full)) || rootFiles[0].name;
        }
        if (!rootSpdx) {
            const rootPkg = readJsonSafe(path.join(realRepoRoot, 'package.json'), realRepoRoot);
            if (rootPkg && typeof rootPkg.license === 'string') {
                rootSpdx = normalizeLicenseString(rootPkg.license);
                rootLicensePath = 'package.json';
            }
        }
    }

    let upwardFile = null;
    let upwardSpdx = null;
    if (!sameAsRoot && realRepoRoot && isWithinRealRoot(realPkgDir, realRepoRoot)) {
        let cursor = path.dirname(realPkgDir);
        while (isWithinRealRoot(cursor, realRepoRoot)) {
            const candidates = findLicenseFiles(cursor, realRepoRoot);
            if (candidates[0]) {
                const text = readTextSafe(candidates[0].full, realRepoRoot, opts.maxFileBytes);
                const spdx = text ? detectSpdxFromText(text) : null;
                if (spdx) {
                    upwardFile = candidates[0].full;
                    upwardSpdx = spdx;
                    break;
                }
            }
            if (cursor === realRepoRoot) break;
            const parent = path.dirname(cursor);
            if (parent === cursor) break;
            cursor = parent;
        }
    }

    let source = 'none';
    let effective = null;
    let sourcePath = null;

    if (pkgSpdx) {
        source = 'package.json';
        effective = pkgSpdx;
        sourcePath = normalizeRelPath(path.relative(realRepoRoot, pkgJsonPath));
    } else if (localSpdx && localFile) {
        source = 'local-file';
        effective = localSpdx;
        sourcePath = normalizeRelPath(path.relative(realRepoRoot, localFile.full)) || localFile.name;
    } else if (upwardSpdx && upwardFile) {
        source = 'root-file';
        effective = upwardSpdx;
        sourcePath = normalizeRelPath(path.relative(realRepoRoot, upwardFile)) || rootLicensePath;
    } else if (!sameAsRoot && rootSpdx) {
        source = 'root-file';
        effective = rootSpdx;
        sourcePath = rootLicensePath ? normalizeRelPath(rootLicensePath) : null;
    }

    const conflicts = [];
    const seeMatch = pkgSpdx ? /^SEE LICENSE IN (.+)$/i.exec(pkgSpdx) : null;

    if (pkgSpdx && localSpdx && !seeMatch) {
        const bothKnown = isKnownSpdxId(pkgSpdx) && isKnownSpdxId(localSpdx);
        if ((bothKnown && pkgSpdx !== localSpdx) || (!bothKnown && pkgSpdx.toLowerCase() !== localSpdx.toLowerCase())) {
            conflicts.push({
                kind: 'package-license-file-mismatch',
                message: `package.json license (${pkgSpdx}) disagrees with local LICENSE file (${localSpdx})`,
                effective: pkgSpdx,
                other: localSpdx,
                source: 'local-file',
            });
        }
    }

    let overridden = false;
    if (!sameAsRoot && effective && rootSpdx) {
        const matchesSeeFile = Boolean(seeMatch && localFile && seeMatch[1].trim().toLowerCase() === localFile.name.toLowerCase());
        if (!matchesSeeFile && effective !== rootSpdx) {
            overridden = true;
            conflicts.push({
                kind: 'license-conflict',
                message: `Package effective license (${effective}) overrides repository root license (${rootSpdx})`,
                effective,
                other: rootSpdx,
                source: 'root-file',
            });
        }
    }

    return {
        spdx: effective,
        effective,
        source,
        path: sourcePath,
        overridden,
        localSpdx,
        rootSpdx,
        conflicts,
    };
}

/** Glob-style matcher for npm package.json `files` patterns. */
function globToRegExp(pattern) {
    let norm = toPosix(pattern).trim().replace(/^\.\//, '').replace(/\/+$/, '');
    if (!norm) return null;

    // Directory shorthand without wildcard (e.g., "lib" or "integrations")
    const hasMagic = /[*?[\]{}]/.test(norm);
    let regexStr = '^';
    for (let i = 0; i < norm.length; i += 1) {
        const ch = norm[i];
        if (ch === '*') {
            if (norm[i + 1] === '*') {
                if (norm[i + 2] === '/') {
                    regexStr += '(?:.*/)?';
                    i += 2;
                } else {
                    regexStr += '.*';
                    i += 1;
                }
            } else {
                regexStr += '[^/]*';
            }
        } else if (ch === '?') {
            regexStr += '[^/]';
        } else if ('\\^$.|+()[]{}'.includes(ch)) {
            regexStr += '\\' + ch;
        } else {
            regexStr += ch;
        }
    }
    if (!hasMagic) {
        regexStr += '(?:/.*)?$';
    } else {
        regexStr += '$';
    }
    return new RegExp(regexStr);
}

function isCoveredByPackageFiles(filesList, relTarget) {
    if (!Array.isArray(filesList) || filesList.length === 0 || !relTarget) return false;
    const normTarget = toPosix(relTarget).replace(/^\.\//, '');
    let included = false;
    for (const rawEntry of filesList) {
        if (typeof rawEntry !== 'string') continue;
        const entry = rawEntry.trim();
        if (!entry) continue;
        const negated = entry.startsWith('!');
        const pattern = negated ? entry.slice(1) : entry;
        const re = globToRegExp(pattern);
        if (!re) continue;
        if (re.test(normTarget)) {
            included = !negated;
        }
    }
    return included;
}

function unquoteYamlScalar(raw) {
    let text = String(raw || '').trim();
    let inSingle = false;
    let inDouble = false;
    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (ch === '\'' && !inDouble) {
            inSingle = !inSingle;
        } else if (ch === '"' && !inSingle) {
            if (i === 0 || text[i - 1] !== '\\') inDouble = !inDouble;
        } else if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(text[i - 1]))) {
            text = text.slice(0, i).trim();
            break;
        }
    }
    if ((text.startsWith('\'') && text.endsWith('\'') && text.length >= 2)
        || (text.startsWith('"') && text.endsWith('"') && text.length >= 2)) {
        return text.slice(1, -1);
    }
    return text;
}

/** Lightweight zero-dependency parser for DSH cordis.patch.yml bundle patch files. */
function parseBundlePatchYaml(yamlText) {
    if (typeof yamlText !== 'string' || yamlText.trim() === '') {
        return { valid: false, rows: [], reason: 'empty YAML file' };
    }
    const lines = yamlText.split(/\r?\n/);
    let inInsert = false;
    let insertIndent = -1;
    let rowIndent = -1;
    let propIndent = -1;
    const rows = [];
    let current = null;

    const flushCurrent = () => {
        if (current) {
            rows.push(current);
            current = null;
        }
    };

    for (let idx = 0; idx < lines.length; idx += 1) {
        const raw = lines[idx];
        const trimmed = raw.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const leadingMatch = /^([ \t]*)/.exec(raw);
        const leading = leadingMatch ? leadingMatch[1] : '';
        if (leading.includes('\t')) {
            return { valid: false, rows: [], reason: `tab indentation is invalid in YAML at line ${idx + 1}` };
        }
        const indent = leading.length;

        if (/^-\s+insert\s*:(?:\s+#.*)?$/.test(trimmed)) {
            if (indent !== 0) {
                return { valid: false, rows: [], reason: `"- insert:" must be top-level at line ${idx + 1}` };
            }
            flushCurrent();
            inInsert = true;
            insertIndent = indent;
            rowIndent = -1;
            propIndent = -1;
            continue;
        }

        if (indent === 0 && trimmed.startsWith('- ')) {
            flushCurrent();
            inInsert = false;
            continue;
        }

        if (!inInsert || indent <= insertIndent) {
            continue;
        }

        // Nested sub-blocks (e.g. under `config:` or list values deeper than row properties)
        if (current && propIndent !== -1 && indent > propIndent) {
            continue;
        }

        if (trimmed.startsWith('- ') && (rowIndent === -1 || indent === rowIndent)) {
            if (rowIndent === -1) rowIndent = indent;
            flushCurrent();
            current = { id: '', name: '' };
            const afterDash = trimmed.slice(2).trim();
            if (afterDash) {
                const kv = /^(id|name)\s*:\s*(.*)$/.exec(afterDash);
                if (kv) {
                    current[kv[1]] = unquoteYamlScalar(kv[2]);
                }
            }
            propIndent = -1;
            continue;
        }

        if (trimmed.startsWith('- ')) {
            return { valid: false, rows: [], reason: `inconsistent list item indentation at line ${idx + 1}` };
        }

        if (!current) {
            return { valid: false, rows: [], reason: `unexpected mapping property outside list item at line ${idx + 1}` };
        }
        if (indent <= rowIndent) {
            return { valid: false, rows: [], reason: `property must be indented deeper than list item at line ${idx + 1}` };
        }
        if (propIndent === -1) propIndent = indent;
        else if (indent !== propIndent) {
            return { valid: false, rows: [], reason: `inconsistent property indentation at line ${idx + 1}` };
        }
        const kv = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(trimmed);
        if (!kv) {
            return { valid: false, rows: [], reason: `malformed YAML mapping at line ${idx + 1}` };
        }
        if (kv[1] === 'id' || kv[1] === 'name') {
            current[kv[1]] = unquoteYamlScalar(kv[2]);
        }
    }

    flushCurrent();
    if (rows.length === 0) {
        return { valid: false, rows: [], reason: 'no "- insert:" rows found' };
    }
    const allComplete = rows.every((row) => typeof row.id === 'string' && row.id.length > 0 && typeof row.name === 'string' && row.name.length > 0);
    if (!allComplete) {
        return { valid: false, rows, reason: 'every "- insert:" row must declare non-empty id and name' };
    }
    return { valid: true, rows, reason: null };
}

function extractExportTarget(entry) {
    if (typeof entry === 'string') {
        const trimmed = entry.trim();
        return trimmed || null;
    }
    if (isPlainObject(entry)) {
        for (const key of ['default', 'import', 'node', 'require', 'browser']) {
            if (key in entry) {
                const nested = extractExportTarget(entry[key]);
                if (nested) return nested;
            }
        }
        for (const val of Object.values(entry)) {
            const nested = extractExportTarget(val);
            if (nested) return nested;
        }
    }
    return null;
}

function pushIssue(issues, disabledSet, ruleId, message, file = null) {
    if (disabledSet.has(ruleId)) { recordSuppressed(issues, ruleId); return; }
    issues.push({
        ruleId,
        severity: RULE_SEVERITY.get(ruleId) || 'warn',
        message,
        file: file ? normalizeRelPath(file) : null,
    });
}

/** Parse and validate DSH adaptation metadata (`dsh.bundle.patch`, `dsh.client`, compatibility, `dsh.capabilities`). */
export function parseDshAdaptation(packageDir, pkg, options = {}) {
    const opts = normalizeOptions(options);
    const resolvedDir = path.resolve(packageDir);
    const realPkgDir = safeRealpath(resolvedDir);
    const manifest = isPlainObject(pkg) ? pkg : (realPkgDir ? (readJsonSafe(path.join(realPkgDir, 'package.json'), realPkgDir) || {}) : {});
    const pkgName = typeof manifest.name === 'string' && manifest.name.trim() ? manifest.name.trim() : null;
    const dshObj = isPlainObject(manifest.dsh) ? manifest.dsh : {};

    const enginesDsh = isPlainObject(manifest.engines) && typeof manifest.engines.dsh === 'string' && manifest.engines.dsh.trim()
        ? manifest.engines.dsh.trim()
        : null;

    let peerDsh = null;
    if (isPlainObject(manifest.peerDependencies)) {
        for (const [depName, depVer] of Object.entries(manifest.peerDependencies)) {
            if (/dsh|deepseek-harness/i.test(depName) && typeof depVer === 'string' && depVer.trim()) {
                peerDsh = `${depName}@${depVer.trim()}`;
                break;
            }
        }
    }
    const compatibilitySource = enginesDsh ? 'engines.dsh' : (peerDsh ? 'peer' : 'none');

    const bundlePatch = isPlainObject(dshObj.bundle) && typeof dshObj.bundle.patch === 'string' && dshObj.bundle.patch.trim()
        ? dshObj.bundle.patch.trim()
        : null;
    const bundlePatchFull = bundlePatch && realPkgDir ? path.resolve(realPkgDir, bundlePatch) : null;
    const bundlePatchExists = Boolean(bundlePatchFull && realPkgDir && isFileWithinRoot(bundlePatchFull, realPkgDir));
    const bundlePatchInPackage = Boolean(bundlePatch && isCoveredByPackageFiles(manifest.files, bundlePatch));

    let patchValid = false;
    let patchRows = [];
    let patchReason = null;
    if (bundlePatchExists) {
        const yamlText = readTextSafe(bundlePatchFull, realPkgDir, opts.maxFileBytes);
        const parsedPatch = parseBundlePatchYaml(yamlText);
        patchValid = parsedPatch.valid;
        patchRows = parsedPatch.rows;
        patchReason = parsedPatch.reason;
    }
    const patchNameMatches = Boolean(patchValid && pkgName && patchRows.length > 0 && patchRows.every((row) => row.name === pkgName));

    const exportsMap = isPlainObject(manifest.exports) ? manifest.exports : {};
    const exportPath = './client' in exportsMap ? extractExportTarget(exportsMap['./client']) : null;
    const clientFull = exportPath && realPkgDir ? path.resolve(realPkgDir, exportPath) : null;
    const exportExists = Boolean(clientFull && realPkgDir && isFileWithinRoot(clientFull, realPkgDir));
    const clientDeclared = isPlainObject(dshObj.client) || (typeof dshObj.client === 'string' && dshObj.client.trim() !== '');
    const clientComplete = Boolean(clientDeclared && exportPath !== null && exportExists);

    const capsRaw = dshObj.capabilities;
    const capDeclared = isPlainObject(capsRaw);
    const capKeys = capDeclared ? Object.keys(capsRaw) : [];
    const capValid = Boolean(capDeclared && capKeys.length > 0 && capKeys.every((key) => ALLOWED_CAPABILITY_KEYS.has(key)));

    const issues = [];
    beginSuppression(issues);
    if (!bundlePatch) {
        pushIssue(issues, opts.disabledSet, 'adaptation-missing-bundle-patch', 'package.json is missing dsh.bundle.patch declaration', 'package.json');
    } else if (!bundlePatchExists) {
        pushIssue(issues, opts.disabledSet, 'adaptation-missing-bundle-patch', `Declared dsh.bundle.patch file does not exist: ${bundlePatch}`, bundlePatch);
    } else {
        if (!patchValid) {
            pushIssue(issues, opts.disabledSet, 'adaptation-invalid-bundle-patch', `Invalid bundle patch YAML (${patchReason || 'malformed'})`, bundlePatch);
        } else if (!patchNameMatches) {
            pushIssue(issues, opts.disabledSet, 'adaptation-invalid-bundle-patch', `Bundle patch row name must match package.json name (${pkgName || 'missing'})`, bundlePatch);
        }
        if (!bundlePatchInPackage) {
            pushIssue(issues, opts.disabledSet, 'adaptation-patch-not-in-files', `Bundle patch "${bundlePatch}" is not covered by package.json files`, 'package.json');
        }
    }

    if (clientDeclared && exportPath === null) {
        pushIssue(issues, opts.disabledSet, 'adaptation-client-mismatch', 'dsh.client is declared without exports["./client"]', 'package.json');
    } else if (!clientDeclared && exportPath !== null) {
        pushIssue(issues, opts.disabledSet, 'adaptation-client-mismatch', 'exports["./client"] is declared without dsh.client', 'package.json');
    } else if (exportPath !== null && !exportExists) {
        pushIssue(issues, opts.disabledSet, 'adaptation-client-mismatch', `exports["./client"] target does not exist: ${exportPath}`, exportPath);
    }

    if (compatibilitySource === 'none') {
        pushIssue(issues, opts.disabledSet, 'adaptation-missing-compatibility', 'Declare engines.dsh or DSH peerDependencies for compatibility tracking', 'package.json');
    }
    if (!capValid) {
        pushIssue(issues, opts.disabledSet, 'adaptation-invalid-capabilities', 'dsh.capabilities must be a non-empty object using allowed capability keys', 'package.json');
    }

    if (clientComplete && clientFull && pkgName) {
        const clientText = readTextSafe(clientFull, realPkgDir, opts.maxFileBytes) || '';
        const idMatch = /\bid\s*:\s*(['"\x60])([^'"\x60]+)\1[^{}]{0,160}?\bfactory\s*:/.exec(clientText)
            || /\bid\s*:\s*(['"\x60])([^'"\x60]+)\1/.exec(clientText);
        if (!idMatch) {
            pushIssue(issues, opts.disabledSet, 'adaptation-client-factory-id', `Client module must declare factory id ${pkgName}`, exportPath || 'client');
        } else if (idMatch[2] !== pkgName) {
            pushIssue(issues, opts.disabledSet, 'adaptation-client-factory-id', `Client module factory id "${idMatch[2]}" must equal package name ${pkgName}`, exportPath || 'client');
        }
    }
    if (bundlePatchExists) {
        const patchText = readTextSafe(bundlePatchFull, realPkgDir, opts.maxFileBytes) || '';
        if (/!!js\b/.test(patchText) && /\b(?:process|env|cwd|globalThis|window|document)\b/.test(patchText)) {
            pushIssue(issues, opts.disabledSet, 'adaptation-patch-js-globals', 'Bundle patch !!js expressions must not rely on generic JS globals (process/env/cwd/globalThis/window/document)', bundlePatch);
        }
    }

    return {
        enginesDsh,
        peerDsh,
        compatibilitySource,
        bundlePatch,
        bundlePatchExists,
        bundlePatchInPackage,
        patchValid,
        patchRows,
        patchNameMatches,
        client: {
            exportPath,
            exportExists,
            clientDeclared,
            complete: clientComplete,
        },
        capabilities: {
            declared: capDeclared,
            keys: capKeys,
            valid: capValid,
        },
        issues,
        suppressed: getSuppressed(issues),
    };
}

function collectExportTargets(node, targets) {
    if (typeof node === 'string') {
        const trimmed = node.trim();
        if (trimmed) targets.push(trimmed);
        return;
    }
    if (isPlainObject(node)) {
        for (const val of Object.values(node)) {
            collectExportTargets(val, targets);
        }
    }
}

function listLibJsFiles(realPkgDir) {
    const libDir = path.join(realPkgDir, 'lib');
    if (!isWithinRealRoot(libDir, realPkgDir)) return [];
    let stat;
    try {
        stat = fs.statSync(libDir);
    } catch {
        return [];
    }
    if (!stat.isDirectory()) return [];

    const visited = new Set();
    const results = [];
    const stack = [libDir];
    while (stack.length > 0) {
        const current = stack.pop();
        const realCurrent = safeRealpath(current);
        if (!realCurrent || visited.has(realCurrent) || !isWithinRealRoot(realCurrent, realPkgDir)) continue;
        visited.add(realCurrent);
        let entries;
        try {
            entries = fs.readdirSync(realCurrent, { withFileTypes: true });
        } catch {
            continue;
        }
        entries.sort((a, b) => a.name.localeCompare(b.name));
        for (const entry of entries) {
            if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
            const full = path.join(realCurrent, entry.name);
            if (!isWithinRealRoot(full, realPkgDir)) continue;
            let isDir = entry.isDirectory();
            let isFile = entry.isFile();
            if (entry.isSymbolicLink()) {
                try {
                    const st = fs.statSync(full);
                    isDir = st.isDirectory();
                    isFile = st.isFile();
                } catch {
                    continue;
                }
            }
            if (isDir) stack.push(full);
            else if (isFile && /\.(?:js|mjs|cjs)$/i.test(entry.name)) {
                results.push(toPosix(path.relative(realPkgDir, full)));
            }
        }
    }
    return results.sort();
}

function* walkPackageSourceFiles(realPkgDir, opts) {
    const visited = new Set();
    function* walk(currentDir, depth) {
        if (depth > opts.maxDepth) return;
        const realCurrent = safeRealpath(currentDir);
        if (!realCurrent || visited.has(realCurrent) || !isWithinRealRoot(realCurrent, realPkgDir)) return;
        visited.add(realCurrent);

        let entries;
        try {
            entries = fs.readdirSync(realCurrent, { withFileTypes: true });
        } catch {
            return;
        }
        entries.sort((a, b) => a.name.localeCompare(b.name));
        for (const entry of entries) {
            if (entry.name.startsWith('.') || opts.scanIgnores.has(entry.name)) continue;
            const full = path.join(realCurrent, entry.name);
            if (!isWithinRealRoot(full, realPkgDir)) continue;
            let isDir = entry.isDirectory();
            let isFile = entry.isFile();
            if (entry.isSymbolicLink()) {
                try {
                    const st = fs.statSync(full);
                    isDir = st.isDirectory();
                    isFile = st.isFile();
                } catch {
                    continue;
                }
            }
            if (isDir) {
                yield* walk(full, depth + 1);
            } else if (isFile) {
                const ext = path.extname(entry.name).toLowerCase();
                if (opts.scanExtensions.has(ext)) {
                    yield full;
                }
            }
        }
    }
    yield* walk(realPkgDir, 0);
}

function checkExportsArtifacts(realPkgDir, pkg) {
    if (!isPlainObject(pkg.exports)) {
        return typeof pkg.main === 'string' && pkg.main.trim() !== ''
            ? isFileWithinRoot(path.resolve(realPkgDir, pkg.main.trim()), realPkgDir)
            : false;
    }
    const targets = [];
    for (const [subpath, entry] of Object.entries(pkg.exports)) {
        if (subpath.includes('*')) continue;
        collectExportTargets(entry, targets);
    }
    const concreteTargets = targets.filter((t) => !t.includes('*'));
    if (concreteTargets.length === 0) return true;
    return concreteTargets.every((target) => isFileWithinRoot(path.resolve(realPkgDir, target), realPkgDir));
}

function addFinding(findings, disabledSet, ruleId, message, file, extra = null) {
    if (disabledSet.has(ruleId)) { recordSuppressed(findings, ruleId); return; }
    const item = {
        ruleId,
        severity: RULE_SEVERITY.get(ruleId) || 'warn',
        message,
        file: file ? normalizeRelPath(file) : 'package.json',
    };
    if (extra && typeof extra.line === 'number') item.line = extra.line;
    if (extra && typeof extra.snippet === 'string') item.snippet = extra.snippet;
    findings.push(item);
}

function isLocalPluginPath(realPkgDir) {
    const segments = toPosix(realPkgDir).toLowerCase().split('/');
    if (segments.includes('node_modules') || segments.includes('.pnpm')) return false;
    const at = segments.indexOf('@deepseek-ai');
    if (at >= 0 && at < segments.length - 1) return false;
    return true;
}

function withPresentation(finding, fullEcosystemScan) {
    if (!finding || typeof finding !== 'object') return finding;
    if (typeof finding.audience === 'string' && typeof finding.tone === 'string') return finding;
    const isRelease = /^(?:release|adaptation|license)-/.test(String(finding.ruleId || ''));
    const error = finding.severity === 'error';
    if (isRelease) {
        return {
            ...finding,
            audience: fullEcosystemScan ? 'user' : 'developer',
            tone: fullEcosystemScan ? (error ? 'red' : 'yellow') : (error ? 'purple' : 'blue'),
        };
    }
    return { ...finding, audience: 'user', tone: error ? 'red' : 'yellow' };
}

const LOCAL_TEST_PATH_SEGMENTS = new Set(['test', 'tests', '__tests__', 'spec', 'specs', 'fixtures']);
const LOCAL_STRING_RULES = [
    { id: 'private-key', label: 'private key block', pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
    { id: 'aws-key', label: 'AWS access key', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
    { id: 'github-token', label: 'GitHub token', pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
    { id: 'api-key', label: 'API secret key', pattern: /\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,}|(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,})\b/ },
    { id: 'bearer-token', label: 'Bearer token', pattern: /Authorization\s*[:=]\s*['"`]?Bearer\s+[A-Za-z0-9._-]{16,}/i },
    { id: 'credential-assignment', label: 'hardcoded credential', pattern: /\b(?:api[_-]?key|secret(?:[_-]?key)?|token|password|passwd|private[_-]?key|access[_-]?key|client[_-]?secret)\b\s*[:=]\s*['"`][A-Za-z0-9_\-./+]{12,}['"`]/i },
];
const LOCAL_TEST_SECRETS = [
    /^AKIAIOSFODNN7EXAMPLE$/,
    /^wJalrXUtnFEMI\/K7MDENG\/bPxRfiCYEXAMPLEKEY$/,
    /^(?:sk|pk|rk)_test_[A-Za-z0-9]{16,}$/,
    /^ghp_(?:0{20,}|x{20,})$/i,
    /^(.)\1{11,}$/,
    /^(?:test|dummy|fake|example|placeholder|sample|changeme)[-_A-Za-z0-9]*$/i,
];

function localSecretValue(rule, raw) {
    if (rule.id === 'credential-assignment') {
        const quoted = /['"`]([^'"`]*)['"`]\s*$/.exec(raw);
        return quoted ? quoted[1] : raw;
    }
    if (rule.id === 'bearer-token') return raw.replace(/^Authorization\s*[:=]\s*['"`]?Bearer\s+/i, '');
    return raw;
}

function* walkLocalInspectionFiles(realPkgDir, opts, dir = realPkgDir, depth = 0, visited = new Set()) {
    if (depth > opts.maxDepth) return;
    const realCurrent = safeRealpath(dir);
    if (!realCurrent || visited.has(realCurrent) || !isWithinRealRoot(realCurrent, realPkgDir)) return;
    visited.add(realCurrent);
    let entries;
    try { entries = fs.readdirSync(realCurrent, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        const full = path.join(realCurrent, entry.name);
        if (!isWithinRealRoot(full, realPkgDir)) continue;
        if (entry.isDirectory()) yield* walkLocalInspectionFiles(realPkgDir, opts, full, depth + 1, visited);
        else if (entry.isFile() && /\.(?:js|mjs|cjs|ts|tsx|jsx)$/i.test(entry.name)) yield full;
    }
}

function collectLocalStringFindings(realPkgDir, opts) {
    const results = [];
    const limit = Math.max(20, opts.maxFiles);
    for (const filePath of walkLocalInspectionFiles(realPkgDir, opts)) {
        if (results.length >= limit) break;
        const text = readTextSafe(filePath, realPkgDir, opts.maxFileBytes);
        if (text === null) continue;
        const relFile = toPosix(path.relative(realPkgDir, filePath));
        const segments = relFile.toLowerCase().split('/').slice(0, -1);
        const testPath = segments.some((segment) => LOCAL_TEST_PATH_SEGMENTS.has(segment));
        const lines = text.split(/\r?\n/);
        for (let index = 0; index < lines.length && results.length < limit; index += 1) {
            const line = lines[index];
            for (const rule of LOCAL_STRING_RULES) {
                const match = rule.pattern.exec(line);
                if (!match) continue;
                if (/^\s*\/\^.*\$\/[,;]?\s*$/.test(line)) continue;
                const raw = String(match[0] || '');
                const value = localSecretValue(rule, raw);
                const knownTest = LOCAL_TEST_SECRETS.some((pattern) => pattern.test(value));
                const marker = /\/\/\s*privacy-test(?:\s|$)/.test(line);
                const testLike = knownTest || (testPath && marker);
                const lineOffset = line.indexOf(match[0]);
                results.push({
                    ruleId: testLike ? 'local-test-string' : 'local-secret-string',
                    severity: 'warn',
                    message: testLike
                        ? `Test substring or test credential-like value (${rule.label}) in local plugin source`
                        : `Credential-like value (${rule.label}) in local plugin source outside test paths`,
                    file: relFile,
                    line: index + 1,
                    snippet: redactSecrets(line.slice(Math.max(0, lineOffset), Math.max(0, lineOffset) + 160).trim(), 160),
                    audience: 'developer',
                    tone: testLike ? 'blue' : 'purple',
                    confidence: 0.8,
                });
                break;
            }
        }
    }
    return results;
}

function checkReadmeStructure(realPkgDir, readmeExists, readmeZhExists, opts) {
    if (!readmeExists || !readmeZhExists) return [];
    const en = readTextSafe(path.join(realPkgDir, 'README.md'), realPkgDir, opts.maxFileBytes) || '';
    const zh = readTextSafe(path.join(realPkgDir, 'README.zh-CN.md'), realPkgDir, opts.maxFileBytes) || '';
    const problems = [];
    if (!/\*\*English\*\*[\s\S]{0,80}\[简体中文\]\(README\.zh-CN\.md\)/.test(en)) problems.push('English language switch');
    if (!/\[English\]\(README\.md\)[\s\S]{0,80}\*\*简体中文\*\*/.test(zh)) problems.push('Chinese language switch');
    if (!/Dinwlooc\/dsh-plugins/.test(en) || !/Dinwlooc\/dsh-plugins/.test(zh)) problems.push('repository badge');
    if (!/topic-dsh--plugin|topics\/dsh-plugin/.test(en) || !/topic-dsh--plugin|topics\/dsh-plugin/.test(zh)) problems.push('dsh-plugin topic badge');
    if (!/^## For users/m.test(en) || !/^## For developers/m.test(en)) problems.push('English user/developer sections');
    if (!/^## 面向用户/m.test(zh) || !/^## 面向开发者/m.test(zh)) problems.push('Chinese user/developer sections');
    return problems.length > 0 ? [`README structure incomplete: ${problems.join(', ')}`] : [];
}

function hasThirdPartyMaterial(realPkgDir, opts) {
    if (isFileWithinRoot(path.join(realPkgDir, 'THIRD_PARTY_NOTICES.md'), realPkgDir)) return false;
    for (const fullFile of walkPackageSourceFiles(realPkgDir, opts)) {
        const rel = toPosix(path.relative(realPkgDir, fullFile));
        if (/(?:^|\/)(?:skills|templates|vendor|upstream|third[-_]party)(?:\/|$)/i.test(rel)) return true;
        const text = readTextSafe(fullFile, realPkgDir, opts.maxFileBytes) || '';
        if (/(?:derived from|adapted from|ported from|third[- ]party code)/i.test(text)) return true;
    }
    return false;
}

function collectMachinePathLeaks(realPkgDir, opts) {
    const results = [];
    const files = [...walkPackageSourceFiles(realPkgDir, opts)];
    for (const name of ['README.md', 'README.zh-CN.md']) {
        const full = path.join(realPkgDir, name);
        if (isFileWithinRoot(full, realPkgDir)) files.push(full);
    }
    const leakRe = /(?:\b[A-Za-z]:[\\/][^\s'"\x60]+)|(?:\/(?:Users|home)\/[A-Za-z0-9._-]+\/)/;
    for (const fullFile of files) {
        const text = readTextSafe(fullFile, realPkgDir, opts.maxFileBytes);
        if (text === null) continue;
        const rel = toPosix(path.relative(realPkgDir, fullFile));
        const fileLines = text.split(/\r?\n/);
        for (let i = 0; i < fileLines.length && results.length < 5; i += 1) {
            if (leakRe.test(fileLines[i])) {
                results.push({ ruleId: 'local-machine-path-leak', severity: 'warn', message: 'Local absolute machine path leaked in plugin file', file: rel, line: i + 1, snippet: redactSecrets(fileLines[i].slice(0, 160), 160), audience: 'developer', tone: 'purple', confidence: 0.84 });
                break;
            }
        }
        if (results.length >= 5) break;
    }
    return results;
}

function capabilityUsageForText(text) {
    const used = new Set();
    if (/\bfs\s*\.\s*(?:promises\s*\.\s*)?(?:writeFile|appendFile|mkdir|rm|unlink|rename|copyFile|cp|truncate|createWriteStream)/.test(text)) used.add('filesystem');
    if (/\b(?:fetch|WebSocket)\s*\(|\bhttps?\.request\b|\bnet\.connect\b/.test(text)) used.add('network');
    if (/\bprocess\.env\b/.test(text)) used.add('env');
    if (/\bchild_process\b|\bexecSync\s*\(|\bexecFileSync\s*\(|\bspawnSync\s*\(|\bexecFile\s*\(|\bspawn\s*\(/.test(text)) used.add('exec');
    return used;
}

/** Check release readiness, license, adaptation, and static security of a single DSH plugin package. */
export function checkPackage(packageDir, options = {}) {
    const opts = normalizeOptions(options);
    const resolvedDir = path.resolve(packageDir);
    const realPkgDir = safeRealpath(resolvedDir) || resolvedDir;
    const isLocal = opts.pluginOrigin === 'local'
        ? true
        : (opts.pluginOrigin === 'external' ? false : (typeof options.isLocal === 'boolean' ? options.isLocal : isLocalPluginPath(realPkgDir)));
    const includeRelease = isLocal || opts.fullEcosystemScan === true;
    const resolvedRoot = options.repoRoot ? path.resolve(options.repoRoot) : resolvedDir;
    const realRoot = safeRealpath(resolvedRoot) || resolvedRoot;
    const repositoryType = typeof options.repositoryType === 'string' ? options.repositoryType : 'single-plugin';
    const relDir = normalizeRelPath(path.relative(realRoot, realPkgDir));


    const pkg = readJsonSafe(path.join(realPkgDir, 'package.json'), realPkgDir) || {};
    const pkgName = typeof pkg.name === 'string' && pkg.name.trim() ? pkg.name.trim() : null;
    const pkgVersion = typeof pkg.version === 'string' && pkg.version.trim() ? pkg.version.trim() : null;

    const dshPublishFalse = isPlainObject(pkg.dsh) && pkg.dsh.publish === false;
    const ignoredByList = opts.ignoredPublishPackages.some((item) => (pkgName && item === pkgName) || normalizeRelPath(item) === relDir);
    const ignorePublish = includeRelease && (dshPublishFalse || (opts.publishIgnorePolicy === 'private-skip-publish' && pkg.private === true) || ignoredByList);

    const license = resolveLicense(realPkgDir, realRoot, options);
    const ownRepository = (typeof pkg.repository === 'string' && pkg.repository.trim() !== '')
        || (isPlainObject(pkg.repository) && typeof pkg.repository.url === 'string' && pkg.repository.url.trim() !== '')
        ? pkg.repository
        : null;
    const repositoryContext = ownRepository || options.rootRepository || null;

    const fields = {
        name: Boolean(pkgName),
        version: Boolean(pkgVersion && /^\d+\.\d+\.\d+/.test(pkgVersion)),
        description: typeof pkg.description === 'string' && pkg.description.trim() !== '',
        author: (typeof pkg.author === 'string' && pkg.author.trim() !== '')
            || (isPlainObject(pkg.author) && typeof pkg.author.name === 'string' && pkg.author.name.trim() !== ''),
        keywords: Array.isArray(pkg.keywords) && pkg.keywords.some((k) => typeof k === 'string' && k.trim() !== ''),
        dshPluginKeyword: Array.isArray(pkg.keywords) && pkg.keywords.includes('dsh-plugin'),
        license: Boolean((typeof pkg.license === 'string' && pkg.license.trim() !== '')
            || (isPlainObject(pkg.license) && typeof pkg.license.type === 'string' && pkg.license.type.trim() !== '')),
        repository: Boolean(ownRepository),
        private: pkg.private !== true,
        files: Array.isArray(pkg.files) && pkg.files.length > 0,
    };

    const readmeExists = isFileWithinRoot(path.join(realPkgDir, 'README.md'), realPkgDir);
    const readmeZhExists = isFileWithinRoot(path.join(realPkgDir, 'README.zh-CN.md'), realPkgDir);
    const localLicenseFiles = findLicenseFiles(realPkgDir, realPkgDir);
    const localLicenseRel = localLicenseFiles[0] ? toPosix(path.relative(realPkgDir, localLicenseFiles[0].full)) : null;

    const mainEntry = typeof pkg.main === 'string' && pkg.main.trim() ? pkg.main.trim() : null;
    const rootExportEntry = isPlainObject(pkg.exports) && '.' in pkg.exports ? extractExportTarget(pkg.exports['.']) : null;
    const primaryEntry = mainEntry || rootExportEntry;
    const mainExists = Boolean(mainEntry && isFileWithinRoot(path.resolve(realPkgDir, mainEntry), realPkgDir));
    const entryExists = Boolean(primaryEntry && isFileWithinRoot(path.resolve(realPkgDir, primaryEntry), realPkgDir));
    const exportsValid = checkExportsArtifacts(realPkgDir, pkg);
    const libJsFiles = listLibJsFiles(realPkgDir);
    const libFilesCovered = libJsFiles.length === 0 || libJsFiles.every((f) => isCoveredByPackageFiles(pkg.files, f));

    const adaptation = parseDshAdaptation(realPkgDir, pkg, options);

    const filesStatus = {
        readme: Boolean(readmeExists && isCoveredByPackageFiles(pkg.files, 'README.md')),
        readmeZh: Boolean(readmeZhExists && isCoveredByPackageFiles(pkg.files, 'README.zh-CN.md')),
        license: Boolean(localLicenseRel && isCoveredByPackageFiles(pkg.files, localLicenseRel)),
        entry: Boolean(primaryEntry && entryExists && isCoveredByPackageFiles(pkg.files, primaryEntry)),
        libFiles: libFilesCovered,
        bundlePatch: Boolean(adaptation.bundlePatchExists && adaptation.bundlePatchInPackage),
    };

    const artifacts = {
        main: mainEntry ? mainExists : entryExists,
        exports: exportsValid,
        bundlePatch: adaptation.bundlePatchExists,
    };

    let findings = [];
    const suppressed = beginSuppression(findings);
    if (adaptation.suppressed) mergeSuppressed(suppressed, adaptation.suppressed);
    if (!fields.name) addFinding(findings, opts.disabledSet, 'release-missing-name', 'package.json is missing a non-empty name', 'package.json');
    if (!fields.version) addFinding(findings, opts.disabledSet, 'release-missing-version', 'package.json is missing a valid semver version', 'package.json');
    if (!fields.description) addFinding(findings, opts.disabledSet, 'release-missing-description', 'package.json is missing a non-empty description', 'package.json');
    if (!fields.author) addFinding(findings, opts.disabledSet, 'release-missing-author', 'package.json is missing a non-empty author', 'package.json');
    if (!fields.dshPluginKeyword) addFinding(findings, opts.disabledSet, 'release-missing-dsh-keyword', 'package.json keywords must include "dsh-plugin"', 'package.json');
    if (!fields.license) addFinding(findings, opts.disabledSet, 'release-missing-license', 'package.json is missing a license field', 'package.json');
    if (!fields.repository) addFinding(findings, opts.disabledSet, 'release-missing-repository', 'package.json is missing a non-empty repository field', 'package.json');
    if (!fields.private) addFinding(findings, opts.disabledSet, 'release-private-package', 'package.json must not set private: true', 'package.json');

    if (!readmeExists || !readmeZhExists) {
        const missingDocs = [];
        if (!readmeExists) missingDocs.push('README.md');
        if (!readmeZhExists) missingDocs.push('README.zh-CN.md');
        addFinding(findings, opts.disabledSet, 'release-missing-readme', `Missing required documentation file(s): ${missingDocs.join(', ')}`, missingDocs[0]);
    }
    if (!localLicenseRel) {
        addFinding(findings, opts.disabledSet, 'release-missing-license-file', 'Missing local LICENSE file in package directory', 'LICENSE');
    }
    if (!artifacts.main || !artifacts.exports) {
        addFinding(findings, opts.disabledSet, 'release-missing-artifact', 'Declared main or exports build artifact does not exist on disk', primaryEntry || 'package.json');
    }

    const uncovered = [];
    if (!fields.files) {
        addFinding(findings, opts.disabledSet, 'release-files-incomplete', 'package.json must declare a non-empty files array', 'package.json');
    } else {
        if (readmeExists && !isCoveredByPackageFiles(pkg.files, 'README.md')) uncovered.push('README.md');
        if (readmeZhExists && !isCoveredByPackageFiles(pkg.files, 'README.zh-CN.md')) uncovered.push('README.zh-CN.md');
        if (localLicenseRel && !isCoveredByPackageFiles(pkg.files, localLicenseRel)) uncovered.push(localLicenseRel);
        if (primaryEntry && !isCoveredByPackageFiles(pkg.files, primaryEntry)) uncovered.push(primaryEntry);
        if (!libFilesCovered) uncovered.push('lib/**/*.js');
        if (uncovered.length > 0) {
            addFinding(findings, opts.disabledSet, 'release-files-incomplete', `package.json files does not cover: ${uncovered.join(', ')}`, 'package.json');
        }
    }

    if (includeRelease) {
        for (const problem of checkReadmeStructure(realPkgDir, readmeExists, readmeZhExists, opts)) {
            addFinding(findings, opts.disabledSet, 'release-readme-structure', problem, 'README.md');
        }
        if (hasThirdPartyMaterial(realPkgDir, opts)) {
            addFinding(findings, opts.disabledSet, 'release-third-party-notices', 'Package bundles upstream or third-party material without THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.md');
        }
    }

    const scripts = isPlainObject(pkg.scripts) ? pkg.scripts : {};
    for (const key of ['preinstall', 'install', 'postinstall', 'prepack', 'postpack', 'prepare']) {
        const value = scripts[key];
        if (typeof value === 'string' && /(?:^|[;&|]\s*)(?:curl|wget|powershell|pwsh|bash|sh|cmd|node\s+-e)\b|https?:\/\//i.test(value)) {
            addFinding(findings, opts.disabledSet, 'admission-install-script', `Lifecycle script "${key}" invokes network or shell command`, 'package.json');
        }
    }

    for (const conflict of license.conflicts) {
        if (conflict.kind === 'package-license-file-mismatch') {
            addFinding(findings, opts.disabledSet, 'license-package-file-mismatch', conflict.message, localLicenseRel || 'LICENSE');
        } else if (conflict.kind === 'license-conflict') {
            addFinding(findings, opts.disabledSet, 'license-root-conflict', conflict.message, license.path || 'package.json');
        }
    }

    for (const issue of adaptation.issues) {
        addFinding(findings, opts.disabledSet, issue.ruleId, issue.message, issue.file || 'package.json');
    }

    const staticFindings = [];
    const capabilityUsed = new Set();
    let truncated = false;
    const budget = isPlainObject(options._budget) ? options._budget : { remaining: opts.maxFiles, truncated: false };

    if (opts.includeStatic && isWithinRealRoot(realPkgDir, realPkgDir)) {
        for (const fullFile of walkPackageSourceFiles(realPkgDir, opts)) {
            if (budget.remaining <= 0) {
                truncated = true;
                budget.truncated = true;
                break;
            }
            budget.remaining -= 1;
            const text = readTextSafe(fullFile, realPkgDir, opts.maxFileBytes);
            if (text === null) continue;
            const relFile = toPosix(path.relative(realPkgDir, fullFile));
            for (const cap of capabilityUsageForText(text)) capabilityUsed.add(cap);
            const scanResult = scanStaticText(relFile, text, { disabledRules: opts.disabledRules, disabledRuleGroups: opts.disabledRuleGroups });
            if (scanResult.suppressed) { suppressed.total += scanResult.suppressed; suppressed.byGroup.security = (suppressed.byGroup.security || 0) + scanResult.suppressed; }
            if (scanResult.skipped) continue;
            for (const f of scanResult.findings) {
                const entry = {
                    ruleId: f.ruleId,
                    severity: f.severity,
                    message: f.message,
                    file: relFile,
                    line: f.line,
                    snippet: redactSecrets(f.snippet, 160),
                    confidence: f.confidence,
                };
                staticFindings.push(entry);
                findings.push({
                    ruleId: entry.ruleId,
                    severity: entry.severity,
                    message: entry.message,
                    file: entry.file,
                    line: entry.line,
                    snippet: entry.snippet,
                });
            }
        }
    }

    const declaredCaps = new Set(adaptation.capabilities.keys);
    for (const cap of ['filesystem', 'network', 'env', 'exec']) {
        if (capabilityUsed.has(cap) && !declaredCaps.has(cap)) {
            addFinding(findings, opts.disabledSet, 'admission-undeclared-capability', 'Code uses ' + cap + ' capability not declared in dsh.capabilities', 'package.json');
        }
    }

    if (isLocal) {
        for (const localFinding of collectLocalStringFindings(realPkgDir, opts)) {
            if (!opts.disabledSet.has(localFinding.ruleId)) findings.push(localFinding);
            else recordSuppressed(findings, localFinding.ruleId);
        }
        for (const leakFinding of collectMachinePathLeaks(realPkgDir, opts)) {
            if (!opts.disabledSet.has(leakFinding.ruleId)) findings.push(leakFinding);
            else recordSuppressed(findings, leakFinding.ruleId);
        }
    }
    if (ignorePublish) {
        const kept = [];
        for (const finding of findings) {
            const group = RULE_GROUP_MAP.get(finding.ruleId);
            if (group === 'culture' || group === 'release') {
                suppressed.total += 1;
                suppressed.byGroup[group] = (suppressed.byGroup[group] || 0) + 1;
            } else kept.push(finding);
        }
        findings = kept;
    }
    const releaseRule = /^(?:release|adaptation|license)-/;
    const visibleFindings = (includeRelease ? findings : findings.filter((f) => !releaseRule.test(f.ruleId)))
        .map((f) => withPresentation(f, opts.fullEcosystemScan === true));
    const visibleStaticFindings = staticFindings.map((f) => withPresentation(f, opts.fullEcosystemScan === true));
    let errors = 0;
    let warnings = 0;
    for (const f of visibleFindings) {
        if (f.severity === 'error') errors += 1;
        else warnings += 1;
    }
    const releaseAssessed = includeRelease && !ignorePublish;
    const ready = releaseAssessed ? errors === 0 : null;

    return {
        schema: 'dsh-open-source-sentinel/report@1',
        root: toPosix(realRoot),
        repositoryType,
        name: pkgName,
        version: pkgVersion,
        relDir,
        dir: toPosix(realPkgDir),
        license,
        repository: repositoryContext,
        release: {
            checked: releaseAssessed,
            ready,
            skippedReason: ignorePublish ? 'ignored-publish' : (includeRelease ? null : 'non-local-package'),
            scope: ignorePublish ? 'skipped-ignored-publish' : (includeRelease ? (opts.fullEcosystemScan ? 'ecosystem' : 'local') : 'skipped-non-local'),
            fields,
            files: filesStatus,
            artifacts,
            bundle: {
                declared: Boolean(adaptation.bundlePatch),
                exists: adaptation.bundlePatchExists,
                inPackage: adaptation.bundlePatchInPackage,
                valid: adaptation.patchValid,
                nameMatches: adaptation.patchNameMatches,
            },
        },
        adaptation,
        findings: visibleFindings,
        staticFindings: visibleStaticFindings,
        summary: {
            errors,
            warnings,
            ready,
            suppressed: { total: suppressed.total, byGroup: suppressed.byGroup, ignoredPublish: ignorePublish },
        },
    };
}

function discoverSubPackages(realRoot, opts) {
    const discovered = [];
    const visited = new Set([realRoot]);
    const searchDepthLimit = Math.min(opts.maxDepth, 4);

    function walk(dir, depth) {
        if (depth > searchDepthLimit) return;
        let entries;
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            return;
        }
        entries.sort((a, b) => a.name.localeCompare(b.name));
        for (const entry of entries) {
            if (entry.name.startsWith('.') || opts.scanIgnores.has(entry.name)) continue;
            const full = path.join(dir, entry.name);
            if (!isWithinRealRoot(full, realRoot)) continue;
            let isDir = entry.isDirectory();
            if (entry.isSymbolicLink()) {
                try {
                    isDir = fs.statSync(full).isDirectory();
                } catch {
                    continue;
                }
            }
            if (!isDir) continue;
            const realSub = safeRealpath(full);
            if (!realSub || visited.has(realSub)) continue;
            visited.add(realSub);

            const pkgJson = path.join(realSub, 'package.json');
            const pkg = readJsonSafe(pkgJson, realRoot);
            if (pkg && isPlainObject(pkg.dsh)) {
                discovered.push(realSub);
                continue;
            }
            walk(realSub, depth + 1);
        }
    }

    walk(realRoot, 1);
    return discovered;
}

/** Scan a single-plugin, multi-plugin, or non-plugin repository and produce a strict JSON-safe report. */
export function scanRepository(rootDir, options = {}) {
    const opts = normalizeOptions(options);
    const resolvedRoot = path.resolve(rootDir);
    const realRoot = safeRealpath(resolvedRoot);

    if (!realRoot) {
        return {
            schema: 'dsh-open-source-sentinel/report@1',
            ok: false,
            root: toPosix(resolvedRoot),
            repositoryType: 'not-a-plugin-repo',
            repository: {
                license: null,
                repository: null,
                packageCount: 0,
            },
            plugins: [],
            summary: {
                plugins: 0,
                ready: 0,
                errors: 0,
                warnings: 0,
                truncated: false,
            },
            findings: [],
        };
    }

    const rootPkg = readJsonSafe(path.join(realRoot, 'package.json'), realRoot);
    const rootHasDshField = Boolean(rootPkg && isPlainObject(rootPkg.dsh));
    const rootLooksNamedPlugin = Boolean(
        rootPkg
        && typeof rootPkg.name === 'string'
        && rootPkg.name.includes('dsh-')
        && !Array.isArray(rootPkg.workspaces),
    );
    const rootLicenseInfo = resolveLicense(realRoot, realRoot, options);
    const rootRepository = rootPkg && ((typeof rootPkg.repository === 'string' && rootPkg.repository.trim() !== '')
        || (isPlainObject(rootPkg.repository) && typeof rootPkg.repository.url === 'string' && rootPkg.repository.url.trim() !== ''))
        ? rootPkg.repository
        : null;

    let repositoryType = 'not-a-plugin-repo';
    let packageDirs = [];
    if (rootHasDshField) {
        repositoryType = 'single-plugin';
        packageDirs = [realRoot];
    } else {
        const subPackages = discoverSubPackages(realRoot, opts);
        if (subPackages.length > 0) {
            repositoryType = 'multi-plugin';
            packageDirs = subPackages;
        } else if (rootLooksNamedPlugin) {
            repositoryType = 'single-plugin';
            packageDirs = [realRoot];
        }
    }

    const budget = { remaining: opts.maxFiles, truncated: false };
    const plugins = packageDirs.map((pkgDir) => checkPackage(pkgDir, {
        ...options,
        repoRoot: realRoot,
        repositoryType,
        rootRepository,
        _budget: budget,
    }));

    const findings = [];
    let errors = 0;
    let warnings = 0;
    let readyCount = 0;
    const suppressedTotals = { total: 0, byGroup: {}, ignoredPackages: [] };

    for (const plugin of plugins) {
        if (plugin.summary && plugin.summary.suppressed) {
            suppressedTotals.total += plugin.summary.suppressed.total || 0;
            for (const [group, value] of Object.entries(plugin.summary.suppressed.byGroup || {})) suppressedTotals.byGroup[group] = (suppressedTotals.byGroup[group] || 0) + value;
        }
        if (plugin.release && plugin.release.skippedReason === 'ignored-publish') suppressedTotals.ignoredPackages.push(plugin.name || plugin.relDir);
        if (plugin.summary.ready) readyCount += 1;
        errors += plugin.summary.errors;
        warnings += plugin.summary.warnings;
        for (const f of plugin.findings) {
            const prefixedFile = joinRelPath(plugin.relDir, f.file);
            const item = {
                ruleId: f.ruleId,
                severity: f.severity,
                message: f.message,
                file: prefixedFile,
                package: plugin.name || plugin.relDir,
            };
            if (typeof f.line === 'number') item.line = f.line;
            if (typeof f.snippet === 'string') item.snippet = f.snippet;
            if (typeof f.audience === 'string') item.audience = f.audience;
            if (typeof f.tone === 'string') item.tone = f.tone;
            findings.push(item);
        }
    }

    return {
        schema: 'dsh-open-source-sentinel/report@1',
        ok: errors === 0,
        root: toPosix(realRoot),
        repositoryType,
        repository: {
            license: rootLicenseInfo.effective,
            repository: rootRepository,
            packageCount: plugins.length,
        },
        plugins,
        summary: {
            plugins: plugins.length,
            ready: readyCount,
            errors,
            warnings,
            truncated: budget.truncated,
            suppressed: suppressedTotals,
        },
        findings,
    };
}
