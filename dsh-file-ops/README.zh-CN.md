# @dinwlooc/dsh-file-ops

[![npm](https://img.shields.io/npm/v/@dinwlooc/dsh-file-ops.svg)](https://www.npmjs.com/package/@dinwlooc/dsh-file-ops)
[![license](https://img.shields.io/npm/l/@dinwlooc/dsh-file-ops.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

[English](README.md) | **简体中文**

## 面向用户

### 定位

面向模型的结构化文本操作、读写整形与工具结果压缩插件：单文件与目录树的按行操作、块复制/移动、整词批量替换、对话文本落盘，以及同一 `tools/post-execute` 层上的 `.md`/`.gd` 读取整形、grep 摘要与超大结果压缩。文本始终按选择器或行号由宿主搬运，不要求模型重述原文。

### 开箱即用

- 默认配置下提供 9 个模型面工具（`replace_in_files`、`copy_block`、`move_block`、`replace_lines`、`insert_line`、`delete_lines`、`restore_tool_output`、`find_messages`、`copy_messages`）；写操作经宿主文件系统执行、返回 diff card，并在文件于读取后变更时拒绝覆盖。
- 大 `.md`/`.gd` 读取改写为大纲，grep 大量命中改为按文件索引，编辑后紧邻的读取返回编辑窗口，超大工具结果可逆压缩并带内容哈希 id 供 `restore_tool_output` 分页还原。整形遵循 never-worse：仅在更小时替换；显式 `offset`/`limit` 读取与通过 `skill` 工具加载的 `.md` 内容永不被转为大纲。

### 与其他插件的相互作用

- 读取整形与结果压缩运行在 `tools/post-execute` 上，也会整形或压缩其他工具与插件的结果（重复结果转为指针）；`read`、`restore_tool_output`、`skill`、PTC 嵌套值与日志副本不受压缩影响，`skill`（及祖先链含 `skill` 的读取）加载的 `.md` 内容同时豁免大纲整形、压缩与去重。
- 写操作参与宿主 `fs/observed` 与版本检查，行漂移守卫在每个 `run_code` 程序内生效。若同时有其他插件后处理工具结果，两层变换会叠加；冲突时可在设置区块按项关闭对应原子功能或调用 `POST /api/file-ops/compression`。

### 自定义行为

- 打开设置页「文件整形与压缩 / File Shaping & Compression」区块（支持中英文随宿主语言切换，未提供或延迟提供宿主 `locale` 服务时仍可挂载并按页面 `lang` / `navigator.language` 回退），可独立启停 8 项原子功能（`mdOutline`、`gdOutline`、`verifyRegion`、`grepSummary`、`compression`、`dedupe`、`intraDedupe`、`ordinalPrefix`）并查看每项作用、默认值、来源与生效方式；改动在后续工具调用时实时生效，并仅将显式修改的键原子合并写入 `$DSH_HOME/dsh-file-ops/config.json`（不遮蔽未改动配置，无需重载进程）。压缩计量面板默认折叠（折叠时不轮询），展开后刷新并轮询或清零计量。
- 通过 `GET/POST /api/file-ops/compression` 可读取当前生效开关、默认值与来源，或局部更新 `features`、向后兼容地设置 `enabled`（映射到 `compression`）或 `reset`；`cordis.patch.yml` 的 `file-ops` 行配置 `shaping.*` 与 `compression.*` 默认值，启动时再由 `$DSH_HOME/dsh-file-ops/config.json` 中已保存键覆盖，未知或类型不符的值回退默认且不抛错。
- 调用级开关控制单次行为：`replace_in_files` 传 `preview: true` 只报告命中不写盘；`restore_tool_output` 用 `offset`/`limit` 分页；`copy_messages` 用 `mode` 与 `provenance`；行号以 1 开始且首尾闭合，相对路径按会话工作区解析，同文件混用换行符会被拒绝。

## 面向开发者

### 功能与行为

**模型面工具（9 个）**：写操作经 `ctx.fs` 执行（沙箱、原子写、版本检查）并返回自身 diff card；修改前先经 `ctx.fs` 观察文件并发出 `fs/observed`，读后变更则拒绝覆盖。

| 工具 | 行为 |
|---|---|
| `replace_in_files` | 在指定目录中按后缀对每个文件做区分大小写的字面替换；`match` 可给一个或多个同目标拼写（最长优先）；边界仅按 ASCII 字母数字下划线判定，故中文拼写按子串命中的所有出现；空替换即删除；`preview: true` 只报告命中与上下文不写盘 |
| `copy_block` | 把源文件行区间复制到目标行（可同文件）；`position` 为 `after`/`before`，`mode` 为 `insert`/`overwrite` |
| `move_block` | 移动源行区间并删除源行；同文件目标会重算行号；删行无目标时用 `delete_lines` |
| `replace_lines` | 用给出行块替换 `start..end`，不必重述原文；行块比区间短则收缩，更长则溢出插入；`end = start - 1` 表示在 `start` 前纯插入；可取自 `text` 或另一文件的 `src`/`src_start`/`src_end` |
| `insert_line` | 在单一行号前纯插入，不删除；返回插入行数与下移行首前五字符；`line = last + 1` 追加 |
| `delete_lines` | 删除单文件 `start..end` 行，无需目标或临时文件；返回删除数、剩余数与占据 `start` 的新行前五字符 |
| `restore_tool_output` | 按被压缩结果尾部的内容哈希 id 分页还原完整原文；`offset`/`limit` 默认 8000 字符、上限 64000，返回 `totalChars`/`hasMore` |
| `find_messages` | 检索或读取当前对话：`needle` 列出命中行与 seq/行数，`seq` 展开消息，`from`+`back` 反向读取，`regex` 按正则，`limit` 限制条数 |
| `copy_messages` | 按 `find_messages` 得到的 `seq` 把对话消息逐字节写入文件；`mode` 为 `append`/`insert`/`overwrite`，`provenance: true` 加 `<!-- seq N role -->` 注释；需带 `seq` |

**行漂移守卫**：同一 `run_code` 程序内，对同一文件的每个改行操作必须从下往上执行（新调用的起始行必须高于此前已写入的最小行）；违反者抛 `line drift:` 并中止该程序，后续同程序 file-ops 调用同样被拒。`replace_lines`、`insert_line`、`delete_lines` 受守卫；`copy_block`、`move_block` 暂不受守卫。

**读写整形**（`tools/post-execute`，唯一宿主）：`never-worse` 原则，仅在结果更小时替换；显式 `offset`/`limit` 读取永不整形；通过技能加载工具（`skill`）或其子调触发的 `.md` 读取始终显式旁路大纲整形且不受开关影响；原生调用改写 content，PTC 嵌套调用改写 `value`。`verifyRegion` 编辑锚点按 `sessionId` 存入有界 LRU Map（无 `sessionId` 时回退 `WeakMap(agent)`）。四项原子功能均可独立运行期启停：

| 整形项（开关 id） | 行为 |
|---|---|
| Markdown 大纲（`mdOutline`） | 大 `.md`/`.mdx` 全文读改写为标题大纲 |
| GDScript 大纲（`gdOutline`） | 大 `.gd` 全文读改写为成员表，并带每个成员上方 `##` 文档注释（可关） |
| 编辑后验窗（`verifyRegion`） | 紧接编辑后的读取返回该次编辑窗口 |
| grep 摘要（`grepSummary`） | 大量命中时改为按文件索引，完整列表写入 spill 存储并给指针 |

**工具结果压缩与去重**（同一后处理层，四项原子功能 `compression`、`dedupe`、`intraDedupe`、`ordinalPrefix` 均可独立运行期启停）：

- 压缩管线（`compression`）先尝试无损（均匀 JSON 数组转 TOON 风格表），再结构化省略，随后按 `collapseBlanks` -> `collapseRepeats` -> `collapseTemplatedLines` -> `trimLongLines` -> 表格/行窗口处理纯文本行（`collapseTemplatedLines` 自动折叠连续非空同骨架模板长尾行，例如时间戳/UUID/十六进制/数值编号日志，保留头尾示例与槽位区间摘要，`ERROR` 行与超过 8192 字符超长行打断并原样保留）；候选须同时满足体积、绝对节省与 token 估计三关。关闭 `compression` 时，`dedupe` 与 `intraDedupe` 仍各自独立生效，且不会触发模板折叠。
- 可逆是前置条件：原文先写入 spill 存储，写入失败则原样放行；启用 `dedupe` 且启用 `ordinalPrefix` 时结果首行带序号 `⟦n⟧`（前若干条附元数据说明），压缩结果尾部带内容哈希 id 与还原方式，`restore_tool_output` 分页读回。
- 跨结果去重（`dedupe`）随 `ordinalPrefix` 切换两种策略：`ordinalPrefix=true` 时保持既有指针去重（`[same as ⟦k⟧ ...]`）与局部 span 去重，被压缩/去重的结果不进入引用集；`ordinalPrefix=false` 时采用**策略 C**（仅与直接相邻的上一条 pristine 工具输出比较全部正文，全同则替换为固定文本 `与前步输出全部正文一致`，不做局部 span 去重、不引用更早结果、不生成 `⟦n⟧` 指针、不形成引用链）；`dedupe` 关闭时不注入 `⟦n⟧` 序号且不缓存正文（零副作用），且运行时直接读取实时开关状态，即使初始 `dedupeEnabled=false` 也可通过热更新或持久化立即生效；`read`、`skill` 与 `restore_tool_output` 不压缩，已由 `file-ops` 整形的结果（`[file-ops grepSummary]`、`[file-ops outline]`、`[file-ops verifyRead]`）豁免二次压缩与二次 spill，`restore_tool_output`、`find_messages` 与 `skill` 不参与去重与序号标记；PTC 程序内部调用的值与日志副本不改写。
- 输出内去重（`intraDedupe`）对 `run_code` 最终输出另做处理：连续重复整块折叠为一行说明，连续重复单行折叠为一行加计数；改写前先把未去重原文写入 spill 存储。当 `compression=false` 且 `intraDedupe=true` 时，非 `run_code` 工具不进入压缩通道，也不计入 `attempts`/`skipped`。
- 统一正文/信封拆分（`splitEnvelope` 与可扩展模式表 `ENVELOPE_PATTERNS`）：所有去重路径（跨结果全量、策略 C 相邻全量、跨结果局部 span、输出内去重 `intraDedupe`）在判等前都会先把头部序数说明行（`⟦n⟧ ...`）与末尾宿主提示句（如 `File sandbox enforcement is partial on this host.` 及其前后分隔换行/空白）拆分为 `head`/`tail` 信封；信封不参与判等、不计入节省字节、不被去重改写，仅在正文上执行比较与替换并在交付时原样拼回（包括策略 C 的 `与前步输出全部正文一致` + 原尾部信封）；正文中间出现相同句子不会误拆。
- `run_code` 内 `SKILL` 文本保护：插件在 `tools/post-execute`（顶层 `skill`）与 `tools/ptc-dispatch-log`（PTC 嵌套 `skill` 分发）按会话有界缓存已加载的 `SKILL` 正文；处理 `run_code` 输出时识别已加载 `SKILL` 的完整出现或长前缀（至少 80 字符以避免短文本误判），把从开头到最后一个命中结束位置之间的内容作为受保护前缀逐字节保留，仅对之后的后缀执行压缩窗口、`intraDedupe` 与后缀局部去重；若后缀为空或不足门槛则不改写，且永不把含 `SKILL` 的 `run_code` 输出整体替换为指针或 `与前步输出全部正文一致`。
- 来源：压缩原语移植自 [dsh-plugin-save-token](https://github.com/vibe-any/dsh-plugin-save-token) v2.4.1（MIT, commit `eb85c421758e56d6a1ae8c87dd10f0d38e621559`）。

### 接口与配置

- `GET /api/file-ops/compression`：返回统计快照（`ok`、`enabled`、`uptimeSec`、`applies`、`live`、`totals`、`byTool`、`recent`），以及生效开关 `features`（8 项，含 `ordinalPrefix`）、默认表 `defaults`、来源 `source`（`default` / `config` / `persisted`）与 `configFile`（`$DSH_HOME/dsh-file-ops/config.json`）。
- `POST /api/file-ops/compression`：带 Origin/Host 同源校验（跨源返回 `403`）与 64KB 请求体上限（超限返回 `413`）；支持 `{ enabled: boolean }`（映射到 `features.compression`）、`{ reset: true }` 与 `{ features: { <功能id>: boolean, ... } }` 局部更新，更新后即时生效并仅将本次显式修改键合并原子写入 `$DSH_HOME/dsh-file-ops/config.json`；写盘失败时回滚内存开关与来源并清理 `.tmp` 文件，返回 `500`；未知功能 id、非布尔值或非对象负载返回 HTTP 400 与 `{ ok: false, error }`。
- 设置页区块（`settings.section`，id `dsh-file-ops`，order 640）：`package.json` 的 `dsh.client.inject` 声明 `@deepseek-ai/dsh-client-ui-slots` 与 `@deepseek-ai/dsh-client-locale`，客户端对 `locale` 采用可选注入（无 `locale` 服务时仍正常挂载并回退，后到时可动态升级）；同一区块内展示全部 8 个原子功能开关（含作用说明、默认值、来源、实时生效方式）、内联错误提示与默认折叠的压缩计量面板（折叠态显示轻量摘要且不轮询，展开后刷新并每 5 秒轮询）；颜色使用宿主 CSS 变量。
- 覆盖优先级与持久化：`$DSH_HOME/dsh-file-ops/config.json`（仅持久化显式修改键，运行期热更新并原子落盘） > `cordis.patch.yml` 的 `shaping.*` / `compression.*` > 默认表；配置文件损坏或含非法值时忽略异常键并回退默认而不抛错。

```text
shaping.enabled=true, mdOutline=true, gdOutline=true, verifyRegion=true, grepSummary=true,
shaping.minLines=80, gdMinLines=20, verifyRegionLines=24, grepSummaryAfter=80, grepPerFile=3,
shaping.editAnchorTtlMs=1200000, gdDocComments=true
compression.enabled=true, minBytes=1400, errorMinBytes=6000, minSavingBytes=500, keepRatioMax=0.72,
compression.maxLines=240, headLines=140, tailLines=80, tabularHeadRows=60, tabularTailRows=40,
compression.tabularStrideSamples=50, longLineChars=420, jsonMaxParseBytes=524288, jsonlMinLines=8,
compression.noticeFullTrailerCount=3, dedupeEnabled=true, dedupeRecent=20, dedupeMinLines=8,
compression.dedupeMinChars=400, dedupeMinBytes=400, intraDedupe=true, intraDedupeMinBytes=4000,
compression.intraDedupeMinLines=8, intraDedupeMinChars=400, intraDedupeRepeatRuns=4,
compression.restoreWindow=8000, restoreWindowMax=64000, originalKeep=160, ordinalNoticeCount=3, ordinalPrefix=true,
compression.templateFold=true, templateMinLines=12, templateHeadSamples=2, templateTailSamples=1,
compression.templateMaxSlots=4, templateMinStaticRatio=0.5, templateMinSavingBytes=300
```

未知或类型不符的配置值回退默认而不抛错。

### 存储与边界

- 持久化开关写入 `$DSH_HOME/dsh-file-ops/config.json`（同目录临时文件原子重命名）；`DSH_HOME` 未设置时回退 `~/.dsh`。
- 行号以 1 开始、区间首尾闭合；相对路径按会话工作区解析，绝对路径原样使用；目录检索跳过 `.git`、`.godot`、`.import`、`.trash`、`.tmp`、`node_modules`、`__pycache__`。
- 同一文件混用换行符时拒绝；CRLF 文件保持原换行风格。跨文件移动第二次提交失败时回滚第一次，若目标在本次写入后被改动则跳过回滚并报告。

### 安装与测试

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-file-ops
dsh plugin --profile desktop add link:<插件目录绝对路径>   # 本地源码
```

```bash
node test/run.mjs       # RESULT dsh-file-ops: pass=147 fail=0
node test/compress.mjs  # RESULT compress: pass=233 fail=0
```

`run.mjs` 用假 `ctx.fs` 与假会话覆盖文本工具、行漂移、整形、`skill` 旁路（含祖先链与坏样本对照）、`verifyRegion` 跨包装实例 `sessionId` 共享、4 项整形开关独立实时启停与工具面；`compress.mjs` 覆盖压缩与去重路径、门槛、豁免工具（含 `skill` 与已整形输出防二次压缩）、`run_code` 中 `SKILL` 受保护前缀保留与后缀压缩/去重正反样本、`ordinalPrefix` 开关与策略 C（相邻全量、非相邻/局部不匹配、非 pristine 防链、组合开关）、统一 `head`/`tail` 信封拆分器（正反样本、不计节省、去重后原样保留信封、正文中间句不误剥、intra 不卷入信封）、`dedupe` 关闭无副作用与初始 `dedupeEnabled=false` 热开回归、`compression=false + intraDedupe=true` 计量边界、spill 前置、分页、`GET/POST features/defaults/source` 契约、64KB/同源校验/写盘失败回滚、部分键持久化与损坏回退、客户端可选 `locale` 注入、默认折叠与按需轮询断言及中英文回退。
