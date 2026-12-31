# @dinwlooc/dsh-exploration-guard

[![npm](https://img.shields.io/npm/v/@dinwlooc/dsh-exploration-guard.svg)](https://www.npmjs.com/package/@dinwlooc/dsh-exploration-guard)
[![license](https://img.shields.io/npm/l/@dinwlooc/dsh-exploration-guard.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

[English](README.md) | **简体中文**

## 面向用户

### 定位

按任务进展熔断探索黑洞：统计距上次任务节点推进的 agent-loop 步数，连续无进展达到软阈值时停用具体内部工具，父模型达到硬阈值时停用全部工具；子模型不受硬阈值影响。

### 开箱即用

- 默认设置下，连续 15 步没有推进任务节点时进入软阈值，停用非必要工具；下一步仍无进展时注入一次英文最后通牒提醒。软阈值拒答会按当前 Agent 实际声明的进度工具（最多前三个）直接告诉模型应如何解锁。
- 达到 25 步时父模型失去全部工具并被要求停止循环、向 Owner 简短汇报；子模型不受硬阈值影响。进展指完成新的 `todo_write` 项、目标进入完成或阻塞状态、新建目标、启动时间线任务树、将时间线任务标为完成，或回复已处理的时间线讨论。
- 当 `allowAlways` 缺少 `run_code` 或 `send_message` 时，设置页会显示风险警告与修复按钮。

### 与其他插件的相互作用

- 软阈值会拒绝所有不在 `allowAlways` 中的工具，包括其他插件提供的工具；需要的工具名须加入 `allowAlways` 才会保持可用。硬阈值对父模型停用全部工具，同样包括其他插件的工具。
- 它只否决工具调用，不结束回合、不写会话事件；若同时安装其他护栏或中止类插件，两层约束会同时生效。设 `enabled: false` 等同未安装。

### 自定义行为

- 打开设置页「探索熔断」区块或调用 `GET/POST /api/exploration-guard/config`，可修改总开关、软/硬阈值、PTC 阈值、异常防护容差、强停后续跑、无任务清单口径、空闲清零、提醒通道与 `allowAlways` 列表；保存值覆盖 patch 默认值并立即生效。
- 这些操作在插件已安装且启用时有效；阈值改动作用于后续步数统计，`resetOnIdle` 在会话空闲时清零，`noTaskMode: skip` 只对建过任务清单的会话计时；设置 API 会拒绝非法值。

## 面向开发者

### 功能与行为

- **进度判定**：计数单位为 agent-loop step（`agent/pre-step`），一段 `run_code` 程序算一步，程序内嵌套调用不推进计数。进展包括：`todo_write` 新增此前未出现过的已完成项内容签名（首次建表算一次进展，原样重写同一清单不算）；`update_goal` 进入 `complete` 或 `blocked`；`create_goal` 新建目标；`timeline_tree` 执行 `start`；`timeline_tasks` 新增一个此前未完成的 `done` 任务；`timeline_reply` 保存有效回复。
- **软阈值解锁提示**：解锁工具是用户声明（`progressTools`）与实际向该 Agent 声明工具面（`ctx.tools.getAll(agent)`）的交集；按声明顺序最多取前三个，逐项生成可直接执行的解锁动作；PTC 根工具面只有 `run_code` 时回退到配置的 `progressTools` 前三个。声明面中没有可用进度工具时提示停止循环并向 Owner 汇报。
- **用户自定义进度工具**：用户可在 `progressTools` 中声明任意工具名；除内建语义工具（`todo_write`/`update_goal`/`create_goal`/`timeline_*`）外，声明的自定义工具每次调用即刷新计数，不设阈值前置条件；在 `run_code` 批量首项调用时同时立即解锁本段。
- **最后通牒**：距离软阈值还差一步的那一步开头（`agent/request`），以 `noticeChannel` 指定通道注入一次英文提醒，告知模型下一步无进展将停用非必要工具；每个进展节点一次，进展或 idle 后重新计；坐标缺失或写入失败时不标记已发送，留待下一次请求重试。
- **PTC 独立阈值**：根工具面只有 `run_code` 时按 `ptcSoftSteps`/`ptcHardSteps` 计数，只计顶层 `run_code` 调用次数，不计 agent-loop 步数与程序内嵌套调用。每次 `run_code` 入口对程序内工具做统一裁决：未达软阈值整段放行，达到软阈值则整段拦截非 `allowAlways` 工具（全部失败），`allowAlways` 工具与进度工具永不被拦截；批量首项是实际推进的进度工具时立即解锁本段，后续工具不再被拦截；首项不是进度工具时，除进度工具与 `allowAlways` 外全部被拦截，中途进度只重置下一段的计数，不解锁本段。
- **异常保护**：父模型达到硬阈值后下一步仍可正常回复收尾（不会被误中止）；若下一步仍尝试调用工具，判定 loops 无法停止，调用 `agent.cancel({kind:"hook", reason:...}, {keepInbox:true})` 强制中止；子模型不触发硬阈值也不被强制中止。可用 `hardAbortTolerance`（默认 2）配置硬阈值后允许的工具重试次数，超过后才强制中止。强制中止后若 `resumeAfterAbort` 开启（默认），插件以 `source.kind="user"` 的 followup 消息唤醒模型继续短汇报，避免 goal 不自动叫醒导致停机。
- **软阈值（默认 15 步）**：PTC 与非 PTC 统一通过 `ctx.tools.guard()` 停用不在 `allowAlways` 的具体内部工具（含 PTC 程序内的嵌套调用，不中断已开始的程序本身）；被拒调用返回 `softBlock` 理由，其中还提示：若确实未产生有效探索，应直接向 Owner 报告，而非使用进度工具造假解锁。`run_code` 与 `send_message` 默认列入 `allowAlways`，子模型仍可执行与发回执。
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
`progressTools` 默认值：`todo_write`、`update_goal`、`timeline_tasks`、`timeline_tree`、`create_goal`、`timeline_reply`。
`allowAlways` 默认值：`todo_write`、`get_goal`、`create_goal`、`update_goal`、`timeline_read`、`timeline_pull`、`ask_user_question`、`meta_route`、`meta_sign`、`run_code`、`send_message`。
`allowAlways` 即“永不熔断”列表，仅对软阈值生效；若其中缺少 `run_code` 或 `send_message`，客户端设置页显示风险警告与“修复”按钮，点击即补回二者。该检查只提示，不强制校验（允许使用替代工具）。

- `GET/POST /api/exploration-guard/config`：读取或整对象补丁写入设置字段，保存后立即生效。
- 设置页「探索熔断」区块（`settings.section`，id `dsh-exploration-guard`，order 650）：启用、软阈值、硬阈值、无任务清单口径、等待 Owner 时清零、`noticeChannel`、`allowAlways`；`allowAlways` 缺少 `run_code` 或 `send_message` 时显示风险警告与修复按钮。

### 存储与边界

- 设置持久化在 `$DSH_HOME/exploration-guard/config.json`（UTF-8 无 BOM、两空格缩进）；面板与 API 只显示符号路径 `$DSH_HOME/exploration-guard/config.json`，异常正文只写宿主日志。
- 只把任务节点（todo / goal / timeline）视为进展；读写文件、跑测试均不算进展。
- 不判断探索是否有价值，不结束回合、不取消 agent、不写会话事件；否决理由通过工具错误返回模型。

### 安装与测试

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-exploration-guard
dsh plugin --profile desktop add link:<插件目录绝对路径>   # 本地源码
dsh plugin --profile desktop remove @dinwlooc/dsh-exploration-guard
```

```bash
node test/run.mjs   # RESULT run.mjs: pass=31 fail=0
```

覆盖软/硬档行为与英文文案、PTC 独立阈值与程序级统一裁决、异常防护容差、强停自动续跑、父模型硬阈值全停用与下一步强制中止、子模型硬阈值豁免与回执通道、最后通牒注入与重试、完成项身份判定、原样重写不算进展、首次建表算进展、时间线进度判定、声明顺序最多前三个解锁提示与空声明面、用户自定义进度工具交集与阈值下刷新、PTC 解锁提示与 `run_code` 自身拦截、`allowAlways` 豁免、idle 清零、`noTaskMode: skip`、开关关闭、跨 agent 隔离、设置 API 往返与非法值拒绝、客户端风险警告与修复按钮。