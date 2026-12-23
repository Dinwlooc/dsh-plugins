# @dinwlooc/dsh-prompt-presets

[![license](https://img.shields.io/github/license/Dinwlooc/dsh-plugins.svg)](../LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

**English** | [简体中文](README.zh-CN.md)

## For users

### Overview

An operator-facing template toolbar above the Harness composer: one click inserts a prompt template into the draft, another sends a manual grant to the budget watchdog. It is a pure GUI plugin and registers no model-facing tools.

### Out of the box

- A collapsible template bar appears above the composer with four built-in templates: `任务` with task-type candidates, `按规程继续`, `按规程收尾`, and `调度子模型` with seat candidates.
- Clicking a template writes it into the input draft without sending; the bar also offers a manual grant amount input (for example `100K` or `1M`) and a bilingual Chinese/English UI.

### Interaction with other plugins

- The manual grant input calls `POST /api/budget-watch/grant` from `@dinwlooc/dsh-budget-watch`; without that plugin and its grant route, manual grants are unavailable.
- Task-type and seat dropdown candidates come from the workspace meta registries (`.dsh/meta/tasktypes.json` and `.dsh/meta/seats/*/seat.json`); a missing registry simply leaves the dropdown empty.

### Customisation

- Add or edit user templates in `$DSH_HOME/prompt-presets/templates.json` (by hand or through the bar); a user template with the same `id` overrides the built-in entry. Fields are `id` (≤80), `title` (≤120, defaults to id), `body` (≤20000) and `mode` (`lead`/`append`).
- Bundle config keys `enabled`, `templates`, `storeFile`, `taskTypeRegistry`, `seatRegistry` and `workspaceRoot` adjust the toolbar and registry locations; there is no dedicated settings section, and customisation takes effect while the plugin is installed; missing registries leave candidates empty without disabling the other templates.

## For developers

### Features and behavior

- **Template bar**: mounted at `conversation.input.dock` (above the composer card), collapsible; templates are split into a `选型` group with dropdown candidates (task types and seats) and a quick-append group.
- **Draft insertion**: clicking a template calls the sanctioned host `InputActions.setDraft(text)` to write the draft without sending; `lead` mode places text on the first draft line (task type first), `append` mode adds a new line after existing draft text without overwriting hand-written input.
- **Built-in templates (four fixed entries)**: `task-type` (title `任务`, `lead`, task-type candidates, body `任务：`), `per-protocol-continue` (`按规程继续`, `append`), `per-protocol-wrapup` (`按规程收尾`, `append`), `dispatch-subagent` (`调度子模型`, `append`, seat candidates, body `按规程调度子模型-`).
- **User templates**: stored at `$DSH_HOME/prompt-presets/templates.json`, written by the bar or edited by hand; a user template with the same `id` overrides the built-in one; fields are `id` (≤80), `title` (≤120, defaults to id), `body` (≤20000), `mode` (`lead`/`append`).
- **Registry candidates**: task types come from the current workspace's `.dsh/meta/tasktypes.json` `active` list; seats come from `.dsh/meta/seats/*/seat.json` `id`/`role`/`description`; a missing registry yields no candidates.
- **Manual grant**: the bar includes an amount input (accepts `100K`/`1M` forms) that calls the budget watchdog's `POST /api/budget-watch/grant` payload `{sessionId, tokens, note}`, re-baselining the session ledger and triggering the next-step notice (code-coupled to the `@dinwlooc/dsh-budget-watch` grant route).
- **Bilingual UI**: the client ships Chinese and English strings.

### Interfaces and configuration

No model-facing tools.

- `GET /api/prompt-presets/templates` → `{ok, templates, builtinCount, storedCount}`; `POST` with `{templates:[{id,title,body,...}]}` replaces the user set (each item needs non-empty `id` and `body`, otherwise 400).
- `GET /api/prompt-presets/presets?session=<id>` → `{ok, taskTypes, seats, workspace, metaTools}`; resolves the front workspace from the request session (`workingDirectory.get(session)` first, then `session.header.cwd`); a session that resolves to no workspace returns empty candidates and `workspace: null`, and a request with no session falls back to the plugin's own workspace; `&debug=1` echoes resolution-chain diagnostics.
- Bundle config keys: `enabled` (default `true`), `templates` (default `[]`), `storeFile` (default empty → `$DSH_HOME/prompt-presets/templates.json`), `taskTypeRegistry` (default `.dsh/meta/tasktypes.json`), `seatRegistry` (default `.dsh/meta/seats`), `workspaceRoot` (optional override of plugin-workspace discovery).
- No dedicated settings section; user templates are maintained through `POST /api/prompt-presets/templates` or by editing the JSON file.

### Storage and limits

- User templates are written via a temporary file plus atomic rename; the bar keeps no session state.
- Registries are read-only; no candidates simply leaves the dropdown empty without affecting other templates.

### Install and tests

Internal plugin (`private: true`, not published to npm); install the local directory by absolute-path link:

```bash
dsh plugin --profile desktop add link:<absolute path to plugin>
```

```bash
node test/run.mjs            # RESULT prompt-presets test: pass=24 fail=0
node test/client-units.mjs   # RESULT prompt-presets units: pass=37 fail=0
```

Covers the four built-ins, override and normalization, template routes, session workspace resolution and fallback, seat/task-type candidates, diagnostics, and client amount parsing and draft composition units.