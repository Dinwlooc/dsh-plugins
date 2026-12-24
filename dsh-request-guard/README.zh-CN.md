# @dinwlooc/dsh-request-guard

[![npm](https://img.shields.io/npm/v/@dinwlooc/dsh-request-guard.svg)](https://www.npmjs.com/package/@dinwlooc/dsh-request-guard)
[![license](https://img.shields.io/npm/l/@dinwlooc/dsh-request-guard.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

[English](README.md) | **简体中文**

## 面向用户

### 定位

集成化请求护栏：在 provider 响应畸形或上下文已污染、loop 报错时，先自动修复流与出站请求，修复无预案则把模型面上下文小步回退到上一步并插入风险警告；连续回退达到上限时中止当前 loop 并阻止 goal，等待 Owner 介入。插件同时内置 `dsh-session-repair` 的离线体检/修复引擎，推出一体化护栏包。

### 开箱即用

- 默认启用：为流中的空 tool-call id 补合成 id，修复畸形出站请求，对匹配的 `INVALID_REQUEST` 重试；修复无预案或重试耗尽时，把模型面上下文小步回退一步并插入脱敏警告。
- 连续 2 次回退（或回退无法执行）会中止当前 loop 并阻止 active goal，等待 Owner 介入；会话日志保持追加式；会话加载遇可确定性修复的 V4 关系损坏时，内置引擎先备份再自动修复，校验失败还原原文件。

### 与其他插件的相互作用

- 包装 `llm` 服务的流/注册面、`agent/request-error` 与 `sessionPersistence.open`，并追加 `developer/message` 或 `user/message` 替换节点；保留下游 `retry`，只改请求副本，不改系统提示与工具 schema。
- 若其他插件同样包装请求错误、流注册或会话加载，两层会共同参与；回退熔断可能阻止 active goal。设 `enabled: false` 让各层直通。

### 自定义行为

- 打开设置页「请求守卫」区块或调用 `GET/POST /api/request-guard/config`，可分别启停各机制（`repairRequests`、`healOnRetry`、`rollbackOnError`、`sessionRepair`、`sessionAutoRepair`）、设置重试与连续回退上限、选择警告通道、控制工具调用片段的携带与脱敏截断；`$DSH_HOME/request-guard/config.json` 覆盖 patch，非法枚举或越界值返回 400 拒绝。
- `GET /request-guard/api/stats` 返回开关与计数；`POST /request-guard/session-repair` 在 `sessionRepair` 启用时暴露内置引擎的体检、备份、修复、还原与报告端点。离线修复写路径仍拒绝 live/attached 会话；这些操作在插件已安装且启用时有效。

## 面向开发者

### 功能与行为

- **A 写入层（`llm/stream` 瀑布）**：把空 `id` 的 tool-call 块填入本流稳定的合成 id（同名块复用）；真实 id 不覆盖，回合可正常收尾落盘。
- **B 请求层（包装 `llm` 服务的 `streamWithRegistration`，无该方法时回退 `stream`）**：对出站 `options.messages` 执行修复——剔除空 `name` 的调用块、孤儿结果与错位结果，为丢失结果的调用补合成错误结果；合法原始 JSON 字符串 `arguments`（DSH 原生 `ToolCallBlock.arguments` 形状）逐字节保留，仅把非字符串参数转为合法 JSON 字符串（`null`/`undefined`/标量归一为 `{}`）。修改只作用于新 options 对象，调用方消息数组不被原地改写。
- **C 错误层（`agent/request-error` 瀑布）**：先等待下游处理者；若下游返回 `retry` 则直接沿用。对 `INVALID_REQUEST` 且命中配对/邻接文案、本请求 B 层确有修复、或内置引擎在活会话事件中发现空 tool-call 链时，按 `maxHealsPerTurn` 重试。
- **D 小步回退（`agent/request-error`，修复无预案或重试耗尽后）**：从当前 `session.surface.nodes` 取最后一个 `assistant/message` 及其同一 turn+step 连续的 `tool/result`，校验工具调用/结果配对完整后，以一条警告消息作为 `surfaceOp: { op:'replace', startSeq, endSeq }` 事件追加到会话日志（`sourceEventSeqs` 列全被遮蔽节点）。日志仍是追加式；`startSeq` 之前的 surface 节点与前缀缓存不变。随后返回 `{ kind:'retry' }` 让当前 loop 继续。
- **警告注入**：警告节点本身即替换节点，`noticeChannel=context` 写 `developer/message`（带当前打开的 `turn`/`step`），`user` 写 `user/message`；内容含失败码与截断失败文案、被移除范围、默认附带诱发警告的工具调用片段（名字+参数），并做控制字符清理、空白折叠与常见密钥/token/URL 凭据脱敏。片段与失败文案长度分别由 `toolCallSnippetMaxChars`、`failureMessageMaxChars` 配置。
- **连续回退熔断**：按会话计数，成功请求或进入新 `agent/pre-step` 时清零；连续回退达到 `maxConsecutiveRollbacks`（默认 2）或回退无法执行（无上一步、配对不完整、宿主拒绝 append）时不再重试：当前 loop 自然以错误结束，`ctx.goals.block` 中止 active goal（paused 则 disarm），计数写入 stats 等待 Owner。
- **E 会话修复引擎**：内置 `dsh-session-repair` 的 `protocol`/`repair`/`doctor-core`/`raw-storage`/`backup-store`/`index` 模块；活会话修复检查用 `findEmptyToolChains`，离线体检/备份/确定性修复通过 `POST /request-guard/session-repair` (`{endpoint, payload}`) 暴露，仍保留原有 live-session 只读守卫与 pre-repair backup 语义。**会话加载自动修复**包装 `sessionPersistence.open`：遇可确定性修复的 V4 关系损坏（turn 外孤立 PTC dispatch，或位于先行表面节点之后的 `system/message`）时，先备份原始日志，重写事件并重排 seq 引用、保证首帧仅 header，再经宿主加载器重试校验；校验失败则还原原文件。
- 各机制可独立启停：`repairRequests`、`healOnRetry`、`rollbackOnError`、`sessionRepair`、`sessionAutoRepair`；`enabled=false` 时全部直通。

### 接口与配置

无模型面工具。

配置（`cordis.patch.yml` 的 `request-guard` 行；`$DSH_HOME/request-guard/config.json` 中的设置值覆盖 patch）：

| 键 | 默认 | 含义 |
|---|---|---|
| `enabled` | `true` | 总开关；关闭后各层直通 |
| `repairRequests` | `true` | B 层出站消息修复开关 |
| `healOnRetry` | `true` | C 层自愈重试开关 |
| `maxHealsPerTurn` | `1` | 每回合最多自愈重试次数（`0` 为不重试） |
| `idPrefix` | `call-synth` | 合成 tool-call id 前缀 |
| `rollbackOnError` | `true` | D 层小步回退开关 |
| `maxConsecutiveRollbacks` | `2` | 连续回退上限（≥1），达限中止 loop 并阻止 goal |
| `noticeChannel` | `context` | 警告通道：`context`=`developer/message`，`user`=`user/message`；非法值回退 `context` |
| `includeToolCallSnippet` | `true` | 警告是否携带诱发警告的工具调用片段 |
| `toolCallSnippetMaxChars` | `800` | 工具调用片段截断长度（0 不截断） |
| `failureMessageMaxChars` | `400` | 失败文案截断长度（0 不截断） |
| `sessionRepair` | `true` | 启用内置 `dsh-session-repair` 引擎/端点与活会话修复计划检查 |
| `sessionAutoRepair` | `true` | 会话加载（`sessionPersistence.open`）遇可确定性修复的 V4 关系损坏时自动备份、重写、经宿主重校验，失败还原 |
| `messageFormat` | `auto` | 结果消息协议：`auto` 按 `role='tool'`（DSH 0.4）或 `role='toolResult'`/`tool-result` 块（旧格式）判定，无标记或混合标记时不合成；`modern` 强制 0.4；`legacy` 强制旧格式 |

- `GET /request-guard/api/stats`：返回当前开关/配置与计数 `filledIds`、`repairedRequests`、`droppedNamelessCalls`、`droppedOrphanResults`、`droppedStrandedResults`、`synthesizedResults`、`normalizedArguments`、`droppedAssistants`、`retries`、`streams`、`rollbacks`、`warningsInjected`、`rollbackFailures`、`circuitBreakerTrips`、`loopsAborted`、`goalsStopped`、`sessionRepairPlans`、`lastRepairAt`、`lastRollbackAt`、`lastRollback`、`lastRollbackError`、`lastError`。
- `GET/POST /api/request-guard/config`：读取或整对象补丁写入设置字段；非法枚举/越界值 400 拒绝。
- `POST /request-guard/session-repair`：`{ "endpoint": "inspect|listBackups|clearBackups|createCheckpoint|compareBackup|prepareRepair|repair|restoreBackup|exportReport", "payload": {...} }`，委托内置引擎返回其统一 `{ok,value|error}` 结果。
- 设置页「请求守卫」区块（`settings.section`，order 640），枚举字段渲染为下拉选择。

### 存储与边界

- 不直接改写会话日志文件：回退只追加 `surfaceOp` 为 `replace` 的 surface 事件，被遮蔽节点保留在日志中供审计与重放；`developer/message` 与 `user/message` 两种替换节点均已通过宿主 V4 关系校验。
- 前缀安全：只替换上一步连续区间，之前的 surface 节点与缓存前缀不变；被替换区间之后已有的节点保持在警告之后。
- 回退失败（无上一步、配对不完整、坐标非法、append 被拒）不猜测、不重试，计入 `rollbackFailures` 并转 Owner 介入。
- B 层拿不到 `llm` 服务时只记录 `lastError`，A 层照常工作；A/B/C 其他修复只作用于本次请求副本，不改系统提示与工具 schema。
- 内置 session-repair 引擎的写入路径仍拒绝 live/attached 会话；插件自有备份/审计位于 `~/.dsh/session-repair/`。
- 警告文案集中在 `messages.js`；工具调用片段与失败文案分别按配置截断并脱敏；`system` 通道不提供。

### 安装与测试

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-request-guard
dsh plugin --profile desktop add link:<插件目录绝对路径>   # 本地源码（测试推荐）
```

```bash
npm test            # 依次运行两个夹具集
node test/run.mjs         # RESULT run.mjs: pass=11 fail=0
node test/rollback.mjs    # RESULT rollback.mjs: pass=17 fail=0
node test/auto-repair.mjs # RESULT auto-repair.mjs: pass=11 fail=0
```

`run.mjs` 覆盖既有 R1–R5 修复、宿主真实字符串 `arguments` 形状与非法类型矩阵、A 层合成 id；`rollback.mjs` 覆盖回退切点、坏样本拒绝、警告/双通道/脱敏/截断、配置改变行为、连续回退熔断与 goal 阻止、失败升级、pre-step 计数清零、B 层 `streamWithRegistration` 包装与多轮宿主形状参数保持、修复优先于回退、内置 session-repair 引擎与端点注册、枚举校验；`auto-repair.mjs` 覆盖会话加载时的自动修复：删除 turn 外孤立 PTC dispatch、把位于先行表面节点之后的 `system/message` 前移到受保护首节点、seq 与引用重排、首帧仅 header 的 Zstd 编码、修复前备份与校验失败还原。

### 归属与上游

- 集成 [dsh-session-repair](https://github.com/Zn-Dk/dsh-session-repair) 0.7.0（作者 Zn-Dk 及贡献者，MIT）：本包 `lib/session-repair/` 为其会话诊断、确定性修复、检查点/备份与审计引擎的随包副本，接入自动修复诊断与 `/request-guard/session-repair` 端点；来源与许可全文见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- 警告注入的 `developer/message` / `user/message` 双通道约定沿用本仓库 `dsh-exploration-guard` 与 `budget-watch` 的既有先例（同作者自研，不属第三方）。