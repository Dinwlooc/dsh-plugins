/**
 * dsh-file-ops — GDScript 成员大纲（读整形的一部分）。
 *
 * `.gd` 全文读只回成员表：成员连同**紧贴在它上方的 `##` 文档注释**一起显示，
 * 近似 Godot 编辑器自己的自动文档，看大纲就知道每个函数/属性是干什么的。
 * 整份搬自 godot-creator 的 lib/gd-outline.js（同一算法，输出逐字节一致）。
 *
 * 判定在 register.js 的 `tools/post-execute`：原生调用改 content，PTC 嵌套调用改 value
 * （PTC 下 content 不进模型上下文，程序读 value、打印什么才看到什么）。
 *
 * 安全性：显式 offset/limit 永不被整形；读不到、非文本、成员太少、不比原文省——一律原样放行。
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

export const GD_OUTLINE_DEFAULTS = Object.freeze({ enabled: true, minLines: 20, docComments: true });

/** 第 0 列才可能是成员声明；允许前置注解（@export var、@onready var、@rpc("any_peer") func）。 */
const GD_MEMBER = /^(?:@[A-Za-z_]\w*(?:\([^)]*\))?\s+)*(?:static\s+)?(class_name|extends|class|signal|enum|const|var|func)\b/;
// 一行可以叠多个注解：@export_range(0, 10) @export
const GD_ANNOTATION = /^(?:@[A-Za-z_]\w*(?:\([^)]*\))?\s*)+$/;
const GD_DOC = /^##/;

export function splitLines(text) {
    if (typeof text !== "string") return null;
    let body = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
    if (body.length === 0) return null;
    if (body.endsWith("\n")) body = body.slice(0, -1);
    return body.split("\n");
}

export function fingerprint(text) {
    if (typeof text !== "string") return null;
    return createHash("sha256").update(text, "utf8").digest("hex").slice(0, 12);
}

/** 声明的续行：多行签名（func _init( 换行、参数以逗号结尾）必须一起显示，否则大纲里是半个签名。 */
function declarationEnd(lines, start, cap = 16) {
    let end = start;
    let depth = 0;
    for (let i = start; i < lines.length && i < start + cap; i += 1) {
        const line = lines[i];
        for (const ch of line) {
            if (ch === "(" || ch === "[") depth += 1;
            else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
        }
        end = i;
        const trimmed = line.trimEnd();
        const continues = depth > 0 || trimmed.endsWith("(") || trimmed.endsWith(",");
        if (!continues) break;
        // 续行必是缩进行，或收尾的 `)`/`]`（多行签名的最后一行从第 0 列开始）。
        const next = lines[i + 1];
        if (next !== undefined && !/^\s/.test(next) && !/^[)\]]/.test(next) && !GD_ANNOTATION.test(next)) break;
    }
    return end;
}

/**
 * 收集成员条目：每条 = 紧贴上方的 `##` 注释块（可与注解行相邻）+ 声明本身（含续行）。
 * @returns {{start:number,end:number,kind:string,lines:string[]}[]|null}
 */
export function gdOutlineEntries(lines, opts = {}) {
    if (!Array.isArray(lines)) return null;
    const docComments = opts.docComments !== false;
    const entries = [];
    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        if (line.length === 0 || /^\s/.test(line)) continue;
        const match = GD_MEMBER.exec(line);
        if (match === null) continue;
        // 向上收集文档注释：中间只允许注解行，遇到空行或别的代码即停（Godot 同样只认紧贴）。
        let start = i;
        // 向上收集：连续的 ## 注释与注解行都算这一条。注解行可以单独存在（@export 换行写），
        // 也可以夹在注释与声明之间（## 说明 / @export / var hp）——两种都要并进来。
        let probe = i - 1;
        let docs = -1;
        let annotations = -1;
        while (probe >= 0) {
            const above = lines[probe];
            if (GD_DOC.test(above)) { docs = probe; probe -= 1; continue; }
            if (GD_ANNOTATION.test(above)) { annotations = probe; probe -= 1; continue; }
            break;
        }
        if (docComments && docs >= 0) start = docs;
        else if (annotations >= 0) start = annotations;
        const end = declarationEnd(lines, i);
        entries.push({ start: start + 1, end: end + 1, kind: match[1], lines: lines.slice(start, end + 1) });
        i = end;
    }
    if (entries.length < 3) return null;
    return entries;
}

export function buildGdOutlineStub({ total, sha, entries, maxEntries = 200 }) {
    const width = String(total).length + 1;
    const pad = (n) => String(n).length >= width ? String(n) : " ".repeat(width - String(n).length) + String(n);
    const shown = entries.slice(0, maxEntries);
    const out = ["[file-ops outline] Partial map, NOT file text: " + total + "-line GDScript file, " + entries.length + " members (doc comments included), sha256:" + sha];
    for (let i = 0; i < shown.length; i += 1) {
        const entry = shown[i];
        // 注释块不截断：需求是"成员和它所有的 ## 注释都显示"。整体体积由 never-worse 兜底。
        const block = entry.lines;
        const indent = " ".repeat(width * 2 + 3);
        out.push(pad(entry.start) + "-" + pad(entry.end) + ": " + block[0]);
        for (let k = 1; k < block.length; k += 1) out.push(indent + block[k]);
    }
    if (entries.length > shown.length) out.push("  ... " + (entries.length - shown.length) + " more members omitted; the file ends at line " + total);
    out.push("Read one member by its line range (offset/limit) instead of the whole file.");
    return out.join("\n");
}

/** 把大纲装成 read 的 value（PTC 路径）：逐键符合 output schema，totalLines 保真实行数。 */
export function shapedReadValue(result, stub, fallbackTotal) {
    const base = result?.value;
    if (base === null || typeof base !== "object" || !Array.isArray(base.lines)) return null;
    if (typeof base.path !== "string") return null;
    const stubLines = stub.split("\n");
    return {
        path: base.path,
        offset: 1,
        lines: stubLines.map((text, index) => ({ number: index + 1, text })),
        totalLines: Number.isInteger(base.totalLines) && base.totalLines > 0 ? base.totalLines : fallbackTotal,
    };
}

function contentOf(decision, result) {
    const fromDecision = decision?.content;
    if (Array.isArray(fromDecision) && fromDecision.length > 0) return fromDecision;
    const fromResult = result?.content;
    if (Array.isArray(fromResult) && fromResult.length > 0) return fromResult;
    return [];
}

function textOf(decision, result) {
    for (const block of contentOf(decision, result)) {
        if (block !== null && typeof block === "object" && block.type === "text" && typeof block.text === "string") return block.text;
    }
    return null;
}

function resolveAgainst(agent, rawPath) {
    try {
        if (path.isAbsolute(rawPath)) return path.normalize(rawPath);
        const base = agent?.session?.header?.cwd;
        if (typeof base !== "string" || base.length === 0) return null;
        return path.resolve(base, rawPath);
    } catch {
        return null;
    }
}

