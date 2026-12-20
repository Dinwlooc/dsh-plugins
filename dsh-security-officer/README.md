# @dinwlooc/dsh-security-officer

[中文](#中文) · [English](#english)

## 中文

### 定位

DeepSeek Harness 的插件安全官：以只读能力审计为基础，向操作员提供插件生态近况与宿主运行健康，并通过宿主插件管理器执行一键全量扫描、更新与统一检查（全面安全更新）。能力审计沿用并扩展 dsh-xray 的思路：扫描已安装插件的源码，标出网络、子进程/Shell、文件系统、环境变量与动态代码执行五类敏感触点；命中只是“源码里出现了该模式”的启发式证据，不是“插件恶意”的结论。本插件不执行被扫描代码，也不修改被扫描插件；版本查询与安装始终委托给宿主 `pluginManager` 服务。

### 功能与行为

- 能力审计：默认扫描当前 profile 依赖中带 `dsh` 字段的插件包，也可传入显式目录路径；覆盖 `network`、`shell`、`fs`、`env`、`eval` 五类，跳过 `node_modules` 与点开头项。
- 全面安全更新：`security_officer_update` 支持 `scan`（调用宿主 `listBundles`/`listVersions` 找出可更新的兼容稳定版）、`update`（扫描后经宿主 `updateBundle` 逐个更新）、`check`（仅本地统一检查）、`full`（扫描 → 更新 → 统一检查）。
- 更新选版：跳过不兼容、已弃用与（默认）预发布版本；Git 组合包标记 `needs-spec`，不自动更新。
- 统一检查：能力审计发现、宿主组合包健康（数量、启用、缺失、加载异常）、全部组合包清单（含安装、启用、官方、可更新与异常状态；按官方、npm 作者、本地来源分类，前端可折叠分组）、插件运行态健康（内部读取 Cordis fiber 状态与迁移历史）以及受观测安全插件的安装/启用状态。安全官覆盖所有插件，不只覆盖安全类插件。
- 会话视图主页面：在标题栏下方占满整个会话内容区的会话视图标签“安全官 / Security Officer”中展示生态脉冲仪表、能力分布条形图、宿主健康、全部插件清单、安全插件联动矩阵与能力发现；提供刷新、扫描更新与全面安全更新按钮。页面不遮挡输入框，并用满内容区高度。能力发现以可折叠胶囊展示；并排面板等高并在面板内部滚动；全部插件清单面板本身默认折叠并在标题显示状态统计，内部各来源分组也默认折叠；更新日志整卡可折叠，默认仅显示当前版本是否最新。
- 加权风险分：后端按能力类别计算加权风险点数（不封顶），并拆成两个仪表：低风险含文件系统、环境变量与本地/更新源网络；高风险含 Shell、动态求值、远程/未知网络与宿主异常。各项权重通过 `riskWeights` 配置；风险结果随统一检查返回，前端只负责展示。
- 渐进加载：`overview` 立即返回本地检查与已有版本扫描缓存，版本查询在后台执行并在结果中标记 `versionScan.pending`；前端先渲染浏览器缓存的最近一次总览并后台刷新，检测到后台版本检查未完成时定时拉取更新，不阻塞首屏。扫描更新优先查询 npm 来源插件并逐项回报进度，官方与本地组合包延后查询；全面更新或批量更新成功后同步清除对应插件的“可更新”标记，无需再手动扫描。
- 待确认决策与异常工况：读取 `dsh-plugin-airlock` 等安全插件的报告并分为两组。需要决策启动的已停用已安装插件列入“待确认决策”，提供集中的“重新扫描”与“确认并启用”按钮；已启用但仍被 Airlock 提示扫描不完整或告警的插件单列为“异常工况”，仅提供重新扫描，避免启用后仍留在待确认决策中。
- 联动矩阵与建议安装：联动矩阵集中呈现监测、扫描、评分与认证工具捕捉的信息：`dsh-defend` 展示规则包版本与外部扫描器；`dsh-plugin-airlock` 读取最近报告展示扫描器就绪/缺失清单、最近扫描结果与构建方案；`dsh-score` 读取 score 存储域展示最新评分，并把五维评分快照（安装、维护、文档、安全、规范）显示在对应插件清单行旁；`dsh-cert-mcp` 读取内置认证库展示条目数、生成日期与等级分布。`dsh-dashcam` 右下角已有入口，不设联动，仅列入建议安装区。矩阵节点分行说明自身功能与安全官联动方式，建议安装项只写自身功能；未验证或不建议的插件不再进入默认观测名单。所有联动都经过适配器兼容检查（工具面、服务方法与数据契约），不兼容时标记为接口不匹配并降级为数据不可用。
- 能力审计风险着色：审计发现的类别标签按风险带着色，高风险（网络、Shell、动态求值）为红色，低风险（文件系统、环境变量）保持黄色。网络出口细分为本地、内网、业界常用域名、更新源、远程与未知，并逐一列数；本地、内网、常用域名与更新源计入低风险，远程与未知计入高风险。
- 更新日志集成：吞并本地更新日志能力，`GET /security-officer/api/release-notes` 返回最新版本发布说明、落后版本数、风险更新计数与逐条风险要点；即使已是最新或版本列表中缺少中间版本，仍保留最新版本条目而不置空。
- 鸣谢栏：页脚写明 `dsh-xray 0.11.0 [能力审计与运行态健康思路来源]`。
- 配置读写：`security_officer_config` 支持 `list/get/set`，写入 `$DSH_HOME/security-officer/config.json`。
- `enabled=false` 时 `security_audit` 返回禁用结果，不扫描文件。

### 接口与配置

**模型面工具**

| 工具 | 参数 | 返回 |
|---|---|---|
| `security_audit` | `paths?`、`categories?`、`maxFiles?` | `{ok, schema, capturedAt, scope, summary, plugins, warnings}` |
| `security_officer_update` | `action`: `scan` / `update` / `check` / `full`（缺省 `scan`） | `{ok, schema, action, capturedAt, scan?, updates?, checks?}` |
| `security_officer_config` | `action`: `list` / `get` / `set`；`key`、`value` | `{ok, keys}` 或 `{ok, key, value, source}` |

**HTTP 路由**

| 路由 | 方法 | 说明 |
|---|---|---|
| `/security-officer/api/overview` | GET | 返回统一检查结果与最近一次更新动作摘要 |
| `/security-officer/api/update` | POST | 请求体 `{action}`，执行 `scan`/`update`/`check`/`full` 并返回结果 |

**配置键（默认值）**

| 键 | 默认值 | 说明 |
|---|---|---|
| `enabled` | `true` | `security_audit` 总开关 |
| `maxFiles` | `400` | 每包最多读取的源码文件数（1–5000） |
| `maxFileBytes` | `1048576` | 超过此字节数的文件跳过（256–10485760） |
| `maxDepth` | `6` | 相对包根的最大目录深度（0–12） |
| `maxHitsPerCategory` | `5` | 每类最多记录的命中文件数（1–100） |
| `categories` | `["network","shell","fs","env","eval"]` | 要扫描的类别子集 |
| `scanExtensions` | `[".js",".cjs",".mjs",".ts"]` | 视为源码的文件后缀 |
| `profile` | `""` | 环境变量未指定 profile 时要扫描的 profile 名 |
| `includePrerelease` | `false` | 更新选版是否允许预发布版本 |
| `updateCheckTtlSeconds` | `60` | 主页自动检查更新版本的缓存有效期；0 表示关闭自动检查 |
| `riskWeights` | `{fs:1, env:1, shell:6, eval:8, network:{local:1, intranet:1, common:2, update:2, remote:4, unknown:3}, hostError:8}` | 低/高风险分权重；可只传部分字段，会与默认值合并；每项取 0–100 |
| `watchedPlugins` | 安全插件包名列表 | 统一检查中报告安装/启用状态的插件名单 |

profile 解析顺序：`DSH_PROFILE_DIR` 环境变量 → `DSH_PROFILE` 环境变量对应的 `$DSH_HOME/profiles/<name>` → 配置 `profile` → `$DSH_HOME/profiles` 下唯一含 `package.json` 的 profile。

### 存储与边界

- 配置持久化文件：`$DSH_HOME/security-officer/config.json`，采用临时文件加改名写入。
- 生效优先级：持久化文件覆盖插件配置，插件配置覆盖默认表；`DSH_HOME` 与 profile 环境变量在扫描时读取。
- 能力审计是启发式静态模式扫描，不解析语法树、不做数据流或依赖归因，注释、字符串与测试文件中的模式也可能命中；不联网、不执行被评插件、不做动态沙箱；不能作为唯一安全裁决或发布门禁。
- 版本查询、兼容性判断与安装/更新全部由宿主插件管理器的 `listBundles`、`listVersions`、`updateBundle` 承担；本插件不直接调用包管理器。
- 更新可能因宿主 HMR 状态返回 `restart-required`；Git 组合包与不可更新来源在扫描结果中明确标记。
- 上游来源：dsh-xray 0.11.0（MIT，Copyright (c) 2026 alloevil）的能力审计分类与扫描方式、运行态 fiber 健康分类，归属与许可见 `THIRD_PARTY_NOTICES.md` 与 `LICENSE.upstream`。

### 安装与测试

```bash
dsh plugin --profile desktop add link:<本目录绝对路径>
dsh plugin --profile desktop add @dinwlooc/dsh-security-officer@0.1.0
```

```bash
node dsh-security-officer/test/run.mjs
# RESULT security-officer: pass=34 fail=0
```

## English

### Positioning

A plugin security officer for DeepSeek Harness: read-only capability auditing as the foundation, giving the operator ecosystem status and host runtime health, and performing one-call full scan, update and unified checks through the host plugin manager (comprehensive security update). Capability auditing follows and extends the dsh-xray approach: it scans installed plugin sources and marks where five classes of sensitive touchpoints appear — network, subprocess/shell, filesystem, environment variables and dynamic code evaluation. A hit only means the pattern appears in source; it is heuristic evidence, not a verdict that the plugin is malicious. The plugin never executes scanned code and never modifies scanned plugins; version lookup and installation are always delegated to the host `pluginManager` service.

### Features and behaviour

- Capability audit: by default scans profile dependencies carrying a `dsh` field; explicit package directories can be passed instead. Five categories: `network`, `shell`, `fs`, `env`, `eval`; skips `node_modules` and dot-prefixed entries.
- Comprehensive security update: `security_officer_update` supports `scan` (uses host `listBundles`/`listVersions` to find compatible stable updates), `update` (scans then applies each update through host `updateBundle`), `check` (local unified checks only) and `full` (scan → update → unified checks).
- Version choice: skips incompatible, deprecated and (by default) prerelease versions; Git bundles are reported as `needs-spec` and are not updated automatically.
- Unified checks: capability-audit findings, host bundle health (count, enabled, missing, load errors), the full bundle inventory (installed, enabled, official, update-eligible and error state; classified into official, npm author and local source groups with collapsible frontend sections), plugin runtime health (internal Cordis fiber states and transition history) and watched security-plugin integration status. The security officer covers every plugin, not only security plugins.
- Conversation view home page: a tab under the title bar labelled “安全官 / Security Officer” fills the entire conversation content area and renders an ecosystem pulse gauge, capability distribution bars, host health, the full plugin inventory, security integration matrix and capability findings, with Refresh, Scan updates and Comprehensive update actions. It never covers the composer and uses the full content height. Findings are collapsible capsules; side-by-side panels share equal height and scroll internally; the full plugin inventory card is collapsed by default with status statistics in its header and its source groups are also collapsed by default; the release notes card collapses as a whole and shows only whether the current version is latest by default.
- Weighted risk scores: the backend computes uncapped weighted risk points by capability category and splits them across two gauges. Low risk covers filesystem, environment and local/update-source network; high risk covers shell, dynamic evaluation, remote/unknown network and host errors. Every weight is configurable through `riskWeights`, and the result is returned with unified checks so the frontend only renders it.
- Progressive loading: `overview` returns local checks and any cached version scan immediately while version lookup continues in the background and is reported as `versionScan.pending`. The frontend first renders the last overview cached in the browser and refreshes in the background, polling while the background version check is pending so first paint never waits on remote lookups. Update scans check npm-sourced bundles first and report progress row by row, deferring official/local bundles; successful full/bulk updates clear the corresponding update markers without a manual rescan.
- Pending decisions and abnormal conditions: reports from `dsh-plugin-airlock` and other security plugins are split into two groups. Disabled installed plugins awaiting activation appear under Pending decisions with centralized Rescan and Approve & enable actions through the Airlock connection RPC. Already-enabled plugins that Airlock still flags for an incomplete scan or alert appear separately under Abnormal conditions with a Rescan action, so they do not remain in the pending-decision list after activation.
- Integration matrix and suggested installs: the matrix brings captured data from monitoring, scanning, scoring and certification tools into one view: `dsh-defend` shows rule-pack version and external scanners; `dsh-plugin-airlock` reads its latest report to show scanner readiness/missing list, latest scan result and build plan; `dsh-score` reads the score storage domain for the latest score and shows five-dimension snapshots (install, maintenance, documentation, security, compliance) beside matching inventory rows; `dsh-cert-mcp` reads its bundled certification registry for entry count, generated date and grade distribution. `dsh-dashcam` already has a bottom-right entry, so it has no linkage and is listed only under suggested installs. Matrix nodes explain their own function and the officer's linkage on separate lines; suggested items show function only; unverified or unrecommended plugins are no longer watched by default. Every linkage passes adapter compatibility checks (tool surface, service methods and data contract); incompatible adapters are marked as interface mismatch and degrade to unavailable data.
- Risk-coloured audit chips: capability categories are coloured by risk band; high risk (network, shell, dynamic evaluation) is red while low risk (filesystem, environment) stays yellow. Network egress is split into local, intranet, common industry domains, update sources, remote and unknown with individual counts; local, intranet, common domains and update sources count as low risk, remote and unknown as high risk.
- Integrated release notes: absorbs the local release-notes capability. `GET /security-officer/api/release-notes` returns the latest release notes, versions behind, risk-update counts and per-bullet risk markers; the latest release entry is retained even when up to date or when intermediate versions are absent.
- Acknowledgments row: the footer credits `dsh-xray 0.11.0 [source for capability-audit and runtime-health ideas]`.
- Configuration surface: `security_officer_config` supports `list/get/set` and persists to `$DSH_HOME/security-officer/config.json`.
- When `enabled=false`, `security_audit` returns a disabled result without scanning files.

### Interfaces and configuration

**Model-facing tools**

| Tool | Parameters | Returns |
|---|---|---|
| `security_audit` | `paths?`, `categories?`, `maxFiles?` | `{ok, schema, capturedAt, scope, summary, plugins, warnings}` |
| `security_officer_update` | `action`: `scan` / `update` / `check` / `full` (default `scan`) | `{ok, schema, action, capturedAt, scan?, updates?, checks?}` |
| `security_officer_config` | `action`: `list` / `get` / `set`; `key`, `value` | `{ok, keys}` or `{ok, key, value, source}` |

**HTTP routes**

| Route | Method | Purpose |
|---|---|---|
| `/security-officer/api/overview` | GET | Unified checks plus the latest update-action summary |
| `/security-officer/api/update` | POST | Body `{action}`; runs `scan`/`update`/`check`/`full` and returns the result |

**Configuration keys (defaults)**

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Master switch for `security_audit` |
| `maxFiles` | `400` | Maximum source files read per package (1–5000) |
| `maxFileBytes` | `1048576` | Skip files larger than this many bytes (256–10485760) |
| `maxDepth` | `6` | Maximum directory depth below the package root (0–12) |
| `maxHitsPerCategory` | `5` | Maximum hit files recorded per category (1–100) |
| `categories` | `["network","shell","fs","env","eval"]` | Category subset to scan |
| `scanExtensions` | `[".js",".cjs",".mjs",".ts"]` | File extensions treated as source |
| `profile` | `""` | Profile name to scan when environment variables do not select one |
| `includePrerelease` | `false` | Whether update selection allows prerelease versions |
| `updateCheckTtlSeconds` | `60` | Cache lifetime for automatic version checks on the dashboard; 0 disables automatic checks |
| `riskWeights` | `{fs:1, env:1, shell:6, eval:8, network:{local:1, intranet:1, common:2, update:2, remote:4, unknown:3}, hostError:8}` | Low/high risk score weights; partial objects merge with defaults; each value is 0–100 |
| `watchedPlugins` | security plugin package list | Plugin names whose install/enable state unified checks report |

Profile resolution order: `DSH_PROFILE_DIR` environment variable → `$DSH_HOME/profiles/<name>` for `DSH_PROFILE` → configured `profile` → the single profile under `$DSH_HOME/profiles` that has a `package.json`.

### Storage and boundaries

- Persisted configuration: `$DSH_HOME/security-officer/config.json`, written through a temporary file and rename.
- Effective precedence: persisted file overrides plugin config, which overrides the default table; `DSH_HOME` and profile environment variables are read at scan time.
- Capability auditing is a heuristic static pattern scan without AST, data-flow or dependency attribution; comments, strings and test files can also trigger patterns; no network access, no execution of scanned plugins and no dynamic sandbox; not a sole security verdict or release gate.
- Version lookup, compatibility checks and installation/update are entirely owned by the host plugin manager (`listBundles`, `listVersions`, `updateBundle`); this plugin never calls a package manager directly.
- Updates may report `restart-required` depending on host HMR state; Git bundles and non-updatable sources are reported explicitly in scan results.
- Upstream: capability-audit categories, scanning approach and runtime-health fiber classification adapted from dsh-xray 0.11.0 (MIT, Copyright (c) 2026 alloevil); see `THIRD_PARTY_NOTICES.md` and `LICENSE.upstream`.

### Install and tests

```bash
dsh plugin --profile desktop add link:<absolute path of this directory>
dsh plugin --profile desktop add @dinwlooc/dsh-security-officer@0.1.0
```

```bash
node dsh-security-officer/test/run.mjs
# RESULT security-officer: pass=34 fail=0
```
