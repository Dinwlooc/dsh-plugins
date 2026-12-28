// Route admission fixture: every local plugin route must explicitly declare host authentication.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const SKIP = new Set(['.git', '.tmp', 'node_modules', 'dist', 'docs', 'test', 'tools', 'scripts', 'shared']);
const ALLOWED = new Set(['required', 'deny']);
const KIT_COPIES = [
    'shared/officer-kit/http.js',
    'dsh-security-officer/lib/officer-kit/http.js',
    'dsh-budget-officer/lib/officer-kit/http.js',
    'budget-watch/lib/officer-kit/http.js',
];

let pass = 0;
let fail = 0;
const check = (name, ok, detail = '') => {
    if (ok) { pass += 1; console.log('PASS ' + name); }
    else { fail += 1; console.log('FAIL ' + name + (detail ? ' :: ' + detail : '')); }
};

/** Find route registrations whose object literal omits auth or allows anonymous access. */
function routeAuthIssues(source) {
    const issues = [];
    const re = /(?:\bwebServer|\bserver)\.register\(\s*\{/g;
    let match;
    while ((match = re.exec(source)) !== null) {
        const start = match.index + match[0].length - 1;
        let depth = 0;
        let quote = null;
        let i = start;
        for (; i < source.length; i += 1) {
            const ch = source[i];
            if (quote !== null) {
                if (ch === '\\') { i += 1; continue; }
                if (ch === quote) quote = null;
                continue;
            }
            if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
            if (ch === '{') depth += 1;
            else if (ch === '}') { depth -= 1; if (depth === 0) break; }
        }
        const body = source.slice(start, i + 1);
        const line = source.slice(0, match.index).split('\n').length;
        const auth = /(?:^|[\s,{])auth(?:\s*:\s*(['"])([^'"]+)\1|(?=\s*[,}]))/.exec(body);
        if (auth === null) issues.push('line ' + line + ': route object has no explicit auth');
        else if (auth[2] !== undefined && !ALLOWED.has(auth[2])) issues.push('line ' + line + ': route auth is ' + auth[2]);
    }
    return issues;
}

check('bad sample: route without auth is reported', routeAuthIssues("ctx.webServer.register({ kind: 'exact', path: '/x', handler: () => {} });").length === 1);
check('bad sample: anonymous route is reported', routeAuthIssues("ctx.webServer.register({ kind: 'exact', auth: 'anonymous', path: '/x', handler: () => {} });").length === 1);
check('good sample: explicit required passes', routeAuthIssues("ctx.webServer.register({ kind: 'exact', auth: 'required', path: '/x', handler: () => {} });").length === 0);
check('good sample: explicit deny passes', routeAuthIssues("server.register({ kind: 'prefix', auth: 'deny', path: '/x', handler: () => {} });").length === 0);

for (const rel of KIT_COPIES) {
    const source = fs.readFileSync(path.join(root, rel), 'utf8');
    check(rel + ' defaults route auth to required', /auth = 'required'/.test(source) && /webServer\.register\(\{ kind: 'exact', path, handler, auth \}\)/.test(source));
}

const files = [];
const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (SKIP.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.js')) files.push(full);
    }
};
walk(root);
const issues = [];
let sites = 0;
for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    const found = routeAuthIssues(source);
    sites += (source.match(/(?:\bwebServer|\bserver)\.register\(\s*\{/g) || []).length;
    for (const issue of found) issues.push(path.relative(root, file).split(path.sep).join('/') + ' ' + issue);
}
check('local plugin sources were scanned', sites >= 20, 'route sites found: ' + sites);
check('every local plugin route declares explicit host auth', issues.length === 0, issues.slice(0, 6).join('; '));

console.log('RESULT route-auth: pass=' + pass + ' fail=' + fail);
process.exitCode = fail === 0 ? 0 : 1;
