// Inlined officer-kit consistency gate: every local officer plugin carries the exact canonical sources and ships them.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalBlock, CLIENT_TARGETS } from '../scripts/officer-client-shell.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const canonicalDir = path.join(root, 'shared', 'officer-kit');
const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').replace(/\n+$/, '');
const targets = [
    { dir: path.join(root, 'dsh-security-officer', 'lib', 'officer-kit'), pkg: path.join(root, 'dsh-security-officer', 'package.json') },
    { dir: path.join(root, 'dsh-budget-officer', 'lib', 'officer-kit'), pkg: path.join(root, 'dsh-budget-officer', 'package.json') },
    { dir: path.join(root, 'budget-watch', 'lib', 'officer-kit'), pkg: path.join(root, 'budget-watch', 'package.json') },
];

let pass = 0;
let fail = 0;
const check = (name, ok, detail = '') => {
    if (ok) { pass += 1; console.log('PASS ' + name); }
    else { fail += 1; console.log('FAIL ' + name + (detail ? ' :: ' + detail : '')); }
};

const canonicalFiles = fs.readdirSync(canonicalDir).filter((name) => name.endsWith('.js')).sort();
check('canonical kit exposes the unified module set', canonicalFiles.join(',') === 'actions.js,adapters.js,changelog.js,config.js,diagnostics.js,host.js,http.js,index.js,patches.js,platform-client.js,read-model.js', canonicalFiles.join(','));
const canonical = new Map(canonicalFiles.map((name) => [name, read(path.join(canonicalDir, name))]));
for (const { dir: target, pkg } of targets) {
    const rel = path.relative(root, target).split(path.sep).join('/');
    if (!fs.existsSync(target)) {
        check(rel + ' present', false, 'missing inline copy');
        continue;
    }
    const actualFiles = fs.readdirSync(target).filter((name) => name.endsWith('.js')).sort();
    check(rel + ' has the same file set', actualFiles.join(',') === canonicalFiles.join(','), actualFiles.join(','));
    for (const name of canonicalFiles) {
        const actualPath = path.join(target, name);
        const same = fs.existsSync(actualPath) && read(actualPath) === canonical.get(name);
        check(rel + '/' + name + ' matches canonical source', same, same ? '' : 'inline copy drifted; copy from shared/officer-kit');
    }
    let files = [];
    try { files = JSON.parse(read(pkg)).files || []; } catch { files = []; }
    const covers = Array.isArray(files) && files.some((entry) => typeof entry === 'string' && (entry === 'lib' || entry === 'lib/**/*.js' || entry.startsWith('lib/') && entry.includes('*')));
    check(path.relative(root, pkg).split(path.sep).join('/') + ' ships lib/officer-kit', Boolean(covers), JSON.stringify(files));
}

check('canonical officer shell source is present', fs.existsSync(path.join(canonicalDir, 'client', 'officer-shell.js')));
const shellBlock = canonicalBlock();
for (const rel of CLIENT_TARGETS) {
    const clientPath = path.join(root, rel);
    const text = fs.existsSync(clientPath) ? fs.readFileSync(clientPath, 'utf8').replace(/\r\n/g, '\n') : '';
    const start = text.indexOf('// BEGIN officer-client-shell');
    const end = text.indexOf('// END officer-client-shell');
    const embedded = start >= 0 && end >= start ? text.slice(start, end + '// END officer-client-shell'.length) : null;
    check(rel + ' embeds canonical officer shell', embedded === shellBlock, embedded === null ? 'missing markers' : 'drifted; run node dsh-plugins/scripts/officer-client-shell.mjs --write');
}

console.log('RESULT officer-kit-consistency: pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
