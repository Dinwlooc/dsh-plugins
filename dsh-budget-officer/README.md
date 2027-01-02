# @dinwlooc/dsh-budget-officer

[![npm](https://img.shields.io/npm/v/@dinwlooc/dsh-budget-officer.svg)](https://www.npmjs.com/package/@dinwlooc/dsh-budget-officer)
[![license](https://img.shields.io/npm/l/@dinwlooc/dsh-budget-officer.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

**English** | [简体中文](README.zh-CN.md)

## For users

### Overview

Budget Officer for DeepSeek Harness: read-only aggregation of quotas, costs, session budget ledgers and funding amortization, with a linkage matrix, suggested installs and advisory control-scheme switching. It does not scrape provider plan endpoints, store credentials, duplicate dsh-cost-meter billing calibers or act as a second blocker.

### Out of the box

- The Budget Officer UI gives a read-only overview that aggregates quotas, costs, session budget ledgers and funding amortization from linked adapters, with a linkage matrix, suggested installs, advisory control-scheme switching and an anomalies card; model tools `budget_officer_status`, `budget_officer_convert`, `budget_officer_config` and `budget_officer_patch` expose the same view, configuration and local patch channel.
- With no extra configuration it reads linked plugins when present and degrades safely when they or their CLIs are absent; it never stores credentials, scrapes provider plan endpoints, duplicates cost-meter billing or blocks requests.
- **Unverified feature notice:** granting session budgets from this panel is not yet verified; do not use the per-session grant form or `POST /budget-officer/api/grant` for now. Other read-only aggregation and configuration features are unaffected.

### Interaction with other plugins

- Links to `dsh-cost-meter` (local ledger and `costMeter.getState()`), `@dinwlooc/dsh-budget-watch` (per-session ledgers filtered by workspace activity; grants forwarded through the `budgetWatch.grant` service, falling back to loopback HTTP with a reported degradation); `dsh-os-quota` 0.2.6 failed the field test and was removed from the linkage matrix; its frontend also reads `/api/antigravity-native/quota` same-origin.
- It is read-only toward linked plugins except explicit compatibility actions and budget-watch grants; it publishes the `officerPlatform` service and `GET /budget-officer/api/read-model` for other plugins. Suggested installs are informational only and never installed automatically; control-scheme switching stays advisory until an adapter reports a runtime-writable contract.

### Analysis skill

- Ships `skills/budget-analysis/SKILL.md` and copies it to `$DSH_HOME/skills/budget-analysis/SKILL.md` when absent or stale; whether discovery of this officer's tools is gated by that skill is a deployment-configuration choice.

### Customisation

- Use `budget_officer_config` (`list`/`get`/`set`) or `GET/POST /budget-officer/api/config` to change currency, rate, refresh interval, conversion policy, weighted token pricing, watched plugins, pricing catalog fetch and funding plans; configuration persists at `$DSH_HOME/budget-officer/config.json`.
- **Unverified — do not use temporarily:** per-session grants use the session row form or `POST /budget-officer/api/grant`, accepting units such as `1M` or `100 CNY`; funding plans support aliases, monthly refresh anchors, discount factors and contiguous segments; control schemes are previewed/applied through `/budget-officer/api/scheme/preview` and `/apply`; optional calibration probing (`POST /budget-officer/api/probe` or the panel button) is available only when a logged-in supported CLI exists and rejects incomplete results; all POST routes require same-origin requests.

## For developers

### Features and behavior

- Linked adapters: `dsh-cost-meter` reads the local ledger and `costMeter.getState()` (balances, plan quota windows, gateway quotas, pricing cross-check); `@dinwlooc/dsh-budget-watch` reads per-session budget ledgers filtered by workspace activity; `dsh-budget-guard-plugin` reads snapshot v2 read-only. `dsh-os-quota` is excluded from the matrix after failing the field test. The frontend reads `/api/antigravity-native/quota` same-origin and degrades silently when absent/404; stale cached quotas neither feed hints nor suppress anomalies.
- Session budget grants: each session row under Session budget control status expands into a grant form; amount inputs accept plain numbers or unit suffixes such as `1M`, `500k`, `100 CNY`, `50 USD`, `1M weightedTokens`; explicit input units override the unit selector. Grants check budget-watch installation/compatibility through the compatibility layer and are forwarded through Budget Officer's `/budget-officer/api/grant`.
- Control schemes: `soft-budget-watch` (weightedTokens, warn-only) and `hard-budget-guard` (CNY, session hard-stop preview) are recorded in `$DSH_HOME/budget-officer/schemes.json`; switching is advisory until an adapter reports a runtime-writable contract.
- Usage and cost: reads cost-meter daily rows and model cross-check; for antigravity sessions it prefers per-model real tokens from `session_projcache` `antigravityNativeTurnUsage` (falling back to `antigravityNativeUsage.totals` with ledger-day weighting for cross-day sessions, and explicitly degrading on missing/corrupt/empty projections), correcting `daily.models/tokens/cost`, `topModels` and funding events. Daily billing DNA bars split each day by model cost with stable family colors (same family shares hue/saturation and differs only by a lightness ladder), and the legend groups same-family models together; per-segment minimum height shrinks with bar height to avoid clipping the last model in short bars. Clicking a model item (including other/unknown) in the DNA legend toggles its visibility, recalculating bar heights, y-axis max and tooltips from visible segments while preserving hidden state across view/caliber switches (virtual assumed/scheduled legend items are display-only).
- Funding amortization: optional plan cards edit name, price, currency, start/end dates, cycle days, refresh days, monthly refresh day (`refreshAnchorDay`), rotation hour, shared flag, per-window percentage overrides, optional single-segment `discountFactor` (`0 < f <= 1`) or multi-segment `segments` (`[{startAt,endAt,discountFactor,windowQuotaCny?}]` with explicit ISO8601 timezone offsets, half-open `[startAt,endAt)` intervals, contiguous end-to-end, optional positive full-month quota face value `windowQuotaCny`, mutually exclusive with `discountFactor`), provider/model prefixes and note. Optional `refreshAnchorDay` (integer `1..31`, local calendar) resets windows monthly on that day at `00:00` (ending the prior window the day before; e.g. `15` resets on the 15th and ends on the 14th), with the first window ending at the anchor day of the month after `startAt`; when absent it falls back to fixed `refreshDays`. Provider matching uses exact top-level `providerAliases` mappings (`Record<string,string>`, default `{}`; e.g. `{"legacy-provider":"canonical-provider"}`) with no implicit provider renaming. When an explicit discount factor applies to an event, amortization runs in one step as `amortized = panelCost × discountFactor` with `usedPctSource = "discount-rate"`. Optional `modelDiscountFactors` maps lowercased model prefixes to factors in `(0, 1]`; the longest matching prefix overrides the active discount factor or segment factor for that event, and a default `discountFactor` or non-empty `segments` is required. Optional `modelMultipliers` maps model prefixes to positive quota-consumption multipliers relative to the default model; the effective factor is the active default or segment factor × multiplier, and absolute `modelDiscountFactors` overrides take precedence. Optional `probeModels` maps model prefixes (or `*`) to provider CLI model ids for per-model calibration. The plan card editor edits model factors, calibration models, per-window percentages and segments as structured rows instead of raw JSON. When `windowQuotaCny` is set on segments, each window's cash base is `A_w = Σ (segment quota share × discountFactor)` (falling back to the default allocation when absent), and a single-day expiry tail window allocates no new quota. Explicit `windowUsedPct` overrides also apply to `discount-rate` plans: given `p = windowUsedPct[wStart] / 100`, `self_w = A_w × p` (split proportionally by `rawSelf`) and `scheduled = A_w × (1 - p)`. Per-plan `cashVarianceCny` and top-level `totalCashVarianceCny` disclose the informational difference between paid `price` and the window-quota converted cash base (not an error). Source priority is `discount-rate` > `windowUsedPct` > `quota-pricing` > `quota-calibration` > `uncalibrated`. Without an explicit discount factor, each refresh window allocation = priceCny × span / cycleDays; rotation hour is interpreted in the local timezone, usage events at or after it are assigned to the next window, and same-day post-rotation usage still enters the current window and renders on its calendar day. With a known self-use percentage (per-window override, probe-written quotaTotal/quotaValueCny or listed-price quota ratio) matched model costs scale in real time; listed prices come from the fetched-and-cached models.dev catalog (failures or empty tables keep the previous cache and report the error), and `quota-pricing` is used only when every token-bearing event in the window has a listed price, otherwise it falls back to panel-equivalent calibration. After a window closes, its remaining allocation is spread evenly across all calendar days `[wStart..wEnd]` (including zero-call days) as scheduled recognition blocks, conserving the window total (open windows book no virtual scheduled recognition). Each `scheduledBlocks` entry carries window provenance metadata (`windowStart`, `windowEnd`, `windowSpan`, `windowScheduledCny`), shown in DNA segment tooltips when `windowSpan > 1`. This spreading is enabled by default with no extra config switch; hiding recognition blocks hides all spread scheduled segments as well as assumed self-use. The discount rate = (original - discounted) / original. Without calibration only the current open window participates in assumed self-use: treating the quota consumed this window as all yours, the assumed amount is window allocation × consumed ratio, distributed over the window's days in proportion to matched model panel costs and marked as assumed (excluded from real self amortized totals and discount rate); closed windows book only scheduled blocks. Hiding recognition blocks hides both assumed self-use and scheduled blocks, leaving real self-use only. Existing configs are not rewritten automatically, new fields are off/absent by default, and removing them falls back immediately to the previous behavior.
- Linkage matrix and suggested installs: the matrix shows linked adapters with localized role, capability, state (`running` / `installed, disabled` / `not installed`) and compatibility badges. `dsh-budget-guard-plugin` is now a read-only compatibility adapter (validates the 0.5.x contract and summarizes snapshot v2 cost/shadowCost) instead of a duplicated standalone suggestion; suggested installs remain filtered by `watchedPlugins` and recommend `dsh-context` by default: it is linked by cost-meter for finer usage and cost detail based on context composition, while Budget Officer does not link it directly.
- Linkage maturity and origin: every adapter descriptor is normalized through the shared kit with `maturity` (`stable` default), `origin` (`builtin` default) and optional `maturityNote`, and these fields flow into the read model and linkage data; the panel renders localized “Experimental linkage” and “Local patch” badges from those fields rather than hardcoded plugin names.
- Plugin changelog: the package ships `changelog.json` (`dsh-officer-kit/changelog@1`), exposes it as the `officer.changelog` read-model section and through `GET /budget-officer/api/changelog` (`{ ok: true, section }`), and renders a collapsible plugin-changelog card in the panel; missing or invalid changelog files degrade to a `DiagnosticIssue` in the top-level issues without blocking overview.
- Patch channel: the declarative local patch channel (`dsh-officer-kit/patch@1`) is wired in with `patchesEnabled` defaulting to true; patches live under `$DSH_HOME/budget-officer/patches/`, stay disabled until enabled with a matching sha256, and are exposed through the `budget_officer_patch` model tool, `patch-enable`/`patch-disable`/`patch-rollback` actions, the `officer.patches` read-model section and the panel patches card; enabled patches join the adapter list with `origin:'patch'` and `maturity:'experimental'`, while bad patches are quarantined with a `DiagnosticIssue`.
- **Budget sync:** budget-watch grant entries carry `origin` (`auto` / `manual-ui` / `manual-tool` / `officer-sync`) and `syncId`. The budget officer detects manual grants after a grant, on its polling tick and via `POST /budget-officer/api/sync`, converts and pushes them to the other controller through the adaptation layer (guard via the `/budget` command channel or loopback `workbench/action`), and publishes a `budget.sync` read-model section; automatic grants follow only the active master scheme; short-window conflicts resolve by `syncConflictPriority`; sync is amount-only (weighted tokens are treated as a money-equivalent unit, converted to CNY via `weightedPriceCnyPerMillion`; guard's raw-token dimension is cleared and guard token-only budgets are never converted back); propagation is one-hop to avoid loops; legacy raw-token caps are auto-repaired to amount-only while preserving an unlocked state, and sessions with configured prices plus historical unknown-model shadow are repriced via guard's `/budget reset-snapshot`; when guard is disabled its stale snapshots are ignored as both sync and price-assist sources; an unlocked guard session is skipped and never re-locked.
- **Model price assist:** when `dsh-budget-guard` reports unknown (unpriced) models, the budget officer resolves them from its own pricing catalog (models.dev cache) via `guardPriceAssistProviderHints`, converts to CNY/1M `input_miss`/`input_hit`/`output` (peak equals offpeak to match the officer's estimate basis), and writes guard's `local-prices.json` through the adaptation layer calling guard's official `POST /dsh-budget/prices/save` with hot reload; already configured models are recorded in the price-assist ledger and not rewritten, and ambiguous multi-provider prices produce only a diagnostic.; when host admission rejects loopback HTTP the adaptation layer falls back to an atomic merge into guard's official `local-prices.json` (existing entries preserved; effective at guard's next load)
- CLI compatibility actions: derives uninstalled/unconfigured CLI states from `costMeter.getState()` and dispatches compatible configuration actions through `/budget-officer/api/action`.
- Controller layering and overlap notice: the read model adds `budget.controllers` (`dsh-budget-officer/budget.controllers@1`). `dsh-budget-guard-plugin` is the per-session hard cap (shadowCost protection), `@dinwlooc/dsh-budget-watch` is the advisory/pass-through/reverse-link watchdog, and enabling both emits `overlap=true` with a `singleMaster` recommendation rather than an issue; `dsh-os-quota` 0.2.6 failed the field test (Infinity rejected as not lossless JSON) and was removed from the no-longer-offered matrix and scheme list.
- Anomalies: budget overruns, threshold crossings and plan errors render as a collapsible card with localized messages.
- Footer: acknowledges `dsh-context` for sidebar/main-panel layout reference.
- Configuration: `budget_officer_config` supports `list/get/set` and persists to `$DSH_HOME/budget-officer/config.json`.
- Integration platform and data channel: inlines `shared/officer-kit`; registers the read-only `officerPlatform` service and `GET /budget-officer/api/read-model` exposing versioned `budget.sessions/usage/pricing/funding/adapters/issues` sections; overview and model tools carry tri-party `issues`; grants prefer the `budgetWatch.grant` Cordis service and only fall back to loopback HTTP with a reported degradation.

### Interfaces and configuration

**Model tools**

| Tool | Parameters | Returns |
|---|---|---|
| `budget_officer_status` | none | full overview snapshot |
| `budget_officer_convert` | `amount`, `unit`, optional `schemeId` | converted target-native and display values |
| `budget_officer_config` | `action`: `list` / `get` / `set`; `key`, `value` | config keys or updated key |

**HTTP routes**

| Route | Method | Purpose |
|---|---|---|
| `/budget-officer/api/overview` | GET | overview snapshot |
| `/budget-officer/api/scheme/preview` | POST | preview unified-input conversion for a scheme |
| `/budget-officer/api/scheme/apply` | POST | record active scheme |
| `/budget-officer/api/action` | POST | dispatch compatibility action |
| `/budget-officer/api/probe` | POST | run a manual calibration probe for a funding plan |
| `/budget-officer/api/config` | GET/POST | list or set configuration |
| `/budget-officer/api/grant` | POST | forward a session budget grant to budget-watch after compatibility checks |
| `/budget-officer/api/sync` | POST | run one cross-controller budget sync tick manually |
| `/budget-officer/api/price-assist` | POST | run one guard price-assist tick manually |

**Configuration keys (defaults)**

| Key | Default | Description |
|---|---|---|
| `enabled` | `true` | plugin enable switch |
| `displayCurrency` | `CNY` | display currency (`CNY` or `USD`) |
| `cnyPerUsd` | `7.2` | CNY per USD |
| `refreshIntervalSec` | `60` | refresh interval |
| `conversionPolicy` | `estimate` | conversion policy (`estimate` or `conservative`) |
| `weightedPriceCnyPerMillion` | `2` | CNY per 1M weighted tokens |
| `weightedRatios` | `{hit:0, miss:1, out:2, write:1}` | weighted token ratios |
| `watchedPlugins` | `[dsh-cost-meter, @dinwlooc/dsh-budget-watch, dsh-context]` | packages watched for suggestions/probes |
| `enableModelsDev` | `true` | allow models.dev price catalog fetch |
| `pricingCacheTtlMs` | `86400000` | price catalog cache TTL in milliseconds |
| `pricingFetchTimeoutMs` | `15000` | price catalog fetch timeout in milliseconds |
| `crossCheckDeltaPct` | `50` | ledger vs listed-price cross-check tolerance in percent |
| `providerAliases` | `{}` | exact legacy-to-canonical provider mapping (`Record<string,string>`, e.g. `{"legacy-provider":"canonical-provider"}`); no implicit provider renaming |
| `fundingPlans` | `[]` | funding amortization plan cards; optional `refreshAnchorDay` (integer `1..31`, local calendar monthly reset, off by default), `discountFactor` (`0 < f <= 1`) or contiguous half-open `segments` (`[{startAt,endAt,discountFactor,windowQuotaCny?}]`, mutually exclusive with `discountFactor`, off by default), optional `modelDiscountFactors` (model prefix to factor in `(0, 1]`, requires default `discountFactor` or `segments`), optional `modelMultipliers` (model prefix to positive multiplier relative to the default factor), optional `probeModels` (model prefix or `*` to CLI model id) |
| `probe` | `{ timeoutMs: 60000, refreshWaitMs: 1500, noiseFloor: 1e-9, bucketToleranceDays: 1, costConfirmRatio: 2, calibrationRatioLimit: 5, dailyLimit: 10, historyLimit: 20, maxOutputTokens: 16, minimalPrompt: "Reply with OK only. Do not use any tools.", antigravityCli: "agy", antigravityModel: "gemini-4-neon-low", qianwenCli: "qianwen" }` | probe timeout, refresh wait, noise floor, bucket tolerance, cost confirm ratio, daily limit, history size, minimal output, fixed prompt and third-party CLI names |
| `patchesEnabled` | `true` | enables the declarative local patch channel; each patch still requires a matching sha256 to be enabled |
| `syncEnabled` | `true` | enable cross-controller sync for manual grants (push + platform update) |
| `syncIntervalSec` | `10` | background sync tick interval (5..3600 seconds) |
| `syncConflictWindowMs` | `20000` | short-window conflict check for manual grants (ms) |
| `syncConflictPriority` | `auto` | conflict winner: `auto` uses the active scheme, or `budget-watch` / `dsh-budget-guard` |
| `syncToBudgetWatch` | `true` | allow syncing into budget-watch |
| `syncToBudgetGuard` | `true` | allow syncing into dsh-budget-guard |
| `syncLocalHost` | `''` | loopback host for background guard writes (empty = last inbound request port) |
| `guardPriceAssist` | `true` | resolve unpriced guard models from the officer's own catalog |
| `guardPriceAssistIntervalSec` | `60` | price-assist tick interval (10..3600 seconds) |
| `guardPriceAssistMaxModels` | `20` | maximum models configured per tick (1..100) |
| `guardPriceAssistProviderHints` | `{deepseek:deepseek, gemini:google, glm:zhipuai, qwen:alibaba}` | model prefix to provider hint map used for catalog matching |

### Storage and limits

- Configuration, active scheme, probe history and price-catalog cache persist under `$DSH_HOME/budget-officer/`; probe and ledger data remain owned by linked plugins. Existing configurations are never rewritten automatically; `providerAliases`, `refreshAnchorDay`, `discountFactor`, `modelDiscountFactors`, `modelMultipliers`, `probeModels`, `segments` and `windowQuotaCny` are disabled/absent by default, and deleting them rolls back to the previous behavior.
- The price-assist ledger lives at `$DSH_HOME/budget-officer/price-assist.json`; the officer writes guard prices through guard's official `POST /dsh-budget/prices/save` route, falling back to an atomic merge into guard's `local-prices.json` when HTTP is unavailable (existing entries preserved), and never writes guard snapshots.
- The plugin never stores provider credentials; probes authenticate through the locally logged-in CLI and its environment variables, and it never writes to linked plugins except through explicit compatibility actions or budget-watch's grant route.
- All POST routes validate Origin against Host; missing or failing third-party programs degrade safely while keeping other features. Windows (cmd wrappers resolved with quoted arguments preserved) and POSIX platforms are supported; Linux/macOS are not yet verified on real machines.
- Suggested installs are informational only and are never installed automatically.
- Control scheme switching is advisory until a target adapter reports a runtime-writable contract.

- Calibration probe: the “Calibrate probe” button sends `POST /budget-officer/api/probe` (payload `{ planName?, provider? }`). It uses the locally logged-in CLI to send one fixed minimal request (no tools, minimal output, never auto-retried on timeout), compares the remaining fraction of the same quota bucket before and after (same resetTime, Δused above the noise floor), and writes the window-equivalent CNY as `quotaTotal=100` and `quotaValueCny=window equivalent/100`. When `probeModels` (or a `models` request payload) is present it probes each configured model sequentially and writes `discountFactor = window allocation / window equivalent` (`*` to the default `discountFactor`, other prefixes to `modelDiscountFactors`), reporting each model's window value and factor; otherwise the legacy `quotaTotal`/`quotaValueCny` write is kept. Buckets (5h/7d/30d) are matched to the plan refreshDays (closest match; no match is rejected). Only one probe runs at a time; a missing CLI, timeout, auth failure, too-small delta, resetTime change, unavailable cost, lock conflict or half-filled calibration is rejected without writing partial fields. History keeps the last 20 attempts (including failures) without credentials or prompt text; no provider HTTP endpoints are scraped, and a missing third-party CLI degrades safely.


### Installing and testing
```bash
dsh plugin --profile desktop add link:<absolute path to this directory>
dsh plugin --profile desktop add @dinwlooc/dsh-budget-officer@0.2.1
```

```bash
node dsh-budget-officer/test/run.mjs
# RESULT budget-officer test: pass=45 fail=0 (split core and compat layers)
```
