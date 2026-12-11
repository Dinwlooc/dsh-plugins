// describe-augment.test.mjs - tool_describe must recover a call skeleton for
// declarations the registry left as `unknown;`, and MUST NOT touch typed ones
// or descriptions that state no shape (the bad samples below have to go red).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { augmentDescribed, deriveFromDescription } from "../lib/tools/describe-augment.js";

const MCP_DESCRIPTION = "Session listing. Resource form: ``godot://sessions`` - prefer for resource-aware clients. Ops: \u2022 list() List every connected Godot editor with metadata. Canonical call shape: ``{\"op\": \"<verb>\", \"params\": {...}}``. Flat op parameters are accepted as a compatibility alias.";
const UNKNOWN_DECLARATION = "  /** Session listing. */\n  \"mcp__godot-ai__session_manage\": unknown;";
const TYPED_DECLARATION = "  /** Read the scene tree. */\n  \"scene_get_hierarchy\": {\n    /** Depth. */\n    depth?: number;\n  };";

export function verify() {
    const lines = [];
    const ok = (name, condition, note = "") => lines.push((condition ? "PASS " : "FAIL ") + name + (note ? " | " + note : ""));

    const derived = deriveFromDescription(MCP_DESCRIPTION);
    ok("derives canonicalCall", derived?.canonicalCall === "{\"op\": \"<verb>\", \"params\": {...}}", String(derived?.canonicalCall));
    ok("derives ops list", JSON.stringify(derived?.ops) === JSON.stringify(["list"]), JSON.stringify(derived?.ops));
    ok("derives resourceForm", derived?.resourceForm === "godot://sessions", String(derived?.resourceForm));
    ok("marks provenance", derived?.source === "description");

    const augmented = augmentDescribed({ name: "session_manage", description: MCP_DESCRIPTION, declaration: UNKNOWN_DECLARATION });
    ok("unknown body gains derived", augmented.derived !== undefined);
    ok("keeps original fields", augmented.name === "session_manage" && augmented.declaration === UNKNOWN_DECLARATION && augmented.description === MCP_DESCRIPTION);

    const typed = { name: "scene_get_hierarchy", description: MCP_DESCRIPTION, declaration: TYPED_DECLARATION };
    ok("typed body untouched (bad sample)", augmentDescribed(typed) === typed);

    const shapeless = { name: "editor_screenshot", description: "Capture the editor viewport.", declaration: UNKNOWN_DECLARATION };
    ok("shapeless description untouched (bad sample)", augmentDescribed(shapeless) === shapeless);
    ok("shapeless yields no derived", deriveFromDescription("Capture the editor viewport.") === undefined);
    ok("non-object passthrough", augmentDescribed(undefined) === undefined);

    const noisy = "Use e.g. this. Ops: \u2022 build_layout(root) and \u2022 set_text(value). Also res://path and 3.5.";
    ok("ops stop at real bullets", JSON.stringify(deriveFromDescription(noisy)?.ops) === JSON.stringify(["build_layout", "set_text"]), JSON.stringify(deriveFromDescription(noisy)?.ops));

    const enginePath = fileURLToPath(new URL("../lib/tools/engine.js", import.meta.url));
    const engine = readFileSync(enginePath, "utf8");
    ok("engine imports the augment", /import \{ augmentDescribed \} from "\.\/describe-augment\.js";/.test(engine));
    ok("engine routes describe through it", /return augmentDescribed\(\{ name: entry\.name, description: entry\.description, declaration: entry\.declaration \}\);/.test(engine));

    const passed = lines.every((line) => line.startsWith("PASS"));
    return { passed, lines };
}

if (process.argv[1]?.endsWith("describe-augment.test.mjs")) {
    const result = verify();
    for (const line of result.lines)
        console.log(line);
    process.exitCode = result.passed ? 0 : 1;
}
