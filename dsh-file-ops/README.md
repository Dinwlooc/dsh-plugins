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
- Large `.md`/`.gd` reads become outlines, many grep hits become a per-file index, edit follow-up reads return the edit window, and oversized tool results are compressed reversibly with a content-hash id that `restore_tool_output` pages back. All shaping is never-worse: a shape is used only when smaller; explicit `offset`/`limit` reads and `.md` content loaded via `skill` are never converted to outline mode.

### Interaction with other plugins

- Read shaping and result compression run on `tools/post-execute`, so they can reshape outputs of other tools and plugins as well (repeated results become pointers); `read`, `restore_tool_output`, `skill`, PTC nested values and log copies are exempt from compression, and `.md` loaded via `skill` (or a `read` whose `exec.parent` ancestor chain contains `skill`) bypasses outline shaping, compression, and dedupe.
- Writes participate in the host's `fs/observed` and version checks, and the line-drift guard applies inside each `run_code` program. If another plugin also post-processes tool results, both transformations can apply; toggle individual features off in the settings section or via `POST /api/file-ops/compression` when a feature conflicts.

### Customisation

- Open the settings section `文件整形与压缩` / `File Shaping & Compression` (mounts even when host `locale` is absent or deferred, following `ctx.locale` first and falling back to `document.documentElement.lang` / `navigator.language`) to inspect each feature's purpose, default value, source, and live apply mode, and toggle each of the eight atomic features (`mdOutline`, `gdOutline`, `verifyRegion`, `grepSummary`, `compression`, `dedupe`, `intraDedupe`, `ordinalPrefix`) live on subsequent tool calls without reloading; updates merge only the modified keys atomically into `$DSH_HOME/dsh-file-ops/config.json` without shadowing untouched bundle keys. The compression metrics panel is collapsed by default (no background polling while collapsed) and refreshes/polls once expanded.
- Use `GET/POST /api/file-ops/compression` to read the stats snapshot, effective `features`, `defaults`, and `source`, partially update `features`, map `{ enabled }` to `compression`, or reset counters (`{ reset: true }`); the bundle row `file-ops` in `cordis.patch.yml` sets `shaping.*` and `compression.*` defaults, overridden at boot only for keys explicitly stored in `$DSH_HOME/dsh-file-ops/config.json`, while unknown or ill-typed values fall back to defaults without throwing.
- Tool-level controls select behaviour per call: `replace_in_files` with `preview: true` writes nothing while reporting hits; `restore_tool_output` takes `offset`/`limit` for paging; `copy_messages` takes `mode` and `provenance`; line numbers are 1-based and inclusive, relative paths resolve against the session workspace, and mixed line endings in one file are refused.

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

**Read/write shaping** (`tools/post-execute`, the only host): never-worse — a shape is used only when smaller; explicit `offset`/`limit` reads are never reshaped; `.md` content loaded by `skill` (or a `read` invoked under `skill`) explicitly bypasses outline shaping regardless of switches; native calls reshape `content`, PTC nested calls reshape `value`. `verifyRegion` tracks edit anchors in a bounded map keyed by `sessionId` (falling back to `WeakMap(agent)` when `sessionId` is absent). All four shaping features toggle independently at runtime:

| Shape (feature id) | Behavior |
|---|---|
| Markdown outline (`mdOutline`) | Full read of a large `.md`/`.mdx` becomes a heading outline |
| GDScript outline (`gdOutline`) | Full read of a large `.gd` becomes a member list with the `##` doc comment above each member (can be disabled) |
| Edit verification window (`verifyRegion`) | A read right after an edit returns that edit's window |
| grep summary (`grepSummary`) | Many hits become a per-file index with the full listing in spill storage and a pointer |

**Tool-result compression and dedupe** (same post-execute layer; `compression`, `dedupe`, `intraDedupe`, and `ordinalPrefix` toggle independently at runtime):

- The compression pipeline (`compression`) tries lossless first (uniform JSON array to TOON-style table), then structural elision, then plain-line shaping (`collapseBlanks` -> `collapseRepeats` -> `collapseTemplatedLines` -> `trimLongLines` -> tabular/line window, where `collapseTemplatedLines` folds contiguous runs of non-empty lines sharing one structural skeleton such as timestamp/UUID/hex/numeric-ID logs into head/tail samples plus a slot-range summary while breaking on `ERROR` lines and `> 8192`-char lines); a candidate must pass the byte ratio, absolute saving and token-estimate gates. Turning `compression` off disables template folding and leaves `dedupe` and `intraDedupe` independently operational.
- Reversibility is a precondition: the full original is written to spill storage first and a failed spill passes the result through; when `dedupe` and `ordinalPrefix` are on, the result's first line carries an ordinal `⟦n⟧` (with a metadata disclaimer on the first few of a session), and compressed outputs carry the content-hash id and restore instruction for `restore_tool_output`.
- Cross-result dedupe (`dedupe`) switches strategy by `ordinalPrefix`: with `ordinalPrefix=true`, repeated results use pointer dedupe (`[same as ⟦k⟧ ...]`) and partial span dedupe, never citing compressed/deduped deliveries; with `ordinalPrefix=false`, **Strategy C** compares only against the immediately preceding pristine tool output and replaces an exact full-body match with `与前步输出全部正文一致` (no partial span dedupe, no citing earlier outputs, no `⟦n⟧` pointers, and no chaining onto compressed/deduped entries). When `dedupe` is off, neither `⟦n⟧` ordinals nor body caches are emitted (zero side effects), and the toggle reads live runtime state directly so enabling `dedupe` after an initial `dedupeEnabled=false` works immediately; `read`, `skill`, `restore_tool_output`, and already-shaped `file-ops` stubs (`[file-ops grepSummary]`, `[file-ops outline]`, `[file-ops verifyRead]`) are never compressed or re-spilled, `restore_tool_output`, `find_messages` and `skill` never enter dedupe/ordinal tagging, and PTC nested values and log copies are untouched.
- Intra-output dedupe (`intraDedupe`) runs on top-level `run_code` outputs: consecutive repeated blocks collapse to one line plus a count and consecutive repeated lines collapse similarly; the raw output is spilled before rewriting. When `compression=false` and `intraDedupe=true`, non-`run_code` tools skip the compression arm without incrementing `attempts` or `skipped`.
- Unified body/envelope splitter (`splitEnvelope` with extensible `ENVELOPE_PATTERNS`): all dedupe paths (whole-body pointer, Strategy C adjacent match, cross-result span, and `intraDedupe`) strip leading ordinal lines (`⟦n⟧ ...`) and trailing host-appended notices (such as `File sandbox enforcement is partial on this host.` with their separating newlines/whitespace) into `head`/`tail` envelopes before comparison; envelopes do not participate in equality checks, are excluded from saved-byte accounting, are never rewritten by dedupe, and are reattached verbatim on delivery (including Strategy C's `与前步输出全部正文一致` + original `tail`); matching text in the middle of the body is never stripped.
- Loaded `SKILL` protection inside `run_code` outputs: loaded skill bodies are recorded per session in a bounded cache from both top-level `tools/post-execute` (`skill`) and nested `tools/ptc-dispatch-log` dispatches; when shaping `run_code` output, any full occurrence or long prefix (>= 80 chars, avoiding accidental short-snippet matches) of a loaded skill protects everything up through the end of the last matched skill byte-for-byte, allowing compression, `intraDedupe`, and suffix span dedupe only on the trailing suffix (leaving the output untouched if the suffix is empty or below threshold, and never replacing a skill-bearing output wholesale with a pointer or `与前步输出全部正文一致`).
- Provenance: the compression primitives are ported from [dsh-plugin-save-token](https://github.com/vibe-any/dsh-plugin-save-token) v2.4.1 (MIT, commit `eb85c421758e56d6a1ae8c87dd10f0d38e621559`).

### Interfaces and configuration

- `GET /api/file-ops/compression`: returns the stats snapshot (`ok`, `enabled`, `uptimeSec`, `applies`, `live`, `totals`, `byTool`, `recent`) plus effective `features` (all 8 toggles including `ordinalPrefix`), `defaults`, `source` (`default` / `config` / `persisted`), and `configFile` (`$DSH_HOME/dsh-file-ops/config.json`).
- `POST /api/file-ops/compression`: enforces Origin/Host same-origin validation (`403` on cross-origin) and a 64KB body cap (`413` when exceeded); supports `{ enabled: boolean }` (mapped to `features.compression`), `{ reset: true }`, and partial `{ features: { <id>: boolean, ... } }` updates taking effect immediately and merging only the explicitly changed keys atomically into `$DSH_HOME/dsh-file-ops/config.json`; disk-write failures roll back in-memory state, clean up `.tmp` files, and return `500`; unknown feature ids, non-boolean values, or non-object payloads return HTTP 400 with `{ ok: false, error }`.
- Settings section (`settings.section`, id `dsh-file-ops`, order 640): `package.json` declares `dsh.client.inject: ["@deepseek-ai/dsh-client-ui-slots", "@deepseek-ai/dsh-client-locale"]`, while the client treats `locale` as an optional service (mounts and falls back without `locale`, upgrading dynamically if `locale` arrives later); hosts all 8 atomic feature switches (showing purpose, default, source, and live apply mode), inline error banners (preserving the card), and the collapsible compression metrics panel (lightweight summary when collapsed without polling; refreshes and polls every 5s when expanded); colors use host CSS variables.
- Precedence and persistence: `$DSH_HOME/dsh-file-ops/config.json` (merges only explicitly modified keys, hot-updated atomically at runtime) > `cordis.patch.yml` (`shaping.*` / `compression.*`) > `DEFAULTS`; corrupted or ill-typed entries fall back to defaults without throwing.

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

Unknown or ill-typed config values fall back to defaults without throwing.

### Storage and limits

- Persisted feature toggles live at `$DSH_HOME/dsh-file-ops/config.json` (atomic sibling temp-file write + rename); defaults to `~/.dsh` when `DSH_HOME` is unset.
- Line numbers are 1-based and inclusive; relative paths resolve against the session workspace and absolute paths are used as given; directory searches skip `.git`, `.godot`, `.import`, `.trash`, `.tmp`, `node_modules`, `__pycache__`.
- Mixed line endings in one file are refused; CRLF files keep their endings. A cross-file move whose second commit fails restores the first commit, skipping the restore and reporting it when the file changed since this tool wrote it.

### Install and tests

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-file-ops
dsh plugin --profile desktop add link:<absolute path to plugin>   # local source
```

```bash
node test/run.mjs       # RESULT dsh-file-ops: pass=147 fail=0
node test/compress.mjs  # RESULT compress: pass=233 fail=0
```

`run.mjs` uses a fake `ctx.fs` and fake session for the text tools, line drift, shaping, `skill` bypass (including ancestor chain and bad-sample contrast), `verifyRegion` `sessionId` sharing across wrappers, live toggling of the 4 shaping features and tool surface; `compress.mjs` covers compression and dedupe paths, gates, exempt tools (`skill` and already-shaped stubs), `run_code` loaded-`SKILL` prefix protection and suffix-only compression/dedupe positive/negative cases, `ordinalPrefix` toggling and Strategy C (adjacent full-body match, non-adjacent/partial rejection, non-pristine chain guard, combined flags), unified `head`/`tail` envelope splitting (positive/negative samples, excluded from savings, verbatim retention on delivery, middle-of-body preservation, `intraDedupe` envelope isolation), zero-side-effect `dedupe` off and `dedupeEnabled=false` hot-enable regression, `compression=false + intraDedupe=true` metering bounds, spill precondition, paging, `GET/POST features/defaults/source` contract, 64KB cap/same-origin/rollback, partial-key `$DSH_HOME/dsh-file-ops/config.json` persistence and corruption fallback, optional `locale` client injection, default-collapsed and lazy-polling client assertions, and zh/en locale fallback.
