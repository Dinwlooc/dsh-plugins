#!/usr/bin/env node
/**
 * attention.mjs - maintain the attention statistics layer of one model at close-out.
 *
 * Usage:
 *   node attention.mjs list    --model-dir <dir> [--scope live|archived|all]
 *   node attention.mjs show    --model-dir <dir> --id <slug>
 *   node attention.mjs check   --model-dir <dir>
 *   node attention.mjs record  --model-dir <dir> --id <slug> [--title T] [--signature S]
 *                              [--calibration P] [--standard S] [--type T] [--ref R] [--note N] [--date YYYY-MM-DD]
 *   node attention.mjs archive --model-dir <dir> --id <slug> --reason <reason> --ref <basis>
 *                              [--superseded-by <slug>] [--date YYYY-MM-DD]
 *   node attention.mjs report  --model-dir <dir>
 *   node attention.mjs record  --model <id> --base <workspace/.dsh> ...
 *
 * archive reasons: basis-invalidated | merged | misclassified | scope-retired
 * Exit codes: 0 ok, 1 validation or usage error. No dependency on the harness.
 * The tool face meta_attention calls the same functions; this CLI serves a host
 * without the tool.
 */
import { join } from "node:path";
import { modelLibraryPath } from "../lib/library.js";
import {
    archiveLapse, distribute, ensureLayer, loadLayer, recordLapse, saveLayer, summarize, weightOf,
} from "../lib/memory.js";

/** Parse --key value pairs; repeated keys keep the last value. */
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
        const scope = args.scope ?? "live";
        const summary = summarize(layer);
        const rows = layer.lapses.filter((lapse) => scope === "all" || (scope === "archived" ? lapse.state === "archived" : lapse.state !== "archived"));
        console.log("live=" + summary.total + " archived=" + summary.archived + " scope=" + scope);
        for (const [type, row] of Object.entries(summary.byType)) {
            console.log("type  " + type + "  failures=" + row.failures + "  opportunities=" + row.opportunities + "  rate=" + row.rate);
        }
        if (rows.length === 0) console.log("(empty scope)");
        for (const lapse of rows) {
            console.log([lapse.id, "x" + lapse.count, lapse.state === "archived" ? "archived" : weightOf(lapse.count), lapse.state, lapse.lastSeen, lapse.archiveReason ?? lapse.title].join("  "));
        }
    } else if (op === "show") {
        const { layer } = loadLayer(modelDir, model);
        const lapse = layer.lapses.find((entry) => entry.id === args.id);
        if (lapse === undefined) throw new Error("no lapse " + args.id);
        console.log(JSON.stringify(lapse, null, 2));
    } else if (op === "check") {
        const { layer, path } = loadLayer(modelDir, model);
        const summary = summarize(layer);
        console.log("ok  " + path + "  lapses=" + layer.lapses.length + "  live=" + summary.total + "  archived=" + summary.archived);
    } else if (op === "report") {
        const { layer } = loadLayer(modelDir, model);
        console.log(JSON.stringify({ model, ...distribute(layer, args.date) }, null, 2));
    } else if (op === "record") {
        if (typeof args.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(args.id)) throw new Error("--id must be a lowercase slug");
        ensureLayer(modelDir, model);
        const { layer } = loadLayer(modelDir, model);
        const before = layer.lapses.find((entry) => entry.id === args.id);
        const next = recordLapse(layer, {
            id: args.id, title: args.title, signature: args.signature, calibration: args.calibration,
            standard: args.standard, type: args.type, date: args.date, ref: args.ref, note: args.note,
        });
        const path = saveLayer(modelDir, next);
        const lapse = next.lapses.find((entry) => entry.id === args.id);
        const verdict = distribute(next, args.date);
        console.log("recorded  " + lapse.id + "  count=" + lapse.count + "  weight=" + weightOf(lapse.count) + (before?.state === "archived" ? "  (reopened episode)" : "") + "  " + path);
        console.log("verdict  " + verdict.verdict + (verdict.reasons.length === 0 ? "" : "  " + verdict.reasons.join("; ")));
    } else if (op === "archive") {
        const { layer } = loadLayer(modelDir, model);
        const next = archiveLapse(layer, { id: args.id, reason: args.reason, ref: args.ref, supersededBy: args["superseded-by"] ?? args.supersededBy, date: args.date });
        const path = saveLayer(modelDir, next);
        const lapse = next.lapses.find((entry) => entry.id === args.id);
        const verdict = distribute(next, args.date);
        console.log("archived  " + lapse.id + "  count=" + lapse.count + "  reason=" + lapse.archiveReason + "  " + path);
        console.log("verdict  " + verdict.verdict + "  live=" + verdict.total + " archived=" + verdict.archived + (verdict.reasons.length === 0 ? "" : "  " + verdict.reasons.join("; ")));
    } else {
        throw new Error("unknown op " + op + " (list|show|check|record|archive|report)");
    }
} catch (error) {
    console.error("attention: " + (error instanceof Error ? error.message : String(error)));
    process.exit(1);
}
