# @dinwlooc/dsh-exploration-guard

[中文](#中文) · [English](#english)

## 中文

### 定位

按任务进展熔断探索黑洞：统计距上次任务节点推进的 agent-loop 步数，连续无进展达到软阈值时否决非进度工具，达到硬阈值时进一步限制工具面。

### 功能与行为

- **进度判定**：计数单位为 agent-loop step（`agent/pre-step`），一段 `run_code` 程序算一步，程序内嵌套调用不推进计数。进展包括：`todo_write` 新增此前未出现过的已完成项内容签名（首次建表算一次进展，原样重写同一清单不算）；`update_goal` 进入 `complete` 或 `blocked`；`create_goal` 新建目标。
- **软阈值（默认 15 步）**：原生调用通过 `ctx.tools.guard()` 否决非 `allowAlways` 工具；PTC 路径不打断正在执行的程序，在程序结束后通过 `agent/request` 以 `noticeChannel` 指定通道注入告警。每会话首次越线给长文案（计数口径、硬阈值后果、重置路径），之后同一节点只给一行短提醒；坐标缺失或写入失败时不标记已提醒，留待下一次请求重试。
- **硬阈值（默认 25 步）**：只放行 `allowAlways` 中的工具；PTC 路径额外关闭 `run_code` 入口（正在运行的程序照常跑完），并注入对应说明。
- **模型面文案使用英文**；设置面板支持界面语言。
- **例外与重置**：进入 `idle` 时计数清零（`resetOnIdle`，默认开）；`allowAlways` 中的工具永远放行；`noTaskMode` 默认 `count`（无任务清单也计时），设为 `skip` 时只对建过任务清单的会话计时。

### 接口与配置

无模型面工具。

配置（`cordis.patch.yml` 的 `exploration-guard` 行；`$DSH_HOME/exploration-guard/config.json` 中的设置值覆盖 patch 初始值）：

| 键 | 默认 | 含义 |
|---|---|---|
| `enabled` | `true` | 总开关；关闭等同未安装 |
| `softSteps` | `15` | 软阈值步数（1–200） |
| `hardSteps` | `25` | 硬阈值步数（1–500；低于 `softSteps` 时自动抬到 `softSteps`） |
| `noTaskMode` | `count` | 无任务清单时：`count` 照常计数，`skip` 跳过 |
| `resetOnIdle` | `true` | 会话空闲时清零计数 |
| `noticeChannel` | `context` | PTC 软告警通道：`context` 写 `developer/message`，`user` 写 `user/message` |
| `allowAlways` | 见下 | 始终放行的工具名列表 |

`allowAlways` 默认值：`todo_write`、`get_goal`、`create_goal`、`update_goal`、`ask_user_question`、`meta_route`、`meta_sign`。

- `GET/POST /api/exploration-guard/config`：读取或整对象补丁写入设置字段，保存后立即生效。
- 设置页「探索熔断」区块（`settings.section`，id `dsh-exploration-guard`，order 650）：启用、软阈值、硬阈值、无任务清单口径、等待 Owner 时清零、`noticeChannel`、`allowAlways`。

### 存储与边界

- 设置持久化在 `$DSH_HOME/exploration-guard/config.json`（UTF-8 无 BOM、两空格缩进）；面板与 API 只显示符号路径 `$DSH_HOME/exploration-guard/config.json`，异常正文只写宿主日志。
- 只把任务节点（todo / goal）视为进展；读写文件、跑测试均不算进展。
- 不判断探索是否有价值，不结束回合、不取消 agent、不写会话事件；否决理由通过工具错误返回模型。

### 安装与测试

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-exploration-guard
dsh plugin --profile desktop add link:<插件目录绝对路径>   # 本地源码
dsh plugin --profile desktop remove @dinwlooc/dsh-exploration-guard
```

```bash
node test/run.mjs   # RESULT run.mjs: pass=15 fail=0
```

覆盖软/硬档行为与英文文案、独立告警注入与重试、完成项身份判定、原样重写不算进展、首次建表算进展、`allowAlways` 豁免、idle 清零、`noTaskMode: skip`、开关关闭、跨 agent 隔离、设置 API 往返与非法值拒绝。

## English

### Overview

Progress-gated exploration brake: counts agent-loop steps since the last task-node advance, denies non-progress tools at the soft threshold, and narrows the tool surface at the hard threshold.

### Features and behavior

- **Progress detection**: counted in agent-loop steps (`agent/pre-step`); one `run_code` program is one step and nested calls do not advance the count. Progress means: `todo_write` gains a completed item with a content signature never seen before (first list creation counts once; rewriting the same list does not); `update_goal` reaches `complete` or `blocked`; `create_goal` creates a goal.
- **Soft threshold (default 15 steps)**: native calls are denied through `ctx.tools.guard()` for non-`allowAlways` tools; the PTC path does not interrupt a running program and, once it finishes, injects a warning through `agent/request` on the `noticeChannel` channel. The first crossing per session gets the long wording (count basis, hard-threshold consequence, reset paths); later crossings at the same node get only a one-line reminder. Missing coordinates or a failed write leave the notice unmarked so the next request retries.
- **Hard threshold (default 25 steps)**: only `allowAlways` tools pass; the PTC path additionally closes the `run_code` entry point (an already-running program finishes) and injects the corresponding wording.
- **Model-facing wording is English**; the settings panel supports UI language.
- **Exceptions and reset**: the count clears when the agent goes `idle` (`resetOnIdle`, default on); `allowAlways` tools always pass; `noTaskMode` defaults to `count` (timed even without a list) and `skip` times only sessions that created a list.

### Interfaces and configuration

No model-facing tools.

Configuration (the `exploration-guard` row in `cordis.patch.yml`; values saved in `$DSH_HOME/exploration-guard/config.json` override the patch defaults):

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Master switch; off behaves as uninstalled |
| `softSteps` | `15` | Soft threshold steps (1–200) |
| `hardSteps` | `25` | Hard threshold steps (1–500; lifted to `softSteps` when lower) |
| `noTaskMode` | `count` | Without a task list: `count` still times, `skip` skips |
| `resetOnIdle` | `true` | Clear the count when the session is idle |
| `noticeChannel` | `context` | PTC soft-warning channel: `context` writes `developer/message`, `user` writes `user/message` |
| `allowAlways` | see below | Tool names that always pass |

`allowAlways` default: `todo_write`, `get_goal`, `create_goal`, `update_goal`, `ask_user_question`, `meta_route`, `meta_sign`.

- `GET/POST /api/exploration-guard/config`: reads or patches settings fields as a whole-object write; takes effect immediately.
- Settings section `探索熔断` (`settings.section`, id `dsh-exploration-guard`, order 650): enabled, soft/hard thresholds, no-task mode, idle reset, `noticeChannel`, `allowAlways`.

### Storage and limits

- Settings persist in `$DSH_HOME/exploration-guard/config.json` (UTF-8 without BOM, two-space indent); the panel and API expose only the symbolic path `$DSH_HOME/exploration-guard/config.json`, and error text goes only to the host log.
- Only task nodes (todo / goal) count as progress; reading/writing files or running tests does not.
- It does not judge whether exploration is valuable, does not end turns, cancel the agent, or write session events; denial reasons return as tool errors.

### Install and tests

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-exploration-guard
dsh plugin --profile desktop add link:<absolute path to plugin>   # local source
dsh plugin --profile desktop remove @dinwlooc/dsh-exploration-guard
```

```bash
node test/run.mjs   # RESULT run.mjs: pass=15 fail=0
```

Covers soft/hard behavior and English wording, separate warning injection and retry, completed-item identity, same-list rewrite not counting, first list creation counting, `allowAlways` exemption, idle reset, `noTaskMode: skip`, disabled switch, cross-agent isolation, and settings API round-trip with invalid-value rejection.
