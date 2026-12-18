# godot-creator

[中文](#中文) · [English](#english)

## 中文

### 定位

DeepSeek Harness 的 Godot Creator 插件包：通过 MCP 工具面（`mcp__godot-ai__*`）操作 Godot 编辑器，提供状态与诊断界面、项目文件工具、脚本自检工具、快速启动与排障工具、技能层与流程模板。Agent 预设与默认预设选择由独立内部插件 [godot-creator-preset](../godot-creator-preset/README.md) 承载，本包可在运行时重载；
> 预设行高度定制且重载会导致会话卡死，故拆到不发布的私有插件。

### 功能与行为

#### 组成

| 层 | 承载 | 内容 |
|---|---|---|
| Agent 预设与默认预设选择 | `../godot-creator-preset/cordis.patch.yml` 的 `preset-godot-creator` 与 `agent-preset-registry` 行 | 独立私有插件承载 persona 提示词、工具面与默认预设；本包可单独重载 |
| 视觉与设置层 | 同文件的 `godot-creator-ui` 行 + `plugin/lib/` | 会话头状态芯片 + 插件自有设置页「Godot 创作」中的设置字段与集成诊断卡 |
| 项目文件工具 | `plugin/lib/godot-files.js` | `godot-files`：类型感知 `find`、回收站 `delete`、`class`、`doc`、`exe` 操作 |
| 脚本自检工具 | `plugin/lib/autotest.js` | `godot_check`：改过的 `.gd` 脚本自动/手动解析自检与运行错误提示 |
| 启动与排障工具 | `plugin/lib/godot-exe.js`、`plugin/lib/godot-ops.js` | `godot_launch`：按配置或自动扫描启动 Godot，旧版本默认停在开始界面；`godot_troubleshoot`：恢复断裂 MCP 通道并检出缺失依赖 |
| 技能 | `plugin/skills/godot-ai-orchestration/` | 1 条技能入口 + `sections/` 下 12 个领域分节，随包分发并在激活时同步到 `$DSH_HOME/skills/` |
| 工作流模板 | `workflows/catalog.json`（权威）+ 技能分节索引 | 2 个流程模板；只维护 catalog，技能分节只给索引 |

#### 技能加载

技能按需加载，不在每轮提示词里；同名技能可被项目技能目录覆盖。Godot 可执行文件解析顺序为环境变量 → 插件配置 → 工作区 `.dsh/godot/config.json` → 文件系统扫描最新版本，源码不内置本机路径。

### 接口与配置

- 对外接口：状态芯片与集成诊断卡、项目文件工具 `godot-files`、脚本自检工具 `godot_check`、快速启动工具 `godot_launch`、排障工具 `godot_troubleshoot`、技能 `godot-ai-orchestration` 与 2 个流程模板；工具参数、HTTP 路由、设置字段与 bundle 配置键见 [plugin/README.md](plugin/README.md)。
- Agent 预设 `preset-godot-creator` 与默认预设注册 `agent-preset-registry` 属于独立内部插件 [godot-creator-preset](../godot-creator-preset/README.md)。

### 存储与边界

#### 目录

```text
godot-creator/
├─ plugin/
│  ├─ package.json              # dsh.bundle.patch + dsh.client
│  ├─ cordis.patch.yml          # host 行
│  ├─ lib/{index,client,godot-files,godot-ops,autotest,godot-exe,settings}.js
│  ├─ test/{audit,autotest,godot-files.test,godot-ops.test,settings,tool-cost}.mjs
│  ├─ skills/godot-ai-orchestration/
│  │  ├─ SKILL.md
│  │  └─ sections/*.md         # 12 个领域分节
│  └─ README.md
├─ workflows/catalog.json       # 流程模板权威数据源
└─ THIRD_PARTY_NOTICES.md       # 归属与许可
```

- 第三方技能与流程模板的归属与许可由仓库根 README 统一说明，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

### 安装与测试

#### 安装与更新

通过 `plugin_manager` 安装或更新 `plugin/` 目录：

```text
plugin_manager(action="install_bundle", target="<仓库根>/dsh-plugins/godot-creator/plugin")
```

已安装后修改内容可用 `set_bundle` 关闭再启用让组合重新读取；预设改动对新会话生效：

```text
plugin_manager(action="set_bundle", target="@dinwlooc/godot-creator-ui", enabled=false)
plugin_manager(action="set_bundle", target="@dinwlooc/godot-creator-ui", enabled=true)
```

#### 维护

| 要改什么 | 改哪里 | 生效方式 |
|---|---|---|
| Persona / 预设工具集 / 默认预设 | `../godot-creator-preset/cordis.patch.yml` 的 preset 行 | 需重启 DSH（运行时重载预设会卡死会话） |
| 视觉层（client） | `plugin/lib/client.js` | 刷新页面 |
| 状态探测与工具（host） | `plugin/lib/index.js`、`godot-files.js`、`autotest.js` 等 | `set_bundle` 关闭再启用；不行再重启 DSH |
| 领域技能 | `skills/godot-ai-orchestration/` 下的 `SKILL.md` 或 `sections/*.md` | 无需重装（目录直接被引用） |
| 流程模板 | 只改 `workflows/catalog.json` | 仅在模板 id/名称/输入清单变化时同步技能索引分节 |
| Godot AI 升级 | 核对 `SKILL.md` 的工具路由与验证基线 | 跑一次编辑器状态读取确认工具面 |

- 技能 frontmatter 须含 `name`（kebab-case）与 `description`；未知键会被忽略。技能只从顶层 `<name>/SKILL.md` 发现，正文按需加载。
- 技能与流程模板的上游来源、版本基线与归属许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)；升级时比对上游后回写技能，并同步 `workflows/catalog.json`。

#### 卸载

```text
plugin_manager(action="set_bundle", target="@dinwlooc/godot-creator-ui", enabled=false)   # 停用，保留依赖
plugin_manager(action="remove_bundle", target="@dinwlooc/godot-creator-ui")              # 移除依赖与 node_modules
```

#### 测试

在 `godot-creator/` 下运行：

```bash
node plugin/test/audit.mjs            # 79 passed, 0 failed
node plugin/test/godot-files.test.mjs # RESULT godot-files: pass=41 fail=0
node plugin/test/godot-ops.test.mjs   # RESULT godot-ops: pass=27 fail=0
node plugin/test/autotest.mjs         # RESULT autotest: PASS
node plugin/test/settings.mjs         # RESULT settings: PASS
node plugin/test/tool-cost.mjs        # 输出工具调用成本量级报告
```

## English

### Overview

Godot Creator plugin package for DeepSeek Harness: operates the Godot editor through the MCP tool surface (`mcp__godot-ai__*`) and supplies status and diagnostics UI, project-file tools, a script self-check tool, quick-launch and troubleshooting tools, a skill layer and workflow templates. The agent preset and default-preset selection live in the separate internal plugin [godot-creator-preset](../godot-creator-preset/README.md); this package can reload at runtime. The preset rows are heavily customised and reloading them wedges the session, so they are isolated in an unpublished private plugin.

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
