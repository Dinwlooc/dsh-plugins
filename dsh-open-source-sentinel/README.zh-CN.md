# dsh-open-source-sentinel

[![npm](https://img.shields.io/npm/v/@dinwlooc/dsh-open-source-sentinel.svg)](https://www.npmjs.com/package/@dinwlooc/dsh-open-source-sentinel)
[![license](https://img.shields.io/npm/l/@dinwlooc/dsh-open-source-sentinel.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

[English](README.md) | **简体中文**

## 面向用户

### 定位

面向开源 DeepSeek Harness 插件的独立轻量哨兵。它回答三个问题：本地插件仓库是什么类型、其中每个插件实际适用哪个开源协议；每个插件包是否满足开源发布要求并正确适配 DSH；模型刚刚写入的源码是否含有危险的准入或权限模式。本包没有面板，也不会自行改动其他插件。

### 开箱即用

安装后无需配置即可使用三个模型工具：`sentinel_scan` 扫描仓库或包，报告仓库类型、逐插件协议、发布问题、DSH 适配与静态问题；`sentinel_publish_check` 检查单个包的发布就绪度；`sentinel_config` 列出和修改本插件配置。写入钩子默认开启：通过受守卫写入工具写入的文件路径会被记录，在下一次模型请求前检查，并把问题以一条英文通知注入配置的通道。通知从不阻拦写入或请求。

### 与其他插件的相互作用

无已知冲突。本包不启动定时器，也不开放网络路由。它提供读写服务 `openSourceSentinel`，安全官等联动插件可在闲时调用 `refresh`，并共享 `$DSH_HOME/open-source-sentinel` 下的缓存。没有联动方时，哨兵仅通过工具调用与写入钩子激活；除非其他插件显式调用服务或工具，发布检查不会被自动启动。

### 自定义行为

可在 Web 设置页的「开源哨兵」区块（或通过 `GET/POST /api/open-source-sentinel/config`）修改配置，也可通过 `sentinel_config`（`list`、`get`、`set`）、环境变量 `OPEN_SOURCE_SENTINEL_<KEY>`、bundle 的插件配置或工作区文件 `.dsh/open-source-sentinel.json` 设置，均立即生效。`disabledRules` 可逐条停用静态规则。写入钩子、静态分析、通知通道与扫描上限各有独立配置键。通过 `set` 或设置页保存后在运行中的进程立即生效；持久化值写入插件数据目录，并在后续加载时覆盖补丁值。token-plan 协议下没有 developer 通道，常用组合为 `noticeChannel=user` 且 `autoCheckOnWrite=true`。

## 面向开发者

### 功能与行为

- 仓库类型判定：根 `package.json` 含 `dsh` 字段为 `single-plugin`；否则发现插件子包即为 `multi-plugin`；否则为 `not-a-plugin-repo`。
- 逐插件协议解析：优先级为 `package.json` 的 `license` 字段、本目录 `LICENSE*`、向上继承或仓库根 `LICENSE*`。局部覆盖与包字段/局部文件不一致均带生效值与来源报告。
- DSH 适配解析：`dsh.bundle.patch` 路径、补丁存在性、包文件覆盖、轻量 YAML 行解析与包名匹配；`dsh.client` 与 `exports["./client"]` 配对；`engines.dsh` 或 DSH peer 依赖；`dsh.capabilities` 键。
- 发布检查：name、version、description、author、`dsh-plugin` 关键字、`license`、`repository`、`private`、双语 README、`LICENSE`、声明的入口与 exports 构建产物，以及 `files` 对双语 README、LICENSE、入口、`lib/**/*.js` 与补丁文件的覆盖。默认只对本地插件（路径不含 `node_modules`/`.pnpm` 且不属于 `@deepseek-ai` 官方作用域）执行发布信息完整度检查，并作为开发者建议呈现：蓝色为低风险建议（例如测试子串/占位串），紫色为必改建议。设置 `fullEcosystemScan=true` 后对所有插件执行发布检查，并转为面向用户的警告：黄色为警告、红色为错误。每条发现携带 `audience`（`developer`/`user`）与 `tone`（`blue`/`purple`/`yellow`/`red`）。本地插件额外执行独立加强检测：已知测试占位值，或位于测试目录且同行带 `// privacy-test` 标注的测试子串/测试用凭据式字符串，以低风险蓝色开发者建议报告（`local-test-string`）；未标注的凭据式字符串（包括测试目录内但未带标注者）以紫色必改开发者建议报告（`local-secret-string`）。外部插件不执行本地专用规则。 另检查 README 结构（语言切换、仓库与 `dsh-plugin` 徽章、双语上下章节）、缺失的 `THIRD_PARTY_NOTICES.md`、客户端工厂 id 与 bundle patch 的 `!!js` 通用全局；可按 `publishIgnorePolicy` 与 `ignoredPublishPackages` 对不打算发布的包跳过发布/文化检查（保留准入、适配与本地密钥检查），并在 `release.skippedReason` 记 `ignored-publish`。
- 静态规则（共 35 个规则 id，导出为 `RULES`）：五条准入检查默认 `warn` 并带 confidence（路由准入策略、CORS 通配、目录穿越、令牌域名与重定向、审批边界；静态规则对所有扫描的插件包执行，路由准入要求显式 anonymous 或可解析为 anonymous 的选择器须报告，缺省与显式 required/deny 均视为 fail-closed）；新增动态代码执行、未声明能力、安装脚本检查，路径穿越扩展到直接读请求路径。规则按 `group` 分为 `security`/`culture`/`release`/`license`/`adaptation`/`local`；`disabledRuleGroups` 仅允许停用 `culture`/`license`/`adaptation`，未知 id 或组写入配置 warnings；报告 `summary.suppressed` 记录被忽略规则计数、分组与 `ignoredPublish`。全部静态规则均可按 id 停用。
- 写入钩子：`ctx.tools.guard` 记录 `watchTools` 中写入工具的文件参数；`ctx.on("agent/request")` 在下一次模型请求前检查当前会话写入的文件，并以一条英文 `developer/message` 或 `user/message` 通知注入。DSH 没有工具调用后的同步注入点，因此通知在下一个请求边界送达。检查受文件数、文件大小与超时上限约束，出错或超时静默降级。去重键为路径 + 内容哈希 + 规则 id + 配置版本，存放于有上限的 LRU；内容未变的文件不会重复通知。
- 服务：`openSourceSentinel.refresh({ paths?, force?, budgetMs? })` 单飞执行且不向调用方抛错，返回 `{ schema, ok, scanned, changed, errors, ts }`；报告以原子方式写入 `cache.json`，内容未变时返回 `changed: 0`。 缓存条目携带 `configFingerprint`，配置或工作区文件变化触发刷新。

### 接口与配置

模型工具：

| 工具 | 用途 |
| --- | --- |
| `sentinel_scan` | 扫描仓库或包目录。参数：`path?`（相对会话工作区解析，缺省为会话工作区）、`includeStatic?`、`fullEcosystemScan?`。 |
| `sentinel_publish_check` | 检查单个插件包的发布就绪度。参数：`path?`（相对会话工作区解析，缺省为会话工作区）、`fullEcosystemScan?`。 |
| `sentinel_config` | `action` = `list` / `get` / `set`；get/set 使用 `key` 与 `value`。 |

服务：`openSourceSentinel`，方法为 `refresh`、`getCache`、`scanRepository`、`checkPackage`、`describeConfig`。HTTP 路由：`GET/POST /api/open-source-sentinel/config`（整对象补丁，非法键或值返回 400）。Web 设置区块：`开源哨兵`（`settings.section`，order 660）。bundle 配置键：与下表相同。

| 配置键 | 默认值 | 含义 |
| --- | --- | --- |
| `enabled` | `true` | 工具、服务与钩子的总开关。 |
| `includeStatic` | `true` | 扫描时是否运行静态规则。 |
| `fullEcosystemScan` | `false` | `false`：发布信息完整度只检查本地插件，以蓝/紫开发者建议呈现；`true`：对所有插件检查，以黄/红面向用户警告呈现。 |
| `autoCheckOnWrite` | `true` | 是否在下一次请求前检查受守卫写入结果。 |
| `noticeChannel` | `context` | `context` = developer/message；`user` = user/message。 |
| `watchTools` | write/edit/`apply_patch`/行与块工具 | 守卫记录的工具名。 |
| `hookExtensions` | `.js,.mjs,.cjs,.ts,.tsx,.jsx` | 写入钩子检查的扩展名。 |
| `maxFiles` | `400` | 最多扫描文件数（1–10000）。 |
| `maxFileBytes` | `1048576` | 读取文件大小上限（1024–16777216）。 |
| `maxDepth` | `6` | 递归深度上限（0–20）。 |
| `checkTimeoutMs` | `400` | 写入后检查时间预算（10–10000 毫秒）。 |
| `maxNoticeKeys` | `500` | 去重/缓存条目上限（10–10000）。 |
| `disabledRules` | `[]` | 要停用的静态规则 id 列表。 |
| `disabledRuleGroups` | `[]` | 要停用的规则组：`culture`/`license`/`adaptation`；`security`/`local` 不可按组停用。 |
| `publishIgnorePolicy` | `explicit` | `explicit`：仅 `dsh.publish=false` 跳过发布/文化检查；`private-skip-publish`：`private:true` 也跳过。 |
| `ignoredPublishPackages` | `[]` | 按包名或相对目录跳过发布/文化检查的包列表。 |

解析顺序：`OPEN_SOURCE_SENTINEL_<UPPER_SNAKE>` 环境变量 → 插件配置（补丁值，可被持久化 `config.json` 覆盖）→ 工作区 `.dsh/open-source-sentinel.json` → `DEFAULTS`。非法值会被跳过并记录警告，回退到下一层。

### 存储与边界

- 数据目录：`OPEN_SOURCE_SENTINEL_HOME`，否则为 `$DSH_HOME/open-source-sentinel`（再回退到 `~/.dsh/open-source-sentinel`）。
- `config.json` 保存 `sentinel_config set` 写入的键；`cache.json` 保存刷新报告，schema 为 `dsh-open-source-sentinel/cache@1`。两者均先写临时文件再重命名。
- 写入钩子按会话工作区（宿主 `workingDirectory` 服务优先，其次会话 header 的 `cwd`，最后回退 `process.cwd()`）解析相对写入路径，并只读取该工作区或插件数据目录内的文件，跳过过大文件与非钩子扩展名。静态检查只是启发式告警，不替代人工审查或运行验证。发现仓库根目录时用 realpath 包含性检查缓解符号链接逃逸，但完整仓库级符号链接审计仍未验证。
- 通知在下一个模型请求前注入，而不是在工具调用内部注入；如果之后没有新请求，则不会送达通知。

### 安装与测试

以本地 bundle 安装：`dsh plugin --profile desktop add link:<本目录绝对路径>`，随后按宿主说明重启或重载。运行夹具：

```powershell
node dsh-plugins/dsh-open-source-sentinel/test/run.mjs
```

期望末行：`RESULT open-source-sentinel: pass=20 fail=0`。

### 归属与上游

本仓库内的原创实现，采用 MIT 协议；未随包分发第三方代码。发布检查参考 [dsh-plugin-index](https://github.com/polang233/dsh-plugin-index) 的 Contributing 检查项，能力审计与准入规则灵感源自 [dsh-xray](https://github.com/alloevil/dsh-xray)，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
