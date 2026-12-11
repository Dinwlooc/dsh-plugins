#!/usr/bin/env node
/**
 * attention.mjs - maintain the attention statistics layer of one model at close-out.
 *
 * Usage:
 *   node attention.mjs list   --model-dir <dir>
 *   node attention.mjs check  --model-dir <dir>
 *   node attention.mjs record --model-dir <dir> --id <slug> [--title T] [--signature S]
 *                             [--calibration P] [--standard S] [--ref R] [--note N] [--date YYYY-MM-DD]
 *   node attention.mjs report --model-dir <dir>
 *   node attention.mjs record --model <id> --base <workspace/.dsh> ...
 *
 * Exit codes: 0 ok, 1 validation or usage error. No dependency on the harness.
 */
import { join } from "node:path";
import { modelLibraryPath } from "../lib/library.js";
import { ensureLayer, loadLayer, recordLapse, saveLayer, summarize, weightOf } from "../lib/memory.js";

/** Parse `--key value` pairs; repeated keys keep the last value. */
function parseArgs(argv) {
    const out = { _: [] };
    for (let i = 0; i < argv.length; i += 1) {
        const token = argv[i];
        if (!token.startsWith("--")) { out._.push(token); continue; }
        const key = token.slice(2);
        const value = argv[i + 1] !== undefined && !argv[i + 1].startsWith("--") ? argv[++i] : "true";
        out[key] = value;
    }
    return out;
}

/** Resolve the model library directory from --model-dir or --model/--base. */
function modelDirOf(args) {
    if (typeof args["model-dir"] === "string") return args["model-dir"];
    if (typeof args.model === "string") return modelLibraryPath(args.base ?? join(process.cwd(), ".dsh"), args.model);
    throw new Error("pass --model-dir <dir> or --model <id> [--base <dir>]");
}

const args = parseArgs(process.argv.slice(2));
const op = args._[0] ?? "list";
try {
    const modelDir = modelDirOf(args);
    const model = args.model ?? modelDir.split(/[\\/]/).pop();
    if (op === "list") {
        const { layer } = loadLayer(modelDir, model);
        if (layer.lapses.length === 0) { console.log("(empty attention layer)"); }
        for (const lapse of layer.lapses) {
            console.log([lapse.id, "x" + lapse.count, weightOf(lapse.count), lapse.state, lapse.lastSeen, lapse.title].join("  "));
        }
    } else if (op === "check") {
        const { layer, path } = loadLayer(modelDir, model);
        console.log("ok  " + path + "  lapses=" + layer.lapses.length);
    } else if (op === "report") {
        const { layer } = loadLayer(modelDir, model);
        const summary = summarize(layer);
        console.log(JSON.stringify({ model, total: summary.total, byWeight: summary.byWeight,
            top: summary.ranked.slice(0, 5).map((l) => ({ id: l.id, count: l.count, weight: weightOf(l.count) })) }, null, 2));
    } else if (op === "record") {
        if (typeof args.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(args.id)) throw new Error("--id must be a lowercase slug");
        ensureLayer(modelDir, model);
        const { layer } = loadLayer(modelDir, model);
        const next = recordLapse(layer, {
            id: args.id,
            title: args.title,
            signature: args.signature,
            calibration: args.calibration,
            standard: args.standard,
            date: args.date,
            ref: args.ref,
            note: args.note,
        });
        const path = saveLayer(modelDir, next);
        const lapse = next.lapses.find((entry) => entry.id === args.id);
        console.log("recorded  " + lapse.id + "  count=" + lapse.count + "  weight=" + weightOf(lapse.count) + "  " + path);
    } else {
        throw new Error("unknown op " + op + " (list|check|record|report)");
    }
} catch (error) {
    console.error("attention: " + (error instanceof Error ? error.message : String(error)));
    process.exit(1);
}