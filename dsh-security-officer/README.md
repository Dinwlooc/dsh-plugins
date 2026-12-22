# @dinwlooc/dsh-security-officer

[![npm](https://img.shields.io/npm/v/@dinwlooc/dsh-security-officer.svg)](https://www.npmjs.com/package/@dinwlooc/dsh-security-officer)
[![license](https://img.shields.io/npm/l/@dinwlooc/dsh-security-officer.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)

**English** | [简体中文](README.zh-CN.md)

## For users

### Overview

A plugin security officer for DeepSeek Harness: read-only capability auditing as the foundation, giving the operator ecosystem status and host runtime health, and performing one-call full scan, update and unified checks through the host plugin manager (comprehensive security update). Capability auditing follows and extends the dsh-xray approach: it scans installed plugin sources and marks where five classes of sensitive touchpoints appear — network, subprocess/shell, filesystem, environment variables and dynamic code evaluation. A hit only means the pattern appears in source; it is heuristic evidence, not a verdict that the plugin is malicious. The plugin never executes scanned code and never modifies scanned plugins; version lookup and installation are always delegated to the host `pluginManager` service.

### Out of the box

- The Security Officer home page (conversation tab and Harness-level main-column panel) shows the ecosystem pulse gauge, capability distribution, host health, full plugin inventory, security integration matrix, weighted risk scores and capability findings, with Refresh, Scan updates and Comprehensive update actions.
- Model tools `security_audit`, `security_officer_update` (`scan`/`update`/`check`/`full`), `security_officer_config` and `security_officer_patch` report read-only capability findings and host status, perform unified checks, delegate version lookup/update to the host plugin manager, and manage declarative local patches; the plugin never executes scanned code or modifies scanned plugins directly.

### Interaction with other plugins

- Scans installed plugins (profile dependencies with a `dsh` field, or explicit paths) across `network`, `shell`, `fs`, `env` and `eval`; findings are heuristic pattern hits, not a verdict, and comments/strings/tests may trigger them.
- Integrates security plugins through provider-neutral adapters: `dsh-plugin-airlock` reports (pending decisions with Rescan/Approve & enable RPC actions, abnormal conditions), `dsh-score` scores and `@toryn899/dsh-plugin-trust` trust reports; the frozen `dsh-cert-mcp` with a single self-assessed record is intentionally not a supported linkage; incompatible adapters degrade to interface mismatch. Updates run through the host `pluginManager` and may return `restart-required`; Git bundles are marked `needs-spec` and not auto-updated. It also publishes `GET /security-officer/api/read-model`, `GET /security-officer/api/changelog` and the `officerPlatform` service; POST update requires same-origin requests. The trust linkage is marked experimental; adapters carry maturity/origin badges (`experimental` linkage, local patch) and patch adapters render their own localized display text instead of name-specific branches.

### Customisation

- Use `security_officer_config` (`list`/`get`/`set`) or edit the persisted `$DSH_HOME/security-officer/config.json` to change `enabled`, `patchesEnabled`, scan limits (`maxFiles`, `maxFileBytes`, `maxDepth`, `maxHitsPerCategory`), `categories`, `scanExtensions`, `profile`, `includePrerelease`, automatic check TTL, `riskWeights` and `watchedPlugins`; persisted values override plugin config and defaults, and profile environment variables are read at scan time.
- Use the UI actions or `POST /security-officer/api/update` with `{action}` to run scan/update/check/full (same-origin enforced), `security_officer_update` similarly, and `enabled=false` makes `security_audit` return a disabled result without scanning. These controls are effective while the plugin is installed; version updates still depend on the host plugin manager and restart/HMR state.

## For developers

### Features and behavior

- Capability audit: by default scans profile dependencies carrying a `dsh` field; explicit package directories can be passed instead. Five categories: `network`, `shell`, `fs`, `env`, `eval`; skips `node_modules` and dot-prefixed entries.
- Comprehensive security update: `security_officer_update` supports `scan` (uses host `listBundles`/`listVersions` to find compatible stable updates), `update` (scans then applies each update through host `updateBundle`), `check` (local unified checks only) and `full` (scan → update → unified checks).
- Version choice: skips incompatible, deprecated and (by default) prerelease versions; Git bundles are reported as `needs-spec` and are not updated automatically.
- Unified checks: capability-audit findings, host bundle health (count, enabled, missing, load errors), the full bundle inventory (installed, enabled, official, update-eligible and error state; classified into official, npm author and local source groups with collapsible frontend sections), plugin runtime health (internal Cordis fiber states and transition history) and watched security-plugin integration status. The security officer covers every plugin, not only security plugins.
- Dual-entry home page: keeps the conversation view tab “安全官 / Security Officer” under the title bar (fills the conversation content area without covering the composer) and also ships as a Harness-level global panel with a left-sidebar entry mounted in the main column. Both entries render the ecosystem pulse gauge, capability distribution bars, host health, full plugin inventory, security integration matrix and capability findings, with Refresh, Scan updates and Comprehensive update actions. The main-column entry uses a dedicated layout class for the main-panel container. Findings are collapsible capsules whose expanded rows list match locations and risk types; side-by-side panels share equal height and scroll internally; the full plugin inventory card is collapsed by default with status statistics in its header and its source groups are also collapsed by default; the DeepSeek Harness core release-notes card collapses as a whole and shows only whether the current version is latest by default.
- Weighted risk scores: the backend computes uncapped weighted risk points by capability category and splits them across two gauges. Low risk covers filesystem, environment and local/update-source network; high risk covers shell, dynamic evaluation, remote/unknown network and host errors. Every weight is configurable through `riskWeights`, and the result is returned with unified checks so the frontend only renders it.
- Progressive loading and event-driven refresh: `overview` returns local checks and any cached version scan immediately while version lookup continues in the background and is reported as `versionScan.pending`. The frontend first renders the last overview cached in the browser and refreshes in the background, subscribing to the `/security-officer/api/events` SSE stream and reloading when a background version check completes or the host plugin inventory changes (`plugin-manager/changed`), with no polling. Automatic version checks trigger on first read and host inventory changes. Update scans check npm-sourced bundles first and report progress row by row, deferring official/local bundles; successful full/bulk updates clear the corresponding update markers without a manual rescan.
- Pending decisions and abnormal conditions: reports from `dsh-plugin-airlock` and other security plugins are split into two groups. Disabled installed plugins awaiting activation appear under Pending decisions with centralized Rescan and Approve & enable actions through the Airlock connection RPC. Already-enabled plugins that Airlock still flags for an incomplete scan or alert appear separately under Abnormal conditions with a Rescan action, so they do not remain in the pending-decision list after activation. `@toryn899/dsh-plugin-trust` review states use its route actions instead of RPC: Mark reviewed sends `POST /plugin-trust/review` with `{ reviewed: true }`; only unreviewed or stale-review items enter the pending-decision or abnormal-condition windows, while reviewed but disabled plugins stay out of both windows. Client-side decision actions only post to same-origin local paths.
- Integration matrix and suggested installs: the matrix brings captured data from monitoring, scanning and scoring tools into one view: `dsh-plugin-airlock` reads its latest report to show scanner readiness/missing list, latest scan result and build plan; `dsh-score` reads the score storage domain for the latest score, shows five-dimension snapshots (install, maintenance, documentation, security, compliance) beside matching inventory rows, and surfaces repair hints when dsh-score's required CLI (gh/npm) is missing or unusable; `@toryn899/dsh-plugin-trust` reads its persisted trust report (last-report.json), shows risk and review state on matching inventory rows, and summarizes high-risk, undeclared, pending-review and contract counts in the integration node; its extra scan findings are merged into the capability audit findings window and metric cards, deduplicating same-scope hits (shell/exec, network, fs, env) while showing declaration status and extra credential, session, process and DOM findings; `dsh-cert-mcp` is frozen and ships only a single self-assessed registry record, so it is intentionally not a supported linkage. `dsh-defend` and `dsh-dashcam` have no linkage and are listed only under suggested installs (`dsh-defend`'s own feature details need not be centralized by the officer). Matrix nodes explain their own function and the officer's linkage on separate lines; suggested items show function only; unverified or unrecommended plugins are no longer watched by default. Core checks and the frontend consume only the generic adapter contract (`capability`, `collector`, `actions`, `provider`, and so on) without branching on plugin names: adapters normalize decision/anomaly signals into provider-neutral entries carrying `provider` and `actions`, the frontend renders buttons from the action list and calls the RPC method each action declares, and replacing a linkage candidate with similar behaviour only requires registering the new candidate in the descriptor table and providing its collector, with no core or frontend changes. Every linkage passes adapter compatibility checks (tool surface, service methods and data contract); incompatible adapters are marked as interface mismatch and degrade to unavailable data.
- Risk-coloured audit chips: capability categories are coloured by risk band; high risk (network, shell, dynamic evaluation) is red while low risk (filesystem, environment) stays yellow. Network egress is split into local, intranet, common industry domains, update sources, remote and unknown with individual counts; local, intranet, common domains and update sources count as low risk, remote and unknown as high risk.
- Integrated DeepSeek Harness release notes: absorbs the local release-notes capability and clearly tracks DeepSeek Harness core release notes rather than this plugin's own. `GET /security-officer/api/release-notes` returns the latest release notes, versions behind, risk-update counts and per-bullet risk markers; the latest release entry is retained even when up to date or when intermediate versions are absent.
- Plugin changelog: ships `changelog.json` (`dsh-officer-kit/changelog@1`) recording compatibility rotations and user-facing changes. `GET /security-officer/api/changelog` returns `{ ok: true, section }` and the read model exposes the `officer.changelog` section; a missing or invalid file degrades with a DiagnosticIssue. The frontend renders `officerShell.ChangelogCard` titled "Plugin changelog", shown separately from the DeepSeek Harness release-notes card.
- Declarative local patch channel (Phase 1): global `patchesEnabled` defaults to `true`, while each saved patch stays disabled until explicitly enabled with its matching `sha256`; patches live in `$DSH_HOME/security-officer/patches/<id>.patch.json` with state in `state.json`. Only declarative JSON sources under `dsh-home`/`profile-dir`, read-only projection metrics/signals, manual commands and https links are accepted; executable JS, routes/RPC write actions and overriding built-in adapters are rejected. Bad or out-of-root patches are quarantined with `layer: patch` DiagnosticIssues. Patch adapters enter the integration list as `origin: patch`, `maturity: experimental` entries with metrics/summary/manual actions and localized display text, and the read model adds the `officer.patches` section. security-officer is currently the only adopter of this channel; executable JS remains Phase 2 and requires explicit Owner authorization. The `security_officer_patch` tool supports `list|validate|save|enable|disable|rollback`; `POST /security-officer/api/action` accepts `patch-enable`/`patch-disable`/`patch-rollback` with `params` `{ id, sha256 }` under same-origin checks.
- Acknowledgments row: the footer credits `dsh-xray 0.11.0 [source for capability-audit and runtime-health ideas]` and `dsh-context [reference for sidebar/main-panel frontend styles and layout]`.
- Configuration surface: `security_officer_config` supports `list/get/set` and persists to `$DSH_HOME/security-officer/config.json`.
- When `enabled=false`, `security_audit` returns a disabled result without scanning files.

### Interfaces and configuration

**Model-facing tools**

| Tool | Parameters | Returns |
|---|---|---|
| `security_audit` | `paths?`, `categories?`, `maxFiles?` | `{ok, schema, capturedAt, scope, summary, plugins, warnings, issues}` |
| `security_officer_update` | `action`: `scan` / `update` / `check` / `full` (default `scan`) | `{ok, schema, action, capturedAt, scan?, updates?, checks?, issues}` |
| `security_officer_config` | `action`: `list` / `get` / `set`; `key`, `value` | `{ok, keys, issues}` or `{ok, key, value, source, issues}` |
| `security_officer_patch` | `action`: `list` / `validate` / `save` / `enable` / `disable` / `rollback`; `patch`, `id`, `sha256` | `{ok, action, ..., issues}`; validate/save return the patch `sha256`, enable requires it |

**HTTP routes**

| Route | Method | Purpose |
|---|---|---|
| `/security-officer/api/overview` | GET | Unified checks, quick-action descriptors, tri-party `issues` and the latest update-action summary |
| `/security-officer/api/read-model` | GET | Versioned read-only read model (`dsh-officer-platform/read-model@1`) with `security.*`, `officer.changelog` and `officer.patches` sections, also exposed through the `officerPlatform` service |
| `/security-officer/api/changelog` | GET | Plugin changelog section (`dsh-officer-kit/officer.changelog@1`); returns `{ ok: true, section }` |
| `/security-officer/api/action` | POST | Body `{ actionId, params? }`; runs refresh/scan/check/full and patch-enable/patch-disable/patch-rollback, requires same-origin `Origin`/`Host`, returns an `ActionResult` with `issues` |
| `/security-officer/api/update` | POST | Body `{action}`; runs `scan`/`update`/`check`/`full`, requires same-origin `Origin`/`Host` (403 otherwise), and returns the result with `issues` |

**Configuration keys (defaults)**

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Master switch for `security_audit` |
| `patchesEnabled` | `true` | Enable the declarative local patch channel; individual patches remain disabled until explicitly enabled with their matching sha256 |
| `maxFiles` | `400` | Maximum source files read per package (1–5000) |
| `maxFileBytes` | `1048576` | Skip files larger than this many bytes (256–10485760) |
| `maxDepth` | `6` | Maximum directory depth below the package root (0–12) |
| `maxHitsPerCategory` | `5` | Maximum hit files recorded per category (1–100) |
| `categories` | `["network","shell","fs","env","eval"]` | Category subset to scan |
| `scanExtensions` | `[".js",".cjs",".mjs",".ts"]` | File extensions treated as source |
| `profile` | `""` | Profile name to scan when environment variables do not select one |
| `includePrerelease` | `false` | Whether update selection allows prerelease versions |
| `updateCheckTtlSeconds` | `1800` | Automatic version-check switch: when greater than 0, checks run on first read and on host inventory changes (event-driven); 0 disables automatic checks |
| `riskWeights` | `{fs:1, env:1, shell:6, eval:8, network:{local:1, intranet:1, common:2, update:2, remote:4, unknown:3}, hostError:8}` | Low/high risk score weights; partial objects merge with defaults; each value is 0–100 |
| `watchedPlugins` | security plugin package list | Plugin names whose install/enable state unified checks report |

Profile resolution order: `DSH_PROFILE_DIR` environment variable → `$DSH_HOME/profiles/<name>` for `DSH_PROFILE` → configured `profile` → the single profile under `$DSH_HOME/profiles` that has a `package.json`.

### Storage and limits

- Persisted configuration: `$DSH_HOME/security-officer/config.json`, written through a temporary file and rename.
- Local patches: `$DSH_HOME/security-officer/patches/<id>.patch.json` plus `state.json` (audit of save/enable/disable/rollback). Patch files are untrusted local declarations; bad files are quarantined, source paths cannot escape their root or target sensitive locations, and every patch is labelled "Local patch".
- Effective precedence: persisted file overrides plugin config, which overrides the default table; `DSH_HOME` and profile environment variables are read at scan time.
- Capability auditing is a heuristic static pattern scan without AST, data-flow or dependency attribution; comments, strings and test files can also trigger patterns; no network access, no execution of scanned plugins and no dynamic sandbox; not a sole security verdict or release gate.
- Version lookup, compatibility checks and installation/update are entirely owned by the host plugin manager (`listBundles`, `listVersions`, `updateBundle`); this plugin never calls a package manager directly.
- Updates may report `restart-required` depending on host HMR state; Git bundles and non-updatable sources are reported explicitly in scan results.
- Upstream: capability-audit categories, scanning approach and runtime-health fiber classification adapted from dsh-xray 0.11.0 (MIT, Copyright (c) 2026 alloevil); see `THIRD_PARTY_NOTICES.md` and `LICENSE.upstream`.

### Install and tests

```bash
dsh plugin --profile desktop add link:<absolute path of this directory>
dsh plugin --profile desktop add @dinwlooc/dsh-security-officer@0.3.0
```

```bash
node dsh-security-officer/test/run.mjs
# RESULT security-officer: pass=64 fail=0
```
