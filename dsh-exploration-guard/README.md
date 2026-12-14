# dsh-exploration-guard

**一句话**：按**任务进展**熔断探索黑洞——连续 N 个 agent-loop step 没有推进任务节点，就否决非进度工具调用；再拖到 M 步，只剩"记任务 / 报告 / 求助"还能调。

## 病征（为什么不是"重复调用"）

DeepSeek 系模型在卡住时不会原地重复同一调用，而是**不断换新调查**：找源码、解压会话、写临时脚本、换假设、再找一次——每一步都"有产出"，但任务节点一动不动。用"同参数连续"判据抓不到它，因为参数每次都在变。

所以判据换成**任务进展**：

- 计数单位 = `agent/pre-step`（agent-loop 的 step，不是 turn）。
- 进展 = 真的推进了任务节点：
  - `todo_write`：`completed` 计数比上次多（首次建表也算一次进展，避免开局就被拦）
  - `update_goal`：`action` 为 `complete` / `blocked`
  - `create_goal`：新建目标
- 连"同一个列表原样重写"都不算进展（只改了措辞不算推进）。

## 两档熔断

| 档 | 触发 | 行为 |
|---|---|---|
| soft（默认 15 步/次） | 距上次进展 ≥ `softSteps`（**只按步**） | 原生：**否决非进度工具**；PTC：**不打断正在跑的程序**，告警在程序跑完后以 `developer/message` 单独注入，不挂在 `run_code` 结果里 |
| hard（默认 25 步/次） | ≥ `hardSteps` | 只放行 `allowAlways`（`todo_write` / `get_goal` / `create_goal` / `update_goal` / `ask_user_question` / `meta_route` / `meta_sign`），其余否决；**PTC 下额外关闭 `run_code` 本身** |

**PTC 与原生分档（v0.5.3；v0.5.4 起首次长告警；v0.7.0 起改为独立注入）**：软阈值对 PTC **只警告不拦截**——批量程序被打断的代价高于多跑几个调用，模型的典型反应还是盲目重试。告警**不追加**在 `run_code` 结果末尾：跟在工具输出后面的提醒会被当成输出的尾巴一并略过，改动工具结果本身又等于篡改返回值。通道由 `noticeChannel` 决定：`context`（默认）写 `session.append('developer/message', {turn, step, message}, {surfaceOp:'append'})`，会话里是一条单独的 inject 行（role=developer，不占用户发言位）；`user` 写 `session.append('user/message', …)`，模型侧表现为一条用户消息，`source.kind` 标为 `exploration-guard` 以示不是 Owner。两者都追加在既有历史之后，前缀缓存不受影响；`system` 不在可选值内——它改写系统提示，会让整段前缀缓存失效。模型在下一步请求前读到它，`run_code` 的返回原样不动。硬阈值才真关闸，关的是 `run_code` 入口（已开跑的程序照跑完），文案刻意不同（`run_code is closed at the hard threshold …`），免得模型把「入口被锁」误读成「程序内某调用被拒」。

**计量单位（v0.5.3）：只按步**。`since = 当前步 - 上次进展步`。一段 `run_code` 程序算一步，程序内多少次嵌套调用都不推进熔断——**程序是原子的**，按调用数计会惩罚「一个程序做一批事」这种本来最省的做法；PTC 侧真正兜底的是硬阈值对 `run_code` 入口的锁（迟到一步，但状态一致）。原生模式下一次调用≈一步，两种口径等价。

否决发生在 `ctx.tools.guard()`：同步、单调、不可翻案，理由作为工具错误回到模型手里——**不注入消息、不占用户发言位、不碰 llm/stream**。软档的 PTC 告警走另一条路（`agent/request` + `session.append`），同样不占用户发言位。

**注入时机是硬约束**：只能写在 `agent/request`——agent loop 在 `step()` 内触发它，此刻 `step/start` 已落盘、坐标 `payload.turn/step` 合法。写在 `agent/pre-step` 或 `tools/post-execute` 都排在该 step 打开之前，运行时不校验、当场无感，重启加载历史时报 `developer/message does not match an open turn and step`，会话从此 history unavailable（budget-watch 同一条，机制见 `public/plugin/0035`）。坐标缺失或写入失败时**不标记已提醒**，告警留到下一次请求重试，一次性长文案不会被吞掉。

**文案语言**：Loops（模型面）按惯例**只用英文**——否决理由固定为英文，不随界面语言切换；中英双语只出现在设置面板上。

- 原生 soft / hard：见 `messages.js` 的 `softBlock` / `hardBlock`（Blocked: … 句式）。
- PTC soft 告警（`[Warning] [exploration-guard] …`，单独注入的一条内容，不是错误、也不在工具输出里）。文案只讲三件事：**计数口径**（距上一完成项第几步）、**硬阈值后果**（到 `hardSteps` 熔断、`run_code` 禁用）、**三条重置路径**（新的完成项内容签名 / goal 到终态 / 停止当前 loops），末尾补一句 `Act on this now to avoid tools being banned.`。不写理由、不写自省、不给"应当如何规划"的说教——那些属于提示词，不属于每次越线都要重付的注入内容。
- **每会话首次越线是长文案**（四行），之后同一会话再越线只有一行：`[Warning] [exploration-guard] N step(s) since the last completed todo. Update the todo list. Act on this now to avoid tools being banned.`。两条都在首行加 `[Warning]` 标记、都以同一句后果收尾（工具被封禁），差别只在正文详略——短提醒若只讲动作、不讲后果，模型在首次长文案之后会把它当噪声略过。**短提醒只在越线节点出现一次，不按步刷屏**：同节点内不重复（真进展或 idle 清零后节点移位才重新武装）。
- PTC hard：`[exploration-guard] The hard limit (N step(s)) is reached. run_code is disabled: stop the loop and report to the Owner in a short message. The count resets on the next round and tool calls resume.`

**被 hard 拦住后怎么自救**：唯一出路是**出现新的完成项**（`todo_write` 中 `status=completed` 条目的**内容签名**此前没出现过）或 `update_goal` 走到终态；把同一张表原样重写不算。**v0.5.2 起按身份集判定**：只比 `completed` 计数会被「重写清单时删掉旧完成项」骗死（计数不变，永远解不开）。若一步里同时发 `todo_write`（推进）和后续调用，后者看到的是同一 step 内的 `since = 0`，会被放行——这是有意留的"记完就干"通道。

## 例外（不算无进展）

- **等 Owner**：agent 进入 `idle` 时计数清零（`resetOnIdle`，默认开）。
- **进度工具本身**：永远放行，否则模型被拦住后无法自救。
- **无任务清单**：默认按无进展计时（`noTaskMode: 'count'`）；设 `'skip'` 则只对建过任务表的会话计时。

## 读取整形与 grep 摘要已迁出

`.md` 标题大纲、编辑后验窗、grep 命中索引原先也在本插件里，与熔断共用一个开关。
三者与「任务进展」无关，管的是读取成本，现在归 `dsh-file-ops` 的整形层；本插件
不再挂 `tools/post-execute`，也不再持有 `outlineMd` / `verifyRegion` / `outlineMinLines` /
`verifyRegionLines` / `grepSummary` / `grepSummaryAfter` / `grepPerFile` / `editAnchorTtlMs`
八个配置键。规则、配置键与夹具见 `dsh-file-ops` 的 README。

为什么搬：同一份 read 结果原先有两个改写者（本插件管 `.md`，`godot-creator` 管 `.gd`），
谁先跑决定模型看到什么；现在只有一个宿主，判定顺序不再依赖插件装配次序。
## 设置界面

设置 → **探索熔断**（`settings.section`，order 640）里有启用、软阈值、硬阈值、"无任务清单时"口径、等待 Owner 时清零五组开关/数值。保存即写入 `$DSH_HOME/exploration-guard/config.json` 并**立即生效**。

- 面板后端：`GET/POST /exploration-guard/api/config`（宿主 `webServer.register`）。
- 优先级：**文件值覆盖 patch 里的初始 config**；patch 只作出厂默认。
- 数值校验：step 阈值取 1–500 的整数；`hardSteps` 低于 `softSteps` 时自动抬到 `softSteps`。

## 存储与隐私

- **文件内容**：`$DSH_HOME/exploration-guard/config.json`，`JSON.stringify(values, null, 2)` 后以 **UTF-8（无 BOM）** 写出；纯 ASCII、两空格缩进，实测 40 字节。只写**改过的键**（sparse），不含路径、时间戳、会话 id、用户名。
- **面板显示**：只显示符号路径 `$DSH_HOME/exploration-guard/config.json`，**不显示 `C:\Users\...`**。
- **API**：`file` 字段是符号路径；宿主异常只回 `{ok:false,error:'settings request failed'}`，异常正文（可能含绝对路径）只写宿主日志。
- **回归**：夹具断言响应既不含测试 home 目录，也不含 `Users`。

## 配置（patch 兜底）

profile 的 `cordis.patch.yml` 按 id 覆盖（整行 config 整体替换，要保留的键需列全）：

```yaml
- id: exploration-guard
  name: dsh-exploration-guard
  config:
    enabled: true
    softSteps: 15
    hardSteps: 25
    noTaskMode: count
    resetOnIdle: true
```

`enabled: false` 即整机关闭（等效于回到未安装状态）。

## 安装 / 回滚

```
dsh plugin --profile desktop add @dinwlooc/dsh-exploration-guard      # 从 npm
dsh plugin --profile desktop add link:/abs/path/to/dsh-exploration-guard   # 从本地源码
dsh plugin --profile desktop remove @dinwlooc/dsh-exploration-guard
```

## 回归

```
node dsh-plugins/dsh-exploration-guard/test/run.mjs   # 15 条熔断夹具
```

覆盖（v0.5.4：14 条熔断夹具；v0.7.0 起软告警断言改为「独立注入」）：会话首次软告警是长文案且只注入一次（坐标缺失不写、下一次请求重试）、PTC 软档不打断且 `run_code` 结果一字不动 + 告警以 `developer/message` 带 turn/step 到达、PTC 硬档锁 `run_code` 且文案独立、完成项身份判定（删旧项后新增仍算进展）、原样重写不算、阈值以下放行、soft 档否决与非进度工具豁免、首次建表算进展、完成数增量判定（原样重写不算）、hard 档文案与 `allowAlways`、idle 清零、`noTaskMode: skip`、开关关闭 / 无 agent / 跨 agent 隔离、设置 API 往返与非法值拒绝。读取整形与 grep 摘要的夹具已随功能迁至 `dsh-file-ops`。

跑夹具要用带 `node` 的运行时；本机 PATH 里没有 node，用 DSH 自带的：`C:\Users\<user>\AppData\Local\Programs\DeepSeek Harness\resources\runtime\primary-runtime\dependencies\node\bin\node.exe`。

## 边界

- 只认**任务节点**（todo / goal）为进展；写文件、读文件、跑测试都不算——这符合 Owner 的口径"没有推进任务节点即无进展"。
- 不判断探索是否"有价值"：它只度量"有没有落到任务上"。
- 不结束回合、不取消 agent、不写会话事件。
### 文案契约

受限时模型最容易犯的错是"重写同一张清单然后继续"，所以文案必须同时回答两件事：

| 必须说 | 内容 |
|---|---|
| 什么**无用** | 重写同一张 todo 清单（`completed` 不增加就不算进展）、继续读/写/跑 shell |
| 什么**有用** | 把**真正做完**的事标 completed、`update_goal` blocked、问 Owner |
| 什么**禁止** | 为了让拦截放过而假标完成——文案明写 `never mark work complete just to unblock` |
| 现状锚点 | 带上 `completed=N` 与 `step(s)` 计数，模型才知道差多少 |

现行两条（英文，Loops 侧唯一语言）：

```
soft: Blocked: {steps} step(s) since the last completed todo (soft={soft}, completed={done}). Rewriting the list does not count. Honest ways out: mark a genuinely finished item completed, update_goal blocked, or ask the Owner. Other tools are refused.
hard: Blocked: {steps} step(s) (hard={hard}, completed={done}). Only honest progress passes: mark a genuinely finished item completed, update_goal blocked, or ask the Owner — never mark work complete just to unblock. Everything else is refused.
```

实机验证（把 soft 临时降到 1）：soft 档返回上面第一条、hard 档返回第二条，两条都自带"该做什么"，恢复阈值后 `{"softSteps":15,"hardSteps":25}`。