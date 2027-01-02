# @dinwlooc/dsh-budget-officer

[![npm](https://img.shields.io/npm/v/@dinwlooc/dsh-budget-officer.svg)](https://www.npmjs.com/package/@dinwlooc/dsh-budget-officer)
[![license](https://img.shields.io/npm/l/@dinwlooc/dsh-budget-officer.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

[English](README.md) | **简体中文**

## 面向用户

### 定位

DeepSeek Harness 的预算监测官：只读聚合套餐额度、费用、会话预算账本与资金核销，提供联动矩阵、建议安装与控制方案切换。不直接抓取 provider 套餐接口，不保存凭据，不重复 dsh-cost-meter 计费口径，也不做第二个阻断器。

### 开箱即用

- 预算官界面开箱提供只读总览：聚合联动适配器的套餐额度、费用、会话预算账本与资金核销，展示联动矩阵、建议安装、建议性控制方案切换与异常卡片；模型工具 `budget_officer_status`、`budget_officer_convert`、`budget_officer_config` 与 `budget_officer_patch` 暴露同一视图、配置与本地补丁通道。
- 无需额外配置即可在联动插件存在时读取，并在插件或其 CLI 缺失时安全降级；不保存凭据、不抓取 provider 套餐接口、不重复 cost-meter 计费口径，也不阻断请求。
- **未验证功能提示：** 本面板内的会话预算拨款功能尚未验证，请暂时不要使用会话行拨款表单或 `POST /budget-officer/api/grant`；其余只读聚合与配置功能不受影响。

### 与其他插件的相互作用

- 联动 `dsh-cost-meter`（本地账本与 `costMeter.getState()`）、`@dinwlooc/dsh-budget-watch`（按工作区活跃会话过滤的每会话账本；拨款优先经 `budgetWatch.grant` 服务，缺失时回退 loopback HTTP 并报告降级）；`dsh-os-quota` 0.2.6 实地检验不兼容，已从联动矩阵移除；前端还同源读取 `/api/antigravity-native/quota`。
- 除显式兼容动作与 budget-watch 拨款外，对联动插件只读；同时发布 `officerPlatform` 服务与 `GET /budget-officer/api/read-model` 供其他插件使用。建议安装只作提示、不自动安装；在适配器报告可运行时写入契约前，控制方案切换只作建议记录。

### 分析技能

- 随插件分发 `skills/budget-analysis/SKILL.md`，加载时兜底复制到 `$DSH_HOME/skills/budget-analysis/SKILL.md`；工具发现面是否与该 skill 绑定由部署配置决定。

### 自定义行为

- 使用 `budget_officer_config`（`list`/`get`/`set`）或 `GET/POST /budget-officer/api/config` 修改币种、汇率、刷新间隔、换算策略、加权 token 定价、观察名单、定价目录拉取与资金核销套餐；配置持久化在 `$DSH_HOME/budget-officer/config.json`。
- **未验证——请暂时不要使用：** 单会话拨款使用会话行表单或 `POST /budget-officer/api/grant`，支持 `1M`、`100 CNY` 等单位；资金套餐支持别名、按日月历刷新日、折扣因子与连续分段；控制方案经 `/budget-officer/api/scheme/preview` 与 `/apply` 预览/记录。可选探测标定（`POST /budget-officer/api/probe` 或界面按钮）仅在本机存在已登录受支持 CLI 时可用，不完整结果被拒绝；所有 POST 路由校验同源。

## 面向开发者

### 功能与行为

- 联动适配器：`dsh-cost-meter` 读取本地账本与 `costMeter.getState()`（余额、套餐额度窗口、网关额度与定价交叉核验）；`@dinwlooc/dsh-budget-watch` 读取按工作区活跃会话过滤后的每会话预算账本；`dsh-budget-guard-plugin` 只读快照 v2。`dsh-os-quota` 因实测不兼容不列入矩阵。前端同源读取 `/api/antigravity-native/quota`，未安装或 404 时静默降级；stale 缓存不参与额度提示也不抑制异常。
- 会话预算拨款：会话预算控制现状中每个会话展开项内提供拨款表单；额度输入支持普通数字与 `1M`、`500k`、`100 CNY`、`50 USD`、`1M weightedTokens` 等带单位写法，输入中的单位优先于单位选择。拨款经兼容层检查 budget-watch 安装与兼容性后通过预算官 `/budget-officer/api/grant` 转发到 budget-watch。
- 控制方案：内置 `soft-budget-watch`（weightedTokens，仅告警）与 `hard-budget-guard`（CNY，会话级硬熔断预览），状态写入 `$DSH_HOME/budget-officer/schemes.json`；在适配器报告可运行时写入契约前只作建议性记录。
- 用量与费用：读取 cost-meter 按日数据与模型交叉核验；对 antigravity 会话优先从 `session_projcache` 的 `antigravityNativeTurnUsage` 按模型聚合真实 token（无明细时回退 `antigravityNativeUsage.totals` 并按账本日权重跨日分配，缺失/损坏/空投影显式降级），同步修正 `daily.models/tokens/cost`、`topModels` 与核销事件。按日计费 DNA 柱按当日模型费用分段，同族模型共享色相与饱和度、仅按明度阶梯区分；图例按模型母体分组排列；DNA 柱段最小高度按柱高收敛以免矮柱裁切末尾模型。点击 DNA 图例中的真实模型（含“其他”“未知模型”）项可切换其显隐，按可见段重算柱高、纵轴上限与悬停摘要，切换视图/口径时保留隐藏状态（“假设自用”“已按期核销”虚拟项仅作展示）。
- 资金核销：可选套餐卡牌编辑名称、实购价、币种、起止日期、周期天数、刷新天数、月历刷新日（`refreshAnchorDay`）、轮替时刻、共用标记、按窗口覆写占比、可选单段 `discountFactor`（`0 < f <= 1`）或分段 `segments`（`[{startAt,endAt,discountFactor,windowQuotaCny?}]`，须含 ISO8601 显式时区偏移、半开区间 `[startAt,endAt)` 且首尾相接连续，可选正数 `windowQuotaCny` 表示段完整月额度面值，与单段 `discountFactor` 互斥）、供应商/模型前缀与备注。可选 `refreshAnchorDay`（整数 `1..31`，本地月历）按每月该日 `00:00` 重置窗口、前一日结束（如 `15` 表示每月 15 日重置、14 日结束），首窗边界为 `startAt` 次月锚点日；缺省关闭并回退固定 `refreshDays`。供应商匹配支持顶层 `providerAliases` 精确映射（`Record<string,string>`，默认 `{}`，如 `{"legacy-provider":"canonical-provider"}`），禁止隐式供应商改名。命中显式折扣因子时按一步折扣公式核销（`核销额 = panelCost × discountFactor`），`usedPctSource` 为 `discount-rate`。可选 `modelDiscountFactors` 为模型前缀到 `(0, 1]` 折扣因子的对象；最长前缀命中时覆盖该事件生效的 `discountFactor` 或分段因子，未命中模型沿用默认因子，且须同时提供默认 `discountFactor` 或非空 `segments`。可选 `modelMultipliers` 为模型前缀到正数额度消耗倍率的映射：命中模型的生效折扣因子 = 默认或分段折扣因子 × 倍率，绝对 `modelDiscountFactors` 优先；已知相对消耗（如 Carbon 约 3 倍）时只需配置倍率并标定一次默认模型。可选 `probeModels` 为模型前缀（或 `*`）到供应商 CLI 模型 id 的映射，用于逐模型标定；套餐卡片编辑器以结构化行编辑模型折扣、标定模型、按窗口占比与分段折扣，无需手写 JSON。配置 `segments[].windowQuotaCny` 时，窗口现金基数按 `A_w = Σ（份额面值 × 折扣因子）` 计算（无面值时回退原分摊公式），且单日到期尾窗不发新额度。`windowUsedPct` 对 `discount-rate` 套餐同样生效：给定显式 `p = windowUsedPct[wStart] / 100` 时，`self_w = A_w × p`（按 `rawSelf` 比例分摊）、`scheduled = A_w × (1 - p)`。套餐汇总 `cashVarianceCny` 与顶层 `totalCashVarianceCny` 披露实付 `price` 与窗口额度折算基数之差（仅作汇总披露，非错误）。核销来源优先级为：`discount-rate` > `windowUsedPct` > `quota-pricing` > `quota-calibration` > `uncalibrated`。未配置显式折扣因子时，每窗口分摊额 = priceCny × span / cycleDays；轮替时刻按本机时区解释，轮替时刻及之后的用量归入下一窗口，当日轮替后用量仍进入当前窗口并在其日历日渲染。已标定（按窗口覆写、探测写入的 quotaTotal/quotaValueCny 或挂牌定价额度比例）时按占比实时缩放命中模型费用；挂牌定价来自抓取并缓存的 models.dev 目录（失败或空表保留旧缓存并上报错误），仅当窗口内带 token 的事件全部能匹配挂牌价时启用 `quota-pricing`，否则回退到面板等效占比；窗口闭合后，剩余分摊额按 `[wStart..wEnd]` 全部自然日（含零调用日）直线均分记为已按期核销块且总额守恒（开放窗口不产生虚核销块）；每条 `scheduledBlocks` 附带窗口溯源元数据（`windowStart`、`windowEnd`、`windowSpan`、`windowScheduledCny`），`windowSpan > 1` 时在 DNA 段悬停提示中展示。该均分默认启用无额外开关，点击“隐藏核销块”会隐藏全部均分的已按期核销段与假设自用块。折扣率 = (原价 - 折后价) / 原价。尚未标定时只有当前周期窗口参与假设核销：把该周期已消耗的额度视为全由你所用，按“周期分摊额 × 已消耗比例”算出假设自用金额，并按命中模型面板费用比例分摊到当前周期各日显示为假设自用块（不计入已核销实额与折扣率）；已结束窗口只记整窗已按期核销块。隐藏核销块会同时隐藏假设自用块与已按期块，只保留真实自用。旧配置不会自动改写，新字段默认关闭/缺省，删除新字段即回退到原有行为。
- 联动矩阵与建议安装：矩阵展示联动适配器的本地化角色、能力、安装状态（运行中 / 已安装未启用 / 未安装）与兼容徽章。`dsh-budget-guard-plugin` 已收敛为只读兼容适配器（校验 0.5.x 版本契约、读取快照 v2 汇总 cost/shadowCost），不再作为独立建议重复出现；建议安装按 `watchedPlugins` 过滤，默认推荐 `dsh-context`：它由 cost-meter 联动，可按上下文组成提供更精细的用量与费用信息，预算官本身不直接联动它。
- 联动成熟度与来源：所有适配器描述符经共享 kit 归一化，携带 `maturity`（默认 `stable`）、`origin`（默认 `builtin`）与可选 `maturityNote`，并进入读模型与联动展示数据；前端按这些字段渲染本地化的“实验性联动”与“本地补丁”徽标，不按插件名写死。
- 插件更新日志：随包提供 `changelog.json`（`dsh-officer-kit/changelog@1`），作为 `officer.changelog` 读模型 section 与 `GET /budget-officer/api/changelog`（返回 `{ ok: true, section }`）对外暴露，面板中以可折叠的插件更新日志卡片展示；文件缺失或非法时降级产出 `DiagnosticIssue` 并并入顶层 issues，不阻塞 overview。
- 补丁通道：接入声明式本地补丁（`dsh-officer-kit/patch@1`），配置键 `patchesEnabled` 默认开启；补丁保存于 `$DSH_HOME/budget-officer/patches/`，默认禁用且启用需匹配 sha256；模型工具 `budget_officer_patch`、动作 `patch-enable`/`patch-disable`/`patch-rollback`、读模型 `officer.patches` 段与面板本地补丁卡片均已接入；启用补丁以 `origin:'patch'`、`maturity:'experimental'` 并入适配器列表，坏补丁隔离并产出 `DiagnosticIssue`。
- CLI 兼容动作：从 `costMeter.getState()` 推导未安装/未配置 CLI 状态，并通过 `/budget-officer/api/action` 下发兼容层配置指令。
- 控制器分层与重叠提示：读模型新增 `budget.controllers`（`dsh-budget-officer/budget.controllers@1`）。`dsh-budget-guard-plugin` 为会话级硬上限（hard-cap，shadowCost 保护），`@dinwlooc/dsh-budget-watch` 看门狗为告警/透传/反向联动（advisory+pass-through+reverse-link），二者同时启用时输出 `overlap=true` 与 `singleMaster` 建议但不再作为问题；`dsh-os-quota` 0.2.6 实测工具输出含 Infinity 被宿主判 not lossless JSON，已从联动矩阵与方案列表移除。
- **预算同步**：`budget-watch` 的 grant 条目带 `origin`（`auto` / `manual-ui` / `manual-tool` / `officer-sync`）与 `syncId`。预算官在授予后、后台巡检与 `POST /budget-officer/api/sync` 节点识别手动拨款，换算后经适配层同步给另一控制器（guard 走 `/budget` 命令通道或 loopback `workbench/action`），并写入 `budget.sync` 读模型段；自动拨款只按当前主控方案生效；短期竞争按 `syncConflictPriority` 裁决；同步按金额口径（加权 token 视为金额等价单位，经 `weightedPriceCnyPerMillion` 换算为 CNY 只写 guard 金额线并将纯 token 维清零，guard 纯 token 预算不反算回看门狗）；单跳传播防回环；旧版写入的纯 token 上限会自动修复为金额线并保留解锁态，已补配定价且仍有历史未知模型影子时经 guard `/budget reset-snapshot` 重算；guard 已 `unlock` 时跳过不重新加锁。
- **模型定价补配**：当 `dsh-budget-guard` 报告未知模型（未抓取到价格）时，预算官用自身定价目录（models.dev 缓存）按 `guardPriceAssistProviderHints` 解析 provider，换算为 CNY/1M 的 `input_miss`/`input_hit`/`output`（peak 与 offpeak 同价，与预算官估算口径一致），经适配层调用 guard 官方 `POST /dsh-budget/prices/save` 写入其 `local-prices.json` 并热生效；已配置模型记入补配台账不重复写，匹配置信不足（多 provider 不同价）时只产出诊断不写。；宿主准入拒绝回环 HTTP 时回退为原子合并写入 guard 官方 `local-prices.json`（保留既有条目，下次 guard 载入生效）
- 异常工况：预算超额、阈值越线与套餐错误以可折叠卡片展示本地化消息。
- 页脚：鸣谢 `dsh-context` 的侧边栏/主面板样式与布局参考。
- 配置读写：`budget_officer_config` 支持 `list/get/set`，持久化写入 `$DSH_HOME/budget-officer/config.json`。
- 集成平台与数据通道：基础设施内联 `shared/officer-kit`；提供 `officerPlatform` 只读服务与 `GET /budget-officer/api/read-model`，暴露 `budget.sessions/usage/pricing/funding/adapters/issues` 版本化 section；模型工具与 overview 携带 user/developer/llm 三方 `issues`；拨款优先经 `budgetWatch.grant` 服务，缺失时才回退 loopback HTTP 并报告降级。

### 接口与配置

**模型面工具**

| 工具 | 参数 | 返回 |
|---|---|---|
| `budget_officer_status` | 无 | 完整总览快照 |
| `budget_officer_convert` | `amount`、`unit`，可选 `schemeId` | 目标原生单位与显示值换算结果 |
| `budget_officer_config` | `action`: `list` / `get` / `set`；`key`、`value` | 配置键列表或更新结果 |

**HTTP 路由**

| 路由 | 方法 | 说明 |
|---|---|---|
| `/budget-officer/api/overview` | GET | 总览快照 |
| `/budget-officer/api/scheme/preview` | POST | 预览统一输入按方案换算 |
| `/budget-officer/api/scheme/apply` | POST | 记录当前方案 |
| `/budget-officer/api/action` | POST | 下发兼容层动作 |
| `/budget-officer/api/probe` | POST | 对资金核销套餐发起一次手动探测标定 |
| `/budget-officer/api/config` | GET/POST | 读取或写入配置 |
| `/budget-officer/api/grant` | POST | 经兼容层检查后向 budget-watch 转发会话预算拨款 |
| `/budget-officer/api/sync` | POST | 手动触发一次跨控制器预算同步巡检 |
| `/budget-officer/api/price-assist` | POST | 手动触发一次强控制插件未知模型定价补配巡检 |

**配置键（默认值）**

| 键 | 默认值 | 说明 |
|---|---|---|
| `enabled` | `true` | 插件总开关 |
| `displayCurrency` | `CNY` | 显示币种（`CNY` 或 `USD`） |
| `cnyPerUsd` | `7.2` | 美元兑人民币汇率 |
| `refreshIntervalSec` | `60` | 刷新间隔 |
| `conversionPolicy` | `estimate` | 换算策略（`estimate` 或 `conservative`） |
| `weightedPriceCnyPerMillion` | `2` | 每 1M 加权 token 的人民币价格 |
| `weightedRatios` | `{hit:0, miss:1, out:2, write:1}` | 加权 token 折算比例 |
| `watchedPlugins` | `[dsh-cost-meter, @dinwlooc/dsh-budget-watch, dsh-context]` | 建议安装与探测观察名单 |
| `enableModelsDev` | `true` | 是否允许拉取 models.dev 定价目录 |
| `pricingCacheTtlMs` | `86400000` | 挂牌定价缓存有效期（毫秒） |
| `pricingFetchTimeoutMs` | `15000` | 挂牌定价拉取超时（毫秒） |
| `crossCheckDeltaPct` | `50` | 账本与挂牌估算交叉核验的偏差阈值（百分比） |
| `providerAliases` | `{}` | 旧 provider 到规范 provider 的精确映射（`Record<string,string>`，如 `{"legacy-provider":"canonical-provider"}`）；禁止隐式供应商改名 |
| `fundingPlans` | `[]` | 资金核销套餐卡牌；可选 `refreshAnchorDay`（整数 `1..31`，本地月历刷新日，默认关闭）、`discountFactor`（`0 < f <= 1`）或连续半开区间 `segments`（`[{startAt,endAt,discountFactor,windowQuotaCny?}]`，与 `discountFactor` 互斥，默认关闭）、可选 `modelDiscountFactors`（模型前缀到 `(0, 1]` 折扣因子，须配默认 `discountFactor` 或 `segments`）、可选 `modelMultipliers`（模型前缀到相对默认因子的正数倍率）、可选 `probeModels`（模型前缀或 `*` 到 CLI 模型 id） |
| `probe` | `{ timeoutMs: 60000, refreshWaitMs: 1500, noiseFloor: 1e-9, bucketToleranceDays: 1, costConfirmRatio: 2, calibrationRatioLimit: 5, dailyLimit: 10, historyLimit: 20, maxOutputTokens: 16, minimalPrompt: "Reply with OK only. Do not use any tools.", antigravityCli: "agy", antigravityModel: "gemini-4-neon-low", qianwenCli: "qianwen" }` | 探测标定的超时、刷新等待、噪声阈值、桶容差、成本确认比例、每日上限、历史条数、最小输出、固定提示词与第三方 CLI 名称 |
| `patchesEnabled` | `true` | 启用声明式本地补丁通道；单补丁仍需匹配 sha256 显式启用 |
| `syncEnabled` | `true` | 启用手动拨款跨控制器同步（预算官推送并更新平台） |
| `syncIntervalSec` | `10` | 后台同步巡检间隔（5..3600 秒） |
| `syncConflictWindowMs` | `20000` | 手动拨款短期竞争判定窗口（毫秒） |
| `syncConflictPriority` | `auto` | 竞争优先控制器：`auto` 取当前方案，或 `budget-watch` / `dsh-budget-guard` |
| `syncToBudgetWatch` | `true` | 允许向 budget-watch 同步 |
| `syncToBudgetGuard` | `true` | 允许向 dsh-budget-guard 同步 |
| `syncLocalHost` | `''` | 后台同步写 guard 的回环地址（空则取最近入站请求端口） |
| `guardPriceAssist` | `true` | 允许用预算官定价表为强控制插件补配未知模型价格 |
| `guardPriceAssistIntervalSec` | `60` | 模型价格补配巡检间隔（10..3600 秒） |
| `guardPriceAssistMaxModels` | `20` | 单次巡检最多补配的模型数（1..100） |
| `guardPriceAssistProviderHints` | `{deepseek:deepseek, gemini:google, glm:zhipuai, qwen:alibaba}` | 未知模型前缀到 provider 提示的映射，用于匹配定价表 |

### 存储与边界

- 同步台账保存在 `$DSH_HOME/budget-officer/sync-ledger.json`；预算官只同步会话预算额度到联动控制器，不写 guard 快照文件、不改其配置。
- 模型价格补配台账保存在 `$DSH_HOME/budget-officer/price-assist.json`；预算官经 guard 官方 `POST /dsh-budget/prices/save` 写入其 local-prices.json（HTTP 不可用时回退原子合并写入该文件并保留既有条目），不写 guard 快照。
- 配置、当前方案、探测历史与挂牌定价缓存保存在 `$DSH_HOME/budget-officer/`；探测与账本数据归联动插件所有。旧配置不会自动改写；`providerAliases`、`refreshAnchorDay`、`discountFactor`、`modelDiscountFactors`、`modelMultipliers`、`probeModels`、`segments` 与 `windowQuotaCny` 默认关闭/缺省，删除新字段即回退到原有行为。
- 不持久化 provider 凭据；探测经本机已登录 CLI 及其环境变量鉴权；除显式兼容动作与 budget-watch 拨款路由外不写入联动插件。
- 所有 POST 路由校验 Origin 与 Host 同源；第三方程序缺失或失败时安全降级并保留其余功能。支持 Windows（cmd 包装器经命令解析并保留含空格参数）与 POSIX 平台；Linux/macOS 当前未实机验证。
- 建议安装仅作提示，不自动安装。
- 控制方案切换在目标适配器报告可运行时写入契约前仅作建议性记录。

- 探测标定：套餐卡牌区的“探测标定”按钮调用 `POST /budget-officer/api/probe`（payload `{ planName?, provider? }`），通过本机已登录 CLI 发送一次固定最小请求（无工具、最小输出、超时不会自动重试），比较前后额度桶剩余比例差（须同一 resetTime 且 Δused 大于噪声阈值），未配置逐模型标定时将窗口等值 CNY 写入 `quotaTotal=100`、`quotaValueCny=窗口等值/100`；配置 `probeModels`（或请求传 `models`）时逐模型探测并回写 `discountFactor = 窗口分摊额 / 窗口等值`（`*` 写默认 `discountFactor`，其余前缀写 `modelDiscountFactors`），并按套餐 refreshDays 匹配最接近的 5h/7d/30d 桶（无匹配桶拒绝）。同一时间只允许一次探测；CLI 缺失、超时、鉴权失败、Δ 过小、resetTime 变化、成本不可算、锁冲突、半填标定均会拒绝且不写入半套字段。探测历史保留最近 20 条（含失败），不存凭据与提示词原文；不直接抓取 provider HTTP 接口，第三方 CLI 缺失时安全降级不影响主流程。

### 安装与测试

```bash
dsh plugin --profile desktop add link:<本目录绝对路径>
dsh plugin --profile desktop add @dinwlooc/dsh-budget-officer@0.2.1
```

```bash
node dsh-budget-officer/test/run.mjs
# RESULT budget-officer test: pass=45 fail=0（底层 core + 兼容层 compat 分层运行）
```
