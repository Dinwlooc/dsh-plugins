# dsh-plugins

[中文](#中文) · [English](#english)

## 中文

### 定位

DeepSeek Harness 插件集合。每个子目录是一个独立的 DSH bundle，可单独安装、单独发版；发布到 npm 的包统一使用 `@dinwlooc/` 作用域。各包 README 遵守统一的 [插件 README 书写标准](docs/readme-standard.md)，插件开发遵守 [插件开发规则书](docs/plugin-rulebook.md)。

### 包清单

| 目录 | npm 包 | 版本 | 状态 | 说明 |
|---|---|---|---|---|
| `dsh-request-guard/` | `@dinwlooc/dsh-request-guard` | 1.0.0 | 已发布 | 四层请求护栏：写入层补 id、请求层修消息、错误层自愈重试、无法修复时小步回退并注入警告；内置会话修复引擎 |
| `dsh-exploration-guard/` | `@dinwlooc/dsh-exploration-guard` | 1.0.0 | 已发布 | 按任务进展熔断探索黑洞（软/硬阈值） |
| `meta-tools/` | `@dinwlooc/dsh-meta-tools` | 1.0.0 | 已发布 | 元层库工具与宿主集成：路由、席位/任务类型注册表、别名、主题、工具库、知识库门禁、统忆层、工具检索与提示词注入 |
| `budget-watch/` | `@dinwlooc/dsh-budget-watch` | 0.8.0 | 已发布 | 只提醒不中断的 token 预算看门狗 |
| `dsh-security-officer/` | `@dinwlooc/dsh-security-officer` | 0.2.0 | 已发布 | 插件安全官：能力审计（命中位置与风险类型、本地插件隐私密钥告警）、安全插件联动、宿主运行健康与双入口主页，支持一键全量扫描/更新与统一检查的全面安全更新 |
| `dsh-file-ops/` | `@dinwlooc/dsh-file-ops` | 0.4.2 | 已发布 | 结构化文本操作、`.md`/`.gd` 读写整形与工具结果压缩 |
| `dsh-release-notes/` | `@dinwlooc/dsh-release-notes` | 0.2.0 | 内部（`private`） | Web GUI 只读版本发布说明面板 |
| `prompt-presets/` | `@dinwlooc/dsh-prompt-presets` | 0.1.0 | 内部（`private`） | 输入框上方模板与手动拨款工具条 |
| `dsh-cache-keepalive/` | `@dinwlooc/dsh-cache-keepalive` | 0.3.0 | 内部（`private`） | 前缀缓存保活与过期预警 |
| `godot-creator/` | `@dinwlooc/godot-creator-ui`（bundle 内包） | 1.1.0 | 已发布 | Godot Creator 宿主/工具：状态面板、`godot-files` / `godot_check` / `godot_launch` / `godot_troubleshoot` 与随包技能 |
| `godot-creator-preset/` | `godot-creator-preset` | 0.1.0 | 内部（`private`，不发布） | Godot Creator 预设与默认预设选择（高度定制，从宿主包独立，避免重载卡死会话） |
| `tools/session-repair/` | — | — | 工具 | 独立会话日志诊断与修复脚本 |

### 安装（从 npm）

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-request-guard
dsh plugin --profile desktop add @dinwlooc/dsh-exploration-guard
dsh plugin --profile desktop add @dinwlooc/dsh-meta-tools
dsh plugin --profile desktop add @dinwlooc/dsh-budget-watch
dsh plugin --profile desktop add @dinwlooc/dsh-file-ops
dsh plugin --profile desktop add @dinwlooc/godot-creator-ui
```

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
node dsh-exploration-guard/test/run.mjs    # RESULT run.mjs: pass=23 fail=0
node budget-watch/test/run.mjs             # RESULT budget-watch test: pass=113 fail=0
node budget-watch/test/rates.test.mjs      # RESULT rates.test: total=20 failed=0
node dsh-security-officer/test/run.mjs     # RESULT security-officer: pass=37 fail=0
node dsh-file-ops/test/run.mjs             # RESULT dsh-file-ops: pass=129 fail=0
node dsh-file-ops/test/compress.mjs        # RESULT compress: pass=96 fail=0
node dsh-release-notes/test/run.mjs        # RESULT dsh-release-notes: pass=22 fail=0
node prompt-presets/test/run.mjs           # RESULT prompt-presets test: pass=24 fail=0
node prompt-presets/test/client-units.mjs  # RESULT prompt-presets units: pass=37 fail=0
node dsh-cache-keepalive/test/run.mjs       # RESULT cache-keepalive fixtures: pass=154 fail=0
node test/version-declarations.test.mjs     # RESULT version-declarations: pass=34 fail=0
```

`meta-tools`：在 `meta-tools/` 下运行 `pnpm test`（或 `npm test`），各套件当前全部通过（peer 4/4、sdk-trim 19/19、run 31、tool-search 46/46、tool-lib 29、kb 8、seat 注册表、seat-presets 35、seat-skills 12、describe-augment 13）；附加套件 attention-tool 11、memory 40、names-only 5、skill-visibility 6 也全部通过。

`godot-creator`：在 `godot-creator/` 下运行 `node plugin/test/audit.mjs`（81 passed, 0 failed）、`node plugin/test/godot-files.test.mjs`（pass=41）、`node plugin/test/godot-ops.test.mjs`（pass=59）、`node plugin/test/autotest.mjs`（PASS）、`node plugin/test/settings.mjs`（PASS）与 `node plugin/test/tool-cost.mjs`（成本报告）。

`tools/session-repair` 无测试套件。

### 发布

见 [docs/publishing.md](docs/publishing.md)。

### 许可证

各包均为 MIT。仓库根 `LICENSE` 为 MIT 协议原文，适用于本仓库内所有未在自身目录另附 `LICENSE` 的文件夹；已在包内单独附 `LICENSE` 的目录以各自目录下的同名文件为准，内容与根协议一致：`budget-watch`、`dsh-exploration-guard`、`dsh-file-ops`、`dsh-release-notes`、`dsh-request-guard`、`dsh-security-officer`、`meta-tools`、`godot-creator/plugin`。`dsh-security-officer` 的能力审计分类与扫描方式来自 dsh-xray，归属见 [dsh-security-officer/THIRD_PARTY_NOTICES.md](dsh-security-officer/THIRD_PARTY_NOTICES.md)；`godot-creator` 内的技能与流程模板来自上游公开来源，归属与许可见 [godot-creator/plugin/THIRD_PARTY_NOTICES.md](godot-creator/plugin/THIRD_PARTY_NOTICES.md)。

## English

### Overview

A collection of DeepSeek Harness plugins. Each subdirectory is an independent DSH bundle that can be installed and released on its own; packages published to npm use the `@dinwlooc/` scope. Every package README follows the shared [plugin README writing standard](docs/readme-standard.md); plugin development follows the [plugin development rulebook](docs/plugin-rulebook.md).

### Packages

| Directory | npm package | Version | Status | Description |
|---|---|---|---|---|
| `dsh-request-guard/` | `@dinwlooc/dsh-request-guard` | 1.0.0 | published | Four-layer request guard: write-side id fill, request-side message repair, error-side self-heal retry, one-step rollback with warning when unrepairable; bundled session-repair engine |
| `dsh-exploration-guard/` | `@dinwlooc/dsh-exploration-guard` | 1.0.0 | published | Progress-gated exploration brake (soft/hard thresholds) |
| `meta-tools/` | `@dinwlooc/dsh-meta-tools` | 1.0.0 | published | Meta-library tooling and host integration: routing, seat/task-type registries, aliases, themes, tool library, knowledge-base gate, attention layer, tool search and prompt injection |
| `budget-watch/` | `@dinwlooc/dsh-budget-watch` | 0.8.0 | published | Warn-only token budget watchdog |
| `dsh-security-officer/` | `@dinwlooc/dsh-security-officer` | 0.2.0 | published | Plugin security officer: capability audit with field-level matches, privacy alerts, security-plugin integration matrix, host runtime health and dual conversation/sidebar home, with one-call full scan/update and unified checks |
| `dsh-file-ops/` | `@dinwlooc/dsh-file-ops` | 0.4.2 | published | Structured text operations, `.md`/`.gd` read/write shaping and tool-result compression |
| `dsh-release-notes/` | `@dinwlooc/dsh-release-notes` | 0.2.0 | internal (`private`) | Read-only release-notes panel in the Web GUI |
| `prompt-presets/` | `@dinwlooc/dsh-prompt-presets` | 0.1.0 | internal (`private`) | Template toolbar and manual grant bar above the composer |
| `dsh-cache-keepalive/` | `@dinwlooc/dsh-cache-keepalive` | 0.3.0 | internal (`private`) | Prefix-cache keep-alive and expiry warnings |
| `godot-creator/` | `@dinwlooc/godot-creator-ui` (bundle package) | 1.1.0 | published | Godot Creator host/tools: status panel, `godot-files` / `godot_check` / `godot_launch` / `godot_troubleshoot` and bundled skills |
| `godot-creator-preset/` | `godot-creator-preset` | 0.1.0 | internal (`private`, unpublished) | Godot Creator preset and default-preset selection (heavily customised; split from the host package so reloading the host does not wedge the session) |
| `tools/session-repair/` | — | — | tools | Standalone session-log diagnostics and repair scripts |

### Install (from npm)

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-request-guard
dsh plugin --profile desktop add @dinwlooc/dsh-exploration-guard
dsh plugin --profile desktop add @dinwlooc/dsh-meta-tools
dsh plugin --profile desktop add @dinwlooc/dsh-budget-watch
dsh plugin --profile desktop add @dinwlooc/dsh-file-ops
dsh plugin --profile desktop add @dinwlooc/godot-creator-ui
```

### Local development

Each package is an independent DSH bundle (`cordis.patch.yml` plus its own `dsh.bundle.patch` declaration) installed into a profile via `link:`:

```bash
dsh plugin --profile desktop add link:<absolute path to plugin>
```

After code changes, follow the reload note in the package README (reinstall, or disable then re-enable with `set_bundle`; preset changes affect new sessions).

### Tests

Run from `dsh-plugins/`:

```bash
node dsh-request-guard/test/run.mjs        # RESULT run.mjs: pass=11 fail=0
node dsh-request-guard/test/rollback.mjs   # RESULT rollback.mjs: pass=17 fail=0
node dsh-exploration-guard/test/run.mjs    # RESULT run.mjs: pass=23 fail=0
node budget-watch/test/run.mjs             # RESULT budget-watch test: pass=113 fail=0
node budget-watch/test/rates.test.mjs      # RESULT rates.test: total=20 failed=0
node dsh-security-officer/test/run.mjs     # RESULT security-officer: pass=34 fail=0
node dsh-file-ops/test/run.mjs             # RESULT dsh-file-ops: pass=129 fail=0
node dsh-file-ops/test/compress.mjs        # RESULT compress: pass=96 fail=0
node dsh-release-notes/test/run.mjs        # RESULT dsh-release-notes: pass=22 fail=0
node prompt-presets/test/run.mjs           # RESULT prompt-presets test: pass=24 fail=0
node prompt-presets/test/client-units.mjs  # RESULT prompt-presets units: pass=37 fail=0
node dsh-cache-keepalive/test/run.mjs       # RESULT cache-keepalive fixtures: pass=154 fail=0
node test/version-declarations.test.mjs     # RESULT version-declarations: pass=34 fail=0
```

`meta-tools`: run `pnpm test` (or `npm test`) from `meta-tools/`; all suites currently pass (peer 4/4, sdk-trim 19/19, run 31, tool-search 46/46, tool-lib 29, kb 8, seat registry, seat-presets 35, seat-skills 12, describe-augment 13); extra suites attention-tool 11, memory 40, names-only 5 and skill-visibility 6 also pass.

`godot-creator`: from `godot-creator/` run `node plugin/test/audit.mjs` (81 passed, 0 failed), `node plugin/test/godot-files.test.mjs` (pass=41), `node plugin/test/godot-ops.test.mjs` (pass=59), `node plugin/test/autotest.mjs` (PASS), `node plugin/test/settings.mjs` (PASS) and `node plugin/test/tool-cost.mjs` (cost report).

`tools/session-repair` has no test suite.

### Publishing

See [docs/publishing.md](docs/publishing.md).

### License

All packages are MIT. The repository-root `LICENSE` is the MIT text and covers every folder without its own `LICENSE`; packages with their own `LICENSE` file use that copy, which matches the root text: `budget-watch`, `dsh-exploration-guard`, `dsh-file-ops`, `dsh-release-notes`, `dsh-request-guard`, `dsh-security-officer`, `meta-tools`, `godot-creator/plugin`. The capability-audit categories and scanning approach in `dsh-security-officer` derive from dsh-xray; attribution is in [dsh-security-officer/THIRD_PARTY_NOTICES.md](dsh-security-officer/THIRD_PARTY_NOTICES.md). Skills and workflow templates in `godot-creator` derive from upstream public sources; attribution and licenses are in [godot-creator/plugin/THIRD_PARTY_NOTICES.md](godot-creator/plugin/THIRD_PARTY_NOTICES.md).
