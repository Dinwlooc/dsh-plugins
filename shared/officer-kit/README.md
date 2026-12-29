# Officer Integration Kit（集成官平台基本范式）

**属性**：本仓库本地插件的共享源码范式（非独立运行包）。
**权威源码**：`dsh-plugins/shared/officer-kit/`。
**约束对象**：所有本地开发的「集成官 / Officer」类插件（预算官、安全官及后续同类插件）与开发它们的 LLM。

## 1 定型原则

1. 本范式采用**单一权威源码 + 插件内联**：每个 Officer 插件把本目录完整复制到自己的 `lib/officer-kit/`，运行时不跨包 `require`，不新增 npm 共享依赖，不依赖宿主 `window.__ModuleLoader__` 扩展能力。
2. 禁止在插件内改写 `lib/officer-kit/` 的逻辑；需要能力扩展时先改权威源码，再同步复制到所有 Officer 插件，并运行 `node dsh-plugins/test/officer-kit-consistency.test.mjs`。
3. 同类插件必须通过 `lib/officer-kit/` 使用统一模型，禁止各自重写 config 持久化、同源校验、HTTP JSON 收发、SSE、诊断问题结构、动作描述与只读数据通道。
4. 插件可以保留自己的领域算法（如资金核销、审计扫描、探测标定），但领域结果必须经统一 `DiagnosticIssue`、`ActionDescriptor`、读模型 section 输出，不得把专门报告逻辑写进控制面核心或按插件名硬编码分支。

## 2 文件与职责

| 文件 | 职责 |
|---|---|
| `config.js` | 路径推导、原子 JSON 写、schema 驱动配置内核（默认值 < 插件配置 < 持久化文件）、来源追踪、校验、回读确认、敏感字段描述接口 |
| `http.js` | `sendJson`、`readJsonBody`、`assertTrustedRequest` / `rejectCrossOrigin`（所有写路由必须调用）、`createSseHub`、`registerExactRoute`（默认显式声明宿主认证 `auth: 'required'`） |
| `diagnostics.js` | 三方诊断问题 `DiagnosticIssue`（`user` / `developer` / `llm`）、`issueFromError`、`redactSecrets`（密钥/令牌强制脱敏） |
| `actions.js` | 服务端声明式快速动作 `ActionDescriptor` 与统一动作回执 `ActionResult` |
| `adapters.js` | 统一兼容状态机（`missing/disabled/pending/compatible/degraded/mismatch/unhealthy/unverified`）、服务与工具探针 |
| `host.js` | `resolveRuntimeEnv`、`serviceProbeOf`、`registerOwnedTool`、`mountOfficerPanel` |
| `read-model.js` | 版本化读模型 `dsh-officer-platform/read-model@1`、只读 `officerPlatform` 宿主服务注册与 section 查询 |
| `changelog.js` | 插件自身更新日志契约 `dsh-officer-kit/changelog@1`、校验、section 构造与文件读取 |
| `patches.js` | Phase 1 声明式本地补丁通道 `dsh-officer-kit/patch@1`：校验、保存/启用/停用/回滚、哈希锁定、敏感路径拒绝与采集 |
| `platform-client.js` | 消费方只读客户端：发现 `officerPlatform` 服务，按 schema/新鲜度读取 section，失败返回可回退结果 |
| `index.js` | 汇总导出 |
| `client/officer-shell.js` | 权威浏览器面板壳：`ActionBar`、`IssuesPanel`、`ConfigCard`（配置页卡片）、`NoticeOverlay`（宿主 Toast 队列包装）、卡片级 `CardBoundary` 与客户端脱敏；由 `scripts/officer-client-shell.mjs` 内联到各 Officer `client.js` 标记区间 |

## 3 必须遵守的接口契约

### 3.1 配置内核

- 每个插件只维护自己的 `fields` 描述与 `DEFAULTS` 表；调用 `createConfigStore({ dirName, fields, rawConfig, env, messages })`。
- 持久化位置固定为 `$DSH_HOME/<dirName>/config.json`，原子写 + 回读确认；写失败返回 `{ ok: false, error }`。
- 模型面配置工具统一走 `list/get/set`，`get` 必须带 `key`，`set` 必须校验并回读；不得在工具输出明文回显凭据或令牌。

### 3.2 领域专属实现的解耦边界

- 领域报告（预算探测错误、Airlock 决策/异常、审计发现、隐私扫描、发布说明等）必须作为**贡献者数据**进入 `sections` / `issues` / `actions`，观察者核心与客户端不为单一插件名写 `if` 分支。
- 隐私扫描等安全发现必须走 `redactSecrets`，禁止把命中密钥的原始源码行放入返回、日志、面板或 LLM 上下文。
- 跨插件写动作优先通过对方暴露的 Cordis Service；HTTP / loopback 仅可作显式降级，且必须附带 `DiagnosticIssue`。

### 3.3 统一面板与快速通道

- 快速动作由后端输出 `ActionDescriptor`；前端按声明渲染按钮，不硬编码下游 RPC 名、插件名或动作 id 的特殊分支。
- 动作可用性只有三态：`hidden`（未安装且无前置动作）、`disabled`（可见但附 `disabledIssue` 与可选 `fallbackCommands`）、`ready`。
- 卡片级失败不得拖垮整个 overview；前端应对每个区块做错误边界并展示诊断问题。
- 上述面板壳统一来自 `client/officer-shell.js`：各 Officer 插件以 `// BEGIN officer-client-shell` / `// END officer-client-shell` 标记区间原样内联，修改后运行 `node dsh-plugins/scripts/officer-client-shell.mjs --write` 同步；一致性总闸校验每个嵌入块与权威源码逐字一致。
- Officer 的 HTTP 快速动作统一由 `POST <prefix>/api/action` 接收 `{ actionId, params }` 并返回 `ActionResult`；`ActionDescriptor.rpc` 指向该端点，前端按声明渲染按钮，不硬编码动作 id 特例。
- 缓存必须校验 `schema` / `contractVersion`；`stale` 数据只作视觉占位，禁止参与业务计算或抑制异常。

### 3.4 开放稳定数据通道（反向联动）

- 每个 Officer 插件在 `apply` 中调用 `registerOfficerPlatform(ctx, { officerId, version, displayName, capabilities, getSnapshot, getSection? })`，`getSnapshot` 返回 `createOfficerReadModel(...)`；数据量大时实现可选 `getSection(sectionId)` 轻量钩子，避免每次读取都跑全量 overview。
- 消费方只经 `readOfficerSection` / `getOfficerPlatformService(ctx)` 读取，禁止以 `inject: ['officerPlatform']` 强声明依赖（避免首个 Officer 重载回收服务时级联卸载）；预算看门狗等数据拥有者优先消费预算官的外部参考段，不得把自身派生段写回为自己的权威来源。
- 读模型顶层字段固定为 `schema, contractVersion, officerId, displayName, version, status, capturedAt, capabilities, sections, actions, issues`。
- 每个 section 固定为 `{ schema, status, observedAt, stale, source, data, summary, issues }`，section schema 带自己的版本号（如 `dsh-budget-officer/budget.sessions@1`）。
- 消费方（如 `budget-watch`）只通过 `readOfficerSection(ctx, officerId, sectionId, { expectedSchema, maxAgeMs })` 读取；返回 `ok:false`（缺席、不兼容、陈旧、数据段缺失）时必须回退本地数据源，不得抛错或阻塞主功能。
- 同时提供只读 HTTP 端点 `GET <prefix>/api/read-model` 返回同一模型，供浏览器、外部插件与 LLM 使用。
- 读模型是派生只读视图，不承载写操作；写动作必须走独立动作通道，避免反向下游形成环。

### 3.5 三方问题报告（`DiagnosticIssue`）

每条问题固定包含：

- 公共字段：`schema, issueId, code, severity, layer, source, capturedAt, retryable, redacted, actions?, quickActionIds?, evidence?`；
- `user`：`title`、`summary`、`nextSteps`、可选 `quickActionIds` / `copyableCommands`；
- `developer`：`channels`（独立证据通道）、`expectedContract?`、`observed?`、`versions?`、`rawError?`（已脱敏）；
- `llm`：`summary`、`facts`、可选 `allowedToolCalls` / `forbiddenNote`。

模型工具返回必须携带结构化 `issues`；面板默认展示 `user`，可展开 `developer`，复制诊断 JSON；不得只返回裸错误字符串。

### 3.6 插件更新日志

- 各 Officer 随包维护 `changelog.json`（`schema: dsh-officer-kit/changelog@1`），条目含 `version`、`date`、`title/summary` 与 `changes`；兼容层变更使用 `kind: compatibility` 与 `action: added|experimental|deprecated|retired|replaced`，必要时写 `migration`。
- 通过 `readOfficerChangelogFile()` 读取并构造 `officer.changelog` section（schema `dsh-officer-kit/officer.changelog@1`），同时暴露 `GET <prefix>/api/changelog`；文件无效时降级并产出 `DiagnosticIssue`，不得阻塞 overview。
- 前端使用 `officerShell.ChangelogCard` 展示；安全官须把“插件更新日志”与“DeepSeek Harness 本体发布说明”分开命名与展示。

### 3.7 声明式补丁通道（Phase 1）

- 补丁文件放在 `$DSH_HOME/<dirName>/patches/<patchId>.patch.json`，状态在同目录 `state.json`；全局配置键 `patchesEnabled` 默认 `true`，单补丁默认禁用。
- 契约 `dsh-officer-kit/patch@1` 仅允许声明式目标插件、受限只读 JSON 源、点路径投影/信号、人工命令或 https 外链动作；禁止可执行代码、任意路由/RPC 动作与覆盖活跃内置适配器。
- `saveOfficerPatch` 强制 `enabled:false` 并返回 `sha256`；`enableOfficerPatch` 必须携带匹配 `sha256`；`disableOfficerPatch` 与 `rollbackOfficerPatch` 恢复或停用并写审计。`collectOfficerPatches` 把启用补丁以 `origin:'patch'`、`maturity:'experimental'` 并入适配器列表，坏补丁隔离为 `quarantined` 并产出 `layer:'patch'` 的 `DiagnosticIssue`。
- 敏感位置（会话、认证、凭据、密钥、`.env`/`.key`/`.pem`）与符号链接越界一律拒绝；展示与诊断文本必须脱敏并标明“本地补丁”。

### 3.8 适配器成熟度与来源

- 所有适配器描述符统一经 `normalizeAdapterDescriptor` 归一化：`maturity` 取 `stable|experimental|deprecated`（默认 `stable`），`origin` 取 `builtin|patch`（默认 `builtin`）。
- 新引入联动默认标记 `experimental`，前端按字段渲染“实验性联动”；补丁来源按 `origin` 渲染本地补丁标记，不按插件名写死。

## 4 新同类插件起步清单（LLM 必读）

1. 复制 `dsh-plugins/shared/officer-kit/` 到 `<plugin>/lib/officer-kit/`。
2. `config.js` 只描述字段并调用 `createConfigStore`；`index.js` 使用 `resolveRuntimeEnv` / `serviceProbeOf` / `registerOwnedTool` / `mountOfficerPanel`。
3. `routes.js` 所有 POST/PUT/DELETE 先调用 `rejectCrossOrigin`；JSON 收发用 kit。
4. 定义领域 section schema、`getSnapshot`，注册 `officerPlatform` 并挂 `GET <prefix>/api/read-model`。
5. 随包提供 `changelog.json` 并挂 `GET <prefix>/api/changelog`，将 `officer.changelog` 加入读模型 sections。
6. 所有错误/降级/告警构造 `DiagnosticIssue`；所有快捷按钮构造 `ActionDescriptor`。
7. 需要补丁通道的 Officer 在客户端与服务端接入 `patches.js`，并补正/坏样本夹具；未接入前不得在文档中宣称已支持。
8. 编写夹具覆盖：配置持久化与回读、同源拒绝、诊断脱敏、读模型 schema/陈旧回退、动作可用性与降级、更新日志降级、适配器成熟度徽标。
9. 运行本包夹具与 `node dsh-plugins/test/officer-kit-consistency.test.mjs`，全绿后再提交。

## 5 版本

当前 kit 版本：`1.1.0`（见 `config.js` 的 `OFFICER_KIT_VERSION`）。kit 行为发生不兼容变化时必须提升版本并同步全部内联副本。
