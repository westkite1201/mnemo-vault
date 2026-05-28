---
description: "Create or refresh a deep codebase research guide in the Obsidian vault"
argument-hint: "[focus area]"
allowed-tools: Bash, Read, Grep, Glob
---

## Context
- OBSIDIAN_VAULT: !`echo "${OBSIDIAN_VAULT:-not set}"`
- Current date: !`date +%Y-%m-%d`
- Git branch: !`git branch --show-current 2>/dev/null || echo "N/A"`
- Git commit: !`git rev-parse --short HEAD 2>/dev/null || echo "N/A"`

## Your Task

Create or refresh the durable codebase research artifact. This is not the short
`프로젝트 개요.md`; it is the deeper architecture/navigation guide future agents
should use before major code changes.

### Step 1: Health Check

```bash
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/vault-ops.mjs" vault health-check
```

If the vault is not configured or setup is incomplete, stop and tell the user.

### Step 2: Inspect The Codebase

Use focused reads to understand:

- repository purpose and key docs
- top-level architecture and ownership boundaries
- executable entrypoints, hooks, commands, and skills
- build/test/eval commands
- privacy, config, and security-sensitive surfaces
- stale or risky areas worth revisiting

Use {{ARGUMENTS}} as an optional focus area.

### Step 3: Save Through Helper

Write temporary notes outside the vault if needed, then run:

```bash
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/vault-ops.mjs" codebase-research \
  --project-root "$(pwd)" \
  --detail-file "<temporary research notes file>"
```

If no temporary notes file is needed, pass `--detail "<summary>"`.

### Step 4: Report

Parse helper JSON. Print the Markdown path, JSON path, `lastScannedCommit`,
redaction count, and whether vault git commit completed or was skipped.
