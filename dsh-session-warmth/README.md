# dsh-session-warmth

会话保温：在长空档里按可配置的控制线发保温轮次，临近收尾线时改出归档短文。

- 会话顶端显示保温读数（`conversation.session.header.actions`）：`沉默时长/阈值`、已发轮次、收尾与暂停状态；鼠标悬停给出模型、阈值来源、上下文占比与上一次判定。
- 保温阈值按会话当前模型分档：默认表命中 `gemini` 用 3m、`claude` 用 5m；其余模型回落全局「沉默多久发保温」。
- 阈值解析顺序：环境变量 `DSH_SESSION_WARMTH_MODEL_IDLE` → 设置项 `modelIdle` → 默认表 → 全局阈值；分档表文法为 `模式=时长`，模式按模型名子串匹配。
- 设置页「会话保温」区块：控制线与分档表即时生效并写入 `$DSH_HOME/session-warmth/config.json`。
- 时长输入支持 `90m`、`1h30m`、`2d` 这类 s/m/h/d 混写；毫秒只接受 `500ms` 独立写法。
- 缓存读数观测层（设置项 `readings`，默认开）：按请求把供应商、模型与缓存命中量追加到 `$DSH_HOME/session-warmth/readings.jsonl`，只落盘与离线复算，不改保温与冷却判定；块粒度由 `blockTokens` 给出（默认 1024，保守值、未实测）。
- 冷却保险默认按「供应商|模型」共享窗口起算（设置项 `cooldownShared`，默认开）：同键以最早一次首块写入为起点，后加入的分叉会话不重置窗口；首块由 `cacheRead >= blockTokens` 判存在，跌破即从该时刻重开窗口。窗口只在进程内，重启后首个读数前回落到会话创建时间。关闭该项即回到旧的按会话计时。
- 端点：`GET/POST /api/session-warmth/config`（整对象补丁，未知键 400）；`GET /api/session-warmth/panel`（顶端读数，`?session=<id>` 可选）。
