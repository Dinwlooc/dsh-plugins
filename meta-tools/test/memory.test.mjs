// memory.test.mjs - attention statistics layer fixtures (bad samples must FAIL).
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
    ATTENTION_REL, MAX_EVENTS, archiveLapse, distribute, emptyLayer, ensureLayer, loadLayer, parseLayer, recordLapse, saveLayer, summarize, weightOf,
} from "../lib/memory.js";

const out = [];
const ok = (name, condition, note = "") => out.push((condition ? "PASS " : "FAIL ") + name + (note ? "  :: " + note : ""));
const rejects = (name, fn) => { try { fn(); ok(name, false, "accepted"); } catch { ok(name, true); } };

ok("empty layer is valid", parseLayer(JSON.stringify(emptyLayer("m"))).lapses.length === 0);
ok("weights split at 1/3/6", weightOf(1) === "observation" && weightOf(2) === "observation" && weightOf(3) === "emphasis" && weightOf(5) === "emphasis" && weightOf(6) === "clause");
rejects("weight rejects zero", () => weightOf(0));

let layer = recordLapse(emptyLayer("m"), { id: "lapse-a", title: "A", signature: "sig", calibration: "模型库 §1", standard: "标准 1.1", date: "2026-01-01", ref: "s1" });
ok("first record counts once", layer.lapses.length === 1 && layer.lapses[0].count === 1 && layer.lapses[0].state === "watch");
layer = recordLapse(layer, { id: "lapse-a", date: "2026-01-02", ref: "s2" });
ok("repeat bumps the same entry", layer.lapses.length === 1 && layer.lapses[0].count === 2 && layer.lapses[0].lastSeen === "2026-01-02");
for (let i = 0; i < 20; i += 1) layer = recordLapse(layer, { id: "lapse-a", date: "2026-01-03", ref: "s" + i });
ok("count is exact while references are capped", layer.lapses[0].count === 22 && layer.lapses[0].events.length === MAX_EVENTS, JSON.stringify({ count: layer.lapses[0].count, events: layer.lapses[0].events.length }));
ok("clause weight marks a candidate", layer.lapses[0].state === "promoted-candidate");
parseLayer(JSON.stringify(layer));
ok("a recorded layer validates", true);

rejects("bad version rejected", () => parseLayer(JSON.stringify({ ...layer, version: 99 })));
rejects("duplicate id rejected", () => parseLayer(JSON.stringify({ ...layer, lapses: [layer.lapses[0], { ...layer.lapses[0] }] })));
rejects("zero count rejected", () => parseLayer(JSON.stringify({ ...layer, lapses: [{ ...layer.lapses[0], count: 0 }] })));
rejects("oversized event list rejected", () => parseLayer(JSON.stringify({ ...layer, lapses: [{ ...layer.lapses[0], events: Array.from({ length: MAX_EVENTS + 1 }, () => ({ date: "x", ref: "y" })) }] })));
rejects("missing calibration rejected", () => parseLayer(JSON.stringify({ ...layer, lapses: [{ ...layer.lapses[0], calibration: "" }] })));
rejects("missing standard basis rejected", () => parseLayer(JSON.stringify({ ...layer, lapses: [{ ...layer.lapses[0], standard: "" }] })));
rejects("record without a standard is refused", () => recordLapse(emptyLayer("m"), { id: "no-basis", title: "X", signature: "s", calibration: "模型库 §1", ref: "r" }));

const dir = await mkdtemp(join(tmpdir(), "attention-"));
try {
    const first = ensureLayer(dir, "m");
    ok("ensureLayer creates the file", first.created === true);
    ok("ensureLayer is idempotent", ensureLayer(dir, "m").created === false);
    ok("layer path is the documented one", first.path === join(dir, ATTENTION_REL));
    saveLayer(dir, layer);
    const loaded = loadLayer(dir, "m");
    ok("round trip keeps counts", loaded.layer.lapses[0].count === 22);
    const summary = summarize(loaded.layer);
    ok("summary ranks by count", summary.ranked[0].id === "lapse-a" && summary.byWeight.clause === 1);
    await writeFile(first.path, "{ broken", "utf8");
    rejects("load of a broken file throws", () => loadLayer(dir, "m"));
} finally {
    await rm(dir, { recursive: true, force: true });
}

// --- archive lifecycle: a lapse whose basis is gone leaves the live set, keeps evidence ---
const seeded = recordLapse(emptyLayer("m"), { id: "old", title: "Old", signature: "s", calibration: "模型库 §1", standard: "S 1.1", date: "2026-12-01", ref: "r0" });
const heavy = recordLapse(seeded, { id: "old", date: "2026-12-02", ref: "r1" });
ok("live lapse starts at watch", heavy.lapses[0].state === "watch");
rejects("archive without a basis reference refused", () => archiveLapse(heavy, { id: "old", reason: "basis-invalidated" }));
rejects("archive with an unknown reason refused", () => archiveLapse(heavy, { id: "old", reason: "smelled-bad", ref: "S006" }));
rejects("archive of an unknown id refused", () => archiveLapse(heavy, { id: "nope", reason: "merged", ref: "x" }));
const retired = archiveLapse(heavy, { id: "old", reason: "basis-invalidated", ref: "S006 行替换不再等量 2026-12-12", date: "2026-12-13" });
ok("archived lapse keeps its count as evidence", retired.lapses[0].count === 2 && retired.lapses[0].state === "archived" && retired.lapses[0].archivedAt === "2026-12-13");
ok("archived lapse leaves the weight distribution", summarize(retired).byWeight.observation === 0 && summarize(retired).total === 0 && summarize(retired).archived === 1);
parseLayer(JSON.stringify(retired));
ok("an archived layer validates", true);
rejects("archived lapse without a date refused", () => parseLayer(JSON.stringify({ ...retired, lapses: [{ ...retired.lapses[0], archivedAt: "" }] })));
rejects("live lapse carrying archive fields refused", () => parseLayer(JSON.stringify({ ...heavy, lapses: [{ ...heavy.lapses[0], archiveReason: "merged" }] })));
rejects("archiving twice refused", () => archiveLapse(retired, { id: "old", reason: "merged", ref: "x" }));

const back = recordLapse(retired, { id: "old", date: "2026-12-13", ref: "r-again" });
ok("recurrence starts a new episode", back.lapses[0].count === 1 && back.lapses[0].state === "watch" && back.lapses[0].archivedAt === undefined);
ok("the closed episode keeps the old count", back.lapses[0].episodes.length === 1 && back.lapses[0].episodes[0].count === 2 && back.lapses[0].episodes[0].closedAt === "2026-12-13");
parseLayer(JSON.stringify(back));
ok("a reopened layer validates", true);

// --- distribution verdict: the caller never counts ---
const fresh = recordLapse(emptyLayer("m"), { id: "a", title: "A", signature: "s", calibration: "c", standard: "S 1.1", date: "2026-12-13", ref: "x" });
ok("one fresh lapse is not yet anomalous", distribute(fresh, "2026-12-13").verdict === "normal");
let burst = emptyLayer("m");
for (const id of ["a", "b", "c"]) {
    burst = recordLapse(burst, { id, title: id, signature: "s", calibration: "c", standard: "S 1.1", date: "2026-12-13", ref: "x" });
    burst = recordLapse(burst, { id, date: "2026-12-13", ref: "y" });
}
const burstVerdict = distribute(burst, "2026-12-13");
ok("three fresh shapes already repeating read as a burst", burstVerdict.burst === true && burstVerdict.verdict === "emerging");
let dump = emptyLayer("m");
for (const id of ["m1", "m2", "m3", "m4"]) dump = recordLapse(dump, { id, title: id, signature: "s", calibration: "c", standard: "S 1.1", date: "2026-12-13", ref: "x" });
ok("a migration dump of single sightings is not a burst", distribute(dump, "2026-12-13").burst === false && distribute(dump, "2026-12-13").verdict === "normal");
let concentrated = emptyLayer("m");
for (let i = 0; i < 4; i += 1) concentrated = recordLapse(concentrated, { id: "loud", title: "L", signature: "s", calibration: "c", standard: "S 1.1", date: "2026-12-01", ref: "x" });
concentrated = recordLapse(concentrated, { id: "quiet", title: "Q", signature: "s", calibration: "c", standard: "S 1.1", date: "2026-12-01", ref: "x" });
const conc = distribute(concentrated, "2026-12-13");
ok("one shape holding 80% is concentrated", conc.concentrated === true && conc.verdict === "anomalous" && conc.top[0].id === "loud");
ok("concentration names itself", conc.reasons.some((reason) => reason.startsWith("concentrated")));
let clause = emptyLayer("m");
for (let i = 0; i < 6; i += 1) clause = recordLapse(clause, { id: "persist", title: "P", signature: "s", calibration: "c", standard: "S 1.1", date: "2026-12-01", ref: "x" });
const clauseVerdict = distribute(clause, "2026-12-13");
ok("six repeats reach clause weight and read anomalous", clauseVerdict.verdict === "anomalous" && clauseVerdict.candidates[0] === "persist");
console.log(out.join("\n"));
console.log("RESULT attention-memory: " + out.filter((l) => l.startsWith("PASS")).length + "/" + out.length);