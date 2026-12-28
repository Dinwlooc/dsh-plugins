# @dinwlooc/godot-creator-ui

[![npm](https://img.shields.io/npm/v/@dinwlooc/godot-creator-ui.svg)](https://www.npmjs.com/package/@dinwlooc/godot-creator-ui)
[![license](https://img.shields.io/npm/l/@dinwlooc/godot-creator-ui.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

[English](README.md) | **简体中文**

## 面向用户

### 定位

DSH bundle：把 Godot AI 的连接状态做成两个常驻界面件，并向模型注册项目文件工具 `godot-files`、脚本自检工具 `godot_check`、快速启动工具 `godot_launch` 与排障工具 `godot_troubleshoot`。Agent 预设与默认预设选择由独立私有插件 [godot-creator-preset](../../godot-creator-preset/README.md) 提供；本包不含预设行，可在运行时重载。零运行时依赖、无构建步骤（host 只用 Node 内建模块与 `fetch`，client 只用基线 React）。

### 开箱即用

- 会话顶端状态芯片显示 Godot 连接状态、`MCP N/32` 占用与 `项目 · 场景`；设置页「Godot 创作」区块展示集成诊断卡，并提供「释放进程」按钮清理父进程已退出的 godot-ai 残留进程链。
- 模型可使用 `godot-files` 做工程文件检索/类查询/文档/可执行文件解析/回收站删除，`godot_check` 做脚本解析自检（请求前自动与手动），`godot_launch` 启动编辑器，`godot_troubleshoot` 诊断并恢复 Godot AI/MCP 连接；零运行时依赖，开箱即可用。

### 与其他插件的相互作用

- Agent 预设与默认预设选择由独立私有插件 `godot-creator-preset` 提供；本包不含预设行，可独立重载。
- 与同一 Godot AI Addon 的其他 MCP 客户端共享会话额度（总额 32，本插件占 1 个）；通过 `tools.guard` 观察任何写类工具参数中的 `.gd` 路径以自动执行 `godot_check`，提醒经 `noticeChannel` 注入。`godot_troubleshoot` 会编辑 `project.godot` 的 Addon 条目与 `$DSH_HOME/cordis.patch.yml` 的 MCP 行、启动编辑器并清理 godot-ai 残留进程，可能触及宿主配置与其他 Godot 会话。

### 自定义行为

- 打开设置页「Godot 创作」区块或调用 `GET/POST /api/godot-creator/config`，可修改 `autotest`、列表/成员上限、`godotExe`、`godotScanRoots` 与 `noticeChannel`；值持久化在 `$DSH_HOME/godot-creator-ui/config.json`。可执行文件还按 `GODOT_EXE`/`GODOT_EXE_CONSOLE` 环境变量与 `.dsh/godot/config.json` 解析。
- 调用级开关包括 `godot_launch({force})`、`godot_troubleshoot({repair, launch, scan_roots})` 以及 `godot-files` 的 `find`、`delete`（`force`/`continue_on_block`）、`class`、`doc`（`generate`）、`exe`；这些操作在插件已安装且 Godot 编辑器/Addon 可用时有效，`godot_check` 需工程在编辑器中打开，`repair=false` 时排障只诊断不恢复。

## 面向开发者

### 功能与行为

#### 界面件

| 界面件 | 挂载点 | 内容 |
|---|---|---|
| 状态芯片 | `conversation.session.header.actions` | 状态点 + `Godot` + `MCP N/32` 占用读数 + `项目 · 场景`；悬停看诊断（前两行为 MCP 连接与占用），点击刷新 |
| 设置页「Godot 创作」 | `settings.section` | 插件自有设置界面：设置字段与集成诊断卡（后端版本/工具面、attach 协议、MCP 服务版本、会话列表、检查时间），卡内「释放进程」按钮按 Owner 点击清理父进程已退出的 godot-ai 残留进程链 |

状态点：`ready` / `playing`（呼吸）/ `warn`（无编辑器）/ `offline`（不可达）/ `denied`（缺凭证）/ `pending`。

#### 连接协议

| 用途 | 调用 | 必需性 |
|---|---|---|
| 编辑器会话 | `POST /mcp`：`initialize` → `notifications/initialized` → `tools/call session_manage(op=list)` | 主来源 |
| 后端身份 | `GET /godot-ai/status` | 可选增强 |
| 传输凭证 | `<capabilityDir>/http-<port>.json` 的 `http` 字段 → `Authorization: Bearer` | Godot AI 4.3.0+ 必需 |

端口从 Addon 内置 DSH 配置发现（`$DSH_HOME` 或 profile patch 的 `mcp-godot-ai` 条目 `--port`），优先级 `config.port` > 发现值 > `fallbackPort`；发现与凭证缓存 60 秒。凭证按平台默认目录加发现端口取名；文件不存在时不带认证头，401 时强制重读重试一次。两者都不影响 DSH 自己的 stdio MCP 连接。

#### 失败降级

| 情况 | 表现 |
|---|---|
| `/godot-ai/status` 改名或非 JSON | 身份未知，编辑器状态照常，`reachable=true` |
| 会话工具改名 | 报「会话查询失败」并给出当前工具名，提示改 `sessionTool` |
| 凭证缺失或失效 | 芯片 `denied` 并给出期望文件路径，不误报 `offline` |
| 凭证轮换 | 本次探测重读重试一次（`auth.retried`） |
| 会话额度用尽 | 报「会话额度用尽」，按 `sessionLimitBackoffMs` 退避 |
| 会话被回收 | 本次探测重建一次 |
| 两个来源都不可达 | `offline`，诊断卡列出两个原因 |
| 端口被其他程序占用 | 芯片显示端口被占用，悬停说明两个端点都不应答 |

#### 连接与占用

- 载荷包含 `service` 块：`connected`（后端可达且会话探测成功）、`mcpConnected`、`portOpen`、`foreign`（端口有监听但两个端点都不应答）、`leaseCount`/`leaseCapacity`（默认 32，配置键 `leaseCapacity`）、`heldByProbe`、`othersOccupying`。
- 芯片在 `Godot` 后显示 `MCP N/32`；悬停与诊断卡首行给「MCP 连接」，次行给「MCP 占用」。
- `othersOccupying = leaseCount - heldByProbe`：本插件全程只持有 1 个会话，其余为他方占用。
- MCP 服务端会话额度 `MAX_MCP_SESSIONS=32`，空闲 30 分钟回收，超额返回 `503 MCP_SESSION_LIMIT_REACHED`。本插件按 `(端口, instance_nonce)` 归属只持有 1 个会话：每次探测只发一次 `tools/call`，404 时 `DELETE` 后重建一次，卸载时 `DELETE`，收到额度错误按 `sessionLimitBackoffMs`（默认 60000）退避。

#### 项目文件工具 `godot-files`

- **`op=find`**：类型感知检索；噪声扩展/目录默认在遍历层滤掉（`.uid`、`.import`、`.godot/`、`.trash/`、`*.tmp`）；`type` 多值过滤（`scene`/`script`/`csharp`/`resource`/`texture`/`audio`/`md`/`meta-md`/`other`）；`type=meta-md` 检索工作区 `.dsh/public` 的论文并解析 `NNNN-` 前缀与 frontmatter，`state` 白名单为 `active`/`superseded`/`refuted`，非法值报 USAGE；`type=meta-md` 可省略 `pattern`（默认 `**/*.md`），`state` 仅对声明了状态字段的文档生效，否则返回空并说明原因。结果不回传绝对路径。
- **`op=delete`**：删除到系统回收站（PowerShell VisualBasic FileIO）；护栏包括 lexical + realpath 双重根禁闭、保护清单（项目根/`project.godot`/`.godot/`）、symlink 不跟随、静态 `res://` 引用拦截（`force` 可绕过）；批量首个 blocked 即停（`continue_on_block` 继续）。删除后 lstat 回读，失败报 `recycle_unverified`，不假报 removed；`root` 参数不在 schema（仅测试直调）。
- **`op=class`**：按 `class_name` 查项目全局类层；数据源为 `.godot/global_script_class_cache.cfg`，给出 base、祖先链（遇非脚本基类标 `engine` 并止步）、直接派生（`recursive=true` 取整棵子树）、源码路径，`head=N` 可附源码前 `N` 行；未导入过编辑器的工程报 USAGE 说明原因。
- **`op=doc`**：按类名取文档；优先读 `--doctool` 生成的类参考 XML（约定落点 `.godot/godot-files/docs/<Class>.xml`），否则退回脚本 `##` 注释（类级注释块优先，`members=true` 附成员注释）；可传 `generate=true` 用 `op=exe` 解析的可执行文件跑一次 `--headless --doctool` 生成到 `.godot/godot-files/docs/doc/classes/`；XML 只有结构无正文时报告 `structure only` 并指向 MCP `api_manage` 或在线文档；两者都无时报 USAGE。
- **`op=exe`**：解析 Godot 可执行文件，顺序为环境变量 `GODOT_EXE` / `GODOT_EXE_CONSOLE` → 插件配置 `godotExe`/`godotExeConsole` → 工作区配置 `.dsh/godot/config.json`（`{exe, console}`）→ 文件系统扫描最新版本 → 报 `unresolved`；返回 `editor`/`console`/`source`/`version`/`configPath` 及可直接粘贴的环境变量两行。

#### 脚本解析自检 `godot_check`

- **判据取磁盘真值**：读盘 → 以同内容经 `filesystem_manage.write_text` 写回编辑器，一次调用同时完成文件系统同步（含 `class_name` 注册）与解析诊断返回；不启动游戏、不需要窗口焦点。
- **自动档**：`tools.guard` 记录任何写类工具参数里的 `.gd` 路径与发起调用的会话 id；`agent/request` 在模型下一次请求前只检查本会话名下的路径。失败注入一条 `developer/message` 或 `user/message`（`noticeChannel` 选择，最多 6 行「path:line: 原文」）；通过则静默，只按内容哈希写通过标记。
- **归属与并行**：他会话的改动不进入本会话的可执行通知，而投递只读摘要（`workspace state outside your assignment`）：只给会话 id 与路径，不给错误原文与修法；摘要取自带 10 分钟 TTL 的最近变更账本。
- **手动档**：模型可直接调用 `godot_check(paths?)`（`paths` 省略即检查自上次以来被写过的脚本）；注册工具自动桥进 PTC 的 `run_code`，两种模式共用实现。
- **缓存语义**：通过按内容哈希缓存，未变即跳过；失败不缓存，每次请求前重查，修复后立即转绿并静默。
- **边界**：只覆盖 `.gd`；工程须在编辑器中打开；写回是逐字节同内容，不会覆盖编辑器里尚未保存的编辑（该情形应先 `scene_open(force_reload)`）。

#### 快速启动 `godot_launch` 与排障 `godot_troubleshoot`

- **可执行文件解析**（两个工具与 `godot-files(op="exe")` 共用）：环境变量 `GODOT_EXE` / `GODOT_EXE_CONSOLE` → 插件配置 `godotExe`/`godotExeConsole` → 工作区 `.dsh/godot/config.json` → 文件系统扫描最新版本 → `unresolved`；源码不内置任何本机路径。
- **文件系统扫描**：扫描根取 `godotScanRoots`（数组或分号分隔字符串）或环境变量 `GODOT_SCAN_ROOTS`；都未配置时取工程根及其上两级目录、用户 Desktop 与 Downloads。只下钻名称以 `Godot` 开头的目录，按 `Godot_vX.Y[.Z]-channel` 版本号排序取最新（stable > rc > beta > alpha），忽略 `.lnk` 等非 `.exe` 文件，并配对同目录的 `_console.exe`。
- **`godot_launch({force?})`**：用解析到的可执行文件启动 Godot 编辑器；未配置时自动扫描。若选中的可执行文件版本低于扫描到的最新版本，则不带工程参数启动（停在编辑器开始界面，不打开工程文件）；`force=true` 仍打开工程（`--editor --path <项目根>`）。返回 pid、来源、版本、`stale` 与 `openedProject`。启动后观察 `launchVerifyMs`（默认 1500ms）窗口：进程立即退出或异步启动报错时返回 `launched=false`、`exitCode`/`signal` 与错误原因（如被反作弊或安全软件拦截），不再把 spawn 成功当作已是启动成功。
- **`godot_troubleshoot({repair?, launch?, scan_roots?})`**：检测 Godot 可执行文件、DSH 的 `mcp-godot-ai` 端口配置、Godot AI Addon（`project.godot` 的 `[editor_plugins]`）、MCP 通道与端口占用；默认尝试恢复：清缓存、释放并重置 MCP 会话与退避、重读 capability、重新发现端口、重探；仍不可达且端口未被外部占用、可执行文件存在时（`launch` 未设为 false）启动编辑器。返回 `status`（`healthy`/`recovered`/`launched`/`editor_not_running`/`unrecovered`）、`editorRunning`、`checks`（含 `editor_running`）、`missing`、`recovery` 与扫描结果；MCP 服务应答但无活动编辑器会话时判为 `editor_not_running`；`repair=false` 只诊断不恢复。
- **MCP 启动解析检查（`mcp_startup`）**：当 `mcp-godot-ai` 通过 `uvx` 启动且参数固定 `godot-ai==<version>` 并带 `--index`/`--default-index`/`--find-links` 在线解析、缺少 `--offline` 时，检查本地 uv 缓存（配置 `uvCacheDirs`、环境 `UV_CACHE_DIR` 或平台默认缓存目录）是否存在对应 `godot_ai-<version>.dist-info`；缓存存在且 MCP 通道不可达时判为失败，默认修复会在 `uvx` 可执行文件参数后插入 `--offline` 并记录 `recovery repair_mcp_offline`（提示重启 DSH 以从缓存重启 MCP 服务器）；无缓存时给出网络/代理或预热缓存提示而不写配置。通道已恢复时该项按通过处理。
- **停用与注入检出**：`godot_ai_addon` 仅当 `project.godot` 的 `[editor_plugins]` 已启用 Godot AI Addon 且磁盘存在其 `plugin.cfg` 时通过（MCP 服务应答不再掩盖插件停用），修复会把 Addon 条目写入 `project.godot`，并同步恢复 Addon 的 `_mcp_game_helper` 自动加载条目；`dsh_mcp_config` 解析 `$DSH_HOME/cordis.patch.yml`（及 profile patch），要求 `mcp-godot-ai` 条目位于 `- insert:` 下且带完整配置与端口，缺失报未注入，顶层普通行报惰性，修复可把普通行迁移为 insert 行；完全缺失时通过 Godot AI 的 `client_manage`（`op=configure`、`params={client:"deepseek_harness"}`，超时由 `toolSurfaceConfigureTimeoutMs` 控制，默认 90000ms 以覆盖其 85s 上限）自动写入注入并回读校验；调用失败则给出可操作提示。注入格式与 Godot AI 的 `deepseek_harness` / `McpDshStrategy` 一致：`$DSH_HOME/cordis.patch.yml` 顶层列表中的 `- insert:` 行，内含 `id: mcp-godot-ai`、`name: '@deepseek-ai/dsh-mcp-client'` 与 `config`（`serverName`、`transport: stdio`、`command`、`args`，或 `transport: streamable-http` 与 `url`）；顶层普通行在 DSH 中惰性无效。`editor_running` 独立检测真实 Godot 编辑器进程与 MCP 会话：进程在但无会话时状态为 `editor_running_mcp_down`，不修改运行中编辑器的配置，也不重复启动编辑器；进程探测不可用时拒绝盲启动。刚启动且仍在 `editorStartupGraceMs`（默认 15000ms）内的编辑器进程在 MCP 会话建立前报 `editor_starting`，明确等待 Addon 与 MCP 初始化，不误报插件停用。

#### 工具成本量级

`node test/tool-cost.mjs` 按 `tool/call`、`tool/result`、`assistant/message` 归因每个工具的参数、未命中结果与缓存命中量级并打印报告；`godot-files` 的 `find` 单次往返替代 shell 的 glob 加过滤，`meta-md` 检索替代逐个读文件头，`delete` 含引用扫描量级近似一次全项目 grep。

### 接口与配置

- `GET /api/godot-creator/status`：返回 Godot AI 集成状态快照（供芯片与诊断卡渲染）。
- `GET/POST /api/godot-creator/config`：读取或写入 Web 设置字段，持久化到 `$DSH_HOME/godot-creator-ui/config.json`。
- `POST /api/godot-creator/processes/release`：终止父进程已退出或 Godot 编辑器已关闭的 godot-ai 进程链（包括编辑器关闭后父进程 DSH 仍存活而残留的 MCP 服务器），保留仍挂在活跃父链且编辑器仍在运行的 MCP 进程；返回 `released`、`active`、`remaining` 与 `failed`，仅接受同源请求。
- 设置字段：`autotest`（自动检测开关；关闭后仍可手动调 `godot_check`）、`godotFilesFindLimit`（`find`/`class` 单次默认列出上限）、`godotFilesMembersLimit`（`doc` 成员上限）、`godotExe`（可执行文件路径覆盖；留空走配置/扫描）、`godotScanRoots`（扫描根目录，分号分隔）、`noticeChannel`（`context`=`developer/message`，`user`=`user/message`）。
- host 配置默认值：`host=127.0.0.1`、`port` 由配置/发现/`fallbackPort=8000` 决定、`statusPath=/godot-ai/status`、`mcpPath=/mcp`、`sessionTool=session_manage`、`serverName=godot-ai`、`discoverTtlMs=60000`、`capabilityTtlMs=60000`、`sessionLimitBackoffMs=60000`、`leaseCapacity=32`、`cacheTtlMs=1500`；`dshHome`、`capabilityDir` 可覆盖默认探测位置（`capabilityDir=""` 关闭凭证查找）。

### 存储与边界

#### 结构

```text
plugin/
├─ package.json      # dsh.bundle.patch + dsh.client{platform:web}
├─ cordis.patch.yml  # host 行
└─ lib/
   ├─ index.js       # host：状态探测、设置路由、工具注册
   ├─ client.js      # client：状态芯片、诊断卡与设置字段
   ├─ godot-files.js # godot-files 工具
   ├─ autotest.js    # godot_check 自动/手动自检
   ├─ godot-exe.js   # Godot 可执行文件解析与文件系统扫描
   ├─ godot-ops.js   # godot_launch 与 godot_troubleshoot 工具
   ├─ process-release.js # 清理父进程已退出或编辑器已关闭的 godot-ai 残留进程链
   └─ settings.js    # 设置持久化与 HTTP 端点
├─ skills/godot-ai-orchestration/  # 随包分发的技能，激活时同步到 $DSH_HOME/skills
```

#### 已知取舍

- 不重建技能市场、创作台抽屉与预设引导。
- 芯片不使用 Godot 官方图标（避免内联 SVG）。
- host 半自行完成 MCP 握手，不引 SDK；保留一处版本相关端点 `/godot-ai/status`（可配 `statusPath`）。

### 安装与测试

```text
plugin_manager(action="install_bundle", target="<仓库根>/dsh-plugins/godot-creator/plugin")
```

已安装后改内容用 `set_bundle` 关闭再启用；不行再重启 DSH。

```bash
node test/audit.mjs            # 81 passed, 0 failed
node test/godot-files.test.mjs # RESULT godot-files: pass=41 fail=0
node test/autotest.mjs         # RESULT autotest: PASS
node test/settings.mjs         # RESULT settings: PASS
node test/godot-ops.test.mjs   # RESULT godot-ops: pass=65 fail=0
node test/tool-cost.mjs        # 成本量级报告
```