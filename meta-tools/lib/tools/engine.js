// Vendored from dsh-tool-search 0.1.8 with updates absorbed from upstream main 0.1.20 (MIT, author Letter2025).
// Upstream: https://github.com/Letter2025/dsh-tool-search — see ../LICENSE.upstream.
// Local divergence: the session-frozen manifest lives in ../tool-search.js; the
// run_code/tool_call assembly rule and the live status view are kept in this file.
import { snapshotCatalog, describeTool, buildCatalogView } from "./catalog.js";
import { FORCED_EAGER, groupFor } from "./groups.js";
import { BRIDGE_NAMES } from "./bridge.js";
import { keywordSearch, searchCatalog } from "./matcher.js";
import { applyDisclosure, budgetFor, computeDisclosure, computeTier, withManifest } from "./disclosure.js";
import { PTC_TRANSPORT_TOOL, isPtcOnlyAssembly, transportNamesIn, withoutPtcUndeclared } from "./ptc.js";
import { applySdkSection, PTC_MANIFEST_HEADER, SDK_SECTION, sdkSchemas } from "./sdk.js";
import { parseSdkDeclarations, trimSdkDeclarations } from "./sdk-trim.js";
import { estimateTokens } from "./catalog.js";
import { buildGroupedManifest } from "./groups.js";
import { validateGroups } from "./groups.js";
import { ShadowStore } from "./shadow.js";
import { augmentDescribed } from "./describe-augment.js";
/** Lock key: session identity survives a fresh Agent wrapper; fall back to object identity. */
function lockKey(agent) {
    if (agent === undefined || agent === null) return agent;
    return agent?.session?.id ?? agent?.id ?? agent;
}
/** Extract the last non-empty user text from a session, or `''` when none. */
function lastUserText(session) {
    const derive = session.deriveMessages;
    if (derive === undefined)
        return '';
    const messages = derive.call(session);
    for (let i = messages.length - 1; i >= 0; i -= 1) {
        const message = messages[i];
        if (message?.role !== 'user')
            continue;
        const content = message.content;
        if (!Array.isArray(content))
            continue;
        for (let j = content.length - 1; j >= 0; j -= 1) {
            const block = content[j];
            if (block?.type === 'text' && typeof block.text === 'string' && block.text.trim() !== '') {
                return block.text;
            }
        }
    }
    return '';
}
function errorMessage(error) {
    if (error instanceof Error)
        return error.message;
    return String(error);
}
/** The agent behind a scope key, when the runtime supplied one. */
function agentOf(scope) {
    if (scope === undefined || scope === null)
        return undefined;
    const candidate = scope;
    return candidate.session !== undefined ? scope : undefined;
}
/** The session workspace of an agent, when the session carries one. */
function cwdOf(agent) {
    return agent?.session.header.cwd;
}
/** Whether an installed deny list already matches a freshly computed one. */
function sameNames(current, next) {
    if (current === undefined || current.length !== next.length)
        return false;
    const installed = new Set(current);
    return next.every(name => installed.has(name));
}
/**
 * Local rule: an assembly that declares `run_code` must not carry `tool_call`.
 * The PTC executor owns dispatch as a batch, so a nested call can never succeed;
 * the name is removed from the native table and from the `tools:sdk` declarations.
 * @param assembly - the settled assembly.
 * @returns the assembly without the parts this plugin controls.
 */
function withoutToolCall(assembly) {
    const tools = Array.isArray(assembly.tools) ? assembly.tools.filter(tool => tool?.name !== 'tool_call') : assembly.tools;
    const sections = Array.isArray(assembly.sections) ? assembly.sections.map((entry) => {
        if (!entry || entry.name !== SDK_SECTION || typeof entry.text !== 'string') return entry;
        const parsed = parseSdkDeclarations(entry.text);
        if (parsed === undefined) return entry;
        const keep = new Set(parsed.map(item => item.name).filter(name => name !== 'tool_call'));
        const result = trimSdkDeclarations(entry.text, keep);
        return result === undefined || result.removed === 0 ? entry : { ...entry, text: result.text };
    }) : assembly.sections;
    return { ...assembly, tools, sections };
}
/**
 * The dsh-tool-search engine: resolves runtime config, computes the slimmed
 * model-visible tool surface per assembly, serves the bridge and setup tools,
 * and maintains the per-session warm set that dynamically injects discovered
 * tools back into the visible context. One instance per plugin load.
 */
export class ToolSearchEngine {
    ctx;
    config;
    store;
    /** Session id → tool name → last-use sequence (warm set, LRU-bounded). */
    /** Session key → parsed `tools:sdk` catalog (strict `ptc` scopes only). */
    ptcCatalog = new Map();
    warm = new Map();
    /** Workspace shadow configs, mtime-cached (see ./shadow.js). */
    /** Skill gate (lib/skill-visibility.js): packaged groups stay hidden until their skill loads. */
    skillGate = undefined;
    shadowStore = new ShadowStore();
    /** Sessions whose preload already ran. */
    preloadedSessions = new Set();
    warmSeq = 0;
    /**
     * Agent-scoped restrictions (dsh 0.3.0+): tool declarations come from the
     * host's per-agent provider, so deferred tools are hidden by restricting
     * the agent's own scope rather than by rewriting an assembly table.
     */
    mounts = new Map();
    /** Raw catalog rows per mounted agent, captured before its restriction lands. */
    mountedRows = new Map();
    /** Agents whose catalog is served from a strict `ptc` SDK section. */
    ptcAgents = new Set();
    /** Last disclosed surface per mounted agent (names kept callable). */
    lastAllowed = new Map();
    /** Agent-scoped frozen allow sets (session-frozen face, see ../tool-search.js). */
    locks = new Map();
    /** Last disclosed face per agent (seat eager override). */
    faces = new Map();
    /** Assembly mode per agent (runCode, bridges, transport). */
    modes = new Map();
    /** In-flight mount promises per agent. */
    mounting = new Map();
    /** Nesting depth of the engine's own restrict()/dispose calls. */
    quiet = 0;
    constructor(ctx, config, store) {
        this.ctx = ctx;
        this.config = config;
        this.store = store;
        this.shadowStore = new ShadowStore((message) => {
            try {
                ctx.logger?.warn?.(message);
            }
            catch { /* logging is best-effort */ }
        });
    }
    /** Mount one agent: capture its full catalog and install its restriction. */
    async mountAgent(agent) {
        if (agent === undefined) return;
        const pending = this.mounting.get(agent);
        if (pending !== undefined) return pending;
        const task = this.remount(agent).finally(() => {
            if (this.mounting.get(agent) === task) this.mounting.delete(agent);
        });
        this.mounting.set(agent, task);
        return task;
    }
    /** Whether an agent is already mounted (restriction or catalog snapshot). */
    isMounted(agent) {
        return agent !== undefined && (this.mounts.has(agent) || this.mountedRows.has(agent) || this.ptcAgents.has(agent));
    }
    /** Lift one agent's restriction and forget its state. */
    unmountAgent(agent) {
        this.clearRestriction(agent);
        this.mountedRows.delete(agent);
        this.ptcAgents.delete(agent);
        this.lastAllowed.delete(lockKey(agent));
        this.locks.delete(lockKey(agent));
        this.faces.delete(agent);
        this.modes.delete(agent);
        this.mounting.delete(agent);
    }
    /** Re-read every mounted agent's catalog and reinstall its restriction. */
    async refreshAgents() {
        if (this.quiet > 0)
            return;
        const agents = new Set([...this.mountedRows.keys(), ...this.mounts.keys()]);
        for (const agent of agents) {
            if (!this.ptcAgents.has(agent))
                await this.remount(agent);
        }
    }
    /** Re-read one agent's catalog and reinstall its restriction. */
    async remount(agent) {
        if (agent === undefined || this.ptcAgents.has(agent))
            return;
        this.clearRestriction(agent);
        const runtime = await this.store.resolve(this.config.configScope, cwdOf(agent));
        const groups = runtime.config.groups ?? [];
        this.mountedRows.set(agent, this.catalogSnapshot(agent, groups));
        const rows = this.mountedRows.get(agent) ?? [];
        const key = lockKey(agent);
        if (this.locks.has(key)) {
            this.installRestriction(agent, rows, this.locks.get(key));
            return;
        }
        const entries = await this.visibleEntries(agent, rows);
        const face = this.faces.get(agent);
        const mode = this.modes.get(agent);
        const decision = await this.decide(agent, entries, runtime.config, face, mode?.bridges ?? new Set(BRIDGE_NAMES), mode?.transport ?? []);
        if (decision === undefined) {
            this.clearRestriction(agent);
            return;
        }
        this.lastAllowed.set(lockKey(agent), decision.allowed);
        this.installRestriction(agent, rows, decision.allowed);
    }
    /**
     * The catalog entries visible to a workspace: the live registry minus the
     * workspace's shadow set. Every discovery path (manifest, search, describe,
     * catalog view) goes through here, so a shadowed tool has no discoverable
     * surface even though it stays registered.
     * @param agent - the calling agent (drives the workspace).
     * @param groups - grouping used by the catalog snapshot.
     * @returns the filtered catalog entries.
     */
    async entriesFor(agent, groups) {
        return this.visibleEntries(agent, this.catalogFor(agent, groups));
    }
    /**
     * Apply the workspace shadow set and the skill gate to raw catalog rows.
     * @param agent - the calling agent.
     * @param entries - raw catalog rows.
     * @returns the discoverable rows.
     */
    async visibleEntries(agent, entries) {
        const shadow = await this.shadowStore.resolve(cwdOf(agent));
        const gate = this.skillGate;
        return entries.filter((entry) => {
            if (shadow.patterns.length > 0 && shadow.has(entry.name)) return false;
            if (gate !== undefined && gate.isHidden(entry.name, agent)) return false;
            return true;
        });
    }
    /**
     * Raw catalog rows for one agent: the parsed SDK declarations of a strict
     * `ptc` scope, else the mounted snapshot, else the live registry.
     */
    catalogFor(agent, groups) {
        if (agent !== undefined) {
            const parsed = this.ptcEntriesFor(agent);
            if (parsed !== undefined)
                return parsed.map(entry => ({ name: entry.name, description: entry.description, parameters: entry.parameters, declaration: entry.declaration, group: groupFor(entry.name, groups) }));
            const cached = this.mountedRows.get(agent);
            if (cached !== undefined)
                return cached;
        }
        return this.catalogSnapshot(agent, groups);
    }
    /** Snapshot one scope's live catalog, leaving the PTC transport out. */
    catalogSnapshot(agent, groups) {
        const live = this.ctx.tools.getAll(agent ?? undefined);
        // A strict `ptc` scope answers [run_code] for every listing call, so the parsed
        // declarations stand in for the registry there (see recordPtcCatalog).
        if (Array.isArray(live) && live.length <= 1) {
            const parsed = this.ptcEntriesFor(agent);
            if (parsed !== undefined)
                return parsed.map(entry => ({ name: entry.name, description: entry.description, parameters: entry.parameters, declaration: entry.declaration, group: groupFor(entry.name, groups) }));
        }
        return snapshotCatalog(Array.isArray(live) ? live : [], groups).filter(row => row.name !== PTC_TRANSPORT_TOOL);
    }
    /** Whether a tool belongs to the catalog (raw rows, so restricted names still count). */
    hasTool(name, scope) {
        const agent = agentOf(scope);
        try {
            return this.catalogFor(agent, []).some(entry => entry.name === name);
        }
        catch {
            return false;
        }
    }
    /** Whether this agent's scope is strict `ptc`. */
    isPtcAgent(agent) {
        return agent !== undefined && this.ptcAgents.has(agent);
    }
    /**
     * Whether a tool is shadowed for this agent's workspace.
     * @param name - the tool name.
     * @param agent - the calling agent.
     * @returns true when the workspace shadow set or the skill gate hides the name.
     */
    async isShadowed(name, agent) {
        if (this.skillGate !== undefined && this.skillGate.isHidden(name, agent)) return true;
        const shadow = await this.shadowStore.resolve(cwdOf(agent));
        return shadow.patterns.length > 0 && shadow.has(name);
    }
    /**
     * Transform one settled assembly: replace `assembly.tools` with the eager core,
     * for that same surface, and append the tiered manifest as a runtime context
     * (sections may be clobbered by a complete prompt; contexts survive). A strict
     * `ptc` scope keeps its collapsed tool table — the `run_code` transport — and
     * is slimmed through the SDK section instead. Tier 0 returns the assembly
     * untouched. Idempotent: the catalog is re-read from the registry on every
     * call.
     * @param assembly - the settled assembly from the waterfall chain.
     * @param scope - the calling agent (or undefined for the global view).
     * @returns the transformed assembly.
     */
    async assemble(assembly, scope, face) {
        // A strict `ptc` scope owns its tool table: `dsh-tools` collapses it to the
        // `run_code` transport and moves every declaration into `tools:sdk`.
        // Replacing the table would delete `run_code` from the prompt, so that path
        // keeps the table and slims the declarations instead.
        const ptc = isPtcOnlyAssembly(assembly);
        // Local policy (2026-12-13): `tool_call` cannot dispatch inside `run_code`, so an
        // assembly that declares the transport must not carry it — not only a strict `ptc`
        // scope. Without `run_code` it stays: there it is the only dispatch path.
        const runCode = ptc || transportNamesIn(assembly).length > 0;
        const base = runCode ? withoutToolCall(assembly) : assembly;
        const bridges = runCode ? new Set([...BRIDGE_NAMES].filter(name => name !== 'tool_call')) : new Set(BRIDGE_NAMES);
        const agent = agentOf(scope);
        if (ptc && agent !== undefined) {
            this.ptcAgents.add(agent);
            this.clearRestriction(agent);
            this.mountedRows.delete(agent);
        }
        const runtime = await this.store.resolve(this.config.configScope, cwdOf(agent));
        const groups = runtime.config.groups ?? [];
        if (ptc) {
            try { this.recordPtcCatalog(agent, base); } catch { /* a broken catalog must not fail the turn */ }
        }
        if (agent !== undefined) {
            this.faces.set(agent, face);
            this.modes.set(agent, { runCode, bridges, transport: transportNamesIn(base) });
        }
        const catalog = await this.entriesFor(agent, groups);
        // Controlled unlock refresh narrows the catalog to the frozen baseline plus the
        // newly revealed SKILL groups, so drift accumulated before the unlock is not absorbed.
        const bounded = face !== undefined && face.visibleNames !== undefined
            ? catalog.filter(entry => face.visibleNames.has(entry.name))
            : catalog;
        const entries = runCode ? bounded.filter(entry => entry.name !== 'tool_call') : bounded;
        const transport = transportNamesIn(base);
        const eager = face !== undefined && face.eager !== undefined
            ? new Set([...face.eager, ...this.warmNamesFor(agent)])
            : await this.eagerNames(agent, entries, runtime.config, transport);
        // A `ptc` scope hides the rest of the surface from every listing call, so the
        // generated declarations are the only place the deferred set can be trimmed.
        if (ptc && entries.length <= 1) {
            const trimmed = this.trimPtcDeclarations(base, eager);
            if (trimmed !== undefined) return trimmed;
        }
        const decision = await this.decide(agent, entries, runtime.config, face, bridges, transport, eager, ptc ? PTC_MANIFEST_HEADER : undefined);
        if (decision === undefined) {
            if (agent !== undefined && !ptc) this.clearRestriction(agent);
            return base;
        }
        const { disclosure } = decision;
        const declared = sdkSchemas(disclosure.tools, name => this.ctx.tools.get(name, agent ?? undefined)?.output?.schema);
        if (ptc) {
            // The declarations ARE the surface here: trim them in place, then keep the
            // deferred set discoverable through the tiered manifest, exactly as the
            // native path does with the tool table.
            return withManifest(this.trimPtcDeclarations(base, eager) ?? base, face !== undefined && face.manifest === false ? "" : disclosure.manifest);
        }
        if (agent !== undefined) {
            this.lastAllowed.set(lockKey(agent), decision.allowed);
            if (this.isPtcAgent(agent))
                this.clearRestriction(agent);
            else if (this.mountedRows.has(agent))
                this.installRestriction(agent, this.mountedRows.get(agent), this.locks.get(lockKey(agent)) ?? decision.allowed);
            else
                this.clearRestriction(agent);
        }
        const ownsTable = Array.isArray(base.tools);
        const next = ownsTable ? applyDisclosure(base, disclosure) : withManifest(base, disclosure.manifest);
        return applySdkSection(next, declared);
    }
    /**
     * Decide one agent's disclosed surface, or undefined when the surface stays whole.
     */
    async decide(agent, entries, runtime, face, bridges = new Set(BRIDGE_NAMES), transport = [], eagerOverride = undefined, header = undefined) {
        if (this.config.enabled === 'off')
            return undefined;
        const eager = eagerOverride ?? (face !== undefined && face.eager !== undefined
            ? new Set([...face.eager, ...this.warmNamesFor(agent)])
            : await this.eagerNames(agent, entries, runtime, transport));
        const deferred = entries.filter(entry => !eager.has(entry.name));
        if (deferred.length === 0)
            return undefined;
        const forced = this.config.enabled === 'on';
        if (!forced && entries.length <= this.config.minCatalogSize)
            return undefined;
        const budget = budgetFor(this.config.thresholdPct, this.config.contextWindow, this.config.listingMaxTokens);
        const computedTier = computeTier({
            catalogSize: entries.length,
            deferredSize: deferred.length,
            manifestTokens: estimateTokens(buildGroupedManifest(deferred, 'full')),
            namesOnlyTokens: estimateTokens(buildGroupedManifest(deferred, 'names')),
            budget,
            minCatalogSize: this.config.minCatalogSize,
            forced,
        });
        // Local policy (Owner 2026-11-05): every known tool STAYS listed by name and only
        // its accurate schema is masked — tier 3 (group summary) drops names, so cap at 2.
        // Schemas come back on demand through tool_describe; the face itself is frozen
        // per session by ../tool-search.js.
        const tier = Math.min(computedTier, 2);
        if (tier === 0)
            return undefined;
        const disclosure = computeDisclosure(entries, eager, bridges, tier, header);
        return { tier, disclosure, allowed: new Set(disclosure.tools.map(tool => tool.name)) };
    }
    /** Lock the current disclosed allow set for one agent (session-frozen face). */
    lockAgent(agent) {
        if (agent === undefined) return;
        const key = lockKey(agent);
        const allowed = this.lastAllowed.get(key);
        if (allowed === undefined) return;
        this.locks.set(key, new Set(allowed));
    }
    /** Release one agent's frozen allow set (controlled face refresh after a SKILL unlock). */
    clearLock(agent) {
        if (agent === undefined) return;
        const key = lockKey(agent);
        this.locks.delete(key);
        this.lastAllowed.delete(key);
    }
    /** Deny this agent's deferred tools on its own scope. */
    installRestriction(agent, rows, allowed) {
        if (agent === undefined || !this.mountedRows.has(agent) || this.isPtcAgent(agent)) return;
        const restrict = agent?.ctx?.tools?.restrict;
        if (typeof restrict !== 'function') return;
        let global;
        try { global = new Set(this.ctx.tools.getAll().map(tool => tool.name)); } catch { global = undefined; }
        const deny = rows
            .filter(entry => !allowed.has(entry.name) && entry.name !== PTC_TRANSPORT_TOOL && (global === undefined || global.has(entry.name)))
            .map(entry => entry.name);
        if (sameNames(this.mounts.get(agent)?.deny, deny))
            return;
        this.clearRestriction(agent);
        if (deny.length === 0)
            return;
        this.restoreRestriction(agent, deny);
    }
    /** Install one deny restriction for an agent, replacing any prior one. */
    restoreRestriction(agent, deny) {
        this.clearRestriction(agent);
        this.quiet += 1;
        try {
            this.mounts.set(agent, { dispose: agent.ctx.tools.restrict({ deny: [...deny] }), deny: [...deny] });
        }
        finally {
            this.quiet -= 1;
        }
    }
    /** Lift this agent's restriction, if one is installed. */
    clearRestriction(agent) {
        if (agent === undefined) return;
        const mount = this.mounts.get(agent);
        if (mount === undefined) return;
        this.mounts.delete(agent);
        this.quiet += 1;
        try { mount.dispose(); }
        finally { this.quiet -= 1; }
    }
    /** Run a deferred dispatch with the agent's restriction lifted. */
    async withDeferredVisible(agent, run) {
        const mount = agent === undefined ? undefined : this.mounts.get(agent);
        if (agent === undefined || mount === undefined) return run();
        this.clearRestriction(agent);
        try { return await run(); }
        finally { this.restoreRestriction(agent, mount.deny); }
    }
    /** Lift every restriction and forget all per-agent state. */
    dispose() {
        for (const agent of [...this.mounts.keys()]) this.clearRestriction(agent);
        this.mountedRows.clear();
        this.ptcAgents.clear();
        this.lastAllowed.clear();
        this.locks.clear();
        this.faces.clear();
        this.modes.clear();
        this.mounting.clear();
        this.warm.clear();
        this.preloadedSessions.clear();
    }
    /** Parse and remember the `ptc` declarations: the only catalog a strict scope exposes. */
    recordPtcCatalog(agent, assembly) {
        const section = (assembly.sections ?? []).find(entry => entry && entry.name === SDK_SECTION);
        if (section === undefined || typeof section.text !== 'string') return undefined;
        const parsed = parseSdkDeclarations(section.text);
        if (parsed === undefined || parsed.length === 0) return undefined;
        const id = agent?.session?.id;
        const key = typeof id === 'string' && id !== '' ? 'session:' + id : 'global';
        this.ptcCatalog.set(key, parsed);
        return parsed;
    }
    /** The last parsed `ptc` catalog for this session. */
    ptcEntriesFor(agent) {
        const id = agent?.session?.id;
        const key = typeof id === 'string' && id !== '' ? 'session:' + id : 'global';
        return this.ptcCatalog.get(key);
    }
    /**
     * Trim the generated `tools:sdk` declarations when the host collapsed the public table.
     * A strict `ptc` scope answers [run_code] for every listing call, so the section text
     * is the only carrier of the full surface; trimming it keeps the eager core and the
     * bridge and drops every other member. Returns undefined when the text is not
     * recognizable, so a host format change degrades to no trimming instead of a broken
     * declaration block.
     * @param assembly - the settled assembly carrying the SDK section.
     * @param eager - tool names that stay declared.
     * @returns the assembly with trimmed declarations, or undefined.
     */
    trimPtcDeclarations(assembly, eager) {
        const section = (assembly.sections ?? []).find(entry => entry && entry.name === SDK_SECTION);
        if (section === undefined || typeof section.text !== 'string') return undefined;
        // `tool_call` cannot work inside run_code, so it must not stay declared either.
        const bridgeKept = withoutPtcUndeclared([...BRIDGE_NAMES].map((name) => ({ name }))).map((entry) => entry.name);
        const keep = new Set([...eager, ...bridgeKept, PTC_TRANSPORT_TOOL]);
        const result = trimSdkDeclarations(section.text, keep);
        if (result === undefined || result.removed === 0) return undefined;
        return { ...assembly, sections: assembly.sections.map(entry => (entry === section ? { ...entry, text: result.text } : entry)) };
    }
    /**
     * Search the deferred catalog. Uses the configured rerank matcher when
     * present; falls back to keyword matching when absent or on rerank failure,
     * so `tool_search` never dead-ends. Also warms the matched tools into the
     * session's visible set (dynamic injection).
     * @param query - the model's search query.
     * @param limit - requested result count (clamped to config bounds).
     * @param scope - the calling agent.
     * @returns matches plus the ranking mode used.
     */
    async search(query, limit, scope) {
        const agent = agentOf(scope);
        const runtime = await this.store.resolve(this.config.configScope, cwdOf(agent));
        const entries = await this.entriesFor(agent, runtime.config.groups ?? []);
        const eager = await this.eagerNames(agent, entries, runtime.config);
        const deferred = entries.filter(entry => !eager.has(entry.name));
        const bounded = Math.min(Math.max(limit ?? this.config.searchDefaultLimit, 1), this.config.maxSearchLimit);
        const matcher = runtime.config.matcher;
        if (matcher === undefined) {
            const matches = keywordSearch(query, deferred, bounded);
            this.warmTools(agent, matches.map(match => match.name), 'fill');
            return {
                matches,
                mode: 'keyword',
                hint: 'no rerank matcher configured: run the tool-slimmer-setup skill to configure one for semantic ranking',
            };
        }
        try {
            const matches = await searchCatalog(matcher, query, deferred, bounded, this.config.matcherTimeoutMs);
            this.warmTools(agent, matches.map(match => match.name), 'fill');
            return { matches, mode: 'rerank' };
        }
        catch (error) {
            this.ctx.logger.warn(`dsh-tool-search: rerank failed, falling back to keyword matching: ${errorMessage(error)}`);
            const matches = keywordSearch(query, deferred, bounded);
            this.warmTools(agent, matches.map(match => match.name), 'fill');
            return {
                matches,
                mode: 'keyword',
                hint: `rerank failed (${errorMessage(error)}); fell back to keyword matching`,
            };
        }
    }
    /**
     * Resolve the full schema of one catalog tool and warm it into the session.
     * @param name - the tool name.
     * @param scope - the calling agent.
     * @returns the model-facing schema fields, or `undefined` when unknown.
     */
    async describe(name, scope) {
        const agent = agentOf(scope);
        const entries = await this.entriesFor(agent, []);
        const entry = entries.find(candidate => candidate.name === name);
        if (entry === undefined)
            return undefined;
        this.warmTools(agent, [name]);
        // A `ptc` scope has no JSON schema to hand back; the declaration block is what
        // the model reads to call the tool inside run_code.
        if (entry.declaration !== undefined)
            return augmentDescribed({ name: entry.name, description: entry.description, declaration: entry.declaration });
        return describeTool(entries, name);
    }
    /** The grouped catalog view the setup skill reads to propose grouping. */
    async catalogView(scope) {
        const agent = agentOf(scope);
        const runtime = await this.store.resolve(this.config.configScope, cwdOf(agent));
        const entries = await this.entriesFor(agent, runtime.config.groups ?? []);
        const eager = await this.eagerNames(agent, entries, runtime.config);
        const deferredNames = new Set(entries.filter(entry => !eager.has(entry.name)).map(entry => entry.name));
        return buildCatalogView(entries, deferredNames);
    }
    /**
     * Validate and persist a runtime config update, then drop stale caches.
     * @param input - groups/matcher/preload/core changes and the target scope.
     * @param scope - the calling agent (drives the default scope and workspace).
     * @returns the written path, effective scope, and a summary for the model.
     */
    async updateConfig(input, scope) {
        const agent = agentOf(scope);
        const current = await this.store.resolve(this.config.configScope, cwdOf(agent));
        const target = input.scope ?? current.scope;
        if (input.groups !== undefined) {
            const reason = validateGroups(input.groups);
            if (reason !== undefined)
                throw new Error(`invalid groups: ${reason}`);
        }
        const next = {
            ...current.config,
            ...input.groups !== undefined ? { groups: input.groups } : {},
            ...input.matcher !== undefined ? { matcher: input.matcher } : {},
            ...input.preload !== undefined ? { preload: input.preload } : {},
            ...input.core !== undefined ? { core: input.core } : {},
            ...input.coreMode !== undefined ? { coreMode: input.coreMode } : {},
        };
        const path = await this.store.write(target, cwdOf(agent), next);
        this.warm.clear();
        this.preloadedSessions.clear();
        await this.refreshAgents();
        return {
            path,
            scope: target,
            groups: (next.groups ?? []).map(group => ({ name: group.name, tools: [...(group.tools ?? []), ...(group.prefixes ?? [])] })),
            matcherConfigured: next.matcher !== undefined,
            preloadEnabled: next.preload?.enabled === true,
            coreMode: next.coreMode ?? 'extend',
            core: [...new Set([...(next.coreMode === 'replace' ? [] : this.config.core), ...(next.core ?? [])])],
            newSessionsOnly: true,
        };
    }
    /**
     * Add tools to a session's warm set, bounded by `maxWarmTools`. `lru` evicts
     * the least-recently-warmed entries; `fill` only fills free slots in result
     * order without evicting or reordering existing entries.
     */
    warmTools(agent, names, mode = 'lru') {
        const session = agent?.session;
        if (session === undefined || names.length === 0)
            return;
        let set = this.warm.get(session.id);
        if (set === undefined) {
            set = new Map();
            this.warm.set(session.id, set);
        }
        if (mode === 'fill') {
            if (set.size >= this.config.maxWarmTools) return;
            for (const name of names) {
                if (set.has(name)) continue;
                if (set.size >= this.config.maxWarmTools) break;
                set.set(name, ++this.warmSeq);
            }
            return;
        }
        for (const name of names) set.set(name, ++this.warmSeq);
        while (set.size > this.config.maxWarmTools) {
            let oldest;
            let oldestSeq = Number.POSITIVE_INFINITY;
            for (const [name, seq] of set) {
                if (seq < oldestSeq) {
                    oldestSeq = seq;
                    oldest = name;
                }
            }
            if (oldest === undefined)
                break;
            set.delete(oldest);
        }
    }
    /** The names of a session's warm tools, in warm order (oldest first). */
    warmNamesFor(agent) {
        if (agent === undefined)
            return [];
        return [...(this.warm.get(agent.session.id) ?? new Map()).keys()];
    }
    async eagerNames(agent, entries, runtime, transport = []) {
        const preload = await this.preloadNames(agent, entries, runtime);
        return new Set([...this.coreNames(runtime), ...FORCED_EAGER, ...transport, ...this.warmNamesFor(agent), ...preload]);
    }
    /**
     * The configured core before the forced names: the base table plus the
     * runtime list under `extend`, or the runtime list alone under `replace`
     * (a legacy file without `coreMode` is `extend`).
     * @param runtime - the resolved runtime config.
     * @returns the core names, base first.
     */
    coreNames(runtime) {
        const base = runtime.coreMode === 'replace' ? [] : this.config.core;
        return [...new Set([...base, ...(runtime.core ?? [])])];
    }
    /**
     * Live view for the settings panel: the core in effect, where each key came
     * from, what stays deferred, and why a written config may not apply.
     * @param agent - the calling agent (drives the workspace), or undefined for the global view.
     * @param frozen - the session-frozen scopes (see ../tool-search.js).
     * @returns the status object.
     */
    async status(agent, frozen = new Map()) {
        const cwd = cwdOf(agent);
        const resolved = await this.store.resolve(this.config.configScope, cwd);
        const runtime = resolved.config;
        const groups = runtime.groups ?? [];
        const entries = await this.entriesFor(agent, groups);
        const eager = await this.eagerNames(agent, entries, runtime);
        const core = this.coreNames(runtime);
        const coreMode = runtime.coreMode ?? 'extend';
        const layer = async (scope, path) => {
            if (path === undefined)
                return { scope, path: null, present: false };
            const data = await this.store.read(path);
            return {
                scope,
                path,
                present: data !== undefined,
                core: data?.core,
                coreMode: data?.coreMode,
                error: this.store.errorFor(path),
            };
        };
        const project = await layer('project', cwd === undefined ? undefined : this.store.projectPath(cwd));
        const user = await layer('user', this.store.userPath());
        const defaultLayer = { scope: 'default', path: null, present: true, core: this.config.core, coreMode: 'extend' };
        const layers = [project, user, defaultLayer];
        const coreSource = coreMode === 'replace' || runtime.core !== undefined ? resolved.scope : 'default';
        const notes = [];
        for (const item of [project, user]) {
            if (item.error !== undefined)
                notes.push(`${item.scope} config ignored: ${item.path}: ${item.error}`);
        }
        if (resolved.scope === 'project' && user.core !== undefined && runtime.core === undefined)
            notes.push('user "core" is overridden by the project config file');
        if (resolved.scope === 'user' && project.present === false && this.config.configScope === 'project')
            notes.push('no project config found; falling back to the user config');
        if (resolved.scope === 'user' && cwd === undefined)
            notes.push('global view: no workspace given, the project layer is not resolved');
        const sessionId = agent?.session?.id;
        if (frozen.size > 0)
            notes.push(`the tool face is frozen for ${frozen.size} session(s); a changed core applies to new sessions only`);
        const deferred = entries.filter(entry => !eager.has(entry.name) && !BRIDGE_NAMES.includes(entry.name));
        return {
            enabled: this.config.enabled,
            configScope: this.config.configScope,
            configPath: resolved.path,
            activeScope: resolved.scope,
            coreMode,
            core,
            coreSource,
            layers,
            forcedEager: [...FORCED_EAGER],
            eagerCount: eager.size,
            deferredCount: deferred.length,
            groups: groups.map(group => ({ name: group.name, tools: (group.tools ?? []).length, prefixes: (group.prefixes ?? []).length })),
            matcherConfigured: runtime.matcher !== undefined,
            matcherModel: runtime.matcher?.model ?? null,
            preloadEnabled: runtime.preload?.enabled === true && runtime.matcher !== undefined,
            preloadTopK: runtime.preload?.topK ?? null,
            frozenScopes: frozen.size,
            sessionFrozen: typeof sessionId === 'string' ? frozen.has('session:' + sessionId) : null,
            env: { DSH_HOME: process.env.DSH_HOME ?? null },
            notes,
        };
    }
    async preloadNames(agent, entries, runtime) {
        const preload = runtime.preload;
        if (preload?.enabled !== true || runtime.matcher === undefined)
            return [];
        const session = agent?.session;
        if (session === undefined || this.preloadedSessions.has(session.id))
            return [];
        const query = lastUserText(session);
        if (query === '')
            return [];
        this.preloadedSessions.add(session.id);
        try {
            const matches = await searchCatalog(runtime.matcher, query, entries, preload.topK, this.config.matcherTimeoutMs);
            const names = matches.map(match => match.name);
            this.warmTools(agent, names);
            return names;
        }
        catch (error) {
            this.ctx.logger.warn(`dsh-tool-search: preload failed: ${errorMessage(error)}`);
            return [];
        }
    }
}
//# sourceMappingURL=engine.js.map
