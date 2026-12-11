/**
 * Seat registry — .dsh/meta/seats/<id>/.
 *
 * One seat = one expert role dispatched as a child agent (review, aesthetic, ...).
 *   seat.json  { id, description, provider, model, reasoning_effort?, role?, tools?, think?, template }
 *   SEAT.md    the seat body, delivered by the dispatcher INSIDE the task prompt
 *
 * Registration is the file system, so a fresh session discovers seats with one
 * meta_route call. Invalid entries are skipped, never thrown; the registry binds
 * no seat body into the prompt (the dispatcher owns delivery).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ID_RE = /^[a-z][a-z0-9-]{0,31}$/;
const TEMPLATE_RE = /^[\w.-]+\.md$/i;
const ROLE_RE = /^(leader|worker|expert)$/;
const TOOL_NAME_RE = /^[a-z][a-z0-9_-]{0,40}$/;

function isFile(abs) {
    try { return statSync(abs).isFile(); } catch { return false; }
}

/**
 * List registered seats, live from disk.
 * @param {string} libRootAbs absolute .dsh root
 * @returns {Array<{id,description,provider,model,reasoning_effort?,role?,tools?,think?,template,present}>}
 */
export function listSeats(libRootAbs) {
    const dir = join(libRootAbs, "meta", "seats");
    let names;
    try {
        names = readdirSync(dir, { withFileTypes: true })
            .filter((e) => e.isDirectory() && ID_RE.test(e.name))
            .map((e) => e.name)
            .sort();
    } catch {
        return [];
    }
    const seats = [];
    for (const id of names) {
        let meta;
        try {
            meta = JSON.parse(readFileSync(join(dir, id, "seat.json"), "utf8"));
        } catch {
            continue;
        }
        if (meta === null || typeof meta !== "object" || Array.isArray(meta)) continue;
        if (typeof meta.provider !== "string" || typeof meta.model !== "string") continue;
        if (meta.provider === "" || meta.model === "") continue;
        if (meta.id !== undefined && meta.id !== id) continue;
        const template = typeof meta.template === "string" && TEMPLATE_RE.test(meta.template) ? meta.template : "SEAT.md";
        const seat = {
            id,
            description: typeof meta.description === "string" ? meta.description : "",
            provider: meta.provider,
            model: meta.model,
            template: ".dsh/meta/seats/" + id + "/" + template,
            present: isFile(join(dir, id, template)),
        };
        if (typeof meta.reasoning_effort === "string" && meta.reasoning_effort !== "") seat.reasoning_effort = meta.reasoning_effort;
        // OWLE fields are optional and presence-only: an invalid value reads as
        // "not provided" and drops just that field, never the whole seat.
        //   role   - leader | worker | expert; anything else is ignored.
        if (typeof meta.role === "string" && ROLE_RE.test(meta.role)) seat.role = meta.role;
        //   tools  - STRING ARRAY naming the Worker's tool WHITELIST: it means
        //            "only these tools are exposed", NOT "disable these tools".
        //            Non-array (even a lone string) -> not provided; invalid
        //            entries are filtered out; an empty result -> not provided.
        if (Array.isArray(meta.tools)) {
            const tools = meta.tools.filter((t) => typeof t === "string" && TOOL_NAME_RE.test(t));
            if (tools.length > 0) seat.tools = tools;
        }
        //   think  - boolean; false closes thinking (reasoning effort off) for
        //            the seat. Non-boolean -> not provided.
        if (typeof meta.think === "boolean") seat.think = meta.think;
        seats.push(seat);
    }
    return seats;
}

/**
 * Read one seat's metadata and body.
 * @param {string} libRootAbs absolute .dsh root
 * @param {string} id seat id
 * @returns {{meta, text}|null}
 */
export function readSeat(libRootAbs, id) {
    if (typeof id !== "string" || !ID_RE.test(id)) return null;
    const found = listSeats(libRootAbs).find((s) => s.id === id);
    if (!found || !found.present) return null;
    const abs = join(libRootAbs, "meta", "seats", id, found.template.split("/").pop());
    if (!existsSync(abs)) return null;
    try {
        return { meta: found, text: readFileSync(abs, "utf8").replace(/^\uFEFF+/, "") };
    } catch {
        return null;
    }
}

export const SEAT_ID_RE = ID_RE;
