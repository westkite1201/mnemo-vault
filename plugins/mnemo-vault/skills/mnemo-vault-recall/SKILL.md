---
name: mnemo-vault-recall
description: Use this skill when the user asks about previous decisions, earlier fixes, past session notes, troubleshooting history, or knowledge that should already exist in the Obsidian vault.
---

# Mnemo Vault Recall

Use this skill when the user asks about previous decisions, earlier fixes, past
session notes, troubleshooting history, or knowledge that should already exist
in the Obsidian vault.

## Installed Plugin Root

Before every helper execution, read the absolute filesystem locator of this
installed `SKILL.md` from skill context. Derive the plugin root by removing
`/skills/mnemo-vault-recall/SKILL.md` from that locator. In the same Bash shell
immediately before each helper command, assign:

```bash
MNEMO_VAULT_PLUGIN_ROOT="<absolute plugin root derived from this SKILL.md locator>"
```

The placeholder tells Codex to substitute the absolute installed path received
for this skill; it is never a literal command for the user. Do not assume the
variable is inherited. Plain `node scripts/...`, relative `./scripts/...`, and
an unset variable are invalid; do not search for a fallback under `CODEX_HOME`.

## Contract

- Resolve the vault through the Codex resolver contract. If the vault does not
  resolve, stop and direct the user to the `mnemo-vault setup` skill.
- Do not mutate the vault.
- Search Markdown only.
- Exclude `.git`, `.obsidian`, and `.mnemo-vault`.
- Return concise excerpts with relative paths and categories.

## Helper

```bash
MNEMO_VAULT_PLUGIN_ROOT="<absolute plugin root derived from this SKILL.md locator>"
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/vault-ops.mjs" recall --query "<user query>"
```

## Expected Flow

1. Run the helper with the user’s query.
   The helper now searches the session catalog first (`session-catalog.json`) for fast
   in-memory matching, then expands to full documents only for matches. If no catalog
   exists or no matches are found, it falls back to full vault walk.
   - **Type-Aware Search**: If the query includes a type hint (e.g., ‘이전 결정’, ‘past decision’,
     ‘트러블슈팅’), use grep pattern `type:decision` or `type:troubleshooting` for more precise matching.
     Type mapping: 세션기록→session-log, 의사결정→decision, 트러블슈팅→troubleshooting, 회의록→meeting-notes
2. Review the returned excerpts.
3. Summarize only the relevant context. Include the `type` field in the output.
4. Connect the recalled result to the user’s current question.

Output format should include the type field:
```
📋 회상 결과

[의사결정] YYYY-MM-DD — 제목 (type: decision)
> 관련 내용 발췌...

[트러블슈팅] YYYY-MM-DD — 제목 (type: troubleshooting)
> 관련 내용 발췌...
```

If no result is found, say so plainly and suggest a narrower or alternate query.
