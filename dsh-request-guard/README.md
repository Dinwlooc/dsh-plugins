# @dinwlooc/dsh-request-guard

[中文](#中文) · [English](#english)

## 中文

### 定位

集成化请求护栏：在 provider 响应畸形或上下文已污染、loop 报错时，先自动修复流与出站请求，修复无预案则把模型面上下文小步回退到上一步并插入风险警告；连续回退达到上限时中止当前 loop 并阻止 goal，等待 Owner 介入。插件同时内置 `dsh-session-repair` 的离线体检/修复引擎，推出一体化护栏包。

### 归属与上游

- 集成 [dsh-session-repair](https://github.com/Zn-Dk/dsh-session-repair) 0.7.0（作者 Zn-Dk 及贡献者，MIT）：本包 `lib/session-repair/` 为其会话诊断、确定性修复、检查点/备份与审计引擎的随包副本，接入自动修复诊断与 `/request-guard/session-repair` 端点；来源与许可全文见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- 警告注入的 `developer/message` / `user/message` 双通道约定沿用本仓库 `dsh-exploration-guard` 与 `budget-watch` 的既有先例（同作者自研，不属第三方）。
### 功能与行为

- **A 写入层（`llm/stream` 瀑布）**：把空 `id` 的 tool-call 块填入本流稳定的合成 id（同名块复用）；真实 id 不覆盖，回合可正常收尾落盘。
- **B 请求层（包装 `llm` 服务的 `streamWithRegistration`，无该方法时回退 `stream`）**：对出站 `options.messages` 执行修复——剔除空 `name` 的调用块、孤儿结果与错位结果，为丢失结果的调用补合成错误结果；合法原始 JSON 字符串 `arguments`（DSH 原生 `ToolCallBlock.arguments` 形状）逐字节保留，仅把非字符串参数转为合法 JSON 字符串（`null`/`undefined`/标量归一为 `{}`）。修改只作用于新 options 对象，调用方消息数组不被原地改写。
- **C 错误层（`agent/request-error` 瀑布）**：先等待下游处理者；若下游返回 `retry` 则直接沿用。对 `INVALID_REQUEST` 且命中配对/邻接文案、本请求 B 层确有修复、或内置引擎在活会话事件中发现空 tool-call 链时，按 `maxHealsPerTurn` 重试。
- **D 小步回退（`agent/request-error`，修复无预案或重试耗尽后）**：从当前 `session.surface.nodes` 取最后一个 `assistant/message` 及其同一 turn+step 连续的 `tool/result`，校验工具调用/结果配对完整后，以一条警告消息作为 `surfaceOp: { op:'replace', startSeq, endSeq }` 事件追加到会话日志（`sourceEventSeqs` 列全被遮蔽节点）。日志仍是追加式；`startSeq` 之前的 surface 节点与前缀缓存不变。随后返回 `{ kind:'retry' }` 让当前 loop 继续。
- **警告注入**：警告节点本身即替换节点，`noticeChannel=context` 写 `developer/message`（带当前打开的 `turn`/`step`），`user` 写 `user/message`；内容含失败码与截断失败文案、被移除范围、默认附带诱发警告的工具调用片段（名字+参数），并做控制字符清理、空白折叠与常见密钥/token/URL 凭据脱敏。片段与失败文案长度分别由 `toolCallSnippetMaxChars`、`failureMessageMaxChars` 配置。
- **连续回退熔断**：按会话计数，成功请求或进入新 `agent/pre-step` 时清零；连续回退达到 `maxConsecutiveRollbacks`（默认 2）或回退无法执行（无上一步、配对不完整、宿主拒绝 append）时不再重试：当前 loop 自然以错误结束，`ctx.goals.block` 中止 active goal（paused 则 disarm），计数写入 stats 等待 Owner。
- **E 会话修复引擎**：内置 `dsh-session-repair` 的 `protocol`/`repair`/`doctor-core`/`raw-storage`/`backup-store`/`index` 模块；活会话修复检查用 `findEmptyToolChains`，离线体检/备份/确定性修复通过 `POST /request-guard/session-repair` (`{endpoint, payload}`) 暴露，仍保留原有 live-session 只读守卫与 pre-repair backup 语义。原独立 `dsh-session-repair` 插件暂不双写，待面板迁移验收后下架。
- 各机制可独立启停：`repairRequests`、`healOnRetry`、`rollbackOnError`、`sessionRepair`；`enabled=false` 时全部直通。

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
node test/run.mjs       # RESULT run.mjs: pass=11 fail=0
node test/rollback.mjs  # RESULT rollback.mjs: pass=17 fail=0
```

`run.mjs` 覆盖既有 R1–R5 修复、宿主真实字符串 `arguments` 形状与非法类型矩阵、A 层合成 id；`rollback.mjs` 覆盖回退切点、坏样本拒绝、警告/双通道/脱敏/截断、配置改变行为、连续回退熔断与 goal 阻止、失败升级、pre-step 计数清零、B 层 `streamWithRegistration` 包装与多轮宿主形状参数保持、修复优先于回退、内置 session-repair 引擎与端点注册、枚举校验。

## English

### Overview

Integrated request guard for DeepSeek Harness: it repairs malformed model streams and outbound requests, and when a loop request error has no repair plan it rolls the model-visible context back one step with a risk warning. Consecutive rollbacks stop the loop and block the active goal for Owner intervention. The vendored `dsh-session-repair` engine is included for offline diagnosis/repair.

### Attribution and upstream

- Integrates [dsh-session-repair](https://github.com/Zn-Dk/dsh-session-repair) 0.7.0 (Zn-Dk and contributors, MIT): `lib/session-repair/` is a bundled copy of its session diagnosis, deterministic repair, checkpoint/backup and audit engine, wired into automatic repair diagnostics and the `/request-guard/session-repair` endpoint; source and license details are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- The two-channel `developer/message` / `user/message` notice convention follows earlier in-repo precedents in `dsh-exploration-guard` and `budget-watch` (same author, first-party).
### Features and behavior

- **Layer A (write side, `llm/stream`)**: fills empty tool-call ids with stream-stable synthetic ids; real ids are never rewritten.
- **Layer B (request side, wrapping `llm.streamWithRegistration`, falling back to `stream`)**: repairs a NEW outbound options object — drops nameless calls, orphan/stranded results, synthesizes missing results; preserves valid raw JSON string `arguments` byte-for-byte (the DSH-native `ToolCallBlock.arguments` shape) and converts only non-string arguments into a legal JSON string (`{}` for null/undefined/scalars). The caller's message array is untouched.
- **Layer C (error side, `agent/request-error`)**: waits for downstream handlers first; preserves a downstream `retry`. Retries `INVALID_REQUEST` failures matching pairing text, outbound repair evidence, or live-session empty tool-call plans, capped by `maxHealsPerTurn` per turn.
- **Layer D (small-step rollback)**: on a request error with no repair plan or exhausted retries, selects the last `assistant/message` plus its contiguous same-turn/step `tool/result` nodes from `session.surface.nodes`, validates tool pairing, appends one warning event with `surfaceOp: {op:'replace', startSeq, endSeq}` and complete `sourceEventSeqs`, then returns `{kind:'retry'}`. The log stays append-only and the surface prefix before the cut is preserved.
- **Warning injection**: the replacement node itself is the warning; `noticeChannel=context` writes `developer/message` at the open turn/step, `user` writes `user/message`. It includes the failure code/truncated message, removed range, and by default the triggering tool-call snippet (name + arguments) with control-char cleanup, whitespace flattening and common secret/token/URL credential redaction. Lengths are configured by `toolCallSnippetMaxChars` and `failureMessageMaxChars`.
- **Rollback circuit breaker**: consecutive count per session, reset on a successful model finish or a new `agent/pre-step`. Reaching `maxConsecutiveRollbacks` (default 2) or an impossible rollback (no previous step, broken pairing, invalid coordinates, rejected append) stops retrying: the loop ends with the error and `ctx.goals.block` stops the active goal (paused goals are disarmed).
- **Layer E (session-repair engine)**: vendored `dsh-session-repair` modules; live repair checks use `findEmptyToolChains`, and offline inspect/backup/deterministic repair are exposed at `POST /request-guard/session-repair` (`{endpoint, payload}`) with the original live-session read-only guard and pre-repair backup semantics.
- Independent switches: `repairRequests`, `healOnRetry`, `rollbackOnError`, `sessionRepair`; `enabled=false` passes everything through.

### Interfaces and configuration

No model-facing tools.

Configuration (`request-guard` row in `cordis.patch.yml`; `$DSH_HOME/request-guard/config.json` overrides the patch):

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Master switch |
| `repairRequests` | `true` | Layer B outbound repair |
| `healOnRetry` | `true` | Layer C healing retry |
| `maxHealsPerTurn` | `1` | Max healing retries per turn (`0` disables) |
| `idPrefix` | `call-synth` | Synthetic tool-call id prefix |
| `rollbackOnError` | `true` | Layer D small-step rollback |
| `maxConsecutiveRollbacks` | `2` | Consecutive rollback limit (>=1); reaching it stops the loop and blocks the goal |
| `noticeChannel` | `context` | Warning channel: `context`=`developer/message`, `user`=`user/message`; invalid values fall back to `context` |
| `includeToolCallSnippet` | `true` | Include the triggering tool-call snippet in the warning |
| `toolCallSnippetMaxChars` | `800` | Snippet truncation length (0 = no truncation) |
| `failureMessageMaxChars` | `400` | Failure message truncation length (0 = no truncation) |
| `sessionRepair` | `true` | Enable the bundled session-repair engine/endpoint and live plan check |

- `GET /request-guard/api/stats`: returns switches/config and counters `filledIds`, `repairedRequests`, `droppedNamelessCalls`, `droppedOrphanResults`, `droppedStrandedResults`, `synthesizedResults`, `normalizedArguments`, `droppedAssistants`, `retries`, `streams`, `rollbacks`, `warningsInjected`, `rollbackFailures`, `circuitBreakerTrips`, `loopsAborted`, `goalsStopped`, `sessionRepairPlans`, `lastRepairAt`, `lastRollbackAt`, `lastRollback`, `lastRollbackError`, `lastError`.
- `GET/POST /api/request-guard/config`: read or patch settings fields; invalid enums/ranges return 400.
- `POST /request-guard/session-repair`: `{ "endpoint": "inspect|listBackups|clearBackups|createCheckpoint|compareBackup|prepareRepair|repair|restoreBackup|exportReport", "payload": {...} }` delegating to the bundled engine's `{ok, value|error}` result.
- Settings section `请求守卫` (`settings.section`, order 640); enum fields render as selects.

### Storage and limits

- Session log files are never edited directly: rollback appends a surface `replace` event; shadowed nodes remain in the log for audit/replay. Both `developer/message` and `user/message` replacement nodes pass host V4 relationship validation.
- Prefix safety: only the contiguous last step unit is replaced; earlier surface nodes and the cacheable prefix stay unchanged, and nodes after the replaced range remain after the warning.
- A failed rollback (no previous step, broken pairing, invalid coordinates, rejected append) never guesses or retries: it increments `rollbackFailures` and escalates to Owner.
- If the `llm` service is unavailable, B records `lastError` only and A keeps working; A/B/C repairs only touch request copies, never system prompts or tool schemas.
- The bundled session-repair write paths still refuse live/attached sessions; plugin backups/audit live under `~/.dsh/session-repair/`.
- Model-facing strings live in `messages.js`; snippets/messages are truncated and redacted as configured; no `system` channel.

### Install and tests

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-request-guard
dsh plugin --profile desktop add link:<absolute path to plugin>   # local source (recommended for testing)
```

```bash
npm test                # runs both fixture suites
node test/run.mjs       # RESULT run.mjs: pass=11 fail=0
node test/rollback.mjs  # RESULT rollback.mjs: pass=17 fail=0
```

`run.mjs` covers existing R1–R5 repairs and layer A synthetic ids; `rollback.mjs` covers rollback span selection, bad-sample refusal, warning/two channels/redaction/truncation, config-driven behavior, consecutive rollback circuit breaker and goal blocking, failure escalation, pre-step counter reset, layer B `streamWithRegistration` wrapping, repair-before-rollback, bundled session-repair engine/endpoint registration, and enum validation.
