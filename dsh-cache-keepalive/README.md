# @dinwlooc/dsh-cache-keepalive

[中文](#中文) · [English](#english)

## 中文

### 定位

DeepSeek Harness 的前缀缓存保活与过期预警插件：在长空档里按可配置阈值发送保活轮次，并在缓存临近绝对过期线时改发收尾预警。bundle patch 中 `enabled` 默认为 `false`，需显式开启后生效。

### 功能与行为

- **状态读数**：会话顶端显示保活读数（`conversation.session.header.actions`）：`空闲时长/阈值`、已发轮次、收尾与暂停状态；悬停显示模型、阈值来源、上下文占比与上次判定。
- **保活阈值解析**：顺序为环境变量 `DSH_SESSION_WARMTH_MODEL_IDLE` → 设置项 `modelIdle` → 默认分档表（`gemini=3m`、`claude=5m`，按模型名小写子串匹配）→ 全局 `idleBeforeSmoke`（默认 `90m`）。模型名未知时不套分档表。
- **默认模式 `defaultMode`**：`warmth` 按期发保活请求，`cooldown` 到点发过期预警并要求收尾；只接管未被显式清单认领的模型（`modelIdle`/默认表/环境变量命中的走保活，`cooldownModels` 命中的走过期）。
- **过期窗口**：`cooldownModels` 默认 `deepseek=105m/120m`（文法 `模式=警告/危险`，单值按 1.15 倍推算危险线）；未列模型在 `defaultMode=cooldown` 时使用 `cooldownDefault`（`105m`）与 `cooldownDangerDefault`（`120m`）。只在 `[警告线, 危险线)` 控制区发收尾；越过危险线或已发过收尾即清零，等下一次缓存重入重开计时。
- **首块与重入**：默认按「供应商|模型」共享过期窗口（`cooldownShared=true`），以最早一次首块写入为起点，后加入会话不重置；首块由 `cacheRead >= blockTokens`（默认 1024）判定，跌破即重开窗口。单步命中率低于 `cooldownHitFloor`（默认 0.4）判为缓存重入，旧窗口作废并从该步重开；设为 0 关闭该判定。
- **自动重入静默**：清零后由插件自身轮次带回读数时开“自动重入”窗口，照常计时与渲染，但不再自动发收尾，防止操作员不在场时收尾循环；越过危险线一并清零。操作员再发请求且未显著重入时静默立即解除，控制区内随即补发收尾；插件自身消息不解除静默。
- **混合模式**：同一模型同时显式配置保活阈值（`modelIdle` 或环境变量）与过期清单时启用：每会话按最后请求推进保活循环，过期计数按「供应商|模型」共享；保活请求只有造成缓存重入才刷新过期计数；过期告警到达即停该会话保活，操作员再来请求后恢复；面板分别显示本地保活进度与共享过期尾注。
- **收尾与次数**：保活请求到来时若上下文占比越过 `closeoutRatio`（默认 0.3）则该轮改作收尾；连续 `maxSmokes`（默认 2）次保活无 Owner 回应转收尾；分档模型按覆盖时长自动折算次数，受 `maxSmokesCap`（默认 240）截断。
- **演练与观测**：`dryRun` 默认 `true`，只把“本该发”的轮次记入日志不真发；`readings` 默认开，按请求把供应商、模型与缓存命中量追加到 `$DSH_HOME/cache-keepalive/readings.jsonl`，只落盘与离线复算，不改判定。

### 接口与配置

无模型面工具。

- `GET/POST /api/cache-keepalive/config`：读取或整对象补丁写入设置字段（未知键 400），保存后立即生效并持久化到 `$DSH_HOME/cache-keepalive/config.json`。
- `GET /api/cache-keepalive/panel`：返回会话保活/过期读数（可选 `?session=<id>`；多会话无法确定时返回原因）。
- 设置页「会话保活」区块；时长输入支持 `90m`、`1h30m`、`2d` 等 `s/m/h/d` 混写，毫秒只接受 `500ms` 独立写法。

设置字段与默认值（`cordis.patch.yml` 可给初始值，文件值覆盖）：

| 键 | 默认 | 含义 |
|---|---|---|
| `enabled` | `false` | 总开关；关闭不发任何保活或收尾轮次 |
| `defaultMode` | `warmth` | 默认模式：`warmth` 或 `cooldown` |
| `idleBeforeSmoke` | `90m` | 全局空闲阈值（5s–2h） |
| `modelIdle` | 空 | 按模型分档保活阈值（如 `gemini=3m, claude=5m`）；留空用默认表 |
| `cooldownModels` | `deepseek=105m/120m` | 过期清单（`模式=警告[/危险]`）；留空禁用 |
| `cooldownDefault` / `cooldownDangerDefault` | `105m` / `120m` | 默认过期警告线与危险线 |
| `cooldownShared` | `true` | 按「供应商|模型」跨会话共享过期窗口 |
| `cooldownHitFloor` | `0.4` | 单步命中率重入判定线（0–0.95，0 关闭） |
| `closeoutRatio` | `0.3` | 上下文占比收尾控制线（0.05–0.9） |
| `maxSmokes` | `2` | 连续保活上限（转收尾） |
| `maxSmokesCap` | `240` | 分档模型折算次数上限 |
| `contextWindowTokens` | `200000` | 宿主未报告窗口时的上下文窗口兜底 |
| `closeoutDir` | 空 | 收尾短文目录；空则 `$DSH_HOME/cache-keepalive/closeout` |
| `dryRun` | `true` | 演练模式：只记日志不真发 |
| `readings` | `true` | 缓存读数落盘 |
| `blockTokens` | `1024` | 前缀缓存分块粒度（128–65536） |

### 存储与边界

- 只读取宿主请求与 usage 读数，不修改会话内容；保活/收尾轮次由宿主 followup 通道发出。
- 共享过期窗口只在进程内维护，重启后首个读数前回落到会话创建时间。

### 安装与测试

内部插件（`private: true`，不发布到 npm），以绝对路径 link 安装本地目录：

```bash
dsh plugin --profile desktop add link:<插件目录绝对路径>
```

```bash
node test/run.mjs   # RESULT cache-keepalive fixtures: pass=154 fail=0
```

覆盖时长解析、阈值分档与优先级、保活/过期/混合窗口、共享窗口与重入判定、自动重入静默、配置校验与面板读数。

## English

### Overview

Prefix-cache keep-alive and expiry-warning plugin for DeepSeek Harness: during long idle gaps it sends keep-alive rounds at configured thresholds and switches to a wrap-up warning near the absolute cache expiry line. `enabled` defaults to `false` in the bundle patch and must be switched on explicitly.

### Features and behavior

- **Status readout**: the session header (`conversation.session.header.actions`) shows `idle/threshold`, rounds sent, and wrap-up/pause state; hover shows model, threshold source, context ratio and last decision.
- **Keep-alive threshold resolution**: env `DSH_SESSION_WARMTH_MODEL_IDLE` → setting `modelIdle` → default table (`gemini=3m`, `claude=5m`, lowercase substring match) → global `idleBeforeSmoke` (default `90m`). An unknown model skips the tier table.
- **Default mode `defaultMode`**: `warmth` sends keep-alive rounds periodically, `cooldown` sends expiry warnings and asks for wrap-up; it only governs models not claimed by explicit lists (models matched by `modelIdle`/default table/env use keep-alive, models in `cooldownModels` use expiry).
- **Expiry windows**: `cooldownModels` defaults to `deepseek=105m/120m` (grammar `pattern=warn/danger`, a single value derives danger as 1.15×warn); models not listed use `cooldownDefault` (`105m`) and `cooldownDangerDefault` (`120m`) when `defaultMode=cooldown`. Wrap-up is sent only inside the `[warn, danger)` control zone; crossing danger or having sent wrap-up clears the window until the next cache re-entry.
- **First block and re-entry**: expiry windows are shared by `provider|model` by default (`cooldownShared=true`), starting at the earliest first-block write, so later sessions do not reset them; the first block exists when `cacheRead >= blockTokens` (default 1024), and dropping below restarts the window. A single-step hit ratio below `cooldownHitFloor` (default 0.4) counts as cache re-entry, invalidating the old window and restarting from that step; `0` disables it.
- **Auto re-entry silence**: after a reset, a read brought back by the plugin's own round opens an auto-re-entry window that still times and renders progress but no longer auto-sends wrap-up, preventing a wrap-up loop when the operator is away; crossing danger clears it too. A new operator request without a significant re-entry releases silence immediately and sends wrap-up inside the control zone if due; the plugin's own messages do not release silence.
- **Mixed mode**: enabled when one model has both an explicit keep-alive threshold (`modelIdle` or env) and an expiry-list entry: each session advances keep-alive on its last request while expiry counts are shared by `provider|model`; a keep-alive round refreshes expiry counts only if it causes cache re-entry; an expiry warning stops keep-alive for that session until a new operator request; the panel shows local keep-alive progress separately from the shared expiry footer.
- **Wrap-up and limits**: if the context ratio exceeds `closeoutRatio` (default 0.3) when a keep-alive round is due, that round becomes a wrap-up; after `maxSmokes` (default 2) consecutive keep-alive rounds without an Owner reply the plugin switches to wrap-up; tiered models scale the count by coverage time, capped by `maxSmokesCap` (default 240).
- **Dry run and observation**: `dryRun` defaults to `true` and only logs rounds that would be sent; `readings` defaults on and appends provider, model and cache-hit readings per request to `$DSH_HOME/cache-keepalive/readings.jsonl` for storage and offline replay only, without changing decisions.

### Interfaces and configuration

No model-facing tools.

- `GET/POST /api/cache-keepalive/config`: reads or patches settings fields as a whole-object write (unknown keys 400); takes effect immediately and persists to `$DSH_HOME/cache-keepalive/config.json`.
- `GET /api/cache-keepalive/panel`: returns session keep-alive/expiry readings (optional `?session=<id>`; ambiguous multi-session requests return a reason).
- Settings section `会话保活`; duration inputs accept `90m`, `1h30m`, `2d` (mixed `s/m/h/d`), and milliseconds only as standalone `500ms`.

Settings fields and defaults (`cordis.patch.yml` supplies initial values; saved values override):

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `false` | Master switch; off sends no keep-alive or wrap-up rounds |
| `defaultMode` | `warmth` | Default mode: `warmth` or `cooldown` |
| `idleBeforeSmoke` | `90m` | Global idle threshold (5s–2h) |
| `modelIdle` | empty | Per-model keep-alive tiers (e.g. `gemini=3m, claude=5m`); empty uses the default table |
| `cooldownModels` | `deepseek=105m/120m` | Expiry list (`pattern=warn[/danger]`); empty disables |
| `cooldownDefault` / `cooldownDangerDefault` | `105m` / `120m` | Default expiry warning/danger lines |
| `cooldownShared` | `true` | Share expiry windows across sessions by `provider|model` |
| `cooldownHitFloor` | `0.4` | Single-step hit-ratio re-entry floor (0–0.95, 0 disables) |
| `closeoutRatio` | `0.3` | Context-ratio wrap-up control line (0.05–0.9) |
| `maxSmokes` | `2` | Consecutive keep-alive limit before wrap-up |
| `maxSmokesCap` | `240` | Cap on scaled counts for tiered models |
| `contextWindowTokens` | `200000` | Fallback context window when the host does not report it |
| `closeoutDir` | empty | Wrap-up note directory; empty means `$DSH_HOME/cache-keepalive/closeout` |
| `dryRun` | `true` | Dry run: log only, send nothing |
| `readings` | `true` | Persist cache readings |
| `blockTokens` | `1024` | Cache block granularity (128–65536) |

### Storage and limits

- Read-only toward host requests and usage readings; it does not modify session content, and keep-alive/wrap-up rounds go through the host followup channel.
- Shared expiry windows live only in memory and fall back to session creation time until the first reading after a restart.

### Install and tests

Internal plugin (`private: true`, not published to npm); install the local directory by absolute-path link:

```bash
dsh plugin --profile desktop add link:<absolute path to plugin>
```

```bash
node test/run.mjs   # RESULT cache-keepalive fixtures: pass=154 fail=0
```

Covers duration parsing, threshold tiers and precedence, keep-alive/expiry/mixed windows, shared windows and re-entry, auto re-entry silence, config validation and panel readings.
