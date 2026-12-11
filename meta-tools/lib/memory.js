/**
 * Attention statistics layer — the merge point for attention-lapse events.
 *
 * WHY: a model library entry keeps the calibration sentence only; the evidence
 * that produced it (what happened, how often) is data, not prose. It lives here
 * as counts so a recurring lapse can raise the strength of its calibration
 * wording instead of piling up narrative. Cold start never reads this layer;
 * it is maintained at close-out.
 *
 * Schema (memory/attention.json, next to the model library entries):
 *   { version, model, updated, lapses: [{
 *       id, title, count, state, firstSeen, lastSeen,
 *       signature, calibration, standard, type?,
 *       events: [{ date, ref, note }]   // newest last, capped
 *   }] }
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** Path of the layer inside a model library directory. */
export const ATTENTION_REL = join("memory", "attention.json");
/** How many event references one lapse keeps; counts stay exact beyond it. */
export const MAX_EVENTS = 10;

/** An empty, valid layer for one model. */
export function emptyLayer(model) {
    return { version: 1, model, updated: "", lapses: [] };
}

/** ISO calendar day of a Date (local time). */
export function dayOf(date = new Date()) {
    const pad = (n) => String(n).padStart(2, "0");
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
}

/** Validate one layer; throws with the offending field, never silently repairs. */
export function parseLayer(text, path = "attention.json") {
    let raw;
    try { raw = JSON.parse(text); }
    catch { throw new Error(path + ": not valid JSON"); }
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw new Error(path + ": expected an object");
    if (raw.version !== 1) throw new Error(path + ": unsupported version " + JSON.stringify(raw.version));
    if (typeof raw.model !== "string" || raw.model === "") throw new Error(path + ": model must be a non-empty string");
    if (!Array.isArray(raw.lapses)) throw new Error(path + ": lapses must be an array");
    const seen = new Set();
    for (const [index, lapse] of raw.lapses.entries()) {
        const at = path + ": lapses[" + index + "]";
        if (lapse === null || typeof lapse !== "object" || Array.isArray(lapse)) throw new Error(at + ": expected an object");
        if (typeof lapse.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(lapse.id)) throw new Error(at + ": id must be a lowercase slug");
        if (seen.has(lapse.id)) throw new Error(at + ": duplicate id " + lapse.id);
        seen.add(lapse.id);
        if (!Number.isInteger(lapse.count) || lapse.count < 1) throw new Error(at + ": count must be a positive integer");
        for (const key of ["title", "firstSeen", "lastSeen", "signature", "calibration", "standard"]) {
            if (typeof lapse[key] !== "string" || lapse[key] === "") throw new Error(at + ": " + key + " must be a non-empty string");
        }
        if (!Array.isArray(lapse.events)) throw new Error(at + ": events must be an array");
        if (lapse.events.length > MAX_EVENTS) throw new Error(at + ": events exceed " + MAX_EVENTS);
        for (const [eventIndex, event] of lapse.events.entries()) {
            const where = at + ".events[" + eventIndex + "]";
            if (event === null || typeof event !== "object") throw new Error(where + ": expected an object");
            for (const key of ["date", "ref"]) {
                if (typeof event[key] !== "string" || event[key] === "") throw new Error(where + ": " + key + " must be a non-empty string");
            }
        }
    }
    return raw;
}

/** Read the layer, or a fresh empty one when the file is absent. */
export function loadLayer(modelDir, model) {
    const path = join(modelDir, ATTENTION_REL);
    if (!existsSync(path)) return { layer: emptyLayer(model), path, created: false };
    return { layer: parseLayer(readFileSync(path, "utf8"), path), path, created: false };
}

/** Write the layer back, creating the directory on first use. */
export function saveLayer(modelDir, layer) {
    const path = join(modelDir, ATTENTION_REL);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify({ ...layer, updated: dayOf() }, null, 2) + "\n", "utf8");
    return path;
}

/** Create the layer when absent; returns the path and whether it wrote. */
export function ensureLayer(modelDir, model) {
    const { layer, path } = loadLayer(modelDir, model);
    if (existsSync(path)) return { path, created: false, layer };
    saveLayer(modelDir, layer);
    return { path, created: true, layer };
}

/**
 * Strength of the calibration wording a count asks for.
 * 1-2 observation, 3-5 emphasis, 6+ candidate for a clause of its own.
 */
export function weightOf(count) {
    if (!Number.isInteger(count) || count < 1) throw new Error("count must be a positive integer");
    if (count >= 6) return "clause";
    if (count >= 3) return "emphasis";
    return "observation";
}

/**
 * Record one lapse occurrence: bump the matching id or add it, then restate state.
 * The event list keeps the newest MAX_EVENTS references; count stays exact.
 */
export function recordLapse(layer, input) {
    const date = input.date ?? dayOf();
    const id = input.id;
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error("recordLapse: id must be a lowercase slug");
    const next = { ...layer, lapses: layer.lapses.map((lapse) => ({ ...lapse, events: [...lapse.events] })) };
    let lapse = next.lapses.find((entry) => entry.id === id);
    if (lapse === undefined) {
        lapse = {
            id,
            title: input.title ?? id,
            count: 1,
            state: "watch",
            firstSeen: date,
            lastSeen: date,
            signature: input.signature ?? "",
            calibration: input.calibration ?? "",
            standard: input.standard ?? "",
            ...(input.type === undefined ? {} : { type: input.type }),
            events: [],
        };
        next.lapses.push(lapse);
    } else {
        lapse.count += 1;
        lapse.lastSeen = date;
        if (input.title !== undefined) lapse.title = input.title;
        if (input.signature !== undefined) lapse.signature = input.signature;
        if (input.calibration !== undefined) lapse.calibration = input.calibration;
        if (input.standard !== undefined) lapse.standard = input.standard;
    }
    if (typeof lapse.standard !== "string" || lapse.standard === "") throw new Error("recordLapse: standard (the clause it violates) is required");
    lapse.state = weightOf(lapse.count) === "clause" ? "promoted-candidate" : "watch";
    lapse.events.push({ date, ref: input.ref ?? "unspecified", ...(input.note === undefined ? {} : { note: input.note }) });
    if (lapse.events.length > MAX_EVENTS) lapse.events.splice(0, lapse.events.length - MAX_EVENTS);
    return next;
}

/** Counts by weight and the most frequent lapses, for a close-out report. */
export function summarize(layer) {
    const byWeight = { observation: 0, emphasis: 0, clause: 0 };
    for (const lapse of layer.lapses) byWeight[weightOf(lapse.count)] += 1;
    const ranked = [...layer.lapses].sort((a, b) => b.count - a.count);
    return { total: layer.lapses.length, byWeight, ranked };
}