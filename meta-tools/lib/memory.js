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
 *       events: [{ date, ref, note }],              // newest last, capped
 *       episodes?: [{ count, closedAt, closedBy }], // counts closed before a reopen
 *       archivedAt?, archiveReason?, archiveRef?, supersededBy?
 *   }], opportunities?: { <taskType>: { count, firstSeen, lastSeen } } }
 *
 * Lifecycle: state is watch | promoted-candidate | archived. A lapse whose basis
 * no longer exists (tool refactored, clause withdrawn, duplicate merged, scope
 * retired) is ARCHIVED, never deleted: the count that justified the current
 * calibration wording stays visible, and a repeat after archiving starts a NEW
 * episode (count restarts at 1, the old count moves to episodes). Without that
 * split a post-refactor repeat would be absorbed into the old count and read as
 * the same continuous failure.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** Path of the layer inside a model library directory. */
export const ATTENTION_REL = join("memory", "attention.json");
/** How many event references one lapse keeps; counts stay exact beyond it. */
export const MAX_EVENTS = 10;
/** Lifecycle states a lapse may hold. */
export const STATES = ["watch", "promoted-candidate", "archived"];
/** Why a lapse left the live set. */
export const ARCHIVE_REASONS = ["basis-invalidated", "merged", "misclassified", "scope-retired"];
/** A single shape holding this share of live events is a concentration. */
export const CONCENTRATION_SHARE = 0.4;
/** New shapes first seen within this window count as a burst. */
export const BURST_DAYS = 7;
/** This many fresh shapes inside BURST_DAYS is a burst. */
export const BURST_NEW = 3;

/** An empty, valid layer for one model. */
export function emptyLayer(model) {
    return { version: 1, model, updated: "", lapses: [], opportunities: {} };
}

/** ISO calendar day of a Date (local time). */
export function dayOf(date = new Date()) {
    const pad = (n) => String(n).padStart(2, "0");
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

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
        if (typeof lapse.id !== "string" || !SLUG_RE.test(lapse.id)) throw new Error(at + ": id must be a lowercase slug");
        if (seen.has(lapse.id)) throw new Error(at + ": duplicate id " + lapse.id);
        seen.add(lapse.id);
        if (!Number.isInteger(lapse.count) || lapse.count < 1) throw new Error(at + ": count must be a positive integer");
        for (const key of ["title", "firstSeen", "lastSeen", "signature", "calibration", "standard"]) {
            if (typeof lapse[key] !== "string" || lapse[key] === "") throw new Error(at + ": " + key + " must be a non-empty string");
        }
        if (lapse.state !== undefined && !STATES.includes(lapse.state)) throw new Error(at + ": unknown state " + JSON.stringify(lapse.state));
        const archived = lapse.state === "archived";
        if (archived) {
            for (const key of ["archivedAt", "archiveReason", "archiveRef"]) {
                if (typeof lapse[key] !== "string" || lapse[key] === "") throw new Error(at + ": archived lapse requires " + key);
            }
            if (!ARCHIVE_REASONS.includes(lapse.archiveReason)) throw new Error(at + ": unknown archiveReason " + JSON.stringify(lapse.archiveReason));
            if (lapse.supersededBy !== undefined && (typeof lapse.supersededBy !== "string" || !SLUG_RE.test(lapse.supersededBy))) throw new Error(at + ": supersededBy must be a slug");
        } else {
            for (const key of ["archivedAt", "archiveReason", "archiveRef", "supersededBy"]) {
                if (lapse[key] !== undefined) throw new Error(at + ": " + key + " belongs to an archived lapse only");
            }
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
        if (lapse.episodes !== undefined) {
            if (!Array.isArray(lapse.episodes)) throw new Error(at + ": episodes must be an array");
            for (const [episodeIndex, episode] of lapse.episodes.entries()) {
                const where = at + ".episodes[" + episodeIndex + "]";
                if (episode === null || typeof episode !== "object" || Array.isArray(episode)) throw new Error(where + ": expected an object");
                if (!Number.isInteger(episode.count) || episode.count < 1) throw new Error(where + ": count must be a positive integer");
                for (const key of ["closedAt", "closedBy"]) {
                    if (typeof episode[key] !== "string" || episode[key] === "") throw new Error(where + ": " + key + " must be a non-empty string");
                }
            }
        }
    }
    const opportunities = raw.opportunities ?? {};
    if (opportunities === null || typeof opportunities !== "object" || Array.isArray(opportunities))
        throw new Error(path + ": opportunities must be an object");
    for (const [type, entry] of Object.entries(opportunities)) {
        const at = path + ": opportunities[" + JSON.stringify(type) + "]";
        if (type === "") throw new Error(at + ": task type must be a non-empty string");
        if (entry === null || typeof entry !== "object" || Array.isArray(entry))
            throw new Error(at + ": expected an object");
        if (!Number.isInteger(entry.count) || entry.count < 0)
            throw new Error(at + ": count must be a non-negative integer");
        for (const key of ["firstSeen", "lastSeen"]) {
            if (typeof entry[key] !== "string" || entry[key] === "")
                throw new Error(at + ": " + key + " must be a non-empty string");
        }
    }
    return { ...raw, opportunities };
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
    writeFileSync(path, JSON.stringify({ ...layer, opportunities: layer.opportunities ?? {}, updated: dayOf() }, null, 2) + "\n", "utf8");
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

/** Move one lapse out of the live set, keeping its count and events as evidence. */
export function archiveLapse(layer, input) {
    const date = input.date ?? dayOf();
    const id = input.id;
    if (typeof id !== "string" || !SLUG_RE.test(id)) throw new Error("archiveLapse: id must be a lowercase slug");
    if (!ARCHIVE_REASONS.includes(input.reason)) throw new Error("archiveLapse: reason must be one of " + ARCHIVE_REASONS.join("|"));
    if (typeof input.ref !== "string" || input.ref.trim() === "") throw new Error("archiveLapse: ref (the clause or change that retired the basis) is required");
    const next = { ...layer, lapses: layer.lapses.map((lapse) => ({ ...lapse, events: [...lapse.events] })) };
    const lapse = next.lapses.find((entry) => entry.id === id);
    if (lapse === undefined) throw new Error("archiveLapse: no lapse " + id);
    if (lapse.state === "archived") throw new Error("archiveLapse: " + id + " is already archived");
    lapse.state = "archived";
    lapse.archivedAt = date;
    lapse.archiveReason = input.reason;
    lapse.archiveRef = input.ref;
    if (input.supersededBy !== undefined) lapse.supersededBy = input.supersededBy;
    return next;
}

/**
 * Record one lapse occurrence: bump the matching id or add it, then restate state.
 * The event list keeps the newest MAX_EVENTS references; count stays exact.
 * A lapse whose basis was archived reopens as a fresh episode instead.
 */
export function recordLapse(layer, input) {
    const date = input.date ?? dayOf();
    const id = input.id;
    if (typeof id !== "string" || !SLUG_RE.test(id)) throw new Error("recordLapse: id must be a lowercase slug");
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
        if (typeof lapse.standard !== "string" || lapse.standard === "") throw new Error("recordLapse: standard (the clause it violates) is required");
    } else {
        if (lapse.state === "archived") {
            lapse.episodes = [...(lapse.episodes ?? []), { count: lapse.count, closedAt: lapse.archivedAt, closedBy: lapse.archiveRef }];
            lapse.count = 0;
            lapse.firstSeen = date;
            lapse.events = [];
            lapse.state = "watch";
            delete lapse.archivedAt;
            delete lapse.archiveReason;
            delete lapse.archiveRef;
            delete lapse.supersededBy;
        }
        lapse.count += 1;
        lapse.lastSeen = date;
        if (input.title !== undefined) lapse.title = input.title;
        if (input.signature !== undefined) lapse.signature = input.signature;
        if (input.calibration !== undefined) lapse.calibration = input.calibration;
        if (input.standard !== undefined) lapse.standard = input.standard;
        if (typeof lapse.standard !== "string" || lapse.standard === "") throw new Error("recordLapse: standard (the clause it violates) is required");
        lapse.state = weightOf(lapse.count) === "clause" ? "promoted-candidate" : "watch";
    }
    lapse.events.push({ date, ref: input.ref ?? "unspecified", ...(input.note === undefined ? {} : { note: input.note }) });
    if (lapse.events.length > MAX_EVENTS) lapse.events.splice(0, lapse.events.length - MAX_EVENTS);
    return next;
}

/**
 * Record one opportunity (denominator) for a task type: routed sessions only.
 * Old layers without `opportunities` start from an empty table; no history is
 * invented, so an untouched type keeps an unknown denominator.
 */
export function recordOpportunity(layer, input) {
    const type = input?.type;
    if (typeof type !== "string" || type === "") throw new Error("recordOpportunity: type must be a non-empty string");
    const date = input.date ?? dayOf();
    const opportunities = { ...(layer.opportunities ?? {}) };
    const current = opportunities[type];
    if (current === undefined) {
        opportunities[type] = { count: 1, firstSeen: date, lastSeen: date };
    } else {
        opportunities[type] = { ...current, count: current.count + 1, lastSeen: date };
    }
    return { ...layer, opportunities };
}

/**
 * Per-type failures / opportunities / rate over the LIVE set. Archived lapses
 * contribute to neither numerator nor denominator. A missing or zero
 * denominator yields `unknown`, never a share of live events.
 */
export function byTypeStats(layer, summary = summarizeBase(layer)) {
    const opportunities = layer.opportunities ?? {};
    const failures = new Map();
    for (const lapse of summary.live) {
        if (typeof lapse.type !== "string" || lapse.type === "") continue;
        failures.set(lapse.type, (failures.get(lapse.type) ?? 0) + lapse.count);
    }
    const types = new Set([...failures.keys(), ...Object.keys(opportunities)]);
    const byType = {};
    for (const type of [...types].sort()) {
        const count = failures.get(type) ?? 0;
        const entry = Object.prototype.hasOwnProperty.call(opportunities, type) ? opportunities[type] : undefined;
        const denominator = entry !== undefined && Number.isInteger(entry.count) ? entry.count : undefined;
        byType[type] = {
            failures: count,
            opportunities: denominator === undefined ? "unknown" : denominator,
            rate: denominator !== undefined && denominator > 0 ? count / denominator : "unknown",
            ...(entry === undefined ? {} : { firstSeen: entry.firstSeen, lastSeen: entry.lastSeen }),
        };
    }
    return byType;
}

function summarizeBase(layer) {
    const live = layer.lapses.filter((lapse) => lapse.state !== "archived");
    const byWeight = { observation: 0, emphasis: 0, clause: 0 };
    for (const lapse of live) byWeight[weightOf(lapse.count)] += 1;
    const ranked = [...live].sort((a, b) => b.count - a.count);
    return { live, total: live.length, archived: layer.lapses.length - live.length, byWeight, ranked };
}

/** Counts by weight, the most frequent LIVE lapses, and per-type rates; archived ones stay evidence only. */
export function summarize(layer) {
    const base = summarizeBase(layer);
    return { total: base.total, archived: base.archived, byWeight: base.byWeight, ranked: base.ranked, byType: byTypeStats(layer, base) };
}

/** Days between two ISO days; null when either side is missing or malformed. */
function daysBetween(from, to) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return null;
    return Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000);
}

/**
 * Distribution verdict over the LIVE set, so the caller never computes counts.
 * anomalous: one lapse at clause weight, or one shape holding CONCENTRATION_SHARE.
 * emerging: a burst of fresh shapes that already repeat, or any lapse at emphasis weight.
 */
export function distribute(layer, at = dayOf()) {
    const summary = summarize(layer);
    const live = summary.ranked;
    const events = live.reduce((total, lapse) => total + lapse.count, 0);
    const top = live.slice(0, 5).map((lapse) => ({
        id: lapse.id,
        count: lapse.count,
        weight: weightOf(lapse.count),
        share: events === 0 ? 0 : Math.round((lapse.count / events) * 100) / 100,
    }));
    const candidates = live.filter((lapse) => weightOf(lapse.count) === "clause").map((lapse) => lapse.id);
    const fresh = live.filter((lapse) => {
        const age = daysBetween(lapse.firstSeen, at);
        return age !== null && age >= 0 && age <= BURST_DAYS;
    });
    const concentrated = live.length >= 2 && top.length > 0 && top[0].share >= CONCENTRATION_SHARE;
    const recurring = fresh.filter((lapse) => lapse.count >= 2);
    const burst = recurring.length >= BURST_NEW;
    const reasons = [];
    if (candidates.length > 0) reasons.push("clause-candidate: " + candidates.join(", "));
    if (concentrated) reasons.push("concentrated: " + top[0].id + " " + top[0].share);
    if (burst) reasons.push("burst: " + recurring.length + " fresh shapes already repeating within " + BURST_DAYS + "d");
    const emphasis = live.filter((lapse) => weightOf(lapse.count) === "emphasis").map((lapse) => lapse.id);
    if (emphasis.length > 0) reasons.push("emphasis: " + emphasis.join(", "));
    const verdict = candidates.length > 0 || concentrated ? "anomalous" : burst || summary.byWeight.emphasis > 0 ? "emerging" : "normal";
    return {
        total: summary.total,
        archived: summary.archived,
        events,
        byWeight: summary.byWeight,
        byType: summary.byType,
        top,
        candidates,
        fresh: fresh.map((lapse) => lapse.id),
        concentrated,
        burst,
        verdict,
        reasons,
    };
}
