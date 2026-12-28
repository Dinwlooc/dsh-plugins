# @dinwlooc/godot-creator-ui

[![npm](https://img.shields.io/npm/v/@dinwlooc/godot-creator-ui.svg)](https://www.npmjs.com/package/@dinwlooc/godot-creator-ui)
[![license](https://img.shields.io/npm/l/@dinwlooc/godot-creator-ui.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

**English** | [简体中文](README.zh-CN.md)

## For users

### Overview

DSH bundle: turns Godot AI connection status into two persistent UI pieces and registers the project-file tool `godot-files`, script self-check tool `godot_check`, quick-launch tool `godot_launch` and troubleshooting tool `godot_troubleshoot` for the model. The agent preset and default-preset selection come from the separate private plugin [godot-creator-preset](../../godot-creator-preset/README.md); this package carries no preset rows and can reload at runtime. Zero runtime dependencies and no build step (the host uses only Node builtins plus `fetch`, and the client uses only baseline React).

### Out of the box

- A session-header status chip shows Godot connection state, `MCP N/32` occupancy and `project · scene`; the `Godot 创作` settings section shows integration diagnostics and a `释放进程` button for godot-ai process chains that are orphaned or whose Godot editor has closed.
- The model can use `godot-files` for project-file search/class/doc/exe/delete operations, `godot_check` for script parse self-check (automatic before requests and manual), `godot_launch` to start the editor, and `godot_troubleshoot` to diagnose and recover the Godot AI/MCP connection; works out of the box with zero runtime dependencies.

### Interaction with other plugins

- The agent preset and default-preset selection are provided by the separate private plugin `godot-creator-preset`; this package carries no preset rows and reloads independently.
- It shares the Godot AI addon and its MCP session quota (32 sessions; this plugin holds one) with other MCP clients, and observes `.gd` paths from any write-tool guard call for automatic `godot_check`; notices go through `noticeChannel`. `godot_troubleshoot` can edit `project.godot` addon entries and `$DSH_HOME/cordis.patch.yml` MCP rows, launch the editor, and release orphaned godot-ai processes — capabilities that touch host configuration and other Godot sessions.

### Customisation

- Open the `Godot 创作` settings section or call `GET/POST /api/godot-creator/config` to change `autotest`, listing/member limits, `godotExe`, `godotScanRoots` and `noticeChannel`; values persist at `$DSH_HOME/godot-creator-ui/config.json`. The executable also resolves from `GODOT_EXE`/`GODOT_EXE_CONSOLE` environment variables and `.dsh/godot/config.json`.
- Per-call controls include `godot_launch({force})`, `godot_troubleshoot({repair, launch, scan_roots})`, `godot-files` operations (`find`, `delete` with `force`/`continue_on_block`, `class`, `doc` with `generate`, `exe`); these are effective while the plugin is installed and the Godot editor/addon is available; the editor must be open for `godot_check`, and `repair=false` turns troubleshooting into diagnosis only.

## For developers

### Features and behavior

#### UI pieces

| Piece | Slot | Content |
|---|---|---|
| Status chip | `conversation.session.header.actions` | Status dot + `Godot` + `MCP N/32` occupancy reading + `project · scene`; hover shows diagnostics (first two lines are MCP connection and occupancy), click refreshes |
| Settings section `Godot 创作` | `settings.section` | Plugin-owned settings UI: settings fields plus the integration diagnostics card (backend version/tool face, attach protocol, MCP service version, session list, check time); the card's `释放进程` button lets the Owner clean up godot-ai process chains whose root parent has exited or whose Godot editor has closed |

Status dots: `ready` / `playing` (breathing) / `warn` (no editor) / `offline` (unreachable) / `denied` (missing credential) / `pending`.

#### Connection protocol

| Purpose | Call | Necessity |
|---|---|---|
| Editor session | `POST /mcp`: `initialize` → `notifications/initialized` → `tools/call session_manage(op=list)` | Primary source |
| Backend identity | `GET /godot-ai/status` | Optional enhancement |
| Transport credential | `http` field of `<capabilityDir>/http-<port>.json` → `Authorization: Bearer` | Required on Godot AI 4.3.0+ |

The port is discovered from the addon's built-in DSH configuration (`mcp-godot-ai` entry `--port` in `$DSH_HOME` or a profile patch), with priority `config.port` > discovered > `fallbackPort`; discovery and credential are cached for 60 s. The credential file is named from the platform default directory plus the discovered port; when absent no auth header is sent, and on 401 it is re-read once. Neither affects DSH's own stdio MCP connection.

#### Failure degradation

| Case | Behavior |
|---|---|
| `/godot-ai/status` renamed or non-JSON | Identity unknown; editor state still works, `reachable=true` |
| Session tool renamed | Reports session query failure with the current tool name, pointing to `sessionTool` |
| Missing/invalid credential | Chip `denied` with expected file path, never falsely `offline` |
| Rotated credential | One re-read and retry during this probe (`auth.retried`) |
| Session quota exhausted | Reports session quota exhausted and backs off for `sessionLimitBackoffMs` |
| Session recycled | Rebuilds once during this probe |
| Both sources unreachable | `offline`; the diagnostics card lists both reasons |
| Port occupied by another program | Chip reports port occupied; hover says neither endpoint answers |

#### Connection and occupancy

- The payload includes a `service` block: `connected` (backend reachable and session probe succeeded), `mcpConnected`, `portOpen`, `foreign` (port listening but neither endpoint answers), `leaseCount`/`leaseCapacity` (default 32, config key `leaseCapacity`), `heldByProbe`, `othersOccupying`.
- The chip shows `MCP N/32` after `Godot`; hover and the diagnostics card give `MCP connection` on line one and `MCP occupancy` on line two.
- `othersOccupying = leaseCount - heldByProbe`: this plugin holds exactly one session throughout; the rest are other holders.
- The MCP server session quota is `MAX_MCP_SESSIONS=32`, idle sessions recycle after 30 minutes, and excess returns `503 MCP_SESSION_LIMIT_REACHED`. This plugin holds exactly one session keyed by `(port, instance_nonce)`: one `tools/call` per probe, `DELETE` then one rebuild on 404, `DELETE` on unload, and backoff `sessionLimitBackoffMs` (default 60000) on quota errors.

#### Project-file tool `godot-files`

- **`op=find`**: type-aware search; noise extensions/dirs are filtered during traversal (`.uid`, `.import`, `.godot/`, `.trash/`, `*.tmp`); `type` accepts multiple values (`scene`/`script`/`csharp`/`resource`/`texture`/`audio`/`md`/`meta-md`/`other`); `type=meta-md` searches workspace `.dsh/public` papers and parses the `NNNN-` prefix and frontmatter, with `state` whitelist `active`/`superseded`/`refuted` and USAGE on invalid values; `type=meta-md` may omit `pattern` (defaults to `**/*.md`), and `state` only applies to documents declaring a state field, otherwise it returns empty with the reason. Results never include absolute paths.
- **`op=delete`**: deletes to the OS recycle bin (PowerShell VisualBasic FileIO); guardrails include lexical + realpath root confinement, a protected list (project root/`project.godot`/`.godot/`), symlink non-following, static `res://` reference interception (`force` bypasses); batch stops at the first blocked item (`continue_on_block` continues). After deletion an lstat read-back runs and failure reports `recycle_unverified` instead of claiming removed; the `root` parameter is not in the schema (tests call it directly).
- **`op=class`**: looks up the project global class hierarchy by `class_name`; data source is `.godot/global_script_class_cache.cfg`, returning base, ancestor chain (stops at a non-script base marked `engine`), direct descendants (`recursive=true` for the full subtree), source path, and optionally the first `N` source lines with `head=N`; a project never imported in the editor reports USAGE with the reason.
- **`op=doc`**: reads class docs by class name; prefers class-reference XML generated by `--doctool` (agreed location `.godot/godot-files/docs/<Class>.xml`), otherwise falls back to script `##` comments (class-level comment block first, `members=true` includes member comments); `generate=true` runs `--headless --doctool` once using the executable resolved by `op=exe` into `.godot/godot-files/docs/doc/classes/`; if the XML has structure only without prose it reports `structure only` and points to MCP `api_manage` or online docs; with neither available it reports USAGE.
- **`op=exe`**: resolves the Godot executable in order: env `GODOT_EXE` / `GODOT_EXE_CONSOLE` → plugin config `godotExe`/`godotExeConsole` → workspace config `.dsh/godot/config.json` (`{exe, console}`) → filesystem scan for the newest install → `unresolved`; returns `editor`/`console`/`source`/`version`/`configPath` plus two paste-ready environment-variable lines.

#### Script self-check `godot_check`

- **Disk truth**: reads the file from disk, then writes the same content back through `filesystem_manage.write_text`, so one call performs filesystem sync (including `class_name` registration) and returns parse diagnostics without starting the game or needing window focus.
- **Automatic mode**: `tools.guard` records `.gd` paths in write-tool arguments and the calling session id; `agent/request` checks only paths owned by this session before the model's next request. Failure injects one `developer/message` or `user/message` (`noticeChannel`, at most 6 lines of `path:line: text`); success stays silent and records a content-hash pass marker.
- **Ownership and concurrency**: other sessions' edits never enter this session's actionable notice; they arrive as a read-only summary (`workspace state outside your assignment`) with session id and path only, no error text or fix; the summary uses a recent-change ledger with a 10-minute TTL.
- **Manual mode**: the model can call `godot_check(paths?)` directly (omitting `paths` checks scripts written since the last check); registered tools bridge into PTC `run_code`, sharing one implementation across modes.
- **Cache semantics**: passes are cached by content hash and skipped while unchanged; failures are not cached and are rechecked before every request, turning green and silent immediately after a fix.
- **Limits**: `.gd` only; the project must be open in the editor; the write-back is byte-for-byte identical and never overwrites unsaved editor edits (call `scene_open(force_reload)` first in that case).

#### Quick launch `godot_launch` and troubleshooting `godot_troubleshoot`

- **Executable resolution** (shared by both tools and `godot-files(op="exe")`): env `GODOT_EXE` / `GODOT_EXE_CONSOLE` → plugin config `godotExe`/`godotExeConsole` → workspace `.dsh/godot/config.json` → filesystem scan for the newest install → `unresolved`; no machine-specific path is embedded in source.
- **Filesystem scan**: roots come from `godotScanRoots` (array or semicolon-separated string) or env `GODOT_SCAN_ROOTS`; when unset it scans the project root, its two parent directories, and the user's Desktop and Downloads. Only directories starting with `Godot` are descended; candidates are ordered by `Godot_vX.Y[.Z]-channel` version (stable > rc > beta > alpha), non-`.exe` files such as `.lnk` are ignored, and the matching `_console.exe` in the same directory is paired.
- **`godot_launch({force?})`**: starts the Godot editor with the resolved executable, scanning automatically when nothing is configured. When the chosen executable is older than the newest scanned version it starts without project arguments (stays on the editor start screen and does not open the project); `force=true` opens the project anyway (`--editor --path <project root>`). Returns pid, source, version, `stale` and `openedProject`. After spawning it watches the `launchVerifyMs` window (default 1500ms): an immediate exit or asynchronous spawn error returns `launched=false` with `exitCode`/`signal` and the reason (for example blocked by anti-cheat or security software), instead of treating spawn success as a successful launch.
- **`godot_troubleshoot({repair?, launch?, scan_roots?})`**: checks the Godot executable, the DSH `mcp-godot-ai` port configuration, the Godot AI Addon (`project.godot` `[editor_plugins]`), the MCP channel and port occupation. By default it attempts recovery: clear caches, release and reset the MCP session and backoff, re-read the capability, rediscover the port, re-probe; if still down and the port is not foreign and an executable exists (and `launch` is not false), it starts the editor. Returns `status` (`healthy`/`recovered`/`launched`/`editor_not_running`/`unrecovered`), `editorRunning`, `checks` (including `editor_running`), `missing`, `recovery` and scan result; an MCP service that answers with no active editor session is reported as `editor_not_running`; `repair=false` diagnoses only.
- **MCP startup resolution check (`mcp_startup`)**: when `mcp-godot-ai` launches through `uvx` with a pinned `godot-ai==<version>` and online resolution flags (`--index`/`--default-index`/`--find-links`) but no `--offline`, the troubleshooter inspects the local uv cache (`uvCacheDirs` config, `UV_CACHE_DIR`, or platform cache defaults) for `godot_ai-<version>.dist-info`; when the channel is down and the cached package exists, the check fails and repair inserts `--offline` after the `uvx` executable in the args, recording `recovery repair_mcp_offline` and asking for a DSH restart to relaunch the MCP server from cache; with no cache it reports a network/proxy or cache-warming hint without writing the config. The check passes when the channel is already up.
- **Disabled addon and MCP injection checks**: `godot_ai_addon` now passes only when a Godot AI addon is enabled in `project.godot` `[editor_plugins]` and its `plugin.cfg` exists on disk (an answering MCP service no longer masks a disabled addon); repair writes the addon entry into `project.godot` and restores the addon's `_mcp_game_helper` autoload entry. `dsh_mcp_config` parses `$DSH_HOME/cordis.patch.yml` (and profile patches) and requires the `mcp-godot-ai` entry to be nested under `- insert:` with config and port; a missing entry reports not injected, a plain top-level row is reported inert, and repair migrates a plain row into an insert row; when the entry is entirely missing, repair calls Godot AI `client_manage` (`op=configure`, `params={client:"deepseek_harness"}`; timeout from `toolSurfaceConfigureTimeoutMs`, default 90000ms to cover its 85s ceiling) and verifies the file read-back, falling back to an actionable message if that call fails. The entry shape matches Godot AI's `deepseek_harness` / `McpDshStrategy`: a `- insert:` row in the top-level list of `$DSH_HOME/cordis.patch.yml` containing `id: mcp-godot-ai`, `name: '@deepseek-ai/dsh-mcp-client'` and `config` (`serverName`, `transport: stdio`, `command`, `args`, or `transport: streamable-http` with `url`); a plain top-level row is inert in DSH. `editor_running` detects the real Godot editor process independently of the MCP session: a running process without a session reports `editor_running_mcp_down`, does not edit the running editor's configuration, and does not launch a duplicate editor; unsupported process detection refuses to launch blindly. A fresh editor process still inside `editorStartupGraceMs` (default 15000ms) before its MCP session is up is reported as `editor_starting`, explicitly waiting for the addon and MCP initialization instead of misreporting a disabled addon.

#### Tool cost magnitude

`node test/tool-cost.mjs` attributes each tool's argument cost, miss result and cache-hit magnitude from `tool/call`, `tool/result` and `assistant/message` and prints a report; `godot-files` `find` replaces a shell glob-plus-filter in one round trip, `meta-md` search replaces reading file heads one by one, and `delete` includes reference scanning roughly comparable to one project-wide grep.

### Interfaces and configuration

- `GET /api/godot-creator/status`: returns the Godot AI integration snapshot rendered by the chip and diagnostics card.
- `GET/POST /api/godot-creator/config`: reads or writes Web settings fields, persisted at `$DSH_HOME/godot-creator-ui/config.json`.
- `POST /api/godot-creator/processes/release`: terminates godot-ai process chains whose root parent has exited or whose Godot editor has closed (including a chain whose parent DSH process is still alive after the editor was shut down) while preserving MCP processes still anchored to an active parent chain and a running editor; returns `released`, `active`, `remaining` and `failed`, and only accepts same-origin requests.
- Settings fields: `autotest` (auto-check switch; manual `godot_check` still works when off), `godotFilesFindLimit` (default listing cap for `find`/`class`), `godotFilesMembersLimit` (member cap for `doc`), `godotExe` (executable path override; empty falls through to config/scan), `godotScanRoots` (scan roots, semicolon-separated), `noticeChannel` (`context`=`developer/message`, `user`=`user/message`).
- Host config defaults: `host=127.0.0.1`, `port` from config/discovery/`fallbackPort=8000`, `statusPath=/godot-ai/status`, `mcpPath=/mcp`, `sessionTool=session_manage`, `serverName=godot-ai`, `discoverTtlMs=60000`, `capabilityTtlMs=60000`, `sessionLimitBackoffMs=60000`, `leaseCapacity=32`, `cacheTtlMs=1500`; `dshHome` and `capabilityDir` override discovery locations (`capabilityDir=""` disables credential lookup).

### Storage and limits

#### Structure

```text
plugin/
├─ package.json      # dsh.bundle.patch + dsh.client{platform:web}
├─ cordis.patch.yml  # host row
└─ lib/
   ├─ index.js       # host: status probe, settings routes, tool registration
   ├─ client.js      # client: status chip, diagnostics card and settings fields
   ├─ godot-files.js # godot-files tool
   ├─ autotest.js    # automatic/manual godot_check
   ├─ godot-exe.js   # Godot executable resolution and filesystem scan
   ├─ godot-ops.js   # godot_launch and godot_troubleshoot tools
   ├─ process-release.js # releases orphaned godot-ai process chains
   └─ settings.js    # settings persistence and HTTP endpoint
├─ skills/godot-ai-orchestration/  # bundled skill, provisioned to $DSH_HOME/skills on activation
```

#### Known tradeoffs

- Does not rebuild the skill market, creator drawer or preset walkthrough.
- The chip does not use the official Godot icon (avoids inline SVG).
- The host performs the MCP handshake itself without an SDK; one version-sensitive endpoint remains `/godot-ai/status` (configurable via `statusPath`).

### Install and tests

```text
plugin_manager(action="install_bundle", target="<repo root>/dsh-plugins/godot-creator/plugin")
```

After changing an installed bundle, disable then re-enable it with `set_bundle`; restart DSH if that fails.

```bash
node test/audit.mjs            # 81 passed, 0 failed
node test/godot-files.test.mjs # RESULT godot-files: pass=41 fail=0
node test/autotest.mjs         # RESULT autotest: PASS
node test/settings.mjs         # RESULT settings: PASS
node test/godot-ops.test.mjs   # RESULT godot-ops: pass=65 fail=0
node test/tool-cost.mjs        # cost magnitude report
```