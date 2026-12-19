// dsh-meta-tools/lib/attention.js — 统忆层工具：查阅、登记、归档与分布判定。
// 用法：ctx.tools.register(createMetaAttentionTool(ctx, cfg))，由 lib/index.js 注册。
// 返回 { code, ... }；失败只回 { code, hint }，不抛过 execute。
// 规则见〈S017 注意力统计记忆层〉；本文件只放工具面与参数整形，判据在 lib/memory.js。
import { join, relative } from "node:path";
import { libRoot, modelLibraryPath, readProjectConfig, resolveModelIdentity, resolveRootCfg } from "./library.js";
import { modelOfSession } from "./model-map.js";
import {
    ARCHIVE_REASONS, archiveLapse, distribute, ensureLayer, loadLayer, recordLapse, saveLayer, summarize, weightOf,
} from "./memory.js";

function agentSessionOf(exec) {
    const agent = exec?.agent;
    if (agent === null || agent === undefined) return null;
    if (typeof agent === "object" && agent.session !== undefined && agent.session !== null) return agent.session;
    return agent;
}

/** Workspace-relative path with the .dsh/ prefix, for the model to open. */
function relPath(base, modelDir) {
    return relative(join(base, ".."), modelDir).replace(/\\/g, "/");
}

/** One lapse as the tool reports it; archived entries keep their retirement reason. */
function shape(lapse) {
    return {
        id: lapse.id,
        title: lapse.title,
        count: lapse.count,
        weight: lapse.state === "archived" ? "archived" : weightOf(lapse.count),
        state: lapse.state ?? "watch",
        lastSeen: lapse.lastSeen,
        standard: lapse.standard,
        ...(lapse.type === undefined ? {} : { type: lapse.type }),
        ...(lapse.archiveReason === undefined
            ? {}
            : { archiveReason: lapse.archiveReason, archivedAt: lapse.archivedAt, archiveRef: lapse.archiveRef }),
        ...(lapse.supersededBy === undefined ? {} : { supersededBy: lapse.supersededBy }),
        ...(lapse.episodes === undefined ? {} : { episodes: lapse.episodes.length }),
    };
}


export function createMetaAttentionTool(ctx, cfg) {
    return {
        name: "meta_attention",
        description:
            "Read and maintain THIS model's attention statistics layer (.dsh/<family>/<model>/memory/attention.json). list/show: consult lapses (weight, state, last sighting) and per-type failures/opportunities/rate without opening the JSON; the rate is unknown when the denominator is missing or zero. record: register one occurrence (typed by `type`) and get the distribution verdict back. archive: retire a lapse whose basis no longer exists (tool refactored, clause withdrawn, duplicate merged, scope retired) in one call — the count and events are kept as evidence and leave the live distribution. report: the verdict alone (anomalous when a lapse reaches clause weight or one shape holds >=40% of live events; emerging on a burst of fresh shapes or any emphasis-weight lapse). check: validate the layer.",
        parameters: {
            type: "object",
            additionalProperties: false,
            properties: {
                action: { type: "string", enum: ["list", "show", "record", "archive", "report", "check"], description: "list (default) | show | record | archive | report | check" },
                id: { type: "string", description: "lapse slug (show, record, archive)" },
                model: { type: "string", description: "target model library; defaults to this session's model" },
                scope: { type: "string", enum: ["live", "archived", "all"], description: "list only; default live" },
                title: { type: "string", description: "record: short shape name" },
                signature: { type: "string", description: "record: the observable signature of the miss" },
                calibration: { type: "string", description: "record: calibration pointer (model library section)" },
                standard: { type: "string", description: "record: the clause it violates" },
                type: { type: "string", description: "record: task type the lapse belongs to" },
                date: { type: "string", description: "record/archive: ISO day; defaults to today" },
                ref: { type: "string", description: "record: event reference | archive: the clause or change that retired the basis" },
                note: { type: "string", description: "record: one-line phenomenon" },
                reason: { type: "string", enum: ARCHIVE_REASONS, description: "archive: why the basis is gone" },
                supersededBy: { type: "string", description: "archive: id of the lapse that replaces it (merged only)" },
            },
        },
        output: { schema: { type: "object" }, render: (args, value) => renderAttention(args, value) },
        async execute(args, exec) {
            const action = args?.action ?? "list";
            try {
                const rcfg = await resolveRootCfg(ctx, exec, cfg);
                const base = libRoot(rcfg);
                const wanted = typeof args?.model === "string" && args.model !== "" ? args.model : modelOfSession(ctx, agentSessionOf(exec));
                if (typeof wanted !== "string" || wanted === "") return { code: "MODEL_UNKNOWN", hint: "pass model, or retry after your next turn starts" };
                const pcfg = await readProjectConfig(rcfg);
                const identity = resolveModelIdentity(pcfg.modelAliases, wanted).identity;
                const modelDir = modelLibraryPath(base, identity);
                const path = relPath(base, modelDir);

                if (action === "check") {
                    const { layer } = loadLayer(modelDir, identity);
                    const summary = summarize(layer);
                    return { code: "OK", model: identity, path, lapses: layer.lapses.length, live: summary.total, archived: summary.archived, byType: summary.byType };
                }
                if (action === "report") {
                    const { layer } = loadLayer(modelDir, identity);
                    return { code: "OK", model: identity, path, ...distribute(layer, args?.date) };
                }
                if (action === "list") {
                    const scope = args?.scope ?? "live";
                    if (!["live", "archived", "all"].includes(scope)) return { code: "USAGE", hint: "scope must be live|archived|all" };
                    const { layer } = loadLayer(modelDir, identity);
                    const summary = summarize(layer);
                    const rows = layer.lapses.filter((lapse) => scope === "all" || (scope === "archived" ? lapse.state === "archived" : lapse.state !== "archived"));
                    return { code: "OK", model: identity, path, scope, live: summary.total, archived: summary.archived, byType: summary.byType, lapses: rows.map(shape) };
                }
                if (action === "show") {
                    const id = String(args?.id ?? "");
                    const { layer } = loadLayer(modelDir, identity);
                    const lapse = layer.lapses.find((entry) => entry.id === id);
                    if (lapse === undefined) return { code: "NOT_FOUND", hint: "no lapse " + id + " in " + identity };
                    return { code: "OK", model: identity, path, lapse, byType: summarize(layer).byType };
                }
                if (action === "record") {
                    const id = String(args?.id ?? "");
                    ensureLayer(modelDir, identity);
                    const { layer } = loadLayer(modelDir, identity);
                    const before = layer.lapses.find((entry) => entry.id === id);
                    const next = recordLapse(layer, {
                        id,
                        title: args?.title,
                        signature: args?.signature,
                        calibration: args?.calibration,
                        standard: args?.standard,
                        type: args?.type,
                        date: args?.date,
                        ref: args?.ref,
                        note: args?.note,
                    });
                    saveLayer(modelDir, next);
                    const lapse = next.lapses.find((entry) => entry.id === id);
                    return { code: "OK", model: identity, path, reopened: before?.state === "archived", lapse: shape(lapse), ...distribute(next, args?.date) };
                }
                if (action === "archive") {
                    const id = String(args?.id ?? "");
                    const { layer } = loadLayer(modelDir, identity);
                    const next = archiveLapse(layer, { id, reason: args?.reason, ref: args?.ref, supersededBy: args?.supersededBy, date: args?.date });
                    saveLayer(modelDir, next);
                    const lapse = next.lapses.find((entry) => entry.id === id);
                    return { code: "OK", model: identity, path, record: shape(lapse), ...distribute(next, args?.date) };
                }
                return { code: "USAGE", hint: "unknown action " + action };
            } catch (error) {
                return { code: "USAGE", hint: error instanceof Error ? error.message : String(error) };
            }
        },
    };
}

function renderAttention(args, value) {
    if (value.code !== "OK") return [{ type: "text", text: "meta_attention " + value.code + ": " + (value.hint ?? "") }];
    const head = "attention " + value.model + "  " + value.path;
    const types = Object.entries(value.byType ?? {});
    const typeLine = types.length === 0 ? "" : "\nbyType: " + types.map(([type, row]) => type + " " + row.failures + "/" + row.opportunities + "/" + row.rate).join("  ");
    if (args?.action === "show") return [{ type: "text", text: head + "\n" + JSON.stringify(value.lapse, null, 2) + typeLine }];
    if (args?.action === "check") {
        return [{ type: "text", text: head + "\nlapses=" + value.lapses + " live=" + value.live + " archived=" + value.archived + typeLine }];
    }
    if (args?.action === "report") return [{ type: "text", text: head + "\n" + JSON.stringify(value, null, 2) }];
    const verdict = value.verdict === undefined ? "" : "\nverdict=" + value.verdict + (value.reasons.length === 0 ? "" : "  " + value.reasons.join("; "));
    if (args?.action === "record" || args?.action === "archive") {
        const lapse = value.lapse ?? value.record;
        return [{ type: "text", text: head + "\n" + lapse.id + "  x" + lapse.count + "  " + lapse.weight + "  " + lapse.state + (value.reopened ? "  (reopened episode)" : "") + verdict + typeLine }];
    }
    const rows = value.lapses.map((lapse) => [lapse.id, "x" + lapse.count, lapse.weight, lapse.state, lapse.lastSeen, lapse.archiveReason ?? lapse.title].join("  ")).join("\n");
    return [{ type: "text", text: head + "\nscope=" + value.scope + " live=" + value.live + " archived=" + value.archived + typeLine + (rows === "" ? "" : "\n" + rows) }];
}
