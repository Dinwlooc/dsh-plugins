# tools/session-repair

[中文](#中文) · [English](#english)

## 中文

### 定位

独立于 DSH 插件的会话日志诊断与修复脚本，直接读写 `$DSH_HOME/sessions/**/session.v4.jsonl.zstd`（多帧 zstd，按帧手动解码）。

### 功能与行为

#### 脚本

| 脚本 | 作用 | 是否写盘 |
|---|---|---|
| `scan-all-sessions.mjs <sessions 根>` | 全库扫描空 tool-call id，报告 scanned / decode failures / poisoned | 只读 |
| `find-recent-breakage.mjs` | 查找最近 3 小时内写入、发生过回合错误或空 id 的会话，打印形态与尾部事件 | 只读 |
| `analyze-session-tail.mjs <会话文件>` | 打印声明的 tool call 与结果、孤儿列表、尾部事件 | 只读 |
| `analyze-loop.mjs <会话文件>` | 统计行数、推理字符数与重复/循环片段 | 只读 |
| `repair-empty-toolcall.mjs <会话文件> [--apply]` | 删除空 id 的 tool-call 块及配对的 `tool/call` 行 | 需 `--apply` |

`find-recent-breakage.mjs` 当前把 sessions 根目录、项目过滤串与 3 小时时间窗写死在源码常量中，运行前按本机环境修改。

#### 修复脚本的安全约束

- 默认 dry-run，只打印将要删除的内容；
- `--apply` 时先写 `.bak-<epoch>` 备份，再单帧重压并原子替换；
- 写后自检：重新解码并报告剩余空 id 数量（应为 0）。

### 接口与配置

无模型面工具、HTTP 路由、Web 设置字段与 bundle 配置键；脚本通过命令行调用。

#### 用法

```bash
node scan-all-sessions.mjs "$DSH_HOME/sessions"
node repair-empty-toolcall.mjs "<path>/session.v4.jsonl.zstd"          # 预演
node repair-empty-toolcall.mjs "<path>/session.v4.jsonl.zstd" --apply  # 执行
```

### 存储与边界

- 需要 Node 22+（使用 `zlib.zstdDecompressSync`）。
- 不依赖任何插件；脚本只处理本机可见的会话日志文件。

### 安装与测试

直接在仓库内以 `node` 运行，无需安装；无测试套件。

## English

### Overview

Standalone session-log diagnostics and repair scripts, independent of any DSH plugin, reading and writing `$DSH_HOME/sessions/**/session.v4.jsonl.zstd` directly (multi-frame zstd decoded frame by frame).

### Features and behavior

#### Scripts

| Script | Purpose | Writes disk |
|---|---|---|
| `scan-all-sessions.mjs <sessions root>` | Scan all sessions for empty tool-call ids; reports scanned / decode failures / poisoned | read-only |
| `find-recent-breakage.mjs` | Find sessions written within the last 3 hours that had turn errors or empty ids; prints shape and tail events | read-only |
| `analyze-session-tail.mjs <session file>` | Print declared tool calls and results, orphans, and tail events | read-only |
| `analyze-loop.mjs <session file>` | Report row count, reasoning characters and repeated/loop fragments | read-only |
| `repair-empty-toolcall.mjs <session file> [--apply]` | Delete empty-id tool-call blocks and paired `tool/call` rows | requires `--apply` |

`find-recent-breakage.mjs` currently hardcodes the sessions root, project filter and 3-hour window as source constants; edit them for the local environment before running.

#### Safety constraints of the repair script

- Default is dry-run: it only prints what would be deleted;
- `--apply` first writes a `.bak-<epoch>` backup, then recompresses the frame and replaces the file atomically;
- Post-write self-check re-decodes and reports the remaining empty-id count (expected 0).

### Interfaces and configuration

No model-facing tools, HTTP routes, Web settings fields or bundle config keys; scripts are invoked from the command line.

#### Usage

```bash
node scan-all-sessions.mjs "$DSH_HOME/sessions"
node repair-empty-toolcall.mjs "<path>/session.v4.jsonl.zstd"          # dry run
node repair-empty-toolcall.mjs "<path>/session.v4.jsonl.zstd" --apply  # apply
```

### Storage and limits

- Requires Node 22+ (uses `zlib.zstdDecompressSync`).
- Depends on no plugin; scripts only handle session log files visible on this machine.

### Install and tests

Run directly from the repository with `node`; no installation needed and no test suite.
