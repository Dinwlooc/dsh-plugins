import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listSeats, readSeat } from "../lib/seats.js";

const root = join(process.cwd(), "test", ".tmp-seat-" + process.pid);
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
mkdirSync(join(root, "meta", "seats", "high"), { recursive: true });
writeFileSync(join(root, "meta", "seats", "high", "seat.json"), JSON.stringify({ id: "high", description: "H", provider: "p", model: "m", reasoning_effort: "high" }));
writeFileSync(join(root, "meta", "seats", "high", "SEAT.md"), "# H\nbody\n");

mkdirSync(join(root, "meta", "seats", "aesthetic"), { recursive: true });
writeFileSync(join(root, "meta", "seats", "aesthetic", "seat.json"), JSON.stringify({ description: "A", provider: "q", model: "m2", template: "SEAT.md" }));
// missing body -> present false
mkdirSync(join(root, "meta", "seats", "broken"), { recursive: true });
writeFileSync(join(root, "meta", "seats", "broken", "seat.json"), JSON.stringify({ provider: "", model: "m" }));
// invalid id folder
mkdirSync(join(root, "meta", "seats", "Bad Id"), { recursive: true });

const seats = listSeats(root);
assert.deepEqual(seats.map((s) => s.id), ["aesthetic", "high"]);
assert.equal(seats[0].present, false);
assert.equal(seats[1].present, true);
assert.equal(seats[1].reasoning_effort, "high");
assert.equal(readSeat(root, "high").text.trim(), "# H\nbody");
assert.equal(readSeat(root, "aesthetic"), null);
assert.equal(readSeat(root, "Bad Id"), null);

// OWLE fields: role is enum-validated, tools is a filtered whitelist array,
// think is boolean-only; invalid values read as "not provided".
mkdirSync(join(root, "meta", "seats", "worker"), { recursive: true });
writeFileSync(join(root, "meta", "seats", "worker", "seat.json"), JSON.stringify({ provider: "p", model: "m", role: "worker", tools: ["read", "write", "pwsh", "Bad TOOL"], think: false }));
writeFileSync(join(root, "meta", "seats", "worker", "SEAT.md"), "# W\nbody\n");
mkdirSync(join(root, "meta", "seats", "bogus"), { recursive: true });
writeFileSync(join(root, "meta", "seats", "bogus", "seat.json"), JSON.stringify({ provider: "p", model: "m", role: "bogus" }));
writeFileSync(join(root, "meta", "seats", "bogus", "SEAT.md"), "# B\nbody\n");
mkdirSync(join(root, "meta", "seats", "strtools"), { recursive: true });
writeFileSync(join(root, "meta", "seats", "strtools", "seat.json"), JSON.stringify({ provider: "p", model: "m", tools: "read, write" }));
writeFileSync(join(root, "meta", "seats", "strtools", "SEAT.md"), "# S\nbody\n");

const owle = listSeats(root);
assert.deepEqual(owle.map((s) => s.id), ["aesthetic", "bogus", "high", "strtools", "worker"]);
const worker = owle.find((s) => s.id === "worker");
assert.equal(worker.role, "worker");
assert.deepEqual(worker.tools, ["read", "write", "pwsh"]);
assert.equal(worker.think, false);
const bogus = owle.find((s) => s.id === "bogus");
assert.equal(Object.prototype.hasOwnProperty.call(bogus, "role"), false);
const strtools = owle.find((s) => s.id === "strtools");
assert.equal(Object.prototype.hasOwnProperty.call(strtools, "tools"), false);
console.log("PASS seat registry");
rmSync(root, { recursive: true, force: true });
