// Officer integration kit - server-driven quick actions and uniform results.
export const ACTION_SCHEMA = 'dsh-officer-kit/action-descriptor@1';
export const ACTION_RESULT_SCHEMA = 'dsh-officer-kit/action-result@1';
export const ACTION_AVAILABILITY = Object.freeze(['ready', 'disabled', 'hidden']);

export function createActionDescriptor(input = {}) {
    if (typeof input.id !== 'string' || input.id === '') throw new Error('action requires id');
    const availability = ACTION_AVAILABILITY.includes(input.availability) ? input.availability : 'ready';
    const out = {
        schema: ACTION_SCHEMA,
        id: input.id,
        contributorId: typeof input.contributorId === 'string' ? input.contributorId : '',
        label: input.label && typeof input.label === 'object' ? { ...input.label } : { zh: String(input.label || input.id), en: String(input.label || input.id) },
        description: input.description && typeof input.description === 'object' ? { ...input.description } : { zh: String(input.description || ''), en: String(input.description || '') },
        tone: ['default', 'primary', 'danger'].includes(input.tone) ? input.tone : 'default',
        transport: ['officer-http', 'host-rpc', 'external-link', 'manual-command'].includes(input.transport) ? input.transport : 'officer-http',
        availability,
    };
    if (typeof input.rpc === 'string') out.rpc = input.rpc;
    if (typeof input.lockKey === 'string') out.lockKey = input.lockKey;
    if (input.disabledIssue) out.disabledIssue = input.disabledIssue;
    if (input.confirm) out.confirm = typeof input.confirm === 'object' ? { ...input.confirm } : input.confirm;
    if (Array.isArray(input.fallbackCommands)) out.fallbackCommands = [...input.fallbackCommands];
    if (input.paramsSchema && typeof input.paramsSchema === 'object') out.paramsSchema = input.paramsSchema;
    return out;
}

export function createActionResult(input = {}) {
    const result = {
        ok: input.ok === true,
        schema: ACTION_RESULT_SCHEMA,
        actionId: typeof input.actionId === 'string' ? input.actionId : '',
        status: typeof input.status === 'string' ? input.status : (input.ok === true ? 'completed' : 'failed'),
        capturedAt: typeof input.capturedAt === 'string' ? input.capturedAt : new Date().toISOString(),
        refresh: input.refresh !== false,
        summary: input.summary ?? null,
        issues: Array.isArray(input.issues) ? input.issues : [],
    };
    if (input.code !== undefined) result.code = String(input.code);
    if (input.data !== undefined) result.data = input.data;
    return result;
}

export function disabledAction(action, issue) {
    return { ...action, availability: 'disabled', disabledIssue: issue };
}
