// names-only.test.mjs — every deferred entry is listed by NAME ONLY (Owner 2026-12-08):
// descriptions come from tool_describe on demand, never from the frozen catalog text.
import assert from "node:assert/strict";
import { collapseNamesOnly, applyNamesOnly, freezeManifest } from "../lib/tool-search.js";

const manifest = [
  "Deferred tool catalog — header",
  "## ungrouped",
  "- pwsh: Run a PowerShell command (long description).",
  "- plugin_manager: List plugins or bundles in the current profile.",
  "- replace_in_files: Replace every whole-word occurrence.",
  "## collab",
  "- list_agents: List your entire subagent tree.",
  "- send_message: Send a message to an agent.",
].join("\n");

// 1. every entry loses its description, including the tools the old allowlist exempted
const out = collapseNamesOnly(manifest);
for (const name of ["pwsh", "plugin_manager", "replace_in_files", "list_agents", "send_message"]) {
    assert.ok((out + "\n").includes("- " + name + "\n"), name + " is listed by name alone");
}
assert.ok(!out.includes(": Run a PowerShell command"), "no description survives");
assert.ok(out.includes("Deferred tool catalog"), "header untouched");
assert.ok(out.includes("## ungrouped") && out.includes("## collab"), "group headings untouched");

// 2. idempotent
assert.equal(collapseNamesOnly(out), out);

// 3. assembly-level: only the manifest context changes, and nothing is mutated
const asm = { tools: [], sections: [{ name: "x", text: "y" }], contexts: [
  { name: "other", text: "- plugin_manager: keep me" },
  { name: "tool-search:catalog", text: manifest },
] };
const slim = applyNamesOnly(asm);
assert.equal(slim.contexts[0].text, "- plugin_manager: keep me", "foreign context untouched");
assert.ok(slim.contexts[1].text.includes("- plugin_manager\n"), "catalog collapsed");
assert.equal(asm.contexts[1].text, manifest, "input not mutated");

// 4. the freeze stores the SLIM text (collapse runs before the freeze)
const frozen = new Map();
const scope = { session: { id: "s1" } };
freezeManifest(applyNamesOnly(asm), scope, frozen);
const key = [...frozen.keys()][0];
assert.ok(frozen.get(key).text.includes("- plugin_manager\n"), "frozen text is the slim one");
assert.ok(!frozen.get(key).text.includes("List plugins or bundles"), "no prose in the frozen face");

// 5. a description-bearing line for an unknown tool still collapses: the rule is
//    structural, not a curated list, so a newly registered tool is slim by default.
const fresh = ["## ungrouped", "- brand_new_tool: does something nobody curated."].join("\n");
assert.equal(collapseNamesOnly(fresh), ["## ungrouped", "- brand_new_tool"].join("\n"));

console.log("RESULT names-only-fixtures: 5/5");
