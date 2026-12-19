# @dinwlooc/dsh-meta-tools

[中文](#中文) · [English](#english)

## 中文

### 定位

DeepSeek Harness 宿主插件：提供在任意工作区 `.dsh/` 下建立与维护按模型划分的提示词和知识元层库所需的模型面工具与宿主集成，包含路由与冷启动计划、席位注册表、任务类型注册表、模型身份别名、主题预设、提示词注入、可检索工具面与元层工具。工具假设模型能遵守两阶段路由与原生文件工具纪律，不提供弱模型模式。`meta_route` 同时是本插件的排障器，在新工作区开箱即用时指导模型建立工作区 `.dsh` 环境；插件开发要求见 [REQUIREMENTS.md](REQUIREMENTS.md)。

### 归属与上游

- 集成 [dsh-tool-search](https://github.com/Letter2025/dsh-tool-search) 0.1.20（作者 Letter2025，MIT）的工具检索与渐进披露引擎；`lib/tools/*.js` 与 `lib/tool-search.js` 为其随包副本/适配，上游许可原文随包保存在 `LICENSE.upstream`，来源与许可全文见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
### 功能与行为

#### 模型面工具

| 工具 | 行为 |
|---|---|
| `meta_route` | 无参调用返回可路由任务类型、调用模型库目录、知识库入口、磁盘上的席位清单与提示；同时是唯一目录预填点（按会话工作区创建模型目录与任务类型目录）。传入 `taskType` 返回该类型必读提示词路径与行数（上限 `routeMaxFiles`），不内联正文也不扫描知识库；支持 `taskTypeAliases` 与 `skillDeclarations`；`inventoryPlan: true` 时无参调用附带各类型必读路径计划 |
| `meta_config` | 统一声明项目路由形式（1.0.0 合并原 `meta_tasktype`/`meta_alias`/`meta_theme`）：`domain=taskType` 管理 `.dsh/meta/tasktypes.json`（`list`/`register`/`remove`，墓碑保留目录但不路由）；`domain=alias` 管理 `.dsh/meta/config.json` 的 `modelAliases`（`list`/`set`/`remove`，拒绝空别名/自别名/环并警告跨系列）；`domain=theme` 查看/切换/编写主题预置（`get`/`set`/`setThemes`） |
| `meta_seat` | 独立席位工具：`list`/`show` 浏览 `.dsh/meta/seats/<id>/` 席位与提示词文件；`save`/`remove` 自定义席位（描述、有序模型候选、推理强度、基础工具面、角色、业务技能白名单 `skills` 与解锁表 `skillUnlocks`、SEAT.md 正文）；`dispatch` 按 OWLE 派单到席位 Worker，支持 `candidate` 候选索引滚动、路由失败自动向后滚动与 `run_in_background` 并行调遣；席位模型候选在 `seat.json` 的 `models` 数组，兼容旧 `model`/`reasoning_effort` |
| `custom_tool` | 访问工作区工具库 `.dsh/custom_tools`：`list`（类型清单或某类型工具名）、`show`（按类型/分组/工具读生成文档）、`run`（以 `argv` 数组执行已收录的 `.mjs`/`.py`，`shell: false`，工作区根为 cwd，超时 `custToolTimeoutMs`）、`refresh`（强制重扫）。文档由文件首段注释与导出函数签名生成；标题与目录对应；目录按真实任务类型注册表与公共区目录分类，未归类明确标出；首段注释含 `@module` 的文件只可导入、不进入工具清单/文档/`op=run`；长页超过 `custToolOutlineChars` 改回大纲；缓存位于 `.dsh/.cache/tool-docs/`，写缓存失败退回实时扫描；失效页面自动清理；仅 `op=run` 可执行扫描发现的工具 |
| `meta_kb` | 只读检查知识库命名：`list` 列出文章，`check` 报告命名违规，`next` 为指定字头分配下一编号；可按 `taskType` 限定目录 |
| `meta_attention` | 维护模型统忆层 `attention.json`：`list`/`show`/`record`/`archive`/`report`/`check`；记录注意力散失并注明所据条款，失效条目归档而非删除，统计驱动校准措辞强度；按任务类型输出失手次数/机会数/失手率（分母缺失或为零输出 unknown），`meta_route` 成功路由按会话登记一次机会数；`bin/attention.mjs` 为无工具面宿主提供同一 `lib/memory.js` 判据 |
| `tool_search` / `tool_describe` / `tool_call` / `tool_slimmer_catalog` / `tool_slimmer_update_config` | 随包分发（MIT，`LICENSE.upstream`）的工具检索与渐进披露引擎：已延迟工具只列名称（tier 上限 2），描述与 schema 按需取；会话首次非空披露后冻结整个工具面、`tools:sdk` 声明块与清单文本；冻结后新工具需新会话可见，调用已注销工具返回明确错误；`tool_slimmer_update_config` 可设分组、`coreMode` 等 |

工具面还支持技能分组门控：`godot-ai-orchestration` 与插件开发/市场相关工具组在对应技能加载前不出现在发现面，但仍在 `run_code` 内可调用；分组可在 patch 配置 `skillVisibility` 覆盖。

席位业务技能预设：席位声明 `skills` 时，其 `seat-<id>` 预设额外挂载隔离的 `skill-filesystem`（`includeDefaultRoots:false`，只读 `seatSkillsDir`）、`tool-skill`（`excludedSkills` 排除未入选业务技能与全局技能）和 `seat-skill-policy`（包导出 `@dinwlooc/dsh-meta-tools/seat-policy`）。`skillUnlocks` 把业务技能映射到额外工具；预设从创建起挂载基础工具与所有可解锁工具的并集，未加载对应技能前策略行用 `tools.restrict` 从 Agent 可见面隐藏、用 `tools.guard` 拦截程序内调用；`skill` 调用成功后仅对该 Agent 会话解锁，续派复用保持解锁，新 Worker 重新锁定。`skillUnlocks` 中未列入 `skills` 的键在读取/保存时丢弃。

#### 提示词注入与元层库

- `.dsh/public/meta/*.md` 经 `agent/created` 与 `system-prompt/assemble` 双路径注册为系统提示段 `dsh-meta-tools:bootstrap`（order 3140），同一会话不会重复注入；超过 `bootstrapMaxChars` 的块整块跳过、不截断。
- 子代理默认注入 `.dsh/meta/SUBAGENTS.md`（名称由 `subagentPromptFile` 配置）**替代**父会话提示词集，不受字数上限截断；文件缺失时按 `bootstrapSubagents` 决定是否注入父集；配置与文件存在性在设置栏报告。
- 另注册一条指向 `meta_route` 的系统提示段 `dsh-meta-tools:route-pointer`（order 3150）；知识论文由 `meta_kb` 命名规则识别，永不自动注入。
- 席位注册表：`.dsh/meta/seats/<id>/seat.json`（字段 `id`、`description`、`provider`、`models`（有序候选数组 `{provider?, model, reasoning_effort?, think?}`，兼容旧 `model`/`reasoning_effort`）、可选 `role`/`tools`/`skills`/`skillUnlocks`/`think`/`template`）与 `SEAT.md`；`meta_route` 返回有效席位清单（非法目录跳过，`present` 标记正文是否存在）。`meta_seat dispatch` 按候选顺序调遣，默认从 `candidate=0` 开始，可传 `candidate` 索引滚动到备用模型，路由不可用或启动失败时自动向后滚动；首行 `SEAT: <id>`。声明 `tools` 的席位会注册 `seat-<id>` Agent 预设（只挂声明工具，persona 为 `SEAT.md`，预设不含模型字段，需宿主行允许 `allowedAgentPresets`，仅对新代理生效）；可按次追加 `## Session brief`，不回写 `SEAT.md`。本插件不预设导演模式，调遣遵循 OWLE 规程。
- 统忆层：每个模型库首次出现时创建 `.dsh/<系>/<model>/memory/attention.json`（按身份别名解析模型身份）；冷启动不读取，收尾经 `meta_attention` 或 `bin/attention.mjs` 维护。
- 库布局：

```text
.dsh/meta/tasktypes.json         项目任务类型注册表
.dsh/meta/config.json            项目配置 {modelAliases, bootstrapSubagents, subagentPrompt, ...}
.dsh/meta/SUBAGENTS.md           子代理专用提示词（替代父集）
.dsh/meta/seats/<id>/            seat.json 与 SEAT.md
.dsh/business-skills/<name>/SKILL.md  席位可见业务技能（启发式方法，经 seatSkillsDir 配置）
.dsh/public/meta/*.md            全类型强注入提示词
.dsh/public/<taskType>/          按类型知识，仅检索；必读手册为 .dsh/skills/<type>/SKILL.md
.dsh/<系>/<model>/               每模型库目录
.dsh/<系>/<model>/meta.md        每模型二级 meta
.dsh/<系>/<model>/memory/attention.json  统忆层
.dsh/custom_tools/<taskType>/<group>/    工作区自定义工具库
```

### 接口与配置

bundle / patch 配置键与默认值：`enabled=true`、`scaffold="fill"`、`routeMaxFiles=40`、`inventoryPlan=false`、`bootstrap=true`、`bootstrapMaxChars=64000`、`bootstrapSubagents=false`、`subagentPrompt=true`、`subagentPromptFile="SUBAGENTS.md"`、`custToolOutlineChars=4000`、`custToolTimeoutMs=120000`、`custToolPython="python"`、`custToolSharedDirs="shared"`、`skillVisibility={}`、`presetTheme` 与 `themes`（可变，设置面维护）、`seatProvider="spawn"`（`meta_seat dispatch` 调用的 subagent 传输 provider）、`seatSkillsDir="business-skills"`（相对 `.dsh` 的席位业务技能目录，或绝对路径）。

- 设置页独立栏「Meta-tools 配置」：
  - `GET/POST /api/meta-tools/knobs`：读写设置字段并持久化到 `$DSH_HOME/meta-tools/config.json`；字段含 `enabled`、`inventoryPlan`、`bootstrap`、`bootstrapMaxChars`、`bootstrapSubagents`、`routeMaxFiles`、`scaffold`、`root`、`custToolOutlineChars`、`custToolTimeoutMs`、`custToolPython`、`custToolSharedDirs`、`seatProvider`、`seatSkillsDir`。
  - `GET/POST /api/meta-tools/config`：主题、活动主题、`subagentPrompt`、`subagentPromptFile`、`bootstrapSubagents`、席位列表与最近席位预设报告；POST 支持 `seat`（新建/保存席位）、`removeSeat`、`seatPrompt`（保存提示词文件），写请求校验同源。
  - `GET/POST /api/meta-tools/seat-file`：按 `id` 打开或保存席位提示词文件（返回工作区相对路径与正文）。
  - 设置栏席位区可直接编辑候选模型、推理强度、工具面与用途，并可跳转到对应的 SEAT.md 提示词文件进行查看和保存。

### 存储与边界

- 库根目录：显式配置 `root` 优先，否则取调用会话工作目录，激活时回落 `process.cwd()`。
- 工具 `output.render` 必须返回 content-parts 数组；`routeMaxFiles` 为路由必读路径上限，刻意不暴露为模型可写设置。
- 元层文件读写使用原生 `read`/`write`/`edit`/`grep` 工具；`meta_route` 返回的路径为工作区相对路径，模型用原生读取工具打开。

### 安装与测试

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-meta-tools
dsh plugin --profile desktop add link:<插件目录绝对路径>   # 本地源码
```

在 `meta-tools/` 下运行 `pnpm test`（或 `npm test`）或直接运行包内 `test/*.mjs` 脚本；当前实测全部通过：peer 4/4、sdk-trim 22/22、run 31、seat-tool 10、tool-search 58/58、tool-lib 29、kb 8、seat 注册表通过、seat-presets 35、seat-skills 12、describe-augment 13、attention-tool 14、memory 51、names-only 5、skill-visibility 6。测试预加载会把 peer 包解析到宿主 bundle，缺失时退回落桩。

## English

### Overview

A DeepSeek Harness host plugin providing the model-facing tools and host integrations needed to build and maintain a per-model prompt and knowledge meta library under `.dsh/` in any workspace: routing and cold-start plans, the seat registry, the task-type registry, model-identity aliases, theme presets, prompt injection, a searchable tool face with progressive disclosure, and meta-layer tools. The tools assume a model that follows two-phase routing and native file-tool discipline; there is no weak-model mode. `meta_route` also serves as this plugin's troubleshooter, guiding the model to establish the workspace `.dsh` environment on a fresh workspace; see [REQUIREMENTS.md](REQUIREMENTS.md) for the plugin development requirement.

### Attribution and upstream

- Integrates [dsh-tool-search](https://github.com/Letter2025/dsh-tool-search) 0.1.20 (author Letter2025, MIT): `lib/tools/*.js` and `lib/tool-search.js` are its bundled/adapted tool-search and progressive-disclosure engine; the upstream license text ships as `LICENSE.upstream`, and source/license details are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
### Features and behavior

#### Model-facing tools

| Tool | Behavior |
|---|---|
| `meta_route` | The zero-argument call returns routable task types, the calling model's library dir, the knowledge-base entry, on-disk seats and hints; it is also the sole provisioning point (creates model and task-type dirs from the session workspace). With `taskType` it returns must-read prompt paths and line counts (capped by `routeMaxFiles`), never inline bodies and never scanning the knowledge base; supports `taskTypeAliases` and `skillDeclarations`; with `inventoryPlan: true` the zero-arg call also returns the per-type must-read plan |
| `meta_config` | Unified project-routing declaration tool (1.0.0 merge of `meta_tasktype`, `meta_alias` and `meta_theme`): `domain=taskType` manages `.dsh/meta/tasktypes.json` (`list`/`register`/`remove`, tombstoned folders kept but not routed); `domain=alias` manages `modelAliases` in `.dsh/meta/config.json` (`list`/`set`/`remove`, rejects empty/self aliases and cycles, warns on cross-family); `domain=theme` views/switches/authors themes (`get`/`set`/`setThemes`) |
| `meta_seat` | Independent seat tool: `list`/`show` browse seats under `.dsh/meta/seats/<id>/` and their prompt file; `save`/`remove` customize a seat (description, ordered model candidates, reasoning effort, base tool face, role, business-skill allowlist `skills`, unlock map `skillUnlocks`, SEAT.md body); `dispatch` sends an OWLE seat-worker task with optional `candidate` index rollover, automatic roll-forward on failed routes, and `run_in_background` for parallel workers. Candidate models live in `seat.json` `models` with legacy `model`/`reasoning_effort` compatibility |
| `custom_tool` | Accesses the workspace tool library `.dsh/custom_tools`: `list` (type inventory or tool names of one type), `show` (generated docs by type/group/tool), `run` (executes a listed `.mjs`/`.py` with an argv array, `shell: false`, cwd workspace root, timeout `custToolTimeoutMs`), `refresh` (force rescan). Docs derive from the leading comment and exported signatures; headings mirror folders; folders are classified against the real task-type registry and shared dirs, with unknown folders marked unclassified; a leading `@module` comment marks a reference-only module excluded from inventory/docs/`op=run`; pages over `custToolOutlineChars` return an outline; cache lives at `.dsh/.cache/tool-docs/`, an unwritable cache degrades to live scan, stale pages are pruned, and only scanned tools can run |
| `meta_kb` | Read-only knowledge-base naming checks: `list` lists articles, `check` reports violations, `next` allocates the next number for a letter; optional `taskType` narrows the directory |
| `meta_attention` | Maintains the model attention layer `attention.json`: `list`/`show`/`record`/`archive`/`report`/`check`; records lapses with the violated clause, archives rather than deletes obsolete entries, and drives calibration strength from counts; reports per-type failures/opportunities/rate (unknown when the denominator is missing or zero), while `meta_route` records one opportunity per session on a successful route; `bin/attention.mjs` shares `lib/memory.js` criteria for hosts without the tool face |
| `tool_search` / `tool_describe` / `tool_call` / `tool_slimmer_catalog` / `tool_slimmer_update_config` | Vendored (MIT, `LICENSE.upstream`) tool-search and progressive-disclosure engine: deferred tools list names only (tier capped at 2) and return description/schema on demand; the first non-empty disclosure of a session freezes the whole tool face, the `tools:sdk` declaration block and manifest text; new tools need a new session, and calling an unregistered tool gives an explicit error; `tool_slimmer_update_config` sets groups, `coreMode`, etc. |

The tool face also supports skill-gated groups: the `godot-ai-orchestration` group and plugin-development/market tool group stay out of discovery surfaces until the matching skill loads, while remaining callable from `run_code`; groups are overridable through patch config `skillVisibility`.

Seat business-skill presets: when a seat declares `skills`, its `seat-<id>` preset also mounts an isolated `skill-filesystem` (`includeDefaultRoots:false`, reading only `seatSkillsDir`), `tool-skill` (`excludedSkills` removes unselected business skills and global skills), and `seat-skill-policy` (package export `@dinwlooc/dsh-meta-tools/seat-policy`). `skillUnlocks` maps business skills to extra tools; the preset mounts the union of base tools and all unlockable tools from creation, while the policy hides still-locked tools from the Agent face with `tools.restrict` and denies in-program calls with `tools.guard`. A successful `skill` call unlocks only for that Agent session; a reused Worker keeps its unlocks and a new Worker starts locked. `skillUnlocks` entries whose skill is absent from `skills` are dropped on read/save.

#### Prompt injection and meta library

- `.dsh/public/meta/*.md` is registered as system-prompt section `dsh-meta-tools:bootstrap` (order 3140) through both `agent/created` and `system-prompt/assemble`, never injected twice per session; a block that would exceed `bootstrapMaxChars` is skipped whole, never truncated.
- Delegated children receive `.dsh/meta/SUBAGENTS.md` (name configured by `subagentPromptFile`) **instead of** the parent prompt set, with no size cap; when the file is absent, `bootstrapSubagents` decides whether the parent set is injected; the settings column reports the switch and whether the file exists.
- A route-pointer system-prompt section `dsh-meta-tools:route-pointer` (order 3150) points the model to `meta_route`; knowledge papers are recognized by `meta_kb` naming rules and never auto-injected.
- Seat registry: `.dsh/meta/seats/<id>/seat.json` (fields `id`, `description`, `provider`, `models` (ordered candidate array `{provider?, model, reasoning_effort?, think?}`, legacy `model`/`reasoning_effort` still readable), optional `role`/`tools`/`skills`/`skillUnlocks`/`think`/`template`) and `SEAT.md`; `meta_route` returns the valid seat list (invalid dirs skipped, `present` reports whether the body exists). `meta_seat dispatch` starts at `candidate=0` by default, accepts a `candidate` index to roll to a fallback model, and automatically rolls forward when a route is unavailable or start fails; the prompt's first line is `SEAT: <id>`. Every seat declaring `tools` gets a `seat-<id>` Agent preset (only declared tools mounted, persona is `SEAT.md`, no model field in presets, needs `allowedAgentPresets` on the host row, affects new agents only); a per-dispatch `## Session brief` may be appended and is never written back to `SEAT.md`. The plugin presets no director mode; dispatch follows the OWLE protocol.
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

Bundle/patch config keys and defaults: `enabled=true`, `scaffold="fill"`, `routeMaxFiles=40`, `inventoryPlan=false`, `bootstrap=true`, `bootstrapMaxChars=64000`, `bootstrapSubagents=false`, `subagentPrompt=true`, `subagentPromptFile="SUBAGENTS.md"`, `custToolOutlineChars=4000`, `custToolTimeoutMs=120000`, `custToolPython="python"`, `custToolSharedDirs="shared"`, `skillVisibility={}`, `presetTheme` and `themes` (volatile, maintained by settings), `seatProvider="spawn"` (subagent transport provider used by `meta_seat dispatch`), `seatSkillsDir="business-skills"` (seat business-skill directory relative to `.dsh`, or an absolute path).

- Independent Settings column `Meta-tools 配置`:
  - `GET/POST /api/meta-tools/knobs`: reads/writes settings fields persisted at `$DSH_HOME/meta-tools/config.json`; fields include `enabled`, `inventoryPlan`, `bootstrap`, `bootstrapMaxChars`, `bootstrapSubagents`, `routeMaxFiles`, `scaffold`, `root`, `custToolOutlineChars`, `custToolTimeoutMs`, `custToolPython`, `custToolSharedDirs`, `seatProvider`, `seatSkillsDir`.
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

Run `pnpm test` (or `npm test`) from `meta-tools/`, or run the package's `test/*.mjs` files directly; all currently pass: peer 4/4, sdk-trim 22/22, run 31, seat-tool 10, tool-search 58/58, tool-lib 29, kb 8, seat registry pass, seat-presets 35, seat-skills 12, describe-augment 13, attention-tool 14, memory 51, names-only 5, skill-visibility 6. The test preload resolves peer packages from the host bundle and falls back to minimal stubs otherwise.
