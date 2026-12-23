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
- 大 `.md`/`.gd` 读取改写为大纲，grep 大量命中改为按文件索引，编辑后紧邻的读取返回编辑窗口，超大工具结果可逆压缩并带内容哈希 id 供 `restore_tool_output` 分页还原。整形遵循 never-worse：仅在更小时替换，显式 `offset`/`limit` 读取永不被整形。

### 与其他插件的相互作用

- 读取整形与结果压缩运行在 `tools/post-execute` 上，也会整形或压缩其他工具与插件的结果（重复结果转为指针）；`read`、`restore_tool_output`、PTC 嵌套值与日志副本不受影响。
- 写操作参与宿主 `fs/observed` 与版本检查，行漂移守卫在每个 `run_code` 程序内生效。若同时有其他插件后处理工具结果，两层变换会叠加；冲突时可在设置区块或 `POST /api/file-ops/compression {enabled:false}` 关闭压缩。

### 自定义行为

- 打开设置页「文件整形与压缩」区块或调用 `GET/POST /api/file-ops/compression` 开关压缩（`enabled`）或清零统计快照；`cordis.patch.yml` 的 `file-ops` 行配置 `shaping.*` 与 `compression.*` 默认值，未知或类型不符的值回退默认且不抛错。
- 调用级开关控制单次行为：`replace_in_files` 传 `preview: true` 只报告命中不写盘；`restore_tool_output` 用 `offset`/`limit` 分页；`copy_messages` 用 `mode` 与 `provenance`；行号以 1 开始且首尾闭合，相对路径按会话工作区解析，同文件混用换行符会被拒绝。改动在插件已安装后对后续工具调用生效。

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

**读写整形**（`tools/post-execute`，唯一宿主）：`never-worse` 原则，仅在结果更小时替换；显式 `offset`/`limit` 读取永不整形；原生调用改写 content，PTC 嵌套调用改写 `value`。

| 整形项 | 行为 |
|---|---|
| Markdown 大纲 | 大 `.md`/`.mdx` 全文读改写为标题大纲 |
| GDScript 大纲 | 大 `.gd` 全文读改写为成员表，并带每个成员上方 `##` 文档注释（可关） |
| 编辑后验窗 | 紧接编辑后的读取返回该次编辑窗口 |
| grep 摘要 | 大量命中时改为按文件索引，完整列表写入 spill 存储并给指针 |

**工具结果压缩与去重**（同一后处理层）：

- 压缩管线先尝试无损（均匀 JSON 数组转 TOON 风格表），再结构化省略，最后行窗口/表格窗口；候选须同时满足体积、绝对节省与 token 估计三关。
- 可逆是前置条件：原文先写入 spill 存储，写入失败则原样放行；结果首行带序号 `⟦n⟧`（前若干条附元数据说明），尾部带内容哈希 id 与还原方式；`restore_tool_output` 分页读回。
- 重复结果按指针去重（`[same as ⟦k⟧ ...]`），被压缩的结果不进入引用集；`read` 与 `restore_tool_output` 不压缩，`restore_tool_output` 与 `find_messages` 不转为指针；PTC 程序内部调用的值与日志副本不改写。
- `run_code` 最终输出另做输出内去重：连续重复整块折叠为一行说明，连续重复单行折叠为一行加计数；改写前先把未去重原文写入 spill 存储。
- 来源：压缩原语移植自 [dsh-plugin-save-token](https://github.com/vibe-any/dsh-plugin-save-token) v2.4.1（MIT, commit `eb85c421758e56d6a1ae8c87dd10f0d38e621559`）。

### 接口与配置

- `GET /api/file-ops/compression`：返回压缩统计快照（采用次数、节省字节、恢复次数、每工具表、最近采用与 `lastError`）；`POST` 支持 `{enabled, reset}` 热开关与清零。
- 设置页「文件整形与压缩」区块（`settings.section`，id `dsh-file-ops`，order 640）。
- bundle 配置（`cordis.patch.yml` 的 `file-ops` 行）按组给出默认值：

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
compression.restoreWindow=8000, restoreWindowMax=64000, originalKeep=160, ordinalNoticeCount=3, ordinalPrefix=true
```

未知或类型不符的配置值回退默认而不抛错。

### 存储与边界

- 行号以 1 开始、区间首尾闭合；相对路径按会话工作区解析，绝对路径原样使用；目录检索跳过 `.git`、`.godot`、`.import`、`.trash`、`.tmp`、`node_modules`、`__pycache__`。
- 同一文件混用换行符时拒绝；CRLF 文件保持原换行风格。跨文件移动第二次提交失败时回滚第一次，若目标在本次写入后被改动则跳过回滚并报告。

### 安装与测试

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-file-ops
dsh plugin --profile desktop add link:<插件目录绝对路径>   # 本地源码
```

```bash
node test/run.mjs       # RESULT dsh-file-ops: pass=129 fail=0
node test/compress.mjs  # RESULT compress: pass=96 fail=0
```

`run.mjs` 用假 `ctx.fs` 与假会话覆盖文本工具、行漂移、整形与工具面；`compress.mjs` 覆盖两条压缩去重路径、门槛、豁免工具、spill 前置、分页与注册工具面。