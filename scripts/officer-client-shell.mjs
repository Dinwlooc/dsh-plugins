// Sync/check the canonical officer browser shell into officer client bundles.
// Usage: node dsh-plugins/scripts/officer-client-shell.mjs [--check|--write]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const canonicalPath = path.join(root, 'shared', 'officer-kit', 'client', 'officer-shell.js');
export const BEGIN_MARKER = '// BEGIN officer-client-shell (generated from shared/officer-kit/client/officer-shell.js; do not edit)';
export const END_MARKER = '// END officer-client-shell';
export const CLIENT_TARGETS = ['dsh-security-officer/client.js', 'dsh-budget-officer/client.js'];
export function canonicalBlock() {
    const source = fs.readFileSync(canonicalPath, 'utf8').replace(/\r\n/g, '\n').replace(/\n+$/, '');
    return BEGIN_MARKER + '\n' + source + '\n' + END_MARKER;
}
export function extractBlock(text) {
    const start = text.indexOf(BEGIN_MARKER);
    const end = text.indexOf(END_MARKER);
    if (start < 0 || end < 0 || end < start) return null;
    return text.slice(start, end + END_MARKER.length);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const write = process.argv.includes('--write');
    const block = canonicalBlock();
    let failures = 0;
    for (const rel of CLIENT_TARGETS) {
        const file = path.join(root, rel);
        const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
        const current = extractBlock(text);
        if (current === block) { console.log('OK ' + rel); continue; }
        if (!write) { failures += 1; console.log('FAIL ' + rel + ' :: embedded officer-client-shell drifted'); continue; }
        if (current === null) { failures += 1; console.log('FAIL ' + rel + ' :: missing officer-client-shell markers'); continue; }
        fs.writeFileSync(file, text.replace(current, block), 'utf8');
        console.log('WROTE ' + rel);
    }
    process.exit(failures === 0 ? 0 : 1);
}
