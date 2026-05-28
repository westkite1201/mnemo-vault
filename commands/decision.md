---
description: "Save an important durable decision to the Obsidian vault immediately"
argument-hint: "[decision title]"
allowed-tools: Bash, Read
---

## Context
- OBSIDIAN_VAULT: !`echo "${OBSIDIAN_VAULT:-not set}"`
- Current date: !`date +%Y-%m-%d`
- Git branch: !`git branch --show-current 2>/dev/null || echo "N/A"`

## Your Task

Capture a durable decision while the rationale is still fresh. Use this for
architecture, product, security, API, data model, deployment, or workflow
decisions. Do not use it for tiny implementation details.

### Step 1: Summarize The Decision

Infer from the current conversation:

- decision title from {{ARGUMENTS}} or the conversation
- chosen decision
- alternatives considered
- why this option was chosen
- unresolved risks
- concrete follow-ups
- affected files/services

### Step 2: Save Through Helper

```bash
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/vault-ops.mjs" session-save \
  --topic "<decision title>" \
  --detail "<decision, context, alternatives, rationale, risks>" \
  --category "의사결정" \
  --type "decision" \
  --project-root "$(pwd)" \
  --decision "<chosen decision>" \
  --next-step "<follow-up if any>" \
  --service "<affected service>"
```

Use `--no-evidence` only for non-code product/process decisions where git
evidence would add noise.

### Step 3: Report

Parse helper JSON. Print the created `relativePath`, whether vault git commit
completed or was skipped, and the redaction count.
