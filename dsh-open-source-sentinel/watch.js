import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { MESSAGES, render } from './messages.js';

const PATH_KEYS = ['file_path', 'filePath', 'path', 'target', 'filename', 'file', 'source', 'src', 'destination', 'dest', 'dst'];

export function ownerOf(agent) {
    const session = agent?.session ?? agent;
    const id = session?.id ?? session?.sessionId ?? agent?.sessionId ?? agent?.id ?? agent?.name;
    return typeof id === 'string' && id !== '' ? id : 'unknown';
}

function relInside(root, target) {
    const rel = path.relative(root, target);
    return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

export function isInside(root, target) {
    const resolvedRoot = path.resolve(root);
    const resolvedTarget = path.resolve(target);
    if (!relInside(resolvedRoot, resolvedTarget)) return false;
    try {
        const realRoot = fs.realpathSync(resolvedRoot);
        let realTarget;
        try {
            realTarget = fs.realpathSync(resolvedTarget);
        } catch {
            const parent = path.dirname(resolvedTarget);
            try { realTarget = path.join(fs.realpathSync(parent), path.basename(resolvedTarget)); }
            catch { return false; }
        }
        return relInside(realRoot, realTarget);
    } catch {
        return false;
    }
}

export function extractWrittenPaths(toolName, args) {
    const out = [];
    if (!args || typeof args !== 'object') return out;
    for (const key of PATH_KEYS) {
        const value = args[key];
        if (typeof value === 'string' && value.trim() !== '') out.push(value.trim());
    }
    const patch = args.patch ?? args.input ?? args.diff;
    if (typeof patch === 'string') {
        const re = /^\*\*\* (?:Update|Add|Delete|Move to) File:\s*(.+)$/gm;
        let match;
        while ((match = re.exec(patch)) !== null) {
            const value = match[1].trim();
            if (value !== '') out.push(value);
        }
    }
    if (typeof args.paths === 'object' && Array.isArray(args.paths)) {
        for (const value of args.paths) if (typeof value === 'string' && value.trim() !== '') out.push(value.trim());
    }
    return [...new Set(out)];
}

function sanitize(value, limit = 160) {
    const text = String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    return text.length > limit ? text.slice(0, limit - 1) + '…' : text;
}

export function formatNotice(findings) {
    const lines = [MESSAGES.writeNoticeHeader];
    for (const finding of findings) {
        lines.push(render(MESSAGES.writeNoticeItem, {
            path: sanitize(finding.file ?? finding.path ?? 'unknown', 160),
            line: Number.isInteger(finding.line) && finding.line > 0 ? finding.line : MESSAGES.noticeSkipped,
            severity: sanitize(finding.severity ?? 'warn', 16),
            ruleId: sanitize(finding.ruleId ?? 'unknown-rule', 80),
            message: sanitize(finding.message ?? '', 200),
        }));
    }
    lines.push(MESSAGES.writeNoticeFooter);
    return lines.join('\n');
}

export function emitNotice(agent, turn, step, text, channel) {
    const session = agent?.session;
    if (!session || typeof session.append !== 'function') return false;
    if (!Number.isInteger(turn) || !Number.isInteger(step) || turn < 1 || step < 1) return false;
    const body = (role) => ({
        role,
        id: randomUUID(),
        content: [{ type: 'text', text }],
        source: { kind: 'dsh-open-source-sentinel', form: 'static-check' },
    });
    try {
        if (channel === 'user') {
            session.append('user/message', body('user'), { surfaceOp: 'append' });
        } else {
            session.append('developer/message', { turn, step, message: body('developer') }, { surfaceOp: 'append' });
        }
        return true;
    } catch {
        return false;
    }
}

function withTimeout(promise, ms) {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Write-hook state. The guard records paths synchronously; the actual check runs once
 * before the next model request, the only point where DSH safely accepts an injected
 * developer/message (same timing contract as godot-check). Never rejects or blocks a write.
 */
export function createWriteWatch({ getConfig, scanText, getDataDir, allowedRoots } = {}) {
    const dirty = new Map();
    const delivered = new Map();
    const resultCache = new Map();

    function roots(baseDir) {
        if (typeof allowedRoots === 'function') return allowedRoots();
        if (Array.isArray(allowedRoots)) return allowedRoots;
        const out = [baseDir || process.cwd()];
        if (typeof getDataDir === 'function') {
            const dir = getDataDir();
            if (typeof dir === 'string' && dir !== '') out.push(dir);
        }
        return out;
    }

    function note(toolName, args, ownerId = 'unknown', baseDir) {
        try {
            const base = typeof baseDir === 'string' && baseDir !== '' ? path.resolve(baseDir) : process.cwd();
            const cfg = getConfig(base);
            if (!cfg || cfg.enabled === false || cfg.autoCheckOnWrite === false) return;
            if (!Array.isArray(cfg.watchTools) || !cfg.watchTools.includes(toolName)) return;
            const paths = extractWrittenPaths(toolName, args);
            if (paths.length === 0) return;
            let bucket = dirty.get(ownerId);
            if (!bucket) { bucket = new Map(); dirty.set(ownerId, bucket); }
            for (const raw of paths) {
                if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[a-z]:[\\/]/i.test(raw)) continue;
                const resolved = path.resolve(base, raw);
                bucket.set(resolved, { path: resolved, tool: toolName, addedAt: Date.now(), baseDir: base });
            }
        } catch { /* the guard must never fail a tool call */ }
    }

    async function checkForAgent(agent, turn, step) {
        const cfg = getConfig();
        if (!cfg || cfg.enabled === false || cfg.autoCheckOnWrite === false) return { checked: 0, delivered: 0, findings: 0 };
        const owner = ownerOf(agent);
        const bucket = dirty.get(owner);
        if (!bucket || bucket.size === 0) return { checked: 0, delivered: 0, findings: 0 };
        dirty.delete(owner);
        const configVersion = JSON.stringify({ channel: cfg.noticeChannel, disabledRules: cfg.disabledRules || [], disabledRuleGroups: cfg.disabledRuleGroups || [], maxFileBytes: cfg.maxFileBytes });
        const fresh = [];
        const keys = [];
        let checked = 0;
        const deadline = Date.now() + cfg.checkTimeoutMs;
        for (const entry of bucket.values()) {
            if (checked >= cfg.maxFiles || Date.now() >= deadline) break;
            const filePath = entry.path;
            const entryCfg = getConfig(entry.baseDir) || cfg;
            const entryConfigVersion = JSON.stringify({ channel: entryCfg.noticeChannel, disabledRules: entryCfg.disabledRules || [], disabledRuleGroups: entryCfg.disabledRuleGroups || [], maxFileBytes: entryCfg.maxFileBytes });
            if (!Array.isArray(entryCfg.hookExtensions) || !entryCfg.hookExtensions.includes(path.extname(filePath).toLowerCase())) continue;
            const allowed = roots(entry.baseDir).filter((item) => typeof item === 'string' && item !== '');
            if (allowed.length > 0 && !allowed.some((root) => isInside(root, filePath))) continue;
            try {
                const stat = fs.statSync(filePath);
                if (!stat.isFile() || stat.size > entryCfg.maxFileBytes) continue;
                const content = fs.readFileSync(filePath, 'utf8');
                const hash = createHash('sha256').update(content).digest('hex');
                let findings;
                const cached = resultCache.get(filePath);
                if (cached && cached.hash === hash && cached.configVersion === entryConfigVersion) {
                    findings = cached.findings;
                    resultCache.delete(filePath);
                    resultCache.set(filePath, cached);
                } else {
                    const disabledRules = Array.isArray(entryCfg.disabledRules) ? entryCfg.disabledRules : [];
                    const remaining = Math.max(1, deadline - Date.now());
                    const disabledRuleGroups = Array.isArray(entryCfg.disabledRuleGroups) ? entryCfg.disabledRuleGroups : [];
                    const result = await withTimeout(Promise.resolve().then(() => scanText(filePath.replace(/\\/g, '/'), content, { disabledRules, disabledRuleGroups })), remaining);
                    findings = Array.isArray(result?.findings) ? result.findings : [];
                    resultCache.delete(filePath);
                    resultCache.set(filePath, { hash, configVersion: entryConfigVersion, findings });
                    if (resultCache.size > entryCfg.maxNoticeKeys) resultCache.delete(resultCache.keys().next().value);
                }
                checked += 1;
                const seenRules = new Set();
                for (const finding of findings) {
                    if (!finding || typeof finding.ruleId !== 'string') continue;
                    const key = filePath + '|' + hash + '|' + finding.ruleId + '|' + entryConfigVersion;
                    if (delivered.has(key)) {
                        const value = delivered.get(key);
                        delivered.delete(key);
                        delivered.set(key, value);
                        continue;
                    }
                    if (seenRules.has(finding.ruleId)) continue;
                    seenRules.add(finding.ruleId);
                    fresh.push({ ...finding, file: path.relative(entry.baseDir || process.cwd(), filePath).replace(/\\/g, '/') || path.basename(filePath) });
                    keys.push(key);
                }
            } catch { /* unreadable file, timeout or scan failure degrades silently */ }
        }
        if (fresh.length === 0) return { checked, delivered: 0, findings: 0 };
        const text = formatNotice(fresh);
        const ok = emitNotice(agent, turn, step, text, cfg.noticeChannel === 'user' ? 'user' : 'context');
        if (ok) {
            for (const key of keys) delivered.set(key, true);
            while (delivered.size > cfg.maxNoticeKeys) delivered.delete(delivered.keys().next().value);
        }
        return { checked, delivered: ok ? fresh.length : 0, findings: fresh.length, text };
    }

    return { note, checkForAgent, formatNotice };
}
