/**
 * meta_config — the single project-routing declaration tool (v1.0.0).
 *
 * Merges meta_tasktype, meta_alias and meta_theme because all three declare the
 * project's routing form:
 *   domain=taskType  action=list|register|remove   .dsh/meta/tasktypes.json
 *   domain=alias     action=list|set|remove        .dsh/meta/config.json modelAliases
 *   domain=theme     action=get|set|setThemes       volatile theme presets
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
    composeTaskTypes, libRoot, normalizeAliases, readProjectConfig, readTaskTypeRegistry,
    registerTaskType, removeTaskType, resolveModelIdentity, resolveRootCfg, resolveTaskTypeAlias,
    setPresetTheme, setThemes, themeState,
} from "./library.js";

const fail = (code, extra = {}) => ({ code, ...extra });

const ACTIONS = Object.freeze({
    taskType: ["list", "register", "remove"],
    alias: ["list", "set", "remove"],
    theme: ["get", "set", "setThemes"],
});

function renderText(value) {
    if (value.code !== "OK") return "meta_config " + value.code + (value.hint ? ": " + value.hint : "");
    if (value.domain === "taskType") {
        const base = "meta_config taskType: active=[" + (value.active ?? []).join(", ") + "] removed=[" + (value.removed ?? []).join(", ") + "]";
        return value.changed === undefined ? base : "meta_config taskType " + value.action + ": " + value.changed + " | " + base;
    }
    if (value.domain === "alias") {
        const rows = Object.entries(value.modelAliases ?? {}).map(([from, to]) => from + " -> " + to);
        const body = rows.length > 0 ? rows.join(", ") : "(none)";
        return value.changed === undefined
            ? "meta_config alias: " + body
            : "meta_config alias " + value.action + ": " + value.changed + " | " + body + (value.warning ? " | " + value.warning : "");
    }
    if (value.domain === "theme") {
        const themes = Object.entries(value.themes ?? {})
            .map(([name, def]) => name + ": " + ((def?.taskTypes ?? []).join("、") || "(空)"))
            .join("\n");
        return [
            "当前主题：" + (value.presetTheme || "(未选)"),
            "主题清单：\n" + (themes || "(无)"),
            "本工作区已存在 .dsh：" + (value.hasDsh ? "是 → 主题不自动应用，仅采纳现有结构" : "否 → 主题将在首次构建时自动应用生成文件"),
        ].join("\n");
    }
    return JSON.stringify(value);
}

async function ensureProjectConfig(base) {
    const file = join(base, "meta", "config.json");
    let raw = {};
    try {
        const parsed = JSON.parse(await readFile(file, "utf8"));
        if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) raw = parsed;
    } catch { raw = {}; }
    return { file, raw };
}

async function persistProjectConfig(base, file, raw, patch) {
    await mkdir(join(base, "meta"), { recursive: true });
    const next = { ...raw, ...patch };
    if (next.version === undefined) next.version = 1;
    await writeFile(file, JSON.stringify(next, null, 2) + "\n", "utf8");
}

export function createMetaConfigTool(ctx, cfg) {
    return {
        name: "meta_config",
        description:
            "Declare this project's routing form in one tool (replaces meta_tasktype, meta_alias, meta_theme). " +
            "domain=taskType: action=list|register|remove manages .dsh/meta/tasktypes.json (remove tombstones a type; folders kept, not routed). " +
            "domain=alias: action=list|set|remove maintains modelAliases in .dsh/meta/config.json so a raw session model routes to another model's library; rejects empty/self aliases and cycles, warns on cross-family aliases. " +
            "domain=theme: action=get|set|setThemes views/switches/author the theme presets. " +
            "Pick the domain matching the declaration you need; taskType/alias also resolve task-type aliases on the canonical folder name.",
        parameters: {
            type: "object",
            additionalProperties: false,
            properties: {
                domain: { type: "string", enum: ["taskType", "alias", "theme"], description: "Which routing declaration: taskType (project type registry), alias (model-identity aliases), theme (theme presets)." },
                action: { type: "string", enum: ["list", "register", "remove", "set", "get", "setThemes"], description: "taskType: list|register|remove; alias: list|set|remove; theme: get|set|setThemes. Defaults to list/get." },
                taskType: { type: "string", description: "taskType register/remove: the type name (CJK-safe letters/digits/_/-)." },
                from: { type: "string", description: "alias set/remove: the RAW session model id (e.g. deepseek-reasoner)." },
                to: { type: "string", description: "alias set: the identity model id whose library to reuse (e.g. deepseek-flash)." },
                theme: { type: "string", description: "theme set: the theme name to activate." },
                themes: { type: "object", additionalProperties: true, description: 'theme setThemes: the whole table { "<name>": { taskTypes: ["..."] } }.' },
            },
        },
        output: {
            schema: { type: "object" },
            render: (_args, value) => [{ type: "text", text: renderText(value) }],
        },
        async execute(args, exec) {
            const domain = typeof args?.domain === "string" ? args.domain : "";
            if (!Object.hasOwn(ACTIONS, domain)) {
                return fail("USAGE", { hint: "domain is required: taskType | alias | theme" });
            }
            const defaultAction = domain === "theme" ? "get" : "list";
            const action = typeof args?.action === "string" && args.action !== "" ? args.action : defaultAction;
            if (!ACTIONS[domain].includes(action)) {
                return fail("USAGE", { hint: "domain=" + domain + " supports action: " + ACTIONS[domain].join(" | ") });
            }
            const rcfg = await resolveRootCfg(ctx, exec, cfg);
            const base = libRoot(rcfg);

            if (domain === "taskType") {
                if (action === "list") {
                    const types = await composeTaskTypes(rcfg);
                    const reg = await readTaskTypeRegistry(rcfg);
                    const pcfg = await readProjectConfig(rcfg);
                    return { code: "OK", domain, action, active: types, removed: reg.removed, taskTypeAliases: pcfg.taskTypeAliases, registryPath: ".dsh/meta/tasktypes.json" };
                }
                if (typeof args?.taskType !== "string" || !/^[\p{L}\p{N}_-]+$/u.test(args.taskType)) {
                    return fail("USAGE", { hint: "taskType is required (letters/digits/_/-; CJK ok)" });
                }
                const pcfg = await readProjectConfig(rcfg);
                const requested = args.taskType.trim();
                const name = resolveTaskTypeAlias(pcfg.taskTypeAliases, requested);
                const reg = action === "register" ? await registerTaskType(rcfg, name) : await removeTaskType(rcfg, name);
                const types = await composeTaskTypes(rcfg);
                return {
                    code: "OK", domain, action, changed: name, active: types, removed: reg.removed,
                    hint: action === "register"
                        ? "routing picks it up on the next call; author .dsh/skills/<type>/SKILL.md yourself — the skill name must be kebab-case ASCII (CJK types need an ASCII slug)"
                        : "folders kept on disk; routing excludes it from the next call",
                };
            }

            if (domain === "alias") {
                const { file, raw } = await ensureProjectConfig(base);
                const current = normalizeAliases(raw.modelAliases);
                if (action === "list") return { code: "OK", domain, action, modelAliases: current };
                const from = typeof args?.from === "string" ? args.from.trim() : "";
                if (from === "") return fail("USAGE", { hint: "from is required (the raw session model id)" });
                if (action === "remove") {
                    if (current[from] === undefined) return fail("USAGE", { hint: 'no alias for "' + from + '"' });
                    delete current[from];
                    await persistProjectConfig(base, file, raw, { modelAliases: current });
                    return { code: "OK", domain, action, changed: "removed", modelAliases: current };
                }
                const to = typeof args?.to === "string" ? args.to.trim() : "";
                if (to === "") return fail("USAGE", { hint: "to is required (the identity model id whose library to reuse)" });
                if (to === from) return fail("USAGE", { hint: "from and to are the same model — nothing to alias" });
                const candidate = { ...current, [from]: to };
                const resolved = resolveModelIdentity(candidate, from);
                if (resolved.warning !== undefined) return fail("USAGE", { hint: "alias chain rejected: " + resolved.warning });
                current[from] = to;
                await persistProjectConfig(base, file, raw, { modelAliases: current });
                const crossFamily = from.split(/[-_.]/)[0] !== to.split(/[-_.]/)[0];
                return {
                    code: "OK", domain, action, changed: "set", modelAliases: current,
                    ...(crossFamily ? { warning: "cross-family alias (" + from + " -> " + to + ") — allowed, but the two libraries may not be compatible" } : {}),
                };
            }

            if (action === "set") return { code: "OK", ...(await setPresetTheme(cfg, args?.theme)), domain, action };
            if (action === "setThemes") return { code: "OK", ...(await setThemes(cfg, args?.themes)), domain, action };
            return { code: "OK", ...(await themeState(cfg)), domain, action };
        },
    };
}
