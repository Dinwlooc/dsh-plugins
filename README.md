# dsh-plugins

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

**English** | [简体中文](README.zh-CN.md)


## For users

### Overview

A collection of DeepSeek Harness plugins. Each subdirectory is an independent DSH bundle that can be installed and released on its own; packages published to npm use the `@dinwlooc/` scope. Every package README follows the shared [plugin README writing standard](docs/readme-standard.md); plugin development follows the [plugin development rulebook](docs/plugin-rulebook.md).

### Packages

The packages are grouped by development track and availability. Integration-platform plugins are the repository's current mainline: the Security Officer is the representative prototype, and the Security Officer and Budget Officer follow a development approach different from the other plugins. Internal plugins remain unpublished because they are not yet internally verified or are temporarily customised; they may later be converted into, or integrated into, publishable plugins.

#### Integration-platform plugins (mainline)

| Directory | npm package | Version | Status | Description |
|---|---|---|---|---|
| `dsh-security-officer/` | `@dinwlooc/dsh-security-officer` | 0.6.1 | published | Plugin security officer: capability audit with field-level matches, privacy alerts, provider-neutral integration compatibility layer, host runtime health, dual conversation/sidebar home and event-driven refresh, with one-call full scan/update and unified checks |
| `dsh-budget-officer/` | `@dinwlooc/dsh-budget-officer` | 0.2.1 | published | Budget Officer: read-only quota, balance and budget-control aggregation, linkage matrix, suggested installs, unified-budget scheme preview/record, CLI login checklist with safe host terminal launch, and collapsible budget records with contribution chart |

#### Other published plugins

| Directory | npm package | Version | Status | Description |
|---|---|---|---|---|
| `dsh-request-guard/` | `@dinwlooc/dsh-request-guard` | 1.1.3 | published | Four-layer request guard: write-side id fill, request-side message repair, error-side self-heal retry, one-step rollback with warning when unrepairable; bundled session-repair engine with automatic session-load repair for deterministic V4 relationship corruptions |
| `dsh-open-source-sentinel/` | `@dinwlooc/dsh-open-source-sentinel` | 0.1.2 | published | Open-source release and safety sentinel: detects repository layout and per-plugin licenses, release metadata and DSH adaptation, and injects static-safety notices after risky file writes |
| `dsh-exploration-guard/` | `@dinwlooc/dsh-exploration-guard` | 1.1.1 | published | Progress-gated exploration brake (soft/hard thresholds, timeline progress tools and declared-surface unlock hints) |
| `meta-tools/` | `@dinwlooc/dsh-meta-tools` | 1.5.0 | pending publish | Meta-library tooling and host integration: routing, seat/task-type registries, aliases, themes, tool library, knowledge-base gate, attention layer, DSH 0.3.x/0.4.x-compatible tool search and prompt injection |
| `budget-watch/` | `@dinwlooc/dsh-budget-watch` | 0.8.3 | published | Warn-only token budget watchdog |
| `dsh-file-ops/` | `@dinwlooc/dsh-file-ops` | 0.5.1 | published | Structured text operations, `.md`/`.gd` read/write shaping and tool-result compression |
| `godot-creator/` | `@dinwlooc/godot-creator-ui` (bundle package) | 1.2.0 | published | Godot Creator host/tools: status panel, `godot-files` / `godot_check` / `godot_launch` / `godot_troubleshoot` and bundled skills |

#### Internal plugins (unpublished)

| Directory | npm package | Version | Status | Description |
|---|---|---|---|---|
| `prompt-presets/` | `@dinwlooc/dsh-prompt-presets` | 0.1.0 | internal (`private`) | Template toolbar and manual grant bar above the composer |
| `dsh-cache-keepalive/` | `@dinwlooc/dsh-cache-keepalive` | 0.3.0 | internal (`private`) | Prefix-cache keep-alive and expiry warnings |
| `godot-creator-preset/` | `godot-creator-preset` | 0.1.0 | internal (`private`, unpublished) | Godot Creator preset and default-preset selection (heavily customised; split from the host package so reloading the host does not wedge the session) |

#### Tools

| Directory | npm package | Version | Status | Description |
|---|---|---|---|---|
| `tools/session-repair/` | — | — | tools | Standalone session-log diagnostics and repair scripts |

### Install (from npm)

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-security-officer
dsh plugin --profile desktop add @dinwlooc/dsh-budget-officer
dsh plugin --profile desktop add @dinwlooc/dsh-request-guard
dsh plugin --profile desktop add @dinwlooc/dsh-exploration-guard
dsh plugin --profile desktop add @dinwlooc/dsh-meta-tools
dsh plugin --profile desktop add @dinwlooc/dsh-budget-watch
dsh plugin --profile desktop add @dinwlooc/dsh-file-ops
dsh plugin --profile desktop add @dinwlooc/godot-creator-ui
```
```

## For developers

### Local development

Each package is an independent DSH bundle (`cordis.patch.yml` plus its own `dsh.bundle.patch` declaration) installed into a profile via `link:`:

```bash
dsh plugin --profile desktop add link:<absolute path to plugin>
```

After code changes, follow the reload note in the package README (reinstall, or disable then re-enable with `set_bundle`; preset changes affect new sessions).

### Tests

Run from `dsh-plugins/`:

```bash
node dsh-request-guard/test/run.mjs        # RESULT run.mjs: pass=11 fail=0
node dsh-request-guard/test/rollback.mjs   # RESULT rollback.mjs: pass=17 fail=0
node dsh-request-guard/test/auto-repair.mjs # RESULT auto-repair.mjs: pass=11 fail=0
node dsh-exploration-guard/test/run.mjs    # RESULT run.mjs: pass=31 fail=0
node budget-watch/test/run.mjs             # RESULT budget-watch test: pass=134 fail=0
node budget-watch/test/rates.test.mjs      # RESULT rates.test: total=20 failed=0
node dsh-budget-officer/test/run.mjs        # RESULT budget-officer test: pass=45 fail=0
node dsh-security-officer/test/run.mjs     # RESULT security-officer: pass=85 fail=0
node dsh-file-ops/test/run.mjs             # RESULT dsh-file-ops: pass=147 fail=0
node dsh-file-ops/test/compress.mjs        # RESULT compress: pass=233 fail=0
node prompt-presets/test/run.mjs           # RESULT prompt-presets test: pass=24 fail=0
node prompt-presets/test/client-units.mjs  # RESULT prompt-presets units: pass=37 fail=0
node dsh-cache-keepalive/test/run.mjs       # RESULT cache-keepalive fixtures: pass=161 fail=0
node test/version-declarations.test.mjs     # RESULT version-declarations: pass=41 fail=0
```

`meta-tools`: run `pnpm test` (or `npm test`) from `meta-tools/`; all suites currently pass (peer 4/4, sdk-trim 32/32, `run.mjs` pass=35 fail=0, tool-search 102/102, tool-lib 30, seat-tool 14, seat-presets 35, seat-skills 12, etc.); extra suites attention-tool 14, memory 51, names-only 5 and skill-visibility 7 also pass.

`godot-creator`: from `godot-creator/` run `node plugin/test/audit.mjs` (81 passed, 0 failed), `node plugin/test/godot-files.test.mjs` (pass=41), `node plugin/test/godot-ops.test.mjs` (pass=65), `node plugin/test/autotest.mjs` (PASS), `node plugin/test/settings.mjs` (PASS) and `node plugin/test/tool-cost.mjs` (cost report).

`tools/session-repair` has no test suite.

### Publishing

See [docs/publishing.md](docs/publishing.md).

### Community

This project is maintained by an amateur maintainer with an irregular schedule. Issues and pull requests are not guaranteed to receive an immediate response, and there is no fixed response time or roadmap; issues and pull requests are still welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for participation, [SUPPORT.md](SUPPORT.md) for help, [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for community expectations, and [SECURITY.md](SECURITY.md) for security reports.

### License

All packages are MIT. The repository-root `LICENSE` is the MIT text and covers every folder without its own `LICENSE`; packages with their own `LICENSE` file use that copy, which matches the root text: `budget-watch`, `dsh-budget-officer`, `dsh-exploration-guard`, `dsh-file-ops`, `dsh-request-guard`, `dsh-security-officer`, `meta-tools`, `dsh-open-source-sentinel`, `godot-creator/plugin`. The capability-audit categories and scanning approach in `dsh-security-officer` derive from dsh-xray; attribution is in [dsh-security-officer/THIRD_PARTY_NOTICES.md](dsh-security-officer/THIRD_PARTY_NOTICES.md). Skills and workflow templates in `godot-creator` derive from upstream public sources; attribution and licenses are in [godot-creator/plugin/THIRD_PARTY_NOTICES.md](godot-creator/plugin/THIRD_PARTY_NOTICES.md).
