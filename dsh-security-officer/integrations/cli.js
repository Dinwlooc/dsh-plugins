// dsh-score CLI availability check with repair hints (mirrors budget-officer probe resolution).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const REQUIRED_TOOLS = Object.freeze(['gh', 'npm']);
const CLI_CHECK_TTL_MS = 30000;
const cliCache = new Map();

function cacheKey(env) {
    return JSON.stringify([
        env && env.PATH,
        env && env.PATHEXT,
        env && env.GH_CONFIG_DIR,
        env && env.HOME,
        env && env.USERPROFILE,
    ]);
}

function extensions(env) {
    return String((env && env.PATHEXT) || process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD')
        .split(';')
        .map((ext) => ext.trim().toLowerCase())
        .filter(Boolean);
}

function checkGhAuth(env, ghPath) {
    if (!ghPath) return { status: 'unknown' };
    try {
        const result = spawnSync(ghPath, ['auth', 'status'], {
            encoding: 'utf8',
            timeout: 3000,
            windowsHide: true,
            env: { ...process.env, ...(env || {}) },
        });
        if (result.error) return { status: 'unknown' };
        const text = [result.stdout, result.stderr].filter(Boolean).join(' ').trim();
        if (result.status === 0) return { status: 'ok' };
        if (/(not logged in|please run|gh auth login|re-authenticate|invalid|bad credentials|401|403|authentication)/i.test(text)) {
            return { status: 'required', detail: text.slice(0, 200) };
        }
        return { status: 'failed', detail: text.slice(0, 200) };
    } catch {
        return { status: 'unknown' };
    }
}

function findOnPath(command, env) {
    const raw = String((env && env.PATH) || process.env.PATH || '');
    const exts = extensions(env);
    const dirs = raw.split(path.delimiter).map((item) => item.trim().replace(/^"|"$/g, '')).filter(Boolean);
    const hasExt = exts.some((ext) => command.toLowerCase().endsWith(ext));
    const names = hasExt ? [command] : exts.map((ext) => command + ext);
    for (const dir of dirs) {
        for (const name of names) {
            const candidate = path.join(dir, name);
            try {
                if (fs.statSync(candidate).isFile()) return { status: 'ok', path: candidate };
            } catch { /* keep looking */ }
        }
    }
    if (!hasExt) {
        for (const dir of dirs) {
            const candidate = path.join(dir, command + '.ps1');
            try {
                if (fs.statSync(candidate).isFile()) return { status: 'ps1-shim', path: candidate };
            } catch { /* keep looking */ }
        }
    }
    return { status: 'missing', path: null };
}

/** Return structured CLI availability for dsh-score. Never throws. */
export function checkScoreCli(env = process.env) {
    const key = cacheKey(env);
    const cached = cliCache.get(key);
    if (cached && Date.now() - cached.at < CLI_CHECK_TTL_MS) return cached.value;
    const tools = {};
    const missing = [];
    const invalid = [];
    for (const tool of REQUIRED_TOOLS) {
        let result;
        try { result = findOnPath(tool, env); } catch { result = { status: 'missing', path: null }; }
        tools[tool] = result;
        if (result.status === 'missing') missing.push(tool);
        else if (result.status !== 'ok') invalid.push(tool);
    }
    const auth = tools.gh && tools.gh.status === 'ok' ? checkGhAuth(env, tools.gh.path) : { status: 'unknown' };
    const authProblem = auth.status === 'required' || auth.status === 'failed';
    const value = {
        ok: missing.length === 0 && invalid.length === 0 && !authProblem,
        required: [...REQUIRED_TOOLS],
        missing,
        invalid,
        auth,
        tools,
    };
    if (cliCache.size >= 32) cliCache.clear();
    cliCache.set(key, { at: Date.now(), value });
    return value;
}
