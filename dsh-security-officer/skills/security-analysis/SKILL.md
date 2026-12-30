---
name: security-analysis
description: Use when analyzing the host environment's security posture, trust findings, update candidates, supply-chain risk, declarative patches or security-officer configuration — tool routing for security_officer_* and analysis criteria.
---

# Security analysis

Load this skill before using any security-officer tool; those tools are hidden from discovery until this skill is loaded.

## Tools

- `security_officer_update`: `action="check"` runs unified local checks (sentinel findings, watched security-plugin integration status, host bundle health); `action="scan"` lists newer compatible plugin versions without installing. Plugin updates are panel-only.
- `security_officer_config`: `action="list"` / `"get"` inspect keys; `action="set"` writes one key of this plugin's own configuration (for example `enabled`).
- `security_officer_patch`: declarative local patches — `list`, `validate`, `save`, `enable`, `disable`, `rollback`; `enable` requires the matching `sha256`.

## Method

1. Start with `security_officer_update` `action="check"` as the baseline; run `scan` when update eligibility is in question. Never attempt plugin installation or updates through the tool.
2. Read `issues` first: report code, severity and user impact before low-level detail.
3. Separate machine evidence from inference; cite plugin names and versions returned by tools. Never claim a plugin is safe or compromised beyond the reported findings.
4. Config changes are writes: list first, change only the needed key, and state the prior source.
5. Patches stay disabled until explicitly enabled with a matching `sha256`; confirm with `list` after each change.
