---
name: godot-ai-orchestration
description: "Load before any Godot editor write, run, or acceptance task: MCP session discovery, tool routing, batch writes, run + log + screenshot verification. Also indexes the domain sections (gdscript, nodes/scenes, ui, shaders, animation, audio, resources, signals, multiplayer, csharp, export, workflows) so they cost no catalog space."
verified-against: godot-ai 4.3.0 / Godot 4.8 / MCP 2025-06-18
---
# Godot AI orchestration

The running editor is the source of truth; this skill is the control protocol. Tools connect straight to `mcp__godot-ai__*` with no wrapper; take every tool name and parameter from the current schema.

## 1 Basic method

Every task runs the same loop. Take the steps in order; when a step returns no evidence, repeat it on another channel before moving on.

1.1 **Orient**: discover sessions with `session_manage(op="list")`; when several projects answer, activate the right one with `session_activate`, then read `editor_state` (`current_scene`, `readiness`, `play_state`, `game_status.status`).
1.2 **Read before write**: read the target — hierarchy, properties, script, resource, settings — and state the change in terms of what you read.
1.3 **Plan one atomic batch**: name the single subtree or resource family the batch owns and keep each batch to about 20 side-effecting commands; larger changes split by subtree and re-read between batches.
1.4 **Write serially**: create, rename, reparent, assign and save run one at a time; independent reads may run in parallel.
1.5 **Verify on a second channel**: after each batch re-read through a different path; after a run read that run's game log; for visuals take a screenshot.
1.6 **Record the last verified point**: after a failure, resume from it and replay only the remaining slice.

## 2 Expert reasoning

Apply these judgements to decide which chapter below governs the work.

2.1 **Compose scenes**: a scene root's type is its contract; compose nodes and reuse PackedScenes, and reach for inheritance only when the variant is a genuine subtype.
2.2 **Separate data from behavior**: configuration lives in Resource, behavior and tree relations on nodes, and typed `@export` fields are the editor data contract.
2.3 **Direct the calls**: a parent calls its child directly, a child reports upward by signal, and an autoload carries cross-system events with several subscribers.
2.4 **Prefer observable state**: gameplay events ride method tracks, signals or explicit state, so a headless run can assert them.
2.5 **Pick the cheapest mechanism that fits**: Tween before AnimationPlayer before AnimationTree; add runtime inspection only where the cheap proof is insufficient.
2.6 **Match evidence to claims**: real read beats screenshot description, which beats pixel inspection, which beats inference; anything below the claim is reported as unverified.
2.7 **Know the tool's reach**: godot-ai drives one editor and one local game instance; multiplayer peers, packaged builds and audio feel need methods outside it, which the matching section names.

## 3 Tool selection

Read the intent, then take the first matching row. The last column states the evidence the choice returns.

| Intent | First choice | Fallback or note |
|---|---|---|
| Find the editor | `session_manage(op="list")` | `session_activate` when several projects answer |
| Read current state | `editor_state` | `editor_manage(op="state")` runs the same handler |
| Read a script | `script_manage(op="read")` | `godot-files` or `read` for files the editor does not hold |
| Find files in the project | `godot-files(op="find")` | editor-agnostic; hides .uid/.import/.godot noise by default |
| Delete a project file | `godot-files(op="delete")` | recycle bin + res:// reference guard; never `filesystem_manage` remove |
| Class inheritance / derived classes | `godot-files(op="class")` | project `class_name` registry; ancestors stop at engine bases |
| Class documentation text | `godot-files(op="doc")` | local `--doctool` XML, else the script `##` block; engine ClassDB stays with MCP `api_manage` |
| Godot executable path | `godot-files(op="exe")` | env `GODOT_EXE` > plugin config > `.dsh/godot/config.json` > filesystem scan for newest; returns the `$env:` export lines |
| Launch Godot editor | `godot_launch` | configured path first, else scan newest; older executable stays at start screen unless `force=true` |
| Broken MCP channel / missing dependencies | `godot_troubleshoot` | resets MCP session, refreshes capability, rediscover port, re-probes, launches editor when down; reports missing exe/addon/DSH config |
| Write a script | `script_patch` with a stable anchor | `script_create` + `script_attach` for a new file, then read `diagnostics` |
| Build or change nodes | `node_*` / `scene_*` | `batch_execute` for a whole subtree; `rolled_back: true` means the batch was revoked |
| UI layout | `ui_manage(build_layout)` | `node_set_property` for a single override |
| Theme and style | `theme_manage` | `resource_manage` for the `.tres` itself |
| Unknown class API | `api_manage(op="get_class")` | read the current schema before the call |
| Start a run | `project_run(mode="custom", scene=target)` | `mode="main"` only when the main scene is the target |
| Runtime state | `game_manage(op=...)` | `editor_state.game_status` for liveness |
| Run evidence | `logs_read(source="game")` | `source="editor"` answers import and editor-side script errors |
| Visual proof | `editor_screenshot` (`game`/`viewport_2d`/…) | check `stale_frame` before trusting the image |
| Third-party addon | `custom_manage` | |

3.1 When two tools both fit, take the one whose reply carries evidence: diagnostics, a read-back value, or a log line.
3.2 When a parameter or class member is uncertain, read it from the schema (`api_manage` for a class) before calling.
3.3 Send `batch_execute.commands[].command` as the plugin's low-level command name (`create_node` and so on); nesting is not a command.

3.4 `godot-files` is the editor-free half: it reads project facts from disk, so it still answers with no editor session.

- `op="find"`: `pattern` is a glob relative to the **Godot project root** and is required — except `type="meta-md"`, which defaults to `**/*.md` over the **workspace** `.dsh/public` (one level above the project). `state=` only matches papers that declare one; the current library declares none, so a bare `state=` returns nothing and says why. `include_noise` / `include_non_paper` widen the scan.
- `op="class"`: the project `class_name` registry. Gives base, ancestor chain (an `engine` marker ends the walk), direct children (`recursive=true` for the whole subtree), the source path, and `head=N` for the first N source lines. Engine classes are never listed; an unknown name is a usage error, not an empty result.
- `op="doc"`: the script's `##` blocks (each member prefixed by its kind — `func`/`var`/`signal`/`enum`/`class` — and carrying its params and return type), or class-reference XML when present. `generate=true` dumps the XML with the resolved executable. This build's dump is STRUCTURE ONLY (no prose): the op says so and routes you to `api_manage` (API surface) or `web_fetch` (docs.godotengine.org) instead of pretending to have text.
- `op="exe"`: the resolved Godot executable pair, plus the `$env:GODOT_EXE` / `$env:GODOT_EXE_CONSOLE` lines to paste. Resolution is env > plugin config > `.dsh/godot/config.json` > filesystem scan for the newest install. Never hard-code an engine path; ask this op or `godot_launch`.
- Boundary: MCP `api_manage` owns live ClassDB introspection, `filesystem_manage` owns resource content ops. `godot-files` owns file facts, the project class registry, documentation text and executable discovery — it never writes. `godot_launch` starts the editor; `godot_troubleshoot` repairs the MCP channel and reports missing dependencies.

## 4 Writing discipline

4.1 Drive every write through the editor so its in-memory copy and the disk stay one state; persist editor-side changes with `scene_save`.
4.2 Assign each change one owner: the editor for in-memory scene data, `filesystem_manage.write_text` when the editor must see a file immediately.
4.3 Re-read after the batch, because `success: true` is a receipt and the read-back is the proof.
4.4 Use a different read path for that proof: hierarchy after node work, properties after assignment, diagnostics after script work.

## 5 Run and acceptance

5.1 Save, then start with `project_run(mode="custom", scene=target)` so the run matches the target in isolation.
5.2 Judge liveness by `game_status.status`: `live` is online; `break` is parked and needs `project_manage(op="stop")`, a fix to the earliest parse error, and a relaunch; `no_helper` proves the process exists.
5.3 Read runtime evidence from the game log of this run: `logs_read(source="game")`, locate the run with `run_id`/`current_run_id` from the response, continue with `since_run_id` and `offset`, and keep the error segment.
5.4 Read the editor log for import and editor-side script information; it describes resource import and editor diagnostics, so runtime behavior is proven by 5.3 alone.
5.5 Use the built-in automatic check: `godot_check` runs parse diagnostics before each request and injects this run's non-breakpoint error lines; at `game_status.status="break"` it injects the break reason as well, at the start of the next request. Fix the earliest root cause when the notice arrives, and open the log only when the injected segment is insufficient.
5.5.1 Read ownership in a parallel session: the check reports only the files your session changed, and another session's change arrives as a read-only state row naming its session id and paths. Re-read your own scope on that row; the owning session fixes its files.
5.6 Verify interaction with `input_sequence` (frame-timed), releasing keys at the end; it does not guarantee `_input`/edge semantics, so scripts that need edges keep the previous frame via `is_action_pressed`.
5.7 Give one interaction oracle at most two bounded attempts (≤300 physics frames each); past that, switch to an independent state read-back or mark it "interaction unverified".
5.8 Verify visuals with `editor_screenshot`, reading the stage named by the claim; `stale_frame` downgrades the evidence.
5.9 Expect `editor_reload_plugin` to disconnect; re-run `session_manage(op="list")` after reconnecting.

## 6 Failure recovery

6.1 Record the completed side effects and the last verified point before touching anything.
6.2 Fix the first root cause, then rerun only the slice that changed.
6.3 Treat `rolled_back: true` as a clean slate: correct the batch, replay it, and re-read.

## 7 Domain sections

The former standalone skills live under `sections/`. Read the matching file when the task touches that domain.

| Section | Read when |
|---|---|
| `sections/godot-gdscript.md` | Writing or changing `.gd`: static types, lifecycle, annotations, await, diagnostics |
| `sections/godot-nodes-scenes.md` | Building or changing a scene tree: composition, PackedScene, instancing, owner |
| `sections/godot-ui-control.md` | UI and HUD work: anchors, Containers, Theme, focus, responsive layout |
| `sections/godot-signals-groups.md` | Decoupled communication: connecting/disconnecting signals, group broadcast |
| `sections/godot-resources.md` | Custom Resource / `.tres` data-driven design, UIDs |
| `sections/godot-animation.md` | AnimationPlayer/AnimationTree/Tween tracks and blending |
| `sections/godot-shaders.md` | canvas_item/spatial shaders, material uniforms |
| `sections/godot-audio.md` | Audio players, buses, 2D/3D attenuation |
| `sections/godot-multiplayer.md` | Multiplayer: authority, RPC, Spawner/Synchronizer |
| `sections/godot-csharp.md` | C#/.NET: lifecycle, export, signals, GDScript interop |
| `sections/godot-export.md` | Export presets, templates, platform permissions, headless |
| `sections/godot-creator-workflows.md` | Workflow template index (2D skeleton, menus/HUD/pause) |
