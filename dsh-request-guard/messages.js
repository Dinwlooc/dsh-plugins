// messages.js — every string that enters the model context from this plugin.
// UI-only copy (settings panel, HTTP responses) stays in its own file.
export const MESSAGES = Object.freeze({
    syntheticResult: 'No result was recorded for tool "{tool}" (repaired by dsh-request-guard).',
    rollbackWarning: [
        '[request-guard] Context rolled back one step after a failed model request.',
        'Failure: {code}{failureDetail}',
        'Removed surface range: seq {startSeq}..{endSeq} ({count} node(s)).',
        '{snippetLine}',
        'Your next request is sent from the rolled-back context. Analyze why the output above triggered this failure, then write a safer replacement; do not repeat it unchanged. Consecutive rollbacks ({rollback}/{max}) will stop the loop and block the active goal for Owner intervention.'
    ].join('\n'),
    toolCallSnippetLine: 'Triggering tool call (truncated, secrets redacted): {snippet}',
    toolCallSnippetOmitted: 'Triggering tool call snippet omitted by configuration.',
    toolCallSnippetUnavailable: 'No tool-call block was recorded in the rolled-back step.',
    goalBlockMessage: 'request-guard stopped the loop after {count} consecutive context rollbacks; Owner intervention is required.',
});

export function render(template, values = {}) {
    return String(template).replace(/\{([A-Za-z0-9_]+)\}/g, (whole, key) => (
        Object.prototype.hasOwnProperty.call(values, key) && values[key] !== undefined && values[key] !== null
            ? String(values[key])
            : whole
    ));
}
