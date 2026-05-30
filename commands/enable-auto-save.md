---
description: "Verify mnemo-vault lifecycle hooks for Claude Code and Codex"
allowed-tools: Bash, Read
---

## Context

Claude Code lifecycle hooks are shipped with the plugin under
`${CLAUDE_PLUGIN_ROOT}/hooks/hooks.json`; they do not need a manual
`~/.claude/settings.json` mutation. Codex hooks are separate and must be
installed into `.codex/` with explicit approval because Codex does not read
Claude Code plugin hooks.

## Your Task

1. Read `${CLAUDE_PLUGIN_ROOT}/hooks/hooks.json`.
2. Confirm it contains both `SessionStart` and `Stop`.
3. Confirm both commands use `${CLAUDE_PLUGIN_ROOT}/hooks/run-hook.cmd`.
4. If the user is currently in Codex, explain that Codex also needs approved
   `.codex/` hook setup via `plugins/mnemo-vault/scripts/codex-hooks.mjs`.

Print a concise Korean status message. If Claude hooks are present, say:

```text
Claude Code 훅은 플러그인에 포함되어 있습니다: SessionStart는 프로젝트 메모리를 주입하고, Stop은 session-save를 상기시킵니다.
Codex는 별도 `.codex/` hook 설치가 필요합니다. setup 또는 codex-hooks.mjs apply 단계에서 승인하면 적용됩니다.
```
