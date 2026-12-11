# godot-creator-ui

DSH bundle：把 Godot AI 的连接状态做成两个常驻界面件，并向模型注册项目文件工具与脚本自检工具。零运行时依赖、无构建步骤（包以绝对路径 link 进 profile，第三方依赖会解析失败；host 只用 node 内建 + `fetch`，client 只用基线 React）。

| 界面件 | 挂载点 | 内容 |
| --- | --- | --- |
| 状态芯片 | `conversation.session.header.actions` | 状态点 + `Godot` + `MCP N/32` 占用读数 + `项目 · 场景`；悬停看诊断（首两行是 MCP 连接与占用），点击刷新 |
| 集成诊断卡 | `settings.general.item` | 后端版本/工具面、attach 协议、MCP 服务版本、会话列表、检查时间 |

状态点：`ready` / `playing`（呼吸）/ `warn`（无编辑器）/ `offline`（不可达）/ `denied`（缺凭证）/ `pending`。

## 预设提示词

`cordis.patch.yml` 的 `persona` 段只写四行，且**一律英文**（系统注入与工具说明同一语言）：**Governing rules**（指向 AGENTS.md 与工具约束，不复述）、**Working style**（先读后改、小步闭环、回读验证）、**Plugin authoring**（`plugin_manager` + 不改 profile）、**Environment**（编辑器会话/快照、视觉证据）。判据：工具说明或工具返回里已经通告的内容（工具分工、技能清单、签发规则、MCP 工具族）一律不写——系统提示每轮都发，重复一次就是每轮都付一次。

## 结构

```
plugin/
├─ package.json      # dsh.bundle.patch + dsh.client{platform:web}
├─ cordis.patch.yml  # host 行 / preset 行 / 注册表行
└─ lib/{index.js,client.js,godot-files.js}
```

## GDScript 成员大纲已迁出

`.gd` 全文读的成员大纲（成员 + 紧贴上方的 `##` 文档注释）现在归 `dsh-file-ops` 的整形层：
本插件不再挂 `tools/post-execute`，也不再持有 `outlineGd` / `outlineMinLines` /
`outlineDocComments` 三个配置键。改写规则、配置键与夹具见 `dsh-file-ops` 的 README。

为什么搬：同一份 read 结果原先有两个改写者（本插件管 `.gd`，探索熔断管 `.md`），
谁先跑决定模型看到什么；现在只有一个宿主，判定顺序不再依赖插件装配次序。

| 用途 | 调用 | 必需性 |
| --- | --- | --- |
| 编辑器会话 | `POST /mcp`：`initialize` → `notifications/initialized` → `tools/call session_manage(op=list)` | 主来源 |
| 后端身份 | `GET /godot-ai/status` | 可选增强 |
| 传输凭证 | `<capabilityDir>/http-<port>.json` 的 `http` 字段 → `Authorization: Bearer` | 4.3.0+ 必需 |

端口从 Addon 内置 DSH 配置发现（`$DSH_HOME` 的 `mcp-godot-ai` 条目 `--port`），优先级 `config.port` > 发现值 > `fallbackPort`；缓存 60 s。凭证按平台默认目录 + 发现的端口取名；文件不存在就不带认证头（兼容旧版），401 时强制重读一次。两者都不影响 DSH 自己的 MCP 工具（走 stdio）。

## 失败降级

| 情况 | 表现 |
| --- | --- |
| `/godot-ai/status` 改名/非 JSON | 身份未知，编辑器状态照常，`reachable=true` |
| 会话工具改名 | "会话查询失败"并给出当前工具名，提示改 `sessionTool` |
| 凭证缺失/失效 | 芯片 `denied` + 期望文件路径，不误报 `offline` |
| 凭证轮换 | 本次探测重读重试一次（`auth.retried`） |
| 会话额度用尽 | "会话额度用尽"，按 `sessionLimitBackoffMs` 退避 |
| 会话被回收 | 本次探测重建一次 |
| 两个来源都不可达 | `offline`，诊断卡列出两个原因 |
| 端口被其他程序占用 | 芯片「端口被占用」，悬停说明两个端点都不应答 |

## 连接与占用

- 载荷新增 `service` 块：`connected`（后端可达且会话探测成功）、`mcpConnected`、`portOpen`、`foreign`（端口有监听但两个端点都不应答）、`leaseCount`/`leaseCapacity`（默认 32，配置键 `leaseCapacity`）、`heldByProbe`、`othersOccupying`。
- 芯片在 `Godot` 后追加 `MCP N/32`；悬停与诊断卡首行给「MCP 连接」，次行给「MCP 占用」。
- `othersOccupying = leaseCount - heldByProbe`：本插件全程只持有 1 个会话，其余即他方占用。
- 判据：`node test/audit.mjs` 的 A10 与 C4 覆盖租约、他方占用、端口被占与端口无监听。

## MCP 会话额度（4.3.0）

`MAX_MCP_SESSIONS=32`，空闲 30 分钟回收，超额 `503 MCP_SESSION_LIMIT_REACHED`。所以**全程只持有 1 个会话**（按 `(端口, instance_nonce)` 归属）：每次探测只发一次 `tools/call`；404 时 `DELETE` 后重建一次；卸载时 `DELETE`；收到额度错误按 `sessionLimitBackoffMs` 退避。

## 项目文件工具 `godot-files`

设计论文：`public/plugin/0017`（v1.3，含执行记录与未完成项）。**注册表会话启动定型：实装后需重启会话才在工具面可见。**（2026-10-25 由 `project_fs` 改名：ops `query`/`remove` → `find`/`delete`，参数 `remove_rest` → `continue_on_block`；护栏语义未变。）

- **`op=find`**：类型感知检索。噪声默认在遍历层滤掉（`.uid`/`.import`/`.godot/`/`.trash/`/`*.tmp`）；`type` 多值过滤（scene/script/csharp/resource/texture/audio/md/meta-md/other，未知扩展归 other）；`type=meta-md` 检索 `.dsh/public` 论文（`NNNN-` 前缀 + frontmatter 解析，`state` 白名单 active/superseded/refuted，非法值报 USAGE）。输出不回传绝对路径。
- **`op=delete`**：删除至**系统回收站**（PowerShell VisualBasic）。护栏：lexical+realpath 双重根禁闭；保护清单（项目根/`project.godot`/`.godot/`）；symlink 只删链接（junction 判定修复待办，见论文）；静态 `res://` 引用拦截（`force` 绕过）；批量首 blocked 即停（`continue_on_block` 继续）。`root` 参数不在 schema（fail-closed，仅测试直调）。
- **`op=find`（补记）**：`type=meta-md` 可省略 `pattern`（默认 `**/*.md`），扫描对象是**工作区**的 `.dsh/public`（项目根的上一级），不是游戏项目内。`state=` 只对**声明了状态字段**的文档生效；现行元层库不带该字段，因此裸用 `state=` 会返回空并写明原因。
- **`op=class`**：按 `class_name` 查项目全局类层。数据源是 `.godot/global_script_class_cache.cfg`（本项目 226 条），给出 base、祖先链（遇非脚本基类即标 `engine` 并止步）、直接派生（`recursive=true` 取整棵子树）、源码路径，`head=N` 可顺带取源码前 N 行。未导入过编辑器的工程没有该缓存，报 USAGE 明示原因。
- **`op=doc`**：按类名取文档。优先读 `--doctool` 生成的类参考 XML（本工具约定的落点 `.godot/godot-files/docs/<Class>.xml`，仓库当前未生成），否则退回脚本里的 `##` 注释（类级松散注释块优先，`members=true` 附成员注释）。两者都没有时报 USAGE，并指向 MCP `api_manage`（内置类结构）或 `--doctool`（散文文档）。
- **与 `api_manage`（godot-ai MCP）的分工**：MCP 负责实时 ClassDB 结构（内置类的属性/方法/信号/枚举/继承者，含 `include_inherited`/`include_inheritors`）；本工具负责项目侧事实——全局类注册表、项目脚本的继承关系与注释文档、可选的本地生成文档。二者不互相替代，也不复述对方结论。
- **`op=doc`（补记 · 生成与降级）**：本地无 XML 时可传 `generate=true`，工具用 `op=exe` 解析出的可执行文件跑一次 `--headless --doctool`（约 800–1100 个文件，≤3 分钟）落到 `.godot/godot-files/docs/doc/classes/`。**本机为 mono 4.7.2 官方包，dump 出的 XML 只有结构、没有正文**，此时工具报明「structure only」并分别指向 MCP `api_manage`（API 面）与 `web_fetch`（docs.godotengine.org 散文），不复述、不假装有文档。
- **`op=exe`**：解析 Godot 可执行文件并给调用方导出。顺序：环境变量 `GODOT_EXE` / `GODOT_EXE_CONSOLE` → 工作区配置 `.dsh/godot/config.json`（`{exe, console}`）→ 已知 mono 4.7.2 默认对（仅在文件仍存在时采用）→ 报 `unresolved`。返回 `editor`/`console`/`source`/`configPath`，并附可直接粘贴的 `$env:GODOT_EXE = "..."` 两行；换引擎版本只改一处，不改调用方。
- **与 `filesystem_manage`（godot-ai 第三方）的区分**：后者管资源内容操作（move/rename/reimport/read/write），**其 remove op 的全项目发现护栏可被无关大资源（>256KB）锁死，不可依赖**；项目文件删除一律走 `godot-files delete`。
- **回收站通道修正（2026-10-25 实测）**：`UIOption` 合法值仅 `OnlyErrorDialogs`/`AllDialogs`，初版误用 `'DoNothing'` 导致宿主内 `recycle_failed` 稳定复现（测试环境被 spawn EPERM 提前 SKIP 掩盖）；已改 `OnlyErrorDialogs`，并补删后 lstat 回读（失败报 `recycle_unverified`，绝不假报 removed）。宿主重启后生效。

## 脚本解析自检 `godot_check`

合并在本插件里的第二条模型面工具，用来消掉「编辑器未聚焦时对外部修改静默」造成的交付漂移（编辑器只在重新获得焦点时才重建文件系统；未聚焦期间类缓存与已打开缓冲区都是旧的）。

- **判据取磁盘真值**：读盘 → 以同内容经 `filesystem_manage.write_text` 写回编辑器。一次调用同时完成文件系统同步（含 `class_name` 注册）与解析诊断返回；不启动游戏、不需要窗口焦点。
- **自动档**：`tools.guard` 记录任何写类工具参数里的 `.gd` 路径与发起调用的会话 id；`agent/request` 在模型下一次请求前只检查本会话名下的路径。失败注入一条 `developer/message`（最多 6 行，文件:行: 错误原文）；通过则静默，只按内容哈希写通过标记。
- **归属与并行**：他会话的改动不进本会话的可执行通知，而投递只读摘要（`workspace state outside your assignment`）：只给会话 id 与路径，不给错误原文与修法。摘要取自带 10 分钟 TTL 的最近变更账本，因此别人早已取走自己的通知后，本会话仍能看到「谁改了什么」。
- **手动档**：模型可直接调用 `godot_check`（`paths` 省略即检查自上次以来被写过的脚本）。注册工具会自动桥进 PTC 的 `run_code`，两种模式同一实现。
- **缓存语义**：通过按内容哈希缓存，未变即跳过；失败不缓存，每次请求前重查，修复后立即转绿并静默。
- **边界**：v1 只覆盖 `.gd`；工程须在编辑器中打开；写回是逐字节同内容，不会覆盖编辑器里尚未保存的编辑（那种情形应先 `scene_open(force_reload)`）。

## 工具成本量级

`node test/tool-cost.mjs` 可复跑：按 `tool/call`/`tool/result`/`assistant/message` 归因每个工具的三笔账（参数=输出、结果=未命中、结果×剩余步数=缓存命中，实测 78–336×）。本会话量级：`read`/`pwsh`/`inspect` 占输入 95%，`pwsh`/`edit`/`write` 占输出 96%；`read` 单次峰值 13k token。

`godot-files` 量级（2026-10-25 实测）：`find` 单次 1 个工具往返替代 shell 通道的 glob+过滤（真实项目 9114 条含 922 条噪声 → 8192 条，94–165ms）；`meta-md` 论文检索单次替代 84 个 md 逐个读头部；`delete` 含引用扫描，量级近似 `grep` 全项目一次。

## 安装 / 更新

```
plugin_manager(action="install_bundle", target="<仓库根>\\.dsh\\godot-creator\\plugin")
```

已安装后改内容 → `set_bundle` 关闭再启用（实测可载入新 host 代码；不行再重启）。详见根 [README](../README.md)。

## 测试

`node test/audit.mjs`（**62 项**断言：传输适配 A、会话生命周期 S、client 状态机 C、godot-files P；受限环境 SKIP 3 项）。自开销工具 `usage_report` 已退役（2026-10-30）：预算归 budget-watch、墙钟归 time-context，重复视图只增加提示词成本。

## 已知取舍

- 不重建技能市场、创作台抽屉与预设引导。
- 芯片不用 Godot 官方图标（避免内联 SVG）；归属见 [../THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。
- host 半自做 MCP 握手，不引 SDK；保留一处版本相关：`/godot-ai/status` 端点（可配 `statusPath`）。

---
**署名**：deepseek-flash ｜2026-10-16 ~ 2026-10-22；glm-5.3-flash ｜2026-10-25 补 project_fs 工具说明、成本量级与测试数；glm-5.3-flash ｜2026-10-25 工具改名 godot-files（query/remove→find/delete）