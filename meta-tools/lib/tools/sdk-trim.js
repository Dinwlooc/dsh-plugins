// dsh-meta-tools · declaration surgery for strict `ptc` scopes.
//
// WHY: in a `ptc` scope the host collapses the public tool table to the `run_code`
// transport (`ctx.tools.getAll(scope)` answers [run_code], `get()` answers undefined),
// so the engine cannot enumerate what it should defer. The generated `tools:sdk` text
// is then the ONLY complete carrier of the surface. This module trims that text in
// place: it keeps the declared core plus the bridge, and drops every other member from
// the two generated interfaces. Text surgery, not re-rendering - re-rendering needs the
// schemas the host withholds.
/** A top-level member: two-space indent, optional `?`, quoted names allowed. */
const MEMBER = /^ {2}(?:"([^"]+)"|'([^']+)'|([A-Za-z_][A-Za-z0-9_]*))\??\s*:/;
const ARGS_HEADER = "interface ToolArgsMap {";
const OUTPUT_HEADER = "interface ToolOutputMap {";
/** Count opening minus closing braces on one line (comments are not expected here). */
function braceDelta(line) {
    let delta = 0;
    for (const ch of line) {
        if (ch === "{") delta += 1;
        else if (ch === "}") delta -= 1;
    }
    return delta;
}
/** Index of the line closing the interface whose header sits at `headerIndex`. */
function closeIndex(lines, headerIndex) {
    let depth = 0;
    for (let i = headerIndex; i < lines.length; i += 1) {
        depth += braceDelta(lines[i]);
        if (depth === 0 && i > headerIndex) return i;
    }
    return -1;
}
/** Index of the first line of the block that starts at `memberIndex`. */
function blockEnd(lines, memberIndex, limit) {
    let depth = braceDelta(lines[memberIndex]);
    if (depth === 0 && /;\s*$/.test(lines[memberIndex])) return memberIndex;
    for (let i = memberIndex + 1; i < limit; i += 1) {
        depth += braceDelta(lines[i]);
        if (depth === 0 && /;\s*$/.test(lines[i])) return i;
    }
    return -1;
}
/** Walk one interface and return its top-level members as {name, from, to}. */
function membersOf(lines, headerIndex, closeAt) {
    const members = [];
    for (let i = headerIndex + 1; i < closeAt; i += 1) {
        const match = MEMBER.exec(lines[i]);
        if (match === null) continue;
        const to = blockEnd(lines, i, closeAt);
        if (to < 0) return undefined;
        // A doc comment (single- or multi-line) directly above belongs to it.
        let from = i;
        const previous = lines[i - 1];
        if (previous !== undefined && previous.trimEnd().endsWith("*/")) {
            let start = i - 1;
            while (start > headerIndex && !lines[start].includes("/*")) start -= 1;
            if (start > headerIndex && lines[start].includes("/*")) from = start;
        }
        members.push({ name: match[1] ?? match[2] ?? match[3], from, to, declLine: i });
        i = to;
    }
    return members;
}
/** Trim one generated interface; undefined when the text does not look like one. */
function trimInterface(text, header, keep, removed) {
    const lines = text.split("\n");
    const headerIndex = lines.findIndex((line) => line === header);
    if (headerIndex < 0) return undefined;
    const closeAt = closeIndex(lines, headerIndex);
    if (closeAt < 0) return undefined;
    const members = membersOf(lines, headerIndex, closeAt);
    if (members === undefined || members.length === 0) return undefined;
    const kept = new Set();
    const out = [...lines];
    for (let i = members.length - 1; i >= 0; i -= 1) {
        const member = members[i];
        if (keep.has(member.name)) { kept.add(member.name); continue; }
        out.splice(member.from, member.to - member.from + 1);
        removed.count += 1;
    }
    return { text: out.join("\n"), kept };
}
/**
 * Thin the generated `tools:sdk` body down to `keepNames`.
 * @param text - the settled `tools:sdk` section text.
 * @param keepNames - tool names that must stay declared.
 * @returns `{text, removed, kept}`, or undefined when the text is not recognizable
 *   (caller keeps the original: a format change degrades to no trimming).
 */
export function trimSdkDeclarations(text, keepNames) {
    if (typeof text !== "string" || text === "") return undefined;
    const removed = { count: 0 };
    const args = trimInterface(text, ARGS_HEADER, keepNames, removed);
    if (args === undefined) return undefined;
    const outputs = trimInterface(args.text, OUTPUT_HEADER, keepNames, removed);
    if (outputs === undefined) return undefined;
    const keptArgs = args.kept;
    const keptOut = outputs.kept;
    const kept = [...keptArgs].filter((name) => keptOut.has(name));
    return { text: outputs.text, removed: removed.count, kept };
}
/**
 * Parse the generated declarations into catalog rows: name, one-line description,
 * and the raw declaration block (the only schema carrier a `ptc` scope exposes).
 * @param text - the settled `tools:sdk` section text.
 * @returns rows in declaration order, or undefined when the text is not recognizable.
 */
export function parseSdkDeclarations(text) {
    if (typeof text !== "string" || text === "") return undefined;
    const lines = text.split("\n");
    const headerIndex = lines.findIndex((line) => line === ARGS_HEADER);
    if (headerIndex < 0) return undefined;
    const closeAt = closeIndex(lines, headerIndex);
    if (closeAt < 0) return undefined;
    const members = membersOf(lines, headerIndex, closeAt);
    if (members === undefined || members.length === 0) return undefined;
    return members.map((member) => {
        const docLines = member.declLine > member.from ? lines.slice(member.from, member.declLine) : [];
        const description = docLines
            .map(line => line.replace(/^\s*\/\*\*?/, "").replace(/\*\/\s*$/, "").replace(/^\s*\*\s?/, ""))
            .join(" ").replace(/\s+/g, " ").trim();
        const block = lines.slice(member.from, member.to + 1).join("\n");
        return { name: member.name, description, declaration: block };
    });
}
