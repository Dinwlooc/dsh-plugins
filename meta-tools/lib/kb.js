// dsh-meta-tools/lib/kb.js — 知识库管理：按类型清点文章、校验编号与首行、给出下一个可用编号。
// 用法：ctx.tools.register(createMetaKbTool(ctx, cfg))，由 lib/index.js 注册；不经 CLI 执行。
// 返回 { code, ... }；失败只回 { code, hint }。
// 规则见〈元层文书标准〉3.2/3.3；本文件只放清点与校验的实现。
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { libRoot, resolveRootCfg } from "./library.js";
import { MESSAGES, render as fill } from "./messages.js";

//==常量==

/** 知识文章文件名：字头加三位编号 + 短标题（字头取 G/B/J/S）。 */
export const PAPER_RE = /^([GBJS])(\d{3})-(.+)\.md$/;

/** 修订日志伴生文件的后缀，不参与文章清点。 */
export const REVLOG_SUFFIX = ".revlog.md";

/** 首行标题：编号可缺，标题必在；编号为字头加三位。 */
const H1_RE = /^#\s*(?:([GBJS]\d{3})\s+)?(.+)$/;

/** keywords 行须在前六行内出现。 */
const KEYWORDS_RE = /^keywords[:：]/im;
const HEAD_LINES = 6;

//==纯函数==

/** 折叠空白与空白差异，只用于标题比对。 */
export function foldTitle(text) {
    return text.replace(/[\s\u3000]+/gu, "");
}

/** 校验一篇：返回 [{code, severity, detail}]。纯函数，不读盘。 */
export function checkPaper(file, text) {
    const issues = [];
    const lines = text.split(/\r?\n/u);
    const name = PAPER_RE.exec(file);
    const fileNumber = name ? name[1] + name[2] : null;
    const fileTitle = name ? name[3] : null;
    if (!name) issues.push({ code: "BAD_NAME", severity: "error", detail: file + " 不是 字头加三位编号-标题.md" });

    const h1Line = lines.find((line) => /^#\s/u.test(line));
    if (h1Line === undefined) {
        issues.push({ code: "H1_MISSING", severity: "error", detail: "首行没有 # 标题" });
    } else {
        const heading = H1_RE.exec(h1Line.trim());
        const number = heading?.[1] ?? null;
        const title = (heading?.[2] ?? "").trim();
        if (number === null) issues.push({ code: "H1_NO_NUMBER", severity: "error", detail: h1Line.trim() });
        else if (fileNumber !== null && number !== fileNumber) {
            issues.push({ code: "H1_NUMBER_MISMATCH", severity: "error", detail: h1Line.trim() + " 与文件名 " + fileNumber });
        }
        if (title === "") issues.push({ code: "H1_TITLE_EMPTY", severity: "error", detail: h1Line.trim() });
        if (fileTitle !== null && title !== "" && foldTitle(title) !== foldTitle(fileTitle)) {
            issues.push({ code: "TITLE_DRIFT", severity: "warn", detail: fileTitle + " ≠ " + title });
        }
    }

    if (!KEYWORDS_RE.test(lines.slice(0, HEAD_LINES).join("\n"))) {
        issues.push({ code: "NO_KEYWORDS", severity: "error", detail: "前六行没有 keywords 行" });
    }
    return issues;
}

/** 同一字头内的下一个可用编号：字头 + 最大号加一，永不复用。 */
export function nextNumber(numbers, prefix = "S") {
    const mine = numbers.filter((value) => value.startsWith(prefix));
    const max = mine.reduce((top, value) => Math.max(top, Number(value.slice(1))), 0);
    return prefix + String(max + 1).padStart(3, "0");
}

//==清点==

/** 扫 .dsh/public/<类型>/：文章、非文章残留、修订日志各归一处。 */
export async function scanLibrary(base) {
    const publicDir = join(base, "public");
    let entries;
    try {
        entries = await readdir(publicDir, { withFileTypes: true });
    } catch {
        return { types: [], numbers: [] };
    }
    const types = [];
    const numbers = [];
    for (const entry of entries) {
        if (!entry.isDirectory() || entry.name === "meta") continue;
        const dir = join(publicDir, entry.name);
        let files;
        try {
            files = (await readdir(dir)).sort();
        } catch {
            continue;
        }
        const papers = [];
        const strays = [];
        const revlogs = [];
        for (const file of files) {
            if (!file.endsWith(".md")) continue;
            if (file.endsWith(REVLOG_SUFFIX)) {
                revlogs.push(file);
                continue;
            }
            if (!PAPER_RE.test(file)) {
                strays.push(file);
                continue;
            }
            const text = await readFile(join(dir, file), "utf8");
            const matched = PAPER_RE.exec(file);
            const number = matched[1] + matched[2];
            numbers.push(number);
            const h1 = text.split(/\r?\n/u).find((line) => /^#\s/u.test(line)) ?? "";
            const heading = H1_RE.exec(h1.trim());
            papers.push({
                type: entry.name,
                path: ".dsh/public/" + entry.name + "/" + file,
                file,
                number,
                title: heading?.[2]?.trim() ?? "",
                issues: checkPaper(file, text),
            });
        }
        types.push({ type: entry.name, papers, strays, revlogs });
    }
    return { types, numbers };
}

//==主入口==

export function createMetaKbTool(ctx, cfg) {
    return {
        name: "meta_kb",
        description:
            "Manage THIS project's knowledge base (.dsh/public/<type>/<G|B|J|S>NNN-title.md): list every article with its typed number and title, check the naming rules (typed three-digit prefix, '# <typed number> title' heading, keywords line, duplicate numbers, stray files) and report per-file violations, or allocate the next free number for a letter. Read-only.",
        parameters: {
            type: "object",
            additionalProperties: false,
            properties: {
                action: { type: "string", enum: ["list", "check", "next"], description: "list (default) | check (naming violations) | next (next free number for `letter`)" },
                taskType: { type: "string", description: "limit list/check to one knowledge dir (CJK-safe)" },
                letter: { type: "string", enum: ["G", "B", "J", "S"], description: "next only: which typed sequence to allocate in (default S)" },
            },
        },
        output: { schema: { type: "object" }, render: (args, value) => render(args, value) },
        async execute(args, exec) {
            const action = args?.action ?? "list";
            const rcfg = await resolveRootCfg(ctx, exec, cfg);
            const base = libRoot(rcfg);
            const scan = await scanLibrary(base);
            const only = typeof args?.taskType === "string" && args.taskType !== "" ? args.taskType : null;
            const types = scan.types.filter((entry) => only === null || entry.type === only);
            if (only !== null && types.length === 0) {
                return { code: "NOT_FOUND", hint: "no knowledge dir for taskType=" + only };
            }

            if (action === "next") {
                const letter = args?.letter ?? "S";
                return { code: "OK", next: nextNumber(scan.numbers, letter), letter, used: scan.numbers.length };
            }

            if (action === "check") {
                const issues = [];
                for (const entry of types) {
                    for (const paper of entry.papers) {
                        for (const issue of paper.issues) issues.push({ type: entry.type, path: paper.path, ...issue });
                    }
                    for (const stray of entry.strays) {
                        issues.push({ type: entry.type, path: ".dsh/public/" + entry.type + "/" + stray, code: "STRAY_FILE", severity: "error", detail: "非文章文件留在知识目录" });
                    }
                    const paperFiles = new Set(entry.papers.map((paper) => paper.file));
                    for (const revlog of entry.revlogs) {
                        const base = revlog.slice(0, -REVLOG_SUFFIX.length);
                        if (!paperFiles.has(base)) {
                            issues.push({ type: entry.type, path: ".dsh/public/" + entry.type + "/" + revlog, code: "ORPHAN_REVLOG", severity: "warn", detail: "修订日志没有对应文章" });
                        }
                    }
                }
                const counts = new Map();
                for (const number of scan.numbers) counts.set(number, (counts.get(number) ?? 0) + 1);
                for (const entry of types) {
                    for (const paper of entry.papers) {
                        if ((counts.get(paper.number) ?? 0) > 1) {
                            issues.push({ type: entry.type, path: paper.path, code: "DUPLICATE_NUMBER", severity: "error", detail: paper.number + " 被 " + counts.get(paper.number) + " 篇复用" });
                        }
                    }
                }
                const errors = issues.filter((issue) => issue.severity === "error");
                return { code: "OK", ok: errors.length === 0, papers: types.reduce((n, entry) => n + entry.papers.length, 0), errors: errors.length, warns: issues.length - errors.length, issues };
            }

            return {
                code: "OK",
                root: ".dsh/public",
                papers: types.reduce((n, entry) => n + entry.papers.length, 0),
                types: types.map((entry) => ({
                    type: entry.type,
                    papers: entry.papers.map((paper) => ({ number: paper.number, title: paper.title, path: paper.path })),
                    strays: entry.strays,
                    revlogs: entry.revlogs.length,
                })),
            };
        },
    };
}

//==渲染==

function render(args, value) {
    if (value.code !== "OK") return [{ type: "text", text: fill(MESSAGES.kbError, { code: value.code, hint: value.hint ? " | " + value.hint : "" }) }];
    if (args?.action === "next") return [{ type: "text", text: fill(MESSAGES.kbNext, { next: value.next, used: value.used }) }];
    if (args?.action === "check") {
        const rows = value.issues.map((issue) => issue.severity.toUpperCase() + " " + issue.code + " " + issue.path + " — " + issue.detail).join("\n");
        return [{ type: "text", text: fill(MESSAGES.kbCheck, { verdict: value.ok ? "pass" : "fail", errors: value.errors, warns: value.warns, rows: rows === "" ? "" : "\n" + rows }) }];
    }
    const rows = value.types
        .map((entry) => entry.type + ": " + entry.papers.map((paper) => paper.number + " " + paper.title).join(" | "))
        .join("\n");
    return [{ type: "text", text: fill(MESSAGES.kbList, { papers: value.papers, types: value.types.length, rows }) }];
}
