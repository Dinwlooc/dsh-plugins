# dsh-prompt-presets

Owner-facing prompt-template bar above the Harness composer, with one-click budget grants to
`dsh-budget-watch`.

## What it does

- Renders a collapsible bar in the `conversation.input.dock` slot — the full-width strip directly
  above the composer card.
- One click on a template calls the sanctioned `InputActions.setDraft(text)`, so the template body
  lands in the composer as an ordinary draft the Owner can keep editing.
- The same bar grants tokens: `POST /api/budget-watch/grant` re-baselines the session ledger and
  makes the budget watcher inject `[budget-watch] Budget topped up to <n>.` on the next step.

## Template sources (mixed)

1. Built in: `config.templates` in this bundle's `cordis.patch.yml` row.
2. User set: `$DSH_HOME/prompt-presets/templates.json`, written by the bar's own route and also
   editable by hand. A user template with the same `id` overrides the builtin one.

## Routes

- `GET /api/prompt-presets/templates` → `{ok, templates, builtinCount, storedCount}`.
- `GET /api/prompt-presets/presets?session=<id>` → `{ok, taskTypes, seats, workspace, metaTools}`. The
  registries are read from the **client session's** workspace (`workingDirectory.get(session)`, then
  `session.header.cwd`), not from the workspace the plugin package lives in. A session id that resolves
  to no workspace returns `workspace: null` with empty presets rather than another workspace's types;
  only a request that carries no session at all falls back to the plugin's own workspace. Add
  `&debug=1` to get the resolution chain (`sessions` service, `workingDirectory`, `header.cwd`) echoed.
- `POST /api/prompt-presets/templates` with `{templates: [{id, title, body}]}` replaces the user set.

## Tests

```
node test/run.mjs
```
