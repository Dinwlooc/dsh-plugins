import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { gdOutlineEntries, buildGdOutlineStub, fingerprint, splitLines } from "../lib/gd-outline.js";
const body = [];
for (let i = 0; i < 40; i += 1) {
  body.push("## 成员 " + i + " 的文档");
  body.push("func f" + i + "(x: int) -> void:");
  body.push("\tvar local" + i + " := x");
  body.push("\tprint(local" + i + ")");
  body.push("");
}
const text = body.join("\n") + "\n";
const lines = splitLines(text);
const entries = gdOutlineEntries(lines);
const stub = buildGdOutlineStub({ total: lines.length, sha: fingerprint(text), entries });
const fullText = body.map((l, i) => (i + 1) + ": " + l).join("\n");
console.log(JSON.stringify({ lines: lines.length, entries: entries.length, stub: stub.length, full: fullText.length, ratio: (stub.length / fullText.length).toFixed(2) }));
console.log(stub.split("\n").slice(0, 4).join("\n"));
