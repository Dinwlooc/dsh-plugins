# @dinwlooc/dsh-cache-keepalive

[![license](https://img.shields.io/github/license/Dinwlooc/dsh-plugins.svg)](../LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

[English](README.md) | **简体中文**

## 面向用户

### 定位

DeepSeek Harness 的前缀缓存保活与过期预警插件：在长空档里按可配置阈值发送保活轮次，并在缓存临近绝对过期线时改发收尾预警。bundle patch 中 `enabled` 默认为 `false`，需显式开启后生效。

### 开箱即用

- 插件默认关闭（`enabled: false`）且处于演练模式（`dryRun: true`）；开启并关闭演练后，会话顶端显示 `空闲时长/阈值`、已发轮次与收尾/暂停状态，按配置的空闲阈值发送保活轮次，并在缓存过期线附近发送收尾预警。
- 悬停读数显示模型、阈值来源、上下文占比与上次判定；插件对宿主请求只读，不修改会话内容。

### 与其他插件的相互作用

- 保活与收尾轮次通过宿主 followup 通道发出；若有其他插件也在空闲期发送 followup 消息，会话会出现叠加的唤醒轮次。
- 过期窗口默认按「供应商|模型」跨会话共享（`cooldownShared: true`），同一模型的多个会话共用一个过期倒计时。

### 自定义行为

- 打开设置页「会话保活」区块或调用 `GET/POST /api/cache-keepalive/config`，可修改总开关、默认模式、按模型保活分档、过期模型与警告/危险线、共享窗口、命中率重入线、收尾上下文占比、保活次数、演练与读数落盘；值持久化到 `$DSH_HOME/cache-keepalive/config.json`，立即生效并覆盖 bundle 默认值。
- 环境变量 `DSH_SESSION_WARMTH_MODEL_IDLE` 对按模型保活阈值优先；时长支持 `90m`、`1h30m`、`2d` 等 `s/m/h/d` 混写及独立毫秒写法 `500ms`。这些改动在插件已安装并启用后有效；保持 `dryRun: true` 时只记日志不真正发送。

## 面向开发者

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
- 宿主联动时，会话级丢失率取宿主 `tokenUsage` 投影的累计未命中与 `contextPressure` 的提示大小，压缩事件重设世代；宿主服务缺席或读数不完整时退回插件自累积读数。
- 共享过期窗口只在进程内维护，重启后首个读数前回落到会话创建时间。

### 安装与测试

内部插件（`private: true`，不发布到 npm），以绝对路径 link 安装本地目录：

```bash
dsh plugin --profile desktop add link:<插件目录绝对路径>
```

```bash
node test/run.mjs   # RESULT cache-keepalive fixtures: pass=161 fail=0
```

覆盖时长解析、阈值分档与优先级、保活/过期/混合窗口、共享窗口与重入判定、自动重入静默、配置校验与面板读数。
