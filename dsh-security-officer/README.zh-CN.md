# @dinwlooc/dsh-security-officer

[![npm](https://img.shields.io/npm/v/@dinwlooc/dsh-security-officer.svg)](https://www.npmjs.com/package/@dinwlooc/dsh-security-officer)
[![license](https://img.shields.io/npm/l/@dinwlooc/dsh-security-officer.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)

[English](README.md) | **简体中文**

## 面向用户

### 定位

DeepSeek Harness 的插件安全官：以只读能力审计为基础，向操作员提供插件生态近况与宿主运行健康，并通过宿主插件管理器执行一键全量扫描、更新与统一检查（全面安全更新）。能力审计沿用并扩展 dsh-xray 的思路：扫描已安装插件的源码，标出网络、子进程/Shell、文件系统、环境变量与动态代码执行五类敏感触点；命中只是“源码里出现了该模式”的启发式证据，不是“插件恶意”的结论。本插件不执行被扫描代码，也不修改被扫描插件；版本查询与安装始终委托给宿主 `pluginManager` 服务。

### 开箱即用

- 安全官主页（会话标签与 Harness 级主栏面板）展示生态脉冲仪表、能力分布、宿主健康、全部插件清单、安全插件联动矩阵、加权风险分与能力发现，并提供刷新、扫描更新与全面安全更新动作。
- 模型工具 `security_audit`、`security_officer_update`（`scan`/`update`/`check`/`full`）、`security_officer_config` 与 `security_officer_patch` 提供只读能力发现与宿主状态、执行统一检查、把版本查询/更新委托给宿主插件管理器，并管理声明式本地补丁；插件不执行被扫描代码，也不直接修改被扫描插件。

### 与其他插件的相互作用

- 扫描已安装插件（profile 依赖中带 `dsh` 字段的插件包，或显式路径），覆盖 `network`、`shell`、`fs`、`env`、`eval` 五类；命中只是启发式模式证据而非结论，注释、字符串与测试文件也可能命中。
- 通过 provider 无关适配器联动安全插件：读取 `dsh-plugin-airlock` 报告（待确认决策提供重新扫描/确认并启用 RPC 动作，异常工况单列）、`dsh-score` 评分与 `@toryn899/dsh-plugin-trust` 信任报告；已冻结且只有单条自评记录的 `dsh-cert-mcp` 明确不入选受支持联动；不兼容适配器降级为接口不匹配。更新经宿主 `pluginManager` 执行，可能返回 `restart-required`；Git 组合包标记 `needs-spec` 不自动更新。同时发布 `GET /security-officer/api/read-model`、`GET /security-officer/api/changelog` 与 `officerPlatform` 服务；更新 POST 要求同源。信任联动标记为实验性；适配器带成熟度/来源徽标（实验性联动、本地补丁），补丁适配器读取自身本地化 display 文案，不按插件名写死分支。

### 自定义行为

- 使用 `security_officer_config`（`list`/`get`/`set`）或编辑持久化文件 `$DSH_HOME/security-officer/config.json` 修改 `enabled`、`patchesEnabled`、扫描上限（`maxFiles`、`maxFileBytes`、`maxDepth`、`maxHitsPerCategory`）、`categories`、`scanExtensions`、`profile`、`includePrerelease`、自动检查 TTL、`riskWeights` 与 `watchedPlugins`；持久化值覆盖插件配置与默认表，profile 环境变量在扫描时读取。
- 通过界面动作或 `POST /security-officer/api/update`（`{action}`，校验同源）执行 scan/update/check/full，`security_officer_update` 同理；`enabled=false` 时 `security_audit` 返回禁用结果且不扫描文件。这些控制在插件已安装时有效；版本更新仍取决于宿主插件管理器与重启/HMR 状态。

## 面向开发者

### 功能与行为

- 能力审计：默认扫描当前 profile 依赖中带 `dsh` 字段的插件包，也可传入显式目录路径；覆盖 `network`、`shell`、`fs`、`env`、`eval` 五类，跳过 `node_modules` 与点开头项。
- 全面安全更新：`security_officer_update` 支持 `scan`（调用宿主 `listBundles`/`listVersions` 找出可更新的兼容稳定版）、`update`（扫描后经宿主 `updateBundle` 逐个更新）、`check`（仅本地统一检查）、`full`（扫描 → 更新 → 统一检查）。
- 更新选版：跳过不兼容、已弃用与（默认）预发布版本；Git 组合包标记 `needs-spec`，不自动更新。
- 统一检查：能力审计发现、宿主组合包健康（数量、启用、缺失、加载异常）、全部组合包清单（含安装、启用、官方、可更新与异常状态；按官方、npm 作者、本地来源分类，前端可折叠分组）、插件运行态健康（内部读取 Cordis fiber 状态与迁移历史）以及受观测安全插件的安装/启用状态。安全官覆盖所有插件，不只覆盖安全类插件。
- 双入口主页面：保留会话标题栏下方的会话视图标签“安全官 / Security Officer”（不遮挡输入框、占满会话内容区），同时作为 Harness 级全局面板提供左侧导航栏入口并在主栏面板中展示；两处均展示生态脉冲仪表、能力分布条形图、宿主健康、全部插件清单、安全插件联动矩阵与能力发现，提供刷新、扫描更新与全面安全更新按钮。主栏入口使用独立布局类适配主面板容器。能力发现以可折叠胶囊展示，展开后逐条列出命中位置与风险类型；并排面板等高并在面板内部滚动；全部插件清单面板本身默认折叠并在标题显示状态统计，内部各来源分组也默认折叠；DeepSeek Harness 本体更新日志整卡可折叠，默认仅显示当前版本是否最新。
- 加权风险分：后端按能力类别计算加权风险点数（不封顶），并拆成两个仪表：低风险含文件系统、环境变量与本地/更新源网络；高风险含 Shell、动态求值、远程/未知网络与宿主异常。各项权重通过 `riskWeights` 配置；风险结果随统一检查返回，前端只负责展示。
- 渐进加载与事件驱动刷新：`overview` 立即返回本地检查与已有版本扫描缓存，版本查询在后台执行并在结果中标记 `versionScan.pending`；前端先渲染浏览器缓存的最近一次总览并后台刷新，通过 `/security-officer/api/events` 事件流（SSE）在后台版本检查完成或宿主插件清单变化（`plugin-manager/changed`）时自动重新加载，不再轮询。首次读取与宿主插件清单变化触发自动版本检查；扫描更新优先查询 npm 来源插件并逐项回报进度，官方与本地组合包延后查询；全面更新或批量更新成功后同步清除对应插件的“可更新”标记，无需再手动扫描。
- 待确认决策与异常工况：读取 `dsh-plugin-airlock` 等安全插件的报告并分为两组。需要决策启动的已停用已安装插件列入“待确认决策”，提供集中的“重新扫描”与“确认并启用”按钮；已启用但仍被 Airlock 提示扫描不完整或告警的插件单列为“异常工况”，仅提供重新扫描，避免启用后仍留在待确认决策中。`@toryn899/dsh-plugin-trust` 的审阅状态改走其路由动作而非 RPC：“标记已审阅”提交 `POST /plugin-trust/review`（`{ reviewed: true }`）；只有未审阅或审阅过期项进入待确认决策/异常工况，已审阅但未启用的插件不进入这两个窗口。客户端决策动作只允许提交同源本地路径。
- 联动矩阵与建议安装：联动矩阵集中呈现监测、扫描与评分工具捕捉的信息：`dsh-plugin-airlock` 读取最近报告展示扫描器就绪/缺失清单、最近扫描结果与构建方案；`dsh-score` 读取 score 存储域展示最新评分，并把五维评分快照（安装、维护、文档、安全、规范）显示在对应插件清单行旁；`dsh-cert-mcp` 已冻结且注册表只有单条作者自评记录，作为方案维护者明确不保留其受支持联动。dsh-score 所需 CLI（gh/npm）缺失或不可用时在联动数据与统一问题列表中给出修复提醒；`@toryn899/dsh-plugin-trust` 读取持久化信任报告（last-report.json），在对应插件清单行展示风险等级与审阅状态，并在联动节点汇总高危、未声明、待审阅与契约问题数量；其额外扫描结果按能力口径合并进“能力审计发现”窗口与指标卡，与安全官同口径命中（shell/exec、network、fs、env）去重后只保留一份并补充声明状态，凭据、会话读取、进程控制、页面 DOM 等额外发现单独展示。`dsh-defend` 与 `dsh-dashcam` 不设联动，仅列入建议安装区（`dsh-defend` 自身功能细节无需由安全官集中）。矩阵节点分行说明自身功能与安全官联动方式，建议安装项只写自身功能；未验证或不建议的插件不再进入默认观测名单。核心检查与前端只消费通用适配器契约（`capability`、`collector`、`actions`、`provider` 等），不按插件名分支：决策/异常信号由适配器归一化为带 `provider` 与 `actions` 的通用条目，前端按动作列表渲染按钮并通过动作声明的 RPC 方法调用；更换业务效果相近的联动候选时，只需在适配器描述表中登记新候选并实现对应采集器，无需改动核心逻辑与前端。所有联动都经过适配器兼容检查（工具面、服务方法与数据契约），不兼容时标记为接口不匹配并降级为数据不可用。
- 能力审计风险着色：审计发现的类别标签按风险带着色，高风险（网络、Shell、动态求值）为红色，低风险（文件系统、环境变量）保持黄色。网络出口细分为本地、内网、业界常用域名、更新源、远程与未知，并逐一列数；本地、内网、常用域名与更新源计入低风险，远程与未知计入高风险。
- DeepSeek Harness 更新日志集成：吞并本地更新日志能力，明确跟踪 DeepSeek Harness 本体的版本发布说明而非本插件；`GET /security-officer/api/release-notes` 返回最新版本发布说明、落后版本数、风险更新计数与逐条风险要点；即使已是最新或版本列表中缺少中间版本，仍保留最新版本条目而不置空。
- 插件更新日志：随包提供 `changelog.json`（`dsh-officer-kit/changelog@1`），记录兼容层轮替与面向用户的变更；`GET /security-officer/api/changelog` 返回 `{ ok: true, section }`，读模型提供 `officer.changelog` 数据段；文件缺失或无效时降级并产出 DiagnosticIssue。前端用 `officerShell.ChangelogCard` 以“插件更新日志”标题渲染，与“DeepSeek Harness 更新日志”卡片分开显示。
- 声明式本地补丁通道（Phase 1）：全局 `patchesEnabled` 默认 `true`，但每个已保存补丁默认禁用，只有显式携带匹配 `sha256` 才能启用；补丁存放在 `$DSH_HOME/security-officer/patches/<id>.patch.json`，状态写入 `state.json`。仅接受 `dsh-home`/`profile-dir` 下的受限只读 JSON 源、点路径投影指标/信号、手动命令与 https 外链；可执行 JS、任意路由/RPC 写动作与覆盖活跃内置适配器一律拒绝。坏补丁或越界路径隔离为 `quarantined` 并产出 `layer: patch` 的 DiagnosticIssue。补丁适配器以 `origin: patch`、`maturity: experimental` 进入联动列表，携带指标/摘要/手动动作与本地化 display 文案，读模型新增 `officer.patches` 数据段。安全官为当前该通道唯一接入方；可执行 JS 留待 Phase 2，需 Owner 明确授权。`security_officer_patch` 工具支持 `list|validate|save|enable|disable|rollback`；`POST /security-officer/api/action` 在同源校验下接受 `patch-enable`/`patch-disable`/`patch-rollback` 与 `params` `{ id, sha256 }`。
- 鸣谢栏：页脚写明 `dsh-xray 0.11.0 [能力审计与运行态健康思路来源]` 与 `dsh-context [前端侧边栏/主面板样式与布局参考]`。
- 配置读写：`security_officer_config` 支持 `list/get/set`，写入 `$DSH_HOME/security-officer/config.json`。
- `enabled=false` 时 `security_audit` 返回禁用结果，不扫描文件。

### 接口与配置

**模型面工具**

| 工具 | 参数 | 返回 |
|---|---|---|
| `security_audit` | `paths?`、`categories?`、`maxFiles?` | `{ok, schema, capturedAt, scope, summary, plugins, warnings, issues}` |
| `security_officer_update` | `action`: `scan` / `update` / `check` / `full`（缺省 `scan`） | `{ok, schema, action, capturedAt, scan?, updates?, checks?, issues}` |
| `security_officer_config` | `action`: `list` / `get` / `set`；`key`、`value` | `{ok, keys, issues}` 或 `{ok, key, value, source, issues}` |
| `security_officer_patch` | `action`: `list` / `validate` / `save` / `enable` / `disable` / `rollback`；`patch`、`id`、`sha256` | `{ok, action, ..., issues}`；validate/save 返回补丁 `sha256`，enable 必须携带匹配值 |

**HTTP 路由**

| 路由 | 方法 | 说明 |
|---|---|---|
| `/security-officer/api/overview` | GET | 返回统一检查结果、快速动作描述、三角色 `issues` 与最近一次更新动作摘要 |
| `/security-officer/api/read-model` | GET | 版本化只读读模型（`dsh-officer-platform/read-model@1`）与 `security.*`、`officer.changelog`、`officer.patches` 数据段，同时经 `officerPlatform` 服务开放 |
| `/security-officer/api/changelog` | GET | 插件更新日志数据段（`dsh-officer-kit/officer.changelog@1`），返回 `{ ok: true, section }` |
| `/security-officer/api/action` | POST | 请求体 `{ actionId, params? }`，执行 refresh/scan/check/full 与 patch-enable/patch-disable/patch-rollback；要求同源 `Origin`/`Host`，返回带 `issues` 的 `ActionResult` |
| `/security-officer/api/update` | POST | 请求体 `{action}`，执行 `scan`/`update`/`check`/`full`，必须同源 `Origin`/`Host`（跨源返回 403），结果携带 `issues` |

**配置键（默认值）**

| 键 | 默认值 | 说明 |
|---|---|---|
| `enabled` | `true` | `security_audit` 总开关 |
| `patchesEnabled` | `true` | 声明式本地补丁通道总开关；单补丁仍默认禁用，显式携带匹配 sha256 才能启用 |
| `maxFiles` | `400` | 每包最多读取的源码文件数（1–5000） |
| `maxFileBytes` | `1048576` | 超过此字节数的文件跳过（256–10485760） |
| `maxDepth` | `6` | 相对包根的最大目录深度（0–12） |
| `maxHitsPerCategory` | `5` | 每类最多记录的命中文件数（1–100） |
| `categories` | `["network","shell","fs","env","eval"]` | 要扫描的类别子集 |
| `scanExtensions` | `[".js",".cjs",".mjs",".ts"]` | 视为源码的文件后缀 |
| `profile` | `""` | 环境变量未指定 profile 时要扫描的 profile 名 |
| `includePrerelease` | `false` | 更新选版是否允许预发布版本 |
| `updateCheckTtlSeconds` | `1800` | 自动版本检查开关：大于 0 时在首次读取与宿主插件清单变化（事件驱动）时检查；0 表示关闭自动检查 |
| `riskWeights` | `{fs:1, env:1, shell:6, eval:8, network:{local:1, intranet:1, common:2, update:2, remote:4, unknown:3}, hostError:8}` | 低/高风险分权重；可只传部分字段，会与默认值合并；每项取 0–100 |
| `watchedPlugins` | 安全插件包名列表 | 统一检查中报告安装/启用状态的插件名单 |

profile 解析顺序：`DSH_PROFILE_DIR` 环境变量 → `DSH_PROFILE` 环境变量对应的 `$DSH_HOME/profiles/<name>` → 配置 `profile` → `$DSH_HOME/profiles` 下唯一含 `package.json` 的 profile。

### 存储与边界

- 配置持久化文件：`$DSH_HOME/security-officer/config.json`，采用临时文件加改名写入。
- 本地补丁：`$DSH_HOME/security-officer/patches/<id>.patch.json` 与 `state.json`（记录保存/启用/停用/回滚审计）。补丁文件是不可信本地声明；坏文件隔离，源路径不得越出根目录或指向敏感位置，所有补丁均标注“本地补丁”。
- 生效优先级：持久化文件覆盖插件配置，插件配置覆盖默认表；`DSH_HOME` 与 profile 环境变量在扫描时读取。
- 能力审计是启发式静态模式扫描，不解析语法树、不做数据流或依赖归因，注释、字符串与测试文件中的模式也可能命中；不联网、不执行被评插件、不做动态沙箱；不能作为唯一安全裁决或发布门禁。
- 版本查询、兼容性判断与安装/更新全部由宿主插件管理器的 `listBundles`、`listVersions`、`updateBundle` 承担；本插件不直接调用包管理器。
- 更新可能因宿主 HMR 状态返回 `restart-required`；Git 组合包与不可更新来源在扫描结果中明确标记。
- 上游来源：dsh-xray 0.11.0（MIT，Copyright (c) 2026 alloevil）的能力审计分类与扫描方式、运行态 fiber 健康分类，归属与许可见 `THIRD_PARTY_NOTICES.md` 与 `LICENSE.upstream`。

### 安装与测试

```bash
dsh plugin --profile desktop add link:<本目录绝对路径>
dsh plugin --profile desktop add @dinwlooc/dsh-security-officer@0.3.0
```

```bash
node dsh-security-officer/test/run.mjs
# RESULT security-officer: pass=64 fail=0
```
