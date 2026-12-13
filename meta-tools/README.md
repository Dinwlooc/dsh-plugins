# dsh-meta-tools

DeepSeek Harness host plugin: model-facing tools that build and maintain a
per-model **prompt & knowledge meta library** in any workspace, under `.dsh/`.

**Integrated surface**: routing + cold-start plan + provisioning (`meta_route`),
the seat registry (`.dsh/meta/seats/<id>/`) with prompt-mounted seat bodies, the project
task-type registry (`meta_tasktype`), model-identity aliases (`meta_alias`), theme
presets (`meta_theme`), prompt injection (`public/meta` for the main agent,
`.dsh/meta/SUBAGENTS.md` for delegated children), a vendored tool-search disclosure
engine (`tool_search` / `tool_describe` / `tool_call` / `tool_slimmer_*`) with
a session-frozen catalog, and its own **Meta-tools** Settings column.

## 文案位置（0.3.1）

模型面文案（工具输出与提示语，会进上下文）集中在 `lib/messages.js`；四个工具的 presenter 只做数据装配。改文案 = 改一个文件，不碰逻辑。

## Scope declaration

**No weak-AI support** : the tools assume a model that
can follow two-phase routing and native-file-tool discipline. There is no
`--brief` mode, no weak-model fallback.

## What it installs (v3)

- `meta_route` — zero-arg inventory call (routable task types, the calling model's
  library dir, knowledge-base entry; ALSO the sole provisioning point: creates the
  model dir + taskType dirs with the SESSION root). If the project has no task
  types, it returns setup steps for `meta_tasktype`. The routing call with
  `taskType` returns must-read **PROMPT PATHS ONLY** (workspace-relative, with
  line counts, capped at `routeMaxFiles`) — never inline bodies, and never the
  knowledge base at all: `public/<taskType>` is not scanned here (the KB owns its
  papers), those are found by `grep` / `godot-files find` after routing. The
  model opens paths with its native read tool.
- `meta_alias` — the model-identity alias table `.dsh/meta/config.json`
  `modelAliases`: `list|set|remove`. A raw session model id routes to ANOTHER
  model's library (shared must-reads) while reports keep the factual
  model. Cross-family aliases are allowed but warned; empty/self aliases and
  cycles are rejected.
- `meta_tasktype` — model self-service for the PROJECT task-type registry
  `.dsh/meta/tasktypes.json` `{active: [], removed: []}`. `register` activates (or
  creates) a type; `remove` tombstones it — folders are KEPT, routing excludes it;
  tombstones win over theme presets and the registry's active list. Harness preset packages
  are unaffected.
- `meta_theme` — view/switch theme presets (unchanged from v2).
- One system-prompt section pointing the model to `meta_route`.
- **v3.2 bootstrap section** : every body file under
  `.dsh/public/meta/` is a must-read for **every** task type by design, so it is
  injected into the system prompt once per agent (`agent/created` → a section on
  `agent.ctx`, constant for the session).
  knowledge papers (`<字头><三位>-*.md`, named by `kb.js`) are never injected.
  With `inventoryPlan` on, the plan then stops listing those files (no double payment). Switch: `bootstrap` (default `true`)
  and `bootstrapMaxChars` (default 64000; 0 = no cap).

- **v3.3 subagent switch** : the same bootstrap is skipped for delegated children
  by default (`.dsh/meta/config.json` `{"bootstrapSubagents": true}` opts them back
  in). Detection is the child session header `origin: "subagent"`; the main agent is
  always injected. Settings panel row: 「子模型提示词注入」.
- **v4 child-only prompt** : `.dsh/meta/SUBAGENTS.md` is injected into delegated
  children INSTEAD of the parent prompt set — a full replacement, not an append.
  Its default is `.dsh/meta/SUBAGENTS.md`, which states the `SEAT: <id>` protocol and never assumes H. **Both the
  switch and the FILE NAME are Owner config in the Meta-tools settings column**
  (project `.dsh/meta/config.json` wins over the instance default; default on /
  `SUBAGENTS.md`), and the column reports whether the file is actually present —
  ON with no file means children get no prompt, never a silent "looks fine". The
  file is NOT size-capped (one Owner-authored file; truncating it is worse), and
  the whole child prompt is subordinate to the main `bootstrap` switch. When the
  file is absent the v3.3 ladder applies unchanged. Only newly created children
  are affected.
- **v3.1 cold-start plan (opt-in since 0.9.0)** : with `inventoryPlan: true`
  the zero-arg inventory also returns `plan {shared, perType}` — every routable
  type's must-read paths. It is **off by default**: the zero-arg call is a small
  directory listing, and the inventory declares `routeMode: "type"`,
  `typePolicy` and a `nextHint` demanding `meta_route {taskType}`. Keeping the
  empty call small is what stops task-type inflation: a model must pick an
  existing type (or register deliberately) instead of treating the listing as a
  route. The `taskType` call remains the only source of must-read paths and line
  counts.
- The session→model projection (`request/context` fold) so tools know which model
  is calling.

## Tool search & disclosure (0.4.0)

- Vendored from `dsh-tool-search@0.1.8` (MIT, `LICENSE.upstream`) into `lib/tools/`; the integration and its policy live in `lib/tool-search.js`. No upstream file is edited, so re-vendoring is a file copy.
- Registers `tool_search` / `tool_describe` / `tool_call` / `tool_slimmer_catalog` / `tool_slimmer_update_config` plus the `system-prompt/assemble` disclosure transform. Groups and the eager `core` list keep living in `~/.dsh/dsh-tool-search.json` (or `<workspace>/.dsh/dsh-tool-search.json`), so existing configuration carries over unchanged.
- **Session-frozen tool face (owner policy)**: the first non-empty disclosure of a session freezes the WHOLE face — tier, tool table, the rendered `tools:sdk` declaration block and the manifest text — and every later assembly reuses it verbatim. The SDK block matters on its own: it is re-rendered from the live registry on every assembly, so one newly registered tool (e.g. `ask_user_question`) otherwise appends a declaration and invalidates the cached prompt prefix. Freezing only the listing text was not enough: the tier decision re-reads the live registry on every assembly, so warming a tool or registering a plugin rewrote the tool table and re-pushed the entire runtime-context snapshot (measured: three snapshots in one session, 3.3k chars each, one of them an order-only change). Consequences, by design:
  - **Names only, descriptions on demand (Owner 2026-12-08)** — every deferred entry is rendered as `- name`, no prose. A precise name is enough to judge applicability; `tool_describe` returns the description when it is actually needed. This replaced the per-tool allowlist (2026-11-13/11-16) that left most entries with a description. **Names stay listed, schemas are masked** — the tier is capped at 2 (names-only), so tier 3 can never drop tools from the face; accurate schemas come back on demand via `tool_describe`.
  - **Warming does not expand the prompt** — `tool_search`/`tool_describe` still rank and resolve against the live registry, but a match no longer injects a schema, so the prompt prefix stays byte-stable.
  - **New tools need a new session** (or a reload) to appear; an old session keeps its frozen face.
  - **A frozen face can go stale** — calling a tool that was listed at freeze time but has since been unregistered answers with an explicit "no longer registered — restart the session" error instead of a silent failure.
- **Install this, then remove the original `dsh-tool-search`**: two engines produce two catalogs. Duplicates are collapsed defensively, but the original must go.
- `@deepseek-ai/dsh-llm` and `@deepseek-ai/dsh-tools` are PEERS — the host provides them. Do not vendor local copies; they would shadow the host's classes (the test preload exists for exactly that reason).
- Tests: `pnpm test`, or `node --import ./test/host-hooks.mjs test/run.mjs` and `node --import ./test/host-hooks.mjs test/tool-search.test.mjs`. The preload resolves the peers from a host bundle when present and falls back to minimal stand-ins otherwise; the freeze fixtures compare the whole rendered snapshot and cover tier 0→1, per-session isolation, duplicate collapse, the frozen tool table and the tier≤2 cap.

## Skill-gated tool face (2026-12-08)

Applies the Owner's grouping rule: a packaged tool group is **registered and callable but absent from every discovery surface** until its skill loads. Inside `run_code` the tool still resolves (`typeof tools.<name> === "function"`), so a PTC program that knows the name keeps working; what the model loses is the listing (catalog, `tool_search`, `tool_describe`, `tool_call`).

- **Groups** (`lib/skill-visibility.js`, `DEFAULT_GROUPS`): `godot-ai-orchestration → ["mcp__godot-ai__*", "godot-files", "godot_check"]`; `cordis-plugin-development` / `official-plugins` / `plugin → ["plugin_manager", "plugin_market"]`. Generic read/write/search/flow tools are deliberately NOT grouped. `*` is a wildcard; a name matching several groups is revealed as soon as ANY of them is unlocked.
- **Override** — patch-level config only (not in the Settings UI): `config: { skillVisibility: { "my-skill": ["my_tool_*"] } }`. Entries merge over the shipped defaults; a config key naming an existing group replaces it.
- **Unlock** — `tools/post-execute` where `exec.name === "skill"` and the call succeeded; that skill's group is unlocked for the calling session. State is keyed by **session id**, not by Agent object: the host hands every tool call its own agent wrapper, so identity-keyed state never matches across calls (found by a failing live check).
- **Why not the host registry** — `AgentToolRegistry.set(agent, names)` only accepts names already in its own entries, and registering through `agent.ctx.tools.register()` does not land there (`cannot add unregistered tool ... to an Agent`). Root-level rows (MCP, `plugin_manager`, `godot-files`) are out of reach, so the catalog this plugin renders is the surface that can actually be gated.
- **Interaction with the freeze** — the gate filters `entriesFor` on every call; the frozen face of an existing session is unaffected. A group revealed after the freeze shows up in `tool_search` immediately, while schemas still come back only through `tool_describe`.

## custom_tool — the workspace tool library, documented (0.8.0)

`.dsh/custom_tools` is the workspace's shared kit (validators, measuring tools,
build components). A model used to need the file path and had to read the source
to know what a tool does. `custom_tool` removes that: one tool, four ops (list / show / run / refresh),
no source reading.

- **Docs are derived, never hand-written**: each tool's **header comment**
  (`.py` docstring / leading `#` lines, `.mjs` leading `//` or block comment)
  gives the summary, and the **exported function signatures** give the API line.
  The parse is cached, so a doc cannot drift from the file it describes.
- **Headings mirror the folders**: `.dsh/custom_tools/<taskType>/<group>/<tool>.<ext>`
  becomes `# type` → `## group` → `### tool`. Moving a file moves its heading;
  there is no second place to update.
- **Folders are classified against the REAL task-type registry** (the same
  `composeTaskTypes` `meta_route` routes with): a top folder is a registered
  task type, the shared area for cross-type tools (`custToolSharedDirs`, default
  `shared,公共区`), or **UNCLASSIFIED** — reported as such, never silently
  accepted. The folder name is the type label, so heading and classification
  cannot disagree.
- **One producer**: `scanLibrary()` is the only thing that decides "which tools
  exist"; the cache, the pages and any validator consume its output instead of
  re-parsing sources.
- **A module declares itself, and leaves the tool face**: a file whose
  LEADING comment carries `@module` is reference-only — importable but absent from
  the inventory, the folder tree, the pages and `op=run`; `op=show`/`op=run` answer
  `code: MODULE`. Default stays "entry": shape is a bad oracle (23 of 72 read argv).
  Never silent — the inventory hint and the type tree both carry the excluded count,
  a marker below code does not count, and `GEN_VERSION` invalidates stale pages.
- **An exposed tool must be callable**: either a CLI run entry (`process.argv` /
  `__main__`) or a PTC package (unified envelope + `tools`/ `run`); `op=list` reports the entries that are neither.
- **Signatures carry their arguments**: a page's `functions:` line prints each
  export as `name(args)` — defaults included, e.g. `reloadBundle(tools, options = {})`.
  A bare name would send the reader back to the source, which is the one thing the
  generated page exists to avoid. Constants keep their bare name.
- **Cache**: `.dsh/.cache/tool-docs/index.json` plus one `.md` page per type,
  keyed by relative path + size + mtime + `GEN_VERSION`. A stable library costs
  one stat per file and zero reads; `op=refresh` forces a rescan. The cache sits
  OUTSIDE the scanned tree so tool walking never picks up generated files. **The
  write is best-effort**: the scan result is already correct in memory, so a denied
  or unwritable cache degrades to the live scan instead of failing the call.
- **Outline mode**: a page longer than `custToolOutlineChars` (default 4000) comes
  back as `mode=outline` — every heading, one line per tool — so a large type is
  narrowed with `group=` / `tool=` / `mode=full` instead of dumped whole. The
  return carries its `mode`, so the model always knows whether it saw everything.
- **Run**: `op=run` executes a listed `.mjs` (node) or `.py` (python) with an
  argv array, `shell: false`, cwd = workspace root, and a capped timeout
  (`custToolTimeoutMs`, default 120000). Only tools found by the scan can run.
- **Stale pages are pruned**: the cache keeps only the pages the current scan
  produced, so a renamed or emptied type cannot leave a page describing folders
  that no longer exist.
- **Type names accept an alias**: `.dsh/meta/config.json`
  `taskTypeAliases` maps an Owner-facing spelling (`插件`) onto the ASCII slug
  (`plugin`); one hop, resolved in `meta_route`, `meta_tasktype` and
  `custom_tool` by the same `resolveTaskTypeAlias`. A tombstoned type stays
  tombstoned — the alias is resolved BEFORE the tombstone check.
- **Skills can be declared by name**: `.dsh/meta/config.json`
  `skillDeclarations: { "<taskType>": ["<skill-name>", ...] }` lets a type name
  skills the harness loader resolves, so a plugin skill (which has no path under
  `.dsh/skills`) routes like a type manual. `meta_route` reports
  `{ type, skill, declared: true }` — a name, never a path — inside `skills[]`;
  duplicates and junk drop, and declarations for inactive types stay out.
- **Type slugs are ASCII and stable**: the registered task types are
  `business / plugin / chore / architecture / algorithm / texture / auto`
  (`meta-layer` is the tombstoned former type). Headings print the folder name
  verbatim, so the doc heading and the classification cannot disagree.

```
custom_tool op=list                     # TYPE INVENTORY: folder name + tool count
custom_tool op=list type=plugin         # one type's tool NAMES, one per line (type=插件 works via taskTypeAliases)
custom_tool op=show type=plugin group=audit
custom_tool op=show tool=texture/pixel  # one tool, full page
custom_tool op=run tool=architecture/measure/burn-report args=["--last","20"]
```

Tests: `node --import ./test/host-hooks.mjs test/tool-lib.test.mjs` (23 fixtures: header parsing, export parsing, signature rendering, folder→heading mapping, outline,
cache reuse and selective re-parse, an unwritable cache degrading to the live scan, stale-page pruning, run containment, and the
plugin actually registering `custom_tool`).

## Seat registry (0.9.0)

Expert seats are registered on the project file system, one directory per seat:

    .dsh/meta/seats/<id>/seat.json   { id, description, provider, model, reasoning_effort?, role?, tools?, think?, template }
    .dsh/meta/seats/<id>/SEAT.md     the seat body (default template name)
    role (leader|worker|expert), tools (Worker tool whitelist — only those
    tools are exposed, never a deny-list) and think:false (reasoning off) are
    optional seat.json fields.

`meta_route` (zero-arg inventory) returns `seats` read live from disk plus a
`seatHint`. A fresh session learns the available seats with its normal first
routing call, and no seat body is inlined. Entries are validated: the id must
match `[a-z][a-z0-9-]{0,31}`, provider and model must be non-empty, invalid
directories are skipped (never thrown), and `present` reports whether the body
file exists.

Delivery is prompt-mounted, not injected:

- the dispatcher reads the seat body and puts it in the child's task prompt;
- the child's first line is `SEAT: <id>`, the body follows;
- the child-only preamble `.dsh/meta/SUBAGENTS.md` (configured
  `subagentPromptFile`) states that a missing `SEAT:` line means SEAT-UNKNOWN —
  a child must never assume it is Leader, Worker or Expert.

The same body also reaches the child through an Agent preset. Every seat that
declares `tools` gets `seat-<id>` registered on `agentPresets`: its plugin rows
are exactly the declared tools (the whitelist is then structural, not a promise)
and its `persona` prefix is `SEAT.md` itself. Dispatch with
`agent_preset=seat-<id>` to use it (the host row needs `allowedAgentPresets`);
without it the seat's `agent_preset` is rejected. Presets affect NEW agents only.

A preset carries **no model** — the host `PresetDefinition` is
`{ id, name?, description?, order?, plugins }`, and nothing maps a preset to a
model — so `provider`, `model` and `reasoning_effort` stay dispatch arguments.

Row granularity is handled: `tool-fs` renders `read`/`write`/`edit`/
`apply_patch`/`read_image` from one row, so it is mounted with every switch the
seat did not declare turned off — a seat that declares only `read` gets no write
tools. Host-level rows (MCP servers such as `godot-ai`, this plugin's `meta_*`
tools, and other profile plugins) stay registered in every scope, so each seat
preset also mounts `@deepseek-ai/dsh-tool-registry-ptc`: the child's tool table is
`run_code`, and the generated SDK declares only the names in `seat.json`.

Everything else stays callable inside `run_code` and discoverable through
`tool_search` / `tool_describe`, but it is not declared and no catalog listing is
added, so a seat never pays cold-start tokens for tools it does not own.

The seat is selected with the host's own `agent_preset` argument (the deployment
allowlists `seat-<id>` on the `tool-subagent` row), never by rewriting the child
header or wrapping the tool. One seat, one body: `SEAT.md` is mounted into the
preset and must not be copied into a second hardcoded prompt.

Per-session content is editable without touching the registry: the seat body is
the stable role contract, and each dispatch may append a session brief
(`seat_prompt --brief <md>` / `--brief-text "..."`, or `owle_dispatch`'s
`brief` input). The brief follows the body as `## Session brief`, travels in the
same prompt, and is never written back to `SEAT.md`. Batch a session's tasks by
type and update the brief per dispatch; a session's context grows until its
wrap-up line, so the seat contract must stay generic while the brief carries the
current work.

## Prompt-set injection determinism (0.5.0)

The always-read prompt set (`.dsh/public/meta/*.md`, naming rules from `kb.js`
for the papers it excludes) reaches an agent as a system-prompt section named
`dsh-meta-tools:bootstrap` at order 3140; a delegated agent instead receives
`dsh-meta-tools:subagent-prompt` (the file named by `subagentPromptFile`, default
`SUBAGENTS.md`). `bootstrapMaxChars` caps the parent set (0 = no cap); a block that
would overflow the cap is skipped whole, never truncated.

Registration used to depend on `agent/created` alone. A session created while the
plugin (or the `workingDirectory` service) was still mounting went without the
section, and a later reload re-created the agent and injected it mid-session —
a full prompt-prefix change worth several thousand tokens. Both hooks now share
one resolver (`sectionFor`) and one workspace reader (`dirFor`, cached by the
directory's mtime):

- `agent/created` registers the section on that agent's ctx (normal path);
- `system-prompt/assemble` inserts the same section at the same order when an
  assembly lacks it (fallback path). Insertion is skipped when a section with
  that name is already present, so the two paths can never double-inject.

Behaviour: parent sessions always carry the prompt set from their first request;
subagent sessions carry the child prompt only (the parent set is opt-in via
`bootstrapSubagents`); a workspace without `.dsh/public/meta` gets nothing.

## What v3 removed 

- **The model registry**: `.dsh/meta/registry.json` (models[]) is retired; the
  project meta folder carries a task-type registry only. No character constants,
  no meta.md stubs, no turn/end registration hook.
- **`meta_file`** (custom read/write/delete/search) — native tools are better.
  Deletion of meta files goes through the godot-creator `godot-files` (main
  session only); search through native `grep` with `path` set to `.dsh`.

## Library layout

```
.dsh/.tmp/                     scratch (scaffold adoption record)
.dsh/meta/tasktypes.json       PROJECT task-type registry (active/removed; model-maintained)
.dsh/meta/config.json          project config {modelAliases, bootstrapSubagents,
                               subagentPrompt} (model-editable)
.dsh/meta/SUBAGENTS.md         CHILD-ONLY prompt (replaces the parent set; name is config)
.dsh/public/meta/              strong-loaded prompts (loaded for EVERY task type)
.dsh/public/<taskType>/        per-type knowledge, SEARCH-ONLY. The must-read manual is a skill: .dsh/skills/<type>/SKILL.md
.dsh/<系>/<model>/             per-model library (dirs provisioned by meta_route)
.dsh/<系>/<model>/meta.md      per-model second-level meta (self-maintained)
.dsh/<系>/<model>/memory/attention.json   attention statistics layer (close-out only)
```

The attention layer is a required meta-layer part of an integrated deployment:
the plugin creates it with the first agent of each model library, cold start
never reads it, and `bin/attention.mjs` records one occurrence per lapse at
close-out. Every record names the clause it violates, so classification never rests on a feeling; counts drive the strength of the calibration wording (1-2 observation,
3-5 emphasis, 6+ clause candidate); the model library keeps only the calibration
sentence and a pointer. Model-facing maintenance is the `meta_attention` tool
(list/show/record/archive/report/check): one call to consult the layer, register a
lapse, retire a record or read the distribution verdict, never a hand-edit of the
JSON. `bin/attention.mjs` serves a host without the tool face and shares the same
`lib/memory.js` criteria. A lapse whose basis no longer exists (tool refactored,
clause withdrawn, merged, scope retired) is ARCHIVED rather than deleted: the count
and its events stay as evidence, the record leaves the live distribution, and a
repeat afterwards starts a new episode instead of bending the old count. See the
attention-layer manual for the schema, the archive protocol and the verdict
thresholds.

## Configuration (independent "Meta-tools" settings column)

Owner ruling 2026-10-29: meta-tools configuration is its own Settings **section**
(`settings.section`, label "Meta-tools 配置" / "Meta Tools") — it is no longer a
card inside Settings → General. Two channels feed it: `/api/meta-tools/knobs`
(switch/number/string rows, patched live) and `/api/meta-tools/config` (state incl.
`{bootstrapSubagents}` | `{subagentPrompt}` | `{subagentPromptFile}` | `{themes}` |
`{theme}`).

### Settings keys
| Key | Type | Default | Meaning |
|---|---|---|---|
| `enabled` | bool | `true` | master switch |
| `scaffold` | string | `"fill"` | `off` disables dir filling |
| `routeMaxFiles` | number | `40` | must-read path cap — deliberately NOT model-editable |
| `subagentPrompt` | bool | `true` | instance default for the child-only prompt (`.dsh/meta/config.json` wins) |
| `subagentPromptFile` | string | `"SUBAGENTS.md"` | child prompt file name under `.dsh/meta/` (flat `.md` only; project file wins) |

Preset packages are **patch-level config only** (not in the Settings UI): set them
in the bundle patch row's `config:` — `presets: [{ theme: "...", taskTypes:
["...", ...] }]`. normalizeConfig is their only validator.

## Thinking replay

No outbound reasoning rewriting. The provider owns thinking replay: DeepSeek
requires the previous turns' `reasoning_content` back whenever the request carries
`tools` (agent loops always do), and Anthropic-style blocks carry signatures that
truncation invalidates. Measured on this project, dropping prior reasoning showed
no chain-breaking and no billed saving, so the experiment was removed.

## Install

Author in a workspace directory, then `plugin_manager` → `install_bundle` with the
package directory. Changes are live profile-wide after activation (registry
tool-list refresh needs a new session).

## Known limits (v3)

- Library root: explicit config `root` wins; otherwise the CALLING session's
  working directory, falling back to `process.cwd()` at activation. Provisioning
  runs inside tools (session root by construction) — the v2 agent/created hook
  that scaffolded the profile dir is gone.
- Tool `output.render` must return a content-parts array (`[{type:'text',...}]`).
- Per-round model registration is gone; `meta_route` inventory provisions.
