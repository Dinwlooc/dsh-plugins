# @dinwlooc/dsh-release-notes

[![license](https://img.shields.io/github/license/Dinwlooc/dsh-plugins.svg)](LICENSE)

[English](README.md) | **简体中文**

## 定位

只读的 DSH 版本发布说明界面：把当前运行版本与最新已发布版本之间的逐版更新点做成会话视图页签，仅供人阅读，不注册任何模型工具，不占模型上下文。

## 功能与行为

- **会话视图页签**：注册 `conversation.view`（id `release-notes`，order 30），标签按界面语言显示「更新日志」或 Release Notes；面板显示当前版本、最新版本、落后版本数、逐版要点与缓存标记，支持手动刷新（`?force=1` 跳过缓存）。
- **数据来源**：宿主向 `deepseek-ai/deepseek-harness` 的 GitHub Releases API 请求最近 30 条发布，过滤并排序版本号（支持 `alpha`/`next`/`rc`/stable 通道）；当前版本在桌面安装下读取 `app.asar/dsh/package.json`，取不到时 `current` 为 `null`。
- **缓存与降级**：结果缓存到 `$DSH_HOME/release-notes/cache.json`，默认 30 分钟；路由返回纯 JSON，抓取失败返回 502 JSON，不抛进会话。
- **设置面板**：注册 `settings.section`（id `settings-release-notes`，order 660，标签「发布说明」），可在线修改缓存 TTL、最多条目数与每条要点上限，保存后立即生效并持久化。

## 接口与配置

无模型面工具。

- `GET /release-notes/api/report`：返回 `{current, newest, behind, entries:[{tag, at, bullets}], cached, at}`；`?force=1` 跳过缓存重新拉取；非 GET 返回 405，未知路径 404。
- `GET/POST /api/release-notes/config`：读取或整对象补丁写入设置字段。
- 设置字段与默认值：`ttlMs=1800000`（30 分钟，范围 0–86400000）、`maxEntries=8`（1–50）、`maxBullets=4`（1–20）；持久化在 `$DSH_HOME/release-notes/config.json`。
- 设置值覆盖 `LIMITS` 默认对象；每条要点取发布正文中的列表项，截断至 160 字符。

## 存储与边界

- 只读界面，不修改 DSH 版本或配置；不依赖主项目代码。
- 仅显示带有 `x.y.z` 前缀的发布标签；离线或 GitHub 不可达时显示读取失败或使用未过期缓存。

## 安装与测试

内部插件（`private: true`，不发布到 npm），以绝对路径 link 或 `plugin_manager` 安装本地目录：

```bash
dsh plugin --profile desktop add link:<插件目录绝对路径>
```

```bash
node test/run.mjs   # RESULT dsh-release-notes: pass=22 fail=0
```

覆盖路由方法与状态码、报告构建与版本排序、缓存、配置读写，以及客户端注册视图页签与设置区块、标签与渲染。