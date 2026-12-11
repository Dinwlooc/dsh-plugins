// memory.test.mjs - attention statistics layer fixtures (bad samples must FAIL).
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
    ATTENTION_REL, MAX_EVENTS, emptyLayer, ensureLayer, loadLayer, parseLayer, recordLapse, saveLayer, summarize, weightOf,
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

console.log(out.join("\n"));
console.log("RESULT attention-memory: " + out.filter((l) => l.startsWith("PASS")).length + "/" + out.length);