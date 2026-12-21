# @dinwlooc/dsh-budget-officer

[![license](https://img.shields.io/github/license/Dinwlooc/dsh-plugins.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)

[English](README.md) | **简体中文**

Budget Officer for DeepSeek Harness：只读聚合套餐额度、余额与预算控制记录，提供联动矩阵、建议安装项与统一预算输入的方案预览/记录。

## 定位

- 不做第二个计费器，不做第二个阻断器；
- 不重复 `dsh-cost-meter` 与 `dsh-context` 已联动的上下文计费/分类口径，预算官只读取 `dsh-cost-meter` 账本用于预算治理；
- 不直接抓取 provider 套餐接口或保存凭据；
- 优先读取已装插件暴露的只读记录；无联动数据时按本地会话记录与价格假设估算；
- 控制方案在目标适配器通过运行时契约测试前只作预览与记录，不假称已写入目标插件。

## 已完成适配器

- `dsh-cost-meter`：读取 `$DSH_HOME/storages/cost-meter/ledger.json`（含模型成本交叉核验）与 `costMeter.getState()`（余额、套餐额度、网关额度；缺失/未启用时显示原因），dsh-context 的上下文计费口径由 cost-meter 自身联动，不在预算官重复；
- `@dinwlooc/dsh-budget-watch`：读取每会话 budget ledger；采集时先按 `workspaceRegistry` 过滤：剔除 `archivedSessionIds` 中的归档会话，并仅保留任一工作区 `sessionIds` 内的活跃会话（含 `session-` 前缀变体），过滤后再截取前 30 条并计算汇总/异常；
- `dsh-gemini-quota`、`dsh-os-quota`：安装探测与专用联动/硬控制骨架。

## 反重力额度联动

- 前端同源读取 `dsh-antigravity-native` 的 `/api/antigravity-native/quota`，直接复用其既有 `agy` 配置与登录态，无需在 cost-meter 重新配置网关来源；取得配额时覆盖清单中的反重力状态并在额度卡展示分组余量。

## 峰谷计费与时间序列

- 账本费用来自 cost-meter 按调用时刻分档结果（峰谷混合）；适配器输出 `pricingCaliber` 与模型 `peakTiered/peakRatio`，交叉核验在峰谷倍率区间内记 `peakAdjusted`；
- `daily` 提供最近 30 天按日数据（费用、API 费用、tokens、调用次数），前端分列“按日用量趋势”和“按日计费趋势”两幅柱状图；布局上用量与费用卡占整行大面板（最大高度 760px），预算控制记录与方案卡同排小面板。

## 接口

- 模型工具：`budget_officer_status`、`budget_officer_convert`、`budget_officer_config`
- HTTP 路由：`/budget-officer/api/overview`、`/budget-officer/api/scheme/preview`、`/budget-officer/api/scheme/apply`、`/budget-officer/api/cli/terminal`、`/budget-officer/api/config`
- CLI 登录清单：从 `costMeter.getState()` 推导 qwen、反重力 ACP 等 CLI 的未安装/未登录/未配置状态与操作命令；前端每项提供“打开终端”，后端经 `ctx.terminals.spawn`（由 `@deepseek-ai/dsh-experimental-terminal-bundle` 的 terminal-panel 注册到侧栏与持久化终端注册表）呼出持久化终端，助手可用 `terminal_list`/`terminal_send` 接管，用户可接管并交还控制权。PTC 模式下根工具仅直接暴露 `run_code`，不能直接出现 `terminal_open` 调用。
- 前端入口：会话内“预算官”标签页、Harness 左侧“预算官”面板。

## 存储与边界

- 控制方案状态写入 `$DSH_HOME/budget-officer/`；其余数据来自已挂载插件与会话记录的只读聚合。
- 不持久化 provider 凭据；`dsh-cost-meter`、`dsh-antigravity-native` 等联动插件各自持有其存储与凭据。

## 安装与测试

本地安装：`dsh plugin --profile desktop add link:<插件绝对路径>`。

```sh
node test/run.mjs
```
