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
// 6. DSH 0.4.x format: one `Available \`run_code\` tool \`<name>\`:` block per tool.
{
  const { trimSdkDeclarations, parseSdkDeclarations } = await import("../lib/tools/sdk-trim.js");
  const NEW_SAMPLE = [
    "program instructions",
    "",
    "```ts",
    "type JsonValue = null | boolean | number | string;",
    "```",
    "",
    "Available `run_code` tool `keep_me`:",
    "",
    "Keeps this one.",
    "",
    "```ts",
    "tools.keep_me: (args: { n: number }) => Promise<string>",
    "```",
    "",
    "Available `run_code` tool `demo_tool`:",
    "",
    "Does a demo thing.",
    "",
    "```ts",
    "tools.demo_tool: (args: { count: number }) => Promise<JsonValue>",
    "```",
    "",
    "Available `run_code` tool `drop_me`:",
    "",
    "```ts",
    "tools.drop_me: (args: {}) => Promise<void>",
    "```",
  ].join("\n");
  const r = trimSdkDeclarations(NEW_SAMPLE, new Set(["keep_me"]));
  ok("0.4 trimmer returns a result", r !== undefined);
  ok("0.4 keeps the preamble", r !== undefined && r.text.includes("program instructions") && r.text.includes("type JsonValue"));
  ok("0.4 keep_me survives with its signature", r !== undefined && r.text.includes("Available `run_code` tool `keep_me`:") && r.text.includes("tools.keep_me:"));
  ok("0.4 deferred tools are gone", r !== undefined && !r.text.includes("demo_tool") && !r.text.includes("drop_me") && !r.text.includes("Does a demo thing."));
  ok("0.4 removed count counts blocks", r !== undefined && r.removed === 2, r && String(r.removed));
  const all = trimSdkDeclarations(NEW_SAMPLE, new Set(["keep_me", "demo_tool", "drop_me"]));
  ok("0.4 keeping all is unchanged", all !== undefined && all.removed === 0 && all.text === NEW_SAMPLE);
  const rows = parseSdkDeclarations(NEW_SAMPLE);
  ok("0.4 parser returns one row per heading", rows !== undefined && rows.length === 3 && rows.map((x) => x.name).join(",") === "keep_me,demo_tool,drop_me", rows && JSON.stringify(rows.map((x) => x.name)));
  ok("0.4 row carries description", rows !== undefined && rows[1].description === "Does a demo thing.", rows && rows[1].description);
  ok("0.4 row carries raw block", rows !== undefined && rows[1].declaration.includes("tools.demo_tool:") && rows[1].declaration.includes("count: number"));
  ok("0.4 parser refuses prose without headings", parseSdkDeclarations("hello world") === undefined);
}
console.log(out.join("\n"));
console.log("RESULT sdk-trim-fixtures: " + out.filter((l) => l.startsWith("PASS")).length + "/" + out.length);
if (out.some((l) => l.startsWith("FAIL"))) process.exitCode = 1;
