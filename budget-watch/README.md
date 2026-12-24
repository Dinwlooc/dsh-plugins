# @dinwlooc/dsh-budget-watch

[![npm](https://img.shields.io/npm/v/@dinwlooc/dsh-budget-watch.svg)](https://www.npmjs.com/package/@dinwlooc/dsh-budget-watch)
[![license](https://img.shields.io/npm/l/@dinwlooc/dsh-budget-watch.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

**English** | [简体中文](README.zh-CN.md)

## For users

### Overview

A warn-only token budget watchdog for DeepSeek Harness: the model registers grants, the plugin accounts deterministically in miss-equivalent tokens, and appends a compact notice before the next request when a threshold is crossed. It never blocks requests or tools. Its output is a token clock for the model, not a bill.

### Out of the box

- With default configuration, the first request of a new session silently registers 100000 tokens, and usage is converted to miss-equivalent tokens automatically.
- Crossing 60% and 100% of the granted budget appends a compact notice before the next request; a budget chip in the session header shows the current percentage and price-book status.
- `budget_register` sets a grant and `budget_status` reads the token clock, including the sub-agent share when `breakdown: true`.

### Interaction with other plugins

- The panel route uses Budget Officer's normalized `budget.sessions@1` metrics when the officer platform is present, compatible and fresh; otherwise it falls back to the local ledger and reports diagnostics in the `officer` field.
- Other plugins can write grants through the Cordis service `budgetWatch.grant`; this plugin only appends notices and never blocks requests or tools. If another budget-notice plugin is installed, both notice streams can appear; set `enabled: false` to silence this plugin's notices and auto grants while keeping its tools and panel.

### Customisation

- Open the settings section `预算看门狗` or call `GET/POST /api/budget-watch/config` to change the master switch, thresholds, notice channel, auto-grant amount, sub-agent handling, plan-model hints and debug diagnostics; values saved in `$DSH_HOME/budget-watch/config.json` override the bundle patch and apply to subsequent accounting and notices.
- `POST /api/budget-watch/grant` or `budget_register` registers a one-off grant that re-baselines from the current reading; `budget_register({ to: "subagents" })` pre-places a grant for future child agents. These operations take effect while the plugin is installed and enabled; `enabled: false` stops auto grants and notices, and `DSH_BUDGET_WATCH_OFFLINE=1` disables fetching new ratios.

## For developers

### Features and behavior

- **Budget basis**: direct-billed and plan models are both folded into miss-equivalent tokens: miss weighs 1, cache read, output and cache write are scaled by ratio. Direct-billed contributes to `weighted`, plan models to `quota`; their sum is compared with `granted`. Ratios come from `config.prices` first, then the models.dev cache, then `fallbackRatios` (default cache read 0, output 2, miss/write 1). `billed` is a billing reference only.
- **Model tools**: `budget_register({tokens, note?, to?, sessionId?})` registers a grant; every grant re-baselines from the current reading (no top-up), and an explicit registration clears the auto-grant round counters. `to: "subagents"` pre-places a one-time grant for later child agents; `tokens: 0` clears it. `budget_status({sessionId?})` is read-only and returns the session token clock, defaulting to the calling session or explicitly inspecting another ledger such as a child agent's.
- **Auto grant**: `autoRegister` defaults on; the first request of a new session silently registers `autoRegisterTokens` (default 100000); after exceeding the budget, two consecutive turns (turns, not steps) without a new `budget_register` trigger another automatic registration at the start of the next turn with a short notice. Sub-agent dry-round top-up is off by default (`autoRegisterSubagents: false`) and can be re-enabled; a sub-agent's first grant defaults to the larger of the parent session's remaining budget and `autoRegisterTokens` (`subagentStartFromParent: true`), and falls back to `autoRegisterTokens` when that switch is off.
- **Threshold notices**: `thresholds` defaults to `[0.6, 1.0]`; the first crossing of each threshold per session gets full wording (60% suggests compressing steps, 100% asks to stop file output and report), later crossings report position only. Sub-agents default to wording that asks the parent agent for a grant (`subagentWarnTarget: parent`); set it to `owner` to use the main Owner-facing wording instead. Notices are written only on `agent/request` into `developer/message` (`noticeChannel: context`) or `user/message` (`user`); `system` is not supported. A failed write leaves the threshold unmarked so the next step retries.
- **Manual grants**: `POST /api/budget-watch/grant {sessionId, tokens, note}` reuses the re-baseline path and marks a pending top-up; the next step injects `New grant resets the meter: ...` once and says not to call `budget_register` again. When the session has not started, the grant is stored as the auto-grant amount for its first request and no early notice is injected.
- **Grant provenance**: every grant entry carries `origin` (`auto` auto-grant, `manual-tool` model tool registration, `manual-ui` HTTP/service manual grant, `officer-sync` budget officer sync) and an optional `syncId`; the budget officer uses `origin` to detect manual grants for one-hop sync, and legacy ledgers without the field fall back to the `auto:` note prefix.
- **Metering**: observes the provider usage chunk on `llm/stream` (only calls carrying `sessionId`) and keeps one ledger per session. Sub-agent spend is passed through to the parent ledger (up the parent chain) and attributed to the direct child session; a parent's `budget_status({breakdown:true})` adds one line with the sub-agent share of used budget and a per-child breakdown, while the default output stays compact. Detects split vs inclusive usage semantics by additivity of `totalTokens` (±1 tolerance) and accepts `cacheReadTokens`, `prompt_tokens_details.cached_tokens`, `cache_read_input_tokens` aliases.

### Interfaces and configuration

- Model tools: `budget_register`, `budget_status`.
- `GET /api/budget-watch/panel` (optional `?session=<id>`; multiple ledgers without an identifiable session return `ambiguous-session`).
- `GET/POST /api/budget-watch/config` (whole-object patch; unknown keys rejected).
- `POST /api/budget-watch/grant` (manual grant).
- Cordis Service `budgetWatch.grant({sessionId, tokens, note?})` shares the manual-grant ledger semantics for controlled calls from other plugins.
- The panel route prefers Budget Officer normalized metrics from the officer platform `budget.sessions@1` section when present, compatible and fresh; otherwise it falls back to the local ledger and reports diagnostics in the `officer` field.
- Settings section `预算看门狗` (`settings.section`, id `dsh-budget-watch`, order 650); the session-header budget chip (`conversation.session.header.actions`, id `dsh-budget-watch-panel`, order -6) polls the panel route for the budget percentage and price-book status.

Bundle configuration (the `budget-watch` row in `cordis.patch.yml`):

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Master switch; off disables notices and auto grants, tools and panel remain |
| `thresholds` | `[0.6, 1.0]` | Notice thresholds (fraction of granted budget) |
| `noticeChannel` | `context` | `context`=`developer/message`, `user`=`user/message`; invalid values fall back to `context` |
| `remindUnregistered` | `false` | Remind once when no budget is registered but usage exists |
| `autoRegister` | `true` | Auto-grant switch |
| `autoRegisterTokens` | `100000` | Auto-grant amount (raw tokens) |
| `autoRegisterSubagents` | `false` | Auto top-up for sub-agents after overage; off by default |
| `subagentStartFromParent` | `true` | Sub-agent first grant uses max(parent remaining, auto-grant amount); off uses the configured amount only |
| `subagentWarnTarget` | `parent` | Sub-agent warning target: `parent` asks the parent agent to grant; `owner` keeps the main wording |
| `homeDir` | `$DSH_HOME` | Root for ledger and settings |
| `debugProbe` | `false` | Extra diagnostics |
| `planModelHints` | `["glm"]` | Model names containing these substrings use plan accounting |
| `planProviderHints` | `["token-plan", "-plan", "coding-plan"]` | Provider names containing these substrings use plan accounting |
| `prices` | built-in tier table plus `glm` subscription row | Price/ratio table (first matching prefix wins; longer prefixes first) |
| `defaultRates` | flash tier prices | Estimate for unattributed tokens, never zero |
| `fallbackRatios` | `{hit:0, miss:1, out:2, write:1}` | Ratios when no other ratio source exists |
| `timeFactors` | `{hit:1, miss:1, out:1}` | Time-of-day factors (affect ratios only) |
| `ratesUrl` / `ratesRefreshHours` | `https://models.dev/api.json` / `24` | Ratio source and cache TTL |

Web settings fields (`$DSH_HOME/budget-watch/config.json`, overriding the patch): `enabled`, `autoRegister`, `autoRegisterTokens`, `autoRegisterSubagents`, `subagentStartFromParent`, `subagentWarnTarget`, `thresholds`, `noticeChannel`, `remindUnregistered`, `debugProbe`, `planModelHints`.

### Storage and limits

- Ledger: `$DSH_HOME/budget-watch/<sessionId>.json`; one session resolves both `session-<uuid>` and bare `<uuid>` filenames, reusing an existing file and never splitting into a second ledger; the in-file `sessionId` is authoritative.
- Network: only an on-demand GET to `ratesUrl` for ratios (default 24 h cache at `$DSH_HOME/budget-watch/rates/rates-cache.json`); `DSH_BUDGET_WATCH_OFFLINE=1` disables all network access.
- No natural-language grant parsing; internal calls without `sessionId` (compaction, titles) are not counted; installing mid-session excludes earlier usage; retries may count usage more than once (overestimate direction); child agents keep their own ledgers and pass spend through to the parent ledger; the parent may still pass `sessionId` to inspect a child ledger directly.
- Without `session.id` and an explicit `sessionId`, both tools fail closed instead of writing a shared `unknown` ledger; `sessionId` accepts only letters, digits and `. _ : -`.

### Install and tests

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-budget-watch
dsh plugin --profile desktop add link:<absolute path to plugin>   # local source
```

node test/run.mjs          # RESULT budget-watch test: pass=137 fail=0
node test/run.mjs          # RESULT budget-watch test: pass=134 fail=0
node test/rates.test.mjs   # RESULT rates.test: total=20 failed=0
```

The main suite covers accounting ratios, threshold notices and channels, auto-grant turns, manual-grant notice, sub-agent warning wording/cold-start grant/pass-through and share/auto top-up switch, persistence and bad data, and panel chip output; the rates suite covers fetching, caching, majority-vote conflicts and offline mode.