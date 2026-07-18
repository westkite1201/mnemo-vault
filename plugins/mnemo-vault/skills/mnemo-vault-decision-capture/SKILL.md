---
name: mnemo-vault-decision-capture
description: Use when an important durable decision is made during a Codex session, especially architecture, product, security, data model, API, deployment, or workflow decisions that future agents should recall.
---

# Mnemo Vault Decision Capture

Use this skill immediately when the session reaches a durable decision worth
remembering. This is for "save it while the context is still fresh", not only at
session end.

## Installed Plugin Root

Before every helper execution, read the absolute filesystem locator of this
installed `SKILL.md` from skill context. Derive the plugin root by removing
`/skills/mnemo-vault-decision-capture/SKILL.md` from that locator. In the same
Bash shell immediately before each helper command, assign:

```bash
MNEMO_VAULT_PLUGIN_ROOT="<absolute plugin root derived from this SKILL.md locator>"
```

The placeholder tells Codex to substitute the absolute installed path received
for this skill; it is never a literal command for the user. Do not assume the
variable is inherited. Plain `node scripts/...`, relative `./scripts/...`, and
an unset variable are invalid; do not search for a fallback under `CODEX_HOME`.

## Decision Threshold

Capture the decision when at least one is true:

- It affects architecture, data model, API shape, deployment, security,
  pricing/product behavior, team workflow, or long-term maintenance.
- Reversing it later would be expensive or confusing.
- The user explicitly chooses among alternatives.
- The rationale, rejected alternatives, or risks would be hard to reconstruct
  from git history.

Do not capture low-signal choices such as local variable names, tiny styling
tweaks, temporary debugging moves, or obvious implementation details.

## Contract

- Save under `작업기록/의사결정/` with `type: decision`.
- Use the helper; do not write Markdown directly.
- Include decision, alternatives considered, why chosen, risks, and follow-ups.
- If the vault is not configured, mention that the decision should be saved
  after setup instead of silently continuing.

## Helper

```bash
MNEMO_VAULT_PLUGIN_ROOT="<absolute plugin root derived from this SKILL.md locator>"
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/vault-ops.mjs" session-save \
  --topic "<decision title>" \
  --detail "<decision, context, alternatives, rationale, risks>" \
  --category "의사결정" \
  --type "decision" \
  --project-root "<current project root>" \
  --decision "<chosen decision>" \
  --next-step "<follow-up if any>" \
  --service "<affected service>"
```

Use `--no-evidence` only for non-code product/process decisions where git
evidence would add noise.

## Expected Flow

1. State briefly that this looks like a durable decision and you are saving it.
2. Run the helper.
3. Report the created `relativePath`, git commit status, and redaction count.
4. Continue the original task without waiting for the session to end.
