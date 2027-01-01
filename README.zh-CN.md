# dsh-plugins

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

[English](README.md) | **简体中文**

## 面向用户

### 定位

DeepSeek Harness 插件集合。每个子目录是一个独立的 DSH bundle，可单独安装、单独发版；发布到 npm 的包统一使用 `@dinwlooc/` 作用域。各包 README 遵守统一的 [插件 README 书写标准](docs/readme-standard.md)，插件开发遵守 [插件开发规则书](docs/plugin-rulebook.md)。

### 包清单

包按开发路线与内外可用情况分组。集成平台插件是仓库当前的主线：安全官是代表原型，安全官与预算官采用与其他插件不同的开发思路。内部插件因尚未经过内部验证或属于临时定制而不发布，未来可能转换为或集成到可发布插件中。

#### 集成平台插件（主线）

| 目录 | npm 包 | 版本 | 状态 | 说明 |
|---|---|---|---|---|
| `dsh-security-officer/` | `@dinwlooc/dsh-security-officer` | 0.5.2 | 已发布 | 插件安全官：能力审计（命中位置与风险类型、本地插件隐私密钥告警）、与核心解耦的联动兼容层、宿主运行健康、双入口主页与事件驱动刷新，支持一键全量扫描/更新与统一检查的全面安全更新 |
| `dsh-budget-officer/` | `@dinwlooc/dsh-budget-officer` | 0.2.1 | 已发布 | 预算官：只读聚合套餐额度、余额与预算控制记录，提供联动矩阵、建议安装项、统一预算方案预览/记录、带安全宿主终端呼出的 CLI 登录清单，以及可折叠预算记录与环形贡献图 |

#### 其他已发布插件

| 目录 | npm 包 | 版本 | 状态 | 说明 |
|---|---|---|---|---|
| `dsh-request-guard/` | `@dinwlooc/dsh-request-guard` | 1.1.3 | 已发布 | 四层请求护栏：写入层补 id、请求层修消息、错误层自愈重试、无法修复时小步回退并注入警告；内置会话修复引擎，支持会话加载时自动修复可确定的 V4 关系损坏 |
| `dsh-open-source-sentinel/` | `@dinwlooc/dsh-open-source-sentinel` | 0.1.2 | 已发布 | 开源发布与安全哨兵：检测仓库布局与各插件许可、发布元数据与 DSH 适配，并在高风险文件写入后注入静态安全提示 |
| `dsh-exploration-guard/` | `@dinwlooc/dsh-exploration-guard` | 1.1.1 | 已发布 | 按任务进展熔断探索黑洞（软/硬阈值、时间线进度工具与声明面解锁提示） |
| `meta-tools/` | `@dinwlooc/dsh-meta-tools` | 1.5.0 | 已发布 | 元层库工具与宿主集成：路由、席位/任务类型注册表、别名、主题、工具库、知识库门禁、统忆层、兼容 DSH 0.3.x/0.4.x 的工具检索与提示词注入 |
| `budget-watch/` | `@dinwlooc/dsh-budget-watch` | 0.8.3 | 已发布 | 只提醒不中断的 token 预算看门狗 |
| `dsh-file-ops/` | `@dinwlooc/dsh-file-ops` | 0.5.1 | 已发布 | 结构化文本操作、`.md`/`.gd` 读写整形与工具结果压缩 |
| `godot-creator/` | `@dinwlooc/godot-creator-ui`（bundle 内包） | 1.2.0 | 已发布 | Godot Creator 宿主/工具：状态面板、`godot-files` / `godot_check` / `godot_launch` / `godot_troubleshoot` 与随包技能 |

#### 内部插件（不发布）

| 目录 | npm 包 | 版本 | 状态 | 说明 |
|---|---|---|---|---|
| `prompt-presets/` | `@dinwlooc/dsh-prompt-presets` | 0.1.0 | 内部（`private`） | 输入框上方模板与手动拨款工具条 |
| `dsh-cache-keepalive/` | `@dinwlooc/dsh-cache-keepalive` | 0.3.0 | 内部（`private`） | 前缀缓存保活与过期预警 |
| `godot-creator-preset/` | `godot-creator-preset` | 0.1.0 | 内部（`private`，不发布） | Godot Creator 预设与默认预设选择（高度定制，从宿主包独立，避免重载卡死会话） |

#### 工具

| 目录 | npm 包 | 版本 | 状态 | 说明 |
|---|---|---|---|---|
| `tools/session-repair/` | — | — | 工具 | 独立会话日志诊断与修复脚本 |

### 安装（从 npm）

```bash
```bash
dsh plugin --profile desktop add @dinwlooc/dsh-security-officer
dsh plugin --profile desktop add @dinwlooc/dsh-budget-officer
dsh plugin --profile desktop add @dinwlooc/dsh-request-guard
dsh plugin --profile desktop add @dinwlooc/dsh-exploration-guard
dsh plugin --profile desktop add @dinwlooc/dsh-meta-tools
dsh plugin --profile desktop add @dinwlooc/dsh-budget-watch
dsh plugin --profile desktop add @dinwlooc/dsh-file-ops
dsh plugin --profile desktop add @dinwlooc/godot-creator-ui
```
```

## 面向开发者

### 本地开发

每个包都是独立的 DSH bundle（`cordis.patch.yml` + 包内 `dsh.bundle.patch` 声明），以 `link:` 方式装进 profile：

```bash
dsh plugin --profile desktop add link:<插件目录绝对路径>
```

修改代码后按各包 README 的重载说明操作（重装或 `set_bundle` 关闭再启用；预设改动对新会话生效）。

### 测试

在 `dsh-plugins/` 下运行：

```bash
node dsh-request-guard/test/run.mjs        # RESULT run.mjs: pass=11 fail=0
node dsh-request-guard/test/rollback.mjs   # RESULT rollback.mjs: pass=17 fail=0
node dsh-request-guard/test/auto-repair.mjs # RESULT auto-repair.mjs: pass=11 fail=0
node dsh-exploration-guard/test/run.mjs    # RESULT run.mjs: pass=31 fail=0
node budget-watch/test/run.mjs             # RESULT budget-watch test: pass=134 fail=0
node budget-watch/test/rates.test.mjs      # RESULT rates.test: total=20 failed=0
node dsh-budget-officer/test/run.mjs        # RESULT budget-officer test: pass=45 fail=0
node dsh-security-officer/test/run.mjs     # RESULT security-officer: pass=53 fail=0
node dsh-file-ops/test/run.mjs             # RESULT dsh-file-ops: pass=147 fail=0
node dsh-file-ops/test/compress.mjs        # RESULT compress: pass=233 fail=0
node prompt-presets/test/run.mjs           # RESULT prompt-presets test: pass=24 fail=0
node prompt-presets/test/client-units.mjs  # RESULT prompt-presets units: pass=37 fail=0
node dsh-cache-keepalive/test/run.mjs       # RESULT cache-keepalive fixtures: pass=161 fail=0
node test/version-declarations.test.mjs     # RESULT version-declarations: pass=41 fail=0
```

`meta-tools`：在 `meta-tools/` 下运行 `pnpm test`（或 `npm test`），各套件当前全部通过（peer 4/4、sdk-trim 32/32、`run.mjs` pass=35 fail=0、tool-search 102/102、tool-lib 30、seat-tool 14、seat-presets 35、seat-skills 12 等）；附加套件 attention-tool 14、memory 51、names-only 5、skill-visibility 7 也全部通过。

`godot-creator`：在 `godot-creator/` 下运行 `node plugin/test/audit.mjs`（81 passed, 0 failed）、`node plugin/test/godot-files.test.mjs`（pass=41）、`node plugin/test/godot-ops.test.mjs`（pass=65）、`node plugin/test/autotest.mjs`（PASS）、`node plugin/test/settings.mjs`（PASS）与 `node plugin/test/tool-cost.mjs`（成本报告）。

`tools/session-repair` 无测试套件。

### 发布

见 [docs/publishing.md](docs/publishing.md)。

### 社区与参与

本项目由业余维护者利用不固定的时间维护，不保证 Issue 或 PR 立即得到处理，也不设固定响应时限或路线图，但仍欢迎提交 Issue 与 Pull Request。参与方式见 [CONTRIBUTING.md](CONTRIBUTING.md)，求助与支持见 [SUPPORT.md](SUPPORT.md)，行为准则见 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)，安全报告见 [SECURITY.md](SECURITY.md)。

### 许可证

各包均为 MIT。仓库根 `LICENSE` 为 MIT 协议原文，适用于本仓库内所有未在自身目录另附 `LICENSE` 的文件夹；已在包内单独附 `LICENSE` 的目录以各自目录下的同名文件为准，内容与根协议一致：`budget-watch`、`dsh-budget-officer`、`dsh-exploration-guard`、`dsh-file-ops`、`dsh-request-guard`、`dsh-security-officer`、`meta-tools`、`dsh-open-source-sentinel`、`godot-creator/plugin`。`dsh-security-officer` 的能力审计分类与扫描方式来自 dsh-xray，归属见 [dsh-security-officer/THIRD_PARTY_NOTICES.md](dsh-security-officer/THIRD_PARTY_NOTICES.md)；`godot-creator` 内的技能与流程模板来自上游公开来源，归属与许可见 [godot-creator/plugin/THIRD_PARTY_NOTICES.md](godot-creator/plugin/THIRD_PARTY_NOTICES.md)。
