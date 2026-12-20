# @dinwlooc/dsh-budget-officer

Budget Officer for DeepSeek Harness：只读聚合套餐额度、余额与预算控制记录，提供联动矩阵、建议安装项与统一预算输入的方案预览/记录。

## 定位

- 不做第二个计费器，不做第二个阻断器；
- 不重复 `dsh-cost-meter` 与 `dsh-context` 已联动的上下文计费/分类口径，预算官只读取 `dsh-cost-meter` 账本用于预算治理；
- 不直接抓取 provider 套餐接口或保存凭据；
- 优先读取已装插件暴露的只读记录；无联动数据时按本地会话记录与价格假设估算；
- 控制方案在目标适配器通过运行时契约测试前只作预览与记录，不假称已写入目标插件。

## 已完成适配器

- `dsh-cost-meter`：读取 `$DSH_HOME/storages/cost-meter/ledger.json`（含模型成本交叉核验）与 `costMeter.getState()`（余额、套餐额度、网关额度；缺失/未启用时显示原因），dsh-context 的上下文计费口径由 cost-meter 自身联动，不在预算官重复；
- `@dinwlooc/dsh-budget-watch`：读取每会话 budget ledger；
- `dsh-gemini-quota`、`dsh-os-quota`：安装探测与专用联动/硬控制骨架。

## 接口

- 模型工具：`budget_officer_status`、`budget_officer_convert`、`budget_officer_config`
- HTTP 路由：`/budget-officer/api/overview`、`/budget-officer/api/scheme/preview`、`/budget-officer/api/scheme/apply`、`/budget-officer/api/cli/terminal`、`/budget-officer/api/config`
- CLI 登录清单：从 `costMeter.getState()` 推导 qwen、反重力 ACP 等 CLI 的未安装/未登录/未配置状态与操作命令；前端每项提供“打开终端”，后端经 `ctx.tools.execute` 执行 PTC `run_code` 程序并在程序内调用 `tools.terminal_open`（由 `@deepseek-ai/dsh-experimental-terminal-bundle` 的 tool-terminal/terminal-panel 注册到侧栏与持久化终端注册表）呼出持久化终端，助手可用 `terminal_list`/`terminal_send` 接管，用户可接管并交还控制权。PTC 模式下根工具仅直接暴露 `run_code`，不能直接出现 `terminal_open` 调用。
- 前端入口：会话内“预算官”标签页、Harness 左侧“预算官”面板。

## 测试

```sh
node test/run.mjs
```
