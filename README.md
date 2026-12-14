# dsh-plugins

DeepSeek Harness 插件集合。每个子目录是一个独立的 DSH bundle，可单独安装、单独发版。

## 包名与迁移

发布到 npm 的插件一律使用作者 scope：`@dinwlooc/<包名>`。旧的无前缀包名已全部标记为**弃用**（registry `deprecated` 字段），安装与升级请改用下表新名；`dsh-release-notes` 曾以无前缀名发布过 `0.2.0`，该版本已从 registry 删除，现在只在仓库内部使用。

| 旧名（已弃用） | 新名 |
|---|---|
| `dsh-request-guard` | `@dinwlooc/dsh-request-guard` |
| `dsh-exploration-guard` | `@dinwlooc/dsh-exploration-guard` |
| `dsh-file-ops` | `@dinwlooc/dsh-file-ops` |
| `dsh-meta-tools` | `@dinwlooc/dsh-meta-tools` |
| `dsh-release-notes` | 无（内部使用，不发布） |

| 目录 | npm 包 | 状态 | 说明 |
|---|---|---|---|
| `dsh-request-guard/` | `@dinwlooc/dsh-request-guard@0.1.2` | 已发布（latest 0.1.2） | 三层请求守卫：写入层补空 tool-call id、请求层修消息数组、错误层配对 400 重试一次 |
| `dsh-exploration-guard/` | `@dinwlooc/dsh-exploration-guard@0.9.1` | 已发布（latest 0.9.1） | 按任务进展熔断探索黑洞（不是按重复判据） |
| `meta-tools/` | `@dinwlooc/dsh-meta-tools@0.9.0` | 已发布（latest 0.9.0） | 元层路由 / 签发（项目级开关，关闭不回卸载工具）/ 任务类型注册表 / 模型库身份别名；独立 Meta-tools 配置栏；知识论文不预载，路由后可检索；v3.1 冷启动清单一次给出各类型必读路径 |
| `budget-watch/` | `@dinwlooc/dsh-budget-watch@0.7.0` | 已发布（latest 0.7.0） | 只提醒不中断的 token 预算看门狗（模型填报额度、确定性计数、阈值告警；比例缺失时回退缓存读×0/输出×2） |
| `dsh-file-ops/` | `@dinwlooc/dsh-file-ops@0.4.0` | 已发布（latest 0.4.0） | 单文件结构化文本操作（按行号增删改写、批量替换），面向模型的行级工具面 |
| `dsh-release-notes/` | `@dinwlooc/dsh-release-notes@0.2.0` | 内部（`private: true`，npm 上无此包） | Web GUI 里的只读版本发布说明面板 |
| `prompt-presets/` | `@dinwlooc/dsh-prompt-presets@0.1.0` | 内部 | 输入框上方的操作员按钮面板：一键把指令模板注入草稿、一键向 `budget-watch` 拨款；预设取自任务类型与席位注册表。为「人在回路」与「人在环上」的人机协同而设计 |
| `dsh-cache-keepalive/` | `@dinwlooc/dsh-cache-keepalive@0.3.0` | 内部 | 前缀缓存保活：空闲超时内发保活请求维持缓存，绝对过期时限前发过期预警并要求收尾；支持混合模式 |
| `tools/session-repair/` | — | 工具 | 会话日志诊断与修复脚本（不依赖插件） |
| `godot-creator/`、`harness-skills/` | — | 内部 | Godot 侧插件与技能包 |

## 安装（从 npm）

```bash
dsh plugin --profile desktop add @dinwlooc/dsh-request-guard
dsh plugin --profile desktop add @dinwlooc/dsh-exploration-guard
dsh plugin --profile desktop add @dinwlooc/dsh-meta-tools
dsh plugin --profile desktop add @dinwlooc/dsh-budget-watch
dsh plugin --profile desktop add @dinwlooc/dsh-file-ops
```

## 本地开发

每个包都是独立的 DSH bundle（`cordis.patch.yml` + `dsh.bundle.patch`），以 `link:` 方式装进 profile：

```bash
dsh plugin --profile desktop add link:/abs/path/to/<pkg>
```

改代码后需重装（remove → add）才会被宿主加载。

## 测试

```bash
node dsh-request-guard/test/run.mjs        # 10/10
node dsh-exploration-guard/test/run.mjs    # 15/15
node meta-tools/test/run.mjs               # 30/30
node budget-watch/test/run.mjs             # 90/90
node dsh-file-ops/test/run.mjs             # 113/113
node dsh-release-notes/test/run.mjs        # 22/22
```

## 发布

见 [docs/publishing.md](docs/publishing.md)（含 pnpm 分阶段发布的坑与 npm CLI 解法）。

## 许可证

各包均为 MIT，见各自目录下的 `LICENSE`。

仓库根 `LICENSE` 为 MIT 协议原文，**适用于本仓库内所有未在自身目录另附 `LICENSE` 的文件夹**。

已在包内单独附 `LICENSE` 的目录（发布到 npm 的六个包：`budget-watch`、`dsh-exploration-guard`、`dsh-file-ops`、`dsh-release-notes`、`dsh-request-guard`、`meta-tools`）以各自目录下的同名文件为准，内容与根协议一致。
