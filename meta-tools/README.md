# @dinwlooc/dsh-meta-tools

[![npm](https://img.shields.io/npm/v/@dinwlooc/dsh-meta-tools.svg)](https://www.npmjs.com/package/@dinwlooc/dsh-meta-tools)
[![license](https://img.shields.io/npm/l/@dinwlooc/dsh-meta-tools.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

**English** | [简体中文](README.zh-CN.md)

## For users

### Overview

A DeepSeek Harness host plugin providing the model-facing tools and host integrations needed to build and maintain a per-model prompt and knowledge meta library under `.dsh/` in any workspace: routing and cold-start plans, the seat registry, the task-type registry, model-identity aliases, theme presets, prompt injection, a searchable tool face with progressive disclosure, and meta-layer tools. The tools assume a model that follows two-phase routing and native file-tool discipline; there is no weak-model mode. `meta_route` also serves as this plugin's troubleshooter, guiding the model to establish the workspace `.dsh` environment on a fresh workspace; see [REQUIREMENTS.md](REQUIREMENTS.md) for the plugin development requirement.

### Out of the box

- Provides `meta_route` (routing, must-read plans and `.dsh` provisioning), `meta_config`, `meta_seat`, `custom_tool`, `meta_kb`, `meta_attention` and the `tool_search`/`tool_describe`/`tool_call` family; `meta_route` is the zero-argument entry that lists task types and seats and explains the next step in a fresh workspace.
- Injects the workspace `.dsh/public/meta/*.md` bootstrap prompt and a route pointer, creates per-model library and attention files on first use, and exposes a searchable tool face with progressive disclosure; seat business skills can unlock extra tools per agent session.

### Interaction with other plugins

- It registers system-prompt sections `dsh-meta-tools:bootstrap` (order 10300, after the host's last section `DEPLOYMENT_PERSONA_SUFFIX` 10200) and `dsh-meta-tools:route-pointer` (order 3150), so the cold-start prompt set always closes the system prompt; it also registers `seat-<id>` Agent presets and controls their tool face, which only affects new agents.
- The vendored progressive-disclosure engine is compatible with DSH 0.3.x and 0.4.x. It freezes the whole tool face on the first non-empty disclosure of a session, so tools registered later by other plugins stay frozen. Skill-gated groups stay hidden from discovery until the matching skill loads, while remaining callable from `run_code`; loading a skill triggers one controlled refresh that admits that group's specialised tools to discovery while ordinary registration drift stays frozen. Seat presets may restrict tools until a business skill unlocks them. An optional experimental incremental mode (`incrementalCatalog: true`) keeps the deferred catalog out of runtime-context entirely: the baseline list, later unlock deltas and the post-compaction resync all list exact tool names through an independent message channel (`catalogNoticeChannel`: `context` = `developer/message`, `user` = `user/message`) written at the `agent/request` boundary, before `time-context` and system-prompt updates, so external runtime-context rebuilds carry none of the catalog and the notices stay in the cacheable prefix. Context compaction briefly releases the frozen face so the next assembly queues a fresh baseline; compaction clears queued notices.

### Customisation

- Use the `Meta-tools 配置` settings column or the HTTP endpoints `GET/POST /api/meta-tools/knobs`, `GET/POST /api/meta-tools/config` and `GET/POST /api/meta-tools/seat-file` to configure prompt injection, route limits, custom-tool execution, themes, seat definitions and their prompt files; knobs persist to `$DSH_HOME/meta-tools/config.json`, and write requests are same-origin checked.
- Bundle/patch keys (`enabled`, `scaffold`, `routeMaxFiles`, `inventoryPlan`, `bootstrap`, `bootstrapMaxChars`, `bootstrapSubagents`, `bootstrapChannel`, `bootstrapContextPlacement`, `subagentPrompt`, `subagentPromptFile`, `custToolOutlineChars`, `custToolTimeoutMs`, `custToolBackgroundAfterMs`, `custToolPython`, `custToolSharedDirs`, `freezeSdk`, `incrementalCatalog`, `catalogNoticeChannel`, `skillVisibility`, `presetTheme`, `themes`, `seatProvider`, `seatDirectProviders`, `seatSkillsDir`) set initial values; the library root uses explicit `root`, else the calling session's working directory, else `process.cwd()` at activation. `routeMaxFiles` is deliberately not model-editable.

## For developers

### Features and behavior

#### Model-facing tools

| Tool | Behavior |
|---|---|
| `meta_route` | The zero-argument call returns routable task types, the calling model's library dir, the knowledge-base entry, on-disk seats and hints; it is also the sole provisioning point (creates model and task-type dirs from the session workspace). With `taskType` it returns must-read prompt paths and line counts (capped by `routeMaxFiles`), never inline bodies and never scanning the knowledge base; supports `taskTypeAliases` and `skillDeclarations`; with `inventoryPlan: true` the zero-arg call also returns the per-type must-read plan |
| `meta_config` | Unified project-routing declaration tool (1.0.0 merge of `meta_tasktype`, `meta_alias` and `meta_theme`): `domain=taskType` manages `.dsh/meta/tasktypes.json` (`list`/`register`/`remove`, tombstoned folders kept but not routed); `domain=alias` manages `modelAliases` in `.dsh/meta/config.json` (`list`/`set`/`remove`, rejects empty/self aliases and cycles, warns on cross-family); `domain=theme` views/switches/authors themes (`get`/`set`/`setThemes`) |
| `meta_seat` | Independent seat tool: `list`/`show` browse seats under `.dsh/meta/seats/<id>/` and their prompt file; `save`/`remove` customize a seat (description, ordered model candidates, reasoning effort, base tool face, role, business-skill allowlist `skills`, unlock map `skillUnlocks`, SEAT.md body); `dispatch` sends a self-contained task to a seat worker with optional `candidate` index rollover, automatic roll-forward on failed routes, and is non-blocking by default (returns an agentId immediately; `run_in_background=false` soft-sleeps on the worker: the wait wakes early on new input such as a user message, and the worker keeps running until it reports settlement). Candidate models live in `seat.json` `models` with legacy `model`/`reasoning_effort` compatibility |
| `custom_tool` | Accesses the workspace tool library `.dsh/custom_tools`: `list` (type inventory or tool names of one type), `show` (generated docs by type/group/tool), `run` (executes a listed `.mjs`/`.py` with an argv array, `shell: false`, cwd workspace root, timeout `custToolTimeoutMs`; blocking calls (`.mjs` and `.py` with `async=false`) auto-background via the host `ctx.jobs` service: started `attached:true` and waited up to `custToolBackgroundAfterMs` ms (default `1000`, `0` detaches immediately); fast runs call `read`+`remove` and return the sync shape with no background notice, while longer runs `detach` and return `jobId` immediately for `job_output`/`job_list`; falls back to synchronous `runTool` when `jobs` or session `owner` is absent; default `.py` detached execution is unchanged), `refresh` (force rescan). Docs derive from the leading comment and exported signatures; headings mirror folders; folders are classified against the real task-type registry and shared dirs, with unknown folders marked unclassified; a leading `@module` comment marks a reference-only module excluded from inventory/docs/`op=run`; pages over `custToolOutlineChars` return an outline; cache lives at `.dsh/.cache/tool-docs/`, an unwritable cache degrades to live scan, stale pages are pruned, and only scanned tools can run |
| `meta_kb` | Read-only knowledge-base naming checks: `list` lists articles, `check` reports violations, `next` allocates the next number for a letter; optional `taskType` narrows the directory |
| `meta_attention` | Maintains the model attention layer `attention.json`: `list`/`show`/`record`/`archive`/`report`/`check`; records lapses with the violated clause, archives rather than deletes obsolete entries, and drives calibration strength from counts; reports per-type failures/opportunities/rate (unknown when the denominator is missing or zero), while `meta_route` records one opportunity per session on a successful route; `bin/attention.mjs` shares `lib/memory.js` criteria for hosts without the tool face |
| `tool_search` / `tool_describe` / `tool_call` / `tool_slimmer_catalog` / `tool_slimmer_update_config` | Vendored (MIT, `LICENSE.upstream`) tool-search and progressive-disclosure engine: deferred tools list names only (tier capped at 2) and return description/schema on demand; the first non-empty disclosure of a session freezes the whole tool face, the `tools:sdk` declaration block and manifest text; new tools need a new session, and calling an unregistered tool gives an explicit error; `tool_slimmer_update_config` sets groups, `coreMode`, etc. With `freezeSdk` the frozen `tools:sdk` block is also pinned across skill unlocks. With experimental `incrementalCatalog`, the deferred catalog never rides runtime-context: baseline, unlock deltas and post-compaction resync are independent-channel notices of exact tool names, emitted before `time-context`, and compaction releases the frozen face for re-sync. |

The tool face also supports skill-gated groups configured through patch config `skillVisibility` (group name -> tool name patterns): gated tools stay out of discovery surfaces until the matching skill loads, while remaining callable from `run_code`. No concrete groups are built in.

Seat business-skill presets: when a seat declares `skills`, its `seat-<id>` preset also mounts an isolated `skill-filesystem` (`includeDefaultRoots:false`, reading only `seatSkillsDir`), `tool-skill` (`excludedSkills` removes unselected business skills and global skills), and `seat-skill-policy` (package export `@dinwlooc/dsh-meta-tools/seat-policy`). `skillUnlocks` maps business skills to extra tools; the preset mounts the union of base tools and all unlockable tools from creation, while the policy hides still-locked tools from the Agent face with `tools.restrict` and denies in-program calls with `tools.guard`. A successful `skill` call unlocks only for that Agent session; a reused Worker keeps its unlocks and a new Worker starts locked. `skillUnlocks` entries whose skill is absent from `skills` are dropped on read/save.

#### Prompt injection and meta library

- `.dsh/public/meta/*.md` is registered as system-prompt section `dsh-meta-tools:bootstrap` (order 10300, after the host's last built-in section) through both `agent/created` and `system-prompt/assemble`, never injected twice per session; a block that would exceed `bootstrapMaxChars` is skipped whole, never truncated. The experimental `bootstrapChannel: "context"` switches cold start to runtime-context injection, with `bootstrapContextPlacement` selecting before (default `before`) or after (`after`) the deferred tool catalog.
- Delegated children receive `.dsh/meta/SUBAGENTS.md` (name configured by `subagentPromptFile`) **instead of** the parent prompt set, with no size cap; when the file is absent, `bootstrapSubagents` decides whether the parent set is injected; the settings column reports the switch and whether the file exists.
- A route-pointer system-prompt section `dsh-meta-tools:route-pointer` (order 3150) points the model to `meta_route`; knowledge papers are recognized by `meta_kb` naming rules and never auto-injected.
- Seat registry: `.dsh/meta/seats/<id>/seat.json` (fields `id`, `description`, `provider`, `models` (ordered candidate array `{provider?, model, reasoning_effort?, think?}`, legacy `model`/`reasoning_effort` still readable), optional `role`/`tools`/`skills`/`skillUnlocks`/`think`/`template`) and `SEAT.md`; `meta_route` returns the valid seat list (invalid dirs skipped, `present` reports whether the body exists). `meta_seat dispatch` starts at `candidate=0` by default, returns immediately without waiting unless `run_in_background=false` (soft-sleep wait: wakes early on new input, and the worker reports settlement later), accepts a `candidate` index to roll to a fallback model, and automatically rolls forward when a route is unavailable or start fails; the prompt's first line is `SEAT: <id>`. Candidates whose provider is listed in `seatDirectProviders` (comma-separated, default `antigravity-native`, empty disables) dispatch through `ctx.agents.create`/`resume` + `agent.followup` with a user-source message instead of `subagents.startActivation`; a resumed direct seat resumes its session and notifies the parent on background settlement. Every seat declaring `tools` gets a `seat-<id>` Agent preset (only declared tools mounted, persona is `SEAT.md`, no model field in presets, needs `allowedAgentPresets` on the host row, affects new agents only); a per-dispatch `## Session brief` may be appended and is never written back to `SEAT.md`. The plugin presets no director mode.
- Attention layer: the first agent of each model library creates `.dsh/<family>/<model>/memory/attention.json` (identity resolved through aliases); cold start never reads it, and close-out maintains it through `meta_attention` or `bin/attention.mjs`.
- Library layout:

```text
.dsh/meta/tasktypes.json         project task-type registry
.dsh/meta/config.json            project config {modelAliases, bootstrapSubagents, subagentPrompt, ...}
.dsh/meta/SUBAGENTS.md           child-only prompt replacing the parent set
.dsh/meta/seats/<id>/            seat.json and SEAT.md
.dsh/business-skills/<name>/SKILL.md  seat-visible business skills (heuristic methods, configured by seatSkillsDir)
.dsh/public/meta/*.md            strong-loaded prompts for every task type
.dsh/public/<taskType>/          per-type knowledge, search-only; the must-read manual is .dsh/skills/<type>/SKILL.md
.dsh/<family>/<model>/           per-model library dir
.dsh/<family>/<model>/meta.md    per-model second-level meta
.dsh/<family>/<model>/memory/attention.json  attention layer
.dsh/custom_tools/<taskType>/<group>/    workspace custom-tool library
```

### Interfaces and configuration

Bundle/patch config keys and defaults: `enabled=true`, `scaffold="fill"`, `routeMaxFiles=40`, `inventoryPlan=false`, `bootstrap=true`, `bootstrapMaxChars=64000`, `bootstrapSubagents=false`, `subagentPrompt=true`, `subagentPromptFile="SUBAGENTS.md"`, `custToolOutlineChars=4000`, `custToolTimeoutMs=120000`, `custToolBackgroundAfterMs=1000` (`0..600000` ms, auto-background threshold for blocking `op=run`, live-editable via Settings), `custToolPython="python"`, `custToolSharedDirs="shared"`, `freezeSdk=false`, `incrementalCatalog=false`, `catalogNoticeChannel="context"` (`context` or `user`), `skillVisibility={}`, `presetTheme` and `themes` (volatile, maintained by settings), `seatProvider="spawn"` (subagent transport provider used by `meta_seat dispatch`), `seatDirectProviders="antigravity-native"` (comma-separated providers dispatched directly through `ctx.agents`; empty disables), `seatSkillsDir="business-skills"` (seat business-skill directory relative to `.dsh`, or an absolute path).

- Independent Settings column `Meta-tools 配置`:
  - `GET/POST /api/meta-tools/knobs`: reads/writes settings fields persisted at `$DSH_HOME/meta-tools/config.json`; fields include `enabled`, `inventoryPlan`, `bootstrap`, `bootstrapMaxChars`, `bootstrapSubagents`, `bootstrapChannel`, `bootstrapContextPlacement`, `routeMaxFiles`, `scaffold`, `root`, `custToolOutlineChars`, `custToolTimeoutMs`, `custToolBackgroundAfterMs`, `custToolPython`, `custToolSharedDirs`, `freezeSdk`, `incrementalCatalog`, `catalogNoticeChannel`, `seatProvider`, `seatDirectProviders`, `seatSkillsDir`.
  - `GET/POST /api/meta-tools/config`: themes, active theme, `subagentPrompt`, `subagentPromptFile`, `bootstrapSubagents`, seat list and the latest seat-preset report; POST accepts `seat` (save a seat), `removeSeat`, and `seatPrompt` (save its prompt file); write requests are same-origin checked.
  - `GET/POST /api/meta-tools/seat-file`: opens or saves a seat's prompt file by `id` (returns workspace-relative path and text).
  - The Settings seats section edits candidate models, reasoning effort, tool face and purpose directly, and jumps to the corresponding SEAT.md prompt file for viewing and saving.

### Storage and limits

- Library root: explicit config `root` wins; otherwise the calling session's working directory, falling back to `process.cwd()` at activation.
- Tool `output.render` must return a content-parts array; `routeMaxFiles` is the must-read path cap and is deliberately not model-editable.
- Maintain meta files with native `read`/`write`/`edit`/`grep` tooling; `meta_route` returns workspace-relative paths that the model opens with its native read tool.

### Install and tests

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-meta-tools
dsh plugin --profile desktop add link:<absolute path to plugin>   # local source
```

Run `pnpm test` (or `npm test`) from `meta-tools/`, or run the package's `test/*.mjs` files directly; `run.mjs` passes 32/32 and `tool-lib.test.mjs` passes 30/30 (`fail=0`). The test preload resolves peer packages from the host bundle and falls back to minimal stubs otherwise.

### Attribution and upstream

- Integrates [dsh-tool-search](https://github.com/Letter2025/dsh-tool-search) 0.1.20 (author Letter2025, MIT): `lib/tools/*.js` and `lib/tool-search.js` are its bundled/adapted tool-search and progressive-disclosure engine; the upstream license text ships as `LICENSE.upstream`, and source/license details are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
