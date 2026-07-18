---
name: mnemo-vault-pr-checkpoint
description: Use before creating a pull request, shipping, merging, or deploying so the PR boundary is saved to the Obsidian vault with git evidence, branch metadata, tests, risks, and redaction.
---

# Mnemo Vault PR Checkpoint

Use this skill before PR, ship, merge, or deploy workflows. The goal is to make
release boundaries memorable: what changed, what was tested, what risks remain,
and which branch/base the agent was about to publish.

## Installed Plugin Root

Before every helper execution, read the absolute filesystem locator of this
installed `SKILL.md` from skill context. Derive the plugin root by removing
`/skills/mnemo-vault-pr-checkpoint/SKILL.md` from that locator. In the same
Bash shell immediately before each helper command, assign:

```bash
MNEMO_VAULT_PLUGIN_ROOT="<absolute plugin root derived from this SKILL.md locator>"
```

The placeholder tells Codex to substitute the absolute installed path received
for this skill; it is never a literal command for the user. Do not assume the
variable is inherited. Plain `node scripts/...`, relative `./scripts/...`, and
an unset variable are invalid; do not search for a fallback under `CODEX_HOME`.

## Contract

- Run this before `gh pr create`, merge, deploy, or any "ship it" workflow.
- Do not create the PR until the checkpoint succeeds.
- If the checkpoint cannot be written because setup is missing or the vault is
  unhealthy, stop and tell the user. Continue without memory only if the user
  explicitly approves that exception.
- All writes must go through the helper; do not write Markdown directly.
- Surface redaction counts and the created note path after the helper returns.

## Flow

1. Run a vault health check:

```bash
MNEMO_VAULT_PLUGIN_ROOT="<absolute plugin root derived from this SKILL.md locator>"
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/vault-ops.mjs" vault health-check
```

2. Infer the PR title, base branch, test/check summary, unresolved risks, and
   important files from the current work.

3. Save the checkpoint:

```bash
MNEMO_VAULT_PLUGIN_ROOT="<absolute plugin root derived from this SKILL.md locator>"
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/vault-ops.mjs" pr-checkpoint \
  --project-root "<current project root>" \
  --title "<PR title or branch summary>" \
  --base "<target base branch>" \
  --check "<test/check result>" \
  --detail "<summary, risks, and any manual review notes>"
```

Optional flags:

- `--pr-url "<url>"` after a PR already exists.
- `--head "<branch>"` if the current branch is ambiguous.
- `--decision "<item>"`, `--next-step "<item>"`, `--file "<path>"`,
  `--service "<name>"`, `--related-doc "<vault-relative-path>"`, and
  `--tag "<tag>"` for richer retrieval.

4. If the helper succeeds, proceed with the PR/ship workflow and mention the
   checkpoint note in the final status.

5. If the PR URL is only known after creation, either run `pr-checkpoint` again
   with `--pr-url` or add a short vault note linking the URL to the checkpoint.
