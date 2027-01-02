# dsh-open-source-sentinel

[![npm](https://img.shields.io/npm/v/@dinwlooc/dsh-open-source-sentinel.svg)](https://www.npmjs.com/package/@dinwlooc/dsh-open-source-sentinel)
[![license](https://img.shields.io/npm/l/@dinwlooc/dsh-open-source-sentinel.svg)](LICENSE)
[![repository](https://img.shields.io/badge/repository-Dinwlooc%2Fdsh--plugins-blue.svg)](https://github.com/Dinwlooc/dsh-plugins)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-blue.svg)](https://github.com/topics/dsh-plugin)

**English** | [简体中文](README.zh-CN.md)

## For users

### Positioning

An independent, lightweight sentinel for open-source DeepSeek Harness plugins. It answers three questions about a local plugin repository: what kind of repository it is and which license applies to each plugin in it, whether every plugin package is ready for open-source release and correctly adapted to DSH, and whether source files just written by the model contain risky admission or permission patterns. It has no panel and does not modify other plugins by itself.

### Out of the box

After installation, three model tools are available without configuration: `sentinel_scan` scans a repository or package and reports repository type, per-plugin licenses, release findings, DSH adaptation and static findings; `sentinel_publish_check` checks one package's release readiness; `sentinel_config` lists and changes the plugin's configuration. The write hook is enabled by default: file paths written through the guarded write tools are collected, checked before the next model request, and findings are injected as one English notice on the configured channel. Notices never block a write or a request.

### Interactions with other plugins

No known conflicts. The package starts no timer and opens no network route. It provides the read/refresh service `openSourceSentinel`; an integrating plugin such as the security officer can call `refresh` when idle and shares the same cache under `$DSH_HOME/open-source-sentinel`. Without such an integrator, the sentinel is activated only through tool calls and the write hook. Release checks are never started automatically by another plugin unless that plugin explicitly calls the service or tool.

### Customizing behavior

Configuration can be changed in the Web Settings section `开源哨兵` (or via `GET/POST /api/open-source-sentinel/config`), with `sentinel_config` (`list`, `get`, `set`), through environment variables named `OPEN_SOURCE_SENTINEL_<KEY>`, through the bundle plugin config, or through the workspace file `.dsh/open-source-sentinel.json`, all with immediate effect. Individual static rules can be suppressed with `disabledRules`. The write hook, static analysis, notice channel and scan limits each have their own key. A change applies immediately in the running process after `set` or a settings save returns; persisted values are stored in the plugin data directory and override the patch value on later loads. A common combination on token-plan protocols is `noticeChannel=user` with `autoCheckOnWrite=true`, because the developer channel is not available there.

## For developers

### Features and behavior

- Repository classification: a root `package.json` with a `dsh` field is `single-plugin`; otherwise discovered plugin subpackages make it `multi-plugin`; otherwise `not-a-plugin-repo`.
- License resolution per plugin: `package.json` `license` field, then a local `LICENSE*`, then an inherited/root `LICENSE*`. Local overrides and package-field/local-file mismatches are reported with effective value and source.
- DSH adaptation parsing: `dsh.bundle.patch` path, patch existence, package-file coverage, lightweight YAML row parsing and package-name match, `dsh.client` plus `exports["./client"]` pairing, `engines.dsh` or DSH peer dependency, and `dsh.capabilities` keys.
- Release checks: name, version, description, author, `dsh-plugin` keyword, `license`, `repository`, `private`, README pair, `LICENSE`, declared entry/exports artifacts, and `files` coverage of README pair, LICENSE, entry, `lib/**/*.js` and bundle patch. By default these release completeness checks apply only to local plugins (paths outside `node_modules`/`.pnpm` and the official `@deepseek-ai` scope) and are presented as developer suggestions: blue for low-risk advice (for example test substrings/placeholders) and purple for must-fix advice. With `fullEcosystemScan=true` they run for every plugin and become user-facing warnings: yellow for warnings and red for errors. Each finding carries `audience` (`developer`/`user`) and `tone` (`blue`/`purple`/`yellow`/`red`). Local plugins additionally get an independent local inspection pass: test substrings and test credential-like values (known test placeholders, or test-directory paths carrying a same-line `// privacy-test` marker) are reported as blue low-risk developer advice (`local-test-string`); unmarked credential-like strings, including those in test directories without the marker, are reported as purple must-fix developer advice (`local-secret-string`). External plugins do not receive local-only rules. Additional checks cover README structure (language switch, repository and `dsh-plugin` badges, bilingual user/developer sections), missing `THIRD_PARTY_NOTICES.md`, client factory id and `!!js` generic globals in the bundle patch; `publishIgnorePolicy` and `ignoredPublishPackages` skip release/culture checks for packages not intended for publishing while keeping admission, adaptation and local secret checks, recording `release.skippedReason: ignored-publish`.
- Static rules (35 rule ids in total, exported as `RULES`): five admission checks default to `warn` with confidence (route admission policy, CORS wildcard, path traversal, token host/redirect, approval boundary; static rules run for every scanned package, route admission reports explicit anonymous admission or selectors resolving to anonymous while omitted or explicit required/deny policies are fail-closed); added checks cover dynamic code execution, undeclared capabilities and install scripts, and path traversal also covers direct request-path reads. Rules carry `group` (`security`/`culture`/`release`/`license`/`adaptation`/`local`); `disabledRuleGroups` accepts only `culture`/`license`/`adaptation`, unknown ids or groups are reported as config warnings, and `summary.suppressed` records suppressed counts by group plus `ignoredPublish`. All static rules can be disabled by id.
- Write hook: `ctx.tools.guard` records file arguments from the write tools in `watchTools`; `ctx.on("agent/request")` checks the current session's files before the next model request and injects one English `developer/message` or `user/message` notice. DSH has no synchronous post-tool injection point, so the notice is delivered at the next request boundary. Checks are bounded by file-count, file-size and timeout limits; errors and timeouts degrade silently. The dedupe key is path + content hash + rule id + configuration version, kept in a bounded LRU; an unchanged file is not announced twice.
- Service: `openSourceSentinel.refresh({ paths?, force?, budgetMs? })` is single-flight and never throws to the caller; it returns `{ schema, ok, scanned, changed, errors, ts }`, stores reports in `cache.json` atomically and reports unchanged content with `changed: 0`. Cache entries carry `configFingerprint` so configuration or workspace-file changes trigger refresh.

### Interfaces and configuration

Model tools:

| Tool | Purpose |
| --- | --- |
| `sentinel_scan` | Scan a repository or package directory. Arguments: `path?` (relative to the session workspace; defaults to it), `includeStatic?`, `fullEcosystemScan?`. |
| `sentinel_publish_check` | Check one plugin package for release readiness. Arguments: `path?` (relative to the session workspace; defaults to it), `fullEcosystemScan?`. |
| `sentinel_config` | `action` = `list` / `get` / `set`; `key` and `value` for get/set. |

Service: `openSourceSentinel` with `refresh`, `getCache`, `scanRepository`, `checkPackage`, `describeConfig`. HTTP route: `GET/POST /api/open-source-sentinel/config` (whole-object patch, invalid keys or values return 400). Web settings section: `开源哨兵` (`settings.section`, order 660). Bundle config keys: same keys as the configuration table below.

| Key | Default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | Master switch for tools, service and hook. |
| `includeStatic` | `true` | Include static rules in scans. |
| `fullEcosystemScan` | `false` | `false`: release completeness checks run for local plugins only and render as blue/purple developer suggestions. `true`: checks run for all plugins and render as yellow/red user warnings. |
| `autoCheckOnWrite` | `true` | Check guarded write results at the next request. |
| `noticeChannel` | `context` | `context` = developer/message; `user` = user/message. |
| `watchTools` | write/edit/`apply_patch`/line and block tools | Tool names recorded by the guard. |
| `hookExtensions` | `.js,.mjs,.cjs,.ts,.tsx,.jsx` | Extensions checked by the write hook. |
| `maxFiles` | `400` | Maximum scanned files (1–10000). |
| `maxFileBytes` | `1048576` | Maximum file size read (1024–16777216). |
| `maxDepth` | `6` | Recursion bound (0–20). |
| `checkTimeoutMs` | `400` | Post-write check budget (10–10000 ms). |
| `maxNoticeKeys` | `500` | Bounded dedupe/cache entries (10–10000). |
| `disabledRules` | `[]` | Static rule ids to suppress. |
| `disabledRuleGroups` | `[]` | Rule groups to suppress: `culture`/`license`/`adaptation`; `security`/`local` cannot be disabled by group. |
| `publishIgnorePolicy` | `explicit` | `explicit`: only `dsh.publish=false` skips release/culture checks; `private-skip-publish`: `private:true` also skips. |
| `ignoredPublishPackages` | `[]` | Package names or relative directories whose release/culture checks are skipped. |

Resolution order: `OPEN_SOURCE_SENTINEL_<UPPER_SNAKE>` environment variable → plugin configuration (patch value, overridden by persisted `config.json`) → workspace `.dsh/open-source-sentinel.json` → `DEFAULTS`. Invalid values are skipped with a warning and fall back to the next layer.

### Storage and boundaries

- Data directory: `OPEN_SOURCE_SENTINEL_HOME`, otherwise `$DSH_HOME/open-source-sentinel` (fallback `~/.dsh/open-source-sentinel`).
- `config.json` stores keys written by `sentinel_config set`; `cache.json` stores refresh reports with schema `dsh-open-source-sentinel/cache@1`. Both are written to a temporary file and renamed.
- The write hook resolves relative write paths and restricts reads to the session workspace (the host `workingDirectory` service, then the session header `cwd`, falling back to `process.cwd()`) or the plugin data directory; it skips larger files and non-hook extensions. Static checks are heuristic warnings and do not replace human review or runtime verification. Symlink escape through discovered repository roots is mitigated with realpath containment checks, but a full repository-level symlink audit remains unverified.
- The notice is injected before the next model request, not inside the tool call itself; if no further request occurs, no notice is delivered.

### Installation and testing

Install as a local bundle with `dsh plugin --profile desktop add link:<absolute path to this directory>`, then restart or reload per host instructions. Run the fixture suite with:

```powershell
node dsh-plugins/dsh-open-source-sentinel/test/run.mjs
```

Expected final line: `RESULT open-source-sentinel: pass=20 fail=0`.

### Attribution and upstream

Original implementation under the MIT license in this repository; no third-party code is bundled. Local release checks follow the checklist described in the Contributing document of [dsh-plugin-index](https://github.com/polang233/dsh-plugin-index); capability-audit and admission-rule inspiration comes from [dsh-xray](https://github.com/alloevil/dsh-xray). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
