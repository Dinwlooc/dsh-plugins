
A result is never deduped against another result of the **same execution**: inside one `run_code`, a
nested call's log copy and the program's own printed output are the same bytes, and folding one into the
other would hide the content from the model entirely. Cross-call repeats are what the pointer is for.

Because `read` takes part, a second read that *covers* an earlier range is delivered with the earlier
block replaced inline: `[same as ⟦4⟧ (tool result, 1,031 bytes lines 30-49, starts "  30: …"); …]`. The
line numbers are absolute file lines (taken from the numbered rendering), so the citation points at the
file, not at the earlier window.
# dsh-file-ops

Structured text operations over one file or a whole tree: block copy / move, whole-word replace
across a directory, whole-line edits, and **copying text out of the live conversation**.

The point of the set is that text is never retyped: whatever the model already has in context — an earlier
answer, the user's request, a tool result — is addressed by a selector and moved by the host.

Seven model-facing tools. **Writes go through `ctx.fs`** — the mounted backend enforces the sandbox, writes atomically and checks the version — and **the tool presents its own diff card**, the same contract `@deepseek-ai/dsh-tool-fs` uses:

```js
presentResult => { card: 'diff', title, diffs: [{ path, oldText, newText }], locations: [{ path }] }
```

## Observation

Every file is observed through `ctx.fs` immediately before it is mutated, and the resulting version is
emitted as `fs/observed`, so a later `edit` by the model sees a fresh version instead of `FS_NOT_OBSERVED`.
A file that changed between the read and the commit is refused, not overwritten.

## Tools

| tool | does |
|---|---|
| `replace_in_files` | case-sensitive literal replace in every file with one suffix under a directory; `match` takes one spelling or an array of alternative spellings (longest wins); `preview: true` shows every hit with up to 7 words of context per side before writing; hits must not touch an ASCII letter/digit/underscore, so a CJK spelling matches every substring; empty replacement deletes |
| `copy_block` | copy a line range to a target line, same file or another; `position` after/before, `mode` insert/overwrite |
| `move_block` | move a line range and remove the source lines; same-file targets are rebased |
| `replace_lines` | **equal-line editor**: rewrite lines `start`..`end` without restating them; the range of N lines takes exactly N lines back — fewer leaves blank lines, more is trimmed, and the result says which happened. Cannot insert or delete (use `copy_block` / `move_block`); replacement from `text` or another file's block |
| `insert_line` | **pure insert**: add lines before a single line number, pushing that line and everything below it down; never deletes. The result gives the inserted line count and the first five characters of the line that got pushed down |
| `delete_lines` | **pure delete**: drop lines `start`..`end` from one file, no destination and no temporary file; `end` may be omitted to delete through the end. The result gives the removed count, the remaining count and the first five characters of the line that now occupies `start` |
| `copy_messages` | copy messages that already exist in this conversation into a file; select by `role` / `last` / `contains` / `seq_start`..`seq_end`, then `append` / `insert` / `overwrite` (a line range) |


### replace_lines

An **equal-line editor**: you name the lines to rewrite and hand back the same number of lines. The range of
N lines takes exactly N lines — a shorter block leaves blank lines behind, a longer one is trimmed — and the
write still lands, with the result naming which of the two happened. That is deliberate: an off-by-one in a
line range stops being a silent shape change and becomes a visible sentence.

It therefore cannot insert or delete lines: `end = start - 1` is a 0-line range that writes nothing, and
creating a file is out of scope. To add lines use `copy_block` or `insert_line`, to drop them use `delete_lines`.

The replacement is inline `text` or a block taken from another file (`src` / `src_start` / `src_end`); a src
block is trimmed to the slot count the same way. The text being replaced is never restated.

### insert_line

Pure insertion, and the only tool here that adds lines: name ONE line number, the text lands before it, and
that line and everything below it moves down. Nothing is deleted, so it cannot silently reshape the file the
way an off-by-one line range can.

The result carries the two facts you need to trust the write without re-reading: how many lines went in, and
the first five characters of the line that got pushed down (the anchoring check). `line = last + 1` appends;
It sits in the host's core tool list (direct call, no disclosure hop), because a write path that needs two
lookup calls before it can add a line does not get used.
### copy_messages

The message bodies never travel through the model: it sends a selector, the host resolves the messages off
the session surface and writes the bytes. Defaults are the narrow ones — `user` and `assistant` only, one
message, `append`; `system`, `developer` and `tool` must be named explicitly because they can carry
credentials and absolute paths. `provenance: true` stamps each block with `<!-- seq N role -->` so a later
reader can re-check the source. When the text has to land mid-file, write it to a draft with
`copy_messages` and move the range with `copy_block`.

Line numbers are 1-based and inclusive; paths resolve against the session workspace unless absolute.
Searches skip `.git`, `.godot`, `.import`, `.trash`, `.tmp`, `node_modules`, `__pycache__`.

## Safety

- Cross-file move touches two files; if the second commit fails the first is restored, and the
  restore is skipped (reported as such) when the file changed since this tool wrote it.
- Mixed line endings in one file are refused; CRLF files keep their endings.

## Read & write shaping (the only host)

`.md` and `.gd` full-file reads, plus a read that directly follows an edit, are reshaped here: a large
Markdown read becomes a heading outline, a large `.gd` read becomes a member list with the `##` doc comment
above each member, an edited-then-reread file becomes that edit's window, and a grep with many hits becomes
a per-file index with the full listing kept in the spill store. This used to live in `dsh-exploration-guard`
(Markdown, verify window, grep) and `godot-creator` (GDScript) — two writers for one read, where assembly
order decided what the model saw. One host now, so the order cannot matter.

Every reshape is **never-worse**: it is used only when it is smaller than the text it replaces (PTC paths
compare the JSON of `value`, because content does not reach the model there). Explicit `offset`/`limit` reads
are never reshaped — that range is the caller's own choice.

| config key (bundle row) | default | behaviour |
| --- | --- | --- |
| `shaping.enabled` | `true` | master switch for all of the below |
| `shaping.mdOutline` | `true` | full read of a large `.md`/`.mdx` becomes a heading outline |
| `shaping.gdOutline` | `true` | full read of a large `.gd` becomes a member list |
| `shaping.verifyRegion` | `true` | a read right after an edit returns that edit's window |
| `shaping.grepSummary` | `true` | a grep with many hits becomes a per-file index + spill pointer |
| `shaping.minLines` | `80` | Markdown outline only above this line count |
| `shaping.gdMinLines` | `20` | GDScript outline only above this line count |
| `shaping.verifyRegionLines` | `24` | total lines of the edit-verification window |
| `shaping.grepSummaryAfter` | `80` | summarise only when a grep shows at least this many hits |
| `shaping.grepPerFile` | `3` | hits quoted per file in a grep summary |
| `shaping.editAnchorTtlMs` | `1200000` | how long an edit anchor stays eligible for a verify window |
| `shaping.gdDocComments` | `true` | show the `##` doc comment above each `.gd` member |

Set them in the bundle row (`cordis.patch.yml`) or per call as `apply(ctx, { shaping: {...} })`; unknown or
ill-typed values fall back to the default instead of throwing.

## Tool-result compression (same layer as shaping)

An oversized tool result is shrunk here, in the same post-execute layer that shapes reads and greps — one
result, one rewriter. The pipeline is lossless first: a uniform JSON array becomes a TOON-style table with zero
information loss; otherwise structural elision, then the tabular or head/tail line window. A candidate is used
only when it passes all three gates: at most `keepRatioMax` of the original bytes, an absolute saving of at
least `minSavingBytes`, and a strictly smaller token estimate.

Reversibility is a precondition, not an option: the full original is written to the spill store first; if that
fails, the result passes through untouched. The trailer carries a **content-hash id** (the same original always
gets the same id) and the spill locator, and names the tool that reads it back:

```
[3f9a1c07be22 compressed: 41,727 -> 15,191 bytes (~64% smaller). The complete original is recoverable,
not lost: call restore_tool_output id="3f9a1c07be22" (paged by offset/limit), or read it at <locator>.]
```

`restore_tool_output` pages the original (`offset`/`limit`, default window 8000 chars) and reports
`totalChars`/`hasMore`, so a long result costs only the window the model asks for. `read` and
`restore_tool_output` are never compressed, and PTC program values are never touched. `read` keeps its
bytes verbatim, but it *does* take part in the ordinal and inline dedupe below — the model re-reads the
same file constantly, so a repeated read is the main case the pointer exists for.

Every delivered result also carries an **ordinal** on its own first line, written with a deliberately rare
marker — `⟦12⟧` — because `#` reads as a Markdown heading. The first `ordinalNoticeCount` ordinals of a
session carry a one-line disclaimer (`metadata, not content: every tool result carries one`), so the marker
is never mistaken for body text. An identical body is replaced by `[same as ⟦7⟧ (tool result, 9,407
bytes, starts "…"); find_messages needle="⟦7⟧" reads it]`; a contiguous run of lines that repeats one of
the last `dedupeRecent` bodies is replaced by the same pointer carrying `lines a-b`. The prefix itself never

A reload restarts the ordinal counter for the sessions already open, so a dev-time reload can repeat a
number; every pointer also carries the body's first line and byte count, which is what makes it locatable
with `find_messages` even then.
`run_code` 的最终输出另有一层**输出内去重**：同一次输出里连续重复的整块（≥ `intraDedupeMinLines` 行且 ≥ `intraDedupeMinChars` 字符）只保留第一份，后出现的那份换成一行 `[same as an earlier block in this output: N lines, starts "…"]`；**最常命中的是连续相同的行**——一行连续出现 ≥ `intraDedupeRepeatRuns`（默认 4）次时折叠成一行加 `[same line above, repeated N more time(s)]`。它只作用于顶层 run_code 结果，不碰嵌套调用日志、不发序号、不跨结果引用；改写前先把**未去重、未压缩的原文**写进 spill 存储，还原指针与压缩是同一条 `restore_tool_output` 通道。触发门槛 `intraDedupeMinBytes`（默认 4000），体积小的输出不进这一层。
`run_code` 的最终输出另有一层**输出内去重**：同一次输出里连续重复的整块（≥ `intraDedupeMinLines` 行且 ≥ `intraDedupeMinChars` 字符）只保留第一份，后出现的那份换成一行 `[same as an earlier block in this output: N lines, starts "…"]`。它只作用于顶层 run_code 结果，不碰嵌套调用日志、不发序号、不跨结果引用；改写前先把**未去重、未压缩的原文**写进 spill 存储，还原指针与压缩是同一条 `restore_tool_output` 通道。触发门槛 `intraDedupeMinBytes`（默认 4000），体积小的输出不进这一层。

PTC 子调用（`run_code` 程序内部调用的工具）不受本机制影响：程序拿到的值与它的日志副本都保持逐字节一致——不加序号前缀、不替换成指针、不压缩。`tools/ptc-dispatch-log` 只做记账（记录哪次 run_code 查过 `find_messages`），不改写块内容；改写只发生在顶层工具结果上。

| config key (bundle row) | default | behaviour |
| --- | --- | --- |
| `compression.enabled` | `true` | master switch for the compression arm |
| `compression.minBytes` | `1400` | smallest result worth a candidate |
| `compression.errorMinBytes` | `6000` | error results must be this large before they are touched |
| `compression.minSavingBytes` | `500` | absolute saving a candidate must reach |
| `compression.keepRatioMax` | `0.72` | candidate must be at most this fraction of the original |
| `compression.maxLines` / `headLines` / `tailLines` | `240` / `140` / `80` | line window shape |
| `compression.tabularHeadRows` / `tabularTailRows` / `tabularStrideSamples` | `60` / `40` / `50` | pipe-table window |
| `compression.longLineChars` | `420` | lines longer than this are trimmed |
| `compression.jsonMaxParseBytes` | `524288` | JSON/TOON routes only below this size |
| `compression.noticeFullTrailerCount` | `3` | verbose trailer for the first N adoptions per process |
| `compression.dedupeEnabled` | `true` | pointer dedupe for repeated bodies |
| `compression.dedupeRecent` | `20` | how many recent bodies a pointer may cite |
| `compression.dedupeMinLines` / `dedupeMinChars` | `8` / `400` | smallest repeated span worth a pointer |
| `compression.intraDedupeRepeatRuns` | `4` | a line repeated this many times in a row collapses to one line plus a count |
| `compression.dedupeMinBytes` | `400` | bodies smaller than this never become pointers |
| `compression.intraDedupe` | `true` | dedupe repeated blocks inside one `run_code` output (top level only) |
| `compression.intraDedupeMinBytes` | `4000` | output must be this large before an intra-output pass runs |
| `compression.intraDedupeMinLines` / `intraDedupeMinChars` | `8` / `400` | a repeated block must be at least this long to be replaced |
| `compression.restoreWindow` / `restoreWindowMax` | `8000` / `64000` | default and maximum page of `restore_tool_output` |
| `compression.originalKeep` | `160` | how many originals stay resident for id-based restore |
| `compression.ordinalPrefix` | `true` | put `⟦n⟧` on the first line of every result |
## Metering panel (Settings → 文件整形与压缩)

The same counters the arms report are served over the plugin's own JSON route
`GET/POST /api/file-ops/compression` (snapshot; `{enabled, reset}` patch) and rendered as a Settings
section: KPI cells (adopted, bytes saved, relief %, lossless, restores, spill failures), a per-tool table,
the recent adoptions, and a one-line bottom bar (`nowrap` + ellipsis). `POST {enabled:false}` stops the
arms live, without a reload; `lastError` on the snapshot is where a swallowed listener failure shows up.
## Test

`node test/run.mjs` — fixtures over a fake `ctx.fs` and a fake session; ends with
`RESULT dsh-file-ops: pass=113 fail=0`.

`node test/compress.mjs` — both compression arms (post-execute and PTC dispatch log), the gates, exempt
tools, the spill precondition, paging and the registered tool face; ends with
`RESULT compress: pass=72 fail=0`.
