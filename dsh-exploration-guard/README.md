# @dinwlooc/dsh-exploration-guard

[![npm](https://img.shields.io/npm/v/@dinwlooc/dsh-exploration-guard.svg)](https://www.npmjs.com/package/@dinwlooc/dsh-exploration-guard)
[![license](https://img.shields.io/npm/l/@dinwlooc/dsh-exploration-guard.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

**English** | [简体中文](README.zh-CN.md)

## For users

### Overview

Progress-gated exploration brake: counts agent-loop steps since the last task-node advance, disables specific internal tools at the soft threshold, and disables all tools for the parent model at the hard threshold; sub-agents are exempt from the hard threshold.

### Out of the box

- With default settings, a session that runs 15 steps without advancing a task node gets its non-essential tools denied at the soft threshold, and the next step without progress gets an English ultimatum notice.
- At 25 steps the parent model loses every tool and is told to stop and report; sub-agents never hit the hard threshold. Progress means completing a new `todo_write` item, completing or blocking a goal, creating a goal, starting a timeline tree, marking a timeline task done, or replying to a resolved timeline discussion. Soft-threshold denials list the first three progress tools actually declared to the agent with the direct unlock action for each.
- The settings page shows a risk warning with a repair button when `allowAlways` lacks `run_code` or `send_message`.

### Interaction with other plugins

- At the soft threshold it denies every tool name not listed in `allowAlways`, including tools provided by other plugins; add needed names to `allowAlways` so they stay available. At the hard threshold the parent model loses all tools, including other plugins' tools.
- It only denies tool calls, does not end turns or write session events; if another plugin also guards or cancels work, both layers can apply. Set `enabled: false` to behave as uninstalled.

### Customisation

- Open the settings section `探索熔断` or call `GET/POST /api/exploration-guard/config` to change the master switch, soft/hard thresholds, PTC thresholds, hard-abort tolerance, auto-resume, no-task mode, idle reset, notice channel and the `allowAlways` list; saved values override the patch defaults and take effect immediately.
- These controls are effective while the plugin is installed and enabled; threshold changes apply to subsequent step counts, `resetOnIdle` clears counts when the session becomes idle, and `noTaskMode: skip` limits counting to sessions that created a task list. Invalid values are rejected by the settings API.

## For developers

### Features and behavior

- **Progress detection**: counted in agent-loop steps (`agent/pre-step`); one `run_code` program is one step and nested calls do not advance the count. Progress means: `todo_write` gains a completed item with a content signature never seen before (first list creation counts once; rewriting the same list does not); `update_goal` reaches `complete` or `blocked`; `create_goal` creates a goal; `timeline_tree` runs `start`; `timeline_tasks` marks a new task `done`; `timeline_reply` saves a valid reply. Soft-threshold denials use the intersection of user-declared `progressTools` and the tools actually declared through `ctx.tools.getAll(agent)`, take at most the first three in declaration order, and state the concrete unlock action for each; a PTC root surface exposing only `run_code` falls back to the first three configured progress tools, and no declared progress tool yields a stop-and-report-to-Owner instruction. A user-declared custom progress tool without built-in semantics refreshes the count on every call regardless of threshold state, and as the first item in a `run_code` batch immediately unlocks that segment.
- **Ultimatum**: at the start of the step one step before the soft threshold (`agent/request`), one English notice is injected through `noticeChannel`, telling the model the next step without progress disables non-essential tools; once per progress node, re-armed after progress or idle; missing coordinates or a failed write leave it unmarked so the next request retries.
- **Separate PTC thresholds**: when the root tool surface exposes only `run_code`, counting uses `ptcSoftSteps`/`ptcHardSteps` and counts top-level `run_code` calls only, not agent-loop steps or nested calls. Each `run_code` entry makes one uniform decision for the whole program: below soft all calls run; at soft every non-`allowAlways` tool fails while `allowAlways` and progress tools still pass. When the batch's first item is a progress tool that actually advances, the rest of that batch unlocks immediately; otherwise all tools except progress tools and `allowAlways` stay blocked, and progress mid-batch only resets the count for the next program without unlocking the current one.
- **Runaway-loop protection**: after the parent model reaches the hard threshold, the next step may still reply to wrap up (no false abort); if that next step tries to call any tool again, the plugin treats the loop as unable to stop and calls `agent.cancel({kind:"hook", reason:...}, {keepInbox:true})`; sub-agents never hit the hard threshold and are never force-cancelled. Configure `hardAbortTolerance` (default 2) to allow that many tool retries after the hard threshold before force-cancelling. After force-cancel, with `resumeAfterAbort` on (default) the plugin wakes the model with a `source.kind="user"` followup so it can report instead of stalling when the goal does not auto-wake.
- **Soft threshold (default 15 steps)**: PTC and non-PTC share `ctx.tools.guard()` and disable concrete internal tools not in `allowAlways` (including nested calls inside a PTC program, without interrupting an already-started program); denied calls get the `softBlock` reason, which also tells the model to report to the Owner directly instead of faking progress with a progress tool to unlock when no effective exploration was actually produced. `run_code` and `send_message` are in the default `allowAlways` list so sub-agents can still execute and send their receipt.
- **Hard threshold (default 25 steps)**: applies to the parent model only and disables all tools (including `allowAlways` and progress tools), telling it to stop the loop and report to the Owner in a short message; the count resets on the next round or idle. Sub-agents are unaffected so they can still stop.
- **Model-facing wording is English**; the settings panel supports UI language.
- **Exceptions and reset**: the count clears when the agent goes `idle` (`resetOnIdle`, default on); `allowAlways` tools always pass; `noTaskMode` defaults to `count` (timed even without a list) and `skip` times only sessions that created a list.

### Interfaces and configuration

No model-facing tools.

Configuration (the `exploration-guard` row in `cordis.patch.yml`; values saved in `$DSH_HOME/exploration-guard/config.json` override the patch defaults):

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Master switch; off behaves as uninstalled |
| `softSteps` | `15` | Soft threshold steps (1–200) |
| `hardSteps` | `25` | Hard threshold steps (1–500; lifted to `softSteps` when lower) |
| `ptcSoftSteps` | `15` | PTC soft threshold in `run_code` calls (1–200) |
| `ptcHardSteps` | `25` | PTC hard threshold in `run_code` calls (1–500; lifted to `ptcSoftSteps` when lower) |
| `hardAbortTolerance` | `2` | Hard-abort tolerance: tool retries allowed after the hard threshold before force-cancel (0–50; 0 cancels on the first retry) |
| `resumeAfterAbort` | `true` | Whether to wake the model with a user message after force-cancel to continue reporting; on by default |
| `noTaskMode` | `count` | Without a task list: `count` still times, `skip` skips |
| `resetOnIdle` | `true` | Clear the count when the session is idle |
| `noticeChannel` | `context` | PTC soft-warning channel: `context` writes `developer/message`, `user` writes `user/message` |
| `allowAlways` | see below | Tool names that always pass at soft threshold |

`progressTools` default: `todo_write`, `update_goal`, `timeline_tasks`, `timeline_tree`, `create_goal`, `timeline_reply`.
`allowAlways` default: `todo_write`, `get_goal`, `create_goal`, `update_goal`, `timeline_read`, `timeline_pull`, `ask_user_question`, `meta_route`, `meta_sign`, `run_code`, `send_message`.
`allowAlways` is the "never brake" list and only affects the soft threshold; if `run_code` or `send_message` is missing, the client settings page shows a risk warning and a repair button that adds both back. The check is advisory, not a hard validation, so replacement tools remain possible.

- `GET/POST /api/exploration-guard/config`: reads or patches settings fields as a whole-object write; takes effect immediately.
- Settings section `探索熔断` (`settings.section`, id `dsh-exploration-guard`, order 650): enabled, soft/hard thresholds, no-task mode, idle reset, `noticeChannel`, `allowAlways`; shows a risk warning and repair button when `allowAlways` lacks `run_code` or `send_message`.

### Storage and limits

- Settings persist in `$DSH_HOME/exploration-guard/config.json` (UTF-8 without BOM, two-space indent); the panel and API expose only the symbolic path `$DSH_HOME/exploration-guard/config.json`, and error text goes only to the host log.
- Only task nodes (todo / goal / timeline) count as progress; reading/writing files or running tests does not.
- It does not judge whether exploration is valuable, does not end turns, cancel the agent, or write session events; denial reasons return as tool errors.

### Install and tests

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-exploration-guard
dsh plugin --profile desktop add link:<absolute path to plugin>   # local source
dsh plugin --profile desktop remove @dinwlooc/dsh-exploration-guard
```

```bash
node test/run.mjs   # RESULT run.mjs: pass=31 fail=0
```

Covers soft/hard behavior and English wording, separate PTC thresholds and whole-program verdict, hard-abort tolerance and auto-resume, parent hard-threshold full stop and next-step cancel, sub-agent hard-threshold exemption and receipt channel, ultimatum injection and retry, completed-item identity, same-list rewrite not counting, first list creation counting, timeline progress detection, declared-order unlock hints capped at three with an empty declared surface, user-declared custom progress tools intersection and below-threshold refresh, PTC unlock hints and `run_code` self-blocking, `allowAlways` exemption, idle reset, `noTaskMode: skip`, disabled switch, cross-agent isolation, settings API round-trip with invalid-value rejection, and the client risk warning and repair button.