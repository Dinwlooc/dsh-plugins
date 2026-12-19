# @dinwlooc/dsh-file-ops

[中文](#中文) · [English](#english)

## 中文

### 定位

面向模型的结构化文本操作、读写整形与工具结果压缩插件：单文件与目录树的按行操作、块复制/移动、整词批量替换、对话文本落盘，以及同一 `tools/post-execute` 层上的 `.md`/`.gd` 读取整形、grep 摘要与超大结果压缩。文本始终按选择器或行号由宿主搬运，不要求模型重述原文。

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

- 来源：压缩原语移植自 [dsh-plugin-save-token](https://github.com/vibe-any/dsh-plugin-save-token) v2.4.1（MIT，commit `eb85c421758e56d6a1ae8c87dd10f0d38e621559`）。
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

## English

### Overview

Model-facing structured text operations, read/write shaping and tool-result compression for DeepSeek Harness: line edits over one file or a tree, block copy/move, whole-word bulk replace, conversation-to-file copy, plus `.md`/`.gd` read shaping, grep summaries and oversized-result compression on the same `tools/post-execute` layer. Text is moved by the host from selectors or line numbers instead of being retyped by the model.

### Features and behavior

**Nine model-facing tools**: writes go through `ctx.fs` (sandbox, atomic write, version check) and return their own diff card; each file is observed through `ctx.fs` before mutation and emits `fs/observed`, and a file changed since the read is refused instead of overwritten.

| Tool | Behavior |
|---|---|
| `replace_in_files` | Case-sensitive literal replace in every file with one suffix under a directory; `match` is one spelling or alternatives for the same target (longest wins); boundary is ASCII letters/digits/underscore only, so a CJK spelling matches every substring; empty replacement deletes; `preview: true` reports hits with context and writes nothing |
| `copy_block` | Copy a source line range to a target line (same or another file); `position` is `after`/`before`, `mode` is `insert`/`overwrite` |
| `move_block` | Move a source line range and remove the source lines; same-file targets are rebased; use `delete_lines` when there is no destination |
| `replace_lines` | Replace `start..end` with a given block without restating it; shorter blocks shrink the range, longer blocks insert the overflow; `end = start - 1` inserts before `start`; replacement from `text` or another file's `src`/`src_start`/`src_end` |
| `insert_line` | Pure insert before one line number, never deletes; returns inserted line count and the first five characters of the pushed-down line; `line = last + 1` appends |
| `delete_lines` | Delete lines `start..end` from one file without a destination or temporary file; returns removed count, remaining count and the first five characters of the line now at `start` |
| `restore_tool_output` | Restore the full original of a compressed result by the content-hash id in its trailer, paged by `offset`/`limit` (default 8000 chars, max 64000); returns `totalChars`/`hasMore` |
| `find_messages` | Search or read the current conversation: `needle` lists matching lines with seq/line count, `seq` expands a message, `from`+`back` reads in reverse, `regex` treats the needle as a regex, `limit` caps hits |
| `copy_messages` | Copy conversation messages byte for byte into a file from a `seq` reported by `find_messages`; `mode` is `append`/`insert`/`overwrite`, `provenance: true` adds `<!-- seq N role -->`; `seq` is required |

**Line-drift guard**: inside one `run_code` program, line-changing calls to the same file must run bottom-up (each new start must be above the smallest start already written); a violation throws `line drift:` and stops the program, and later file-ops calls in the same program are refused too. `replace_lines`, `insert_line` and `delete_lines` are guarded; `copy_block` and `move_block` are not yet guarded.

**Read/write shaping** (`tools/post-execute`, the only host): never-worse — a shape is used only when smaller; explicit `offset`/`limit` reads are never reshaped; native calls reshape content, PTC nested calls reshape `value`.

| Shape | Behavior |
|---|---|
| Markdown outline | Full read of a large `.md`/`.mdx` becomes a heading outline |
| GDScript outline | Full read of a large `.gd` becomes a member list with the `##` doc comment above each member (can be disabled) |
| Edit verification window | A read right after an edit returns that edit's window |
| grep summary | Many hits become a per-file index with the full listing in spill storage and a pointer |

**Tool-result compression and dedupe** (same post-execute layer):

- The pipeline tries lossless first (uniform JSON array to TOON-style table), then structural elision, then line-window/tabular window; a candidate must pass the byte ratio, absolute saving and token-estimate gates.
- Reversibility is a precondition: the full original is written to spill storage first and a failed spill passes the result through; the result's first line carries an ordinal `⟦n⟧` (with a metadata disclaimer on the first few of a session), and the trailer carries the content-hash id and restore instruction; `restore_tool_output` pages it back.
- Repeated results become pointers (`[same as ⟦k⟧ ...]`), and compressed results are never cited; `read` and `restore_tool_output` are never compressed, `restore_tool_output` and `find_messages` never become pointers, and PTC nested values and log copies are untouched.
- The top-level `run_code` output gets an intra-output dedupe pass: consecutive repeated blocks collapse to one line plus a count and consecutive repeated lines collapse similarly; the raw output is spilled before rewriting.

- Provenance: the compression primitives are ported from [dsh-plugin-save-token](https://github.com/vibe-any/dsh-plugin-save-token) v2.4.1 (MIT, commit `eb85c421758e56d6a1ae8c87dd10f0d38e621559`).
### Interfaces and configuration

- `GET /api/file-ops/compression`: returns the compression stats snapshot (adopted count, bytes saved, restores, per-tool table, recent adoptions and `lastError`); `POST` accepts `{enabled, reset}` for live switching and reset.
- Settings section `文件整形与压缩` (`settings.section`, id `dsh-file-ops`, order 640).
- Bundle configuration (the `file-ops` row in `cordis.patch.yml`), defaults grouped:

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

Unknown or ill-typed config values fall back to defaults without throwing.

### Storage and limits

- Line numbers are 1-based and inclusive; relative paths resolve against the session workspace and absolute paths are used as given; directory searches skip `.git`, `.godot`, `.import`, `.trash`, `.tmp`, `node_modules`, `__pycache__`.
- Mixed line endings in one file are refused; CRLF files keep their endings. A cross-file move whose second commit fails restores the first commit, skipping the restore and reporting it when the file changed since this tool wrote it.

### Install and tests

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-file-ops
dsh plugin --profile desktop add link:<absolute path to plugin>   # local source
```

```bash
node test/run.mjs       # RESULT dsh-file-ops: pass=129 fail=0
node test/compress.mjs  # RESULT compress: pass=96 fail=0
```

`run.mjs` uses a fake `ctx.fs` and fake session for the text tools, line drift, shaping and tool surface; `compress.mjs` covers both compression and dedupe paths, gates, exempt tools, spill precondition, paging and the registered tool face.
