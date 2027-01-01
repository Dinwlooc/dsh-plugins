/**
 * meta_seat — one independent seat tool (v1.0.0): browse, customize and dispatch.
 *
 * Multi-agent collaboration dispatch (inspired by dsh-plugin-subagent-director's
 * model routing, but without any preset director mode): the Leader dispatches
 * seats through this tool and reviews their results. A dispatch starts at
 * candidate 0 by default, or at `candidate` when rolling over after the default
 * model fails; a failed route/start rolls forward through the remaining candidates.
 */
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { libRoot, resolveRootCfg } from "./library.js";
import { deleteSeat, listSeats, readSeat, readSeatFile, saveSeat } from "./seats.js";
import { installSeatPresets, seatPresetId } from "./seat-presets.js";
import { MESSAGES, render as fill } from "./messages.js";

const fail = (code, extra = {}) => ({ code, ...extra });

function candidateLine(c) {
    const effort = c.think === false ? "off" : (c.reasoning_effort ?? "");
    return c.index + ": " + c.provider + "/" + c.model + (effort ? " [" + effort + "]" : "");
}

function seatLines(seats) {
    if (!seats || seats.length === 0) return "(no seats registered)";
    return seats.map((s) => {
        const cs = (s.candidates ?? []).map((c, i) => candidateLine({ ...c, index: i })).join("; ");
        const unlocks = s.skillUnlocks ? Object.entries(s.skillUnlocks).map(([skill, list]) => skill + "→" + list.join(",")).join("; ") : "";
        return s.id + (s.present === false ? " (body missing)" : "") + " — " + (s.description || "(no description)") + " | candidates: " + cs + (s.tools?.length ? " | tools: " + s.tools.join(",") : "") + (s.skills?.length ? " | skills: " + s.skills.join(",") : "") + (unlocks ? " | unlocks: " + unlocks : "");
    }).join("\n");
}

function render(args, value) {
    if (value.code !== "OK") {
        return [{ type: "text", text: fill(MESSAGES.seatError, { code: value.code, hint: value.hint ? " — " + value.hint : "" }) }];
    }
    const action = value.action;
    if (action === "list") return [{ type: "text", text: fill(MESSAGES.seatList, { body: seatLines(value.seats) }) }];
    if (action === "show") {
        const body = "seat: " + value.seat.id + " | path: " + value.seat.template + " | candidates: " + (value.seat.candidates ?? []).map((c, i) => candidateLine({ ...c, index: i })).join("; ") + (value.text ? "\n" + value.text : "");
        return [{ type: "text", text: fill(MESSAGES.seatShow, { body }) }];
    }
    if (action === "save") return [{ type: "text", text: fill(MESSAGES.seatSave, { id: value.seat.id, path: value.seat.template, body: seatLines([value.seat]) }) }];
    if (action === "remove") return [{ type: "text", text: fill(MESSAGES.seatRemove, { id: value.id, removed: String(value.removed) }) }];
    if (action === "dispatch") {
        if (value.reused === true) {
            return [{ type: "text", text: fill(MESSAGES.seatReuse, {
                seat: value.seat, agentId: value.agentId ?? "", requested: value.requestedAgentId ?? "",
                messageId: value.messageId ?? "",
            }) }];
        }
        const attempts = (value.attempts ?? []).map((a) => (a.ok ? "OK" : "FAIL") + " #" + a.index + " " + (a.model ? a.provider + "/" + a.model + " " : "") + (a.error ?? "")).join(" | ");
        const out = (value.output ? "\n" + JSON.stringify(value.output) : "") + (value.woken === true ? "\nwait woken by new input; worker keeps running" : "");
        return [{ type: "text", text: fill(MESSAGES.seatDispatch, {
            seat: value.seat, candidate: value.candidate?.index, provider: value.candidate?.provider, model: value.candidate?.model,
            mode: value.mode, agentId: value.agentId ?? "", childId: value.childId ?? "", attempts, out,
        }) }];
    }
    return [{ type: "text", text: JSON.stringify(value) }];
}

function providerAvailable(ctx, provider) {
    try {
        const llm = ctx?.get?.("llm");
        if (llm === undefined || typeof llm.listProviders !== "function") return true;
        const list = llm.listProviders();
        if (!Array.isArray(list) || list.length === 0) return true;
        return list.some((entry) => (typeof entry === "string" ? entry : entry?.id) === provider);
    } catch { return true; }
}

function serviceOf(ctx, name) {
    try { const service = typeof ctx?.get === "function" ? ctx.get(name) : undefined; if (service !== undefined) return service; } catch { /* fall through */ }
    try { return ctx?.[name]; } catch { return undefined; }
}

function directProvidersOf(cfg) {
    const raw = typeof cfg?.seatDirectProviders === "string" ? cfg.seatDirectProviders : "";
    return new Set(raw.split(",").map((part) => part.trim()).filter((part) => part !== ""));
}

function makeUserMessage(text) {
    return { role: "user", id: randomUUID(), content: [{ type: "text", text }], source: { kind: "user" } };
}

function parentCwd(parent) {
    try { return typeof parent?.session?.header?.cwd === "string" ? parent.session.header.cwd : undefined; } catch { return undefined; }
}

function createSetup(seatId, hasPreset, cwd, selection) {
    return async (childCtx, child) => {
        if (hasPreset) {
            const presets = serviceOf(childCtx, "agentPresets");
            if (presets === undefined || typeof presets.mount !== "function") throw new Error("host agentPresets service is not available for " + seatPresetId(seatId));
            await presets.mount(childCtx, seatPresetId(seatId));
            try { child?.session?.append?.("agent-preset/selected", { agentPreset: seatPresetId(seatId) }); } catch { /* record when supported */ }
        }
        try { child?.session?.append?.("model/selection", selection); } catch { /* record when supported */ }
        if (cwd !== undefined && cwd !== "") {
            const wd = serviceOf(childCtx, "workingDirectory");
            if (wd !== undefined && typeof wd.set === "function") await wd.set(child, cwd);
        }
    };
}

function resumeSetup(seatId, hasPreset) {
    return async (childCtx) => {
        if (!hasPreset) return;
        const presets = serviceOf(childCtx, "agentPresets");
        if (presets === undefined || typeof presets.mount !== "function") throw new Error("host agentPresets service is not available for " + seatPresetId(seatId));
        await presets.mount(childCtx, seatPresetId(seatId));
    };
}

function captureDirectOutcome(agent, sinceSeq) {
    let events = [];
    try { events = typeof agent?.session?.snapshotEvents === "function" ? agent.session.snapshotEvents() : []; } catch { events = []; }
    let output = [];
    let stopReason;
    let error;
    for (const event of Array.isArray(events) ? events : []) {
        if (typeof event?.seq === "number" && event.seq <= sinceSeq) continue;
        if (event?.type === "assistant/message") {
            const content = event.data?.message?.content ?? event.data?.content;
            if (Array.isArray(content)) output = content;
        } else if (event?.type === "turn/end") {
            const reason = event.data?.reason;
            if (reason?.kind === "error") { stopReason = "error"; error = reason.error; }
            else if (reason?.kind === "aborted") stopReason = "aborted";
            else stopReason = "completed";
        }
    }
    return { output, stopReason: stopReason ?? "completed", ...(error !== undefined ? { error } : {}) };
}

function notifyDirectSettlement(parent, seatId, childId, outcome) {
    if (parent === undefined || parent === null || typeof parent.followup !== "function") return;
    const stop = outcome?.stopReason ?? "error";
    const summary = "Seat " + seatId + " (" + childId + ") finished: " + stop + ".";
    const closing = (outcome?.output ?? []).filter((block) => block?.type === "text" && typeof block.text === "string" && block.text !== "");
    const content = [{ type: "text", text: summary }];
    if (outcome?.error?.message !== undefined) content.push({ type: "text", text: "Failure: " + String(outcome.error.message) });
    else if (closing.length === 0) content.push({ type: "text", text: "It left no closing message." });
    else content.push({ type: "text", text: "Its closing message:" }, ...closing);
    const message = {
        role: "user", id: randomUUID(), content,
        source: { kind: "subagent-settled", form: "notice", summary, stopReason: stop, senderSessionId: childId },
    };
    if (parent.status === "running" && typeof parent.steer === "function") parent.steer(message);
    else parent.followup(message);
}

function directReuseMatches(directSet, seat, agents, reuseId) {
    if (directSet.size === 0 || agents === undefined) return false;
    let live;
    try { live = typeof agents.get === "function" ? agents.get(reuseId) : undefined; } catch { live = undefined; }
    if (live !== undefined && live !== null) {
        const provider = (typeof live.model?.current === "function" ? live.model.current()?.provider : undefined) ?? live.options?.provider;
        if (typeof provider === "string") return directSet.has(provider);
    }
    const candidates = Array.isArray(seat?.candidates) ? seat.candidates : [];
    if (candidates.some((candidate) => directSet.has(candidate?.provider))) return true;
    return typeof seat?.provider === "string" && directSet.has(seat.provider);
}

function directChildName(seatId, agentId) {
    const safe = String(seatId).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "seat";
    const suffix = String(agentId).replace(/[^a-z0-9]/gi, "").slice(0, 6).toLowerCase() || "child";
    return ("seat-" + safe + "-" + suffix).slice(0, 32).replace(/-+$/g, "");
}

function registerDirectChild(parent, agent, seatId, providerName, label, selection) {
    const childHeader = agent?.session?.header;
    const childSession = agent?.session;
    const parentSession = parent?.session;
    if (typeof childSession?.append !== "function" || typeof parentSession?.append !== "function") return;
    if (typeof childHeader?.id !== "string" || typeof childHeader?.createdAt !== "number") return;
    childSession.append("subagent/descriptor", {
        version: 3, mode: "continuable", provider: providerName, label,
        agentProvider: selection.provider, agentModel: selection.model,
        ...(selection.reasoningEffort !== undefined ? { agentReasoningEffort: selection.reasoningEffort } : {}),
    });
    parentSession.append("subagent/catalog", {
        version: 3, childId: childHeader.id, childCreatedAt: childHeader.createdAt,
        mode: "continuable", label, name: directChildName(seatId, String(agent.id ?? childHeader.id)),
    });
}

/** Stable identity of an Agent across host wrappers (object identity is not stable per call). */
function agentIdentity(agent) {
    try {
        return String(agent?.session?.id ?? agent?.session?.header?.id ?? agent?.id ?? "");
    } catch { return ""; }
}

/** Resolve true when new input reaches the parent inbox; false when the wait is aborted. */
function inputWake(ctx, agent, signal) {
    let done = false;
    let off = null;
    let resolveFn;
    const promise = new Promise((resolve) => { resolveFn = resolve; });
    const ownId = agentIdentity(agent);
    const cleanup = () => {
        if (off !== null) { try { off(); } catch { /* best-effort */ } off = null; }
        signal?.removeEventListener?.("abort", onAbort);
    };
    const finish = (woken) => { if (done) return; done = true; cleanup(); resolveFn(woken); };
    const sameAgent = (recipient) => {
        if (recipient === undefined || recipient === null) return false;
        const theirId = agentIdentity(recipient);
        if (ownId !== "" && theirId !== "") return ownId === theirId;
        return recipient === agent;
    };
    const onInbox = (recipient) => {
        // The host hands each listener a fresh Agent wrapper, so compare by session identity.
        if (!sameAgent(recipient)) return;
        finish(true);
    };
    const onAbort = () => finish(false);
    signal?.addEventListener?.("abort", onAbort, { once: true });
    try {
        off = typeof ctx?.on === "function"
            ? ctx.on("agent/inbox/inserted", ({ agent: recipient }) => onInbox(recipient))
            : undefined;
    } catch { off = undefined; }
    if (signal?.aborted) finish(false);
    else {
        let pending = [];
        try { pending = [...(agent?.inbox?.nextStep ?? []), ...(agent?.inbox?.nextTurn ?? [])]; } catch { pending = []; }
        if (Array.isArray(pending) && pending.length > 0) finish(true);
    }
    return { promise, cancel: () => { done = true; cleanup(); } };
}

function notifyDuringIdle(parent, seatId, agentId, agent, handle, startSeq) {
    void (async () => {
        let outcome;
        try { await agent.whenIdle?.(); outcome = captureDirectOutcome(agent, startSeq); }
        catch (error) { outcome = { output: [], stopReason: "error", error }; }
        try { notifyDirectSettlement(parent, seatId, agentId, outcome); } catch { /* best-effort */ }
        finally { try { await handle?.dispose?.(); } catch { /* best-effort */ } }
    })();
}

async function startDirect({ agents, parent, seatId, providerName, label, candidate, effort, hasPreset, prompt, signal }) {
    const cwd = parentCwd(parent);
    const parentSession = parent?.session;
    const depth = Number.isSafeInteger(parentSession?.header?.delegationDepth) ? parentSession.header.delegationDepth + 1 : 1;
    const selection = { provider: candidate.provider, model: candidate.model, ...(effort !== undefined && effort !== "" ? { reasoningEffort: effort } : {}) };
    const agentOptions = { provider: candidate.provider, model: candidate.model, ...(selection.reasoningEffort !== undefined ? { reasoningEffort: selection.reasoningEffort } : {}) };
    const meta = {
        ...(cwd !== undefined ? { cwd } : {}),
        ...(hasPreset ? { agentPreset: seatPresetId(seatId) } : {}),
        ...(parentSession?.id !== undefined ? { parentSession: parentSession.id } : {}),
        origin: "subagent",
        delegationDepth: depth,
    };
    const handle = await agents.create({ meta, agentOptions, setup: createSetup(seatId, hasPreset, cwd, selection), signal });
    const agent = handle?.agent ?? handle;
    if (agent === undefined || agent === null || typeof agent.followup !== "function") {
        try { await handle?.dispose?.(); } catch { /* best-effort */ }
        throw new Error("host agents.create returned no agent");
    }
    const agentId = String(agent.id);
    const startSeq = Number.isFinite(agent.session?.seq) ? agent.session.seq : 0;
    try { agent.followup(makeUserMessage(prompt)); }
    catch (error) { try { await handle?.dispose?.(); } catch { /* best-effort */ } throw error; }
    try { registerDirectChild(parent, agent, seatId, providerName, label, selection); } catch { /* visibility is best-effort */ }
    return { agentId, agent, handle, startSeq };
}

/** Wait for the direct child to go idle, waking early on new input; the child then reports by notification. */
async function waitDirectIdle({ ctx, parent, seatId, agentId, agent, handle, startSeq, signal }) {
    const wake = inputWake(ctx, parent, signal);
    const idle = Promise.resolve().then(() => agent.whenIdle?.()).then(() => ({ kind: "idle" }), (error) => ({ kind: "error", error }));
    let winner;
    try {
        winner = await Promise.race([idle, wake.promise.then((woken) => ({ kind: woken ? "woken" : "closed" }))]);
    } finally { wake.cancel(); }
    if (winner.kind === "woken") {
        notifyDuringIdle(parent, seatId, agentId, agent, handle, startSeq);
        return { woken: true };
    }
    if (winner.kind === "closed") {
        try { await handle?.dispose?.(); } catch { /* best-effort */ }
        throw signal?.reason ?? new Error("dispatch aborted");
    }
    if (winner.kind === "error") {
        try { await handle?.dispose?.(); } catch { /* best-effort */ }
        throw winner.error;
    }
    try { return { woken: false, outcome: captureDirectOutcome(agent, startSeq) }; }
    finally { try { await handle?.dispose?.(); } catch { /* best-effort */ } }
}

async function continueDirect({ ctx, agents, parent, seatId, hasPreset, reuseId, prompt, signal, background }) {
    let live;
    try { live = typeof agents.get === "function" ? agents.get(reuseId) : undefined; } catch { live = undefined; }
    let agent = live;
    let handle;
    if (agent === undefined || agent === null || typeof agent.followup !== "function") {
        handle = await agents.resume({ resumeSessionId: reuseId, setup: resumeSetup(seatId, hasPreset), signal });
        agent = handle?.agent ?? handle;
    }
    if (agent === undefined || agent === null || typeof agent.followup !== "function") throw new Error("host agents service returned no agent for " + reuseId);
    const agentId = String(agent.id ?? reuseId);
    const startSeq = Number.isFinite(agent.session?.seq) ? agent.session.seq : 0;
    const message = makeUserMessage(prompt);
    agent.followup(message);
    const base = { mode: "reuse", reused: true, agentId, childId: agentId, requestedAgentId: reuseId, messageId: message.id, continuable: true };
    if (background) {
        notifyDuringIdle(parent, seatId, agentId, agent, handle, startSeq);
        return base;
    }
    const waited = await waitDirectIdle({ ctx, parent, seatId, agentId, agent, handle, startSeq, signal });
    if (waited.woken) return { ...base, woken: true };
    const outcome = waited.outcome;
    if (outcome.stopReason !== "completed") throw new Error(outcome.error?.message ?? ("seat stopped: " + outcome.stopReason));
    return { ...base, output: outcome.output };
}
export function createMetaSeatTool(ctx, cfg) {
    return {
        name: "meta_seat",
        description:
            "Browse, customize and dispatch registered seats (.dsh/meta/seats/<id>/). " +
            "list (default) lists seats with ordered model candidates; show returns one seat and its prompt file; " +
            "save creates/updates a custom seat (description, provider, models[{model,reasoning_effort,provider?}], tools whitelist, role, skills allowlist, skillUnlocks map, promptText); " +
            "remove deletes a seat directory; " +
            "dispatch sends a self-contained task to a seat worker under its seat-<id> preset and returns a reusable agentId (name/childId). " +
            "Pass agentId on a later dispatch to continue the same seat session without starting a new activation. " +
            "candidate selects a 0-based fallback model and failed routes roll forward; dispatch is non-blocking by default and returns agentId immediately; run_in_background=false waits for the worker and wakes early on new input.",
        parameters: {
            type: "object",
            additionalProperties: false,
            properties: {
                action: { type: "string", enum: ["list", "show", "save", "remove", "dispatch"], description: "list | show | save | remove | dispatch" },
                id: { type: "string", description: "Seat id (show/save/remove/dispatch)." },
                description: { type: "string", description: "save: human-readable seat purpose." },
                provider: { type: "string", description: "save: default provider route for candidates that omit one." },
                models: {
                    type: "array",
                    items: { type: "object", additionalProperties: true },
                    description: "save: ordered candidates, e.g. [{provider?, model, reasoning_effort?, think?}].",
                },
                model: { type: "string", description: "save: legacy single default model (equivalent to models[0].model)." },
                reasoning_effort: { type: "string", description: "save: legacy reasoning effort for model or models[0]." },
                tools: { type: "array", items: { type: "string" }, description: "save: base tool whitelist exposed to the seat child via its seat-<id> preset." },
                skills: { type: "array", items: { type: "string" }, description: "save: visible business-skill allowlist for this seat (kebab-case names under the configured seat skill root)." },
                skillUnlocks: { type: "object", additionalProperties: { type: "array", items: { type: "string" } }, description: "save: map of business skill -> extra tool names it unlocks; only skills in skills are honored." },
                role: { type: "string", enum: ["leader", "worker", "expert"], description: "save: optional seat role (leader, worker or expert)." },
                think: { type: "boolean", description: "save: false closes thinking (reasoning effort off)." },
                promptText: { type: "string", description: "save: replace the seat prompt file (SEAT.md) with this text." },
                candidate: { type: "integer", minimum: 0, description: "dispatch: optional 0-based starting candidate index (use when the default seat model failed)." },
                agentId: { type: "string", description: "dispatch: reuse entry — an existing seat session name or childId (the agentId returned by a prior dispatch). Routes through sendMessage and never starts a new activation." },
                task: { type: "string", description: "dispatch: complete, self-contained task for the worker." },
                brief: { type: "string", description: "dispatch: optional per-dispatch session brief appended to the prompt." },
                run_in_background: { type: "boolean", description: "dispatch: default true returns an agentId immediately; false waits for the worker and wakes early on new input." },
            },
        },
        output: { schema: { type: "object" }, render: (args, value) => render(args, value) },
        async execute(args, exec) {
            const action = typeof args?.action === "string" && args.action !== "" ? args.action : "list";
            const rcfg = await resolveRootCfg(ctx, exec, cfg);
            const base = libRoot(rcfg);
            const refreshPresets = async () => {
                try { await installSeatPresets(ctx, base, { seatSkillsDir: cfg.seatSkillsDir }); } catch { /* reported by lastSeatPresetReport */ }
            };

            if (action === "list") return { code: "OK", action, seats: listSeats(base) };

            if (action === "show") {
                const id = typeof args?.id === "string" ? args.id.trim() : "";
                const seat = listSeats(base).find((s) => s.id === id);
                if (!seat) return fail("NOT_FOUND", { hint: "unknown seat: " + id });
                const file = readSeatFile(base, id);
                return { code: "OK", action, seat, text: file?.text ?? "", path: file?.path ?? seat.template };
            }

            if (action === "save") {
                const id = typeof args?.id === "string" ? args.id.trim() : "";
                try {
                    const seat = saveSeat(base, id, {
                        description: args.description,
                        provider: args.provider,
                        models: args.models,
                        model: args.model,
                        reasoning_effort: args.reasoning_effort,
                        tools: args.tools,
                        skills: args.skills,
                        skillUnlocks: args.skillUnlocks,
                        role: args.role,
                        think: args.think,
                        promptText: args.promptText,
                    });
                    if (!seat) return fail("USAGE", { hint: "seat could not be read back after save" });
                    await refreshPresets();
                    return { code: "OK", action, seat };
                } catch (error) {
                    return fail("USAGE", { hint: error instanceof Error ? error.message : String(error) });
                }
            }

            if (action === "remove") {
                const id = typeof args?.id === "string" ? args.id.trim() : "";
                try {
                    const removed = deleteSeat(base, id);
                    if (!removed) return fail("NOT_FOUND", { hint: "unknown seat: " + id });
                    await refreshPresets();
                    return { code: "OK", action, id, removed };
                } catch (error) {
                    return fail("USAGE", { hint: error instanceof Error ? error.message : String(error) });
                }
            }

            if (action === "dispatch") {
                const id = typeof args?.id === "string" ? args.id.trim() : "";
                const task = typeof args?.task === "string" ? args.task.trim() : "";
                const reuseId = typeof args?.agentId === "string" ? args.agentId.trim() : "";
                if (id === "") return fail("USAGE", { hint: "id is required" });
                if (task === "") return fail("USAGE", { hint: "task is required" });
                const seat = readSeat(base, id)?.meta ?? listSeats(base).find((s) => s.id === id);
                if (!seat) return fail("NOT_FOUND", { hint: "unknown seat: " + id });
                const body = readSeat(base, id);
                if (body === null) return fail("BODY_MISSING", { hint: "seat prompt file is missing: " + seat.template });
                const subagents = serviceOf(ctx, "subagents");
                const agents = serviceOf(ctx, "agents");
                const parent = exec?.agent;
                if (parent === undefined || parent === null) return fail("NO_AGENT", { hint: "dispatch requires a calling agent (exec.agent)" });
                const hasPreset = Array.isArray(seat.tools) && seat.tools.length > 0;
                const taskBody = task + (typeof args?.brief === "string" && args.brief.trim() !== "" ? "\n\n## Session brief (per dispatch)\n\n" + args.brief.trim() : "");
                const fullPrompt = () => "SEAT: " + id + "\n\n" + (hasPreset ? "" : body.text.replace(/^\uFEFF+/, "").trim() + "\n\n") + taskBody;
                // A continuation sends only the new task; the child already holds its seat body.
                const continuationPrompt = () => "SEAT: " + id + "\n\n" + taskBody;
                const signal = exec?.signal ?? new AbortController().signal;
                const directSet = directProvidersOf(cfg);
                const background = args?.run_in_background !== false;

                // Reuse an existing seat session (continue the same seat identity by message).
                if (reuseId !== "") {
                    if (directReuseMatches(directSet, seat, agents, reuseId)) {
                        if (agents === undefined || (typeof agents.get !== "function" && typeof agents.resume !== "function")) {
                            return fail("UNAVAILABLE", { hint: "host agents service cannot continue a direct seat session" });
                        }
                        try {
                            const direct = await continueDirect({ ctx, agents, parent, seatId: id, hasPreset, reuseId, prompt: continuationPrompt(), signal, background });
                            return { code: "OK", action, seat: id, ...direct };
                        } catch (error) {
                            return fail("REUSE_FAILED", { seat: id, agentId: String(reuseId), hint: error instanceof Error ? error.message : String(error) });
                        }
                    }
                    if (subagents === undefined || typeof subagents.sendMessage !== "function") {
                        return fail("UNAVAILABLE", { hint: "host subagent service cannot continue an existing session (sendMessage missing)" });
                    }
                    let targetId = reuseId;
                    if (typeof subagents.resolveName === "function") {
                        try { targetId = await subagents.resolveName(parent, reuseId, signal); }
                        catch (error) {
                            return fail("AGENT_NOT_FOUND", { seat: id, agentId: reuseId, hint: error instanceof Error ? error.message : String(error) });
                        }
                        if (targetId === undefined || targetId === null || targetId === "") {
                            return fail("AGENT_NOT_FOUND", { seat: id, agentId: reuseId, hint: "no live or durable agent named " + reuseId });
                        }
                    }
                    try {
                        const messageId = await subagents.sendMessage(parent, targetId, [{ type: "text", text: continuationPrompt() }], { signal });
                        return {
                            code: "OK", action, seat: id, mode: "reuse", reused: true,
                            agentId: String(targetId), childId: String(targetId), requestedAgentId: reuseId,
                            messageId: messageId !== undefined && messageId !== null ? String(messageId) : undefined,
                        };
                    } catch (error) {
                        return fail("REUSE_FAILED", { seat: id, agentId: String(targetId), hint: error instanceof Error ? error.message : String(error) });
                    }
                }

                const candidates = seat.candidates ?? [];
                if (candidates.length === 0) return fail("USAGE", { hint: "seat has no model candidates" });
                const start = args?.candidate === undefined ? 0 : Number(args.candidate);
                if (!Number.isInteger(start) || start < 0 || start >= candidates.length) {
                    return fail("USAGE", { hint: "candidate index out of range 0.." + (candidates.length - 1) });
                }
                const providerName = cfg.seatProvider ?? "spawn";
                const attempts = [];
                const hasSubagentStart = subagents !== undefined && typeof subagents.startActivation === "function";
                if (!hasSubagentStart && !candidates.some((c) => directSet.has(c.provider))) {
                    return fail("UNAVAILABLE", { hint: "host subagent service is not available" });
                }
                for (let i = start; i < candidates.length; i++) {
                    const c = candidates[i];
                    const effort = c.think === false ? "off" : c.reasoning_effort;
                    if (!providerAvailable(ctx, c.provider)) {
                        attempts.push({ index: i, provider: c.provider, model: c.model, ok: false, error: "provider not routable" });
                        continue;
                    }
                    if (directSet.has(c.provider)) {
                        if (agents === undefined || typeof agents.create !== "function") {
                            attempts.push({ index: i, provider: c.provider, model: c.model, ok: false, error: "host agents service is not available" });
                            continue;
                        }
                        let started;
                        try {
                            started = await startDirect({ agents, parent, seatId: id, providerName, label: typeof args?.description === "string" && args.description !== "" ? args.description : "seat " + id, candidate: c, effort, hasPreset, prompt: fullPrompt(), signal });
                        } catch (error) {
                            attempts.push({ index: i, provider: c.provider, model: c.model, ok: false, error: error instanceof Error ? error.message : String(error) });
                            continue;
                        }
                        const agentId = String(started.agentId);
                        if (background) {
                            notifyDuringIdle(parent, id, agentId, started.agent, started.handle, started.startSeq);
                            attempts.push({ index: i, provider: c.provider, model: c.model, ok: true });
                            return {
                                code: "OK", action, seat: id, candidate: { index: i, ...c }, requestedCandidate: start,
                                attempts, mode: "background", agentId, name: agentId, childId: agentId, continuable: true,
                            };
                        }
                        let waited;
                        try {
                            waited = await waitDirectIdle({ ctx, parent, seatId: id, agentId, agent: started.agent, handle: started.handle, startSeq: started.startSeq, signal });
                        } catch (error) {
                            attempts.push({ index: i, provider: c.provider, model: c.model, ok: false, error: error instanceof Error ? error.message : String(error) });
                            continue;
                        }
                        if (waited.woken) {
                            attempts.push({ index: i, provider: c.provider, model: c.model, ok: true });
                            return {
                                code: "OK", action, seat: id, candidate: { index: i, ...c }, requestedCandidate: start,
                                attempts, mode: "foreground", woken: true, agentId, name: agentId, childId: agentId, continuable: true,
                            };
                        }
                        const outcome = waited.outcome;
                        const stop = outcome?.stopReason;
                        if (stop !== undefined && stop !== "completed") {
                            attempts.push({ index: i, provider: c.provider, model: c.model, ok: false, error: "child stopped: " + stop });
                            const nextIndex = i + 1 < candidates.length ? i + 1 : undefined;
                            return fail("DISPATCH_FAILED", {
                                seat: id, candidate: { index: i, ...c }, attempts, agentId, name: agentId, childId: agentId,
                                ...(nextIndex !== undefined ? { nextCandidate: nextIndex } : {}),
                                hint: "child did not complete; retry with candidate=" + (nextIndex ?? i) + " if the model failed, or continue agentId=" + agentId + " if it exists",
                            });
                        }
                        attempts.push({ index: i, provider: c.provider, model: c.model, ok: true });
                        return {
                            code: "OK", action, seat: id, candidate: { index: i, ...c }, requestedCandidate: start,
                            attempts, mode: "foreground", agentId, name: agentId, childId: agentId, continuable: true,
                            output: Array.isArray(outcome?.output) ? outcome.output : [],
                        };
                    }
                    if (!hasSubagentStart) {
                        attempts.push({ index: i, provider: c.provider, model: c.model, ok: false, error: "host subagent service is not available" });
                        continue;
                    }
                    const agentOptions = {
                        provider: c.provider,
                        model: c.model,
                        ...(effort !== undefined && effort !== "" ? { reasoning_effort: effort } : {}),
                    };
                    const request = {
                        prompt: [{ type: "text", text: fullPrompt() }],
                        parent,
                        agentOptions,
                        ...(hasPreset ? { agentPreset: seatPresetId(id) } : {}),
                    };
                    let activation;
                    try {
                        activation = await subagents.startActivation({
                            provider: providerName,
                            label: typeof args?.description === "string" && args.description !== "" ? args.description : "seat " + id,
                            ...request,
                            signal,
                            delivery: background ? "parent" : "caller",
                        });
                    } catch (error) {
                        attempts.push({ index: i, provider: c.provider, model: c.model, ok: false, error: error instanceof Error ? error.message : String(error) });
                        continue;
                    }
                    let continuable = false;
                    try { continuable = subagents.getProvider?.(providerName)?.continuable === true; } catch { /* optional */ }
                    const activationName = activation?.name !== undefined && activation?.name !== null ? String(activation.name) : "";
                    const activationChildId = activation?.childId !== undefined && activation?.childId !== null ? String(activation.childId) : activationName;
                    const agentId = activationName !== "" ? activationName : activationChildId;
                    if (background) {
                        attempts.push({ index: i, provider: c.provider, model: c.model, ok: true });
                        return {
                            code: "OK", action, seat: id, candidate: { index: i, ...c }, requestedCandidate: start,
                            attempts, mode: "background", agentId, name: activationName, childId: activationChildId, continuable,
                        };
                    }
                    const wake = inputWake(ctx, parent, signal);
                    let first;
                    try {
                        first = await Promise.race([
                            activation.result.then((value) => ({ kind: "settled", value }), (error) => ({ kind: "error", error })),
                            wake.promise.then((woken) => ({ kind: woken ? "woken" : "closed" })),
                        ]);
                    } finally { wake.cancel(); }
                    if (first.kind === "woken") {
                        void (async () => {
                            let outcome;
                            try {
                                const result = await activation.result;
                                outcome = { output: Array.isArray(result?.output) ? result.output : [], stopReason: result?.stopReason ?? "completed" };
                            } catch (error) { outcome = { output: [], stopReason: "error", error }; }
                            try { notifyDirectSettlement(parent, id, agentId, outcome); } catch { /* best-effort */ }
                            finally { try { await activation.dispose?.(); } catch { /* best-effort */ } }
                        })();
                        attempts.push({ index: i, provider: c.provider, model: c.model, ok: true });
                        return {
                            code: "OK", action, seat: id, candidate: { index: i, ...c }, requestedCandidate: start,
                            attempts, mode: "foreground", woken: true, agentId, name: activationName, childId: activationChildId, continuable,
                        };
                    }
                    if (first.kind === "closed") {
                        try { await activation.dispose?.(); } catch { /* best-effort */ }
                        attempts.push({ index: i, provider: c.provider, model: c.model, ok: false, error: "dispatch aborted" });
                        return fail("DISPATCH_FAILED", { seat: id, attempts, hint: "dispatch aborted" });
                    }
                    if (first.kind === "error") {
                        try { await activation.dispose?.(); } catch { /* best-effort */ }
                        attempts.push({ index: i, provider: c.provider, model: c.model, ok: false, error: first.error instanceof Error ? first.error.message : String(first.error) });
                        continue;
                    }
                    try {
                        const result = first.value;
                        const stop = result?.stopReason;
                        if (stop !== undefined && stop !== "completed") {
                            attempts.push({ index: i, provider: c.provider, model: c.model, ok: false, error: "child stopped: " + stop });
                            const nextIndex = i + 1 < candidates.length ? i + 1 : undefined;
                            return fail("DISPATCH_FAILED", {
                                seat: id, candidate: { index: i, ...c }, attempts, agentId, name: activationName, childId: activationChildId,
                                ...(nextIndex !== undefined ? { nextCandidate: nextIndex } : {}),
                                hint: "child did not complete; retry with candidate=" + (nextIndex ?? i) + " if the model failed, or continue agentId=" + agentId + " if it exists",
                            });
                        }
                        attempts.push({ index: i, provider: c.provider, model: c.model, ok: true });
                        return {
                            code: "OK", action, seat: id, candidate: { index: i, ...c }, requestedCandidate: start,
                            attempts, mode: "foreground", agentId, name: activationName, childId: activationChildId, continuable,
                            output: Array.isArray(result?.output) ? result.output : [],
                        };
                    } finally {
                        try { await activation.dispose?.(); } catch { /* best-effort */ }
                    }
                }
                return fail("DISPATCH_FAILED", { seat: id, attempts, hint: "all candidates from index " + start + " failed to start" });
            }
            return fail("USAGE", { hint: "unknown action: " + action });
        },
    };
}
