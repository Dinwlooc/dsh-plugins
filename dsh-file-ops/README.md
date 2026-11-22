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
## Test

`node test/run.mjs` — fixtures over a fake `ctx.fs` and a fake session; ends with
`RESULT dsh-file-ops: pass=113 fail=0`.
