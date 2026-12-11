// dsh-meta-tools · describe augmentation (local divergence, not vendored).
//
// Some registered tools carry no parameter schema at all (external MCP servers
// whose inputSchema never reaches the registry). The host renders their
// declaration body as `unknown;`, so tool_describe hands the model a block it
// cannot call. This layer derives a call skeleton from the tool's OWN
// description text and attaches it as `derived`.
//
// Contract: additive and inert. A declaration that already carries a typed
// body is returned untouched, and a description with no recognizable shape
// returns the input untouched — no field is ever removed or rewritten.
/** @module dsh-tool-search/describe-augment */
/** Declaration body the host emits when the registry holds no parameter schema. */
const UNKNOWN_BODY = /:\s*unknown;\s*$/m;
/** The MCP convention every multi-op tool states in its description. */
const CANONICAL_CALL = /Canonical call shape:\s*`{1,2}([^`]+)`{1,2}/;
const RESOURCE_FORM = /Resource form:\s*`{1,2}([^`]+)`{1,2}/;
const OP_BULLET = /[\u2022*-]\s*`?([a-z][a-z0-9_]*)`?\s*\(/g;
/** Upper bound on enumerated ops; a longer list is truncated, not rejected. */
const MAX_OPS = 40;
/**
 * Read the call shape a description states, when it states one.
 * @param description - the tool description as the registry carries it.
 * @returns the derived fields, or `undefined` when nothing is recognizable.
 */
export function deriveFromDescription(description) {
    if (typeof description !== 'string' || description === '')
        return undefined;
    const canonical = CANONICAL_CALL.exec(description)?.[1]?.trim();
    const resource = RESOURCE_FORM.exec(description)?.[1]?.trim();
    const ops = [];
    for (const match of description.matchAll(OP_BULLET)) {
        const op = match[1];
        if (!ops.includes(op))
            ops.push(op);
        if (ops.length >= MAX_OPS)
            break;
    }
    if (canonical === undefined && resource === undefined && ops.length === 0)
        return undefined;
    const derived = { source: 'description' };
    if (canonical !== undefined)
        derived.canonicalCall = canonical;
    if (ops.length > 0)
        derived.ops = ops;
    if (resource !== undefined)
        derived.resourceForm = resource;
    return derived;
}
/**
 * Attach `derived` to a described tool whose declaration body is `unknown;`.
 * @param described - the `{ name, description, declaration }` payload.
 * @returns the same payload with `derived`, or the input unchanged.
 */
export function augmentDescribed(described) {
    if (described === null || typeof described !== 'object')
        return described;
    if (typeof described.declaration !== 'string' || !UNKNOWN_BODY.test(described.declaration))
        return described;
    const derived = deriveFromDescription(described.description);
    if (derived === undefined)
        return described;
    return { ...described, derived };
}
