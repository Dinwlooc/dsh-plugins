# godot-creator

[![license](https://img.shields.io/github/license/Dinwlooc/dsh-plugins.svg)](../LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

[English](README.md) | **简体中文**

## 面向用户

### 定位

DeepSeek Harness 的 Godot Creator 插件包：通过 MCP 工具面（`mcp__godot-ai__*`）操作 Godot 编辑器，提供状态与诊断界面、项目文件工具、脚本自检工具、快速启动与排障工具、技能层与流程模板。Agent 预设与默认预设选择由独立内部插件 [godot-creator-preset](../godot-creator-preset/README.md) 承载，本包可在运行时重载；
> 预设行高度定制且重载会导致会话卡死，故拆到不发布的私有插件。

### 开箱即用

- 提供经 MCP 工具面操作 Godot 编辑器的能力、会话头顶部状态芯片与诊断卡、项目文件操作（`godot-files`）、自动/手动脚本自检（`godot_check`）、编辑器启动（`godot_launch`）与 MCP 排障（`godot_troubleshoot`），以及按需加载的 `godot-ai-orchestration` 技能与两个流程模板。
- 从 `plugin/` 目录安装；Godot 按环境变量、插件配置、工作区 `.dsh/godot/config.json` 或自动扫描解析，源码不内置本机路径。

### 与其他插件的相互作用

- Agent 预设与默认预设选择由独立内部插件 `godot-creator-preset` 提供；本包不含预设行，预设改动对新会话生效（运行时重载预设行需重启 DSH）。
- 同名技能可被项目技能目录覆盖；插件与同一 Godot AI Addon 的其他客户端共享 MCP 会话额度，其排障可编辑 `project.godot` 与 `$DSH_HOME/cordis.patch.yml` 并启动编辑器；激活时技能同步到 `$DSH_HOME/skills/`。

### 自定义行为

- 通过设置页「Godot 创作」区块或插件 HTTP 设置端点配置；工具参数、HTTP 路由、设置字段与 bundle 键见 [plugin/README.md](plugin/README.md)。Godot 可执行文件解析顺序为环境变量 → 插件配置 → 工作区 `.dsh/godot/config.json` → 文件系统扫描。
- 维护位置：视觉层改 `plugin/lib/client.js`（刷新页面），状态探测与工具改 host 文件（`set_bundle` 关闭再启用），预设行改 `../godot-creator-preset/cordis.patch.yml`（需重启 DSH），技能改 `plugin/skills/godot-ai-orchestration/`（无需重装），流程模板只改 `workflows/catalog.json`。细节与验证命令见 [plugin/README.md](plugin/README.md)。

## 面向开发者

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