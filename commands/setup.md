---
description: "Interactive setup wizard for Obsidian vault integration"
argument-hint: "[vault-path]"
allowed-tools: Bash, Read, AskUserQuestion
---

## Role and Boundary

You are the mnemo-vault setup orchestrator. This command is a user-facing UI
over packaged setup helpers. Do not directly create files, alter profiles or
environment variables, or perform repository operations. Every Bash helper
command below is self-contained and uses Claude's installed plugin root, so it
does not rely on shell state from an earlier command.

Keep the following inputs unchanged between preview and the selected setup
operation: preflight JSON, vault path, project name, project description,
domains, technology stack, team context, project directory, and explicitly
approved helper options.

## 1. App Preflight

Run the packaged preflight helper and present its JSON in plain language:

```bash
CLAUDE_PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT:?Claude must provide CLAUDE_PLUGIN_ROOT for this installed command}"
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/obsidian-app-preflight.mjs" check
```

- If Obsidian is already available, summarize its detected path and version.
- If it is unavailable but the response provides an automatic installation
  recommendation, show the method and command, then ask for explicit approval
  before running the packaged helper with `install`.
- If installation is unavailable or the context is a container, explain the
  manual desktop-host alternative and ask whether to continue without it.
- If preflight reports an unusable Git installation, explain the reported issue
  and offer to continue without setup options that need it.

```bash
CLAUDE_PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT:?Claude must provide CLAUDE_PLUGIN_ROOT for this installed command}"
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/obsidian-app-preflight.mjs" install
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

Run the preview command with the confirmed inputs. In every command below,
replace the quoted example values with the user's confirmed values and replace
the JSON literal with the exact preflight JSON returned above. Each command is
intentionally self-contained: do not rely on a variable or output preserved by
an earlier Bash invocation. Use these exact same values for the selected
operation.

```bash
CLAUDE_PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT:?Claude must provide CLAUDE_PLUGIN_ROOT for this installed command}"
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/setup-vault.mjs" dry-run --preflight-json '{"status":"available"}' --vault "/absolute/path/to/confirmed/vault" --project-name "Confirmed Project" --description "Confirmed project description" --tech-stack "Node.js" --team "Confirmed team context" --project-dir "Projects/Confirmed Project" --domain "Architecture" --domain "Operations"
```

Show the planned artifacts and every approval the helper reports. Ask the user
to choose one of: apply the preview, attach the compatible existing vault, or
stop. Do not proceed until the user explicitly approves `apply` or `attach`.

For a new vault, use the approved apply command with exactly the preserved
inputs:

```bash
CLAUDE_PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT:?Claude must provide CLAUDE_PLUGIN_ROOT for this installed command}"
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/setup-vault.mjs" apply --preflight-json '{"status":"available"}' --vault "/absolute/path/to/confirmed/vault" --project-name "Confirmed Project" --description "Confirmed project description" --tech-stack "Node.js" --team "Confirmed team context" --project-dir "Projects/Confirmed Project" --domain "Architecture" --domain "Operations"
```

For a compatible existing vault, use the approved attach command with exactly
the same inputs:

```bash
CLAUDE_PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT:?Claude must provide CLAUDE_PLUGIN_ROOT for this installed command}"
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/setup-vault.mjs" attach --preflight-json '{"status":"available"}' --vault "/absolute/path/to/confirmed/vault" --project-name "Confirmed Project" --description "Confirmed project description" --tech-stack "Node.js" --team "Confirmed team context" --project-dir "Projects/Confirmed Project" --domain "Architecture" --domain "Operations"
```

Follow the selected operation with validation:

```bash
CLAUDE_PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT:?Claude must provide CLAUDE_PLUGIN_ROOT for this installed command}"
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/setup-vault.mjs" validate --vault "/absolute/path/to/confirmed/vault"
```

Report the vault path, project path, setup status, resolver guidance, and any
manual next steps returned by the helper.

## 4. Optional Integrations

Ask for separate approval before either optional integration. First show the
helper's planned or current state; only then run its `apply` form if approved.

For Codex hooks:

```bash
CLAUDE_PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT:?Claude must provide CLAUDE_PLUGIN_ROOT for this installed command}"
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/codex-hooks.mjs" plan --mode "repo-local" --repo-root "/absolute/path/to/confirmed/project" --vault "/absolute/path/to/confirmed/vault"
```

Show this plan, then use `AskUserQuestion` to obtain a separate explicit
approval for Codex hooks before running the following apply command. Do not run it merely
because the user selected optional integrations earlier.

```bash
CLAUDE_PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT:?Claude must provide CLAUDE_PLUGIN_ROOT for this installed command}"
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/codex-hooks.mjs" apply --mode "repo-local" --repo-root "/absolute/path/to/confirmed/project" --vault "/absolute/path/to/confirmed/vault"
```

After `apply` completes, validate it in a separate invocation:

```bash
CLAUDE_PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT:?Claude must provide CLAUDE_PLUGIN_ROOT for this installed command}"
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/codex-hooks.mjs" validate --mode "repo-local" --repo-root "/absolute/path/to/confirmed/project" --vault "/absolute/path/to/confirmed/vault"
```

For Obsidian Git:

```bash
CLAUDE_PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT:?Claude must provide CLAUDE_PLUGIN_ROOT for this installed command}"
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/obsidian-git-setup.mjs" check "/absolute/path/to/confirmed/vault"
```

Show this result, then use `AskUserQuestion` to obtain separate explicit
approval for Obsidian Git before running the following apply command:

```bash
CLAUDE_PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT:?Claude must provide CLAUDE_PLUGIN_ROOT for this installed command}"
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/obsidian-git-setup.mjs" apply "/absolute/path/to/confirmed/vault" --preset "safe"
```

After `apply` completes, validate it in a separate invocation:

```bash
CLAUDE_PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT:?Claude must provide CLAUDE_PLUGIN_ROOT for this installed command}"
node "${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/obsidian-git-setup.mjs" validate "/absolute/path/to/confirmed/vault"
```

Only the packaged Codex-hooks and Obsidian-Git helpers may make their respective
changes. Describe any remaining action returned by those helpers; do not
replace a helper with direct commands.
