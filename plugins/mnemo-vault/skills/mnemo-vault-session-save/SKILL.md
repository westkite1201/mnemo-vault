---
name: mnemo-vault-session-save
description: Use this skill when the user explicitly wants to save, record, or summarize the current session into the Obsidian vault, or when a high-signal durable decision should be captured before context is lost.
---

# Mnemo Vault Session Save

Use this skill when the user explicitly wants to save, record, or summarize the
current session into the Obsidian vault. Also use it proactively when a
high-signal durable decision should be captured before context is lost.

## Installed Plugin Root

Before every helper execution, read the absolute filesystem locator of this
installed `SKILL.md` from skill context. Derive the plugin root by removing
`/skills/mnemo-vault-session-save/SKILL.md` from that locator. In the same Bash
shell immediately before each helper command, assign:

```bash
MNEMO_VAULT_PLUGIN_ROOT="<absolute plugin root derived from this SKILL.md locator>"
```

The placeholder tells Codex to substitute the absolute installed path received
for this skill; it is never a literal command for the user. Do not assume the
variable is inherited. Plain `node scripts/...`, relative `./scripts/...`, and
an unset variable are invalid; do not search for a fallback under `CODEX_HOME`.

## Contract

- Mutating use requires a resolved vault with `setup-state.status == "complete"`.
- Never overwrite an existing note. Use exclusive create or a collision suffix.
- Save under `작업기록/<category>/YYYY-MM-DD_<slug>.md`.
- Inspect git status first.
- If unrelated staged, unstaged, or ambiguous git state exists, create the note
  but skip staging and commit, then report that clearly.
- If git is safe, stage only the created note, commit it, and verify the index
  is clear for that path after commit.
- The helper must capture git evidence from the project root and apply bundled
  redaction rules before writing. Report `redacted_count` even when it is 0.
- If the resolver fails or setup is incomplete, surface the helper guidance and
  direct the user back to the `mnemo-vault setup` skill.
- Proactive decision capture must be selective: save architecture, data model,
  API, deployment, security, product, or workflow decisions, not tiny
  implementation details.

## Helper

```bash
MNEMO_VAULT_PLUGIN_ROOT="<absolute plugin root derived from this SKILL.md locator>"
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/vault-ops.mjs" session-save \
  --topic "<topic>" \
  --detail "<summary>" \
  --category "세션기록" \
  --project-root "<current project root>"
```

Optional repeated flags:

- `--decision "<item>"`
- `--next-step "<item>"`
- `--file "<path>"`
- `--participant "<name>"`
- `--tag "<tag>"`
- `--type "<type>"` — auto-derived from category if omitted (session-log|decision|troubleshooting|meeting-notes)
- `--service "<service>"` — repeated, names of affected services
- `--related-doc "<path>"` — repeated, vault-relative path to auto-discover as wikilink
- `--project-root "<path>"` — project repo used for git diff/status evidence
- `--no-evidence` — skip git evidence capture for non-code sessions

## Expected Flow

1. Derive a concise topic and summary from the session.
2. Choose the category:
   - `세션기록`
   - `의사결정`
   - `트러블슈팅`
   - `회의록`
   For proactive decision capture, use `의사결정` and `--type decision`.
3. Run the helper. If related documents are discovered in the vault, pass them as `--related-doc` flags.
4. Tell the user where the note was written, whether git commit was skipped
   or completed, and how many redactions were applied.
5. If the helper returns setup guidance instead of writing, stop and route the
   user to the setup skill instead of improvising a fallback mutation.
