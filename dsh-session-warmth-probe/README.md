# @dinwlooc/dsh-session-warmth-probe

[中文](#中文) · [English](#english)

## 中文

### 定位

契约探针插件：验证 `agent.followup()` 的实参与返回形状，以及计时器在会话归档后是否仍执行。不提供工具与界面，只写探针日志。

### 功能与行为

- 监听 `agent/request`：首次看到带 `followup` 的 agent 时记录 agent 键面、`followup` 与 `inject` 类型，并启动一个 `unref` 的 `setInterval` 计时器。
- 每隔 `probeDelayMs` 触发一次，最多 `maxFires` 次；每次记录 `followup` 的形参数量、返回值的类型与字符串预览，以及 Promise resolve/reject 或抛出异常的结果。
- 只读宿主对象，不写会话事件；所有钩子异常吞掉并写日志，不影响 agent 流程；卸载时清理计时器。

### 接口与配置

无模型面工具、HTTP 路由与设置界面。

配置键（`cordis.patch.yml` 或 profile patch）：`enabled`（默认 `true`，关闭时只写一条禁用日志）、`probeDelayMs`（默认 `120000`）、`maxFires`（默认 `1`）、`homeDir`（默认空，依次取 `DSH_HOME`、`~/.dsh`）。

### 存储与边界

- 日志追加写入 `<homeDir>/session-warmth-probe/probe.log`（默认 `$DSH_HOME/session-warmth-probe/probe.log`）。
- 探针只用于验证宿主契约，不参与生产会话功能；不会向会话注入消息以外的持久化改动。

### 安装与测试

内部插件（`private: true`，不发布到 npm），以绝对路径 link 安装本地目录：

```bash
dsh plugin --profile desktop add link:<插件目录绝对路径>
```

无测试套件。

## English

### Overview

A contract probe plugin: verifies the argument and return shape of `agent.followup()` and whether its timer still fires after the session is archived. It provides no tools or UI and only writes a probe log.

### Features and behavior

- Hooks `agent/request`: on first seeing an agent with `followup`, logs the agent keys and the types of `followup` and `inject`, then arms an `unref`ed `setInterval` timer.
- Fires every `probeDelayMs`, at most `maxFires` times; each firing logs `followup` arity, the return value's type and string preview, and any Promise resolution/rejection or thrown exception.
- Read-only toward host objects and writes no session events; all hook errors are swallowed into the log and never affect the agent flow; unloading clears the timer.

### Interfaces and configuration

No model-facing tools, HTTP routes or settings UI.

Config keys (`cordis.patch.yml` or profile patch): `enabled` (default `true`; when off it writes one disabled log), `probeDelayMs` (default `120000`), `maxFires` (default `1`), `homeDir` (default empty, falling back to `DSH_HOME`, then `~/.dsh`).

### Storage and limits

- Logs append to `<homeDir>/session-warmth-probe/probe.log` (default `$DSH_HOME/session-warmth-probe/probe.log`).
- The probe exists only to verify host contracts and is not a production session feature; it injects no persistent changes beyond messages sent by the probe.

### Install and tests

Internal plugin (`private: true`, not published to npm); install the local directory by absolute-path link:

```bash
dsh plugin --profile desktop add link:<absolute path to plugin>
```

No test suite.
