// peer.test.mjs - the PTC renderer must resolve from the host's registry package.
// BAD SAMPLE: hosts from 0.2.2-rc.1 on carry NO renderToolsSdk on @deepseek-ai/dsh-tools,
// and later hosts drop @deepseek-ai/dsh-tool-executor-ptc entirely. A resolver that
// stops at either resolves nothing, loadPeers() throws, the lazy import in lib/index.js
// only warns, and the whole disclosure integration silently disappears - the tool face
// stays full and every session pays the full schema.
import "./host-hooks.mjs";

const out = [];
const ok = (n, c, note = "") => out.push((c ? "PASS " : "FAIL ") + n + (note ? " | " + note : ""));

const { loadPeers } = await import("../lib/peer.js");

let peers = null;
let error = null;
try {
    peers = await loadPeers();
} catch (e) {
    error = e;
}
ok("loadPeers resolves from the registry package", peers !== null, error ? String(error.message) : "");
ok("renderToolsSdk is callable", typeof peers?.renderToolsSdk === "function", peers ? typeof peers.renderToolsSdk : "n/a");
ok("defineTool comes from dsh-tools", typeof peers?.defineTool === "function");

// The bad sample this fixture exists for: the old candidate order must NOT satisfy the
// lookup, or this test would pass against the broken plugin too.
let legacyRenderer = "unresolved";
try {
    const tools = await import("@deepseek-ai/dsh-tools");
    legacyRenderer = typeof tools.renderToolsSdk;
} catch {
    legacyRenderer = "unresolved";
}
ok("dsh-tools alone still carries no renderer", legacyRenderer !== "function", "saw " + legacyRenderer);

// A host that exposes no Python renderer must leave the py surface untouched instead of
// replacing it with an empty string.
if (typeof peers?.renderToolsSdkPy !== "function") {
    const { applySdkSection } = await import("../lib/tools/sdk.js");
    const asm = { sections: [{ name: "tools:sdk", text: "class X(TypedDict):\n    pass" }] };
    const same = applySdkSection(asm, []);
    ok("py surface untouched without a py renderer", same.sections[0].text === asm.sections[0].text);
}

console.log(out.join("\n"));
console.log("RESULT peer-fixtures: " + out.filter((l) => l.startsWith("PASS")).length + "/" + out.length);
if (out.some((l) => l.startsWith("FAIL"))) process.exitCode = 1;