# @dinwlooc/dsh-release-notes

[![license](https://img.shields.io/github/license/Dinwlooc/dsh-plugins.svg)](LICENSE)

**English** | [简体中文](README.zh-CN.md)

## Overview

Read-only DSH release notes UI: compares the running build with the newest published release and shows the per-release notes between them as a conversation-view tab for humans only. It registers no model tools and costs no model context.

## Features and behavior

- **Conversation-view tab**: registers `conversation.view` (id `release-notes`, order 30); the label is `更新日志` or `Release Notes` by UI language. The panel shows current version, newest version, versions behind, per-release bullets and a cache chip, with a manual refresh (`?force=1` bypasses the cache).
- **Data source**: the host requests the latest 30 releases from the `deepseek-ai/deepseek-harness` GitHub Releases API, filters and sorts versions (supporting `alpha`/`next`/`rc`/stable channels); on a desktop install the running version comes from `app.asar/dsh/package.json`, otherwise `current` is `null`.
- **Cache and degradation**: results cache at `$DSH_HOME/release-notes/cache.json` for 30 minutes by default; the route returns pure JSON and a fetch failure returns a 502 JSON without throwing into the session.
- **Settings panel**: registers `settings.section` (id `settings-release-notes`, order 660, label `发布说明`) to edit cache TTL, max entries and max bullets live; changes persist immediately.

## Interfaces and configuration

No model-facing tools.

- `GET /release-notes/api/report`: returns `{current, newest, behind, entries:[{tag, at, bullets}], cached, at}`; `?force=1` bypasses cache; non-GET returns 405, unknown paths 404.
- `GET/POST /api/release-notes/config`: reads or patches settings fields as a whole-object write.
- Settings fields and defaults: `ttlMs=1800000` (30 min, range 0–86400000), `maxEntries=8` (1–50), `maxBullets=4` (1–20); persisted at `$DSH_HOME/release-notes/config.json`.
- Saved values overlay the `LIMITS` defaults; each bullet is taken from release-body list items and truncated to 160 characters.

## Storage and limits

- Read-only UI: it changes neither the DSH version nor its configuration, and does not depend on main-project code.
- Only release tags with an `x.y.z` prefix are shown; offline or unreachable GitHub shows a load error or uses an unexpired cache.

## Install and tests

Internal plugin (`private: true`, not published to npm); install the local directory by absolute-path link or `plugin_manager`:

```bash
dsh plugin --profile desktop add link:<absolute path to plugin>
```

```bash
node test/run.mjs   # RESULT dsh-release-notes: pass=22 fail=0
```

Covers route methods and status codes, report building and version ordering, cache, config read/write, and the client registering the view tab and settings section with correct labels and rendering.