// settings.js — 一个 JSON 文件 + 一个 HTTP 端点，存本插件的可调项。
// 存盘值在启动时与每次保存后覆盖到活动 config 对象上，消费方按调用时读取即可热生效。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseDuration, formatDuration } from './duration.js';
import { parseModelIdle, formatModelIdle, parseCooldown, formatCooldown } from './models.js';

const HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');

export function settingsFile(plugin) {
    return path.join(HOME, plugin, 'config.json');
}

export function readStored(plugin) {
    // 旧名存盘值仍可读：改名后首次启动从 cache-keepalive 迁移。
    for (const name of [plugin, plugin === 'cache-keepalive' ? 'cache-keepalive' : null]) {
        if (name === null) continue;
        try {
            const raw = JSON.parse(fs.readFileSync(settingsFile(name), 'utf8'));
            if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) return raw;
        } catch { /* 无此文件或坏值：试下一个候选 */ }
    }
    return {};
}

export function writeStored(plugin, values) {
    const file = settingsFile(plugin);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(values, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, file);
}

export function coerce(field, value) {
    if (field.type === 'boolean') {
        if (typeof value !== 'boolean') throw new Error(field.key + ': expected boolean');
        return value;
    }
    if (field.type === 'enum') {
        const allowed = (field.options || []).map((option) => option.value);
        if (allowed.indexOf(String(value)) < 0) throw new Error(field.key + ': not one of ' + allowed.join('|'));
        return String(value);
    }
    if (field.type === 'duration') {
        const ms = parseDuration(String(value));
        if (field.min !== undefined && ms < field.min) throw new Error(field.key + ': below ' + formatDuration(field.min));
        if (field.max !== undefined && ms > field.max) throw new Error(field.key + ': above ' + formatDuration(field.max));
        return formatDuration(ms);
    }
    if (field.type === 'number') {
        const n = Number(value);
        if (!Number.isFinite(n)) throw new Error(field.key + ': expected number');
        const min = field.min === undefined ? -Infinity : field.min;
        const max = field.max === undefined ? Infinity : field.max;
        if (n < min || n > max) throw new Error(field.key + ': out of range [' + min + ', ' + max + ']');
        return field.integer === false ? n : Math.trunc(n);
    }
    if (field.type === 'durationMap') {
        if (typeof value !== 'string') throw new Error(field.key + ': expected string');
        if (field.maxLength !== undefined && value.length > field.maxLength) throw new Error(field.key + ': too long');
        return formatModelIdle(parseModelIdle(value));
    }
    if (field.type === 'cooldownMap') {
        if (typeof value !== 'string') throw new Error(field.key + ': expected string');
        if (field.maxLength !== undefined && value.length > field.maxLength) throw new Error(field.key + ': too long');
        return formatCooldown(parseCooldown(value));
    }
    if (field.type === 'string') {
        if (typeof value !== 'string') throw new Error(field.key + ': expected string');
        if (field.maxLength !== undefined && value.length > field.maxLength) throw new Error(field.key + ': too long');
        return value;
    }
    throw new Error(field.key + ': unsupported type ' + String(field.type));
}

export function overlayStored(plugin, fields, cfg) {
    const stored = readStored(plugin);
    for (const field of fields) {
        if (stored[field.key] === undefined) continue;
        try { cfg[field.key] = coerce(field, stored[field.key]); } catch { /* 手改坏值不阻塞启动 */ }
    }
    return cfg;
}

function snapshot(plugin, fields, cfg) {
    const values = {};
    for (const field of fields) values[field.key] = cfg[field.key] === undefined ? null : cfg[field.key];
    return { ok: true, plugin, values, fields };
}

function readJson(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on('data', (chunk) => {
            size += chunk.length;
            if (size > 64 * 1024) { reject(new Error('body too large')); req.destroy(); return; }
            chunks.push(chunk);
        });
        req.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8').trim();
            if (text === '') return resolve({});
            try { resolve(JSON.parse(text)); } catch { reject(new Error('invalid JSON body')); }
        });
        req.on('error', reject);
    });
}

function send(res, status, body) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
}

export async function handleSettings(plugin, fields, cfg, req, res) {
    const byKey = new Map(fields.map((field) => [field.key, field]));
    try {
        if (req.method === 'GET') return send(res, 200, snapshot(plugin, fields, cfg));
        if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'method not allowed' });
        const body = await readJson(req);
        if (body === null || typeof body !== 'object' || Array.isArray(body)) {
            return send(res, 400, { ok: false, error: 'body must be an object of {key: value}' });
        }
        const patch = {};
        for (const [key, value] of Object.entries(body)) {
            const field = byKey.get(key);
            if (field === undefined) return send(res, 400, { ok: false, error: 'unknown key: ' + key });
            patch[key] = coerce(field, value);
        }
        if (Object.keys(patch).length === 0) return send(res, 400, { ok: false, error: 'empty patch' });
        writeStored(plugin, { ...readStored(plugin), ...patch });
        Object.assign(cfg, patch);
        return send(res, 200, snapshot(plugin, fields, cfg));
    } catch (error) {
        return send(res, 400, { ok: false, error: error instanceof Error ? error.message : String(error) });
    }
}
