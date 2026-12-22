// meta-tools v1.0.0 seat tool + candidate/rollover fixture (no host install, no network).
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createVolatile } from "@deepseek-ai/cosmokit";
import { normalizeConfig } from "../lib/library.js";
import { listSeats, saveSeat, deleteSeat, readSeatFile, writeSeatPrompt } from "../lib/seats.js";
import { createMetaSeatTool } from "../lib/seat-tool.js";
import { createMetaConfigTool } from "../lib/config-tool.js";

let pass = 0, fail = 0;
async function check(name, fn) {
    try { await fn(); pass++; console.log("PASS " + name); }
    catch (e) { fail++; console.log("FAIL " + name + ": " + (e && e.message ? e.message : e)); }
}

const tmp = await mkdtemp(join(tmpdir(), "mt-seat-tool-"));
const ws = join(tmp, "ws");
const base = join(ws, ".dsh");
await mkdir(join(base, "meta"), { recursive: true });
const cfg = normalizeConfig({ root: ws, seatProvider: "spawn" });
const exec = { agent: { id: "parent", session: { id: "s1" } } };

await check("normalizeConfig seat dispatch provider default + override", () => {
    const d = normalizeConfig({});
    assert.equal(d.seatProvider, "spawn");
    assert.equal(normalizeConfig({ seatProvider: "fork" }).seatProvider, "fork");
    assert.equal(d.directorMode, undefined, "no preset director mode");
});

await check("legacy singular seat normalizes to one candidate", async () => {
    await saveSeat(base, "legacy", { description: "L", provider: "p", model: "m1", reasoning_effort: "high", tools: ["read", "pwsh"], promptText: "# L\nbody" });
    const seat = listSeats(base).find((s) => s.id === "legacy");
    assert.equal(seat.candidates.length, 1);
    assert.equal(seat.candidates[0].model, "m1");
    assert.equal(seat.candidates[0].reasoning_effort, "high");
    assert.equal(seat.model, "m1");
    assert.equal(seat.present, true);
});

await check("plural candidates save/list/show/remove", async () => {
    const seat = saveSeat(base, "aesthetic", {
        description: "A", provider: "p",
        models: [
            { provider: "p", model: "m1", reasoning_effort: "high" },
            { provider: "q", model: "m2", reasoning_effort: "off", think: false },
            { model: "m3", reasoning_effort: "low" },
        ],
        tools: ["read", "Bad TOOL"], role: "expert", promptText: "# A\nbody",
    });
    assert.equal(seat.candidates.length, 3);
    assert.equal(seat.candidates[1].provider, "q");
    assert.equal(seat.candidates[1].think, false);
    assert.equal(seat.candidates[2].provider, "p");
    assert.deepEqual(seat.tools, ["read"]);
    assert.equal(seat.role, "expert");
    const tool = createMetaSeatTool({ get: () => undefined }, cfg);
    const listed = await tool.execute({ action: "list" }, exec);
    assert.equal(listed.code, "OK");
    assert.equal(listed.seats.find((s) => s.id === "aesthetic").candidates.length, 3);
    const shown = await tool.execute({ action: "show", id: "aesthetic" }, exec);
    assert.equal(shown.code, "OK");
    assert.ok(shown.text.includes("# A"));
    assert.equal(shown.path, ".dsh/meta/seats/aesthetic/SEAT.md");
    const file = readSeatFile(base, "aesthetic");
    assert.equal(file.present, true);
    writeSeatPrompt(base, "aesthetic", "# A2");
    assert.equal(readSeatFile(base, "aesthetic").text, "# A2");
    assert.equal(deleteSeat(base, "aesthetic"), true);
    assert.equal(deleteSeat(base, "aesthetic"), false);
    assert.equal(listSeats(base).some((s) => s.id === "aesthetic"), false);
});

await check("meta_seat dispatch auto-rolls across unavailable route and reports candidate", async () => {
    saveSeat(base, "worker", {
        description: "W", provider: "p",
        models: [{ provider: "missing-provider", model: "dead", reasoning_effort: "high" }, { provider: "live", model: "m2", reasoning_effort: "low" }],
        tools: ["read", "write"], promptText: "# W\nbody",
    });
    const calls = [];
    const ctx = {
        get: (name) => name === "llm" ? { listProviders: () => [{ id: "live" }] } : undefined,
        subagents: {
            startActivation: async (req) => {
                calls.push(req);
                return { childId: "c1", result: Promise.resolve({ stopReason: "completed", output: [{ type: "text", text: "done" }] }), dispose: async () => {} };
            },
            getProvider: () => ({ continuable: true }),
        },
    };
    const tool = createMetaSeatTool(ctx, cfg);
    const res = await tool.execute({ action: "dispatch", id: "worker", task: "do it" }, exec);
    assert.equal(res.code, "OK");
    assert.equal(res.candidate.index, 1);
    assert.equal(res.candidate.model, "m2");
    assert.equal(res.attempts.length, 2);
    assert.equal(res.attempts[0].ok, false);
    assert.equal(res.mode, "background");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].delivery, "parent");
    assert.equal(calls[0].agentOptions.provider, "live");
    assert.equal(calls[0].agentOptions.model, "m2");
    assert.equal(calls[0].agentOptions.reasoning_effort, "low");
    assert.equal(calls[0].agentPreset, "seat-worker");
    assert.ok(calls[0].prompt[0].text.startsWith("SEAT: worker"));
});

await check("meta_seat dispatch honours explicit candidate and background mode", async () => {
    const calls = [];
    const ctx = {
        get: (name) => name === "llm" ? { listProviders: () => [{ id: "p" }, { id: "q" }, { id: "live" }] } : undefined,
        subagents: {
            startActivation: async (req) => { calls.push(req); return { childId: "c2" }; },
            getProvider: () => ({ continuable: false }),
        },
    };
    const tool = createMetaSeatTool(ctx, cfg);
    const res = await tool.execute({ action: "dispatch", id: "worker", task: "parallel", candidate: 1 }, exec);
    assert.equal(res.code, "OK");
    assert.equal(res.candidate.index, 1);
    assert.equal(res.mode, "background");
    assert.equal(res.childId, "c2");
    assert.equal(calls[0].delivery, "parent");
    assert.equal(res.continuable, false);
    const foreground = await createMetaSeatTool({
        get: () => undefined,
        subagents: {
            startActivation: async (req) => {
                calls.push(req);
                return { childId: "c3", result: Promise.resolve({ stopReason: "completed", output: [{ type: "text", text: "waited" }] }), dispose: async () => {} };
            },
            getProvider: () => ({ continuable: false }),
        },
    }, cfg).execute({ action: "dispatch", id: "worker", task: "wait explicitly", candidate: 1, run_in_background: false }, exec);
    assert.equal(foreground.code, "OK");
    assert.equal(foreground.mode, "foreground");
    assert.equal(calls[1].delivery, "caller");
    assert.equal(foreground.output[0].text, "waited");
    const out = await tool.execute({ action: "dispatch", id: "worker", task: "x", candidate: 99 }, exec);
    assert.equal(out.code, "USAGE");
});

await check("meta_seat dispatch without preset embeds seat body; all-failed returns DISPATCH_FAILED", async () => {
    const calls = [];
    const ctx = {
        get: () => undefined,
        subagents: {
            startActivation: async (req) => {
                calls.push(req);
                throw new Error("boom");
            },
        },
    };
    const tool = createMetaSeatTool(ctx, cfg);
    saveSeat(base, "plain", { provider: "p", model: "m", promptText: "# P\nBODY" });
    const res = await tool.execute({ action: "dispatch", id: "plain", task: "hi" }, exec);
    assert.equal(res.code, "DISPATCH_FAILED");
    assert.equal(res.attempts.length, 1);
    assert.ok(calls[0].prompt[0].text.includes("BODY"), "no preset -> body must be in task prompt");
    assert.equal(calls[0].agentPreset, undefined);
});

await check("meta_seat save/remove tool actions + settings prompt file", async () => {
    const ctx = { get: () => undefined };
    const tool = createMetaSeatTool(ctx, cfg);
    const saved = await tool.execute({ action: "save", id: "custom", description: "C", provider: "p", models: [{ model: "m1" }, { provider: "q", model: "m2", reasoning_effort: "max" }], tools: ["read"], promptText: "# C" }, exec);
    assert.equal(saved.code, "OK");
    assert.equal(saved.seat.candidates.length, 2);
    const file = readSeatFile(base, "custom");
    assert.equal(file.text, "# C");
    assert.equal(existsSync(join(base, "meta", "seats", "custom", "seat.json")), true);
    const savedJson = JSON.parse(await readFile(join(base, "meta", "seats", "custom", "seat.json"), "utf8"));
    assert.equal(savedJson.models[1].reasoning_effort, "max");
    const removed = await tool.execute({ action: "remove", id: "custom" }, exec);
    assert.equal(removed.code, "OK");
    assert.equal(listSeats(base).some((s) => s.id === "custom"), false);
});

await check("meta_config theme domain views/switches + invalid domain rejected", async () => {
    const tcfg = normalizeConfig({ root: ws, themes: createVolatile({ sample: { taskTypes: ["plugin"] } }), presetTheme: createVolatile("sample") });
    const tool = createMetaConfigTool({ get: () => undefined }, tcfg);
    const got = await tool.execute({ domain: "theme" }, exec);
    assert.equal(got.code, "OK");
    assert.equal(got.presetTheme, "sample");
    const set = await tool.execute({ domain: "theme", action: "set", theme: "sample" }, exec);
    assert.equal(set.code, "OK");
    assert.equal((await tool.execute({ domain: "theme", action: "register" }, exec)).code, "USAGE");
});

await check("meta_seat dispatch returns reusable agentId and reuses reviewer via sendMessage only", async () => {
    saveSeat(base, "reviewer", { description: "R", provider: "p", models: [{ provider: "live", model: "m", reasoning_effort: "high" }], tools: ["read"], role: "expert", promptText: "# R\nbody" });
    let starts = 0;
    const sent = [];
    const resolved = [];
    const ctx = {
        get: (name) => name === "llm" ? { listProviders: () => [{ id: "live" }] } : undefined,
        subagents: {
            startActivation: async () => {
                starts++;
                return { name: "agent-7", childId: "child-7", result: Promise.resolve({ stopReason: "completed", output: [{ type: "text", text: "ok" }] }), dispose: async () => {} };
            },
            getProvider: () => ({ continuable: true }),
            resolveName: async (caller, name, signal) => { resolved.push([caller === exec.agent, name, signal]); return name === "agent-7" ? "child-7" : name; },
            sendMessage: async (sender, targetId, content, options) => { sent.push({ sender, targetId, content, options }); return "msg-1"; },
        },
    };
    const tool = createMetaSeatTool(ctx, cfg);
    const first = await tool.execute({ action: "dispatch", id: "reviewer", task: "review one" }, exec);
    assert.equal(first.code, "OK");
    assert.equal(first.agentId, "agent-7");
    assert.equal(first.name, "agent-7");
    assert.equal(first.childId, "child-7");
    assert.equal(first.continuable, true);
    assert.equal(starts, 1);
    const second = await tool.execute({ action: "dispatch", id: "reviewer", task: "review two", agentId: first.agentId }, exec);
    assert.equal(second.code, "OK");
    assert.equal(second.mode, "reuse");
    assert.equal(second.reused, true);
    assert.equal(second.agentId, "child-7");
    assert.equal(second.messageId, "msg-1");
    assert.equal(starts, 1, "reuse must never call startActivation");
    assert.equal(sent.length, 1);
    assert.equal(sent[0].sender, exec.agent);
    assert.equal(sent[0].targetId, "child-7");
    assert.equal(sent[0].content[0].type, "text");
    assert.ok(sent[0].content[0].text.includes("review two"));
    assert.equal(typeof sent[0].options.signal.throwIfAborted, "function");
    assert.equal(resolved[0][0], true);
    assert.equal(resolved[0][1], "agent-7");
    const rendered = tool.output.render({ action: "dispatch" }, second);
    assert.ok(rendered[0].text.includes("reuse") && rendered[0].text.includes("child-7"));
});

await check("meta_seat reuse error branches never start a new activation; background returns agentId", async () => {
    let starts = 0;
    let sendCalls = 0;
    const make = (overrides) => createMetaSeatTool({
        get: () => undefined,
        subagents: {
            startActivation: async () => { starts++; throw new Error("must not start"); },
            getProvider: () => ({ continuable: true }),
            ...overrides,
        },
    }, cfg);
    const unknown = await make({
        resolveName: async () => { throw new Error("agent name missing"); },
        sendMessage: async () => { sendCalls++; return "m"; },
    }).execute({ action: "dispatch", id: "reviewer", task: "t", agentId: "missing-agent" }, exec);
    assert.equal(unknown.code, "AGENT_NOT_FOUND");
    assert.ok(unknown.hint.includes("agent name missing"));
    const noSend = await make({ resolveName: async () => "child-7" })
        .execute({ action: "dispatch", id: "reviewer", task: "t", agentId: "agent-7" }, exec);
    assert.equal(noSend.code, "UNAVAILABLE");
    const failed = await make({
        resolveName: async () => "child-7",
        sendMessage: async () => { sendCalls++; throw new Error("NOT_CONTINUABLE"); },
    }).execute({ action: "dispatch", id: "reviewer", task: "t", agentId: "agent-7" }, exec);
    assert.equal(failed.code, "REUSE_FAILED");
    assert.ok(failed.hint.includes("NOT_CONTINUABLE"));
    const rawSent = [];
    const raw = await make({
        sendMessage: async (sender, targetId) => { sendCalls++; rawSent.push(targetId); return "m2"; },
    }).execute({ action: "dispatch", id: "reviewer", task: "t", agentId: "child-9" }, exec);
    assert.equal(raw.code, "OK");
    assert.equal(raw.agentId, "child-9");
    assert.deepEqual(rawSent, ["child-9"]);
    assert.equal(starts, 0, "no error branch may start a new activation");
    assert.equal(sendCalls, 2);
    const bg = await createMetaSeatTool({
        get: () => undefined,
        subagents: {
            startActivation: async () => ({ name: "agent-bg", childId: "child-bg" }),
            getProvider: () => ({ continuable: true }),
        },
    }, cfg).execute({ action: "dispatch", id: "reviewer", task: "parallel", run_in_background: true }, exec);
    assert.equal(bg.code, "OK");
    assert.equal(bg.agentId, "agent-bg");
    assert.equal(bg.name, "agent-bg");
    assert.equal(bg.childId, "child-bg");
    assert.equal(bg.continuable, true);
    const noReuse = await make({}).execute({ action: "dispatch", id: "reviewer", task: "t", agentId: "   " }, exec);
    assert.equal(noReuse.code, "DISPATCH_FAILED");
    assert.equal(starts, 1);
});
console.log("RESULT seat-tool.test.mjs: pass=" + pass + " fail=" + fail);
await rm(tmp, { recursive: true, force: true });
if (fail > 0) process.exit(1);
