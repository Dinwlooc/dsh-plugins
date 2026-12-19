/**
 * lib/rollback.js — pure planning/building helpers for small-step context rollback.
 *
 * A rollback replaces the last completed assistant step unit on the session surface
 * (the assistant/message plus every tool/result that belongs to the same turn+step)
 * with one warning message using the host's documented surface `replace` operation.
 * The log stays append-only; every prefix node before startSeq keeps its identity and
 * position, so the cacheable prefix before the cut is untouched.
 */
import { randomUUID } from 'node:crypto';
import { MESSAGES, render } from '../messages.js';

const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** Flatten whitespace, strip control chars, redact common secrets, then cap length. */
export function cleanText(value, maxChars) {
    if (typeof value !== 'string') return '';
    let text = value.replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim();
    text = text
        .replace(/(bearer\s+)[A-Za-z0-9._~+\/-]+=*/gi, '$1[REDACTED]')
        .replace(/((?:api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|authorization)\s*[:=]\s*)[^\s,;]+/gi, '$1[REDACTED]')
        .replace(/(https?:\/\/)[^:@\s\/]+:[^@\s\/]+@/gi, '$1[REDACTED]@');
    if (Number.isInteger(maxChars) && maxChars > 0 && text.length > maxChars) {
        text = text.slice(0, Math.max(0, maxChars - 1)) + '…';
    }
    return text;
}

/** Extract tool-call blocks from an assistant message (name + raw/JSON arguments). */
export function extractToolCalls(message) {
    const blocks = Array.isArray(message?.content) ? message.content : [];
    const calls = [];
    for (const block of blocks) {
        if (block === null || typeof block !== 'object' || block.type !== 'tool-call') continue;
        let args = block.arguments;
        if (typeof args !== 'string') {
            try { args = JSON.stringify(args ?? {}); } catch { args = String(args); }
        }
        calls.push({ name: typeof block.name === 'string' && block.name.length > 0 ? block.name : 'unknown', arguments: args });
    }
    return calls;
}

/** Render a compact, bounded tool-call snippet from extracted calls. */
export function describeToolCalls(calls, maxChars) {
    if (!Array.isArray(calls) || calls.length === 0) return '';
    const parts = calls.map((call) => cleanText(call.name, 80) + '(' + cleanText(call.arguments, Number.isInteger(maxChars) ? maxChars : 0) + ')');
    return cleanText(parts.join('; '), maxChars);
}

function eventToolCallIds(event) {
    const message = event?.data?.message;
    const blocks = Array.isArray(message?.content) ? message.content : [];
    const ids = [];
    for (const block of blocks) {
        if (block && block.type === 'tool-call' && typeof block.id === 'string' && block.id.length > 0) ids.push(block.id);
    }
    return ids;
}

function eventToolResultIds(event) {
    const message = event?.data?.message;
    const ids = [];
    if (message && typeof message.toolCallId === 'string' && message.toolCallId.length > 0) ids.push(message.toolCallId);
    if (message && message.source && typeof message.source.callId === 'string' && message.source.callId.length > 0) ids.push(message.source.callId);
    const blocks = Array.isArray(message?.content) ? message.content : [];
    for (const block of blocks) {
        if (block && block.type === 'tool-result' && typeof block.toolCallId === 'string' && block.toolCallId.length > 0) ids.push(block.toolCallId);
    }
    return [...new Set(ids)];
}

/**
 * Select the last completed assistant step unit on the current surface.
 * Returns { ok:false, reason } for every shape that must not be touched.
 */
export function planRollback(session) {
    const nodes = session?.surface?.nodes;
    if (!Array.isArray(nodes) || nodes.length === 0) return { ok: false, reason: 'no-surface' };
    if (typeof session.eventAt !== 'function') return { ok: false, reason: 'no-event-access' };
    const events = nodes.map((seq) => { try { return session.eventAt(seq); } catch { return undefined; } });
    let startIndex = -1;
    for (let index = events.length - 1; index >= 0; index -= 1) {
        if (events[index]?.type === 'assistant/message') { startIndex = index; break; }
    }
    if (startIndex < 0) return { ok: false, reason: 'no-previous-step' };
    const assistantEvent = events[startIndex];
    const assistantTurn = assistantEvent.data?.turn;
    const assistantStep = assistantEvent.data?.step;
    if (!Number.isInteger(assistantTurn) || !Number.isInteger(assistantStep)) return { ok: false, reason: 'assistant-coordinates-missing' };
    let endIndex = startIndex;
    while (endIndex + 1 < events.length) {
        const next = events[endIndex + 1];
        if (next?.type !== 'tool/result') break;
        if (next.data?.turn !== assistantTurn || next.data?.step !== assistantStep) break;
        endIndex += 1;
    }
    const spanEvents = events.slice(startIndex, endIndex + 1);
    const shadowedSeqs = nodes.slice(startIndex, endIndex + 1);
    if (shadowedSeqs.some((seq) => !Number.isSafeInteger(seq))) return { ok: false, reason: 'invalid-seq' };
    const callIds = eventToolCallIds(assistantEvent);
    const resultIds = [];
    for (const event of spanEvents.slice(1)) {
        if (event?.type === 'tool/result') resultIds.push(...eventToolResultIds(event));
    }
    const callSet = new Set(callIds);
    const resultSet = new Set(resultIds);
    if (callSet.size !== resultSet.size || [...callSet].some((id) => !resultSet.has(id))) {
        return { ok: false, reason: 'tool-pairing-mismatch', callIds, resultIds };
    }
    return {
        ok: true,
        startSeq: shadowedSeqs[0],
        endSeq: shadowedSeqs[shadowedSeqs.length - 1],
        shadowedSeqs,
        assistantEvent,
        turn: assistantTurn,
        step: assistantStep,
        toolCalls: extractToolCalls(assistantEvent.data?.message),
    };
}

/** Build the warning text for one rollback. */
export function buildWarningText({ failure, plan, cfg, consecutive, max }) {
    const code = cleanText(failure?.code ?? 'UNKNOWN', 80);
    const detail = cleanText(failure?.message ?? '', cfg.failureMessageMaxChars);
    const failureDetail = detail.length > 0 ? ': ' + detail : '';
    let snippetLine;
    if (cfg.includeToolCallSnippet === false) {
        snippetLine = MESSAGES.toolCallSnippetOmitted;
    } else {
        const snippet = describeToolCalls(plan.toolCalls, cfg.toolCallSnippetMaxChars);
        snippetLine = snippet.length > 0
            ? render(MESSAGES.toolCallSnippetLine, { snippet })
            : MESSAGES.toolCallSnippetUnavailable;
    }
    return render(MESSAGES.rollbackWarning, {
        code,
        failureDetail,
        startSeq: plan.startSeq,
        endSeq: plan.endSeq,
        count: plan.shadowedSeqs.length,
        snippetLine,
        rollback: consecutive,
        max,
    });
}

/** Build the session.append arguments for the replacement warning event. */
export function buildReplacement({ channel, warningText, plan, turn, step, makeId = randomUUID }) {
    if (!Number.isInteger(turn) || !Number.isInteger(step) || turn < 1 || step < 1) return null;
    const opts = {
        surfaceOp: { op: 'replace', startSeq: plan.startSeq, endSeq: plan.endSeq },
        sourceEventSeqs: [...plan.shadowedSeqs],
    };
    if (channel === 'user') {
        return {
            type: 'user/message',
            data: {
                role: 'user',
                id: makeId(),
                content: [{ type: 'text', text: warningText }],
                source: { kind: 'request-guard', form: 'rollback-warning' },
            },
            opts,
        };
    }
    return {
        type: 'developer/message',
        data: {
            turn,
            step,
            message: {
                role: 'developer',
                id: makeId(),
                content: [{ type: 'text', text: warningText }],
                source: { kind: 'cordis-host-runner' },
            },
        },
        opts,
    };
}

/** Append one surface-replace warning event; throws when the host rejects it. */
export function applyRollback(session, replacement) {
    if (typeof session?.append !== 'function') throw new Error('session.append is unavailable');
    return session.append(replacement.type, replacement.data, replacement.opts);
}
