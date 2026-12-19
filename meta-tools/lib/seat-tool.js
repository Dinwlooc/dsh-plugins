/**
 * meta_seat — one independent seat tool (v1.0.0): browse, customize and dispatch.
 *
 * OWLE dispatch (inspired by dsh-plugin-subagent-director's model routing, but
 * without any preset director mode): the Leader dispatches seats through this
 * tool and accepts by OWLE criteria. A dispatch starts at candidate 0 by default,
 * or at `candidate` when rolling over after the default model fails; a failed
 * route/start rolls forward through the remaining candidates.
 */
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
        const out = value.output ? "\n" + JSON.stringify(value.output) : "";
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

export function createMetaSeatTool(ctx, cfg) {
    return {
        name: "meta_seat",
        description:
            "Browse, customize and dispatch registered seats (.dsh/meta/seats/<id>/). " +
            "action=list (default) lists seats with ordered model candidates; action=show returns one seat and its prompt file; " +
            "action=save creates/updates a custom seat (description, provider, models[{model,reasoning_effort,provider?}], tools whitelist, role, skills allowlist, skillUnlocks map, promptText); " +
            "action=remove deletes a seat directory; " +
            "action=dispatch sends a self-contained task to a seat worker under its seat-<id> preset and returns a reusable agentId (name/childId). " +
            "Pass agentId on a later dispatch to continue that same seat session through sendMessage (OWLE same-Expert reuse) without starting a new activation. " +
            "New-session dispatch accepts optional candidate (0-based index) to roll to a fallback model when the default fails; failed routes auto-roll forward through later candidates. " +
            "Use run_in_background=true for parallel OWLE Worker dispatch; acceptance follows OWLE criteria and machine fixtures.",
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
                role: { type: "string", enum: ["leader", "worker", "expert"], description: "save: optional OWLE role." },
                think: { type: "boolean", description: "save: false closes thinking (reasoning effort off)." },
                promptText: { type: "string", description: "save: replace the seat prompt file (SEAT.md) with this text." },
                candidate: { type: "integer", minimum: 0, description: "dispatch: optional 0-based starting candidate index (use when the default seat model failed)." },
                agentId: { type: "string", description: "dispatch: reuse entry — an existing seat session name or childId (the agentId returned by a prior dispatch). Routes through sendMessage and never starts a new activation." },
                task: { type: "string", description: "dispatch: complete, self-contained task for the worker." },
                brief: { type: "string", description: "dispatch: optional per-dispatch session brief appended to the prompt." },
                run_in_background: { type: "boolean", description: "dispatch: true returns an agentId immediately (parallel workers); default false waits for the result." },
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
                let subagents;
                try { if (typeof ctx?.get === "function") subagents = ctx.get("subagents"); } catch { /* fall through */ }
                if (subagents === undefined) { try { subagents = ctx?.subagents; } catch { /* absent in a strict cordis context */ } }
                if (subagents === undefined || (reuseId === "" && typeof subagents.startActivation !== "function")) {
                    return fail("UNAVAILABLE", { hint: "host subagent service is not available" });
                }
                const parent = exec?.agent;
                if (parent === undefined || parent === null) return fail("NO_AGENT", { hint: "dispatch requires a calling agent (exec.agent)" });
                const hasPreset = Array.isArray(seat.tools) && seat.tools.length > 0;
                const taskBody = task + (typeof args?.brief === "string" && args.brief.trim() !== "" ? "\n\n## Session brief (per dispatch)\n\n" + args.brief.trim() : "");
                const fullPrompt = () => "SEAT: " + id + "\n\n" + (hasPreset ? "" : body.text.replace(/^\uFEFF+/, "").trim() + "\n\n") + taskBody;
                // A continuation sends only the new task; the child already holds its seat body.
                const continuationPrompt = () => "SEAT: " + id + "\n\n" + taskBody;
                const signal = exec?.signal ?? new AbortController().signal;

                // Reuse an existing seat session (OWLE: one Expert identity, continued by message).
                if (reuseId !== "") {
                    if (typeof subagents.sendMessage !== "function") {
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
                const background = args?.run_in_background === true;
                const attempts = [];
                for (let i = start; i < candidates.length; i++) {
                    const c = candidates[i];
                    const effort = c.think === false ? "off" : c.reasoning_effort;
                    if (!providerAvailable(ctx, c.provider)) {
                        attempts.push({ index: i, provider: c.provider, model: c.model, ok: false, error: "provider not routable" });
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
                    try {
                        const result = await activation.result;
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
                    } catch (error) {
                        attempts.push({ index: i, provider: c.provider, model: c.model, ok: false, error: error instanceof Error ? error.message : String(error) });
                        continue;
                    } finally {
                        // A local activation settles and releases on idle; this is an idempotent close.
                        // The durable child keeps its catalog identity so sendMessage can cold-resume it.
                        try { await activation.dispose?.(); } catch { /* best-effort */ }
                    }
                }
                return fail("DISPATCH_FAILED", { seat: id, attempts, hint: "all candidates from index " + start + " failed to start" });
            }

            return fail("USAGE", { hint: "unknown action: " + action });
        },
    };
}
