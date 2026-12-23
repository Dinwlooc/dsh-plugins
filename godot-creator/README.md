# godot-creator

[![license](https://img.shields.io/github/license/Dinwlooc/dsh-plugins.svg)](../LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

**English** | [简体中文](README.zh-CN.md)

## For users

### Overview

Godot Creator plugin package for DeepSeek Harness: operates the Godot editor through the MCP tool surface (`mcp__godot-ai__*`) and supplies status and diagnostics UI, project-file tools, a script self-check tool, quick-launch and troubleshooting tools, a skill layer and workflow templates. The agent preset and default-preset selection live in the separate internal plugin [godot-creator-preset](../godot-creator-preset/README.md); this package can reload at runtime. The preset rows are heavily customised and reloading them wedges the session, so they are isolated in an unpublished private plugin.

### Out of the box

- Enables Godot editor operation through the MCP tool surface, a session-header status chip and diagnostics card, project-file operations (`godot-files`), automatic and manual script checks (`godot_check`), editor launch (`godot_launch`) and MCP troubleshooting (`godot_troubleshoot`), plus the on-demand `godot-ai-orchestration` skill and two workflow templates.
- Installs from the `plugin/` directory; Godot resolves from environment variables, plugin config, workspace `.dsh/godot/config.json` or an automatic scan without any machine-specific path in source.

### Interaction with other plugins

- The agent preset and default-preset selection are supplied by the separate internal plugin `godot-creator-preset`; preset rows are not part of this package, and preset changes take effect for new sessions (or require a DSH restart when reloading preset rows).
- Same-name skills can be overridden by project skill directories; the plugin shares the Godot AI addon and its MCP session quota with other clients, and its troubleshooting can edit `project.godot` and `$DSH_HOME/cordis.patch.yml` and launch the editor. Skill files are provisioned to `$DSH_HOME/skills/` on activation.

### Customisation

- Configure through the `Godot 创作` settings section or the plugin's HTTP settings endpoint; tool parameters, HTTP routes, settings fields and bundle keys are documented in [plugin/README.md](plugin/README.md). Godot executable resolution order is env → plugin config → workspace `.dsh/godot/config.json` → filesystem scan.
- Maintenance paths: edit `plugin/lib/client.js` for the visual layer (refresh page), host/tool files for probing and tools (`set_bundle` disable/enable), preset rows in `../godot-creator-preset/cordis.patch.yml` (DSH restart), skills under `plugin/skills/godot-ai-orchestration/` (no reinstall), and only `workflows/catalog.json` for workflow templates. Details and validation commands are in [plugin/README.md](plugin/README.md).

## For developers

### Features and behavior

#### Composition

| Layer | Carrier | Content |
|---|---|---|
| Agent preset and default selection | `preset-godot-creator` and `agent-preset-registry` rows in `../godot-creator-preset/cordis.patch.yml` | Separate private plugin carrying the persona prompt, tool surface and default preset; this package reloads independently |
| Visual and settings layer | `godot-creator-ui` row in the same file plus `plugin/lib/` | Session-header status chip plus the plugin-owned `Godot 创作` settings section containing settings fields and the diagnostics card |
| Project-file tool | `plugin/lib/godot-files.js` | `godot-files`: type-aware `find`, recycle-bin `delete`, `class`, `doc`, `exe` ops |
| Script self-check tool | `plugin/lib/autotest.js` | `godot_check`: automatic/manual parse checks and runtime-error notices for changed `.gd` scripts |
| Launch and troubleshooting tools | `plugin/lib/godot-exe.js`, `plugin/lib/godot-ops.js` | `godot_launch`: starts Godot from config or an automatic scan, keeping an older executable at the start screen; `godot_troubleshoot`: recovers a broken MCP channel and reports missing dependencies |
| Skills | `plugin/skills/godot-ai-orchestration/` | One skill entry plus 12 domain sections under `sections/`, bundled and provisioned to `$DSH_HOME/skills/` on activation |
| Workflow templates | `workflows/catalog.json` (authoritative) plus the skill section index | Two workflow templates; only catalog is maintained, the skill section is an index |

#### Skill loading

Skills load on demand and are not in every prompt; same-name skills can be overridden by project skill dirs. Godot executable resolution is env → plugin config → workspace `.dsh/godot/config.json` → filesystem scan for the newest install; no machine-specific path is embedded in source.

### Interfaces and configuration

- External interfaces: status chip and diagnostics card, project-file tool `godot-files`, script self-check tool `godot_check`, quick-launch tool `godot_launch`, troubleshooting tool `godot_troubleshoot`, skill `godot-ai-orchestration` and two workflow templates; tool parameters, HTTP routes, settings fields and bundle config keys are in [plugin/README.md](plugin/README.md).
- Agent preset `preset-godot-creator` and default preset registration `agent-preset-registry` belong to the separate internal plugin [godot-creator-preset](../godot-creator-preset/README.md).

### Storage and limits

#### Directory layout

```text
godot-creator/
├─ plugin/
│  ├─ package.json              # dsh.bundle.patch + dsh.client
│  ├─ cordis.patch.yml          # host row
│  ├─ lib/{index,client,godot-files,godot-ops,autotest,godot-exe,settings}.js
│  ├─ test/{audit,autotest,godot-files.test,godot-ops.test,settings,tool-cost}.mjs
│  ├─ skills/godot-ai-orchestration/
│  │  ├─ SKILL.md
│  │  └─ sections/*.md         # 12 domain sections
│  └─ README.md
├─ workflows/catalog.json       # authoritative workflow data
└─ THIRD_PARTY_NOTICES.md       # attribution and licenses
```

- Attribution and licenses of third-party skills and workflow templates are covered by the repository root README; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

### Install and tests

#### Install and update

Install or update the `plugin/` directory through `plugin_manager`:

```text
plugin_manager(action="install_bundle", target="<repo root>/dsh-plugins/godot-creator/plugin")
```

After changing content of an installed bundle, disable then re-enable it with `set_bundle` to reload the composition; preset changes affect new sessions:

```text
plugin_manager(action="set_bundle", target="@dinwlooc/godot-creator-ui", enabled=false)
plugin_manager(action="set_bundle", target="@dinwlooc/godot-creator-ui", enabled=true)
```

#### Maintenance

| Change | Where | Effect |
|---|---|---|
| Persona / preset tool set / default preset | preset rows in `../godot-creator-preset/cordis.patch.yml` | Requires a DSH restart (reloading the preset at runtime wedges the session) |
| Visual layer (client) | `plugin/lib/client.js` | Refresh the page |
| Status probing and tools (host) | `plugin/lib/index.js`, `godot-files.js`, `autotest.js`, etc. | `set_bundle` disable + enable; restart DSH if needed |
| Domain skills | `SKILL.md` or `sections/*.md` under `skills/godot-ai-orchestration/` | No reinstall needed (directory is referenced directly) |
| Workflow templates | Edit only `workflows/catalog.json` | Sync the skill index section only when template id/name/inputs change |
| Godot AI upgrade | Check tool routing and verification baseline in `SKILL.md` | Read editor state once to confirm the tool surface |

- Skill frontmatter requires `name` (kebab-case) and `description`; unknown keys are ignored. Skills are discovered only from top-level `<name>/SKILL.md`, with bodies loaded on demand.
- Upstream sources, version baselines and licenses for skills and workflow templates are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md); on upgrade compare upstream, update the skills, and keep `workflows/catalog.json` in sync.

#### Uninstall

```text
plugin_manager(action="set_bundle", target="@dinwlooc/godot-creator-ui", enabled=false)   # disable, keep dependency
plugin_manager(action="remove_bundle", target="@dinwlooc/godot-creator-ui")              # remove dependency and node_modules
```

#### Tests

Run from `godot-creator/`:

```bash
node plugin/test/audit.mjs            # 79 passed, 0 failed
node plugin/test/godot-files.test.mjs # RESULT godot-files: pass=41 fail=0
node plugin/test/godot-ops.test.mjs   # RESULT godot-ops: pass=27 fail=0
node plugin/test/autotest.mjs         # RESULT autotest: PASS
node plugin/test/settings.mjs         # RESULT settings: PASS
node plugin/test/tool-cost.mjs        # tool-call cost magnitude report
```