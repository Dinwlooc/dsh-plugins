---
name: budget-analysis
description: Use when analyzing spend, quotas, budget control records, funding amortization or unit conversion for the host — tool routing for budget_officer_* and analysis criteria.
---

# Budget analysis

Load this skill before using any budget-officer tool; those tools are hidden from discovery until this skill is loaded.

## Tools

- `budget_officer_status`: read-only overview aggregating quota, cost, budget control records and funding amortization from linked plugins, with normalized values, source status and suggested installs.
- `budget_officer_convert`: preview a conversion of `amount` in `unit` (`CNY`, `USD`, `weightedTokens`, `rawTokens`) into a target plugin's native unit; returns estimation assumptions.
- `budget_officer_config`: `action="list"` / `"get"` inspect keys; `action="set"` writes one key of this plugin's own configuration.
- `budget_officer_patch`: declarative local patches — `list`, `validate`, `save`, `enable`, `disable`, `rollback`.

## Method

1. Start with `budget_officer_status` and read `issues` and source statuses before numbers: a stale or unavailable source is not zero spend.
2. Report figures with their unit and as-of time; keep currency and token figures separate unless `budget_officer_convert` supplies the conversion and its assumptions.
3. Compare quota, cost, budget control records and funding amortization by source; name the controller (budget-watch, budget-guard or cost-meter) behind each figure.
4. Use `budget_officer_convert` for what-if questions; state the unit conversion and estimation assumptions it returns.
5. Config and patch changes are writes: list first, change only what is needed, and never enable a patch without its matching `sha256`.
