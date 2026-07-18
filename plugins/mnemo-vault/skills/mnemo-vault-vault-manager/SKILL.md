---
name: mnemo-vault-vault-manager
description: Use this skill when the user wants to inspect the vault structure, add a new document, organize loose markdown files, or run a vault health check.
---

# Mnemo Vault Vault Manager

Use this skill when the user wants to inspect the vault structure, add a new
document, organize root-level loose markdown files into `작업기록/세션기록`,
or run a vault health check.

## Installed Plugin Root

Before every helper execution, read the absolute filesystem locator of this
installed `SKILL.md` from skill context. Derive the plugin root by removing
`/skills/mnemo-vault-vault-manager/SKILL.md` from that locator. In the same
Bash shell immediately before each helper command, assign:

```bash
MNEMO_VAULT_PLUGIN_ROOT="<absolute plugin root derived from this SKILL.md locator>"
```

The placeholder tells Codex to substitute the absolute installed path received
for this skill; it is never a literal command for the user. Do not assume the
variable is inherited. Plain `node scripts/...`, relative `./scripts/...`, and
an unset variable are invalid; do not search for a fallback under `CODEX_HOME`.

## Contract

- `list` and `health-check` may run with an attached or incomplete vault if the
  resolver works.
- `add` and `organize-apply` require `setup-state.status == "complete"`.
- All writes and moves must stay inside the resolved vault and must reject
  traversal, absolute paths, NUL bytes, and symlink escapes.
- `add` must never overwrite.
- `organize` is plan-first. Do not apply moves without explicit confirmation.
- Git safety for `add` and `organize-apply` matches session-save: if unrelated
  git changes exist, write or move the file but skip commit.
- If the resolver fails, route the user to the `mnemo-vault setup` skill.
- If a mutating subcommand returns incomplete-setup guidance, stop and tell the
  user to complete or reconcile setup first.

## Helpers

```bash
MNEMO_VAULT_PLUGIN_ROOT="<absolute plugin root derived from this SKILL.md locator>"
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/vault-ops.mjs" vault list
MNEMO_VAULT_PLUGIN_ROOT="<absolute plugin root derived from this SKILL.md locator>"
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/vault-ops.mjs" vault add --title "<title>" --body "<body>" --relative-dir "<safe dir>"
MNEMO_VAULT_PLUGIN_ROOT="<absolute plugin root derived from this SKILL.md locator>"
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/vault-ops.mjs" vault organize-plan
MNEMO_VAULT_PLUGIN_ROOT="<absolute plugin root derived from this SKILL.md locator>"
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/vault-ops.mjs" vault organize-apply --plan-token "<token>" --move "old.md:작업기록/세션기록/old.md"
MNEMO_VAULT_PLUGIN_ROOT="<absolute plugin root derived from this SKILL.md locator>"
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/vault-ops.mjs" vault health-check
```

## Expected Flow

1. For `list`, show the service root and work-record counts.
2. For `add`, choose a safe target directory, run the helper, and report the
   created note path plus git result.
3. For `organize`, run `organize-plan` first, show the proposed moves and plan
   token, then wait for approval before `organize-apply`.
4. For `health-check`, summarize `setup-state.status`, missing managed artifacts,
   total Markdown count, and git status.
