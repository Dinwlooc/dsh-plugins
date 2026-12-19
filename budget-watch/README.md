# @dinwlooc/dsh-budget-watch

[中文](#中文) · [English](#english)

## 中文

### 定位

DeepSeek Harness 的只提醒、不中断 token 预算看门狗：模型登记额度，插件按等效未命中 token 确定性记账，越过阈值时在下一请求前追加紧凑提醒，永不拦截请求或工具。输出是给模型的 token 钟，不是账单。

### 功能与行为

- **预算口径**：直计费与套餐模型都先折算成等效未命中 token：未命中为 1，缓存读、输出、缓存写按比例折算；直计费计入 `weighted`，套餐计入 `quota`，两者之和与 `granted` 比较。比例优先取 `config.prices`，否则取 models.dev 缓存，仍不可用时按 `fallbackRatios`（默认缓存读 0、输出 2、未命中/写 1）。`billed` 只作账单参照。
- **模型工具**：`budget_register({tokens, note?, to?, sessionId?})` 登记一笔额度；每笔从当前示数重计（无追加语义），显式登记会清掉自动发放轮次计数。`to: "subagents"` 为后续新建子代理预置一次性额度，`tokens: 0` 清除预置。`budget_status({sessionId?})` 只读返回会话预算时钟，默认作用于调用方会话，可显式查另一会话（如子代理账本）。
- **自动发放**：`autoRegister` 默认开；新会话第一次请求按 `autoRegisterTokens`（默认 100000）静默登记；超过额度后连续两轮（turn，不是 step）没有新的 `budget_register`，在下一轮开头再自动登记一次并注入说明。子代理的超量自动补发默认关闭（`autoRegisterSubagents: false`），可用配置打开；子代理首次登记默认取父会话当前剩余额度与 `autoRegisterTokens` 中的较大值（`subagentStartFromParent: true`），关闭该键则总按 `autoRegisterTokens`。
- **阈值提醒**：`thresholds` 默认 `[0.6, 1.0]`；每档每会话首次越线给完整文案（60% 建议压缩步数，100% 要求停止文件输出并收尾汇报），之后只报位置。子代理默认使用子代理专用文案，要求其向父模型申请拨款（`subagentWarnTarget: parent`）；设为 `owner` 时与主模型相同，由 Owner 拨款。提醒只在 `agent/request` 写入 `developer/message`（`noticeChannel: context`）或 `user/message`（`user`），不提供 `system`；发送失败不标记，下一步重试。
- **手动拨款**：`POST /api/budget-watch/grant {sessionId, tokens, note}` 复用重计逻辑并置顶注入标记；下一步注入一次 `New grant resets the meter: ...` 并提示不要再次调用 `budget_register`。会话尚未开始时只记入自动发放额度，由会话首个请求按该额度发放，不提前注入。
- **计量**：观察 `llm/stream` 的 provider usage chunk（仅带 `sessionId` 的调用）；按会话各一本账。子代理消耗会透传给父会话账本（可沿父链上溯），并按直属子会话记录占用；父会话调用 `budget_status({breakdown:true})` 时额外给出一行子代理合计占比与逐子代理占比，默认输出保持紧凑。区分 usage 的分离式与包含式语义（按 `totalTokens` 加法同一性容差 ±1），兼容 `cacheReadTokens`、`prompt_tokens_details.cached_tokens`、`cache_read_input_tokens` 等别名。

### 接口与配置

- 模型工具：`budget_register`、`budget_status`。
- `GET /api/budget-watch/panel`（可选 `?session=<id>`；多账本且无法识别会话时返回 `ambiguous-session`）。
- `GET/POST /api/budget-watch/config`（整对象补丁，未知键拒绝）。
- `POST /api/budget-watch/grant`（手动拨款）。
- 设置页「预算看门狗」区块（`settings.section`，id `dsh-budget-watch`，order 650）；会话头预算徽标（`conversation.session.header.actions`，id `dsh-budget-watch-panel`，order -6）轮询面板路由显示预算百分比与价表状态。

bundle 配置（`cordis.patch.yml` 的 `budget-watch` 行）：

| 键 | 默认 | 含义 |
|---|---|---|
| `enabled` | `true` | 总开关；关闭后不发提醒、不自动发放，工具与面板仍在 |
| `thresholds` | `[0.6, 1.0]` | 提醒阈值（占已发放额度比例） |
| `noticeChannel` | `context` | `context`=`developer/message`，`user`=`user/message`；非法值退回 `context` |
| `remindUnregistered` | `false` | 未登记预算且有用量时提醒一次 |
| `autoRegister` | `true` | 自动发放开关 |
| `autoRegisterTokens` | `100000` | 自动发放额度（raw token） |
| `autoRegisterSubagents` | `false` | 子代理超量后的自动补发；默认关 |
| `subagentStartFromParent` | `true` | 子代理首次发放取父会话剩余额度与自动发放额度的较大值；关则总按自动发放额度 |
| `subagentWarnTarget` | `parent` | 子代理越线文案指向：`parent` 让父模型拨款，`owner` 与主模型同文 |
| `homeDir` | `$DSH_HOME` | 账本与设置根目录 |
| `debugProbe` | `false` | 额外诊断输出 |
| `planModelHints` | `["glm"]` | 模型名含这些子串按套餐口径计 |
| `planProviderHints` | `["token-plan", "-plan", "coding-plan"]` | provider 名含这些子串按套餐口径计 |
| `prices` | 内置三档表 + `glm` 订阅项 | 分档单价/比例表（前缀首个命中；长前缀在前） |
| `defaultRates` | flash 三档价 | 未归因 token 的估价，绝不按 0 处理 |
| `fallbackRatios` | `{hit:0, miss:1, out:2, write:1}` | 无比例来源时的折算比例 |
| `timeFactors` | `{hit:1, miss:1, out:1}` | 时段因子（仅影响折算比例） |
| `ratesUrl` / `ratesRefreshHours` | `https://models.dev/api.json` / `24` | 折算比例来源与缓存时长 |

Web 设置字段（`$DSH_HOME/budget-watch/config.json`，覆盖 patch）：`enabled`、`autoRegister`、`autoRegisterTokens`、`autoRegisterSubagents`、`subagentStartFromParent`、`subagentWarnTarget`、`thresholds`、`noticeChannel`、`remindUnregistered`、`debugProbe`、`planModelHints`。

### 存储与边界

- 账本：`$DSH_HOME/budget-watch/<sessionId>.json`；同一会话兼容 `session-<uuid>` 与裸 `<uuid>` 两种文件名，优先已有文件，绝不分裂为第二本；文件内 `sessionId` 为准。
- 网络：仅按需向 `ratesUrl` 发 GET 拉取比例（默认 24 小时缓存于 `$DSH_HOME/budget-watch/rates/rates-cache.json`）；设 `DSH_BUDGET_WATCH_OFFLINE=1` 可完全禁网。
- 不解析自然语言 grant；压缩、标题生成等不带 `sessionId` 的内部调用不计；会话中途安装时安装前用量不计；重试可能让同一请求 usage 多次计入，方向偏高估；子代理仍保留自己的账本并透传给父账本，父会话查子代理自身账本可显式传 `sessionId`。
- 无 `session.id` 且未显式传入时，两个工具失败关闭，不写入共享 `unknown` 账本；`sessionId` 仅接受字母数字与 `. _ : -`。

### 安装与测试

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-budget-watch
dsh plugin --profile desktop add link:<插件目录绝对路径>   # 本地源码
```

```bash
node test/run.mjs          # RESULT budget-watch test: pass=113 fail=0
node test/rates.test.mjs   # RESULT rates.test: total=20 failed=0
```

主套件覆盖记账折算、阈值提醒与通道、自动发放轮次、手动拨款注入、子代理警告文案/冷启动额度/消耗透传与占比/自动补发开关、落盘与脏数据、面板芯片输出；rates 套件覆盖比例抓取、缓存、冲突多数票与离线。

## English

### Overview

A warn-only token budget watchdog for DeepSeek Harness: the model registers grants, the plugin accounts deterministically in miss-equivalent tokens, and appends a compact notice before the next request when a threshold is crossed. It never blocks requests or tools. Its output is a token clock for the model, not a bill.

### Features and behavior

- **Budget basis**: direct-billed and plan models are both folded into miss-equivalent tokens: miss weighs 1, cache read, output and cache write are scaled by ratio. Direct-billed contributes to `weighted`, plan models to `quota`; their sum is compared with `granted`. Ratios come from `config.prices` first, then the models.dev cache, then `fallbackRatios` (default cache read 0, output 2, miss/write 1). `billed` is a billing reference only.
- **Model tools**: `budget_register({tokens, note?, to?, sessionId?})` registers a grant; every grant re-baselines from the current reading (no top-up), and an explicit registration clears the auto-grant round counters. `to: "subagents"` pre-places a one-time grant for later child agents; `tokens: 0` clears it. `budget_status({sessionId?})` is read-only and returns the session token clock, defaulting to the calling session or explicitly inspecting another ledger such as a child agent's.
- **Auto grant**: `autoRegister` defaults on; the first request of a new session silently registers `autoRegisterTokens` (default 100000); after exceeding the budget, two consecutive turns (turns, not steps) without a new `budget_register` trigger another automatic registration at the start of the next turn with a short notice. Sub-agent dry-round top-up is off by default (`autoRegisterSubagents: false`) and can be re-enabled; a sub-agent's first grant defaults to the larger of the parent session's remaining budget and `autoRegisterTokens` (`subagentStartFromParent: true`), and falls back to `autoRegisterTokens` when that switch is off.
- **Threshold notices**: `thresholds` defaults to `[0.6, 1.0]`; the first crossing of each threshold per session gets full wording (60% suggests compressing steps, 100% asks to stop file output and report), later crossings report position only. Sub-agents default to wording that asks the parent agent for a grant (`subagentWarnTarget: parent`); set it to `owner` to use the main Owner-facing wording instead. Notices are written only on `agent/request` into `developer/message` (`noticeChannel: context`) or `user/message` (`user`); `system` is not supported. A failed write leaves the threshold unmarked so the next step retries.
- **Manual grants**: `POST /api/budget-watch/grant {sessionId, tokens, note}` reuses the re-baseline path and marks a pending top-up; the next step injects `New grant resets the meter: ...` once and says not to call `budget_register` again. When the session has not started, the grant is stored as the auto-grant amount for its first request and no early notice is injected.
- **Metering**: observes the provider usage chunk on `llm/stream` (only calls carrying `sessionId`) and keeps one ledger per session. Sub-agent spend is passed through to the parent ledger (up the parent chain) and attributed to the direct child session; a parent's `budget_status({breakdown:true})` adds one line with the sub-agent share of used budget and a per-child breakdown, while the default output stays compact. Detects split vs inclusive usage semantics by additivity of `totalTokens` (±1 tolerance) and accepts `cacheReadTokens`, `prompt_tokens_details.cached_tokens`, `cache_read_input_tokens` aliases.

### Interfaces and configuration

- Model tools: `budget_register`, `budget_status`.
- `GET /api/budget-watch/panel` (optional `?session=<id>`; multiple ledgers without an identifiable session return `ambiguous-session`).
- `GET/POST /api/budget-watch/config` (whole-object patch; unknown keys rejected).
- `POST /api/budget-watch/grant` (manual grant).
- Settings section `预算看门狗` (`settings.section`, id `dsh-budget-watch`, order 650); the session-header budget chip (`conversation.session.header.actions`, id `dsh-budget-watch-panel`, order -6) polls the panel route for the budget percentage and price-book status.

Bundle configuration (the `budget-watch` row in `cordis.patch.yml`):

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Master switch; off disables notices and auto grants, tools and panel remain |
| `thresholds` | `[0.6, 1.0]` | Notice thresholds (fraction of granted budget) |
| `noticeChannel` | `context` | `context`=`developer/message`, `user`=`user/message`; invalid values fall back to `context` |
| `remindUnregistered` | `false` | Remind once when no budget is registered but usage exists |
| `autoRegister` | `true` | Auto-grant switch |
| `autoRegisterTokens` | `100000` | Auto-grant amount (raw tokens) |
| `autoRegisterSubagents` | `false` | Auto top-up for sub-agents after overage; off by default |
| `subagentStartFromParent` | `true` | Sub-agent first grant uses max(parent remaining, auto-grant amount); off uses the configured amount only |
| `subagentWarnTarget` | `parent` | Sub-agent warning target: `parent` asks the parent agent to grant; `owner` keeps the main wording |
| `homeDir` | `$DSH_HOME` | Root for ledger and settings |
| `debugProbe` | `false` | Extra diagnostics |
| `planModelHints` | `["glm"]` | Model names containing these substrings use plan accounting |
| `planProviderHints` | `["token-plan", "-plan", "coding-plan"]` | Provider names containing these substrings use plan accounting |
| `prices` | built-in tier table plus `glm` subscription row | Price/ratio table (first matching prefix wins; longer prefixes first) |
| `defaultRates` | flash tier prices | Estimate for unattributed tokens, never zero |
| `fallbackRatios` | `{hit:0, miss:1, out:2, write:1}` | Ratios when no other ratio source exists |
| `timeFactors` | `{hit:1, miss:1, out:1}` | Time-of-day factors (affect ratios only) |
| `ratesUrl` / `ratesRefreshHours` | `https://models.dev/api.json` / `24` | Ratio source and cache TTL |

Web settings fields (`$DSH_HOME/budget-watch/config.json`, overriding the patch): `enabled`, `autoRegister`, `autoRegisterTokens`, `autoRegisterSubagents`, `subagentStartFromParent`, `subagentWarnTarget`, `thresholds`, `noticeChannel`, `remindUnregistered`, `debugProbe`, `planModelHints`.

### Storage and limits

- Ledger: `$DSH_HOME/budget-watch/<sessionId>.json`; one session resolves both `session-<uuid>` and bare `<uuid>` filenames, reusing an existing file and never splitting into a second ledger; the in-file `sessionId` is authoritative.
- Network: only an on-demand GET to `ratesUrl` for ratios (default 24 h cache at `$DSH_HOME/budget-watch/rates/rates-cache.json`); `DSH_BUDGET_WATCH_OFFLINE=1` disables all network access.
- No natural-language grant parsing; internal calls without `sessionId` (compaction, titles) are not counted; installing mid-session excludes earlier usage; retries may count usage more than once (overestimate direction); child agents keep their own ledgers and pass spend through to the parent ledger; the parent may still pass `sessionId` to inspect a child ledger directly.
- Without `session.id` and an explicit `sessionId`, both tools fail closed instead of writing a shared `unknown` ledger; `sessionId` accepts only letters, digits and `. _ : -`.

### Install and tests

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-budget-watch
dsh plugin --profile desktop add link:<absolute path to plugin>   # local source
```

```bash
node test/run.mjs          # RESULT budget-watch test: pass=113 fail=0
node test/rates.test.mjs   # RESULT rates.test: total=20 failed=0
```

The main suite covers accounting ratios, threshold notices and channels, auto-grant turns, manual-grant notice, sub-agent warning wording/cold-start grant/pass-through and share/auto top-up switch, persistence and bad data, and panel chip output; the rates suite covers fetching, caching, majority-vote conflicts and offline mode.
