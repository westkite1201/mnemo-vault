# Mnemo Vault for Codex

This directory contains the Codex plugin surface for `mnemo-vault`. It is
isolated under `plugins/mnemo-vault/` so the existing Claude Code plugin
surface at the repository root stays intact.

## Install

Codex should use the repository marketplace file:

```text
.agents/plugins/marketplace.json
```

That marketplace resolves this plugin path inside the repository:

```text
./plugins/mnemo-vault
```

Do not point Codex at `.claude-plugin/marketplace.json`. That file remains for
Claude Code compatibility only.

### Plugin Management Flow

Add the marketplace from GitHub first:

```bash
codex plugin marketplace add westkite1201/mnemo-vault
```

Then open Codex, run `/plugins`, and install `mnemo-vault` from that
marketplace entry.

The documented Codex-native path for this repository is the `.agents` marketplace
entry, not the legacy Claude marketplace entry.

### Local Development Path

For local development, add the checked-out repository itself as the marketplace
source:

```bash
codex plugin marketplace add /path/to/mnemo-vault
```

### Installed Helper Contract

Codex skills run plugin-local helpers from the installed plugin, never from the
caller's current working directory. Each skill derives the absolute plugin root
from its own installed `SKILL.md` locator, assigns
`MNEMO_VAULT_PLUGIN_ROOT` immediately before the helper command in the same
shell, and invokes only that root's `scripts/*.mjs` file:

```bash
MNEMO_VAULT_PLUGIN_ROOT="<absolute plugin root derived from this SKILL.md locator>"
node "$MNEMO_VAULT_PLUGIN_ROOT/scripts/vault-ops.mjs" vault health-check
```

Do not use cwd-relative `scripts/...` paths for installed helpers. The Claude
`/mnemo-vault:setup` command follows the same installed-runtime boundary: every
Bash invocation derives `CLAUDE_PLUGIN_ROOT` locally and calls the direct,
self-contained
`"${CLAUDE_PLUGIN_ROOT}/plugins/mnemo-vault/scripts/<helper>.mjs"` path. It
does not depend on a variable assigned by an earlier Bash invocation.

## Start

Ask Codex:

```text
Set up an Obsidian vault for this project.
```

Common follow-up prompts:

```text
What did we decide last time about the deployment notes?
Save this architecture decision now.
Save this session to the Obsidian vault.
Save a PR checkpoint before creating the pull request.
Refresh the codebase deep research.
Show me the vault health check.
Add a note to the vault for today's API decisions.
Restore my past Codex sessions to the vault.
$mnemo-vault-vault-manager Show me the vault health check.
$mnemo-vault-codebase-research
$mnemo-vault-decision-capture
$mnemo-vault-pr-checkpoint
$mnemo-vault-restore-history
```

The setup skill performs:

1. Obsidian desktop preflight
2. project interview
3. vault structure proposal
4. dry-run summary
5. setup-state bootstrap and managed artifact writes under `Projects/<project>/`
6. optional Obsidian Git choice
7. validation
8. official Codex hooks setup
9. optional Codex session history restore

## Included Surfaces

- `skills/`: setup, recall, codebase research, decision capture, session-save,
  PR checkpoint, vault-manager, and restore-history skills for Codex.
- `restore-history`: scans `~/.codex/sessions/` (or `$CODEX_HOME/sessions/`)
  for past Codex rollout JSONL files, parses user messages and tool usage,
  and writes structured Markdown session notes to the vault.
- `decision-capture`: saves high-signal architecture, product, API, security,
  data model, deployment, or workflow decisions immediately under
  `작업기록/의사결정/`.
- `pr-checkpoint`: saves a required PR/ship boundary note before creating a
  pull request, merge, or deploy, including branch metadata and test/check
  summaries.
- `codebase-research`: refreshes a durable architecture/navigation guide plus
  `.mnemo-vault/codebase-research.json`, keyed by `lastScannedCommit`.
- `vault-manager`: supports list, add, organize-plan/apply, and health-check
  flows for an attached vault.
- `scripts/`: plugin-local helpers for setup, vault operations, Codex history
  restore, Obsidian app preflight, Obsidian Git setup, and official Codex hooks
  planning.
- `templates/`: reserved for vault and onboarding templates.
- root `hooks/`: Claude Code plugin lifecycle hooks for `SessionStart` and
  `Stop`, dispatching into the shared mnemo-vault Node runner.
- `plugins/mnemo-vault/hooks/`: shared Node hook runner used by both Claude Code
  and Codex.
- `hooks-preview/`: legacy Stop-hook preview template kept for compatibility.
- `config-snippets/`: hook and feature-flag configuration snippets with
  install-time path placeholders.
- `tests/`: plugin-local fixture tests for setup, vault ops, Obsidian Git, and
  Claude/Codex hooks behavior.

## Claude Code Hooks

Claude Code reads plugin lifecycle hooks from the repository-root `hooks/`
directory when the `mnemo-vault` plugin is enabled. The plugin ships a
cross-platform `run-hook.cmd` wrapper plus `session-start` and `stop` scripts.

- `SessionStart` runs on `startup|clear|compact` and injects compact project
  memory from the resolved Obsidian project.
- `Stop` reminds Claude Code to save the session with mnemo-vault when useful.

Both hooks use the same resolver as Codex hooks, so they honor
`OBSIDIAN_VAULT`, approved repo-local Codex pointers, approved user-global
Codex pointers, and `~/.mnemo-vault/config.json`.

## Official Codex Hooks

Codex does not read Claude Code plugin hook files. Its hooks are installed
separately into `.codex/` only after explicit approval. The setup flow can
install official Codex hooks after vault validation.

Recommended project-local plan:

```bash
node "/absolute/path/to/installed/mnemo-vault/scripts/codex-hooks.mjs" plan --mode repo-local --repo-root /path/to/project --vault /path/to/obsidian-vault/Projects/project-name
```

Apply after explicit approval:

```bash
node "/absolute/path/to/installed/mnemo-vault/scripts/codex-hooks.mjs" apply --mode repo-local --repo-root /path/to/project --vault /path/to/obsidian-vault/Projects/project-name
```

The setup skill treats the selected path as the Obsidian vault root and stores
project memory under `Projects/<project>/`. Users do not need to set
`OBSIDIAN_VAULT` before installing repo-local hooks.

For Conductor users with many workspaces, install user-global auto-project
hooks once per computer:

```bash
node "/absolute/path/to/installed/mnemo-vault/scripts/codex-hooks.mjs" apply --mode user-global --vault /path/to/obsidian-vault --auto-projects
```

With `--auto-projects`, the global hook runner infers the current Git
remote/repo name and loads `/path/to/obsidian-vault/Projects/<repo-name>/`.
If that project folder does not exist yet, the approved global hook creates a
minimal project folder, work-log folders, setup-state, and a shallow codebase
overview automatically. The overview is saved as `프로젝트 개요.md` for humans
and `.mnemo-vault/codebase-overview.json` as a machine-readable fingerprint. It
does not inject the vault root's direct setup-state into unrelated repos.

Save-oriented flows (`decision`, `session-save`, `pr-checkpoint`, and
`codebase-research`) also self-heal this mapping when a trusted vault root is
already known: if `Projects/<repo-name>/` has no setup-state yet, they create
the minimal project folder and save into it instead of failing on unrelated
existing projects.

Install modes:

- `repo-local` (recommended): installs under `<repo>/.codex/` and stores the
  approved vault pointer in `<repo>/.codex/mnemo-vault.local.json`.
- `user-global`: installs under `~/.codex/` for advanced users who explicitly
  want the hook dispatcher available outside one project. Add
  `--auto-projects` to make one computer-level hook installation resolve each
  Conductor workspace to `Projects/<repo-name>`, creating the project folder
  on first use when needed.

`repo-local` accepts any directory inside the Git worktree and normalizes it to
the Git root before writing `<repo>/.codex/`. It also creates or updates
`<repo>/.codex/.gitignore` so the personal vault pointer is not committed.

The installer keeps responsibilities separate: `config.toml` enables
`[features].codex_hooks = true`, while `hooks.json` stores the `SessionStart`
and `Stop` command hooks. `SessionStart` injects compact project/vault context,
the shallow codebase overview summary when available, and a `vault_warning` when
the resolved vault appears to differ from the Obsidian app's open vault. `Stop`
reminds Codex to save important session decisions. Existing hooks are preserved,
invalid config files fail safely, duplicate commands are avoided, and the output
includes rollback plus skip guidance.

For first-time setup, repo-local hooks can finish the beginner path when vault
files are already created but Codex has no resolver yet. In that case the
project-local pointer becomes the resolver, so users do not need to understand
`OBSIDIAN_VAULT` or global config pointers.

Last step: allow Codex to use this project's local `.codex/` settings when it
asks. This connects the current project to the approved Obsidian vault, and the
personal vault path stays protected from Git commits.

If automatic memory does not appear in a new Codex session:

1. Confirm that Codex was allowed to use this project's `.codex/` settings.
2. Start a new Codex session from the project directory.
3. Ask `Show me the vault health check.`

To remove repo-local hooks, delete `<repo>/.codex/hooks/mnemo-vault/`, remove
the mnemo-vault `SessionStart` and `Stop` entries from
`<repo>/.codex/hooks.json`, and delete
`<repo>/.codex/mnemo-vault.local.json`. Remove `codex_hooks = true` from
`<repo>/.codex/config.toml` only if no other hook setup uses it.

## Safety Boundaries

### Runtime Persistence Safety

Bundled redaction policy loading is fail-closed: if the packaged policy is
missing, unreadable, malformed, or contains an invalid regular expression, the
history-related write stops before it creates a catalog or restored session
note. History cataloging and Codex session restore require the requested path
to resolve to a managed vault with a complete setup-state; they do not fall
back to writing into an arbitrary requested directory.

When recall expands a catalog entry, it reads only a safe regular Markdown file
inside the resolved vault. Traversal paths, non-Markdown paths, and symlinks are
rejected for document expansion; the command can still return that entry's
catalog-only metadata.

Separate approval is required before:

- package-manager installs for Obsidian desktop
- shell profile mutation for `OBSIDIAN_VAULT`
- creation of `~/.mnemo-vault/config.json`
- third-party Obsidian Git downloads
- community plugin enablement
- auto-sync or team-sync behavior
- git remote changes or push operations
- file overwrites, moves, deletes, or reconcile actions
- official Codex hooks installation or `.codex/*` edits

Follow-up skills resolve the vault through explicit `OBSIDIAN_VAULT` first,
then approved Codex hook pointers (`<repo>/.codex/mnemo-vault.local.json`
and `~/.codex/mnemo-vault.local.json`), then the optional approved pointer
at `~/.mnemo-vault/config.json`. When only the approved global pointer exists,
mnemo-vault infers the current project from the Git remote/repo name and looks
for `Projects/<repo-name>/`. With an approved user-global `--auto-projects`
hook pointer, that project folder and its initial shallow codebase overview are
created on first use when missing, which keeps new Conductor workspaces from
needing a full setup repeat. Save-oriented flows can also create the minimal
project setup-state when the trusted vault root is known but the current repo
folder is missing. Subsequent `SessionStart` hooks read the
machine-readable overview and inject only the short summary, common commands,
and entrypoints so sessions start with useful context without a full repository
crawl.
