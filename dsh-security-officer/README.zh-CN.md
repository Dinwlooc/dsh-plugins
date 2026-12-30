# @dinwlooc/dsh-security-officer

[![npm](https://img.shields.io/npm/v/@dinwlooc/dsh-security-officer.svg)](https://www.npmjs.com/package/@dinwlooc/dsh-security-officer)
[![license](https://img.shields.io/npm/l/@dinwlooc/dsh-security-officer.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

[English](README.md) | **简体中文**

## 面向用户

### 定位

DeepSeek Harness 的插件安全官：向操作员提供插件生态近况与宿主运行健康，联动 `@dinwlooc/dsh-open-source-sentinel` 获取开源仓库、协议、发布、DSH 适配与静态安全发现，并通过宿主插件管理器执行先展示可勾选更新列表、经确认后再下载安装的插件更新与统一检查（全面插件更新）。安全官自身不扫描本地插件源码或密钥；版本查询与安装始终委托给宿主 `pluginManager` 服务。

### 开箱即用

- 安全官主页（会话标签与 Harness 级主栏面板）展示生态脉冲仪表、哨兵发现类别分布、宿主健康、全部插件清单、安全插件联动矩阵、哨兵派生风险分与联动发现，并提供刷新、扫描更新与全面插件更新动作。
- 模型工具 `security_officer_update`（`scan`/`check`；模型工具侧禁用插件更新）、`security_officer_config` 与 `security_officer_patch` 提供联动发现与宿主状态、执行统一检查、把版本查询/更新委托给宿主插件管理器，并管理声明式本地补丁；插件不直接修改被检查插件。

### 与其他插件的相互作用

- 通过 provider 无关适配器联动安全插件：读取 `dsh-plugin-airlock` 报告（待确认决策提供重新扫描/确认并启用 RPC 动作，异常工况单列）、`dsh-score` 评分与 `@toryn899/dsh-plugin-trust` 信任报告；已冻结且只有单条自评记录的 `dsh-cert-mcp` 明确不入选受支持联动；不兼容适配器降级为接口不匹配。更新经宿主 `pluginManager` 执行，可能返回 `restart-required`；Git 组合包标记 `needs-spec` 不自动更新。并通过 `openSourceSentinel` 服务或缓存（`cache.json`）联动 `@dinwlooc/dsh-open-source-sentinel`：联动矩阵展示开源哨兵的仓库、协议、发布与静态发现，打开安全官面板时（`GET /security-officer/api/overview?panel=open`）立即驱动哨兵对本地已安装插件执行检查，并在 `sentinelPanelWaitMs` 内等待检查完成后再返回总览；模型空闲时也可请求哨兵服务刷新已安装插件报告。同时发布 `GET /security-officer/api/read-model`、`GET /security-officer/api/changelog` 与 `officerPlatform` 服务；更新 POST 要求同源。信任联动标记为实验性；开源哨兵联动为稳定联动；适配器带成熟度/来源徽标（实验性联动、本地补丁），补丁适配器读取自身本地化 display 文案，不按插件名写死分支。
- 宿主弹窗提醒：新的安全决策、新的异常工况与可更新项进入一次性提醒队列（`$DSH_HOME/security-officer/notices.json` 记录已见 id，首次运行建立静默基线）；客户端在宿主 `shell.overlay` 插槽挂载宿主前端 `Toast`（`@deepseek-ai/dsh-client-ui-primitives`），经轮询与 SSE 触发，用户不在安全官界面时也会弹出，确认后调用 `POST /security-officer/api/notices/ack` 消音（`GET /security-officer/api/notices` 读取待提醒项）。
- 配置页卡片：面板“本地补丁”下方新增默认折叠的配置卡片（共享壳 `ConfigCard`），列出配置键、当前值、默认值与来源，可直接修改并经 `POST /security-officer/api/config` 写回、立即生效。
- 全面安全更新缓存优先：打开全面更新确认窗时优先展示已缓存的扫描结果并标注 `cached`，同时后台强制重扫；用户可直接按缓存勾选并确认（`params.cached=true`），服务端以缓存扫描应用更新，`runSecurityUpdate` 接受预置 `scan`。
- 升级后保底恢复（归因决策）：联动更新器（dsh-aupdate）更新过的插件若仍处于启用、且其自身运行条目确有 `FAILED`/具体错误，才视为更新引入的问题并生成「待决策」（用户开关停用、airlock 等门阀拦截、宿主 `incompatible-version` 版本门禁都不算）；决策可一键经宿主 `pluginManager` 回退到更新记录里的上一版本并复核运行态，进入 `overview`、读模型 `security.recovery` 段与宿主 Toast 提醒；回退结果写入 `$DSH_HOME/security-officer/recovery.json`，失败保留诊断与重试/忽略动作。`recoveryEnabled` 默认开、`recoveryWindowHours` 默认 24 小时；`recoveryAutoApprove` 默认 `false`，开启即全自动审批同一条决策（同一回退路径与记录）；待决策提醒属于持续提醒，消音后按 `recoveryRemindMinutes`（默认 30 分钟）再次弹出，决策被批准/忽略后停止；已过期的回退结果记录不会在面板与提醒中显示。
- 更新代理（单向只读联动）：安全官可切换更新代理，默认 `host`（宿主插件管理器），可选 `aupdate`（第三方更新系统 dsh-aupdate，实验性联动）。联动为单向只读：适配器读取 `$DSH_HOME/aupdate-settings.json`（或 `DSH_AUPDATE_SETTINGS`）、`aupdate-lastrun.json`、`aupdate-history.json` 与 `aupdate-failures.json`，转译成内核定义的数据接口，不写回、不调用其路由或工具；面板只显示其自动更新计划的各项信息（调度方式与参数、下次运行估计、上次结果、不更新名单、更新记录与失败抑制），不干预其自动任务的决策与配置。无论选择哪一方，内核都会聚合所有可用代理的更新项、按 `name@to` 去重合并来源、选定代理置顶后统一呈现。面板中的更新代理卡片位于异常工况卡片上方，仅在存在可用的第三方联动更新代理时出现，默认折叠；dsh-aupdate 同时写入联动矩阵（experimental、capability=updater，默认 `watchedPlugins` 包含它，矩阵行带实验性徽标并展示其自动任务与计划摘要）。

### 分析技能

- 随插件分发 `skills/security-analysis/SKILL.md`，加载时兜底复制到 `$DSH_HOME/skills/security-analysis/SKILL.md`；工具发现面是否与该 skill 绑定由部署配置决定。

### 自定义行为

- 使用 `security_officer_config`（`list`/`get`/`set`）或编辑持久化文件 `$DSH_HOME/security-officer/config.json` 修改 `enabled`、`patchesEnabled`、`updateAgent`、`profile`、自动检查 TTL、`sentinelRefreshOnIdle`、`sentinelRefreshTtlSeconds`、`sentinelPanelWaitMs`、`backfillEnabled`、`backfillMaxTargets` 与 `watchedPlugins`；持久化值覆盖插件配置与默认表，profile 环境变量在检查时读取。
- 位于“扫描更新”旁的“补全安全信息”按键筛选已安装、存在五维缺口且能明确定位仓库的插件：在会话视图中按 `props.sessionId` 查找该会话的活跃代理，并经宿主命令通道为该会话提交一条 `/score <repos...>` 命令；主面板或无活跃会话时改为返回 `/score <repo>` 回退命令并给出会话不可用诊断。面板不会直接调用任何插件工具，也不修改 `dsh-score`。
- 通过界面动作或 `POST /security-officer/api/update`（`{action, preview?, selected?}`，校验同源）执行 scan/update/check/full；`full` 以 `preview=true` 返回列表、以 `selected` 安装所选插件；模型工具 `security_officer_update` 只允许 `scan`/`check`，`update`/`full` 返回 `E_TOOL_UPDATE_DISABLED`；`enabled=false` 时 `security_officer_update` 返回禁用结果且不执行检查。这些控制在插件已安装时有效；版本更新仍取决于宿主插件管理器与重启/HMR 状态。

## 面向开发者

### 功能与行为

- 联动发现与本地插件检查：通用安全发现与风险分来自联动的开源哨兵服务或缓存（含信任联动发现）；安全官自身不执行本地插件源码扫描。面向开发者的哨兵发现会拆分到独立的“本地插件检查”面板，包括本地发布/适配建议以及本地测试子串或凭据式字符串检测（蓝/紫）。
- 全面插件更新：模型工具 `security_officer_update` 只支持 `scan`（调用宿主 `listBundles`/`listVersions` 找出可更新候选，Git 来源 bundle 经宿主 `pluginMarket` 获取 pinned commit spec）与 `check`（仅本地统一检查）；`update`/`full` 对模型工具禁用并返回 `E_TOOL_UPDATE_DISABLED`。插件更新只在安全官面板中由用户确认后执行：面板以 `preview=true` 扫描并列出可更新插件与适用的更新后审阅机制，用户勾选并最终确认后才以 `selected` 仅安装所选更新并运行统一检查；未确认不会下载或安装。扫描结果保留宿主 `omitted`、`attempts` 与候选版本列表，预发布版本按宿主原生规则不进入候选；安装结果回传 `failedAt`、`pendingBuilds`、`approvedBuilds` 与 `restore`；确认面板逐项展示来源 registry/Git spec、候选版本与数量、`omitted` 与 `attempts`，更新结果展示每条更新的失败阶段、错误、待批准构建脚本与恢复信息。每次更新后在短暂稳定窗口内检查运行态与宿主返回的 application：目标进入 `runtime.unhealthy` 且 fiber 为 `FAILED`/error、原本启用的目标变为停用或带错误，或结果为 `failed`/`cancelled` 时自动回退（宿主 `restore` 已成功视为已回退；否则经宿主 `removeBundle` 后以旧版本 spec 与 `enabled: true` 重新 `installBundle`），在 entry 上标记 `rolledBack`/`failureReason`、移出已应用扫描态并调整更新汇总。每次失败都会持久记录到 `$DSH_HOME/security-officer/update-failures.json`（schema `dsh-security-officer/update-failures@1`，最多 50 条），并以 `review` 级异常工况展示，直到用户点击“确认已处理”。
- 更新后审阅机制基本接口：适配层可在描述表声明 `mechanisms.reviewAfterUpdate`，采集器可按配置条件返回 `mechanisms.reviewAfterUpdate.active`（airlock 读取 `.airlock/settings.json` 的 `enforcement.unscanned`，`disable` 或默认时生效、`flag` 时失效）；更新确认窗与更新结果据此提醒用户更新后仍需完成该插件的审阅请求才会真正启用。
- 更新选版：跳过不兼容、已弃用与（默认）预发布版本；Git 组合包标记 `needs-spec`，不自动更新。
- 统一检查：联动哨兵发现、宿主组合包健康（数量、启用、缺失、加载异常）、全部组合包清单（含安装、启用、官方、可更新与异常状态；按官方、npm 作者、本地来源分类，前端可折叠分组）、插件运行态健康（内部读取 Cordis fiber 状态与迁移历史）以及受观测安全插件的安装/启用状态。安全官覆盖所有插件，不只覆盖安全类插件。
- 双入口主页面：保留会话标题栏下方的会话视图标签“安全官 / Security Officer”（不遮挡输入框、占满会话内容区），同时作为 Harness 级全局面板提供左侧导航栏入口并在主栏面板中展示；两处均展示生态脉冲仪表、发现类别分布条形图、宿主健康、全部插件清单、安全插件联动矩阵与联动发现，提供刷新、扫描更新与全面插件更新按钮。主栏入口使用独立布局类适配主面板容器。能力发现以可折叠胶囊展示，展开后逐条列出命中位置与风险类型；并排面板等高并在面板内部滚动；全部插件清单面板本身默认折叠并在标题显示状态统计，内部各来源分组也默认折叠；DeepSeek Harness 本体更新日志整卡可折叠，默认仅显示当前版本是否最新。
- 能力审计风险分：生态脉冲默认显示总能力审计范围，并可切换仅外部与仅本地。低风险分累加低风险类别权重（默认 1）；高风险分累加高风险权重（shell 6、eval 8、其余高风险 4、中风险 2）加宿主异常数乘 8（仅本地不含宿主异常）。各审计类别分别统计（admission、release、adaptation、license、local/local-test/local-secret、network、shell、fs、env、eval、credentials、session、process、ui、sentinel），未知类别不再归入 admission。风险结果随统一检查返回，前端只负责展示。
- 渐进加载与事件驱动刷新：`overview` 立即返回本地检查与已有版本扫描缓存，版本查询在后台执行并在结果中标记 `versionScan.pending`；前端先渲染浏览器缓存的最近一次总览并后台刷新，通过 `/security-officer/api/events` 事件流（SSE）在后台版本检查完成或宿主插件清单变化（`plugin-manager/changed`）时自动重新加载，不再轮询。首次读取与宿主插件清单变化触发自动版本检查；扫描更新优先查询 npm 来源插件并逐项回报进度，官方与本地组合包延后查询；全面更新或批量更新成功后同步清除对应插件的“可更新”标记，无需再手动扫描。
- 待确认决策与异常工况：读取 `dsh-plugin-airlock` 等安全插件的报告并分为两组。Airlock 因本地源码变更（批准摘要与当前摘要不一致）而关闭的已安装插件列入“待确认决策”，提供集中的“重新扫描”与“确认并启用”按钮；仅凭停用状态或未扫描记录不列入，避免把本来就未启用的插件误报为决策；原本启用后由操作员手动关闭、且 Airlock 账本没有新摘要变化的插件也不列入；已启用但仍被 Airlock 提示扫描不完整或告警的插件单列为“异常工况”，仅提供重新扫描，避免启用后仍留在待确认决策中。`@toryn899/dsh-plugin-trust` 的审阅状态改走其路由动作而非 RPC：“标记已审阅”提交 `POST /plugin-trust/review`（`{ reviewed: true }`）；只有未审阅或审阅过期项进入待确认决策/异常工况，已审阅但未启用的插件不进入这两个窗口。客户端决策动作只允许提交同源本地路径。
- 联动矩阵与建议安装：联动矩阵集中呈现监测、扫描与评分工具捕捉的信息：`dsh-plugin-airlock` 读取最近报告展示扫描器就绪/缺失清单、最近扫描结果与构建方案；`dsh-score` 读取 score 存储域展示最新评分；五维汇总（安装、维护、文档、安全、规范）由适配层向任意维度分配任意个来源，多个来源在同一维度上自动交叉核验（`dsh-score` 提供五维快照，`dsh-plugin-airlock` 的沙箱扫描分数作为安装维度来源），按已装包元数据构建的确定性目标目录（targetId 与别名）归并后显示在对应插件清单行旁；`dsh-cert-mcp` 已冻结且注册表只有单条作者自评记录，作为方案维护者明确不保留其受支持联动。dsh-score 所需 CLI（gh/npm）缺失或不可用时在联动数据与统一问题列表中给出修复提醒；`@toryn899/dsh-plugin-trust` 读取持久化信任报告（last-report.json），在对应插件清单行展示风险等级与审阅状态，并在联动节点汇总高危、未声明、待审阅与契约问题数量；其额外扫描结果合并进联动发现窗口与指标卡，同口径命中去重后只保留一份并补充声明状态，凭据、会话读取、进程控制、页面 DOM 等额外发现单独展示。`dsh-defend` 与 `dsh-dashcam` 不设联动，仅列入建议安装区（`dsh-defend` 自身功能细节无需由安全官集中）。矩阵节点分行说明自身功能与安全官联动方式，建议安装项只写自身功能；未验证或不建议的插件不再进入默认观测名单。核心检查与前端只消费通用适配器契约（`capability`、`collector`、`actions`、`provider` 等），不按插件名分支：决策/异常信号由适配器归一化为带 `provider` 与 `actions` 的通用条目，前端按动作列表渲染按钮并通过动作声明的 RPC 方法调用；更换业务效果相近的联动候选时，只需在适配器描述表中登记新候选并实现对应采集器，无需改动核心逻辑与前端。所有联动都经过适配器兼容检查（工具面、服务方法与数据契约），不兼容时标记为接口不匹配并降级为数据不可用。
- 发现类别标签：准入、发布、适配与协议四类标签带 `audience` 与 `tone`。开发者建议使用蓝色（低风险建议，例如测试子串/占位串）与紫色（必改建议），不计入面向用户的黄/红风险仪表；只有开启哨兵全生态扫描后，发布检查发现才转为面向用户的黄色警告与红色错误。
- DeepSeek Harness 更新日志集成：吞并本地更新日志能力，明确跟踪 DeepSeek Harness 本体的版本发布说明而非本插件；`GET /security-officer/api/release-notes` 返回最新版本发布说明、落后版本数、风险更新计数与逐条风险要点；即使已是最新或版本列表中缺少中间版本，仍保留最新版本条目而不置空。
- 插件更新日志：随包提供 `changelog.json`（`dsh-officer-kit/changelog@1`），记录兼容层轮替与面向用户的变更；`GET /security-officer/api/changelog` 返回 `{ ok: true, section }`，读模型提供 `officer.changelog` 数据段；文件缺失或无效时降级并产出 DiagnosticIssue。前端用 `officerShell.ChangelogCard` 以“插件更新日志”标题渲染，与“DeepSeek Harness 更新日志”卡片分开显示。
- 声明式本地补丁通道（Phase 1）：全局 `patchesEnabled` 默认 `true`，但每个已保存补丁默认禁用，只有显式携带匹配 `sha256` 才能启用；补丁存放在 `$DSH_HOME/security-officer/patches/<id>.patch.json`，状态写入 `state.json`。仅接受 `dsh-home`/`profile-dir` 下的受限只读 JSON 源、点路径投影指标/信号、手动命令与 https 外链；补丁可通过 `mechanisms.reviewAfterUpdate` 静态声明或按受限 JSON 源的 `whenPath/op/value`、`fromPath` 条件声明更新后审阅机制（可选 `effectivePath` 与本地化 `message`），由通用机制解析器弱耦合地接入更新确认窗与结果提醒，无需修改安全官源码；可执行 JS、任意路由/RPC 写动作与覆盖活跃内置适配器一律拒绝。坏补丁或越界路径隔离为 `quarantined` 并产出 `layer: patch` 的 DiagnosticIssue。补丁适配器以 `origin: patch`、`maturity: experimental` 进入联动列表，携带指标/摘要/手动动作与本地化 display 文案，读模型新增 `officer.patches` 数据段。安全官为当前该通道唯一接入方；可执行 JS 留待 Phase 2，需 Owner 明确授权。`security_officer_patch` 工具支持 `list|validate|save|enable|disable|rollback`；`POST /security-officer/api/action` 在同源校验下接受 `patch-enable`/`patch-disable`/`patch-rollback` 与 `params` `{ id, sha256 }`。
- 鸣谢栏：页脚写明 `dsh-xray 0.11.0 [运行态健康思路来源]` 与 `dsh-context [前端侧边栏/主面板样式与布局参考]`。
- 配置读写：`security_officer_config` 支持 `list/get/set`，写入 `$DSH_HOME/security-officer/config.json`。
- `enabled=false` 时 `security_officer_update` 返回禁用结果，不执行检查。

### 接口与配置

**模型面工具**

| 工具 | 参数 | 返回 |
|---|---|---|
| `security_officer_update` | `action`: `scan` / `check`（缺省 `scan`）；`update`/`full` 禁用并返回 `E_TOOL_UPDATE_DISABLED` | `{ok, schema, action, capturedAt, scan?, checks?, issues}` |
| `security_officer_config` | `action`: `list` / `get` / `set`；`key`、`value` | `{ok, keys, issues}` 或 `{ok, key, value, source, issues}` |
| `security_officer_patch` | `action`: `list` / `validate` / `save` / `enable` / `disable` / `rollback`；`patch`、`id`、`sha256` | `{ok, action, ..., issues}`；validate/save 返回补丁 `sha256`，enable 必须携带匹配值 |

**HTTP 路由**

所有路由经 `webServer.register` 显式声明宿主认证 `auth: 'required'`，由宿主完成准入；写路由另要求同源 `Origin`/`Host`。

| 路由 | 方法 | 说明 |
|---|---|---|
| `/security-officer/api/overview` | GET | 返回统一检查结果、快速动作描述、三角色 `issues` 与最近一次更新动作摘要 |
| `/security-officer/api/read-model` | GET | 版本化只读读模型（`dsh-officer-platform/read-model@1`）与 `security.*`、`officer.changelog`、`officer.patches` 数据段，同时经 `officerPlatform` 服务开放 |
| `/security-officer/api/changelog` | GET | 插件更新日志数据段（`dsh-officer-kit/officer.changelog@1`），返回 `{ ok: true, section }` |
| `/security-officer/api/action` | POST | 请求体 `{ actionId, params? }`，执行 refresh/scan/check/full/backfill（`full` 支持 `params.preview` 与 `params.selected`）与 patch-enable/patch-disable/patch-rollback；要求同源 `Origin`/`Host`，返回带 `issues` 与 `mechanisms` 的 `ActionResult`；`backfill` 只读并返回 `/score` 回退命令，不调用插件工具 |
| `/security-officer/api/update` | POST | 请求体 `{action, preview?, selected?}`，执行 `scan`/`update`/`check`/`full`，`full` 支持 `preview` 与 `selected`，必须同源 `Origin`/`Host`（跨源返回 403），结果携带 `issues` 与 `mechanisms` |
| `/security-officer/api/update-failures/ack` | POST | 请求体 `{failureId}`，确认并删除持久化更新失败记录，必须同源 `Origin`/`Host`，返回 `{ ok: true }` 或带 `DiagnosticIssue` 的 400/404 |

**配置键（默认值）**

| 键 | 默认值 | 说明 |
|---|---|---|
| `enabled` | `true` | 安全官工具总开关 |
| `patchesEnabled` | `true` | 声明式本地补丁通道总开关；单补丁仍默认禁用，显式携带匹配 sha256 才能启用 |
| `profile` | `""` | 环境变量未指定 profile 时要检查的 profile 名 |
| `recoveryEnabled` | `true` | 升级后保底恢复总开关：为归因于更新引入的未激活插件提供待决策回退 |
| `recoveryWindowHours` | `24` | 仅考虑该小时数内的第三方更新记录（1..168） |
| `recoveryAutoApprove` | `false` | 全自动审批开关：开启后自动批准同一条待决策（同一回退路径与记录） |
| `recoveryRemindMinutes` | `30` | 待决策提醒弹窗消音后再次提醒的分钟数；`0` 表示只弹一次 |
| `updateAgent` | `host` | 当前更新代理：`host` 为宿主插件管理器，`aupdate` 为第三方 dsh-aupdate 的只读联动；非法值被校验拒绝。内核仍聚合所有可用代理并去重 |
| `updateCheckTtlSeconds` | `1800` | 自动版本检查开关：大于 0 时在首次读取与宿主插件清单变化（事件驱动）时检查；0 表示关闭自动检查 |
| `sentinelRefreshOnIdle` | `true` | 模型空闲时是否允许联动的开源哨兵服务刷新已安装插件报告 |
| `sentinelRefreshTtlSeconds` | `1800` | 两次空闲哨兵刷新之间的最小秒数；`0` 表示每次空闲都允许 |
| `sentinelPanelWaitMs` | `6000` | 打开面板时总览等待开源哨兵本地检查完成的最大毫秒数；`0` 表示立即返回并依赖 SSE 刷新 |
| `backfillEnabled` | `true` | 是否提供只读的“补全安全信息”动作及其 `/score` 回退命令；设为 `false` 时禁用且无副作用 |
| `backfillMaxTargets` | `10` | 补全动作最多列出的缺口目标数（范围 1..100），每个目标生成一条 `/score` 命令 |
| `watchedPlugins` | 安全插件包名列表（含 `@dinwlooc/dsh-open-source-sentinel` 与 `dsh-aupdate`） | 统一检查中报告安装/启用状态的插件名单 |

profile 解析顺序：`DSH_PROFILE_DIR` 环境变量 → `DSH_PROFILE` 环境变量对应的 `$DSH_HOME/profiles/<name>` → 配置 `profile` → `$DSH_HOME/profiles` 下唯一含 `package.json` 的 profile。

### 存储与边界

- 配置持久化文件：`$DSH_HOME/security-officer/config.json`，采用临时文件加改名写入。
- 提醒队列：`$DSH_HOME/security-officer/notices.json` 保存已确认的决策/异常/可更新项 id（上限 800），首次写入即为基线。
- 更新失败记录：`$DSH_HOME/security-officer/update-failures.json` 保存失败更新（含已回退项，最多 50 条），直到操作员经面板或确认路由确认删除。
- 本地补丁：`$DSH_HOME/security-officer/patches/<id>.patch.json` 与 `state.json`（记录保存/启用/停用/回滚审计）。补丁文件是不可信本地声明；坏文件隔离，源路径不得越出根目录或指向敏感位置，所有补丁均标注“本地补丁”。
- 生效优先级：持久化文件覆盖插件配置，插件配置覆盖默认表；`DSH_HOME`、`OPEN_SOURCE_SENTINEL_HOME` 与 profile 环境变量在检查时读取。
- 联动发现分析由开源哨兵负责；安全官只读取其服务或缓存，不执行被检查插件。
- 版本查询、兼容性判断与安装/更新全部由宿主插件管理器的 `listBundles`、`listVersions`、`updateBundle` 承担；本插件不直接调用包管理器。更新代理 `aupdate` 只读取 dsh-aupdate 自身落盘的 settings/lastrun/history/failures 文件，不写入、不触发其检查或安装；对应文件缺失即视为未安装，坏文件降级为诊断问题。
- 更新可能因宿主 HMR 状态返回 `restart-required`；Git 组合包与不可更新来源在扫描结果中明确标记。
- 上游来源：运行态 fiber 健康分类改编自 dsh-xray 0.11.0（MIT，Copyright (c) 2026 alloevil），归属与许可见 `THIRD_PARTY_NOTICES.md` 与 `LICENSE.upstream`。

### 安装与测试

```bash
dsh plugin --profile desktop add link:<本目录绝对路径>
dsh plugin --profile desktop add @dinwlooc/dsh-security-officer@0.6.1
```

```bash
node dsh-security-officer/test/run.mjs
# RESULT security-officer: pass=85 fail=0
```
