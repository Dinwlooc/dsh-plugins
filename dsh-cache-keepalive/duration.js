// duration.js — 时长文本与毫秒值互转。
// 文法：s/m/h/d 可任意混用并求和（如 1h30m、90s、2d）；ms 只接受独立写法（如 500ms），
// 与其他单位混写判为错误；无单位、负数、空串与未知单位一律抛错。
const UNITS = Object.freeze({ d: 86400000, h: 3600000, m: 60000, s: 1000 });
const MS_RE = /^\d+(?:\.\d+)?ms$/;
const PART_RE = /(\d+(?:\.\d+)?)([dhms])/g;

export function parseDuration(input) {
    if (typeof input !== 'string') throw new Error('duration: expected string');
    const text = input.trim().toLowerCase();
    if (text === '') throw new Error('duration: empty');
    if (text.indexOf('-') >= 0) throw new Error('duration: negative not allowed');
    if (MS_RE.test(text)) return Math.round(parseFloat(text.slice(0, -2)));
    if (text.indexOf('ms') >= 0) throw new Error('duration: ms cannot be combined with other units');
    const stripped = text.replace(/\s+/g, '');
    if (/[^0-9dhms.]/.test(stripped)) throw new Error('duration: unexpected character in "' + input.trim() + '"');
    let total = 0;
    let consumed = 0;
    PART_RE.lastIndex = 0;
    let match = PART_RE.exec(stripped);
    while (match !== null) {
        if (match.index !== consumed) throw new Error('duration: unexpected text "' + stripped.slice(consumed, match.index) + '"');
        total += parseFloat(match[1]) * UNITS[match[2]];
        consumed = match.index + match[0].length;
        match = PART_RE.exec(stripped);
    }
    if (consumed === 0 || consumed !== stripped.length) throw new Error('duration: cannot parse "' + input.trim() + '"');
    return Math.round(total);
}

export function formatDuration(ms) {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) throw new Error('duration: cannot format ' + String(ms));
    if (ms < 1000) return Math.round(ms) + 'ms';
    let rest = Math.round(ms);
    const parts = [];
    for (const unit of ['d', 'h', 'm', 's']) {
        const size = UNITS[unit];
        const count = Math.floor(rest / size);
        if (count > 0) { parts.push(count + unit); rest -= count * size; }
    }
    if (rest > 0) parts.push(rest + 'ms');
    return parts.join('');
}

export function parseDurationIn(text, min, max) {
    const ms = parseDuration(text);
    if (min !== undefined && ms < min) throw new Error('duration: below ' + formatDuration(min));
    if (max !== undefined && ms > max) throw new Error('duration: above ' + formatDuration(max));
    return ms;
}
