# @dinwlooc/dsh-exploration-guard

[中文](#中文) · [English](#english)

## 中文

### 定位

按任务进展熔断探索黑洞：统计距上次任务节点推进的 agent-loop 步数，连续无进展达到软阈值时停用具体内部工具，父模型达到硬阈值时停用全部工具；子模型不受硬阈值影响。

### 功能与行为

- **进度判定**：计数单位为 agent-loop step（`agent/pre-step`），一段 `run_code` 程序算一步，程序内嵌套调用不推进计数。进展包括：`todo_write` 新增此前未出现过的已完成项内容签名（首次建表算一次进展，原样重写同一清单不算）；`update_goal` 进入 `complete` 或 `blocked`；`create_goal` 新建目标。
- **最后通牒**：距离软阈值还差一步的那一步开头（`agent/request`），以 `noticeChannel` 指定通道注入一次英文提醒，告知模型下一步无进展将停用非必要工具；每个进展节点一次，进展或 idle 后重新计；坐标缺失或写入失败时不标记已发送，留待下一次请求重试。
- **PTC 独立阈值**：根工具面只有 `run_code` 时按 `ptcSoftSteps`/`ptcHardSteps` 计数，只计顶层 `run_code` 调用次数，不计 agent-loop 步数与程序内嵌套调用。每次 `run_code` 入口对程序内工具做统一裁决：未达软阈值整段放行，达到软阈值则整段拦截非 `allowAlways` 工具（全部失败），`allowAlways` 工具与进度工具永不被拦截；程序中途的进展只重置下一段的计数，不改变本段裁决。
- **异常保护**：父模型达到硬阈值后下一步仍可正常回复收尾（不会被误中止）；若下一步仍尝试调用工具，判定 loops 无法停止，调用 `agent.cancel({kind:"hook", reason:...}, {keepInbox:true})` 强制中止；子模型不触发硬阈值也不被强制中止。可用 `hardAbortTolerance`（默认 2）配置硬阈值后允许的工具重试次数，超过后才强制中止。强制中止后若 `resumeAfterAbort` 开启（默认），插件以 `source.kind="user"` 的 followup 消息唤醒模型继续短汇报，避免 goal 不自动叫醒导致停机。
- **软阈值（默认 15 步）**：PTC 与非 PTC 统一通过 `ctx.tools.guard()` 停用不在 `allowAlways` 的具体内部工具（含 PTC 程序内的嵌套调用，不中断已开始的程序本身）；被拒调用返回 `softBlock` 理由。`run_code` 与 `send_message` 默认列入 `allowAlways`，子模型仍可执行与发回执。
- **硬阈值（默认 25 步）**：只对父模型停用全部工具（含 `allowAlways` 与进度工具），提示停止循环并以短消息回报 Owner，下一轮或 idle 后计数重置；对子模型不生效，避免子模型无法停止。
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
| `ptcSoftSteps` | `15` | PTC 软阈值（run_code 调用次数，1–200） |
| `ptcHardSteps` | `25` | PTC 硬阈值（run_code 调用次数，1–500；低于 `ptcSoftSteps` 时自动抬到软阈值） |
| `hardAbortTolerance` | `2` | 异常防护容差、强停自动续跑：硬阈值后仍尝试调用工具的次数上限，超过才强制中止（0–50；0 表示首次重试即中止） |
| `resumeAfterAbort` | `true` | 强停后是否以用户消息唤醒模型续跑汇报；默认开 |
| `noTaskMode` | `count` | 无任务清单时：`count` 照常计数，`skip` 跳过 |
| `resetOnIdle` | `true` | 会话空闲时清零计数 |
| `noticeChannel` | `context` | PTC 软告警通道：`context` 写 `developer/message`，`user` 写 `user/message` |
`allowAlways` 默认值：`todo_write`、`get_goal`、`create_goal`、`update_goal`、`ask_user_question`、`meta_route`、`meta_sign`、`run_code`、`send_message`。
`allowAlways` 即“永不熔断”列表，仅对软阈值生效；若其中缺少 `run_code` 或 `send_message`，客户端设置页显示风险警告与“修复”按钮，点击即补回二者。该检查只提示，不强制校验（允许使用替代工具）。

- `GET/POST /api/exploration-guard/config`：读取或整对象补丁写入设置字段，保存后立即生效。
- 设置页「探索熔断」区块（`settings.section`，id `dsh-exploration-guard`，order 650）：启用、软阈值、硬阈值、无任务清单口径、等待 Owner 时清零、`noticeChannel`、`allowAlways`；`allowAlways` 缺少 `run_code` 或 `send_message` 时显示风险警告与修复按钮。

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
node test/run.mjs   # RESULT run.mjs: pass=23 fail=0
```

覆盖软/硬档行为与英文文案、PTC 独立阈值与程序级统一裁决、异常防护容差、强停自动续跑、父模型硬阈值全停用与下一步强制中止、子模型硬阈值豁免与回执通道、最后通牒注入与重试、完成项身份判定、原样重写不算进展、首次建表算进展、`allowAlways` 豁免、idle 清零、`noTaskMode: skip`、开关关闭、跨 agent 隔离、设置 API 往返与非法值拒绝、客户端风险警告与修复按钮。

## English

### Overview

Progress-gated exploration brake: counts agent-loop steps since the last task-node advance, disables specific internal tools at the soft threshold, and disables all tools for the parent model at the hard threshold; sub-agents are exempt from the hard threshold.

### Features and behavior

- **Progress detection**: counted in agent-loop steps (`agent/pre-step`); one `run_code` program is one step and nested calls do not advance the count. Progress means: `todo_write` gains a completed item with a content signature never seen before (first list creation counts once; rewriting the same list does not); `update_goal` reaches `complete` or `blocked`; `create_goal` creates a goal.
- **Ultimatum**: at the start of the step one step before the soft threshold (`agent/request`), one English notice is injected through `noticeChannel`, telling the model the next step without progress disables non-essential tools; once per progress node, re-armed after progress or idle; missing coordinates or a failed write leave it unmarked so the next request retries.
- **Separate PTC thresholds**: when the root tool surface exposes only `run_code`, counting uses `ptcSoftSteps`/`ptcHardSteps` and counts top-level `run_code` calls only, not agent-loop steps or nested calls. Each `run_code` entry makes one uniform decision for the whole program: below soft all calls run; at soft every non-`allowAlways` tool fails while `allowAlways` and progress tools still pass. Progress mid-program resets the count for the next program but does not change the current program's verdict.
- **Runaway-loop protection**: after the parent model reaches the hard threshold, the next step may still reply to wrap up (no false abort); if that next step tries to call any tool again, the plugin treats the loop as unable to stop and calls `agent.cancel({kind:"hook", reason:...}, {keepInbox:true})`; sub-agents never hit the hard threshold and are never force-cancelled. Configure `hardAbortTolerance` (default 2) to allow that many tool retries after the hard threshold before force-cancelling. After force-cancel, with `resumeAfterAbort` on (default) the plugin wakes the model with a `source.kind="user"` followup so it can report instead of stalling when the goal does not auto-wake.
- **Soft threshold (default 15 steps)**: PTC and non-PTC share `ctx.tools.guard()` and disable concrete internal tools not in `allowAlways` (including nested calls inside a PTC program, without interrupting an already-started program); denied calls get the `softBlock` reason. `run_code` and `send_message` are in the default `allowAlways` list so sub-agents can still execute and send their receipt.
- **Hard threshold (default 25 steps)**: applies to the parent model only and disables all tools (including `allowAlways` and progress tools), telling it to stop the loop and report to the Owner in a short message; the count resets on the next round or idle. Sub-agents are unaffected so they can still stop.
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
| `ptcSoftSteps` | `15` | PTC soft threshold in `run_code` calls (1–200) |
| `ptcHardSteps` | `25` | PTC hard threshold in `run_code` calls (1–500; lifted to `ptcSoftSteps` when lower) |
| `hardAbortTolerance` | `2` | Hard-abort tolerance: tool retries allowed after the hard threshold before force-cancel (0–50; 0 cancels on the first retry) |
| `resumeAfterAbort` | `true` | Whether to wake the model with a user message after force-cancel to continue reporting; on by default |
| `noTaskMode` | `count` | Without a task list: `count` still times, `skip` skips |
| `resetOnIdle` | `true` | Clear the count when the session is idle |
| `noticeChannel` | `context` | PTC soft-warning channel: `context` writes `developer/message`, `user` writes `user/message` |
| `allowAlways` | see below | Tool names that always pass at soft threshold |
 
`allowAlways` default: `todo_write`, `get_goal`, `create_goal`, `update_goal`, `ask_user_question`, `meta_route`, `meta_sign`, `run_code`, `send_message`.
`allowAlways` is the "never brake" list and only affects the soft threshold; if `run_code` or `send_message` is missing, the client settings page shows a risk warning and a repair button that adds both back. The check is advisory, not a hard validation, so replacement tools remain possible.

- `GET/POST /api/exploration-guard/config`: reads or patches settings fields as a whole-object write; takes effect immediately.
- Settings section `探索熔断` (`settings.section`, id `dsh-exploration-guard`, order 650): enabled, soft/hard thresholds, no-task mode, idle reset, `noticeChannel`, `allowAlways`; shows a risk warning and repair button when `allowAlways` lacks `run_code` or `send_message`.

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
node test/run.mjs   # RESULT run.mjs: pass=23 fail=0
```

Covers soft/hard behavior and English wording, separate PTC thresholds and whole-program verdict, hard-abort tolerance and auto-resume, parent hard-threshold full stop and next-step cancel, sub-agent hard-threshold exemption and receipt channel, ultimatum injection and retry, completed-item identity, same-list rewrite not counting, first list creation counting, `allowAlways` exemption, idle reset, `noTaskMode: skip`, disabled switch, cross-agent isolation, settings API round-trip with invalid-value rejection, and the client risk warning and repair button.
