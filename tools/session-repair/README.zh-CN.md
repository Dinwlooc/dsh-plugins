# tools/session-repair

[![license](https://img.shields.io/github/license/Dinwlooc/dsh-plugins.svg)](../../LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

[English](README.md) | **简体中文**

## 面向用户

### 定位

独立于 DSH 插件的会话日志诊断与修复脚本，直接读写 `$DSH_HOME/sessions/**/session.v4.jsonl.zstd`（多帧 zstd，按帧手动解码）。

### 开箱即用

- 扫描全部会话中的空 tool-call id、查找最近发生回合错误或空 id 的会话、查看会话尾部与循环片段，并修复空 id 的 tool-call 块。
- 无需安装插件或宿主；诊断脚本只读，修复脚本默认预演，仅传 `--apply` 时写盘（先备份，写后自检）。

### 与其他插件的相互作用

- 脚本不加载任何 DSH 插件、不改插件配置，只直接操作本机可见的会话日志文件；使用 `--apply` 时对目标会话文件先备份再原子替换，无已知与其他插件的冲突。

### 自定义行为

- `find-recent-breakage.mjs` 把 sessions 根目录、项目过滤串与 3 小时时间窗写死在源码常量中，运行前按本机环境修改。
- 其余行为通过命令行选择：向 `analyze-*` / `repair-empty-toolcall.mjs` 传会话文件，修复时加 `--apply` 才写盘；这些操作在 Node 22+ 且本机可访问会话文件时有效。

## 面向开发者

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