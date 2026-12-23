# godot-creator-preset

[![license](https://img.shields.io/github/license/Dinwlooc/dsh-plugins.svg)](../LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

**English** | [简体中文](README.zh-CN.md)

## For users

### Overview

Internal private plugin (`private: true`, not published to npm): carries the heavily customised Godot Creator agent preset `godot-creator` and the default-preset selection for new sessions. It is separated from the host/tool plugin [godot-creator](../godot-creator/README.md) so the host plugin can reload at runtime without touching the preset component; once the preset is reloaded, sessions require a DSH restart to recover.

### Out of the box

- After installation and a DSH restart, the plugin declares the `godot-creator` agent preset (order 5) and selects it as the default preset for new sessions, giving this project's customised persona prompt, plugin list and tool surface.
- Preset registration drops only rows that the host reports as unable to start, so one broken plugin row does not take down the whole preset.

### Interaction with other plugins

- The preset's tools are registered globally by the `@dinwlooc/godot-creator-ui` host plugin; without that host plugin the preset exposes no creator tools.
- The `plugins` list must stay aligned with this machine's DSH standard preset; if a DSH upgrade removes or renames a package, preset activation fails and the list must be updated. Selecting `godot-creator` as default changes which preset new sessions use.

### Customisation

- There are no model-facing tools, HTTP routes or Web settings fields; adjust the preset through the `cordis.patch.yml` rows `preset-godot-creator` (`id`, `name`, `description`, `order`, `plugins`) and `agent-preset-registry` (`default`, `selectedDefault`).
- Install with `plugin_manager(action="install_bundle", target="<repo root>/dsh-plugins/godot-creator-preset")` or a local link; installing or modifying requires a DSH restart to take effect, and reloading the preset component itself leaves sessions needing a DSH restart.

## For developers

### Features and behavior

- Declares the agent preset `godot-creator` (order 5): plugin list aligned with this deployment's standard preset, persona prompt and tool surface; tools are registered globally by the `@dinwlooc/godot-creator-ui` host plugin.
- Registers the preset through `lib/preset-safe.js`: registers on the official surface, reads the registry self-check `broken`, drops only rows reported as unable to start and registers again, so one broken plugin row does not take down the whole preset.
- Selects `godot-creator` as the default preset for new sessions through `agent-preset-registry` (`default: standard`).
- The persona and plugin list are heavily customised for this project environment only.

### Interfaces and configuration

- No model-facing tools, HTTP routes or Web settings fields.
- Preset row config keys: `preset-godot-creator` (`id`, `name`, `description`, `order`, `plugins`) and `agent-preset-registry` (`default`, `selectedDefault`).
- Install: `plugin_manager(action="install_bundle", target="<repo root>/dsh-plugins/godot-creator-preset")`; local link install; installing or modifying requires a DSH restart to take effect.

### Storage and limits

- No persisted files; the preset definition lives in `cordis.patch.yml` and registers into the DSH session preset registry at runtime.
- The `plugins` list must stay aligned with this machine's DSH standard preset; if a DSH upgrade removes or renames a package, preset activation fails and the list must be updated.
- Not published to npm and not portable across environments.

### Install and tests

- No independent test suite; preset row compatibility is covered by checks P10–P13 in `godot-creator/plugin/test/audit.mjs`.
- Verification command (from `dsh-plugins/`): `node godot-creator/plugin/test/audit.mjs`.