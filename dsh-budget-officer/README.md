# @dinwlooc/dsh-budget-officer

[![license](https://img.shields.io/github/license/Dinwlooc/dsh-plugins.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)

**English** | [简体中文](README.zh-CN.md)

Budget Officer for DeepSeek Harness: read-only aggregation of plan quotas, balances and budget control records, with a linkage matrix, suggested installs, and preview/record of schemes from a unified budget input.

## Positioning

- Not a second cost meter and not a second blocker.
- Does not duplicate the context billing/classification calibers already linked by `dsh-cost-meter` and `dsh-context`; Budget Officer only reads the `dsh-cost-meter` ledger for budget governance.
- Does not scrape provider plan endpoints or store credentials.
- Prefers read-only records exposed by installed plugins; without linked data it estimates from local session records and price assumptions.
- Control schemes are preview/record only until the target adapter passes runtime contract tests; it does not claim to have written to the target plugin.

## Supported adapters

- `dsh-cost-meter`: reads `$DSH_HOME/storages/cost-meter/ledger.json` (including model cost cross-check) and `costMeter.getState()` (balance, plan quota, gateway quota; shows the reason when missing or disabled); the context billing caliber of dsh-context is linked by cost-meter itself and is not repeated here.
- `@dinwlooc/dsh-budget-watch`: reads each session's budget ledger; collection filters through `workspaceRegistry` first — drops archived sessions in `archivedSessionIds` and keeps only active sessions present in any workspace `sessionIds` (including the `session-` prefix variant) — then takes the top 30 entries and computes summary and anomalies.
- `dsh-gemini-quota`, `dsh-os-quota`: install probing and dedicated linkage/hard-control scaffolding.

## Antigravity quota linkage

- The frontend reads `dsh-antigravity-native`'s `/api/antigravity-native/quota` same-origin, reusing its existing `agy` configuration and login state without reconfiguring the gateway source in cost-meter; when quota is available it overrides Antigravity's state in the checklist and shows grouped remaining quota in the quota card.

## Peak/off-peak billing and time series

- Ledger costs come from cost-meter's per-call tiering (mixed peak/off-peak); the adapter outputs `pricingCaliber` and model `peakTiered/peakRatio`, and cross-check marks `peakAdjusted` within the peak/off-peak multiplier range.
- `daily` provides the last 30 days of per-day data (cost, API cost, tokens, call count); the frontend splits "daily usage trend" and "daily billing trend" into two bar charts; usage and cost cards occupy a full-width large panel (max height 760px), while budget control records and scheme cards share a row of small panels.

## Interfaces and configuration

- Model tools: `budget_officer_status`, `budget_officer_convert`, `budget_officer_config`
- HTTP routes: `/budget-officer/api/overview`, `/budget-officer/api/scheme/preview`, `/budget-officer/api/scheme/apply`, `/budget-officer/api/cli/terminal`, `/budget-officer/api/config`
- CLI login checklist: derives uninstalled/unlogged-in/unconfigured states and action commands for qwen, Antigravity ACP and other CLIs from `costMeter.getState()`; each frontend item offers "Open terminal", and the backend opens a persistent terminal via `ctx.terminals.spawn` (registered in the sidebar and persistent terminal registry by the terminal-panel of `@deepseek-ai/dsh-experimental-terminal-bundle`), which the assistant can take over with `terminal_list`/`terminal_send` and the user can take over and hand back. Under PTC the root tool only directly exposes `run_code`, so `terminal_open` calls cannot appear directly.
- Frontend entry: in-session "Budget Officer" tab and the Harness left-side "Budget Officer" panel.

## Storage and boundaries

- Control scheme state is written under `$DSH_HOME/budget-officer/`; other data is read-only aggregation from mounted plugins and session records.
- No provider credentials are persisted; `dsh-cost-meter`, `dsh-antigravity-native` and other linked plugins own their own storage and credentials.

## Install and tests

Install the local bundle with `dsh plugin --profile desktop add link:<absolute path to plugin>`.

```sh
node test/run.mjs
```
