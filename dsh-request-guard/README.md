# @dinwlooc/dsh-request-guard

[![npm](https://img.shields.io/npm/v/@dinwlooc/dsh-request-guard.svg)](https://www.npmjs.com/package/@dinwlooc/dsh-request-guard)
[![license](https://img.shields.io/npm/l/@dinwlooc/dsh-request-guard.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

**English** | [简体中文](README.zh-CN.md)

## For users

### Overview

Integrated request guard for DeepSeek Harness: it repairs malformed model streams and outbound requests, and when a loop request error has no repair plan it rolls the model-visible context back one step with a risk warning. Consecutive rollbacks stop the loop and block the active goal for Owner intervention. The vendored `dsh-session-repair` engine is included for offline diagnosis/repair.

### Out of the box

- Enabled by default, it fills empty tool-call ids on the stream, repairs malformed outbound requests, retries matching `INVALID_REQUEST` failures, and rolls the model-visible context back one step with a redacted warning when no repair plan exists or retries are exhausted.
- Reaching 2 consecutive rollbacks (or an impossible rollback) stops the loop and blocks the active goal so the Owner can intervene; session logs are append-only, and the bundled session-repair engine auto-repairs deterministic V4 relationship corruptions when a session loads, with backup and restore on verification failure.

### Interaction with other plugins

- It wraps the `llm` service's stream/registration surface, `agent/request-error`, and `sessionPersistence.open`, and appends `developer/message` or `user/message` replacement nodes; it preserves a downstream `retry` and edits only request copies, never system prompts or tool schemas.
- If another plugin also wraps request errors, stream registration or session loading, both layers participate; the rollback circuit breaker can block the active goal. Set `enabled: false` to pass everything through.

### Customisation

- Open the settings section `请求守卫` or call `GET/POST /api/request-guard/config` to switch each mechanism independently (`repairRequests`, `healOnRetry`, `rollbackOnError`, `sessionRepair`, `sessionAutoRepair`), set retry and rollback limits, choose the warning channel and control snippet redaction/truncation; `$DSH_HOME/request-guard/config.json` overrides the patch, and invalid enums or out-of-range values are rejected with 400.
- `GET /request-guard/api/stats` reports switches and counters; `POST /request-guard/session-repair` exposes the bundled engine's inspect, backup, repair, restore and report endpoints when `sessionRepair` is enabled. The offline repair write paths refuse live/attached sessions, and controls apply while the plugin is installed and enabled.

## For developers

### Features and behavior

- **Layer A (write side, `llm/stream`)**: fills empty tool-call ids with stream-stable synthetic ids; real ids are never rewritten.
- **Layer B (request side, wrapping `llm.streamWithRegistration`, falling back to `stream`)**: repairs a NEW outbound options object — drops nameless calls, orphan/stranded results, synthesizes missing results; preserves valid raw JSON string `arguments` byte-for-byte (the DSH-native `ToolCallBlock.arguments` shape) and converts only non-string arguments into a legal JSON string (`{}` for null/undefined/scalars). The caller's message array is untouched.
- **Layer C (error side, `agent/request-error`)**: waits for downstream handlers first; preserves a downstream `retry`. Retries `INVALID_REQUEST` failures matching pairing text, outbound repair evidence, or live-session empty tool-call plans, capped by `maxHealsPerTurn` per turn.
- **Layer D (small-step rollback)**: on a request error with no repair plan or exhausted retries, selects the last `assistant/message` plus its contiguous same-turn/step `tool/result` nodes from `session.surface.nodes`, validates tool pairing, appends one warning event with `surfaceOp: {op:'replace', startSeq, endSeq}` and complete `sourceEventSeqs`, then returns `{kind:'retry'}`. The log stays append-only and the surface prefix before the cut is preserved.
- **Warning injection**: the replacement node itself is the warning; `noticeChannel=context` writes `developer/message` at the open turn/step, `user` writes `user/message`. It includes the failure code/truncated message, removed range, and by default the triggering tool-call snippet (name + arguments) with control-char cleanup, whitespace flattening and common secret/token/URL credential redaction. Lengths are configured by `toolCallSnippetMaxChars` and `failureMessageMaxChars`.
- **Rollback circuit breaker**: consecutive count per session, reset on a successful model finish or a new `agent/pre-step`. Reaching `maxConsecutiveRollbacks` (default 2) or an impossible rollback (no previous step, broken pairing, invalid coordinates, rejected append) stops retrying: the loop ends with the error and `ctx.goals.block` stops the active goal (paused goals are disarmed).
- **Layer E (session-repair engine)**: vendored `dsh-session-repair` modules; live repair checks use `findEmptyToolChains`, and offline inspect/backup/deterministic repair are exposed at `POST /request-guard/session-repair` (`{endpoint, payload}`) with the original live-session read-only guard and pre-repair backup semantics. **Session auto-repair** wraps `sessionPersistence.open`: on deterministic V4 relationship corruptions (orphan PTC dispatch outside an open turn, or a `system/message` after a leading surface node) it backs up the raw log, rewrites it with renumbered seq references and a header-only first Zstd frame, retries through the host loader, and restores the original artifact when verification fails.
- Independent switches: `repairRequests`, `healOnRetry`, `rollbackOnError`, `sessionRepair`, `sessionAutoRepair`; `enabled=false` passes everything through.

### Interfaces and configuration

No model-facing tools.

Configuration (`request-guard` row in `cordis.patch.yml`; `$DSH_HOME/request-guard/config.json` overrides the patch):

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Master switch |
| `repairRequests` | `true` | Layer B outbound repair |
| `healOnRetry` | `true` | Layer C healing retry |
| `maxHealsPerTurn` | `1` | Max healing retries per turn (`0` disables) |
| `idPrefix` | `call-synth` | Synthetic tool-call id prefix |
| `rollbackOnError` | `true` | Layer D small-step rollback |
| `maxConsecutiveRollbacks` | `2` | Consecutive rollback limit (>=1); reaching it stops the loop and blocks the goal |
| `noticeChannel` | `context` | Warning channel: `context`=`developer/message`, `user`=`user/message`; invalid values fall back to `context` |
| `includeToolCallSnippet` | `true` | Include the triggering tool-call snippet in the warning |
| `toolCallSnippetMaxChars` | `800` | Snippet truncation length (0 = no truncation) |
| `failureMessageMaxChars` | `400` | Failure message truncation length (0 = no truncation) |
| `sessionRepair` | `true` | Enable the bundled session-repair engine/endpoint and live plan check |
| `sessionAutoRepair` | `true` | Auto-repair repairable V4 session relationship corruptions when `sessionPersistence.open` loads them (backup, rewrite, host re-validation, restore on failure) |
| `messageFormat` | `auto` | Result-message protocol: `auto` detects `role='tool'` (DSH 0.4) vs `role='toolResult'`/`tool-result` blocks (legacy) and skips synthesis when markers are absent or mixed; `modern` forces 0.4; `legacy` forces the old format |

- `GET /request-guard/api/stats`: returns switches/config and counters `filledIds`, `repairedRequests`, `droppedNamelessCalls`, `droppedOrphanResults`, `droppedStrandedResults`, `synthesizedResults`, `normalizedArguments`, `droppedAssistants`, `retries`, `streams`, `rollbacks`, `warningsInjected`, `rollbackFailures`, `circuitBreakerTrips`, `loopsAborted`, `goalsStopped`, `sessionRepairPlans`, `lastRepairAt`, `lastRollbackAt`, `lastRollback`, `lastRollbackError`, `lastError`.
- `GET/POST /api/request-guard/config`: read or patch settings fields; invalid enums/ranges return 400.
- `POST /request-guard/session-repair`: `{ "endpoint": "inspect|listBackups|clearBackups|createCheckpoint|compareBackup|prepareRepair|repair|restoreBackup|exportReport", "payload": {...} }` delegating to the bundled engine's `{ok, value|error}` result.
- Settings section `请求守卫` (`settings.section`, order 640); enum fields render as selects.

### Storage and limits

- Session log files are never edited directly: rollback appends a surface `replace` event; shadowed nodes remain in the log for audit/replay. Both `developer/message` and `user/message` replacement nodes pass host V4 relationship validation.
- Prefix safety: only the contiguous last step unit is replaced; earlier surface nodes and the cacheable prefix stay unchanged, and nodes after the replaced range remain after the warning.
- A failed rollback (no previous step, broken pairing, invalid coordinates, rejected append) never guesses or retries: it increments `rollbackFailures` and escalates to Owner.
- If the `llm` service is unavailable, B records `lastError` only and A keeps working; A/B/C repairs only touch request copies, never system prompts or tool schemas.
- The bundled session-repair write paths still refuse live/attached sessions; plugin backups/audit live under `~/.dsh/session-repair/`.
- Model-facing strings live in `messages.js`; snippets/messages are truncated and redacted as configured; no `system` channel.

### Install and tests

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-request-guard
dsh plugin --profile desktop add link:<absolute path to plugin>   # local source (recommended for testing)
```

```bash
npm test                # runs both fixture suites
node test/run.mjs         # RESULT run.mjs: pass=11 fail=0
node test/rollback.mjs    # RESULT rollback.mjs: pass=17 fail=0
node test/auto-repair.mjs # RESULT auto-repair.mjs: pass=11 fail=0
```

`run.mjs` covers existing R1–R5 repairs and layer A synthetic ids; `rollback.mjs` covers rollback span selection, bad-sample refusal, warning/two channels/redaction/truncation, config-driven behavior, consecutive rollback circuit breaker and goal blocking, failure escalation, pre-step counter reset, layer B `streamWithRegistration` wrapping, repair-before-rollback, bundled session-repair engine/endpoint registration, and enum validation. `auto-repair.mjs` covers session-level auto repair at `sessionPersistence.open`: orphan PTC dispatch removal outside an open turn, relocating a leading surface node before a protected-head `system/message`, seq reference remapping, header-only first Zstd frame encoding, backup-on-repair and restore-on-verification-failure.

### Attribution and upstream

- Integrates [dsh-session-repair](https://github.com/Zn-Dk/dsh-session-repair) 0.7.0 (Zn-Dk and contributors, MIT): `lib/session-repair/` is a bundled copy of its session diagnosis, deterministic repair, checkpoint/backup and audit engine, wired into automatic repair diagnostics and the `/request-guard/session-repair` endpoint; source and license details are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- The two-channel `developer/message` / `user/message` notice convention follows earlier in-repo precedents in `dsh-exploration-guard` and `budget-watch` (same author, first-party).