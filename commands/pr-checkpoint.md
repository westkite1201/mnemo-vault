---
description: "Save a required PR/ship boundary checkpoint to the Obsidian vault"
argument-hint: "[PR title or summary]"
allowed-tools: Bash, Read
---

## Context
- OBSIDIAN_VAULT: !`echo "${OBSIDIAN_VAULT:-not set}"`
- Current date: !`date +%Y-%m-%d`
- Git branch: !`git branch --show-current 2>/dev/null || echo "N/A"`
- Git status: !`git status --short 2>/dev/null || echo "N/A"`

## Your Task

Save a PR boundary checkpoint before creating a pull request, merging, shipping,
or deploying. Do not write Markdown directly.

### Step 1: Health Check

```bash
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/vault-ops.mjs" vault health-check
```

If the vault is not configured or setup is incomplete, stop and tell the user.
Continue without a checkpoint only if the user explicitly approves.

### Step 2: Build Checkpoint Summary

Infer:

- PR title from {{ARGUMENTS}}, current branch, or recent work
- target base branch
- checks/tests that ran and their result
- unresolved risks or manual review notes
- important files/services

### Step 3: Save Through Helper

```bash
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/vault-ops.mjs" pr-checkpoint \
  --project-root "$(pwd)" \
  --title "<PR title>" \
  --base "<target base branch>" \
  --check "<test/check result>" \
  --detail "<summary, risks, and review notes>"
```

Optional: pass `--pr-url "<url>"` if the PR already exists.

### Step 4: Report

Parse helper JSON. Print the created `relativePath`, git commit status, and
redaction count. If this command is part of a PR workflow, proceed only after
the helper succeeds.
