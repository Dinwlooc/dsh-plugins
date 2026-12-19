// attention-tool.test.mjs - the meta_attention tool face (a bad sample must FAIL).
// Guards the seam the pure-layer fixtures cannot see: a module-level import that
// goes missing still parses, and execute() then answers USAGE "X is not defined".
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMetaAttentionTool } from "../lib/attention.js";
import { normalizeConfig } from "../lib/library.js";

const out = [];
const ok = (name, condition, note = "") => out.push((condition ? "PASS " : "FAIL ") + name + (note ? "  :: " + note : ""));

const workspace = await mkdtemp(join(tmpdir(), "attention-tool-"));
try {
    const ctx = { sessionProjections: { stateOf: () => ({ model: "probe-model" }) } };
    const exec = { agent: { session: { id: "s1" } } };
    const tool = createMetaAttentionTool(ctx, normalizeConfig({ root: workspace }));

    const empty = await tool.execute({ action: "list" }, exec);
    ok("list resolves the model library and reports an empty layer", empty.code === "OK" && empty.live === 0 && empty.archived === 0, empty.code === "OK" ? "" : empty.hint);

    const noBasis = await tool.execute({ action: "record", id: "probe-lapse" }, exec);
    ok("record without a clause is refused", noBasis.code === "USAGE");

    const first = await tool.execute({ action: "record", id: "probe-lapse", title: "Probe", signature: "sig", calibration: "模型库 · 杂务 1.1", standard: "标准 1.1", ref: "s1" }, exec);
    ok("record stores the lapse and answers the verdict", first.code === "OK" && first.lapse.count === 1 && first.verdict === "normal", first.code === "OK" ? "" : first.hint);

    for (let i = 0; i < 5; i += 1) await tool.execute({ action: "record", id: "probe-lapse", ref: "s" + i }, exec);
    const heavy = await tool.execute({ action: "show", id: "probe-lapse" }, exec);
    ok("six sightings reach clause weight", heavy.lapse.count === 6 && heavy.lapse.state === "promoted-candidate");

    const noRef = await tool.execute({ action: "archive", id: "probe-lapse", reason: "merged" }, exec);
    ok("archive without a basis reference is refused", noRef.code === "USAGE");

    const retired = await tool.execute({ action: "archive", id: "probe-lapse", reason: "basis-invalidated", ref: "S006 行替换不再等量 2026-12-12" }, exec);
    ok("archive returns the retired record and the new verdict", retired.code === "OK" && retired.record.state === "archived" && retired.archived === 1, retired.code === "OK" ? "" : retired.hint);
    ok("the live distribution drops the archived count", retired.total === 0 && retired.events === 0);

    const live = await tool.execute({ action: "list", scope: "live" }, exec);
    const gone = await tool.execute({ action: "list", scope: "archived" }, exec);
    ok("list separates live from archived", live.live === 0 && gone.archived === 1 && gone.lapses[0].id === "probe-lapse");

    const again = await tool.execute({ action: "record", id: "probe-lapse", ref: "s9" }, exec);
    ok("a repeat after archiving reopens as a new episode", again.reopened === true && again.lapse.count === 1);

    const missing = await tool.execute({ action: "show", id: "nope" }, exec);
    ok("show of an unknown id is NOT_FOUND", missing.code === "NOT_FOUND");

    const report = await tool.execute({ action: "report" }, exec);
    ok("report answers without the caller counting", report.code === "OK" && typeof report.verdict === "string" && Array.isArray(report.reasons));
    const typed = await tool.execute({ action: "record", id: "typed-lapse", title: "Typed", signature: "s", calibration: "c", standard: "S 1.1", type: "plugin", ref: "t1" }, exec);
    ok("record exposes byType with unknown denominator", typed.code === "OK" && typed.byType.plugin.failures === 1 && typed.byType.plugin.opportunities === "unknown" && typed.byType.plugin.rate === "unknown", JSON.stringify(typed.byType));
    const listed = await tool.execute({ action: "list" }, exec);
    ok("list carries byType rates", listed.byType && listed.byType.plugin.rate === "unknown");
    const listedText = tool.output.render({ action: "list" }, listed)[0].text;
    ok("list rendering shows failures/opportunities/rate", listedText.includes("byType: plugin 1/unknown/unknown"), listedText);
} finally {
    await rm(workspace, { recursive: true, force: true });
}

console.log(out.join("\n"));
console.log("RESULT attention-tool: " + out.filter((line) => line.startsWith("PASS")).length + "/" + out.length);
