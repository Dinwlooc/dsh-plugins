// dsh-meta-tools / seat-presets fixture: no install, no network, no host services.
// Run: node test/seat-presets.mjs
import {
    SEAT_PRESET_PREFIX, TOOL_ROWS, buildSeatPresets, registerSeatPresets, rowsForTools, seatPresetId,
} from "../lib/seat-presets.js";

const results = [];
function check(name, ok, detail = "") {
    results.push({ name, ok });
    console.log((ok ? "PASS  " : "FAIL  ") + name + (detail ? "  :: " + detail : ""));
}

// 1) tool name -> row mapping, deduplicated, in declaration order
{
    const { rows, unmapped } = rowsForTools(["read", "write", "grep", "glob", "pwsh"]);
    const ids = rows.map((r) => r.id);
    check("rows deduplicate by row id", JSON.stringify(ids) === '["tool-fs","tool-fs-search","tool-pwsh"]', ids.join(","));
    check("no unmapped names for known tools", unmapped.length === 0, unmapped.join(","));

    const host = rowsForTools(["read", "godot-files", "meta_route", "godot_check"]);
    check("host-level tools are reported, not invented",
        JSON.stringify(host.unmapped.sort()) === '["godot-files","godot_check","meta_route"]', host.unmapped.join(","));
    check("a host-level name never becomes a row", host.rows.length === 1 && host.rows[0].id === "tool-fs");

    // One row stands behind read/write/edit/read_image: mounting it for \"read\"
    // must not hand a read-only seat the write tools.
    const readOnly = rowsForTools(["read", "grep"]);
    const fsRow = readOnly.rows.find((r) => r.id === "tool-fs");
    check("a read-only seat cannot write through the fs row",
        JSON.stringify(fsRow.config) === '{"read":true,"write":false,"edit":false,"applyPatch":false,"readImage":false}',
        JSON.stringify(fsRow.config));

    const writer = rowsForTools(["read", "write", "edit"]);
    const writerRow = writer.rows.find((r) => r.id === "tool-fs");
    check("a writing seat keeps write/edit/apply_patch",
        writerRow.config.write === true && writerRow.config.edit === true && writerRow.config.applyPatch === true,
        JSON.stringify(writerRow.config));
    check("read_image follows its own name, not edit",
        writerRow.config.readImage === false, JSON.stringify(writerRow.config));
}

// 2) one preset per seat that declares tools; seats without tools are skipped
{
    const seats = [
        { id: "worker", provider: "p", model: "m", description: "整片开发", tools: ["read", "write", "edit", "grep", "glob", "pwsh", "job_output"] },
        { id: "reviewer", provider: "p", model: "m", description: "审查", tools: [] },
        { id: "aesthetic", provider: "p", model: "m", description: "美术" },
    ];
    const { definitions, skipped } = buildSeatPresets(seats);
    check("only seats with tools get a preset", definitions.length === 1 && definitions[0].id === "seat-worker", definitions.map((d) => d.id).join(","));
    check("skipped seats explain themselves", skipped.length === 2 && skipped.every((s) => typeof s.reason === "string"));
    const ids = definitions[0].plugins.map((p) => p.id);
    check("base rows precede tool rows",
        JSON.stringify(ids.slice(0, 4)) === '["persona","agent-instructions","time-context","compaction"]', ids.join(","));
    check("worker row set is the declared face plus the root registry",
        JSON.stringify(ids.slice(4)) === '["tool-fs","tool-fs-search","tool-pwsh","tool-jobs","tool-registry-ptc"]', ids.slice(4).join(","));
    check("every seat preset mounts the PTC root registry", ids.includes("tool-registry-ptc"), ids.join(","));
    check("no delegation / web row leaks in",
        !ids.includes("workflow-ptc") && !ids.includes("tool-subagent") && !ids.includes("tool-web"), ids.join(","));
    check("preset order is stable and ordered", definitions[0].order >= 40, String(definitions[0].order));
    check("a preset never states a model", definitions[0].model === undefined, JSON.stringify(definitions[0].model));
    check("no readable body leaves the generic persona",
        definitions[0].seatBodyMounted === false && definitions[0].plugins[0].config.prefix.includes("delegated seat agent"));
}

// 2b) the seat body is mounted as the persona prefix; a missing body degrades
{
    const seats = [{ id: "consultant", provider: "p", model: "m", tools: ["read", "grep"] }];
    const body = "# Consultant\n\nGive a plan, never write files.";
    const { definitions } = buildSeatPresets(seats, { readBody: () => "\uFEFF" + body + "\n\n" });
    const persona = definitions[0].plugins.find((row) => row.id === "persona");
    check("seat body rides on the persona row",
        persona.config.prefix.includes(body) && definitions[0].seatBodyMounted === true, persona.config.prefix.slice(0, 80));
    check("body is BOM- and blank-trimmed", persona.config.prefix.endsWith(body), JSON.stringify(persona.config.prefix.slice(-24)));
    check("the generic preamble still precedes the body",
        persona.config.prefix.startsWith("You are a delegated seat agent"), persona.config.prefix.slice(0, 40));

    const { definitions: bare } = buildSeatPresets(seats);
    const barePersona = bare[0].plugins.find((row) => row.id === "persona");
    check("no readable body degrades to the preamble",
        bare[0].seatBodyMounted === false && !barePersona.config.prefix.includes("# Consultant"), barePersona.config.prefix);

    const { definitions: fromDisk } = buildSeatPresets(seats, { libRoot: "no-such-lib-root" });
    check("an unreadable libRoot degrades instead of throwing", fromDisk[0].seatBodyMounted === false);

// 2c) dispatch placeholders must not reach the persona (the host renders it as a
// prompt-variable template and rejects uppercase/underscore names outright).
{
    const seats = [{ id: "aesthetic", provider: "p", model: "m", tools: ["read"] }];
    const body = "# 审美\n- 主体：{{SUBJECT}}\n- 图：{{IMAGES}}\n{{SETTING_LINE}}";
    const { definitions } = buildSeatPresets(seats, { readBody: () => body });
    const persona = definitions[0].plugins.find((row) => row.id === "persona");
    check("persona carries no prompt-variable placeholder", !/\{\{/.test(persona.config.prefix), persona.config.prefix.slice(-60));
    check("placeholders stay readable, bracketed", persona.config.prefix.includes("[[SUBJECT]]") && persona.config.prefix.includes("[[IMAGES]]"));
}
}

// 3) a seat whose tools map to nothing is skipped rather than mounted empty
{
    const { definitions, skipped } = buildSeatPresets([{ id: "odd", provider: "p", model: "m", tools: ["godot-files"] }]);
    check("unmappable-only seat is skipped", definitions.length === 0 && skipped[0].reason.includes("no row maps"), JSON.stringify(skipped));
}

// 4) registration goes through agentPresets and survives a missing service
{
    const seats = [{ id: "worker", provider: "p", model: "m", tools: ["read", "pwsh"] }];
    const seen = [];
    let disposed = 0;
    const registry = { register: async (def) => { seen.push(def); return async () => { disposed += 1; }; } };
    const ctx = {
        logger: { warn() {} },
        get: (name) => (name === "agentPresets" ? registry : undefined),
    };
    const out = await registerSeatPresets(ctx, seats);
    check("definition reaches the registry", seen.length === 1 && seen[0].id === "seat-worker", seen.map((d) => d.id).join(","));
    check("payload carries exactly the host definition fields",
        JSON.stringify(Object.keys(seen[0])) === '["id","name","description","order","plugins"]', Object.keys(seen[0]).join(","));
    check("payload carries no model route", seen[0].model === undefined, JSON.stringify(seen[0].model));
    check("registered ids reported", JSON.stringify(out.registered) === '["seat-worker"]');

    const bare = { logger: { warn() {} }, get: () => undefined };
    const missing = await registerSeatPresets(bare, seats);
    check("host without agentPresets keeps the feature list, no throw",
        JSON.stringify(missing.registered) === '["seat-worker"]' && missing.failed.length === 0);

    // Same id twice in one process: the registry is called once (DSH throws on a
    // duplicate id), the report still lists the seat so a UI can show it.
    const again = await registerSeatPresets(ctx, seats);
    check("registration is idempotent per preset id", seen.length === 1, String(seen.length));
    check("an unchanged definition is reported, not re-registered",
        JSON.stringify(again.unchanged) === '["seat-worker"]', JSON.stringify(again.unchanged));

    // A changed seat (its tool list moved) must replace the definition through the
    // disposer the registry handed out for the previous one.
    await registerSeatPresets(ctx, [{ id: "worker", provider: "p", model: "m", tools: ["read", "pwsh", "grep"] }]);
    check("a changed seat replaces its previous definition",
        disposed === 1 && seen.length === 2, "disposed=" + disposed + " calls=" + seen.length);

    const failing = {
        logger: { warn() {} },
        get: () => ({ register: async () => { throw new Error("activation rejected"); } }),
    };
    const bad = await registerSeatPresets(failing, [{ id: "ghost", provider: "p", model: "m", tools: ["read"] }]);
    check("a registry failure is reported, never thrown",
        bad.failed.some((f) => f.reason.includes("activation rejected")), JSON.stringify(bad.failed));
}

// 5) the exported surface stays usable by other halfs
check("preset id is prefixed", seatPresetId("worker") === SEAT_PRESET_PREFIX + "worker");
check("pwsh maps to its own row", TOOL_ROWS.pwsh.id === "tool-pwsh");

const failed = results.filter((r) => !r.ok);
console.log(`\nRESULT seat-presets: pass=${results.length - failed.length} fail=${failed.length}`);
process.exit(failed.length ? 1 : 0);
