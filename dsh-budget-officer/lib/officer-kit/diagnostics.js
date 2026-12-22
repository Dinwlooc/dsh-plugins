// Officer integration kit - canonical tri-party diagnostic issue model and redaction.
export const DIAGNOSTIC_SCHEMA = 'dsh-officer-kit/diagnostic-issue@1';

const SECRET_PATTERNS = [
    [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]'],
    [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]'],
    [/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED]'],
    [/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, '[REDACTED]'],
    [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[REDACTED]'],
    [/\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,}\b/g, '[REDACTED]'],
    [/\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g, '[REDACTED]'],
    [/(Authorization\s*[:=]\s*['"`]?Bearer\s+)[A-Za-z0-9._+/=-]{16,}/gi, '$1[REDACTED]'],
    [/(\b(?:api[_-]?key|secret(?:[_-]?key)?|token|password|passwd|private[_-]?key|access[_-]?key|client[_-]?secret)\b\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|`[^`\r\n]*`|[^\s,;#]+)/gi, '$1[REDACTED]'],
    [/(https?:\/\/)[^\s/@:]+:[^\s/@]+@/gi, '$1[REDACTED]@'],
];

/** Mask known secret shapes and credential assignments in any text. */
export function redactSecrets(value, maxLength = 400) {
    let text = String(value === undefined || value === null ? '' : value);
    for (const [pattern, replacement] of SECRET_PATTERNS) {
        pattern.lastIndex = 0;
        text = text.replace(pattern, replacement);
    }
    if (Number.isFinite(maxLength) && maxLength > 0 && text.length > maxLength) {
        text = text.slice(0, Math.max(0, maxLength - 3)) + '...';
    }
    return text;
}

function localizedOrString(value) {
    if (typeof value === 'string') return redactSecrets(value);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        return { zh: redactSecrets(value.zh ?? value.en ?? ''), en: redactSecrets(value.en ?? value.zh ?? '') };
    }
    return '';
}

function normalizeUser(input, fallbackSummary) {
    const source = input && typeof input === 'object' ? input : {};
    const summary = source.summary !== undefined ? localizedOrString(source.summary) : localizedOrString(fallbackSummary);
    const title = source.title !== undefined ? localizedOrString(source.title) : { zh: '集成通道异常', en: 'Integration channel issue' };
    const nextSteps = Array.isArray(source.nextSteps) ? source.nextSteps.map(localizedOrString) : [];
    const out = { title, summary, nextSteps };
    if (Array.isArray(source.quickActionIds)) out.quickActionIds = source.quickActionIds.filter((item) => typeof item === 'string');
    if (Array.isArray(source.copyableCommands)) out.copyableCommands = source.copyableCommands.map((item) => redactSecrets(item, 400));
    return out;
}

function normalizeDeveloper(input, fallback) {
    const source = input && typeof input === 'object' ? input : {};
    const channels = source.channels && typeof source.channels === 'object' && !Array.isArray(source.channels)
        ? Object.fromEntries(Object.entries(source.channels).filter(([, v]) => v !== undefined).map(([k, v]) => [k, typeof v === 'string' ? redactSecrets(v) : v]))
        : {};
    const out = { channels };
    if (source.expectedContract !== undefined) out.expectedContract = redactSecrets(source.expectedContract);
    if (source.observed !== undefined) out.observed = redactSecrets(source.observed);
    if (source.rawError !== undefined) out.rawError = redactSecrets(source.rawError);
    if (source.versions && typeof source.versions === 'object') out.versions = { ...source.versions };
    if (out.observed === undefined && fallback) out.observed = redactSecrets(fallback);
    return out;
}

function normalizeLlm(input, fallbackSummary, facts = {}) {
    const source = input && typeof input === 'object' ? input : {};
    const factSource = { ...facts, ...(source.facts && typeof source.facts === 'object' && !Array.isArray(source.facts) ? source.facts : {}) };
    const cleanFacts = {};
    for (const [key, value] of Object.entries(factSource)) {
        if (value === undefined) continue;
        cleanFacts[key] = typeof value === 'string' ? redactSecrets(value) : value;
    }
    const out = {
        summary: redactSecrets(source.summary !== undefined ? source.summary : (fallbackSummary || '')),
        facts: cleanFacts,
    };
    if (Array.isArray(source.allowedToolCalls)) out.allowedToolCalls = source.allowedToolCalls.map((call) => ({ ...call }));
    if (source.forbiddenNote !== undefined) out.forbiddenNote = redactSecrets(source.forbiddenNote);
    return out;
}

/** Build one strict-JSON-safe tri-party issue. Never carries unredacted secret text. */
export function createDiagnosticIssue(input = {}) {
    const code = typeof input.code === 'string' && input.code !== '' ? input.code : 'E_OFFICER_ISSUE';
    const severity = ['info', 'warn', 'error', 'critical'].includes(input.severity) ? input.severity : 'error';
    const layer = ['host', 'officer', 'adapter', 'downstream', 'external', 'ui', 'patch'].includes(input.layer) ? input.layer : 'officer';
    const source = typeof input.source === 'string' && input.source !== '' ? input.source : 'officer';
    const capturedAt = typeof input.capturedAt === 'string' && input.capturedAt !== '' ? input.capturedAt : new Date().toISOString();
    const fallbackSummary = input.llm && input.llm.summary ? input.llm.summary : code;
    const issueId = typeof input.issueId === 'string' && input.issueId !== ''
        ? input.issueId
        : source + ':' + code + (input.id ? ':' + input.id : '');
    const out = {
        schema: DIAGNOSTIC_SCHEMA,
        issueId,
        code,
        severity,
        layer,
        source,
        capturedAt,
        retryable: input.retryable === true,
        redacted: true,
        user: normalizeUser(input.user, fallbackSummary),
        developer: normalizeDeveloper(input.developer, input.message),
        llm: normalizeLlm(input.llm, fallbackSummary, input.facts || {}),
    };
    if (Array.isArray(input.actions)) out.actions = input.actions.map((item) => (typeof item === 'string' ? item : { ...item }));
    if (Array.isArray(input.quickActionIds)) out.quickActionIds = input.quickActionIds.filter((item) => typeof item === 'string');
    if (input.evidence && typeof input.evidence === 'object' && !Array.isArray(input.evidence)) {
        out.evidence = Object.fromEntries(Object.entries(input.evidence).filter(([, v]) => v !== undefined).map(([k, v]) => [k, typeof v === 'string' ? redactSecrets(v) : v]));
    }
    return out;
}

export function issueFromError(error, options = {}) {
    const message = redactSecrets(error && error.message ? error.message : error);
    return createDiagnosticIssue({
        ...options,
        code: options.code || 'E_OFFICER_EXCEPTION',
        layer: options.layer || 'officer',
        source: options.source || 'officer',
        message,
        developer: { ...(options.developer || {}), rawError: message },
        llm: { ...(options.llm || {}), summary: options.llm && options.llm.summary ? options.llm.summary : message, facts: { ...(options.facts || {}), error: message } },
    });
}

export function normalizeIssues(list) {
    if (!Array.isArray(list)) return [];
    return list.filter((item) => item && typeof item === 'object' && typeof item.code === 'string').map((item) => createDiagnosticIssue(item));
}
