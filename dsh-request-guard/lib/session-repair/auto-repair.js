import { randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { backupDirectory, clearSafetySlots, stableCopy } from "./backup-store.js";
import { decodeJsonl } from "./raw-storage.js";
import { atomicWrite } from "./repair.js";

/**
 * Session-level repair for a corrupt stored log whose only defect is a PTC
 * dispatch emitted while no turn is open (for example a plugin calling
 * tools.execute with a synthetic tool-call outside the turn lifecycle).
 *
 * The repair removes exactly those orphan tool/ptc-dispatch-start and
 * tool/ptc-dispatch events, renumbers the dense seq coordinates and remaps
 * known seq references. Any ambiguity refuses the plan; the caller verifies
 * the rewritten artifact through the host loader and restores the backup on
 * verification failure.
 */
const PTC_TYPES = new Set(["tool/ptc-dispatch-start", "tool/ptc-dispatch"]);
const SEQ_REF_KEY = /(?:seq|seqs)$/i;
const DEFAULTS_ROOT = () => join(process.env["DSH_HOME"] ?? join(homedir(), ".dsh"), "session-repair");

export function sessionsRoot() {
    const home = process.env["DSH_HOME"] ?? join(homedir(), ".dsh");
    return join(home, "sessions");
}

export function encodeSegment(raw) {
    if (raw.length === 0) throw new Error("cannot encode an empty path segment");
    if (raw === ".") return "~002E";
    if (raw === "..") return "~002E~002E";
    let out = "";
    for (let i = 0; i < raw.length; i++) {
        const code = raw.charCodeAt(i);
        const ch = String.fromCharCode(code);
        out += ch !== "~" && /^[A-Za-z0-9._-]$/.test(ch) ? ch : "~" + code.toString(16).toUpperCase().padStart(4, "0");
    }
    return out;
}

export function projectKey(cwd) {
    if (cwd.length === 0) throw new Error("cannot encode an empty project path");
    let readable = "";
    let separatorRun = false;
    for (let i = 0; i < cwd.length; i++) {
        const code = cwd.charCodeAt(i);
        const ch = String.fromCharCode(code);
        if (ch === "/" || ch === "\\" || ch === ":") {
            if (!separatorRun) readable += "-";
            separatorRun = true;
        } else if (ch !== "~" && /^[A-Za-z0-9._-]$/.test(ch)) {
            readable += ch;
            separatorRun = false;
        } else {
            readable += "~" + code.toString(16).toUpperCase().padStart(4, "0");
            separatorRun = false;
        }
    }
    const slug = readable.replace(/^-+/, "") || "root";
    return "--" + slug.slice(0, 251) + "--";
}

export function projectKeyOf(path) {
    const normalized = String(path).replaceAll("\\", "/");
    const marker = "/sessions/";
    const index = normalized.indexOf(marker);
    return index < 0 ? "unknown-project" : normalized.slice(index + marker.length).split("/")[0] || "unknown-project";
}

function advertisedCallIds(events) {
    const ids = new Set();
    for (const event of events) {
        if (event?.type !== "assistant/message") continue;
        for (const block of event.data?.message?.content ?? []) {
            if (block?.type === "tool-call" && typeof block.id === "string" && block.id.length > 0) ids.add(block.id);
        }
    }
    return ids;
}

function remapSeqValue(value, mapping, dropped, conflicts) {
    if (typeof value === "number") {
        if (!Number.isInteger(value)) return value;
        if (dropped.has(value)) { conflicts.push(value); return value; }
        return mapping.get(value) ?? value;
    }
    if (Array.isArray(value)) return value.map(item => typeof item === "number" ? remapSeqValue(item, mapping, dropped, conflicts) : item);
    return value;
}

function remapReferences(value, mapping, dropped, conflicts, key = "") {
    if (Array.isArray(value)) {
        if (SEQ_REF_KEY.test(key)) {
            return value.map(item => typeof item === "number" ? remapSeqValue(item, mapping, dropped, conflicts) : item);
        }
        return value.map(item => remapReferences(item, mapping, dropped, conflicts, ""));
    }
    if (value === null || typeof value !== "object") {
        if (SEQ_REF_KEY.test(key) && typeof value === "number") return remapSeqValue(value, mapping, dropped, conflicts);
        return value;
    }
    const out = {};
    for (const [childKey, child] of Object.entries(value)) {
        if (childKey === "seq" && typeof child === "number") { out[childKey] = child; continue; }
        out[childKey] = remapReferences(child, mapping, dropped, conflicts, childKey);
    }
    return out;
}

const SURFACE_TYPES = new Set(["system/message", "user/message", "developer/message", "assistant/message", "tool/result"]);
const STEP_BOUNDARY_TYPES = new Set(["turn/start", "turn/end", "step/start", "step/end"]);

function findProtectedHeadMove(body) {
    let surfaceCount = 0;
    let protectedHead = false;
    for (let i = 0; i < body.length; i++) {
        const event = body[i];
        if (event.type === "system/message") {
            if (surfaceCount > 0 && !protectedHead) {
                let target = -1;
                for (let j = 0; j < i; j++) {
                    if (SURFACE_TYPES.has(body[j].type)) { target = j; break; }
                }
                if (target < 0) return { ok: false, reason: "no-prior-surface-node" };
                for (let j = target; j < i; j++) {
                    if (STEP_BOUNDARY_TYPES.has(body[j].type)) return { ok: false, reason: "protected-head-crosses-step-boundary" };
                }
                return { ok: true, fromIndex: i, toIndex: target };
            }
            if (event.surfaceOp === "append") {
                if (surfaceCount === 0) protectedHead = true;
                surfaceCount++;
            }
            continue;
        }
        if (SURFACE_TYPES.has(event.type)) surfaceCount++;
    }
    return { ok: true, fromIndex: -1, toIndex: -1 };
}

function computePlan(events) {
    if (!Array.isArray(events) || events.length === 0) return { ok: false, reason: "empty-events" };
    const offset = events[0]?.type === "session" ? 1 : 0;
    const body = events.slice(offset);
    for (let i = 0; i < body.length; i++) {
        if (body[i]?.seq !== i) return { ok: false, reason: "non-dense-seq" };
    }
    let turn = null;
    const dropIndices = [];
    for (let i = 0; i < body.length; i++) {
        const event = body[i];
        if (event.type === "turn/start") { turn = event.data?.turn ?? turn; continue; }
        if (event.type === "turn/end") { turn = null; continue; }
        if (PTC_TYPES.has(event.type) && turn === null) dropIndices.push(i);
    }
    const move = findProtectedHeadMove(body);
    if (!move.ok) return { ok: false, reason: move.reason };
    if (dropIndices.length === 0 && move.fromIndex < 0) return { ok: false, reason: "no-repairable-plan" };
    const dropSet = new Set(dropIndices);
    const droppedSeqs = dropIndices.map(i => body[i].seq);
    const droppedSet = new Set(droppedSeqs);
    const advertised = advertisedCallIds(events);
    const droppedIds = new Set();
    for (const i of dropIndices) {
        const data = body[i].data ?? {};
        for (const key of ["rootCallId", "parentCallId", "subCallId"]) {
            const value = data[key];
            if (typeof value === "string" && value.length > 0) droppedIds.add(value);
        }
        for (const key of ["rootCallId", "parentCallId"]) {
            const value = data[key];
            if (typeof value === "string" && advertised.has(value)) return { ok: false, reason: "orphan-references-advertised-tool-call" };
        }
    }
    const order = [...body.keys()];
    if (move.fromIndex >= 0) {
        const movedIndex = order.indexOf(move.fromIndex);
        const [item] = order.splice(movedIndex, 1);
        order.splice(order.indexOf(move.toIndex), 0, item);
    }
    const keptOrder = order.filter(index => !dropSet.has(index));
    const keptBody = keptOrder.map(index => body[index]);
    if (droppedIds.size > 0) {
        const keptText = JSON.stringify(keptBody);
        for (const id of droppedIds) {
            if (keptText.includes(JSON.stringify(id))) return { ok: false, reason: "orphan-id-still-referenced" };
        }
    }
    const mapping = new Map();
    for (let i = 0; i < keptOrder.length; i++) mapping.set(body[keptOrder[i]].seq, i);
    const conflicts = [];
    const keptEvents = keptBody.map(event => {
        const cloned = structuredClone(event);
        const mapped = remapReferences(cloned, mapping, droppedSet, conflicts);
        mapped.seq = mapping.get(event.seq);
        return mapped;
    });
    if (conflicts.length > 0) return { ok: false, reason: "seq-reference-conflict" };
    const moved = move.fromIndex >= 0 ? {
        type: body[move.fromIndex].type,
        fromSeq: body[move.fromIndex].seq,
        toSeq: mapping.get(body[move.fromIndex].seq),
    } : null;
    const nextEvents = offset === 1 ? [structuredClone(events[0]), ...keptEvents] : keptEvents;
    return {
        ok: true,
        events: nextEvents,
        droppedSeqs,
        droppedTypes: dropIndices.map(i => body[i].type),
        droppedIds: [...droppedIds],
        moved,
        shiftedEvents: keptEvents.length,
    };
}

export function findOrphanPtcDispatchPlan(events) {
    const computed = computePlan(events);
    if (!computed.ok) return null;
    const kinds = [];
    if (computed.droppedSeqs.length > 0) kinds.push("ptc-dispatch-outside-turn");
    if (computed.moved !== null) kinds.push("system-message-protected-head");
    const kind = kinds.length === 1 ? kinds[0] : "session-relationship-repair";
    return {
        repairId: (kind === "ptc-dispatch-outside-turn" ? "ptc-" : "session-") + randomUUID(),
        kind,
        kinds,
        sessionId: events[0]?.id,
        seqs: [...computed.droppedSeqs, ...(computed.moved ? [computed.moved.fromSeq] : [])],
        droppedSeqs: computed.droppedSeqs.slice(),
        droppedTypes: computed.droppedTypes.slice(),
        droppedIds: computed.droppedIds.slice(),
        moved: computed.moved ? { ...computed.moved } : null,
    };
}

export function applyOrphanPtcDispatchPlan(events, plan) {
    const computed = computePlan(events);
    if (!computed.ok) throw new Error("session repair plan is no longer applicable: " + computed.reason);
    const expected = Array.isArray(plan?.droppedSeqs) ? plan.droppedSeqs : (Array.isArray(plan?.seqs) ? plan.seqs : []);
    if (expected.length !== computed.droppedSeqs.length || expected.some((seq, index) => seq !== computed.droppedSeqs[index])) {
        throw new Error("session repair plan does not match the current artifact");
    }
    const expectedMove = plan?.moved?.fromSeq;
    if (expectedMove !== undefined && computed.moved?.fromSeq !== expectedMove) {
        throw new Error("session repair plan moved event does not match the current artifact");
    }
    if (expectedMove === undefined && plan?.kind === "system-message-protected-head" && computed.moved === null) {
        throw new Error("session repair plan expected a system head move but none was found");
    }
    return {
        events: computed.events,
        droppedSeqs: computed.droppedSeqs.slice(),
        droppedTypes: computed.droppedTypes.slice(),
        moved: computed.moved ? { ...computed.moved } : null,
    };
}

export function encodeJsonlEvents(events) {
    const params = { params: { 201: 1, 200: 0 } };
    const frames = [];
    const header = events[0]?.type === "session" ? events[0] : undefined;
    const body = header ? events.slice(1) : events;
    if (header) frames.push(zstdCompressSync(Buffer.from(JSON.stringify(header) + "\n"), params));
    if (body.length > 0) {
        const text = body.map(event => JSON.stringify(event)).join("\n") + "\n";
        frames.push(zstdCompressSync(Buffer.from(text), params));
    }
    if (frames.length === 0) frames.push(zstdCompressSync(Buffer.from(""), params));
    return Buffer.concat(frames);
}

export function isRepairableSessionCorruption(error) {
    const text = [];
    const seen = new Set();
    let current = error;
    while (current && !seen.has(current)) {
        seen.add(current);
        if (typeof current.message === "string") text.push(current.message);
        current = current.cause;
    }
    const joined = text.join("\n");
    if (joined.includes("requires a protected first surface head") && joined.includes("system/message")) return true;
    if (joined.includes("outside an open turn") && (joined.includes("tool/ptc-dispatch-start") || joined.includes("tool/ptc-dispatch"))) return true;
    return false;
}

export function rawLogPathFromError(error) {
    const text = [];
    const seen = new Set();
    let current = error;
    while (current && !seen.has(current)) {
        seen.add(current);
        if (typeof current.message === "string") text.push(current.message);
        current = current.cause;
    }
    const match = /\(raw log: ([^)]+)\)/.exec(text.join("\n"));
    return match ? match[1] : undefined;
}

async function exists(path) {
    try { await stat(path); return true; } catch { return false; }
}

export async function locateArtifactPath(service, sessionId) {
    try {
        const snapshots = typeof service?.list === "function" ? await service.list() : [];
        for (const snapshot of Array.isArray(snapshots) ? snapshots : []) {
            const id = snapshot?.header?.id ?? snapshot?.id;
            if (id !== sessionId) continue;
            const direct = snapshot?.location?.path;
            if (typeof direct === "string" && await exists(direct)) return direct;
            const cwd = snapshot?.header?.cwd ?? snapshot?.cwd;
            const names = ["session.v4.jsonl.zstd", "session.jsonl.zstd", "session.v3.jsonl.zstd"];
            if (typeof cwd === "string") {
                for (const name of names) {
                    const candidate = join(sessionsRoot(), projectKey(cwd), encodeSegment(sessionId), name);
                    if (await exists(candidate)) return candidate;
                }
            }
            for (const name of names) {
                const candidate = join(sessionsRoot(), "_no-cwd", encodeSegment(sessionId), name);
                if (await exists(candidate)) return candidate;
            }
        }
    } catch { /* fall through to directory scan */ }
    try {
        const fs = await import("node:fs/promises");
        const entries = await fs.readdir(sessionsRoot());
        for (const entry of entries) {
            const dir = join(sessionsRoot(), entry, encodeSegment(sessionId));
            const names = await fs.readdir(dir).catch(() => []);
            for (const name of names) {
                if (/^session(?:\.v[1-9][0-9]*)?\.jsonl\.zstd$/.test(name) && await exists(join(dir, name))) return join(dir, name);
            }
        }
    } catch { /* unavailable root */ }
    return undefined;
}

export async function attemptAutoRepair({ path, sessionId, verify, backupRoot = DEFAULTS_ROOT() }) {
    const before = await stat(path);
    const originalBytes = await readFile(path);
    const after = await stat(path);
    if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || originalBytes.length !== after.size) {
        return { repaired: false, reason: "artifact-unstable" };
    }
    let decoded;
    try { decoded = decodeJsonl(originalBytes); }
    catch (error) { return { repaired: false, reason: "decode-failed", error }; }
    const header = decoded.events[0];
    if (header?.type !== "session" || header?.version !== 4) return { repaired: false, reason: "unsupported-session-format" };
    const plan = findOrphanPtcDispatchPlan(decoded.events);
    if (!plan) return { repaired: false, reason: "no-repairable-plan" };
    const applied = applyOrphanPtcDispatchPlan(decoded.events, plan);
    const repairedBytes = encodeJsonlEvents(applied.events);
    const projectKeyName = projectKeyOf(path);
    const dir = backupDirectory(backupRoot, projectKeyName, sessionId);
    await clearSafetySlots(dir);
    const maxSeq = Math.max(0, ...decoded.events.map(event => Number.isInteger(event.seq) ? event.seq : 0));
    const pre = await stableCopy(path, dir, {
        sessionId, projectKey: projectKeyName, cwd: header.cwd ?? null, sourcePath: path, maxSeq,
        trigger: "auto-repair", validation: { kind: "auto-repair" }, kind: "pre-repair", trusted: false,
    });
    await atomicWrite(path, repairedBytes);
    let result;
    try {
        result = await verify();
    } catch (verifyError) {
        await atomicWrite(path, originalBytes);
        throw Object.assign(new Error("auto repair failed verification; original artifact restored"), { cause: verifyError, restored: true });
    }
    return {
        repaired: true, plan, preRepair: pre, result,
        droppedSeqs: applied.droppedSeqs, droppedTypes: applied.droppedTypes,
        fingerprint: { bytes: repairedBytes.length, sha256: (await import("node:crypto")).createHash("sha256").update(repairedBytes).digest("hex") },
    };
}

export function installSessionAutoRepair(ctx, { isEnabled, onRepaired, onError, logger, backupRoot } = {}) {
    const WRAPPED = Symbol.for("dsh-request-guard:session-open-wrapped");
    const inflight = new Map();
    ctx.inject(["sessionPersistence"], sub => {
        sub.effect(() => {
            let service;
            try { service = sub.get("sessionPersistence"); } catch { return () => {}; }
            const proto = service && Object.getPrototypeOf(service);
            if (!proto || typeof proto.open !== "function" || proto[WRAPPED]) return () => {};
            const original = proto.open;
            proto.open = async function guardedSessionOpen(id, access, options, ...rest) {
                try {
                    return await original.call(this, id, access, options, ...rest);
                } catch (error) {
                    if (typeof isEnabled === "function" && !isEnabled()) throw error;
                    if (!isRepairableSessionCorruption(error)) throw error;
                    const existing = inflight.get(id);
                    if (existing) {
                        await existing.catch(() => {});
                        return original.call(this, id, access, options, ...rest);
                    }
                    const path = rawLogPathFromError(error) ?? await locateArtifactPath(this, id);
                    if (!path) throw error;
                    const task = (async () => {
                        try {
                            const repaired = await attemptAutoRepair({
                                path, sessionId: id, ...(backupRoot ? { backupRoot } : {}),
                                verify: () => original.call(this, id, access, options, ...rest),
                            });
                            if (!repaired.repaired) {
                                if (typeof onError === "function") onError(new Error("session auto-repair skipped: " + repaired.reason));
                                return original.call(this, id, access, options, ...rest);
                            }
                            if (typeof onRepaired === "function") onRepaired({ sessionId: id, path, droppedSeqs: repaired.droppedSeqs, droppedTypes: repaired.droppedTypes, preRepair: repaired.preRepair?.id, fingerprint: repaired.fingerprint });
                            return repaired.result;
                        } catch (repairError) {
                            if (typeof onError === "function") onError(repairError);
                            throw error;
                        }
                    })();
                    inflight.set(id, task);
                    try { return await task; } finally { inflight.delete(id); }
                }
            };
            Object.defineProperty(proto, WRAPPED, { value: true, enumerable: false, configurable: true });
            return () => {
                proto.open = original;
                delete proto[WRAPPED];
            };
        }, "request-guard: session auto-repair");
    });
}
