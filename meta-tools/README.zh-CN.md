# @dinwlooc/dsh-meta-tools

[![npm](https://img.shields.io/npm/v/@dinwlooc/dsh-meta-tools.svg)](https://www.npmjs.com/package/@dinwlooc/dsh-meta-tools)
[![license](https://img.shields.io/npm/l/@dinwlooc/dsh-meta-tools.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

[English](README.md) | **简体中文**

## 面向用户

### 定位

DeepSeek Harness 宿主插件：提供在任意工作区 `.dsh/` 下建立与维护按模型划分的提示词和知识元层库所需的模型面工具与宿主集成，包含路由与冷启动计划、席位注册表、任务类型注册表、模型身份别名、主题预设、提示词注入、可检索工具面与元层工具。工具假设模型能遵守两阶段路由与原生文件工具纪律，不提供弱模型模式。`meta_route` 同时是本插件的排障器，在新工作区开箱即用时指导模型建立工作区 `.dsh` 环境；插件开发要求见 [REQUIREMENTS.md](REQUIREMENTS.md)。

### 开箱即用

- 提供 `meta_route`（路由、必读计划与 `.dsh` 预填）、`meta_config`、`meta_seat`、`custom_tool`、`meta_kb`、`meta_attention` 及 `tool_search`/`tool_describe`/`tool_call` 工具族；新工作区里无参调用 `meta_route` 即可获得任务类型、席位清单与下一步指引。
- 自动注入工作区 `.dsh/public/meta/*.md` 引导提示词与路由指针，首次使用时创建每模型库目录与统忆层文件，并提供带渐进披露的可检索工具面；席位业务技能可按 Agent 会话解锁额外工具。

### 与其他插件的相互作用

- 注册系统提示段 `dsh-meta-tools:bootstrap`（order 10300，位于宿主最后一段 `DEPLOYMENT_PERSONA_SUFFIX` 10200 之后）与 `dsh-meta-tools:route-pointer`（order 3150），冷启动必读因此总在系统提示最末尾；同时注册 `seat-<id>` Agent 预设并控制其工具面，只影响新代理。
- 随包分发的渐进披露引擎兼容 DSH 0.3.x 与 0.4.x；在会话首次非空披露时冻结整个工具面，其他插件之后注册的工具保持冻结。技能分组在对应技能加载前不出现在发现面，但仍可在 `run_code` 内调用；技能加载会触发一次受控刷新，使该组专向工具进入发现面，其他注册漂移仍保持冻结；席位预设在业务技能解锁前会限制工具。可选的实验性增量模式（`incrementalCatalog: true`）让延迟工具目录完全退出 runtime-context：基线清单、后续解锁增量与压缩后的重建清单均通过独立消息通道（`catalogNoticeChannel`：`context` = `developer/message`，`user` = `user/message`）逐行列出精确工具名，并在 `agent/request` 边界写入，位置早于 `time-context` 与系统提示更新，因此外部 runtime-context 重建不再携带目录，且通知位于可缓存前缀内。触发上下文压缩时短暂释放冻结内容并在下一步重发完整基线清单，同时清空排队通知。

### 自定义行为

- 通过设置页独立栏「Meta-tools 配置」或 HTTP 端点 `GET/POST /api/meta-tools/knobs`、`GET/POST /api/meta-tools/config`、`GET/POST /api/meta-tools/seat-file` 配置提示注入、路由上限、自定义工具执行、主题、席位定义及其提示词文件；knobs 持久化到 `$DSH_HOME/meta-tools/config.json`，写请求校验同源。
- bundle/patch 键（`enabled`、`scaffold`、`routeMaxFiles`、`inventoryPlan`、`bootstrap`、`bootstrapMaxChars`、`bootstrapSubagents`、`bootstrapChannel`、`bootstrapContextPlacement`、`subagentPrompt`、`subagentPromptFile`、`custToolOutlineChars`、`custToolTimeoutMs`、`custToolBackgroundAfterMs`、`custToolPython`、`custToolSharedDirs`、`freezeSdk`、`incrementalCatalog`、`catalogNoticeChannel`、`skillVisibility`、`presetTheme`、`themes`、`seatProvider`、`seatDirectProviders`、`seatSkillsDir`）提供初始值；库根目录按显式 `root`、调用会话工作目录、激活时 `process.cwd()` 顺序解析。`routeMaxFiles` 刻意不开放给模型修改。

## 面向开发者

### 功能与行为

#### 模型面工具

| 工具 | 行为 |
|---|---|
| `meta_route` | 无参调用返回可路由任务类型、调用模型库目录、知识库入口、磁盘上的席位清单与提示；同时是唯一目录预填点（按会话工作区创建模型目录与任务类型目录）。传入 `taskType` 返回该类型必读提示词路径与行数（上限 `routeMaxFiles`），不内联正文也不扫描知识库；支持 `taskTypeAliases` 与 `skillDeclarations`；`inventoryPlan: true` 时无参调用附带各类型必读路径计划 |
| `meta_config` | 统一声明项目路由形式（1.0.0 合并原 `meta_tasktype`/`meta_alias`/`meta_theme`）：`domain=taskType` 管理 `.dsh/meta/tasktypes.json`（`list`/`register`/`remove`，墓碑保留目录但不路由）；`domain=alias` 管理 `.dsh/meta/config.json` 的 `modelAliases`（`list`/`set`/`remove`，拒绝空别名/自别名/环并警告跨系列）；`domain=theme` 查看/切换/编写主题预置（`get`/`set`/`setThemes`） |
| `meta_seat` | 独立席位工具：`list`/`show` 浏览 `.dsh/meta/seats/<id>/` 席位与提示词文件；`save`/`remove` 自定义席位（描述、有序模型候选、推理强度、基础工具面、角色、业务技能白名单 `skills` 与解锁表 `skillUnlocks`、SEAT.md 正文）；`dispatch` 将自包含任务派给席位 Worker，支持 `candidate` 候选索引滚动与路由失败自动向后滚动，默认非阻塞（立即返回 agentId，`run_in_background=false` 为软睡眠等待：等待子代理期间可被新输入如用户消息唤醒，子代理继续运行并在结算时通知，不结束回合）；席位模型候选在 `seat.json` 的 `models` 数组，兼容旧 `model`/`reasoning_effort` |
| `custom_tool` | 访问工作区工具库 `.dsh/custom_tools`：`list`（类型清单或某类型工具名）、`show`（按类型/分组/工具读生成文档）、`run`（以 `argv` 数组执行已收录的 `.mjs`/`.py`，`shell: false`，工作区根为 cwd，超时 `custToolTimeoutMs`；阻塞执行（`.mjs` 与 `.py` `async=false`）接入宿主 `ctx.jobs` 服务自动转后台：先按 `attached:true` 等待 `custToolBackgroundAfterMs`（默认 `1000`ms，`0` 表示立即后台），阈值内完成则 `read`+`remove` 并返回原同步形状、不发后台通知；超时未完成则 `detach` 并立即返回 `jobId`，由模型用 `job_output`/`job_list` 取回；缺 `jobs` 或无会话 `owner` 回退旧同步执行；`.py` 默认保持原异步分离启动）、`refresh`（强制重扫）。文档由文件首段注释与导出函数签名生成；标题与目录对应；目录按真实任务类型注册表与公共区目录分类，未归类明确标出；首段注释含 `@module` 的文件只可导入、不进入工具清单/文档/`op=run`；长页超过 `custToolOutlineChars` 改回大纲；缓存位于 `.dsh/.cache/tool-docs/`，写缓存失败退回实时扫描；失效页面自动清理；仅 `op=run` 可执行扫描发现的工具 |
| `meta_kb` | 只读检查知识库命名：`list` 列出文章，`check` 报告命名违规，`next` 为指定字头分配下一编号；可按 `taskType` 限定目录 |
| `meta_attention` | 维护模型统忆层 `attention.json`：`list`/`show`/`record`/`archive`/`report`/`check`；记录注意力散失并注明所据条款，失效条目归档而非删除，统计驱动校准措辞强度；按任务类型输出失手次数/机会数/失手率（分母缺失或为零输出 unknown），`meta_route` 成功路由按会话登记一次机会数；`bin/attention.mjs` 为无工具面宿主提供同一 `lib/memory.js` 判据 |
| `tool_search` / `tool_describe` / `tool_call` / `tool_slimmer_catalog` / `tool_slimmer_update_config` | 随包分发（MIT，`LICENSE.upstream`）的工具检索与渐进披露引擎：已延迟工具只列名称（tier 上限 2），描述与 schema 按需取；会话首次非空披露后冻结整个工具面、`tools:sdk` 声明块与清单文本；冻结后新工具需新会话可见，调用已注销工具返回明确错误；`tool_slimmer_update_config` 可设分组、`coreMode` 等。`freezeSdk` 使冻结的 `tools:sdk` 声明块在技能解锁时也保持不变；实验性 `incrementalCatalog` 下，延迟工具目录不再写入 runtime-context：基线、解锁增量与压缩重建都通过独立通道列出精确工具名，注入早于 `time-context`，压缩时释放冻结面以便重建 |

工具面还支持技能分组门控，经由 patch 配置 `skillVisibility`（分组名 → 工具名模式）声明：受控工具在对应技能加载前不出现在发现面，但仍在 `run_code` 内可调用；内置不预置任何具体分组。

席位业务技能预设：席位声明 `skills` 时，其 `seat-<id>` 预设额外挂载隔离的 `skill-filesystem`（`includeDefaultRoots:false`，只读 `seatSkillsDir`）、`tool-skill`（`excludedSkills` 排除未入选业务技能与全局技能）和 `seat-skill-policy`（包导出 `@dinwlooc/dsh-meta-tools/seat-policy`）。`skillUnlocks` 把业务技能映射到额外工具；预设从创建起挂载基础工具与所有可解锁工具的并集，未加载对应技能前策略行用 `tools.restrict` 从 Agent 可见面隐藏、用 `tools.guard` 拦截程序内调用；`skill` 调用成功后仅对该 Agent 会话解锁，续派复用保持解锁，新 Worker 重新锁定。`skillUnlocks` 中未列入 `skills` 的键在读取/保存时丢弃。

#### 提示词注入与元层库

- `.dsh/public/meta/*.md` 经 `agent/created` 与 `system-prompt/assemble` 双路径注册为系统提示段 `dsh-meta-tools:bootstrap`（order 10300，位于宿主内置最后一段之后），同一会话不会重复注入；实验性 `bootstrapChannel: "context"` 可改为运行时上下文注入，`bootstrapContextPlacement` 决定位于延迟工具目录之前（默认 `before`）或之后（`after`）；超过 `bootstrapMaxChars` 的块整块跳过、不截断。
- 子代理默认注入 `.dsh/meta/SUBAGENTS.md`（名称由 `subagentPromptFile` 配置）**替代**父会话提示词集，不受字数上限截断；文件缺失时按 `bootstrapSubagents` 决定是否注入父集；配置与文件存在性在设置栏报告。
- 另注册一条指向 `meta_route` 的系统提示段 `dsh-meta-tools:route-pointer`（order 3150）；知识论文由 `meta_kb` 命名规则识别，永不自动注入。
- 席位注册表：`.dsh/meta/seats/<id>/seat.json`（字段 `id`、`description`、`provider`、`models`（有序候选数组 `{provider?, model, reasoning_effort?, think?}`，兼容旧 `model`/`reasoning_effort`）、可选 `role`/`tools`/`skills`/`skillUnlocks`/`think`/`template`）与 `SEAT.md`；`meta_route` 返回有效席位清单（非法目录跳过，`present` 标记正文是否存在）。`meta_seat dispatch` 按候选顺序调遣，默认从 `candidate=0` 开始，默认立即返回不等待（`run_in_background=false` 走软睡眠等待：等待期间可被新输入唤醒，子代理结算时另行通知），可传 `candidate` 索引滚动到备用模型，路由不可用或启动失败时自动向后滚动；首行 `SEAT: <id>`。候选 provider 命中 `seatDirectProviders`（逗号分隔，默认 `antigravity-native`，空串关闭）时改走 `ctx.agents.create`/`resume` + `agent.followup` 的 user 来源消息直连，不再经 `subagents.startActivation`；直连席位续聊会恢复同一会话，后台完成时向父代理发送结算通知。声明 `tools` 的席位会注册 `seat-<id>` Agent 预设（只挂声明工具，persona 为 `SEAT.md`，预设不含模型字段，需宿主行允许 `allowedAgentPresets`，仅对新代理生效）；可按次追加 `## Session brief`，不回写 `SEAT.md`。本插件不预设导演模式。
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

bundle / patch 配置键与默认值：`enabled=true`、`scaffold="fill"`、`routeMaxFiles=40`、`inventoryPlan=false`、`bootstrap=true`、`bootstrapMaxChars=64000`、`bootstrapSubagents=false`、`subagentPrompt=true`、`subagentPromptFile="SUBAGENTS.md"`、`custToolOutlineChars=4000`、`custToolTimeoutMs=120000`、`custToolBackgroundAfterMs=1000`（`0..600000` ms，阻塞 `op=run` 超阈值自动转宿主后台，热生效）、`custToolPython="python"`、`custToolSharedDirs="shared"`、`freezeSdk=false`、`incrementalCatalog=false`、`catalogNoticeChannel="context"`（`context` 或 `user`）、`skillVisibility={}`、`presetTheme` 与 `themes`（可变，设置面维护）、`seatProvider="spawn"`（`meta_seat dispatch` 调用的 subagent 传输 provider）、`seatDirectProviders="antigravity-native"`（逗号分隔的直连 provider，命中时经 `ctx.agents` 直连，空串关闭）、`seatSkillsDir="business-skills"`（相对 `.dsh` 的席位业务技能目录，或绝对路径）。

- 设置页独立栏「Meta-tools 配置」：
  - `GET/POST /api/meta-tools/knobs`：读写设置字段并持久化到 `$DSH_HOME/meta-tools/config.json`；字段含 `enabled`、`inventoryPlan`、`bootstrap`、`bootstrapMaxChars`、`bootstrapSubagents`、`bootstrapChannel`、`bootstrapContextPlacement`、`routeMaxFiles`、`scaffold`、`root`、`custToolOutlineChars`、`custToolTimeoutMs`、`custToolBackgroundAfterMs`、`custToolPython`、`custToolSharedDirs`、`freezeSdk`、`incrementalCatalog`、`catalogNoticeChannel`、`seatProvider`、`seatDirectProviders`、`seatSkillsDir`。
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

在 `meta-tools/` 下运行 `pnpm test`（或 `npm test`）或直接运行包内 `test/*.mjs` 脚本；`run.mjs` 32 项与 `tool-lib.test.mjs` 30 项实测全过（`fail=0`）。测试预加载会把 peer 包解析到宿主 bundle，缺失时退回落桩。

### 归属与上游

- 集成 [dsh-tool-search](https://github.com/Letter2025/dsh-tool-search) 0.1.20（作者 Letter2025，MIT）的工具检索与渐进披露引擎；`lib/tools/*.js` 与 `lib/tool-search.js` 为其随包副本/适配，上游许可原文随包保存在 `LICENSE.upstream`，来源与许可全文见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
