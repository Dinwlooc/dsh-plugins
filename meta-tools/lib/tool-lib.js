/**
 * tool-lib — the workspace custom-tool library: scan -> docs -> cached page -> run.
 *
 * Why: .dsh/custom_tools is the workspace's shared kit, but a model had to know
 * file paths and read sources to use it. This module derives a doc entry from
 * each tool file's HEADER COMMENT plus its exported function signatures, mirrors
 * the FOLDER STRUCTURE into markdown headings (task type > group > tool), and
 * caches the parse outside the scanned tree so a stable tool is not re-read.
 *
 * Single producer: scanLibrary() is the only place that says "which tools
 * exist"; the doc pages, the cache and the index validators all consume its
 * output instead of re-parsing sources.
 */
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { readFile, readdir, rm, stat, mkdir, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { composeTaskTypes, libRoot, readProjectConfig, resolveRootCfg, resolveTaskTypeAlias } from './library.js';
import { MESSAGES, render as fill } from './messages.js';

export const GEN_VERSION = 8;
const SKIP_DIRS = new Set(['node_modules', '__pycache__', '.git', '.tmp', 'legacy-route']);
const SRC_RE = /\.(?:mjs|py)$/;

export function sha1(text) { return createHash('sha1').update(text).digest('hex').slice(0, 16); }
export function safeName(name) { return name.replace(/[\\/\\\\:*?"<>|]/g, '_') || '_'; }

function stripComment(line) {
    return line.replace(/^\s*(?:\/\/(?!\/)|\/?\*+|#+)\s?/, '').replace(/\s*\*\/$/, '').trim();
}

/** The LEADING comment block only: a marker placed below code is not a declaration. */
export function leadingComment(text) {
    const body = [];
    for (const line of text.split(/\r?\n/)) {
        if (!/^\s*(?:\/\/|#|\/?\*)/.test(line)) break;
        body.push(line);
    }
    return body.join('\n');
}

/** Callable from the face: a CLI run entry, or a PTC package (envelope + tools/run). */
export function isCallable(text, isPy) {
    const code = text.split(/\r?\n/).filter((l) => !/^\s*(?:\/\/|#|\*)/.test(l)).join('\n');
    const cli = isPy ? /__name__\s*==\s*['"]__main__['"]/.test(code) : /process\.argv/.test(code);
    const ptc = /envelope\.mjs|safe_call\.mjs/.test(text)
        && /export\s+(?:async\s+)?function\s+(?:run|runAll|main)\s*\(|\(\s*tools\b/.test(text);
    return cli || ptc;
}
/** `@module` in the leading comment: reference-only, never an entry on the tool face. */
export function isModuleSource(text) {
    return /@module\b/.test(leadingComment(text));
}
/** Header comment: py docstring / leading # lines, mjs leading // or block comment. */
export function parseHeader(text) {
    const lines = text.split(/\r?\n/);
    let i = 0;
    while (i < lines.length && /^\s*#!/.test(lines[i])) i++;
    while (i < lines.length && /^\s*#/.test(lines[i]) && /coding[:=]/.test(lines[i])) i++;
    const body = [];
    if (i < lines.length && /^\s*(?:"""|''')/.test(lines[i])) {
        const q = lines[i].trim().slice(0, 3);
        const first = lines[i].trim().slice(3);
        if (first.length > 0) body.push(first);
        i++;
        while (i < lines.length && !lines[i].includes(q)) { body.push(lines[i]); i++; }
    } else if (i < lines.length && /^\s*\/\*/.test(lines[i])) {
        const first = stripComment(lines[i].replace(/^\s*\/\*+/, ''));
        if (first.length > 0) body.push(first);
        i++;
        while (i < lines.length && !lines[i].includes('*/')) { body.push(stripComment(lines[i])); i++; }
    } else {
        while (i < lines.length && /^\s*(?:\/\/|#)/.test(lines[i])) {
            const t = stripComment(lines[i]);
            if (t.length > 0) body.push(t);
            i++;
            if (body.length > 0 && i < lines.length && !/^\s*(?:\/\/|#)/.test(lines[i])) break;
        }
    }
    const clean = body.map((l) => l.trim()).filter((l) => l.length > 0);
    if (clean.length === 0) return { summary: '', detail: '', usage: '' };
    const first = clean[0].replace(/^[\w.-]+\.(?:mjs|js|py)\s*[—\-:]\s*/, '').trim();
    // The usage marker may carry a parenthetical before the colon (用法（run_code）：), and the
    // snippet usually continues on the next few comment lines. Both are part of the answer to
    // "how do I call this", so the block is joined instead of dropping everything after line one.
    const at = clean.findIndex((l) => USAGE_MARK.test(l));
    let usage = '';
    const consumed = new Set();
    if (at >= 0) {
        const head = clean[at].replace(USAGE_MARK, '').trim();
        const tail = [];
        for (let j = at + 1; j < clean.length; j++) {
            if (USAGE_STOP.test(clean[j])) break;
            tail.push(clean[j]);
            consumed.add(j);
        }
        consumed.add(at);
        usage = [head].concat(tail).filter((l) => l.length > 0).join(' ');
    }
    const detail = clean.slice(1).filter((l, i) => !consumed.has(i + 1)).join(' ').slice(0, 600);
    return { summary: first.slice(0, 200), detail, usage: usage.slice(0, 400) };
}

/** 用法/使用/Usage marker: an optional parenthetical may sit between the word and the colon. */
const USAGE_MARK = /^\s*(?:用法|使用|Usage|USAGE|CLI)\s*(?:[（(][^）)]*[）)])?\s*[:：]/;
/** A header line that starts a NEW section ends the usage snippet (信封/错误码/旧别名/退出码/注意/返回/判据). */
const USAGE_STOP = /^(?:信封|旧别名|错误码|退出码|注意|返回|判据|退出)/;

function pyDocAfter(lines, index) {
    for (let j = index + 1; j < Math.min(lines.length, index + 4); j++) {
        const line = lines[j].trim();
        if (line.length === 0) continue;
        if (/^"""|^'''|^#/.test(line)) return line.replace(/^(?:"""|'''|#)/, '').replace(/"""|'''/, '').trim();
        return '';
    }
    return '';
}

/** Exported / top-level function signatures; private (underscore) names skipped. */
export function parseExports(text, isPy) {
    const out = [];
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (isPy) {
            const m = line.match(/^def\s+([A-Za-z]\w*)\s*\(([^)]*)\)/);
            if (m !== null && !m[1].startsWith('_')) out.push({ name: m[1], args: m[2].trim().slice(0, 90), note: pyDocAfter(lines, i) });
            continue;
        }
        const f = line.match(/^export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/);
        if (f !== null) { out.push({ name: f[1], args: f[2].trim().slice(0, 90), note: '' }); continue; }
        const c = line.match(/^export\s+(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=/);
        if (c !== null) out.push({ name: c[1], args: '', note: '' });
    }
    return out;
}

/** Folder path IS the hierarchy: <type>/<group...>/<tool>.<ext>. */
export function entryFromSource(relPath, text) {
    const isPy = relPath.endsWith('.py');
    const header = parseHeader(text);
    const parts = relPath.split('/');
    const file = parts[parts.length - 1];
    return {
        id: relPath.replace(SRC_RE, ''),
        path: relPath,
        type: parts.length > 1 ? parts[0] : '(root)',
        group: parts.length > 2 ? parts.slice(1, -1).join('/') : '',
        name: file.replace(SRC_RE, ''),
        kind: isPy ? 'py' : 'mjs',
        summary: header.summary,
        detail: header.detail,
        usage: header.usage,
        role: isModuleSource(text) ? 'module' : 'entry',
        runnable: isCallable(text, isPy),
        exports: parseExports(text, isPy),
    };
}

async function walk(dir, acc) {
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return acc; }
    for (const e of entries) {
        if (e.isDirectory()) {
            if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
            await walk(join(dir, e.name), acc);
        } else if (SRC_RE.test(e.name)) acc.push(join(dir, e.name));
    }
    return acc;
}

function groupOf(list) {
    const groups = new Map();
    for (const tool of list) {
        const key = tool.group === '' ? '(root)' : tool.group;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(tool);
    }
    return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

/**
 * One export as name(args): the argument list IS the reason this line exists —
 * a bare name sends the reader back to the source, which is exactly what the
 * generated page is supposed to save. Constants keep their bare name.
 */
function signatureOf(entry) {
    const args = typeof entry.args === 'string' ? entry.args.replace(/\s+/g, ' ').trim() : '';
    return '`' + entry.name + (args === '' ? '' : '(' + args + ')') + '`';
}

/** Full page for one task type. Headings mirror folder depth: type > group > tool. */
export function renderType(list, type, subtitle = '') {
    const out = ['# ' + type, '', '> ' + list.length + ' tools' + (subtitle === '' ? '' : ' | ' + subtitle), ''];
    for (const [group, tools] of groupOf(list)) {
        out.push('## ' + group, '');
        for (const tool of tools) {
            out.push('### ' + tool.name + ' — ' + (tool.summary || '(no header comment)'), '');
            out.push('`' + tool.id + '`');
            if (tool.usage) out.push('', tool.usage);
            if (tool.detail) out.push('', tool.detail);
            if (tool.exports.length > 0) out.push('', 'functions: ' + tool.exports.map(signatureOf).join(', '));
            out.push('');
        }
    }
    return out.join('\n');
}

/** Outline keeps every heading, but one line per tool: the whole tree without the bodies. */
export function renderOutline(list, type, subtitle = '') {
    const out = ['# ' + type + ' (outline)', '', '> ' + list.length + ' tools' + (subtitle === '' ? '' : ' | ' + subtitle) + ' | mode=outline | narrow with group= or tool=, or mode=full', ''];
    for (const [group, tools] of groupOf(list)) {
        out.push('## ' + group, '');
        for (const tool of tools) out.push('- ' + tool.name + ': ' + (tool.summary || '(no header comment)'));
        out.push('');
    }
    return out.join('\n');
}

export function pagesOf(tools) {
    const byType = new Map();
    for (const tool of tools) {
        if (tool.role === 'module') continue;
        if (!byType.has(tool.type)) byType.set(tool.type, []);
        byType.get(tool.type).push(tool);
    }
    const pages = {};
    for (const [type, list] of byType) pages[type] = renderType(list, type);
    return pages;
}

async function readCache(docDir) {
    try {
        const raw = JSON.parse(await readFile(join(docDir, 'index.json'), 'utf8'));
        if (raw === null || typeof raw !== 'object' || raw.v !== GEN_VERSION || !Array.isArray(raw.tools)) return null;
        return raw;
    } catch {
        return null;
    }
}

/**
 * The SINGLE producer: walk the library, parse what changed, reuse the rest.
 * Reuse key = relative path + size + mtime + generator version, so a stable
 * library costs one stat per file and zero reads.
 */
export async function scanLibrary(dir, docDir, opts = {}) {
    const cache = opts.force === true ? null : await readCache(docDir);
    const known = new Map(((cache === null ? [] : cache.tools) || []).map((t) => [t.path, t]));
    const files = (await walk(dir, [])).sort();
    const tools = [];
    let parsed = 0;
    let reused = 0;
    for (const abs of files) {
        const rel = relative(dir, abs).split(sep).join('/');
        let st;
        try { st = await stat(abs); } catch { continue; }
        const prev = known.get(rel);
        if (prev !== undefined && prev.size === st.size && prev.mtimeMs === st.mtimeMs) { tools.push(prev); reused++; continue; }
        let text;
        try { text = await readFile(abs, 'utf8'); } catch { continue; }
        const entry = entryFromSource(rel, text);
        entry.size = st.size;
        entry.mtimeMs = st.mtimeMs;
        entry.hash = sha1(text);
        parsed++;
        tools.push(entry);
    }
    return { dir, docDir, tools, parsed, reused };
}

export async function saveCache(scanned) {
    await mkdir(scanned.docDir, { recursive: true });
    await writeFile(join(scanned.docDir, 'index.json'),
        JSON.stringify({ v: GEN_VERSION, at: new Date().toISOString(), tools: scanned.tools }, null, 1) + '\n', 'utf8');
    const pages = pagesOf(scanned.tools);
    const keep = new Set(Object.keys(pages).map((type) => safeName(type) + '.md'));
    // A renamed or emptied type leaves a stale page behind; serving it would describe
    // folders that no longer exist. Only the pages this scan produced may stay.
    let stale = 0;
    try {
        for (const name of await readdir(scanned.docDir)) {
            if (!name.endsWith('.md') || keep.has(name)) continue;
            await rm(join(scanned.docDir, name), { force: true });
            stale++;
        }
    } catch { /* no cache dir yet */ }
    for (const [type, markdown] of Object.entries(pages)) {
        await writeFile(join(scanned.docDir, safeName(type) + '.md'), markdown, 'utf8');
    }
    return { pages: Object.keys(pages), stale };
}

/** Resolve a tool reference: full id, exact path, bare name, or unique suffix. */
export function findTool(tools, wanted) {
    const key = String(wanted).replace(SRC_RE, '').replace(/^\.?\//, '');
    return tools.find((t) => t.id === key || t.path === wanted)
        || tools.find((t) => t.name === key)
        || tools.find((t) => t.id.endsWith('/' + key))
        || null;
}
function text(message) { return [{ type: 'text', text: message }]; }

/**
 * A top-level folder is either a REGISTERED task type (routable, from the same
 * registry meta_route uses), the shared area for cross-type tools, or
 * unclassified. The folder name IS the type label, so the doc heading and the
 * classification can never disagree.
 */
export function classifyType(type, registered, shared) {
    if (registered.has(type)) return 'type';
    if (shared.has(type)) return 'shared';
    return 'unclassified';
}

const MARK = { type: 'registered task type', shared: 'shared (cross-type)', unclassified: 'UNCLASSIFIED — not a registered task type and not the shared area' };

/** Run one indexed tool: argv array, no shell, pinned cwd, hard timeout. */
function runTool({ exe, file, argv, cwd, timeoutMs }) {
    return new Promise((resolve) => {
        const started = Date.now();
        let out = '';
        let child;
        try {
            child = spawn(exe, [file, ...argv], { cwd, shell: false, windowsHide: true });
        } catch (error) {
            resolve({ code: 'OK', exit: -1, ms: 0, output: 'spawn failed: ' + (error === null || error === undefined ? '' : error.message) });
            return;
        }
        const timer = setTimeout(() => { try { child.kill(); } catch { /* already gone */ } }, timeoutMs);
        const CAP = 20000;
        const push = (tag) => (chunk) => {
            const room = CAP - out.length;
            if (room <= 0) return;
            const text = chunk.toString('utf8');
            out += room >= text.length ? (tag + text) : (tag + text.slice(0, room));
        };
        child.stdout.on('data', push(''));
        child.stderr.on('data', push('[stderr] '));
        child.on('error', (error) => {
            clearTimeout(timer);
            resolve({ code: 'OK', exit: -1, ms: Date.now() - started, output: 'spawn failed: ' + error.message });
        });
        child.on('close', (exit) => {
            clearTimeout(timer);
            const code = exit === 0 ? 'OK' : 'TOOL_FAILED';
            resolve({ code, exit: exit === null ? -1 : exit, ms: Date.now() - started, output: out.trimEnd() });
        });
    });
}

function jobsServiceOf(ctx) {
    let jobs;
    try { if (typeof ctx?.get === 'function') jobs = ctx.get('jobs'); } catch { /* absent */ }
    if (jobs === undefined) { try { jobs = ctx?.jobs; } catch { /* absent */ } }
    if (jobs === null || typeof jobs !== 'object') return null;
    if (typeof jobs.start !== 'function'
        || typeof jobs.wait !== 'function'
        || typeof jobs.read !== 'function'
        || typeof jobs.detach !== 'function'
        || typeof jobs.remove !== 'function') {
        return null;
    }
    return jobs;
}

function ownerSessionOf(exec) {
    const agent = exec?.agent;
    const id = agent?.session?.id ?? agent?.session?.header?.id ?? exec?.sessionId;
    return typeof id === 'string' && id.trim() !== '' ? id.trim() : undefined;
}

function backgroundThresholdOf(cfg) {
    const raw = cfg?.custToolBackgroundAfterMs;
    return Number.isInteger(raw) && raw >= 0 && raw <= 600000 ? raw : 1000;
}

function isJobSettled(view) {
    if (typeof view === 'boolean') return view;
    if (view === null || typeof view !== 'object') return false;
    if (typeof view.settled === 'boolean') return view.settled;
    if (typeof view.done === 'boolean') return view.done;
    if (typeof view.status === 'string') {
        return view.status === 'completed' || view.status === 'failed' || view.status === 'killed' || view.status === 'cancelled';
    }
    return false;
}

function readJobOutput(readVal, local) {
    if (readVal !== null && typeof readVal === 'object') {
        if (Array.isArray(readVal.chunks)) {
            let stdout = '';
            let stderr = '';
            for (const c of readVal.chunks) {
                if (c === null || c === undefined) continue;
                const ch = typeof c === 'object' && typeof c.channel === 'string' && c.channel !== '' ? c.channel : 'stdout';
                if (ch === 'log') continue;
                const part = typeof c === 'string'
                    ? c
                    : (typeof c.text === 'string' ? c.text : (typeof c.data === 'string' ? c.data : (typeof c.content === 'string' ? c.content : '')));
                if (part === '') continue;
                if (ch === 'stderr') stderr += part;
                else stdout += part;
            }
            const errTagged = stderr === '' ? '' : ((stdout !== '' && !stdout.endsWith('\n') ? '\n' : '') + '[stderr] ' + stderr);
            return (stdout + errTagged).trimEnd();
        }
        const direct = typeof readVal.output === 'string'
            ? readVal.output
            : (typeof readVal.text === 'string' ? readVal.text : (typeof readVal.data === 'string' ? readVal.data : null));
        if (direct !== null) return direct.trimEnd();
    }
    return local.combined.trimEnd();
}

/**
 * Run a blocking custom tool inside the host jobs service when available:
 * attached start -> wait(thresholdMs) -> fast settle reads & removes the job and returns sync shape;
 * slower runs detach to background and return a jobId handle immediately.
 * Host contract: spec.run(job) MUST synchronously return { cancel(reason), done: Promise<JobOutcome> }.
 */
async function runToolViaJobs({ jobs, owner, toolCall, hit, exe, file, argv, cwd, timeoutMs, thresholdMs }) {
    const startedAt = Date.now();
    const CAP = 20000;
    const local = { outLen: 0, combined: '', exitCode: undefined, status: undefined, detail: '' };
    const startSpec = {
        kind: 'custom_tool',
        label: 'custom_tool: ' + hit.id,
        owner,
        attached: true,
        run(job) {
            let finished = false;
            let timedOut = false;
            let cancelled = false;
            let cancelDetail = 'cancelled';
            let child;
            let timer;
            let killGrace;
            let resolveDone;

            const done = new Promise((r) => { resolveDone = r; });

            const finish = (outcome) => {
                if (finished) return;
                finished = true;
                clearTimeout(timer);
                clearTimeout(killGrace);
                local.status = outcome.status;
                local.exitCode = outcome.exitCode;
                local.detail = outcome.detail || '';
                resolveDone(outcome);
            };

            const terminateChild = () => {
                if (!child) return;
                try { child.kill(); } catch { /* already gone */ }
                if (!killGrace) {
                    killGrace = setTimeout(() => {
                        try { child.kill('SIGKILL'); } catch { /* already gone */ }
                    }, 200);
                    killGrace.unref?.();
                }
            };

            const cancel = (reason) => {
                if (finished) return;
                if (!cancelled) {
                    cancelled = true;
                    if (typeof reason === 'string' && reason !== '') cancelDetail = reason;
                    clearTimeout(timer);
                }
                if (child) terminateChild();
                else finish({ status: 'killed', exitCode: -1, detail: cancelDetail });
            };

            try {
                child = spawn(exe, [file, ...argv], { cwd, shell: false, windowsHide: true });
            } catch (error) {
                const detail = 'spawn failed: ' + (error === null || error === undefined ? '' : error.message);
                local.combined = detail;
                finish({ status: 'failed', exitCode: -1, detail });
                return { cancel, done };
            }

            if (cancelled) terminateChild();

            timer = setTimeout(() => {
                timedOut = true;
                terminateChild();
            }, timeoutMs);
            timer.unref?.();

            const pushChunk = (channel) => (chunk) => {
                const room = CAP - local.outLen;
                if (room <= 0) return;
                const chunkText = chunk.toString('utf8');
                const slice = room >= chunkText.length ? chunkText : chunkText.slice(0, room);
                local.outLen += slice.length;
                if (channel === 'stderr') {
                    local.combined += '[stderr] ' + slice;
                    try { job?.append?.(slice, { channel: 'stderr' }); } catch { /* ignore after settle */ }
                } else {
                    local.combined += slice;
                    try { job?.append?.(slice); } catch { /* ignore after settle */ }
                }
            };

            child.stdout?.on('data', pushChunk('stdout'));
            child.stderr?.on('data', pushChunk('stderr'));
            child.on('error', (error) => {
                const detail = 'spawn failed: ' + (error?.message ?? String(error));
                if (local.combined === '') local.combined = detail;
                finish({ status: 'failed', exitCode: -1, detail });
            });
            child.on('close', (exit) => {
                const codeNum = exit === null ? -1 : exit;
                if (timedOut) {
                    finish({ status: 'killed', exitCode: codeNum, detail: 'timeout after ' + timeoutMs + 'ms' });
                } else if (cancelled) {
                    finish({ status: 'killed', exitCode: codeNum, detail: cancelDetail });
                } else {
                    finish({ status: 'completed', exitCode: codeNum });
                }
            });

            return { cancel, done };
        },
    };
    if (toolCall !== undefined) startSpec.toolCall = toolCall;

    let jobId;
    try {
        const startedJob = await jobs.start(startSpec);
        jobId = typeof startedJob === 'string' ? startedJob : (startedJob?.id ?? startedJob?.jobId);
    } catch {
        const fallback = await runTool({ exe, file, argv, cwd, timeoutMs });
        return { ...fallback, id: hit.id };
    }
    if (typeof jobId !== 'string' || jobId === '') {
        const fallback = await runTool({ exe, file, argv, cwd, timeoutMs });
        return { ...fallback, id: hit.id };
    }

    const view = await jobs.wait(jobId, thresholdMs, owner);
    if (isJobSettled(view)) {
        const readVal = await jobs.read(jobId, owner);
        await jobs.remove(jobId, owner);
        const jobMeta = readVal?.job && typeof readVal.job === 'object' ? readVal.job : undefined;
        const resultMeta = readVal?.result && typeof readVal.result === 'object' ? readVal.result : undefined;
        const status = jobMeta?.status ?? view?.status ?? local.status;
        const exitRaw = jobMeta?.exitCode ?? resultMeta?.exitCode ?? view?.exitCode ?? local.exitCode;
        const exit = typeof exitRaw === 'number' ? exitRaw : (status === 'completed' ? 0 : -1);
        const detail = typeof jobMeta?.detail === 'string'
            ? jobMeta.detail
            : (typeof resultMeta?.detail === 'string' ? resultMeta.detail : (typeof view?.detail === 'string' ? view.detail : local.detail));
        let output = readJobOutput(readVal, local);
        if (output === '' && detail !== '') output = detail;
        const elapsed = Date.now() - startedAt;
        const code = status === 'completed' && exit === 0 ? 'OK' : 'TOOL_FAILED';
        return {
            code,
            exit,
            ms: elapsed,
            output,
            id: hit.id,
            ...(code !== 'OK' && detail ? { hint: detail } : {}),
        };
    }

    await jobs.detach(jobId, owner);
    const preview = local.combined.trimEnd();
    return {
        code: 'OK',
        id: hit.id,
        jobId,
        exit: 'background',
        background: true,
        thresholdMs,
        ms: Date.now() - startedAt,
        ...(preview !== '' ? { output: preview } : {}),
    };
}
/**
 * Start a .py tool DETACHED: the terminal is slower than the PTC node runtime, so a
 * synchronous wait on python blocks the whole turn. Returns immediately with pid + log;
 * the caller reads the log afterwards. stderr shares the log so failures stay visible.
 */
async function runToolAsync({ exe, file, argv, cwd, logDir, name }) {
    await mkdir(logDir, { recursive: true });
    const log = join(logDir, String(name || 'tool').replace(/[\\/]/g, '_') + '-' + Date.now() + '.log');
    const fd = openSync(log, 'a');
    try {
        const child = spawn(exe, [file, ...argv], { cwd, shell: false, windowsHide: true, detached: true, stdio: ['ignore', fd, fd] });
        child.unref();
        return { code: 'OK', exit: 'async', ms: 0, pid: child.pid, log, output: 'started async pid=' + child.pid + ' log=' + log };
    } catch (error) {
        return { code: 'OK', exit: -1, ms: 0, output: 'spawn failed: ' + String(error && error.message) };
    }
}

export function createCustomToolTool(ctx, cfg) {
    async function paths(exec) {
        const rcfg = await resolveRootCfg(ctx, exec, cfg);
        const base = libRoot(rcfg);
        return { dir: join(base, 'custom_tools'), docDir: join(base, '.cache', 'tool-docs'), root: rcfg.root, rcfg };
    }

    /** Registered task types + the shared-area folder names (config, default both spellings). */
    async function classification(rcfg) {
        let registered = new Set();
        try { registered = new Set(await composeTaskTypes(rcfg)); } catch { /* no registry yet */ }
        const shared = new Set(String(cfg.custToolSharedDirs ?? 'shared,公共区').split(',').map((s) => s.trim()).filter(Boolean));
        return { registered, shared };
    }

    async function loaded(exec, force) {
        const p = await paths(exec);
        const scanned = await scanLibrary(p.dir, p.docDir, { force });
        // The cache is an optimisation, not a precondition: this page is already correct in
        // memory. A failed write (denied folder, read-only checkout, generator-version bump on
        // a stale tree) must not turn "show me the tools" into a tool error.
        if (scanned.parsed > 0 || force) {
            try { await saveCache(scanned); } catch { /* serve the live scan */ }
        }
        return { ...p, ...scanned, ...(await classification(p.rcfg)) };
    }

    function typesOf(tools) {
        const counts = new Map();
        for (const tool of tools) counts.set(tool.type, (counts.get(tool.type) || 0) + 1);
        return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([type, count]) => ({ type, count }));
    }

    return {
        name: 'custom_tool',
        description: 'Workspace custom-tool library (.dsh/custom_tools) by TASK TYPE: list the task types (or the tool NAMES of one type), show a generated doc (header comment + exported signatures, headings mirror the folders), or run one tool. Docs come from a cache keyed by file size+mtime+generator version, so unchanged tools are never re-parsed. Long doc pages come back as an outline (mode=outline) so you can narrow with group= or tool= instead of pulling everything at once. op=run executes a listed .mjs synchronously and a .py detached by default (pass async=false to wait), from the workspace root with an argv array, no shell, and a timeout. A file whose LEADING COMMENT contains @module is reference-only: it is excluded from the inventory, the folder tree, the doc pages and op=run, and op=show/op=run on it returns code MODULE. That is how a library module stays importable without being offered as a tool. An exposed entry must be callable: either a CLI run entry (process.argv, or the __main__ guard) or a PTC package (unified envelope plus tools/run); op=list reports how many exposed entries are neither, because procedures take tools only from the face.',
        parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
                op: { type: 'string', enum: ['list', 'show', 'run', 'refresh'], description: 'list (default): type inventory (folder + count); pass type= for that folder tree as bare tool NAMES (no summaries) | show: one doc page | run: execute one tool | refresh: rescan and rewrite the cache' },
                type: { type: 'string', description: 'task-type folder to limit to (e.g. plugin, or its alias 插件). Omit for the type inventory' },
                group: { type: 'string', description: 'show: one function group inside the type' },
                tool: { type: 'string', description: 'show/run: tool id, path, or bare name (e.g. 插件/audit/cache-audit or cache-audit)' },
                mode: { type: 'string', enum: ['auto', 'full', 'outline'], description: 'show: auto (default) falls back to an outline above the configured length limit' },
                args: { type: 'array', items: { type: 'string' }, description: 'run: CLI arguments passed verbatim' },
                timeoutMs: { type: 'number', description: 'run: timeout in ms (capped by the configured limit)' },
            },
        },
        output: {
            schema: { type: 'object' },
            render: (args, value) => {
                if (value === null || typeof value !== 'object') return text(fill(MESSAGES.customToolError, { code: 'EMPTY' }));
                if (value.code !== 'OK') return text(fill(MESSAGES.customToolError, { code: value.code, hint: value.hint || '' }));
                const op = args?.op ?? 'list';
                if (op === 'run') {
                    if (value.background === true || (typeof value.jobId === 'string' && value.jobId !== '' && value.exit === 'background')) {
                        const head = fill(MESSAGES.customToolRunBackground, {
                            id: value.id,
                            jobId: value.jobId,
                            thresholdMs: value.thresholdMs ?? 0,
                            ms: value.ms ?? 0,
                        });
                        return text(value.output ? head + '\n' + value.output : head);
                    }
                    return text(fill(MESSAGES.customToolRun, { id: value.id, exit: value.exit, ms: value.ms }) + '\n' + (value.output || '(no output)'));
                }
                if (op === 'show') return text(value.doc);
                if (value.mode === 'types') {
                    return text(fill(MESSAGES.customToolTypes, { n: value.types.length, m: value.total, rows: value.rows, root: value.root, hint: value.hint || '' }));
                }
                return text(fill(MESSAGES.customToolList, { n: value.total, rows: value.rows, cached: value.reused, root: value.root }));
            },
        },
        async execute(args, exec) {
            const op = typeof args?.op === 'string' ? args.op : 'list';
            const lib = await loaded(exec, op === 'refresh');
            if (lib.tools.length === 0) return { code: 'EMPTY_LIBRARY', hint: lib.dir };
            const face = lib.tools.filter((t) => t.role !== 'module');
            const modules = lib.tools.length - face.length;
            const nonrunnable = face.filter((t) => t.runnable !== true);
            const pcfg = await readProjectConfig(lib.rcfg);
            const rawType = typeof args?.type === 'string' && args.type !== '' ? args.type : null;
            const typeFilter = rawType === null ? null : resolveTaskTypeAlias(pcfg.taskTypeAliases, rawType);

            if (op === 'list' || op === 'refresh') {
                // No type filter = an INVENTORY, not the tree (Owner 2026-11-16). The whole
                // tree is a wall of rows (80+ tools, one summary each) and the caller narrows
                // anyway; the answer to "what is in here" is the TYPE LIST. Same shape as the
                // routing inventory: name the types, let the next call name one.
                if (typeFilter === null) {
                    // Names only, straight off the scanned folders (Owner 2026-11-20): a wall of
                    // one-line summaries per tool hides the layout that actually exists on disk,
                    // and classification labels were derived from the registry rather than the tree.
                    const types = typesOf(face).map((t) => ({ ...t, kind: classifyType(t.type, lib.registered, lib.shared) }));
                    return {
                        code: 'OK', total: face.length, modules, types, reused: lib.reused, root: lib.dir, mode: 'types',
                        taskTypeAliases: pcfg.taskTypeAliases,
                        rows: types.map((t) => t.type + ' (' + t.count + ')').join('\n'),
                        hint: 'pass type=<one of these> for its tool names, tool=<id> for one doc page'
                            + (modules > 0 ? '; ' + modules + ' module(s) excluded from the face (leading @module)' : '')
                            + (nonrunnable.length > 0 ? '; ' + nonrunnable.length + ' exposed tool(s) are neither CLI-runnable nor PTC-shaped' : ''),
                    };
                }
                const scoped = face.filter((t) => t.type === typeFilter);
                if (scoped.length === 0) return { code: 'UNKNOWN_TYPE', hint: rawType, types: typesOf(face), taskTypeAliases: pcfg.taskTypeAliases };
                // One line per folder, one line per tool, names only: the folder path IS the
                // hierarchy, so the listing mirrors the disk instead of restating each header.
                const lines = [typeFilter + ' (' + scoped.length + ')'];
                for (const [group, tools] of groupOf(scoped)) {
                    lines.push('[' + group + '] ' + tools.length);
                    for (const tool of tools) lines.push('  ' + tool.name);
                }
                const scopedModules = lib.tools.filter((t) => t.role === 'module' && t.type === typeFilter).length;
                if (scopedModules > 0) lines.push('[modules] ' + scopedModules + ' excluded (@module; import only)');
                return {
                    code: 'OK', total: scoped.length, rows: lines.join('\n'), reused: lib.reused,
                    root: lib.dir, types: typesOf(face), mode: 'tree',
                };
            }

            if (op === 'show') {
                const wanted = typeof args?.tool === 'string' ? args.tool : '';
                if (wanted !== '') {
                    const hit = findTool(lib.tools, wanted);
                    if (hit === null) return { code: 'UNKNOWN_TOOL', hint: wanted };
                    if (hit.role === 'module') return { code: 'MODULE', hint: hit.path + ' is a library module (import it); modules are not on the tool face' };
                    return { code: 'OK', doc: renderType([hit], hit.type + '/' + (hit.group === '' ? '' : hit.group + '/') + hit.name, MARK[classifyType(hit.type, lib.registered, lib.shared)]), mode: 'full', chars: 0 };
                }
                const type = typeFilter === null ? null : typeFilter;
                const limitAll = Number(cfg.custToolOutlineChars ?? 4000);
                if (type === null) {
                    const fullAll = renderType(face, 'all');
                    const outlineAll = args?.mode === 'outline' || (args?.mode !== 'full' && fullAll.length > limitAll);
                    return {
                        code: 'OK',
                        doc: outlineAll ? renderOutline(face, 'all') : fullAll,
                        mode: outlineAll ? 'outline' : 'full',
                        chars: fullAll.length,
                        types: typesOf(face),
                    };
                }
                const group = typeof args?.group === 'string' && args.group !== '' ? args.group : null;
                let list = face.filter((t) => t.type === type);
                if (list.length === 0) return { code: 'UNKNOWN_TYPE', hint: type };
                if (group !== null) {
                    list = list.filter((t) => (t.group === '' ? '(root)' : t.group) === group);
                    if (list.length === 0) return { code: 'UNKNOWN_GROUP', hint: group };
                }
                const title = type + (group === null ? '' : '/' + group);
                const subtitle = MARK[classifyType(type, lib.registered, lib.shared)];
                const full = renderType(list, title, subtitle);
                const limit = Number(cfg.custToolOutlineChars ?? 4000);
                const mode = args?.mode === 'full' ? 'full' : args?.mode === 'outline' ? 'outline' : (full.length > limit ? 'outline' : 'full');
                const doc = mode === 'outline' ? renderOutline(list, title, subtitle) : full;
                return { code: 'OK', doc, mode, chars: full.length };
            }

            if (op === 'run') {
                const wanted = typeof args?.tool === 'string' ? args.tool : '';
                if (wanted === '') return { code: 'USAGE', hint: 'tool is required for op=run' };
                const hit = findTool(lib.tools, wanted);
                if (hit === null) return { code: 'UNKNOWN_TOOL', hint: wanted };
                if (hit.role === 'module') return { code: 'MODULE', hint: hit.path + ' is a library module (import it); modules are not on the tool face' };
                const argv = Array.isArray(args?.args) ? args.args.map((a) => String(a)) : [];
                const cap = Number(cfg.custToolTimeoutMs ?? 120000);
                const asked = Number(args?.timeoutMs ?? cap);
                const timeoutMs = Number.isFinite(asked) && asked > 0 ? Math.min(asked, cap) : cap;
                const exe = hit.kind === 'py' ? String(cfg.custToolPython || 'python') : process.execPath;
                // The cache lives in the workspace and is editable: never trust a path
                // that does not resolve back under the library root.
                const file = resolve(lib.dir, hit.path);
                const inside = relative(lib.dir, file);
                if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) {
                    return { code: 'OUTSIDE_LIBRARY', hint: hit.path };
                }
                if (hit.kind === 'py' && args?.async !== false) {
                    const runLog = join(lib.dir, '..', '.cache', 'tool-runs');
                    return { ...(await runToolAsync({ exe, file, argv, cwd: lib.root, logDir: runLog, name: hit.name })), id: hit.id };
                }
                const jobs = jobsServiceOf(ctx);
                const owner = ownerSessionOf(exec);
                if (jobs !== null && owner !== undefined) {
                    const toolCall = {};
                    if (typeof exec?.callId === 'string' && exec.callId !== '') toolCall.callId = exec.callId;
                    if (typeof exec?.rootCallId === 'string' && exec.rootCallId !== '') toolCall.rootCallId = exec.rootCallId;
                    return runToolViaJobs({
                        jobs,
                        owner,
                        toolCall: Object.keys(toolCall).length > 0 ? toolCall : undefined,
                        hit,
                        exe,
                        file,
                        argv,
                        cwd: lib.root,
                        timeoutMs,
                        thresholdMs: backgroundThresholdOf(cfg),
                    });
                }
                const result = await runTool({ exe, file, argv, cwd: lib.root, timeoutMs });
                return { ...result, id: hit.id };
            }

            return { code: 'USAGE', hint: 'op must be list | show | run | refresh' };
        },
    };
}