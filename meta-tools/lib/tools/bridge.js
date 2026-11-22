// Vendored verbatim from dsh-tool-search 0.1.8 (MIT, author Letter2025).
// Upstream: https://github.com/Letter2025/dsh-tool-search — see ../LICENSE.upstream.
// Local divergence lives in ../tool-search.js (session-frozen manifest), not here.
// dsh-llm 0.1.2 renamed the call-id brand `CallId` -> `ToolCallId`.
// Local divergence: peers are resolved at runtime (../peer.js), so a `link:` install
// with no node_modules entry for them still yields the bridge tools.
import { loadPeers } from '../peer.js';
const { ToolCallId, defineTool } = await loadPeers();
/** The three bridge tool names; always eager and never callable through `tool_call`. */
export const BRIDGE_NAMES = ['tool_search', 'tool_describe', 'tool_call'];
function textRender(_args, value) {
    return [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }];
}
function errorMessage(error) {
    if (error instanceof Error)
        return error.message;
    return String(error);
}
/**
 * Register the three Hermes-style bridge tools. Each returns a JSON string so
 * the model can parse results directly; failures return a JSON `{ error }`
 * instead of throwing, keeping the guidance model-visible.
 * @param ctx - the plugin context.
 * @param deps - engine-backed search/describe/dispatch services.
 * @returns the combined disposer for all three registrations.
 */
export function registerBridgeTools(ctx, deps) {
    const disposers = [
        ctx.tools.register(defineTool({
            name: 'tool_search',
            description: 'Search the deferred tool catalog (tools whose schemas are masked to save tokens) and return ranked matches. The session tool face is FROZEN: a match does not expand the prompt — invoke it with tool_call, or load its schema with tool_describe. Ranking uses the configured rerank matcher with a keyword fallback.',
            parameters: {
                query: { type: 'string', required: true },
                limit: { type: 'integer' },
            },
            output: { schema: { type: 'string' }, render: textRender },
            async execute(args, exec) {
                const { query, limit } = args;
                try {
                    const outcome = await deps.search(query, limit, exec.agent);
                    deps.warm(outcome.matches.map(match => match.name), exec.agent);
                    const payload = { matches: outcome.matches, mode: outcome.mode };
                    if (outcome.hint !== undefined)
                        payload.hint = outcome.hint;
                    return JSON.stringify(payload);
                }
                catch (error) {
                    return JSON.stringify({ error: errorMessage(error) });
                }
            },
        })),
        ctx.tools.register(defineTool({
            name: 'tool_describe',
            description: 'Load the full schema (parameters and description) of one deferred tool by name. The session tool face stays frozen, so the schema is returned to you rather than injected into the prompt; invoke the tool with tool_call.',
            parameters: {
                name: { type: 'string', required: true },
            },
            output: { schema: { type: 'string' }, render: textRender },
            async execute(args, exec) {
                const { name } = args;
                const schema = await deps.describe(name, exec.agent);
                if (schema === undefined)
                    return JSON.stringify({ error: `unknown tool "${name}"` });
                deps.warm([name], exec.agent);
                return JSON.stringify(schema);
            },
        })),
        ctx.tools.register(defineTool({
            name: 'tool_call',
            description: 'Invoke a deferred tool by name with its arguments. The call runs as the real tool: approvals, guards, and events use the real tool name. The tool becomes visible in the context for later turns.',
            parameters: {
                name: { type: 'string', required: true },
                arguments: { type: 'object', additionalProperties: true },
            },
            output: { schema: { type: 'string' }, render: textRender },
            async execute(args, exec) {
                const { name, arguments: toolArgs } = args;
                if (deps.isShadowed !== undefined && await deps.isShadowed(name, exec.agent)) {
                    // Shadowed in this workspace (see ./shadow.js): the tool stays registered
                    // for its owner, but it has no discoverable surface — answer exactly like
                    // an unknown name and leak nothing about the hidden set.
                    return JSON.stringify({ ok: false, error: `unknown tool "${name}"` });
                }
                if (!(await deps.canCall(name, exec.agent))) {
                    // The session's tool face is frozen: a tool listed at freeze time that has
                    // since been unregistered is a STALE ENTRY, not a typo — say so.
                    if (deps.exists !== undefined && !deps.exists(name, exec.agent)) {
                        return JSON.stringify({ ok: false, error: `tool "${name}" was present when this session's tool face was frozen but is no longer registered — restart the session to refresh the tool face` });
                    }
                    return JSON.stringify({ ok: false, error: `tool "${name}" is not callable through tool_call` });
                }
                try {
                    const input = {
                        callId: ToolCallId(`${String(exec.callId)}:tool:${name}`),
                        name,
                        arguments: toolArgs ?? {},
                        signal: exec.signal,
                        ...exec.agent !== undefined ? { agent: exec.agent } : {},
                    };
                    const result = await ctx.tools.execute(input);
                    deps.warm([name], exec.agent);
                    if (result.isError) {
                        const failure = result.error;
                        const detail = failure?.message !== undefined ? String(failure.message) : 'tool call failed';
                        return JSON.stringify({ ok: false, error: detail });
                    }
                    return JSON.stringify({ ok: true, value: result.value });
                }
                catch (error) {
                    const detail = errorMessage(error);
                    // PTC 作用域里 `ctx.tools.execute` 属批量执行器，不允许嵌套：
                    // 桥接调用必然以 "Tool batch execution failed" 收场。这不是可重试的
                    // 失败，回一句能照做的话，别让模型去猜。
                    if (/Tool batch execution failed/i.test(detail))
                        return JSON.stringify({ ok: false, error: 'tool_call is not available inside run_code — call the tool directly instead: await tools.' + name + '({ ... }).' });
                    return JSON.stringify({ ok: false, error: detail });
                }
            },
        })),
    ];
    return () => { for (const dispose of disposers)
        dispose(); };
}
//# sourceMappingURL=bridge.js.map