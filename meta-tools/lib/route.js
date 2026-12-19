/**
 * meta_route — the basic routing tool (v3: paths-only).
 *
 * Call 1 (no taskType): inventory — routable task types, removed tombstones,
 * the calling model's library dir, config paths. ALSO the sole provisioning
 * point (v3, H-fix: the old agent/created hook scaffolded with the static
 * root and wrote a stray library into the profile dir; doing it here uses the
 * SESSION root by construction): creates the model dir + taskType dirs when
 * missing. No model registry, no character constants, no meta.md stub —
 * models self-maintain those with native writes (Owner ruling 2026-10-27).
 *
 * Call 2 (taskType): must-read PATHS ONLY (v3 Owner addition: never concatenate
 * bodies — context compression and tool slimming make inline bodies stale; the
 * model opens paths with its native read tool). Paths are workspace-relative
 * INCLUDING the `.dsh/` prefix, each with a line count, capped at routeMaxFiles.
 *
 * Must-read set (v2 contract): public/meta/* (strong-loaded) + model meta.md +
 * model meta/ + model <taskType>/. public/<taskType>/ is search-only knowledge.
 * Optional: remaining bodies in those dirs. Removed tombstones de-route a type.
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { mkdir } from "node:fs/promises";
import { relative } from "node:path";
import {
    composeTaskTypes, libRoot, listBodies, modelLibraryPath, readFileText,
    readProjectConfig, readTaskTypeRegistry, resolveModelIdentity, resolveRootCfg, resolveTaskTypeAlias,
} from "./library.js";
import { MESSAGES, render } from "./messages.js";
import { modelOfSession } from "./model-map.js";
import { listSeats } from "./seats.js";
import { ensureLayer, loadLayer, recordOpportunity, saveLayer } from "./memory.js";

function agentSessionOf(exec) {
    const a = exec?.agent;
    if (a === null || a === undefined) return null;
    if (typeof a === "object" && a.session !== undefined && a.session !== null) return a.session;
    return a;
}

/** KB entry returned to the model as a search hint; the route never scans it — the KB owns papers. */
const KNOWLEDGE_BASE = ".dsh/public";

/** Session identities that already contributed an opportunity in this process. */
const countedOpportunitySessions = new Set();
const countedOpportunityObjects = new WeakSet();

function sessionIdentityOf(exec) {
    const agent = exec?.agent;
    if (agent === null || agent === undefined) return undefined;
    if (typeof agent === "object" && agent.session !== undefined && agent.session !== null) return agent.session;
    return typeof agent === "object" ? agent : undefined;
}

/** Whether this session has already been counted for this model library. */
function countedAlready(modelRoot, session) {
    if (session === undefined) return false;
    const id = session.id;
    if (typeof id === "string" && id !== "") {
        const key = modelRoot + "\0" + id;
        if (countedOpportunitySessions.has(key)) return true;
        countedOpportunitySessions.add(key);
        return false;
    }
    if (countedOpportunityObjects.has(session)) return true;
    countedOpportunityObjects.add(session);
    return false;
}

/** GUI rendering of a route result: content-parts array (harness calls .some on it). */
function renderRoute(_args, value) {
    if (value.code !== "OK") return [{ type: "text", text: render(MESSAGES.routeError, { code: value.code }) }];
    // Show the alias when one applied: the model must SEE that another model's
    // library is what it just routed to (identity is a config fact, not a guess).
    const who = value.aliasOf === undefined || value.aliasOf === null
        ? value.model
        : `${value.model} -> ${value.identity} (alias)`;
    if (!value.mustRead) {
        if (value.setup) {
            return [{ type: "text", text: render(MESSAGES.routeSetup, {
                who, steps: value.setup.steps.join(" → "), dir: value.modelDir,
            }) }];
        }
        const plan = value.plan;
        if (plan !== undefined) {
            const perType = value.taskTypes
                .map((t) => `${t}: ${(plan.perType[t] ?? []).join(", ") || "(none)"}`)
                .join(" | ");
            return [{ type: "text", text: render(MESSAGES.routePlan, {
                who,
                types: value.taskTypes.join(", "),
                shared: plan.shared.join(", ") || "(none)",
                perType,
                kb: value.knowledgeBase,
                dir: value.modelDir,
                // public/meta bodies are already in the system prompt (v3.2).
                boot: plan.bootstrapInjected ? " (public/meta already in the system prompt — do not re-read)" : "",
                opt: plan.omitted > 0 ? ` | +${plan.omitted} beyond cap` : "",
            }) }];
        }
        return [{ type: "text", text: render(MESSAGES.routeList, {
            who, types: value.taskTypes.join(", "), kb: value.knowledgeBase, dir: value.modelDir,
        }) }];
    }
    const files = value.mustRead.map((m) => m.path).join(", ");
    const opt = value.omitted > 0 ? ` (+${value.omitted} beyond cap)` : "";
    return [{ type: "text", text: render(MESSAGES.routeMustRead, {
        who, taskType: value.taskType, n: value.mustRead.length, files, opt, kb: value.knowledgeBase,
    }) }];
}

/** Workspace-relative path WITH the .dsh/ prefix (the model opens it with the native read tool). */
function relPath(base, abs) {
    return relative(dirname(base), abs).replace(/\\/g, "/");
}

/** The same directory scan the routing call uses, split into the SHARED part
 * (public/meta + the model's meta.md + meta/) and the per-task-type part
 * (<model>/<type>). Prompt bodies only; public/<type> is the KB and is never
 * scanned here. */
async function collectDir(dir, budget) {
    const out = [];
    for (const name of await listBodies(dir)) {
        const abs = join(dir, name);
        if (!existsSync(abs)) continue;
        if (budget.left <= 0) { budget.omitted++; continue; }
        budget.left--;
        out.push(abs);
    }
    return out;
}

/**
 * Cold-start plan (v3.1): one inventory call already carries the must-read
 * PATHS for every routable type, so the model usually skips the second call.
 * Bodies are still never inlined; line counts stay in the routing call.
 */
export async function buildPlan(rcfg, base, modelRoot, types, skipPublicMeta = false) {
    const cap = rcfg.routeMaxFiles;
    const sharedBudget = { left: cap, omitted: 0 }, shared = [];
    const sharedDirs = [join(base, "public", "meta"), modelRoot, join(modelRoot, "meta")];
    for (const dir of sharedDirs) {
        if (skipPublicMeta && dir === sharedDirs[0]) continue; // v3.2: already in the prompt
        for (const abs of await collectDir(dir, sharedBudget)) shared.push(relPath(base, abs));
    }
    const perType = {};
    let omitted = sharedBudget.omitted;
    for (const t of types) {
        // Owner 2026-11-20: own budget per type; a big shared set cannot starve it.
        const tb = { left: Math.max(1, Math.min(cap, 4)), omitted: 0 };
        const list = [];
        for (const abs of await collectDir(join(modelRoot, t), tb)) list.push(relPath(base, abs));
        omitted += tb.omitted;
        perType[t] = list;
    }
    return { shared, perType, omitted };
}

export function createMetaRouteTool(ctx, cfg) {
    return {
        name: "meta_route",
        description:
            "Meta-layer routing for this workspace's prompt & knowledge library (.dsh). When the session model is aliased (meta_config domain=alias / .dsh/meta/config.json modelAliases) routing uses the IDENTITY library and the result reports model -> identity (alias). Call once with no arguments to list the routable task types, this model's library dir, the knowledge-base entry and registered seats. If the project has no task types, the inventory returns setup steps for meta_config domain=taskType. The inventory also returns the must-read path plan (plan.shared plus plan.perType[yourType], workspace-relative) and skills[] mapping each type to its SKILL file with a found flag: a type's manual is a SKILL, load it with the skill tool by name instead of reading the file. Call again with taskType only when you need line counts or a re-checked route; knowledge papers are excluded and should be found with grep/godot-files find.",
        parameters: {
            type: "object",
            additionalProperties: false,
            properties: {
                taskType: {
                    type: "string",
                    description: "Second call only: the task type to route (must be one returned by the first call). Omit for the inventory call.",
                },
            },
        },
        output: { schema: { type: "object" }, render: (args, value) => renderRoute(args, value) },
        async execute(args, exec) {
            const model = modelOfSession(ctx, agentSessionOf(exec));
            if (model === null) return { code: "MODEL_UNKNOWN", hint: "no request/context seen yet for this session; retry after your next turn starts" };
            const rcfg = await resolveRootCfg(ctx, exec, cfg);
            const base = libRoot(rcfg);
            // Identity (Owner ruling 2026-10-28): a raw session model may be aliased
            // onto a sibling's library. `model` stays factual for the report/revlog;
            // `identity` keys the directory and the must-read set.
            const pcfg = await readProjectConfig(rcfg);
            const ident = resolveModelIdentity(pcfg.modelAliases, model);
            const identity = ident.identity;
            const modelRoot = modelLibraryPath(base, identity);
            // Workspace-relative WITH the .dsh/ prefix (relative to the workspace root).
            const modelDir = relative(join(base, ".."), modelRoot).replace(/\\/g, "/");
            const aliasFields = {
                ...(ident.aliasOf !== null ? { aliasOf: ident.aliasOf, identity } : {}),
                ...(ident.warning !== undefined ? { aliasWarning: ident.warning } : {}),
                ...(pcfg.configWarning !== undefined ? { configWarning: pcfg.configWarning } : {}),
            };
            const types = await composeTaskTypes(rcfg);

            // Inventory call + sole provisioning point (session root by construction).
            if (args?.taskType === undefined || args.taskType === "") {
                // scaffold 'off' means "do not prefill": the inventory must not create dirs.
                if (rcfg.scaffold !== "off") {
                    try {
                        await mkdir(modelRoot, { recursive: true });
                        for (const t of types) await mkdir(join(modelRoot, t), { recursive: true });
                    } catch { /* best-effort; native writes recreate on demand */ }
                }
                const inventory = {
                    code: "OK",
                    model,
                    ...aliasFields,
                    modelDir,
                    taskTypes: types,
                    routeMode: "type",
                    typePolicy: "reuse an existing taskType; register a new type only when no existing type fits",
                    seats: listSeats(base),
                     // OWLE dispatch template. Copy it literally, one line per seat:
                     //   subagent(name=<seat.id>, agent_preset=seat-<seat.id>, provider=<seat.provider>, model=<seat.model>, prompt=<task>)
                     // agent_preset=seat-<id> is what makes seat.tools real: the plugin mounts
                     // one preset per seat whose plugin rows are exactly that list (TOOLING 6.4),
                     // and the same preset mounts the seat body as its persona prefix.
                     // The prompt's FIRST line should still be "SEAT: <seat.id>" so the child is
                     // recognisable in the transcript; the body itself already reached the child
                     // through the preset, so the prompt may carry the task alone.
                     // provider/model/effort are NOT in the preset - the host PresetDefinition has
                     // no model field - so pass model=<seat.model> and
                     // reasoning_effort=<seat.think === false ? "off" : seat.reasoning_effort>
                     // (omit when neither applies).
                    seatHint: "browse seats with meta_seat {action:'list'|'show'}; dispatch a seat worker with meta_seat {action:'dispatch', id, task, candidate?}. Candidate 0 is the default model; pass candidate=<index> to roll to a fallback candidate when the default fails (a failed route auto-rolls forward). The seat-<id> preset mounts the seat body and its tools whitelist; OWLE dispatch uses meta_seat and accepts by OWLE criteria.",
                    knowledgeBase: KNOWLEDGE_BASE,
                    knowledgeHint: "knowledge articles are not listed here; after choosing a taskType, find them with grep or godot-files find",
                    ...(Object.keys(pcfg.taskTypeAliases ?? {}).length > 0 ? { taskTypeAliases: pcfg.taskTypeAliases } : {}),
                };
                if (types.length === 0) {
                    // Fresh project: the plugin cannot invent a taxonomy. Teach the
                    // model the minimum sequence, then route again.
                    return {
                        ...inventory,
                        setup: {
                            hint: "No task types registered for this project.",
                            steps: [
                                'meta_config {"domain":"taskType","action":"register","taskType":"<type>"}',
                                `author .dsh/skills/<type>/SKILL.md (frontmatter name+description) and ${modelDir}/<type>/<model>.md`,
                                'meta_route {"taskType":"<type>"}',
                            ],
                        },
                    };
                }
                // v3.1 (Owner ask 2026-10-31): the inventory carries the path plan
                // for EVERY type, so one call is normally enough. The routing call
                // stays for line counts and for an explicit, re-checked route.
                const injected = cfg.bootstrap !== false;
                const plan = cfg.inventoryPlan === false
                    ? undefined
                    : { ...(await buildPlan(rcfg, base, modelRoot, types, injected)), bootstrapInjected: injected };
                const skills = types.map((t) => ({ type: t, skill: `.dsh/skills/${t}/SKILL.md`, found: existsSync(join(base, "skills", t, "SKILL.md")) }));
                // Declared skills (Owner 2026-12-03): plugin skills have no path under
                // .dsh/skills, so a task type names them and the HARNESS loader resolves
                // the name. The route never carries a path for these.
                for (const t of types) {
                    for (const name of pcfg.skillDeclarations?.[t] ?? []) {
                        skills.push({ type: t, skill: name, declared: true });
                    }
                }
                return {
                    ...inventory,
                    skills,
                    ...(plan === undefined ? {} : { plan }),
                    nextHint: plan === undefined
                        ? "TYPE MODE REQUIRED: call meta_route with taskType=<one of taskTypes>; the zero-arg inventory is a directory listing, not a route, and a one-off task must not mint a new type"
                        : "read plan.shared and plan.perType[yourType]; each type's manual is a SKILL — open it with the skill tool by name (see skills[]), do not read the file"
                };
            }

            // Routing call: paths only, workspace-relative WITH the .dsh/ prefix.
            const requested = String(args.taskType);
            // Alias hop first: 插件 -> plugin, then the tombstone/unknown checks run on
            // the CANONICAL name (an alias must never resurrect a tombstoned type).
            const taskType = resolveTaskTypeAlias(pcfg.taskTypeAliases, requested);
            const aliasFields2 = requested === taskType ? {} : { requested };
            if (!types.includes(taskType)) {
                const reg = await readTaskTypeRegistry(rcfg);
                return {
                    code: "USAGE", model, ...aliasFields, ...aliasFields2, taskTypes: types, removed: reg.removed,
                    taskTypeAliases: pcfg.taskTypeAliases,
                    hint: reg.removed.includes(taskType)
                        ? `"${taskType}" is tombstoned (folder kept, not routed) — register it via meta_config domain=taskType to re-enable`
                        : `unknown taskType "${taskType}"`,
                };
            }
            // Denominator for the attention layer: one opportunity per session for
            // the task type this route resolved. Inventory and rejected routes never
            // reach here; a repeat call in the same session is ignored.
            try {
                const session = sessionIdentityOf(exec);
                if (!countedAlready(modelRoot, session)) {
                    ensureLayer(modelRoot, identity);
                    const { layer } = loadLayer(modelRoot, identity);
                    saveLayer(modelRoot, recordOpportunity(layer, { type: taskType }));
                }
            } catch (error) {
                try { ctx.logger?.warn?.("dsh-meta-tools: could not record route opportunity: " + (error instanceof Error ? error.message : String(error))); } catch { /* logging is best-effort */ }
            }

            const paths = [];
            let omitted = 0;
            const push = (absPath) => {
                if (paths.length >= rcfg.routeMaxFiles) {
                    omitted++;
                    return;
                }
                paths.push(absPath);
            };
            // Prompt folders only. public/<type> is the knowledge base and is never
            // scanned here: the route carries prompts, the KB is searched after routing,
            // and the type manual is a skill (Owner 2026-10-29, 2026-11-20).
            const dirs = [
                join(base, "public", "meta"),
                modelRoot,
                join(modelRoot, "meta"),
                join(modelRoot, taskType),
            ];
            const bodies = [];
            for (const dir of dirs) {
                for (const name of await listBodies(dir)) {
                    bodies.push(join(dir, name));
                }
            }
            // Insertion order is the strong-load order: public/meta prompts, then
            // the model's meta.md, meta/ methods, and type prompt. The manual is a skill.
            for (const abs of bodies) {
                if (!existsSync(abs)) continue;
                push(abs);
            }

            // Line counts are best-effort one reads (cheap, bounded by cap).
            const mustRead = [];
            for (const abs of paths.slice(0, rcfg.routeMaxFiles)) {
                const text = await readFileText(abs);
                mustRead.push({
                    path: relative(dirname(base), abs).replace(/\\/g, "/"), // workspace-relative incl. ".dsh/"
                    lines: text === null ? null : text.split(/\r?\n/).length,
                });
            }
            return {
                code: "OK",
                model,
                ...aliasFields,
                ...aliasFields2,
                taskType,
                mustRead,
                omitted,
                knowledgeBase: KNOWLEDGE_BASE,
                knowledgeHint: `papers under ${KNOWLEDGE_BASE}/${taskType} are not preloaded; search them with grep or godot-files find`,
                hint: "open these paths with your native read tool; bodies are not inlined",
                budgetFiles: rcfg.routeMaxFiles,
                ...(pcfg.skillDeclarations?.[taskType]?.length ? {
                    skills: pcfg.skillDeclarations[taskType].map((name) => ({ type: taskType, skill: name, declared: true })),
                    skillHint: "skills[] carry names only — open them with the skill tool; the harness loader resolves them",
                } : {}),
            };
        },
    };
}
