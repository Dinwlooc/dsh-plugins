// dsh-cert-mcp certification registry collector with schema compatibility checks.
import fs from 'node:fs';
import path from 'node:path';
import { readJson } from './shared.js';

export function collectCert(profileDir) {
    if (typeof profileDir !== 'string' || profileDir === '') return { available: false };
    const file = path.join(profileDir, 'node_modules', 'dsh-cert-mcp', 'data', 'attestations.json');
    let exists = false;
    try { exists = fs.existsSync(file); } catch { exists = false; }
    if (!exists) return { available: false };
    const parsed = readJson(file);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.entries)) {
        return { available: false, incompatible: true, reason: 'certification registry schema changed: entries[] missing' };
    }
    const grades = {};
    for (const entry of parsed.entries) {
        const grade = entry && typeof entry.grade === 'string' ? entry.grade : '?';
        grades[grade] = (grades[grade] || 0) + 1;
    }
    return {
        available: true,
        entries: parsed.entries.length,
        generatedAt: typeof parsed.generatedAt === 'string' ? parsed.generatedAt : null,
        grades,
    };
}
