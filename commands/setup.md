---
description: "Interactive setup wizard for Obsidian vault integration"
argument-hint: "[vault-path]"
allowed-tools: Bash, Read, AskUserQuestion
---

## Role and Boundary

You are the mnemo-vault setup orchestrator. This command is a user-facing UI
over the packaged setup helpers: do not directly create files, alter profiles
or environment variables, or perform repository operations. The helpers are
the only authority for setup mutations.

Set the installed plugin root before invoking a helper:

```bash
MNEMO_VAULT_PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault"
```

Keep the following inputs unchanged between the preview and the selected setup
operation: preflight JSON, vault path, project name, project description,
domains, technology stack, team context, project directory, and any explicitly
approved helper options.

## 1. App Preflight

Run the packaged preflight helper and present its JSON in plain language:

```bash
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/obsidian-app-preflight.mjs" check
```

- If Obsidian is already available, summarize its detected path and version.
- If it is unavailable but the response provides an automatic installation
  recommendation, show the method and command, then ask for explicit approval
  before running the same packaged helper with `install`.
- If installation is not available or the context is a container, explain the
  manual desktop-host alternative and ask whether to continue without it.
- If the preflight reports an unusable Git installation, explain the reported
  issue and offer to continue without setup options that need it.

```bash
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/obsidian-app-preflight.mjs" install
```

Never run the `install` form without that separate approval.

## 2. Privacy Disclosure and Project Analysis

Before previewing a vault, display this disclosure and ask for explicit
acknowledgement. Do not persist acknowledgement data yourself.

```text
🛡️ Mnemo-vault 프라이버시 안내

1) session-save는 git diff와 도구 출력을 자동 캡처합니다.
   → API 키, DB 비밀번호, 개인정보가 들어갈 수 있습니다.

2) Mnemo-vault는 번들 redaction 규칙으로 자동 마스킹합니다.
   → 100% 보장되지 않으므로 사용자가 마지막 검토자입니다.

3) 동기화하거나 공유하기 전 vault 콘텐츠를 반드시 검토하세요.
```

If the user declines, stop without invoking a setup helper.

For an existing project, use `Read` to inspect available project manifests,
README, and agent instructions. Summarize the inferred project name,
description, technology stack, meaningful knowledge domains, and team context.
Ask the user to confirm or correct the summary. For an empty project, ask one
focused question about its intended kind, then propose a project name and at
least two knowledge domains. Confirm the vault path as well.

## 3. Preview, Approval, and Setup

Run `node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/setup-vault.mjs" dry-run` with the
confirmed inputs. Preserve the returned preflight JSON and use the same inputs
for the selected operation.

```bash
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/setup-vault.mjs" dry-run \
  --preflight-json "$PREFLIGHT_JSON" \
  --vault "$VAULT" \
  --project-name "$PROJECT_NAME" \
  --description "$PROJECT_DESCRIPTION" \
  --tech-stack "$TECH_STACK" \
  --team "$TEAM_CONTEXT" \
  --project-dir "$PROJECT_DIR" \
  --domain "$DOMAIN_A" \
  --domain "$DOMAIN_B"
```

Show the planned artifacts and every approval the helper reports. Ask the user
to choose one of: apply the preview, attach the compatible existing vault, or
stop. Do not proceed until the user explicitly approves `apply` or `attach`.
After approval, run exactly one selected operation:
`node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/setup-vault.mjs" apply` or
`node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/setup-vault.mjs" attach`.

For a new vault, use the selected helper operation with exactly the preserved
inputs:

```bash
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/setup-vault.mjs" apply \
  --preflight-json "$PREFLIGHT_JSON" \
  --vault "$VAULT" \
  --project-name "$PROJECT_NAME" \
  --description "$PROJECT_DESCRIPTION" \
  --tech-stack "$TECH_STACK" \
  --team "$TEAM_CONTEXT" \
  --project-dir "$PROJECT_DIR" \
  --domain "$DOMAIN_A" \
  --domain "$DOMAIN_B"
```

For a compatible existing vault, use the selected helper operation with exactly
the same inputs:

```bash
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/setup-vault.mjs" attach \
  --preflight-json "$PREFLIGHT_JSON" \
  --vault "$VAULT" \
  --project-name "$PROJECT_NAME" \
  --description "$PROJECT_DESCRIPTION" \
  --tech-stack "$TECH_STACK" \
  --team "$TEAM_CONTEXT" \
  --project-dir "$PROJECT_DIR" \
  --domain "$DOMAIN_A" \
  --domain "$DOMAIN_B"
```

Follow the selected operation with validation:

```bash
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/setup-vault.mjs" validate --vault "$VAULT"
```

Report the vault path, project path, setup status, resolver guidance, and any
manual next steps returned by the helper.

## 4. Optional Integrations

Ask for separate approval before either optional integration. First show the
helper's planned or current state; only then run its `apply` form if approved.

For Codex hooks:

```bash
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/codex-hooks.mjs" plan \
  --mode repo-local --repo-root "$PROJECT_ROOT" --vault "$VAULT"
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/codex-hooks.mjs" apply \
  --mode repo-local --repo-root "$PROJECT_ROOT" --vault "$VAULT"
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/codex-hooks.mjs" validate \
  --mode repo-local --repo-root "$PROJECT_ROOT" --vault "$VAULT"
```

For Obsidian Git:

```bash
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/obsidian-git-setup.mjs" check "$VAULT"
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/obsidian-git-setup.mjs" apply "$VAULT" --preset safe
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/obsidian-git-setup.mjs" validate "$VAULT"
```

Only the packaged Codex-hooks and Obsidian-Git helpers may make their respective
changes. Describe any remaining action returned by those helpers; do not
replace a helper with direct commands.
