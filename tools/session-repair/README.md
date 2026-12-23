# tools/session-repair

[![license](https://img.shields.io/github/license/Dinwlooc/dsh-plugins.svg)](../../LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

**English** | [简体中文](README.zh-CN.md)

## For users

### Overview

Standalone session-log diagnostics and repair scripts, independent of any DSH plugin, reading and writing `$DSH_HOME/sessions/**/session.v4.jsonl.zstd` directly (multi-frame zstd decoded frame by frame).

### Out of the box

- Scan all sessions for empty tool-call ids, find recent sessions with turn errors or empty ids, inspect a session's tail and loop patterns, and repair empty-id tool-call blocks.
- No installation or plugin host is required; diagnostic scripts are read-only, and the repair script defaults to a dry run and writes only with `--apply` (after a backup and post-write verification).

### Interaction with other plugins

- The scripts load no DSH plugin and change no plugin configuration; they operate directly on session log files visible on this machine. When `--apply` is used, the target session file is backed up and atomically replaced; no known conflicts with other plugins.

### Customisation

- `find-recent-breakage.mjs` hardcodes the sessions root, project filter and 3-hour window as source constants; edit them for the local environment before running.
- Other behaviour is selected on the command line: pass a session file to `analyze-*` / `repair-empty-toolcall.mjs`, and add `--apply` to write the repair. These operations take effect on Node 22+ with local access to the session files.

## For developers

### Features and behavior

#### Scripts

| Script | Purpose | Writes disk |
|---|---|---|
| `scan-all-sessions.mjs <sessions root>` | Scan all sessions for empty tool-call ids; reports scanned / decode failures / poisoned | read-only |
| `find-recent-breakage.mjs` | Find sessions written within the last 3 hours that had turn errors or empty ids; prints shape and tail events | read-only |
| `analyze-session-tail.mjs <session file>` | Print declared tool calls and results, orphans, and tail events | read-only |
| `analyze-loop.mjs <session file>` | Report row count, reasoning characters and repeated/loop fragments | read-only |
| `repair-empty-toolcall.mjs <session file> [--apply]` | Delete empty-id tool-call blocks and paired `tool/call` rows | requires `--apply` |

`find-recent-breakage.mjs` currently hardcodes the sessions root, project filter and 3-hour window as source constants; edit them for the local environment before running.

#### Safety constraints of the repair script

- Default is dry-run: it only prints what would be deleted;
- `--apply` first writes a `.bak-<epoch>` backup, then recompresses the frame and replaces the file atomically;
- Post-write self-check re-decodes and reports the remaining empty-id count (expected 0).

### Interfaces and configuration

No model-facing tools, HTTP routes, Web settings fields or bundle config keys; scripts are invoked from the command line.

#### Usage

```bash
node scan-all-sessions.mjs "$DSH_HOME/sessions"
node repair-empty-toolcall.mjs "<path>/session.v4.jsonl.zstd"          # dry run
node repair-empty-toolcall.mjs "<path>/session.v4.jsonl.zstd" --apply  # apply
```

### Storage and limits

- Requires Node 22+ (uses `zlib.zstdDecompressSync`).
- Depends on no plugin; scripts only handle session log files visible on this machine.

### Install and tests

Run directly from the repository with `node`; no installation needed and no test suite.