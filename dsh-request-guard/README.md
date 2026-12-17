# @dinwlooc/dsh-request-guard

[中文](#中文) · [English](#english)

## 中文

### 定位

三层请求护栏：写入层补全空 tool-call id，请求层修复出站消息数组，错误层对配对/邻接类 400 重试一次，避免一次畸形 provider 响应卡死或毒化整条 DeepSeek Harness 会话。每层均 fail-open：护栏自身出错时原样透传，不影响正常请求。

### 功能与行为

- **A 写入层（`llm/stream` 瀑布）**：把空 `id` 的 tool-call 块填入本流稳定的合成 id（同名块复用）；真实 id 不覆盖，回合可正常收尾落盘。
- **B 请求层（包装 `llm` 服务的 `stream` 方法）**：对出站 `options.messages` 执行修复——剔除空 `name` 的调用块、孤儿结果与错位结果，为丢失结果的调用补合成错误结果，将非对象 `arguments` 归一为 `{}`。包装运行中的服务方法而不是解析模块，不锁 `@deepseek-ai/dsh-llm` 版本。
- **C 错误层（`agent/request-error` 瀑布）**：`INVALID_REQUEST` 且错误文本命中工具调用配对/邻接类失败时重试一次，每回合最多 `maxHealsPerTurn` 次。
- 三层可用 `enabled` 总开关统一关闭；B、C 各有独立开关。

### 接口与配置

无模型面工具。

配置（`cordis.patch.yml` 的 `request-guard` 行；`$DSH_HOME/request-guard/config.json` 中的设置值覆盖 patch）：

| 键 | 默认 | 含义 |
|---|---|---|
| `enabled` | `true` | 总开关；关闭后三层直通 |
| `repairRequests` | `true` | B 层出站消息修复开关 |
| `healOnRetry` | `true` | C 层配对类错误重试开关 |
| `maxHealsPerTurn` | `1` | 每回合最多重试次数（`0` 为不重试） |
| `idPrefix` | `call-synth` | 合成 tool-call id 前缀 |

- `GET /request-guard/api/stats`：返回 `enabled`、`repairRequests`、`healOnRetry` 与计数 `filledIds`、`repairedRequests`、`droppedNamelessCalls`、`droppedOrphanResults`、`droppedStrandedResults`、`synthesizedResults`、`normalizedArguments`、`droppedAssistants`、`retries`、`streams`、`lastRepairAt`、`lastError`。
- `GET/POST /api/request-guard/config`：读取或整对象补丁写入设置字段。
- 设置页「请求守卫」区块（`settings.section`，order 640）。

### 存储与边界

- B 层拿不到 `llm` 服务时只记录 `lastError`，A 层照常工作。
- 所有修复只作用于本次请求的副本，不修改系统提示或工具 schema。

### 安装与测试

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-request-guard
dsh plugin --profile desktop add link:<插件目录绝对路径>   # 本地源码
```

```bash
node test/run.mjs   # RESULT run.mjs: pass=10 fail=0
```

覆盖干净历史保持原数组身份、R1–R5 修复、整条只剩空 name 调用的 assistant 移除、混合结果块保留存活块、A 层合成 id 复用与不覆盖真实 id。

## English

### Overview

Three-layer request guard: fills empty tool-call ids on the write side, repairs the outbound message array on the request side, and retries a tool-call pairing/adjacency 400 once on the error side, so one malformed provider response cannot wedge or poison a DeepSeek Harness session. Every layer fails open: a guard failure passes the original request through untouched.

### Features and behavior

- **Layer A (write side, `llm/stream` waterfall)**: fills an empty tool-call `id` with a stream-stable synthetic id (reused for same-name blocks); real ids are never rewritten, so the turn can settle and persist.
- **Layer B (request side, wrapping the live `llm` service `stream` method)**: repairs outbound `options.messages` — drops nameless call blocks, orphan results and stranded results; synthesizes error results for calls that lost theirs; normalizes non-object `arguments` to `{}`. It wraps the live service method instead of resolving a module, so it does not pin an `@deepseek-ai/dsh-llm` version.
- **Layer C (error side, `agent/request-error` waterfall)**: on `INVALID_REQUEST` whose text matches tool-call pairing/adjacency failures, retries once, capped by `maxHealsPerTurn` per turn.
- `enabled` switches all three layers off together; B and C have separate switches.

### Interfaces and configuration

No model-facing tools.

Configuration (the `request-guard` row in `cordis.patch.yml`; values saved in `$DSH_HOME/request-guard/config.json` override the patch):

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Master switch; off passes every layer through |
| `repairRequests` | `true` | Layer B outbound repair switch |
| `healOnRetry` | `true` | Layer C pairing-error retry switch |
| `maxHealsPerTurn` | `1` | Maximum retries per turn (`0` disables) |
| `idPrefix` | `call-synth` | Prefix for synthesized tool-call ids |

- `GET /request-guard/api/stats`: returns `enabled`, `repairRequests`, `healOnRetry`, and counters `filledIds`, `repairedRequests`, `droppedNamelessCalls`, `droppedOrphanResults`, `droppedStrandedResults`, `synthesizedResults`, `normalizedArguments`, `droppedAssistants`, `retries`, `streams`, `lastRepairAt`, `lastError`.
- `GET/POST /api/request-guard/config`: reads or patches settings fields as a whole-object write.
- Settings section `请求守卫` (`settings.section`, order 640).

### Storage and limits

- If the `llm` service is unavailable, B records `lastError` only; A keeps working.
- Every repair works on request copies; system prompts and tool schemas are untouched.

### Install and tests

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-request-guard
dsh plugin --profile desktop add link:<absolute path to plugin>   # local source
```

```bash
node test/run.mjs   # RESULT run.mjs: pass=10 fail=0
```

Covers untouched clean history (same array identity), R1–R5 repairs, removing an assistant message that only has nameless calls, keeping surviving blocks in mixed result messages, and stable synthetic ids without overwriting real ids.
