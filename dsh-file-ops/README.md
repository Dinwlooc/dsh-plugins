# @dinwlooc/dsh-file-ops

[![npm](https://img.shields.io/npm/v/@dinwlooc/dsh-file-ops.svg)](https://www.npmjs.com/package/@dinwlooc/dsh-file-ops)
[![license](https://img.shields.io/npm/l/@dinwlooc/dsh-file-ops.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

**English** | [简体中文](README.zh-CN.md)

## For users

### Overview

Model-facing structured text operations, read/write shaping and tool-result compression for DeepSeek Harness: line edits over one file or a tree, block copy/move, whole-word bulk replace, conversation-to-file copy, plus `.md`/`.gd` read shaping, grep summaries and oversized-result compression on the same `tools/post-execute` layer. Text is moved by the host from selectors or line numbers instead of being retyped by the model.

### Out of the box

- With default configuration you get nine model-facing tools (`replace_in_files`, `copy_block`, `move_block`, `replace_lines`, `insert_line`, `delete_lines`, `restore_tool_output`, `find_messages`, `copy_messages`); writes go through the host filesystem, return diff cards and refuse to overwrite a file changed since it was read.
- Large `.md`/`.gd` reads become outlines, many grep hits become a per-file index, edit follow-up reads return the edit window, and oversized tool results are compressed reversibly with a content-hash id that `restore_tool_output` pages back. All shaping is never-worse: a shape is used only when smaller, and explicit `offset`/`limit` reads are never reshaped.

### Interaction with other plugins

- Read shaping and result compression run on `tools/post-execute`, so they can reshape outputs of other tools and plugins as well (repeated results become pointers); `read`, `restore_tool_output`, PTC nested values and log copies are exempt.
- Writes participate in the host's `fs/observed` and version checks, and the line-drift guard applies inside each `run_code` program. If another plugin also post-processes tool results, both transformations can apply; disable compression via the settings section or `POST /api/file-ops/compression {enabled:false}` when it conflicts.

### Customisation

- Open the settings section `文件整形与压缩` or call `GET/POST /api/file-ops/compression` to switch compression on or off (`enabled`) or reset the stats snapshot; the bundle row `file-ops` in `cordis.patch.yml` sets `shaping.*` and `compression.*` defaults, and unknown or ill-typed values fall back to defaults without throwing.
- Tool-level controls select behaviour per call: `replace_in_files` with `preview: true` writes nothing while reporting hits; `restore_tool_output` takes `offset`/`limit` for paging; `copy_messages` takes `mode` and `provenance`; line numbers are 1-based and inclusive, relative paths resolve against the session workspace, and mixed line endings in one file are refused. Changes apply while the plugin is installed and take effect on subsequent tool calls.

## For developers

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