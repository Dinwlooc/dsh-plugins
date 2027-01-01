# @dinwlooc/dsh-cache-keepalive

[![license](https://img.shields.io/github/license/Dinwlooc/dsh-plugins.svg)](../LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

**English** | [简体中文](README.zh-CN.md)

## For users

### Overview

Prefix-cache keep-alive and expiry-warning plugin for DeepSeek Harness: during long idle gaps it sends keep-alive rounds at configured thresholds and switches to a wrap-up warning near the absolute cache expiry line. `enabled` defaults to `false` in the bundle patch and must be switched on explicitly.

### Out of the box

- The plugin ships switched off (`enabled: false`) and in dry-run (`dryRun: true`); after enabling it and turning dry-run off, it adds a session-header readout of `idle/threshold`, rounds sent and wrap-up/pause state, sends keep-alive rounds at the configured idle threshold, and sends a wrap-up warning near the cache expiry line.
- Hovering the readout shows model, threshold source, context ratio and last decision; the plugin is read-only toward host requests and never edits session content.

### Interaction with other plugins

- Keep-alive and wrap-up rounds are sent through the host followup channel; another plugin that also sends followup messages during idle gaps can add wake-up rounds alongside them.
- Expiry windows are shared by `provider|model` across sessions by default (`cooldownShared: true`), so sessions of the same model affect one shared expiry countdown.

### Customisation

- Open the settings section `会话保活` or call `GET/POST /api/cache-keepalive/config` to change the master switch, default mode, per-model idle tiers, expiry models and lines, shared windows, hit-ratio floor, wrap-up ratio, keep-alive count, dry-run and readings; values persist to `$DSH_HOME/cache-keepalive/config.json`, take effect immediately and override bundle defaults.
- The environment variable `DSH_SESSION_WARMTH_MODEL_IDLE` takes precedence for per-model keep-alive thresholds; duration fields accept `90m`, `1h30m`, `2d` and standalone milliseconds such as `500ms`. These changes are effective only after the plugin is enabled and installed; leave `dryRun: true` to log rounds without sending them.

## For developers

### Features and behavior

- **Status readout**: the session header (`conversation.session.header.actions`) shows `idle/threshold`, rounds sent, and wrap-up/pause state; hover shows model, threshold source, context ratio and last decision.
- **Keep-alive threshold resolution**: env `DSH_SESSION_WARMTH_MODEL_IDLE` → setting `modelIdle` → default table (`gemini=3m`, `claude=5m`, lowercase substring match) → global `idleBeforeSmoke` (default `90m`). An unknown model skips the tier table.
- **Default mode `defaultMode`**: `warmth` sends keep-alive rounds periodically, `cooldown` sends expiry warnings and asks for wrap-up; it only governs models not claimed by explicit lists (models matched by `modelIdle`/default table/env use keep-alive, models in `cooldownModels` use expiry).
- **Expiry windows**: `cooldownModels` defaults to `deepseek=105m/120m` (grammar `pattern=warn/danger`, a single value derives danger as 1.15×warn); models not listed use `cooldownDefault` (`105m`) and `cooldownDangerDefault` (`120m`) when `defaultMode=cooldown`. Wrap-up is sent only inside the `[warn, danger)` control zone; crossing danger or having sent wrap-up clears the window until the next cache re-entry.
- **First block and re-entry**: expiry windows are shared by `provider|model` by default (`cooldownShared=true`), starting at the earliest first-block write, so later sessions do not reset them; the first block exists when `cacheRead >= blockTokens` (default 1024), and dropping below restarts the window. A single-step hit ratio below `cooldownHitFloor` (default 0.4) counts as cache re-entry, invalidating the old window and restarting from that step; `0` disables it.
- **Auto re-entry silence**: after a reset, a read brought back by the plugin's own round opens an auto-re-entry window that still times and renders progress but no longer auto-sends wrap-up, preventing a wrap-up loop when the operator is away; crossing danger clears it too. A new operator request without a significant re-entry releases silence immediately and sends wrap-up inside the control zone if due; the plugin's own messages do not release silence.
- **Mixed mode**: enabled when one model has both an explicit keep-alive threshold (`modelIdle` or env) and an expiry-list entry: each session advances keep-alive on its last request while expiry counts are shared by `provider|model`; a keep-alive round refreshes expiry counts only if it causes cache re-entry; an expiry warning stops keep-alive for that session until a new operator request; the panel shows local keep-alive progress separately from the shared expiry footer.
- **Wrap-up and limits**: if the context ratio exceeds `closeoutRatio` (default 0.3) when a keep-alive round is due, that round becomes a wrap-up; after `maxSmokes` (default 2) consecutive keep-alive rounds without an Owner reply the plugin switches to wrap-up; tiered models scale the count by coverage time, capped by `maxSmokesCap` (default 240).
- **Dry run and observation**: `dryRun` defaults to `true` and only logs rounds that would be sent; `readings` defaults on and appends provider, model and cache-hit readings per request to `$DSH_HOME/cache-keepalive/readings.jsonl` for storage and offline replay only, without changing decisions.

### Interfaces and configuration

No model-facing tools.

- `GET/POST /api/cache-keepalive/config`: reads or patches settings fields as a whole-object write (unknown keys 400); takes effect immediately and persists to `$DSH_HOME/cache-keepalive/config.json`.
- `GET /api/cache-keepalive/panel`: returns session keep-alive/expiry readings (optional `?session=<id>`; ambiguous multi-session requests return a reason).
- Settings section `会话保活`; duration inputs accept `90m`, `1h30m`, `2d` (mixed `s/m/h/d`), and milliseconds only as standalone `500ms`.

Settings fields and defaults (`cordis.patch.yml` supplies initial values; saved values override):

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `false` | Master switch; off sends no keep-alive or wrap-up rounds |
| `defaultMode` | `warmth` | Default mode: `warmth` or `cooldown` |
| `idleBeforeSmoke` | `90m` | Global idle threshold (5s–2h) |
| `modelIdle` | empty | Per-model keep-alive tiers (e.g. `gemini=3m, claude=5m`); empty uses the default table |
| `cooldownModels` | `deepseek=105m/120m` | Expiry list (`pattern=warn[/danger]`); empty disables |
| `cooldownDefault` / `cooldownDangerDefault` | `105m` / `120m` | Default expiry warning/danger lines |
| `cooldownShared` | `true` | Share expiry windows across sessions by `provider|model` |
| `cooldownHitFloor` | `0.4` | Single-step hit-ratio re-entry floor (0–0.95, 0 disables) |
| `closeoutRatio` | `0.3` | Context-ratio wrap-up control line (0.05–0.9) |
| `maxSmokes` | `2` | Consecutive keep-alive limit before wrap-up |
| `maxSmokesCap` | `240` | Cap on scaled counts for tiered models |
| `contextWindowTokens` | `200000` | Fallback context window when the host does not report it |
| `closeoutDir` | empty | Wrap-up note directory; empty means `$DSH_HOME/cache-keepalive/closeout` |
| `dryRun` | `true` | Dry run: log only, send nothing |
| `readings` | `true` | Persist cache readings |
| `blockTokens` | `1024` | Cache block granularity (128–65536) |

### Storage and limits

- Read-only toward host requests and usage readings; it does not modify session content, and keep-alive/wrap-up rounds go through the host followup channel.
- When the host is linked, the session loss rate reads the host `tokenUsage` projection's cumulative misses and `contextPressure`'s prompt size, with compaction events restarting the epoch; when host services are absent or readings incomplete it falls back to the plugin's own accounting.
- Shared expiry windows live only in memory and fall back to session creation time until the first reading after a restart.

### Install and tests

Internal plugin (`private: true`, not published to npm); install the local directory by absolute-path link:

```bash
dsh plugin --profile desktop add link:<absolute path to plugin>
```

```bash
node test/run.mjs   # RESULT cache-keepalive fixtures: pass=161 fail=0
```

Covers duration parsing, threshold tiers and precedence, keep-alive/expiry/mixed windows, shared windows and re-entry, auto re-entry silence, config validation and panel readings.
