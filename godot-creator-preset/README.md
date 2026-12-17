# godot-creator-preset

[中文](#中文) · [English](#english)

## 中文

### 定位

内部私有插件（`private: true`，不发布到 npm）：承载高度定制的 Godot Creator Agent 预设 `godot-creator` 与新会话默认预设选择。它与宿主/工具插件 [godot-creator](../godot-creator/README.md) 分离，使宿主插件可在运行时重载而不触碰预设组件；预设一旦重载，会话需重启 DSH 才能恢复。

### 功能与行为

- 声明 Agent 预设 `godot-creator`（order 5）：与本部署的 standard 预设对齐的插件清单、persona 提示词与工具面；工具由 `@dinwlooc/godot-creator-ui` 宿主插件全局注册。
- 通过 `lib/preset-safe.js` 注册预设：先按官方注册面注册，再读取注册表自检结果 `broken`，只丢弃报告无法启动的行后重新注册，避免单个失效插件行拖垮整个预设。
- 通过 `agent-preset-registry` 把新会话默认预设选择为 `godot-creator`（`default: standard`）。
- 预设的 persona 与插件清单高度定制，只适用于本项目环境。

### 接口与配置

- 无模型面工具、HTTP 路由与 Web 设置字段。
- 预设行配置键：`preset-godot-creator`（`id`、`name`、`description`、`order`、`plugins`）与 `agent-preset-registry`（`default`、`selectedDefault`）。
- 安装：`plugin_manager(action="install_bundle", target="<仓库根>/dsh-plugins/godot-creator-preset")`；本地 link 安装，安装或修改后需重启 DSH 生效。

### 存储与边界

- 无持久化文件；预设定义保存在 `cordis.patch.yml`，运行时注册到 DSH 的会话预设注册表。
- `plugins` 清单需与本机 DSH 的 standard 预设对齐；DSH 升级后若移除或改名某个包，预设激活会失败，需同步该清单。
- 不随 npm 发布，也不提供跨环境通用配置。

### 安装与测试

- 无独立测试套件；预设行兼容性由 `godot-creator/plugin/test/audit.mjs` 的 P10–P13 检查覆盖。
- 验证命令（在 `dsh-plugins/` 下）：`node godot-creator/plugin/test/audit.mjs`。

## English

### Overview

Internal private plugin (`private: true`, not published to npm): carries the heavily customised Godot Creator agent preset `godot-creator` and the default-preset selection for new sessions. It is separated from the host/tool plugin [godot-creator](../godot-creator/README.md) so the host plugin can reload at runtime without touching the preset component; once the preset is reloaded, sessions require a DSH restart to recover.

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
