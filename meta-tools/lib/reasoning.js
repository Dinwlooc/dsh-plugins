/**
 * Reasoning summary (Owner 2026-11-14, design A) — the reference implementation
 * is @zhourenke/dsh-reasoning-summary (no tool at all): the model writes one
 * closed <summary>...</summary> tag as VISIBLE assistant text before its first
 * tool call, and that text stays in durable history for the next step to read.
 *
 * Two moving parts here:
 *   1. assistant reasoning blocks are dropped (or truncated) from the outbound
 *      request, because the adapter would otherwise resend the full thinking
 *      body as `thinking` on every later request;
 *   2. the protocol prompt is appended once per session, right before the
 *      first request that needs it.
 *
 * Deliberate deviation from the reference: it also buffers the stream to hide
 * the tag from the UI, which its README reports as pseudo-non-streaming. The
 * tag is harmless in visible text and costs the same as any other word, so we
 * keep the stream untouched and pay no buffering cost.
 */

/** Route gate: the strip runs unless it is explicitly switched off. */
/**
 * Route gate shared by both halves. The two capabilities are switched SEPARATELY:
 *   - `reasoningStrip` — drop assistant reasoning from the outbound request.
 * thinking and gets no hand-over record, which is the honest way to measure
 * whether removing reasoning degrades it.
 */
export function routeEnabled(cfg) {
    return cfg?.reasoningStrip !== false;
}

/** Per-session step state. Keyed by session id; the agent loop is one step at a time. */
const states = new Map();

function sessionOf(agent) {
    const a = agent;
    if (a === null || a === undefined) return null;
    if (typeof a === "object" && a.session !== undefined && a.session !== null) return a.session;
    return a;
}

function stateFor(agent, create = true) {
    const session = sessionOf(agent);
    const id = session?.id;
    if (typeof id !== "string" || id === "") return undefined;
    let state = states.get(id);
    if (state === undefined && create) {
        state = { id, turn: 0, step: 0, signal: undefined };
        states.set(id, state);
    }
    return state;
}


/**
 * Project the outbound history: drop (or truncate) assistant reasoning blocks and
 * append the protocol prompt once. Pure: the caller passes a new array onward and
 * the durable session stays untouched.
 */
function projectMessages(messages, keep = 0) {
    const out = [];
    for (const message of messages) {
        if (message?.role !== "assistant" || !Array.isArray(message.content)) {
            out.push(message);
            continue;
        }
        const hadReasoning = message.content.some((block) => block?.type === "reasoning");
        if (!hadReasoning) {
            out.push(message);
            continue;
        }
        const content = keep <= 0
            ? message.content.filter((block) => block?.type !== "reasoning")
            : message.content.map((block) => block?.type === "reasoning"
                ? { ...block, text: block.text.length <= keep ? block.text : block.text.slice(0, keep) }
                : block);
        // Keep the turn even when nothing but reasoning was in it, so tool-call
        // pairing sees the same turn count. Drop the native replay envelope: its
        // block list (or its signed text) no longer matches.
        out.push({ ...message, content, source: { ...message.source, replayState: undefined } });
    }
    return out;
}

/**
 * Install the capability: step tracking, reasoning capture is not needed any more,
 * and the outbound request projection. Returns a disposer for the caller's ctx.effect.
 */
export function installReasoningSummary(ctx, cfg) {
    const disposers = [];

    // 1. Step identity, so the projection can match the exact step signal.
    disposers.push(ctx.on("agent/pre-step", (payload, next) => {
        const state = stateFor(payload?.agent);
        if (state !== undefined) {
            state.turn = payload.turn;
            state.step = payload.step;
            state.signal = payload.signal;
        }
        return next();
    }, { prepend: true }));

    // 2. Release the per-session state with its agent.
    disposers.push(ctx.on("agent/disposed", (payload) => {
        const agent = payload?.agent ?? payload;
        const session = sessionOf(agent);
        if (typeof session?.id === "string") states.delete(session.id);
    }));

    // 3. Substitute the outbound request. The options object is frozen by the
    //    agent loop, so a NEW object is passed to the original service method.
    let restoreProjection;
    disposers.push(() => { try { restoreProjection?.(); } catch { /* best-effort */ } });
    ctx.inject(["llm"], (sub) => {
        sub.effect(() => {
            let service;
            try { service = sub.get("llm"); } catch { return () => {}; }
            const proto = service && Object.getPrototypeOf(service);
            if (!proto || typeof proto.streamWithRegistration !== "function") return () => {};
            const original = proto.streamWithRegistration;
            const wrapped = function reasoningStripStreamWithRegistration(options, prepared) {
                if (options === null || typeof options !== "object") return original.call(this, options, prepared);
                if (options.purpose !== undefined) return original.call(this, options, prepared);
                const state = options.sessionId === undefined ? undefined : states.get(options.sessionId);
                if (state !== undefined && options.signal !== undefined && options.signal !== state.signal) {
                    return original.call(this, options, prepared);
                }
                if (!routeEnabled(cfg)) return original.call(this, options, prepared);
                const keep = Number(cfg?.reasoningKeepChars) || 0;
                const messages = projectMessages(options.messages ?? [], keep);
                return original.call(this, { ...options, messages }, prepared);
            };
            proto.streamWithRegistration = wrapped;
            restoreProjection = () => {
                if (proto.streamWithRegistration === wrapped) proto.streamWithRegistration = original;
            };
            return restoreProjection;
        }, "dsh-meta-tools: reasoning-summary request projection");
    });

    return () => { for (const dispose of disposers) { try { dispose(); } catch { /* best-effort */ } } };
}
