# godot-creator-preset

[![license](https://img.shields.io/github/license/Dinwlooc/dsh-plugins.svg)](../LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)

[English](README.md) | **简体中文**

## 定位

内部私有插件（`private: true`，不发布到 npm）：承载高度定制的 Godot Creator Agent 预设 `godot-creator` 与新会话默认预设选择。它与宿主/工具插件 [godot-creator](../godot-creator/README.md) 分离，使宿主插件可在运行时重载而不触碰预设组件；预设一旦重载，会话需重启 DSH 才能恢复。

## 功能与行为

- 声明 Agent 预设 `godot-creator`（order 5）：与本部署的 standard 预设对齐的插件清单、persona 提示词与工具面；工具由 `@dinwlooc/godot-creator-ui` 宿主插件全局注册。
- 通过 `lib/preset-safe.js` 注册预设：先按官方注册面注册，再读取注册表自检结果 `broken`，只丢弃报告无法启动的行后重新注册，避免单个失效插件行拖垮整个预设。
- 通过 `agent-preset-registry` 把新会话默认预设选择为 `godot-creator`（`default: standard`）。
- 预设的 persona 与插件清单高度定制，只适用于本项目环境。

## 接口与配置

- 无模型面工具、HTTP 路由与 Web 设置字段。
- 预设行配置键：`preset-godot-creator`（`id`、`name`、`description`、`order`、`plugins`）与 `agent-preset-registry`（`default`、`selectedDefault`）。
- 安装：`plugin_manager(action="install_bundle", target="<仓库根>/dsh-plugins/godot-creator-preset")`；本地 link 安装，安装或修改后需重启 DSH 生效。

## 存储与边界

- 无持久化文件；预设定义保存在 `cordis.patch.yml`，运行时注册到 DSH 的会话预设注册表。
- `plugins` 清单需与本机 DSH 的 standard 预设对齐；DSH 升级后若移除或改名某个包，预设激活会失败，需同步该清单。
- 不随 npm 发布，也不提供跨环境通用配置。

## 安装与测试

- 无独立测试套件；预设行兼容性由 `godot-creator/plugin/test/audit.mjs` 的 P10–P13 检查覆盖。
- 验证命令（在 `dsh-plugins/` 下）：`node godot-creator/plugin/test/audit.mjs`。