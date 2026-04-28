---
description: "Save current session context and work summary to the vault"
argument-hint: "[topic]"
allowed-tools: Bash, Read
---

## Context
- OBSIDIAN_VAULT: !`echo "${OBSIDIAN_VAULT:-not set}"`
- Current date: !`date +%Y-%m-%d`
- Git branch: !`git branch --show-current 2>/dev/null || echo "N/A"`

## Your Task

Save the current session's work summary to the Obsidian vault through the hardened helper. Do not write Markdown directly from this command path.

### Step 1: Determine Topic
If user provided a topic via {{ARGUMENTS}}, use it. Otherwise infer from the conversation context.

### Step 2: Generate Summary
Create a concise summary plus optional repeated flags:
- `--decision "<decision>"`
- `--next-step "<action item>"`
- `--file "<path>"`
- `--service "<affected service>"`
- `--related-doc "<vault-relative-path>"`

The helper handles slug generation, collision-safe writes, related-doc auto-discovery, git evidence capture, redaction metadata, and safe git commit behavior.

### Step 3: Save Through Helper

```bash
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/vault-ops.mjs" session-save \
  --topic "<topic>" \
  --detail "<summary>" \
  --category "세션기록" \
  --type "session-log" \
  --project-root "$(pwd)" \
  --service "<service>" \
  --related-doc "<vault-relative-path>"
```

The helper loads `config/redaction-rules.json` and writes `redacted_count`, `redacted_categories`, `redaction_skipped`, `git_unavailable`, and `diff_truncated` frontmatter fields.

### Step 4: Report

Parse helper JSON. Print the created `relativePath`, whether git committed, and any redaction count.
