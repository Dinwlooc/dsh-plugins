// sdk-trim.test.mjs - the `ptc` declaration trimmer (bad sample must FAIL).
// The sample below is byte-shaped like `renderToolsSdk` output from the host:
// two generated interfaces whose top-level members are two-space indented.
import { trimSdkDeclarations } from "../lib/tools/sdk-trim.js";

const out = [];
const ok = (n, c, note = "") => out.push((c ? "PASS " : "FAIL ") + n + (note ? " | " + note : ""));

const SAMPLE = [
  "## Writing code for run_code",
  "",
  "```ts",
  "type JsonValue = null | boolean",
  "",
  "interface ToolArgsMap {",
  "  /** Does a demo thing. */",
  "  demo_tool: {",
  "    count: number;",
  "  } & Record<string, JsonValue>;",
  "  /** Another one. */",
  "  keep_me: Record<string, JsonValue>;",
  "  /** Third. */",
  "  drop_me: {",
  "    items: string[];",
  "  } & Record<string, JsonValue>;",
  "}",
  "",
  "interface ToolOutputMap {",
  "  demo_tool: JsonValue;",
  "  keep_me: JsonValue;",
  "  drop_me: JsonValue;",
  "}",
  "```",
].join("\n");

// 1. keeps only the named member, in both interfaces, and drops doc comments with it
{
  const r = trimSdkDeclarations(SAMPLE, new Set(["keep_me"]));
  ok("trimmer returns a result", r !== undefined);
  ok("keep_me survives", r !== undefined && /^ {2}keep_me:/m.test(r.text), r && String(r.kept));
  ok("demo_tool is gone", r !== undefined && !r.text.includes("demo_tool"), r && String(r.removed));
  ok("drop_me is gone", r !== undefined && !r.text.includes("drop_me"));
  ok("its doc comments go too", r !== undefined && !r.text.includes("Does a demo thing."));
  ok("four members removed (2 args + 2 outputs)", r !== undefined && r.removed === 4, r && String(r.removed));
  ok("both interfaces still open and close", r !== undefined && (r.text.match(/interface Tool\w+Map \{/g) || []).length === 2);
}

// 2. keeping everything is a no-op removal count (caller keeps the original)
{
  const r = trimSdkDeclarations(SAMPLE, new Set(["demo_tool", "keep_me", "drop_me"]));
  ok("nothing removed when all are kept", r !== undefined && r.removed === 0, r && String(r.removed));
}

// 3. BAD SAMPLE: text that is not a generated block must be refused, never half-rewritten
{
  ok("empty text is refused", trimSdkDeclarations("", new Set(["a"])) === undefined);
  ok("unrelated prose is refused", trimSdkDeclarations("hello world", new Set(["a"])) === undefined);
  const onlyArgs = "interface ToolArgsMap {\n  a: JsonValue;\n}";
  ok("a lone interface is refused", trimSdkDeclarations(onlyArgs, new Set(["a"])) === undefined);
}

// 4. nested object members keep their braces balanced while their siblings go
{
  const r = trimSdkDeclarations(SAMPLE, new Set(["demo_tool"]));
  ok("nested braces survive intact", r !== undefined && r.text.includes("count: number;"));
  ok("sibling members still removed", r !== undefined && !r.text.includes("keep_me"));
}

// 4b. optional properties, quoted names, and multi-line JSDoc are recognized
{
  const { parseSdkDeclarations } = await import("../lib/tools/sdk-trim.js");
  const EDGE = [
    "interface ToolArgsMap {",
    "  /**",
    "   * Multi-line summary.",
    "   */",
    "  plain?: JsonValue;",
    "  \"mcp__srv__click-x\"?: { id: string };",
    "  drop_me: JsonValue;",
    "}",
    "interface ToolOutputMap {",
    "  plain?: JsonValue;",
    "  \"mcp__srv__click-x\"?: JsonValue;",
    "  drop_me: JsonValue;",
    "}",
  ].join("\n");
  const r = trimSdkDeclarations(EDGE, new Set(["plain", "mcp__srv__click-x"]));
  ok("optional and quoted members are trimmed", r !== undefined && r.text.includes("plain?:") && r.text.includes("\"mcp__srv__click-x\"?:") && !r.text.includes("drop_me"), r && r.text);
  const rows = parseSdkDeclarations(EDGE);
  ok("multiline doc becomes a one-line description", rows !== undefined && rows.length === 3 && rows[0].description === "Multi-line summary.", rows && JSON.stringify(rows.map((x) => x.description)));
  ok("quoted member name keeps its declaration", rows !== undefined && rows[1].name === "mcp__srv__click-x" && rows[1].declaration.includes("id: string"));
}
// 5. the parser behind the `ptc` catalog: name, one-line description, raw block
{
  const { parseSdkDeclarations } = await import("../lib/tools/sdk-trim.js");
  const rows = parseSdkDeclarations(SAMPLE);
  ok("parser returns one row per member", rows !== undefined && rows.length === 3, rows && String(rows.length));
  ok("row carries the name", rows !== undefined && rows[0].name === "demo_tool");
  ok("row carries the doc comment as description", rows !== undefined && /Does a demo thing/.test(rows[0].description), rows && rows[0].description);
  ok("row keeps the raw declaration block", rows !== undefined && /count: number/.test(rows[0].declaration));
  ok("parser refuses unrelated text", parseSdkDeclarations("hello") === undefined);
  ok("parser refuses empty text", parseSdkDeclarations("") === undefined);
}
console.log(out.join("\n"));
console.log("RESULT sdk-trim-fixtures: " + out.filter((l) => l.startsWith("PASS")).length + "/" + out.length);
if (out.some((l) => l.startsWith("FAIL"))) process.exitCode = 1;
