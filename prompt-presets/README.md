# @dinwlooc/dsh-prompt-presets

[中文](#中文) · [English](#english)

## 中文

### 定位

面向操作员的 Harness 输入框上方模板工具条：一键把指令模板写入草稿，一键向预算看门狗做手动拨款。纯界面插件，不注册模型面工具。

### 功能与行为

- **模板条**：挂在 `conversation.input.dock`（输入卡上方），可折叠；模板分「选型」（带下拉候选：任务类型与席位）与「快速追加」两组。
- **草稿写入**：点击模板调用宿主 `InputActions.setDraft(text)` 写入草稿，不直接发送；`lead` 模式把文本放在草稿首行（任务类型在最前），`append` 模式在已有草稿后另起一行追加，不覆盖手写原文。
- **内置模板（固定四条）**：`task-type`（标题「任务」，`lead`，带任务类型候选，正文 `任务：`）、`per-protocol-continue`（「按规程继续」，`append`）、`per-protocol-wrapup`（「按规程收尾」，`append`）、`dispatch-subagent`（「调度子模型」，`append`，带席位候选，正文 `按规程调度子模型-`）。
- **用户模板**：存放在 `$DSH_HOME/prompt-presets/templates.json`，可由工具条写入或手工编辑；与内置模板同 `id` 时用户模板覆盖内置项；字段 `id`（≤80）、`title`（≤120，缺省为 id）、`body`（≤20000）、`mode`（`lead`/`append`）。
- **注册表候选**：任务类型读取当前工作区 `.dsh/meta/tasktypes.json` 的 `active` 列表；席位读取 `.dsh/meta/seats/*/seat.json` 的 `id`/`role`/`description`；注册表缺失时不给候选。
- **手动拨款**：模板条内置金额输入（支持 `100K`/`1M` 等写法），调用预算看门狗的 `POST /api/budget-watch/grant`（载荷 `{sessionId, tokens, note}`）重设会话账本并触发下一步注入通知（与 `@dinwlooc/dsh-budget-watch` 的拨款路由存在代码耦合）。
- **多语言界面**：客户端内置中英文文案。

### 接口与配置

无模型面工具。

- `GET /api/prompt-presets/templates` → `{ok, templates, builtinCount, storedCount}`；`POST` 以 `{templates:[{id,title,body,...}]}` 整组替换用户模板（每项须有非空 `id` 与 `body`，缺项返回 400）。
- `GET /api/prompt-presets/presets?session=<id>` → `{ok, taskTypes, seats, workspace, metaTools}`；按请求携带的会话解析前台工作区（`workingDirectory.get(session)` 优先，其次 `session.header.cwd`），带会话但解析不到工作区时返回空候选与 `workspace: null`，完全不带会话时回落插件自身工作区；`&debug=1` 附带解析链诊断字段。
- bundle 配置键：`enabled`（默认 `true`）、`templates`（默认 `[]`）、`storeFile`（默认空，使用 `$DSH_HOME/prompt-presets/templates.json`）、`taskTypeRegistry`（默认 `.dsh/meta/tasktypes.json`）、`seatRegistry`（默认 `.dsh/meta/seats`）、`workspaceRoot`（可选，覆盖插件自身工作区推导）。
- 设置页无独立设置区块；用户模板经 `POST /api/prompt-presets/templates` 或直接编辑 JSON 维护。

### 存储与边界

- 用户模板写入采用临时文件加原子替换；模板条不保存会话状态。
- 注册表只读；没有候选时下拉为空，不影响其它模板使用。

### 安装与测试

内部插件（`private: true`，不发布到 npm），以绝对路径 link 安装本地目录：

```bash
dsh plugin --profile desktop add link:<插件目录绝对路径>
```

```bash
node test/run.mjs            # RESULT prompt-presets test: pass=24 fail=0
node test/client-units.mjs   # RESULT prompt-presets units: pass=37 fail=0
```

覆盖内置四条模板、覆盖与规范化、模板路由、会话工作区解析与回退、席位/任务类型候选、诊断字段，以及客户端金额解析与草稿拼接单元。

## English

### Overview

An operator-facing template toolbar above the Harness composer: one click inserts a prompt template into the draft, another sends a manual grant to the budget watchdog. It is a pure GUI plugin and registers no model-facing tools.

### Features and behavior

- **Template bar**: mounted at `conversation.input.dock` (above the composer card), collapsible; templates are split into a `选型` group with dropdown candidates (task types and seats) and a quick-append group.
- **Draft insertion**: clicking a template calls the sanctioned host `InputActions.setDraft(text)` to write the draft without sending; `lead` mode places text on the first draft line (task type first), `append` mode adds a new line after existing draft text without overwriting hand-written input.
- **Built-in templates (four fixed entries)**: `task-type` (title `任务`, `lead`, task-type candidates, body `任务：`), `per-protocol-continue` (`按规程继续`, `append`), `per-protocol-wrapup` (`按规程收尾`, `append`), `dispatch-subagent` (`调度子模型`, `append`, seat candidates, body `按规程调度子模型-`).
- **User templates**: stored at `$DSH_HOME/prompt-presets/templates.json`, written by the bar or edited by hand; a user template with the same `id` overrides the built-in one; fields are `id` (≤80), `title` (≤120, defaults to id), `body` (≤20000), `mode` (`lead`/`append`).
- **Registry candidates**: task types come from the current workspace's `.dsh/meta/tasktypes.json` `active` list; seats come from `.dsh/meta/seats/*/seat.json` `id`/`role`/`description`; a missing registry yields no candidates.
- **Manual grant**: the bar includes an amount input (accepts `100K`/`1M` forms) that calls the budget watchdog's `POST /api/budget-watch/grant` payload `{sessionId, tokens, note}`, re-baselining the session ledger and triggering the next-step notice (code-coupled to the `@dinwlooc/dsh-budget-watch` grant route).
- **Bilingual UI**: the client ships Chinese and English strings.

### Interfaces and configuration

No model-facing tools.

- `GET /api/prompt-presets/templates` → `{ok, templates, builtinCount, storedCount}`; `POST` with `{templates:[{id,title,body,...}]}` replaces the user set (each item needs non-empty `id` and `body`, otherwise 400).
- `GET /api/prompt-presets/presets?session=<id>` → `{ok, taskTypes, seats, workspace, metaTools}`; resolves the front workspace from the request session (`workingDirectory.get(session)` first, then `session.header.cwd`); a session that resolves to no workspace returns empty candidates and `workspace: null`, and a request with no session falls back to the plugin's own workspace; `&debug=1` echoes resolution-chain diagnostics.
- Bundle config keys: `enabled` (default `true`), `templates` (default `[]`), `storeFile` (default empty → `$DSH_HOME/prompt-presets/templates.json`), `taskTypeRegistry` (default `.dsh/meta/tasktypes.json`), `seatRegistry` (default `.dsh/meta/seats`), `workspaceRoot` (optional override of plugin-workspace discovery).
- No dedicated settings section; user templates are maintained through `POST /api/prompt-presets/templates` or by editing the JSON file.

### Storage and limits

- User templates are written via a temporary file plus atomic rename; the bar keeps no session state.
- Registries are read-only; no candidates simply leaves the dropdown empty without affecting other templates.

### Install and tests

Internal plugin (`private: true`, not published to npm); install the local directory by absolute-path link:

```bash
dsh plugin --profile desktop add link:<absolute path to plugin>
```

```bash
node test/run.mjs            # RESULT prompt-presets test: pass=24 fail=0
node test/client-units.mjs   # RESULT prompt-presets units: pass=37 fail=0
```

Covers the four built-ins, override and normalization, template routes, session workspace resolution and fallback, seat/task-type candidates, diagnostics, and client amount parsing and draft composition units.
