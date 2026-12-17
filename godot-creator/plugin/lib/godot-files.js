/**
 * godot-files — find & delete files in the Godot project tree.
 *
 * Division of labor (stated in the tool description as the contract):
 *   - filesystem_manage (godot-ai MCP): resource CONTENT operations (move/rename/
 *     reimport/read/write) for files the editor already knows.
 *   - godot-files (this): type-aware FIND (noise-filtered glob + meta-md papers) and
 *     DELETE with guardrails (recycle bin, root confinement, reference interception).
 *
 * Dependency-free on purpose (see lib/index.js header). Removal goes to the OS recycle
 * bin via PowerShell's VisualBasic FileIO API — not a hard delete — because a wrong
 * removal must stay recoverable. The host process is not under the DSH file sandbox,
 * so the tool carries its own equivalent guardrails: realpath confinement to the
 * project root, a protected list (root, project.godot, .godot/), symlink non-follow,
 * res:// reference interception, and stop-at-first-block batch semantics.
 */
import { execFile } from "node:child_process";
import { realpath, lstat, unlink, stat, mkdir } from "node:fs/promises";
import { readFile, readdir } from "node:fs/promises";
import { join, dirname, relative, isAbsolute, resolve, sep } from "node:path";

import { resolveGodotExe, exportLines, defaultScanRoots } from "./godot-exe.js";

export const GODOT_FILES_NAME = "godot-files";

/** Paper §3.1: state enum mirrors .dsh/public/README.md (line 28). */
const STATES = Object.freeze(["active", "superseded", "refuted"]);

/** Paper §3.1: type → extension map; unknown extensions go to `other`, never resource. */
const TYPE_EXTS = Object.freeze({
    scene: [".tscn", ".scn"],
    script: [".gd"],
    csharp: [".cs"],
    resource: [".tres", ".res"],
    texture: [".png", ".jpg", ".jpeg", ".webp", ".svg", ".bmp"],
    audio: [".wav", ".ogg", ".mp3"],
    md: [".md"],
});
const ALL_TYPES = Object.freeze([...Object.keys(TYPE_EXTS), "meta-md", "other"]);

/** Paper §3.1: noise filtered at the traversal layer, not by post-filtering a listing. */
const NOISE_EXTS = new Set([".uid", ".import", ".tmp"]);
const NOISE_DIRS = new Set([".godot", ".trash"]);

class UsageError extends Error {}

// ---------------------------------------------------------------------------
// glob → regex (dependency-free; supports **, *, ? over forward-slash relpaths)
// ---------------------------------------------------------------------------

function globToRegex(pattern) {
    let re = "";
    for (let i = 0; i < pattern.length; i += 1) {
        const ch = pattern[i];
        if (ch === "*") {
            if (pattern[i + 1] === "*") {
                // `**` crosses directories; a surrounding slash collapses.
                if (pattern[i + 2] === "/" && (i === 0 || pattern[i - 1] === "/")) i += 2;
                else if (pattern[i - 1] === "/" && pattern[i + 1] === "/") i += 1;
                re += "(?:.*)";
            } else {
                re += "[^/]*";
            }
        } else if (ch === "?") re += "[^/]";
        else re += ch.replace(/[.+^${}()|[\]\\]/gu, "\\$&");
    }
    return new RegExp(`^${re}$`, "u");
}

// ---------------------------------------------------------------------------
// meta-md frontmatter parsing (paper §3.1: BOM, CRLF, bold-variant, malformed safe)
// ---------------------------------------------------------------------------

const HEADER_KEYS = Object.freeze({ 标题: "title", title: "title", 性质: "nature", 状态: "state", 版号: "version" });

/**
 * Returns { fields, malformed } — fields is null when there is no usable header.
 * Malformed (unclosed YAML block, duplicate keys) degrades to no header, counted.
 */
export function parseFrontmatter(text) {
    const lines = text.replace(/^\uFEFF/u, "").split(/\r?\n/).slice(0, 40);
    const fields = {};
    const seen = new Set();
    let malformed = false;

    if (lines[0] === "---") {
        let closed = false;
        for (let i = 1; i < lines.length; i += 1) {
            const line = lines[i];
            if (line === "---" || line === "...") { closed = true; break; }
            const m = /^([A-Za-z_\u4e00-\u9fff-]+)\s*:\s*(.*)$/u.exec(line);
            if (m === null) { if (line.trim() !== "") malformed = true; continue; }
            if (seen.has(m[1])) { malformed = true; continue; }
            seen.add(m[1]);
            const key = HEADER_KEYS[m[1]];
            if (key !== undefined) fields[key] = m[2].trim().replace(/^["']|["']$/gu, "");
        }
        if (!closed) return { fields: null, malformed: true };
    } else {
        // Project bold-variant: consecutive `**键**：值` lines near the top.
        let collected = 0;
        for (const line of lines) {
            const m = /^\*\*(.+?)\*\*\s*[：:]\s*(.*)$/u.exec(line);
            if (m === null) { if (collected > 0) break; continue; }
            const key = HEADER_KEYS[m[1].trim()];
            if (key === undefined) continue;
            if (seen.has(m[1].trim())) { malformed = true; continue; }
            seen.add(m[1].trim());
            fields[key] = m[2].trim();
            collected += 1;
        }
        if (collected === 0) return { fields: null, malformed: false };
    }
    return { fields: Object.keys(fields).length > 0 ? fields : null, malformed };
}

// Meta-library numbering has two spellings in the wild: legacy `NNNN-` and the
// current 字头+三位 (`S002-`, `G001-`, `J004-`, `B001-`). Both count as papers.
const PAPER_PREFIX = /^(?:\d{4,}|[A-Z]{1,2}\d{3,})-/u;

/** Output caps: a wide find or a recursive class tree must never flood the context. */
const DEFAULT_FIND_LIMIT = 40;
const MAX_FIND_LIMIT = 200;
const DEFAULT_MEMBERS_LIMIT = 40;
const MAX_MEMBERS_LIMIT = 200;
const MAX_HEAD_LINES = 200;

/** Accept only a positive finite number, clamped to [1, max]. */
function normalizeLimit(value, fallback, max) {
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return fallback;
    return Math.min(Math.floor(value), max);
}

function classifyType(relPath) {
    const ext = relPath.slice(relPath.lastIndexOf(".")).toLowerCase();
    for (const [type, exts] of Object.entries(TYPE_EXTS)) {
        if (exts.includes(ext)) return type;
    }
    return "other";
}

/** True when the rel path is traversal noise (paper §3.1). */
function isNoise(relPath) {
    const parts = relPath.split("/");
    const name = parts.at(-1).toLowerCase();
    if (NOISE_DIRS.has(parts[0]) || parts.some((p) => NOISE_DIRS.has(p))) return true;
    if (NOISE_EXTS.has(name.slice(name.lastIndexOf(".")))) return true;
    return false;
}

async function walk(root, dir, out) {
    let entries;
    try {
        entries = await readdir(join(root, dir), { withFileTypes: true });
    } catch {
        return;
    }
    for (const entry of entries) {
        const rel = dir === "" ? entry.name : `${dir}/${entry.name}`;
        if (entry.isDirectory()) {
            out.dirs += 1;
            await walk(root, rel, out);
        } else if (entry.isFile()) {
            out.files.push(rel);
        }
    }
}

// ---------------------------------------------------------------------------
// find
// ---------------------------------------------------------------------------

/** Nearest ancestor that owns a .dsh/public meta library. */
async function workspaceRootOf(root) {
    let dir = root;
    for (let i = 0; i < 3; i += 1) {
        try {
            await stat(join(dir, ".dsh", "public"));
            return dir;
        } catch { /* keep walking up */ }
        const parent = dirname(dir);
        if (parent === dir) break;
        dir = parent;
    }
    return undefined;
}

async function runFind(args, root, opts = {}) {
    const rawTypes = args.type === undefined ? [] : Array.isArray(args.type) ? args.type : [args.type];
    for (const t of rawTypes) {
        if (!ALL_TYPES.includes(t)) {
            throw new UsageError(`USAGE ${GODOT_FILES_NAME}: unknown type "${t}" (use ${ALL_TYPES.join("/")})`);
        }
    }
    // type=meta-md without a pattern means "every paper"; other searches need an explicit glob.
    const pattern = typeof args.pattern === "string" && args.pattern !== ""
        ? args.pattern
        : (rawTypes.includes("meta-md") ? "**/*.md" : undefined);
    if (pattern === undefined) {
        throw new UsageError(`USAGE ${GODOT_FILES_NAME}: op=find requires pattern (glob relative to project root, e.g. **/*.tscn); omit it only when type=meta-md`);
    }
    const state = args.state;
    if (state !== undefined && !STATES.includes(state)) {
        throw new UsageError(`USAGE ${GODOT_FILES_NAME}: unknown state "${state}" (use ${STATES.join("/")})`);
    }
    const types = rawTypes.length > 0 ? rawTypes : undefined; // default: widest
    const regex = globToRegex(pattern);
    const includeNoise = args.include_noise === true;
    const includeNonPaper = args.include_non_paper === true;
    const verbose = args.verbose === true;

    const limit = normalizeLimit(args.limit, opts.limits?.findDefault ?? DEFAULT_FIND_LIMIT, opts.limits?.findMax ?? MAX_FIND_LIMIT);
    const tree = { files: [], dirs: 0 };
    await walk(root, "", tree);

    // type=meta-md reads the workspace meta library, which lives OUTSIDE the Godot project
    // root (project/../.dsh). Walk that root too when papers are asked for.
    let paperBase = root;
    if (types !== undefined && types.includes("meta-md")) {
        const ws = await workspaceRootOf(root);
        if (ws !== undefined && ws !== root) {
            paperBase = ws;
            const paperTree = { files: [], dirs: 0 };
            await walk(ws, "", paperTree);
            tree.files.push(...paperTree.files.filter((p) => /^\.dsh\/public\/.*\.md$/u.test(p)));
        }
    }

    const results = [];
    let noiseFiltered = 0;
    let malformedCount = 0;
    let stateSeen = 0;
    const patternImplicit = !(typeof args.pattern === "string" && args.pattern !== "");

    for (const rel of tree.files) {
        const isNoiseFile = isNoise(rel);
        if (isNoiseFile && !includeNoise) {
            noiseFiltered += 1;
            continue;
        }
        if (types !== undefined && types.includes("meta-md")) {
            // meta-md branch: .dsh/public papers only (NNNN- prefix), frontmatter filter.
            if (/^\.dsh\/public\/.*\.md$/u.test(rel)) {
                const base = rel.split("/").at(-1);
                if (PAPER_PREFIX.test(base) || includeNonPaper) {
                    let text;
                    try {
                        text = await readFile(join(paperBase, rel), "utf8");
                    } catch {
                        continue;
                    }
                    const { fields, malformed } = parseFrontmatter(text);
                    if (malformed) malformedCount += 1;
                    if (fields?.state !== undefined) stateSeen += 1;
                    if (!PAPER_PREFIX.test(base)) {
                        // Non-paper md: only with include_non_paper, no state filter applies.
                    } else if (state !== undefined && fields?.state !== state) continue;
                    results.push({ path: rel, type: "meta-md", ...(fields ?? {}), ...(verbose ? { chars: text.length } : {}) });
                }
                continue;
            }
            if (types.length === 1) continue; // meta-md only: skip everything else
        }
        if (!regex.test(rel)) continue;
        if (types !== undefined && !types.includes("meta-md")) {
            const t = classifyType(rel);
            if (!types.includes(t)) continue;
        }
        results.push({ path: rel, type: classifyType(rel) });
    }

    results.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    // Token guard: a bare **/*.gd on a real project is thousands of lines. Cap the
    // listing and let the RESULT line carry the true total, so the model learns it
    // was truncated instead of assuming the project is small.
    const total = results.length;
    const shown = results.slice(0, limit);
    // Privacy: never echo the absolute project root to the model — paths stay project-relative.
    return {
        op: "find",
        pattern,
        patternImplicit,
        count: total,
        shown: shown.length,
        truncated: total > shown.length,
        limit,
        noiseFiltered,
        malformedFrontmatter: malformedCount,
        // The current meta library carries no state field at all; a state filter then
        // matches nothing and MUST say so instead of reporting an empty library.
        stateFilterUnavailable: state !== undefined && stateSeen === 0,
        results: shown,
    };
}

// ---------------------------------------------------------------------------
// delete
// ---------------------------------------------------------------------------

const REFERENCE_FILE_EXTS = new Set([".tscn", ".tres", ".gd", ".cs"]);
const REFERENCE_SCAN_CAP = 20000;

/** Best-effort static res:// reference scan (paper §3.2: binary/动态 load 不承诺完整). */
async function findReferences(root, targetRel) {
    const resPath = `res://${targetRel.split("\\").join("/")}`;
    const hits = [];
    let scanned = 0;
    async function scan(dir) {
        if (hits.length > 0 || scanned >= REFERENCE_SCAN_CAP) return;
        let entries;
        try {
            entries = await readdir(join(root, dir), { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            if (hits.length > 0) return;
            const rel = dir === "" ? entry.name : `${dir}/${entry.name}`;
            if (NOISE_DIRS.has(entry.name)) continue;
            if (entry.isDirectory()) {
                await scan(rel);
                continue;
            }
            if (!entry.isFile()) continue;
            const ext = entry.name.slice(entry.name.lastIndexOf(".")).toLowerCase();
            if (!REFERENCE_FILE_EXTS.has(ext)) continue;
            scanned += 1;
            let text;
            try {
                text = await readFile(join(root, rel), "utf8");
            } catch {
                continue;
            }
            if (text.includes(resPath)) hits.push(rel);
        }
    }
    await scan("");
    return hits;
}

/**
 * Recycle-bin delete via PowerShell VisualBasic (paper §3.2 decision 2).
 * Encoded command avoids all quoting hazards in paths.
 */
export function recyclePaths(paths) {
    if (process.platform !== "win32") {
        return Promise.reject(new Error("recycle-bin removal is implemented for Windows (PowerShell VisualBasic FileIO)"));
    }
    const list = paths.map((p) => `'${p.replace(/'/gu, "''")}'`).join(", ");
    const script =
        `Add-Type -AssemblyName Microsoft.VisualBasic; ` +
        `foreach ($p in @(${list})) { ` +
        `if (Test-Path -LiteralPath $p -PathType Container) { ` +
        `[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p, 'OnlyErrorDialogs', 'SendToRecycleBin') } ` +
        `elseif (Test-Path -LiteralPath $p -PathType Leaf) { ` +
        `[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin') } }`;
    const encoded = Buffer.from(script, "utf16le").toString("base64");
    return new Promise((resolve, reject) => {
        execFile(
            "powershell.exe",
            ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
            // stdio "ignore": in a confined environment a piped stdio spawn is denied
            // (EPERM); the recycle outcome is verified by the caller instead.
            {
                timeout: 30000,
                windowsHide: true,
                stdio: "ignore",
            },
            (error) => (error === undefined || error === null ? resolve() : reject(error)),
        );
    });
}

/** Project root: explicit override, then the editor session's project_path, then cwd walk-up. */
export async function resolveRoot(probe, override) {
    if (typeof override === "string" && override !== "") return realpath(override);
    if (probe !== undefined && probe !== null) {
        try {
            const snapshot = await probe.snapshot(false);
            const active = snapshot?.editor?.sessions?.find((s) => s.isActive) ?? snapshot?.editor?.sessions?.[0];
            if (typeof active?.projectPath === "string" && active.projectPath !== "") return realpath(active.projectPath);
        } catch {
            /* fall through to cwd walk-up */
        }
    }
    let dir = process.cwd();
    for (;;) {
        try {
            await stat(join(dir, "project.godot"));
            return realpath(dir);
        } catch {
            const parent = dirname(dir);
            if (parent === dir) break;
            dir = parent;
        }
    }
    throw new UsageError(`USAGE ${GODOT_FILES_NAME}: cannot resolve the project root (no editor session, no project.godot above cwd); pass root explicitly`);
}

async function runDelete(args, probe) {
    const paths = args.paths ?? (args.path !== undefined ? [args.path] : undefined);
    if (!Array.isArray(paths) || paths.length === 0 || paths.some((p) => typeof p !== "string" || p === "")) {
        throw new UsageError(`USAGE ${GODOT_FILES_NAME}: op=delete requires path (single) or paths (array of non-empty strings)`);
    }
    const force = args.force === true;
    const continueOnBlock = args.continue_on_block === true;
    const root = await resolveRoot(probe, args.root);
    const norm = (p) => p.split("\\").join("/").replace(/\/+$/u, "");

    const results = [];
    let stopped = false;
    for (const raw of paths) {
        if (stopped) {
            results.push({ path: norm(raw), status: "skipped", reason: "aborted_after_blocked" });
            continue;
        }
        const relRaw = isAbsolute(raw) ? norm(relative(root, raw)) : norm(raw);
        const entry = { path: relRaw === "" ? "." : relRaw };

        // Lexical containment first (paper §3.2.1): an absolute or ../ path outside the
        // root is rejected even when the target does not exist.
        const lex = resolve(join(root, relRaw));
        const relLex = norm(relative(root, lex));
        if (relLex === "" || relLex.startsWith("..") || isAbsolute(relLex)) {
            results.push({ ...entry, status: "blocked", reason: "outside_root" });
            if (!continueOnBlock) stopped = true;
            continue;
        }

        // Confinement: the realpath must stay inside the root (symlink escape guard).
        let abs;
        try {
            abs = await realpath(lex);
        } catch {
            results.push({ ...entry, status: "blocked", reason: "not_found" });
            if (!continueOnBlock) stopped = true;
            continue;
        }
        const rel = norm(relative(root, abs));
        if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) {
            results.push({ ...entry, status: "blocked", reason: "outside_root" });
            if (!continueOnBlock) stopped = true;
            continue;
        }

        // Protected list (paper §3.2.2).
        if (rel === "project.godot" || rel === ".godot" || rel.startsWith(".godot/")) {
            results.push({ ...entry, status: "blocked", reason: "protected" });
            if (!continueOnBlock) stopped = true;
            continue;
        }

        // Symlinks/junctions: remove the link itself, never follow (paper §3.2.3).
        let lst;
        try {
            lst = await lstat(abs);
        } catch {
            results.push({ ...entry, status: "blocked", reason: "not_found" });
            if (!continueOnBlock) stopped = true;
            continue;
        }
        const isLink = lst.isSymbolicLink();

        // Reference interception (paper §3.2.5), best-effort, force bypasses.
        if (!force && !isLink) {
            const refs = await findReferences(root, rel);
            if (refs.length > 0) {
                results.push({ ...entry, status: "blocked", reason: "referenced", referencedBy: refs });
                if (!continueOnBlock) stopped = true;
                continue;
            }
        }

        try {
            await recyclePaths([abs]);
        } catch (error) {
            // Privacy: strip the absolute root from any error detail before it reaches the model.
            const detail = (error instanceof Error ? error.message : String(error)).split(abs).join(relRaw).split(root).join("<project>");
            results.push({ ...entry, status: "blocked", reason: "recycle_failed", detail });
            if (!continueOnBlock) stopped = true;
            continue;
        }
        // Post-delete verification (H-review): a failed recycle must never be reported removed.
        let stillThere = true;
        try {
            await lstat(abs);
        } catch {
            stillThere = false;
        }
        if (stillThere) {
            results.push({ ...entry, status: "blocked", reason: "recycle_unverified" });
            if (!continueOnBlock) stopped = true;
            continue;
        }
        results.push({ ...entry, status: isLink ? "removed_link" : "removed" });
    }

    const blocked = results.filter((r) => r.status === "blocked");
    const removed = results.filter((r) => r.status === "removed" || r.status === "removed_link").length;
    const hints = [];
    if (blocked.some((r) => r.reason === "referenced")) hints.push("blocked: referenced → 需要 force=true");
    if (blocked.some((r) => r.reason === "outside_root")) hints.push("blocked: outside_root → 路径必须落在项目根内");
    if (results.some((r) => r.status === "skipped")) hints.push("有 skipped 项 → continue_on_block=true 继续");
    return { op: "delete", removed, results, ...(hints.length > 0 ? { next_hint: hints.join("; ") } : {}) };
}

// ---------------------------------------------------------------------------
// rendering (project 行式规范: 结论行 + RESULT 末行)
// ---------------------------------------------------------------------------

function renderClass(value) {
    const lines = [];
    if (value.op === "class") {
        const entry = value.entry;
        lines.push(entry === null
            ? `class ${value.class}: not a registered class_name (known only as a base)`
            : `class ${value.class}${entry.is_abstract ? " [abstract]" : ""}	${entry.path ?? ""}${entry.language !== undefined ? ` (${entry.language})` : ""}`);
        if (value.ancestors.length > 0) {
            lines.push("ancestors: " + value.ancestors.map((a) => a.class + (a.engine ? " (engine)" : "")).join(" <- "));
        }
        for (const d of value.derived) lines.push(`derived	${d.class}${d.is_abstract ? " [abstract]" : ""}	${d.path ?? ""}`);
        if (value.source !== undefined) {
            lines.push(`source (first ${value.source.length} lines):`);
            value.source.forEach((line, index) => lines.push(`${String(index + 1).padStart(2, " ")}| ${line}`));
        }
        lines.push(`RESULT ${GODOT_FILES_NAME}: op=class name=${value.class} derived=${value.derivedTotal ?? value.derived.length}${value.truncated === true ? ` shown=${value.derived.length} truncated=true next_hint=raise limit (max 200) or drop recursive` : ""}${value.recursive ? " recursive=true" : " direct_only=true"}${value.head !== undefined ? " head=" + value.head : ""} registry=${value.registrySize}`);
    } else {
        const label = value.source === "generated-xml" ? "generated xml" : "script comments";
        lines.push(`doc ${value.class} (${label})${value.path !== undefined ? "\t" + value.path : ""}`);
        if (typeof value.doc === "string" && value.doc !== "") {
            lines.push(value.doc);
        } else {
            lines.push("class doc: (none — this class documents its members, see below, or has no ## comments)");
        }
        if (Array.isArray(value.members)) {
            for (const m of value.members) {
                const decl = `${m.kind} ${m.name}${m.sig ?? ""}`;
                const text = m.doc === "" ? "(no text)" : m.doc.replace(/\n/gu, " / ");
                lines.push(`${decl}${m.sig === undefined ? ": " : " — "}${text}`);
            }
        }
        const shownMembers = Array.isArray(value.members) ? value.members.length : 0;
        const totalMembers = value.membersTotal ?? shownMembers;
        lines.push(`RESULT ${GODOT_FILES_NAME}: op=doc name=${value.class} source=${value.source} members=${totalMembers}${totalMembers > shownMembers ? ` shown=${shownMembers} truncated=true next_hint=raise members_limit (max 200)` : ""}`);
    }
    return [{ type: "text", text: lines.join("\n") }];
}

function renderExe(value) {
    const lines = [];
    const slash = (p) => (typeof p === "string" ? p.replace(/\\/gu, "/") : p);
    lines.push(`editor\t${slash(value.editor) ?? "(unresolved)"}`);
    lines.push(`console\t${slash(value.console) ?? "(unresolved)"}`);
    if (Array.isArray(value.export) && value.export.length > 0) lines.push(...value.export);
    if (value.version !== undefined && value.version !== null) lines.push(`version\t${value.version}`);
    lines.push(`RESULT ${GODOT_FILES_NAME}: op=exe source=${value.source} resolved=${value.editor === null ? "false" : "true"}${value.configPath !== null ? " config=" + slash(value.configPath) : ""}`);
    return [{ type: "text", text: lines.join("\n") }];
}

function render(value) {
    if (value.op === "exe") return renderExe(value);
    if (value.op === "class" || value.op === "doc") return renderClass(value);
    const lines = [];
    if (value.op === "find") {
        if (value.count === 0) {
            const what = value.patternImplicit ? "meta papers (no pattern given; scanned .dsh/public)" : `matches for "${value.pattern}"`;
            lines.push(`EMPTY ${value.count} ${what}`);
            if (value.stateFilterUnavailable === true) {
                lines.push("note: the state filter matched nothing because no scanned paper declares a state field — drop state=, or pass include_non_paper=true");
            }
        }
        for (const r of value.results) {
            const meta = r.state !== undefined ? ` state=${r.state}` : "";
            lines.push(`${r.type}\t${r.path}${meta}`);
        }
        lines.push(`RESULT ${GODOT_FILES_NAME}: op=find n=${value.count} shown=${value.shown} pattern=${value.patternImplicit ? "(implicit meta papers)" : value.pattern} project_noise_skipped=${value.noiseFiltered} malformed_fm=${value.malformedFrontmatter}${value.truncated === true ? " truncated=true next_hint=narrow the pattern/type, or raise limit (max 200)" : ""}${value.stateFilterUnavailable === true ? " state_filter_unavailable=true" : ""}${value.count === 0 ? " next_hint=relax pattern, include_noise=true, or include_non_paper=true" : ""}`);
    } else {
        for (const r of value.results) {
            const suffix = r.reason !== undefined ? ` (${r.reason}${r.referencedBy !== undefined ? `: ${r.referencedBy.join(", ")}` : ""})` : "";
            lines.push(`${r.status.toUpperCase()} ${r.path}${suffix}`);
        }
        const blocked = value.results.filter((r) => r.status === "blocked").length;
        const skipped = value.results.filter((r) => r.status === "skipped").length;
        lines.push(`RESULT ${GODOT_FILES_NAME}: op=delete removed=${value.removed} blocked=${blocked} skipped=${skipped}${value.next_hint !== undefined ? ` next_hint=${value.next_hint}` : ""}`);
    }
    return [{ type: "text", text: lines.join("\n") }];
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// global class layer (project registry) and documentation
// ---------------------------------------------------------------------------

/** Godot's own registry of `class_name` declarations for this project. */
const CLASS_CACHE = ".godot/global_script_class_cache.cfg";
/** Where a `--doctool` dump would live when someone generates it for this project. */
const DOC_DIR = ".godot/godot-files/docs";
const MAX_ANCESTORS = 64;

/** Read the class registry; null when the project has never been imported. */
async function loadClassRegistry(root, classCache = CLASS_CACHE) {
    let text;
    try {
        text = await readFile(join(root, classCache), "utf8");
    } catch {
        return null;
    }
    const registry = new Map();
    for (const block of text.match(/\{[^{}]*\}/gu) ?? []) {
        const field = (key) => {
            const m = new RegExp(`"${key}":\\s*(?:&)?"([^"]*)"`, "u").exec(block);
            return m === null ? undefined : m[1];
        };
        const name = field("class");
        if (name === undefined) continue;
        registry.set(name, {
            class: name,
            base: field("base"),
            path: field("path"),
            language: field("language"),
            is_abstract: /"is_abstract":\s*true/u.test(block),
            is_tool: /"is_tool":\s*true/u.test(block),
        });
    }
    return registry;
}

/** res:// → absolute path under the project root. */
function resToAbs(root, resPath) {
    return resPath === undefined || !resPath.startsWith("res://") ? undefined : join(root, resPath.slice("res://".length));
}

/** Ancestor chain: project classes resolve further, an engine base stops the walk. */
function ancestorsOf(registry, name) {
    const chain = [];
    let current = registry.get(name)?.base;
    const seen = new Set([name]);
    while (current !== undefined && chain.length < MAX_ANCESTORS && !seen.has(current)) {
        seen.add(current);
        const entry = registry.get(current);
        chain.push(entry === undefined
            ? { class: current, engine: true }
            : { class: current, path: entry.path, engine: false });
        current = entry?.base;
    }
    return chain;
}

/** Direct children of a class, or the whole subtree when recursive. */
function derivedOf(registry, name, recursive) {
    const out = [];
    const queue = [name];
    const seen = new Set([name]);
    while (queue.length > 0) {
        const parent = queue.shift();
        for (const entry of registry.values()) {
            if (entry.base !== parent || seen.has(entry.class)) continue;
            seen.add(entry.class);
            out.push({ class: entry.class, path: entry.path, is_abstract: entry.is_abstract });
            if (recursive) queue.push(entry.class);
            if (!recursive) continue;
        }
        if (!recursive) break;
    }
    return out;
}

/** Class-level `##` block, i.e. the comment run that introduces `class_name`. */
function scriptDoc(text) {
    const lines = text.split(/\r?\n/u);
    const isDecl = (line) => /^\s*(?:@\w+\s+)*(?:func|var|const|signal|enum|class)\s/u.test(line);
    // Style 1: the ## run directly above class_name.
    const start = lines.findIndex((line) => /^class_name\s/u.test(line));
    if (start > 0) {
        const header = [];
        for (let i = start - 1; i >= 0 && /^##/u.test(lines[i]); i -= 1) {
            header.unshift(lines[i].replace(/^##\s?/u, ""));
        }
        if (header.length > 0) return header.join("\n").trim();
    }
    // Style 2: a top-level ## run followed by a blank line or EOF (loose class note).
    for (let i = 0; i < lines.length; i += 1) {
        if (!/^##/u.test(lines[i])) continue;
        const block = [];
        let j = i;
        while (j < lines.length && /^##/u.test(lines[j])) {
            block.push(lines[j].replace(/^##\s?/u, ""));
            j += 1;
        }
        const next = lines[j];
        if (next === undefined || next.trim() === "") return block.join("\n").trim();
        i = j;
    }
    return "";
}

/** Member docs: a `##` run immediately above a func/var/signal/enum/class line. */
/** The declaration tail a caller actually needs: params, return type, value type. */
function signatureOf(kind, rest) {
    const tail = String(rest).trim().replace(/\s*#.*$/u, "");
    if (tail === "") return "";
    if (kind === "func") {
        const match = /^\((.*?)\)\s*(?:->\s*([^{]+))?/su.exec(tail);
        if (match !== null) {
            const params = match[1].trim().replace(/\s+/gu, " ");
            const ret = (match[2] ?? "").trim().replace(/:$/u, "");
            return "(" + params + ")" + (ret === "" ? "" : " -> " + ret);
        }
    }
    if (kind === "var" || kind === "const") {
        const match = /^:\s*([^=]+)/u.exec(tail);
        if (match !== null) return ": " + match[1].trim();
    }
    if (kind === "class") {
        const match = /^extends\s+([\w.]+)/u.exec(tail);
        if (match !== null) return " extends " + match[1];
    }
    return " " + (tail.length > 80 ? tail.slice(0, 77) + "..." : tail);
}

function memberDocs(text) {
    const lines = text.split(/\r?\n/u);
    const out = [];
    for (let i = 0; i < lines.length; i += 1) {
        if (!/^\s*##/u.test(lines[i])) continue;
        const doc = [];
        let j = i;
        while (j < lines.length && /^\s*##/u.test(lines[j])) {
            doc.push(lines[j].replace(/^\s*##\s?/u, ""));
            j += 1;
        }
        const decl = /^\s*(?:static\s+|@\w+\s+)*(func|var|const|signal|enum|class)\s+([A-Za-z_][\w]*)(.*)$/u.exec(lines[j] ?? "");
        if (decl !== null) {
            const sig = signatureOf(decl[1], decl[3]);
            out.push({ kind: decl[1], name: decl[2], line: j + 1, ...(sig === "" ? {} : { sig }), doc: doc.join("\n").trim() });
        }
        i = j;
    }
    return out;
}

/** Generated class-reference XML (`--doctool`), reduced to its description text. */
/** Which of the two cache layouts holds this class, if either. */
async function xmlPathOf(root, name, docDir = DOC_DIR) {
    for (const file of [join(root, docDir, `${name}.xml`), join(root, docDir, "doc", "classes", `${name}.xml`)]) {
        try {
            await readFile(file, "utf8");
            return file;
        } catch { /* try the next layout */ }
    }
    return undefined;
}

async function xmlDoc(root, name, docDir = DOC_DIR) {
    const file = await xmlPathOf(root, name, docDir);
    if (file === undefined) return undefined;
    const text = await readFile(file, "utf8");
    const strip = (raw) => raw.replace(/<[^>]+>/gu, " ").replace(/\s+/gu, " ").trim();
    const parts = [];
    // Godot splits the prose: brief_description is the one-liner, description the body.
    for (const tag of ["brief_description", "description"]) {
        const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "u").exec(text);
        if (match === null) continue;
        const body = strip(match[1]);
        if (body !== "") parts.push(body);
    }
    return parts.length === 0 ? undefined : parts.join("\n\n");
}

async function runExe(root, opts = {}) {
    const scanRoots = defaultScanRoots([root, dirname(root)], opts.configuredScanRoots);
    const resolved = resolveGodotExe({ roots: [root, dirname(root)], configured: { exe: opts.exe, console: opts.exeConsole }, scanRoots });
    return {
        op: "exe",
        editor: resolved.editor ?? null,
        console: resolved.console ?? null,
        source: resolved.source,
        version: resolved.version ?? null,
        configPath: resolved.configPath ?? null,
        export: exportLines(resolved),
    };
}

async function runClass(args, root, opts = {}) {
    const name = typeof args.name === "string" ? args.name.trim() : "";
    if (name === "") throw new UsageError(`USAGE ${GODOT_FILES_NAME}: op=class needs name`);
    const classCache = opts.paths?.classCache ?? CLASS_CACHE;
    const registry = await loadClassRegistry(root, classCache);
    if (registry === null) throw new UsageError(`USAGE ${GODOT_FILES_NAME}: no ${classCache} — import the project in the editor once`);
    const entry = registry.get(name);
    const derived = derivedOf(registry, name, args.recursive === true);
    const derivedLimit = normalizeLimit(args.limit, opts.limits?.findDefault ?? DEFAULT_FIND_LIMIT, opts.limits?.findMax ?? MAX_FIND_LIMIT);
    if (entry === undefined && derived.length === 0) {
        // Cold start rarely remembers the exact spelling: suggest before failing.
        const needle = name.toLowerCase();
        const near = [...registry.keys()]
            .filter((key) => key.toLowerCase().includes(needle) || needle.includes(key.toLowerCase()))
            .sort((a, b) => {
                const rank = (key) => (key.toLowerCase().startsWith(needle) ? 0 : 1);
                return rank(a) - rank(b) || a.length - b.length || a.localeCompare(b);
            })
            .slice(0, 5);
        const hint = near.length > 0 ? ` — did you mean ${near.join(", ")}?` : " — nothing similar in the registry";
        throw new UsageError(`USAGE ${GODOT_FILES_NAME}: unknown global class "${name}"${hint} (project registry has ${registry.size} classes; engine classes are not listed here)`);
    }
    const source = entry?.path === undefined ? undefined : await readHead(root, entry.path, args.head, opts);
    return {
        op: "class",
        class: name,
        entry: entry ?? null,
        ancestors: entry === undefined ? [] : ancestorsOf(registry, name),
        derived: derived.slice(0, derivedLimit),
        derivedTotal: derived.length,
        truncated: derived.length > derivedLimit,
        recursive: args.recursive === true,
        ...(source === undefined ? {} : { source, head: args.head }),
        registrySize: registry.size,
    };
}

/** First `head` lines of a project script, when the caller asked for them. */
async function readHead(root, resPath, head, opts = {}) {
    if (typeof head !== "number" || head <= 0) return undefined;
    const capped = Math.min(Math.floor(head), opts.limits?.headMax ?? MAX_HEAD_LINES);
    const abs = resToAbs(root, resPath);
    if (abs === undefined) return undefined;
    try {
        return (await readFile(abs, "utf8")).split(/\r?\n/u).slice(0, capped);
    } catch {
        return undefined;
    }
}

/** Run Godot's own class-reference dump once (~1000 files) into the project cache. */
async function generateDocs(root, opts = {}) {
    const scanRoots = defaultScanRoots([root, dirname(root)], opts.configuredScanRoots);
    const resolved = resolveGodotExe({ roots: [root, dirname(root)], configured: { exe: opts.exe, console: opts.exeConsole }, scanRoots });
    const exe = resolved.console ?? resolved.editor;
    if (typeof exe !== "string") {
        return { ok: false, reason: `no Godot executable resolved (source=${resolved.source}); set GODOT_EXE or write .dsh/godot/config.json` };
    }
    const out = join(root, opts.paths?.docDir ?? DOC_DIR);
    try {
        await mkdir(out, { recursive: true });
        await new Promise((resolveRun, rejectRun) => {
            execFile(exe, ["--headless", "--doctool", out, "--quit"], {
                timeout: 180000,
                windowsHide: true,
                // Piped stdio is denied in confined environments; the file dump is the evidence.
                stdio: "ignore",
            }, (error) => (error === undefined || error === null ? resolveRun(undefined) : rejectRun(error)));
        });
    } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        return { ok: false, reason: `doctool failed: ${detail.split(root).join("<project>")}` };
    }
    return { ok: true, out };
}

/** Keep a dumped class description from flooding the context. */
const MAX_DOC_CHARS = 2000;

function capDoc(text) {
    if (typeof text !== "string" || text.length <= MAX_DOC_CHARS) return text;
    return text.slice(0, MAX_DOC_CHARS) + ` … [truncated ${text.length - MAX_DOC_CHARS} chars; ask for a narrower section]`;
}

async function runDoc(args, root, opts = {}) {
    const name = typeof args.name === "string" ? args.name.trim() : "";
    if (name === "") throw new UsageError(`USAGE ${GODOT_FILES_NAME}: op=doc needs name`);
    const docDir = opts.paths?.docDir ?? DOC_DIR;
    let fromXml = await xmlDoc(root, name, docDir);
    const xmlPath = await xmlPathOf(root, name, docDir);
    let generated;
    if (fromXml === undefined && args.generate === true) {
        generated = await generateDocs(root, opts);
        if (generated.ok) fromXml = await xmlDoc(root, name, docDir);
    }
    const registry = await loadClassRegistry(root, opts.paths?.classCache ?? CLASS_CACHE);
    const entry = registry?.get(name);
    const abs = entry?.path === undefined ? undefined : resToAbs(root, entry.path);
    let fromScript;
    let members;
    if (abs !== undefined) {
        try {
            const text = await readFile(abs, "utf8");
            fromScript = scriptDoc(text);
            if (args.members === true) members = memberDocs(text);
        } catch { /* unreadable script falls through to the xml result */ }
    }
    // A build can ship structure-only class reference (this one does): say so instead of
    // reporting "no docs", and point at the two host tools that do have an answer.
    const structureOnly = fromXml === undefined && xmlPath !== undefined;
    if (fromXml === undefined && fromScript === undefined && structureOnly) {
        throw new UsageError(`USAGE ${GODOT_FILES_NAME}: "${name}" has a class-reference entry but no prose in this build ("--doctool" dumped structure only) — for the API surface use the godot-ai MCP api_manage; for prose use web_fetch on https://docs.godotengine.org/en/stable/classes/class_${name.toLowerCase()}.html`);
    }
    if (fromXml === undefined && fromScript === undefined) {
        const why = generated !== undefined && !generated.ok ? `; generate=true failed: ${generated.reason}` : "";
        throw new UsageError(`USAGE ${GODOT_FILES_NAME}: no docs for "${name}" — pass generate=true to dump the class reference with the resolved Godot executable; engine class structure stays with the godot-ai MCP api_manage (ClassDB)${why}`);
    }
    return {
        op: "doc",
        class: name,
        source: fromXml !== undefined ? "generated-xml" : "script-##",
        doc: capDoc(fromXml ?? fromScript),
        ...(generated === undefined ? {} : { generated: generated.ok }),
        ...(members === undefined ? {} : {
            members: members.slice(0, normalizeLimit(args.members_limit, opts.limits?.membersDefault ?? DEFAULT_MEMBERS_LIMIT, opts.limits?.membersMax ?? MAX_MEMBERS_LIMIT)),
            membersTotal: members.length,
        }),
        ...(entry?.path === undefined ? {} : { path: entry.path }),
    };
}

export function createGodotFilesTool(probe, options = {}) {
    // Every tunable arrives here from the plugin config (patch config, or the Web
    // Settings overlay): the tool itself holds no hard-coded ceiling that a caller
    // cannot move. Defaults below are the last-resort values only.
    const opts = {
        limits: {
            findDefault: options.findLimit,
            findMax: options.maxFindLimit,
            membersDefault: options.membersLimit,
            membersMax: options.maxMembersLimit,
            headMax: options.maxHeadLines,
        },
        paths: {
            docDir: options.docDir,
            classCache: options.classCache,
        },
        exe: options.godotExe,
        exeConsole: options.godotExeConsole,
        configuredScanRoots: options.configuredScanRoots,
    };
    return {
        name: GODOT_FILES_NAME,
        description:
            "Godot project facts by name, without the editor: find (type-aware glob that hides Godot noise and can search .dsh/public meta papers by frontmatter state; pattern is required except when type=meta-md, which defaults to **/*.md), delete (OS recycle bin; outside-root, project.godot/.godot and res://-referenced paths are blocked with a reason), class (project global-class registry: base, ancestors, derived classes, source path, optional source head), doc (class documentation: generated class-reference XML when present, else the script's ## block). Boundary: the editor MCP owns LIVE ClassDB introspection (api_manage: properties/methods/signals/enums/inheritors of engine classes) and resource content ops (filesystem_manage); this tool owns file facts, the project class registry and documentation text. exe: the resolved Godot executable pair (env GODOT_EXE/GODOT_EXE_CONSOLE, else plugin config, else .dsh/godot/config.json, else a filesystem scan for the newest installed Godot) plus the PowerShell lines that export it.",
        parameters: {
            type: "object",
            additionalProperties: false,
            required: ["op"],
            properties: {
                op: { type: "string", enum: ["find", "delete", "class", "doc", "exe"], description: "find = type-aware glob search; delete = recycle-bin delete with guardrails; class = project global-class registry entry with ancestors and derived classes; doc = documentation text for a class" },
                name: { type: "string", description: "op=class/doc: class_name to look up (e.g. Agent, CardItem)" },
                recursive: { type: "boolean", description: "op=class: also list the whole derived subtree, not just direct children" },
                head: { type: "integer", description: "op=class: include the first N lines of the class source (capped at 200)" },
                limit: { type: "integer", description: "op=find/class: max rows to list (default 40, max 200); the RESULT line always reports the true total" },
                members_limit: { type: "integer", description: "op=doc: max members to list (default 40, max 200)" },
                members: { type: "boolean", description: "op=doc: also return per-member ## docs" },
                generate: { type: "boolean", description: "op=doc: if no class-reference XML exists, dump one with the resolved Godot executable (--headless --doctool, ~1000 files, up to 3 min)" },
                pattern: { type: "string", description: "op=find: glob relative to the project root (e.g. **/*.tscn)" },
                type: {
                    oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }],
                    description: "op=find: scene/script/csharp/resource/texture/audio/md/meta-md/other (multi-value; omit for no filter)",
                },
                state: { type: "string", enum: [...STATES], description: "op=find with type=meta-md: only papers that DECLARE a matching frontmatter state (the current library declares none, so this usually returns nothing — drop it unless you know the paper carries state)" },
                include_noise: { type: "boolean", description: "op=find: also return .uid/.import/.godot/.trash/.tmp noise" },
                include_non_paper: { type: "boolean", description: "op=find with type=meta-md: also return non-NNNN- .md files" },
                verbose: { type: "boolean", description: "op=find: include extra per-file detail" },
                path: { type: "string", description: "op=delete: single path relative to the project root" },
                paths: { type: "array", items: { type: "string" }, description: "op=delete: batch paths; the first blocked entry aborts the rest unless continue_on_block" },
                force: { type: "boolean", description: "op=delete: bypass the res:// reference check" },
                continue_on_block: { type: "boolean", description: "op=delete: keep going past a blocked entry instead of skipping the rest" },
                // `root` is deliberately NOT in the schema (H-review P0): the model may not
                // re-point the guardrails at an arbitrary root. resolveRoot is authoritative
                // (editor session project_path → project.godot walk-up); tests pass root
                // directly to execute, which the schema does not police.
            },
        },
        output: { schema: { type: "object" }, render: (_args, value) => render(value) },
        async execute(args) {
            const op = args?.op;
            if (op === "find") return runFind(args ?? {}, await resolveRoot(probe, args?.root), opts);
            if (op === "delete") return runDelete(args ?? {}, probe);
            if (op === "exe") return runExe(await resolveRoot(probe, args?.root), opts);
            if (op === "class") return runClass(args ?? {}, await resolveRoot(probe, args?.root), opts);
            if (op === "doc") return runDoc(args ?? {}, await resolveRoot(probe, args?.root), opts);
            throw new UsageError(`USAGE ${GODOT_FILES_NAME}: op must be find, delete, class, doc or exe`);
        },
    };
}
