/**
 * Pure message-repair rules for `dsh-request-guard` (stage B).
 */
import { MESSAGES, render } from '../messages.js';

const EMPTY = '';

function isBlank(value) {
    return typeof value !== 'string' || value.trim() === EMPTY;
}

function blocksOf(message) {
    return Array.isArray(message?.content) ? message.content : null;
}

/** tool-call ids declared by an assistant message (surviving ones only). */
export function toolCallIds(message) {
    const blocks = blocksOf(message);
    if (message?.role !== 'assistant' || blocks === null) return [];
    const ids = [];
    for (const block of blocks) {
        if (block?.type !== 'tool-call') continue;
        if (typeof block.id !== 'string' || block.id === EMPTY) continue;
        if (isBlank(block.name)) continue;
        ids.push(block.id);
    }
    return ids;
}

/** results carried by a toolResult message. */
export function resultIds(message) {
    const blocks = blocksOf(message);
    if (message?.role === 'tool') {
        return typeof message.toolCallId === 'string' && message.toolCallId !== EMPTY ? [message.toolCallId] : [];
    }
    if (message?.role !== 'toolResult' || blocks === null) return [];
    const ids = [];
    for (const block of blocks) {
        if (block?.type === 'tool-result' && typeof block.toolCallId === 'string' && block.toolCallId !== EMPTY) ids.push(block.toolCallId);
    }
    return ids;
}

function repairAssistant(message, report) {
    const blocks = blocksOf(message);
    if (message?.role !== 'assistant' || blocks === null) return { message, changed: false };
    let changed = false;
    const next = [];
    for (const block of blocks) {
        if (block?.type !== 'tool-call') { next.push(block); continue; }
        if (isBlank(block.name)) {
            report.droppedNamelessCalls += 1;
            changed = true;
            continue;
        }
        let out = block;
        const args = block.arguments;
        // DSH-native Assistant tool-call blocks store raw JSON strings
        // (dsh-llm ToolCallBlock.arguments: string). Only non-string values
        // are malformed; preserve valid raw JSON strings byte-for-byte.
        if (typeof args !== 'string') {
            let normalized = '{}';
            if (args !== null && typeof args === 'object' && !Array.isArray(args)) {
                try { normalized = JSON.stringify(args); } catch { normalized = '{}'; }
            }
            out = { ...out, arguments: normalized };
            report.normalizedArguments += 1;
            changed = true;
        }
        next.push(out);
    }
    if (!changed) return { message, changed: false };
    if (next.length === 0) return { message: null, changed: true }; // whole assistant body was a nameless call
    return { message: { ...message, content: next }, changed: true };
}

function syntheticResultMessage(callId, toolName, modern = false) {
    const text = render(MESSAGES.syntheticResult, { tool: toolName ?? 'unknown' });
    if (modern) {
        return {
            role: 'tool',
            source: { kind: 'tool', callId },
            toolCallId: callId,
            content: [{ type: 'text', text }],
            isError: true,
        };
    }
    return {
        role: 'toolResult',
        content: [{
            type: 'tool-result',
            toolCallId: callId,
            content: [{ type: 'text', text }],
            isError: true,
        }],
    };
}

/**
 * Repair an outbound message array.
 *
 * @param {Array<object>} messages
 * @returns {{ messages: Array<object>, report: object, changed: boolean }}
 *   `messages` is the ORIGINAL array identity when nothing changed (cheap equality check).
 */
export function repairMessages(messages, options = {}) {
    const report = {
        droppedNamelessCalls: 0,
        droppedOrphanResults: 0,
        droppedStrandedResults: 0,
        synthesizedResults: 0,
        normalizedArguments: 0,
        droppedAssistants: 0,
    };
    if (!Array.isArray(messages) || messages.length === 0) return { messages, report, changed: false };
    // Protocol comes from an explicit option or from the result messages themselves:
    // 0.4 uses role 'tool'; older logs use role 'toolResult' with tool-result blocks.
    // With neither marker, never guess a wire format — skip synthesis and fail open.
    const hasLegacyResult = messages.some((message) => message?.role === 'toolResult'
        || (blocksOf(message) ?? []).some((block) => block?.type === 'tool-result'));
    const hasModernResult = messages.some((message) => message?.role === 'tool');
    const requested = options.format;
    let modern = false;
    let synthesize = false;
    if (requested === 'modern') { modern = true; synthesize = true; }
    else if (requested === 'legacy') { modern = false; synthesize = true; }
    else if (hasModernResult && !hasLegacyResult) { modern = true; synthesize = true; }
    else if (hasLegacyResult && !hasModernResult) { modern = false; synthesize = true; }

    // Pass 1: assistant blocks (R1/R5). Remember ids that survive per message.
    const staged = messages.map((message) => repairAssistant(message, report));
    const kept = [];
    for (const step of staged) {
        if (step.message === null) report.droppedAssistants += 1;
        else kept.push(step.message);
    }

    // Pass 2: adjacency (R2/R3/R4).
    const out = [];
    let announced = new Set(); // ids declared by any assistant seen so far
    const consumed = new Set(); // ids whose result has already been placed
    for (let index = 0; index < kept.length; index += 1) {
        const message = kept[index];
        if (message?.role === 'tool') {
            if (typeof message.toolCallId !== 'string' || message.toolCallId === EMPTY) {
                report.droppedOrphanResults += 1;
                continue;
            }
            if (!announced.has(message.toolCallId)) {
                report.droppedOrphanResults += 1;
                continue;
            }
            if (consumed.has(message.toolCallId)) {
                report.droppedStrandedResults += 1;
                continue;
            }
            consumed.add(message.toolCallId);
            out.push(message);
            continue;
        }
        if (message?.role === 'toolResult') {
            const blocks = blocksOf(message) ?? [];
            const keptBlocks = [];
            let orphan = 0;
            let stranded = 0;
            for (const block of blocks) {
                if (block?.type !== 'tool-result') { keptBlocks.push(block); continue; }
                if (!announced.has(block.toolCallId)) { orphan += 1; continue; }
                if (consumed.has(block.toolCallId)) { stranded += 1; continue; } // R4: duplicate / replayed result
                consumed.add(block.toolCallId);
                keptBlocks.push(block);
            }
            if (orphan > 0) report.droppedOrphanResults += 1;
            if (stranded > 0) report.droppedStrandedResults += 1;
            if (keptBlocks.length === 0) continue;
            out.push(orphan + stranded > 0 ? { ...message, content: keptBlocks } : message);
            continue;
        }

        const callIds = toolCallIds(message);
        out.push(message);
        for (const id of callIds) announced.add(id);
        if (callIds.length === 0) continue;

        // R3: a call whose result never shows up in the messages that
        // immediately follow gets a synthetic one. Look ahead first — the real
        // result is never replaced by a synthetic duplicate.
        const ahead = new Set();
        for (let cursor = index + 1; cursor < kept.length && (kept[cursor]?.role === 'toolResult' || kept[cursor]?.role === 'tool'); cursor += 1) {
            for (const id of resultIds(kept[cursor])) {
                if (callIds.includes(id) && !consumed.has(id)) ahead.add(id);
            }
        }
        for (const id of callIds) {
            if (consumed.has(id) || ahead.has(id)) continue;
            if (!synthesize) continue;
            consumed.add(id);
            const block = blocksOf(message).find((b) => b?.type === 'tool-call' && b.id === id);
            out.push(syntheticResultMessage(id, block?.name, modern));
            report.synthesizedResults += 1;
        }
    }

    const changed = out.length !== messages.length
        || out.some((message, index) => message !== messages[index])
        || report.droppedNamelessCalls > 0 || report.droppedOrphanResults > 0
        || report.droppedStrandedResults > 0
        || report.synthesizedResults > 0 || report.normalizedArguments > 0
        || report.droppedAssistants > 0;
    if (!changed) return { messages, report, changed: false };
    return { messages: out, report, changed: true };
}
