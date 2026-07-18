# Contributing to Mnemo-vault

Thanks for your interest in mnemo-vault. This is a fork of [`hongdangmoo49/oh-my-obsidian`](https://github.com/hongdangmoo49/oh-my-obsidian) maintained by [@westkite1201](https://github.com/westkite1201) — primarily as a personal/learning project, but contributions are welcome.

## Support Policy

**Best-effort, no SLA.** Mnemo-vault is currently a single-maintainer side project.
- Issues are triaged when time permits — no guaranteed response time.
- Critical security issues (real secret exposure) get priority.
- Feature requests are queued behind shipped items in [`MOD-NOTES.md`](MOD-NOTES.md) v0.5+ list.

If you need predictable support, fork and self-maintain.

## Before You Open an Issue

1. **Search existing issues first** — duplicates get closed.
2. **Check [`MOD-NOTES.md`](MOD-NOTES.md)** — known limitations / roadmap items are documented there.
3. **Check the relevant doc**:
   - Privacy / secret leakage → [`config/PRIVACY.md`](config/PRIVACY.md)
   - Setup / install issues → [`README.md`](README.md) Quick Start + Prerequisites
   - Recall quality → [`qa/recall-eval/README.md`](qa/recall-eval/README.md)

## How to File a Good Bug Report

Use the [Bug Report template](.github/ISSUE_TEMPLATE/bug_report.md). Critical fields:

- **Mnemo-vault version** (from `.claude-plugin/plugin.json`)
- **Platform** (macOS / Linux / Windows / WSL + version)
- **Reproduction** — what command, what input, what happened, what expected
- **Logs** — Claude Code output if relevant. **REDACT SECRETS BEFORE PASTING.**

## Pull Request Guidelines

### Scope
- One logical change per PR. Don't bundle unrelated fixes.
- If you touch architectural design, update [`MOD-NOTES.md`](MOD-NOTES.md) under the appropriate version section.

### Style
- All user-facing text in Korean (the user base is primarily Korean). English supplements OK.
- Code identifiers / file paths / shell commands stay in English.
- Match existing file style — don't introduce new conventions.

### Testing
- For Node.js scripts: `node --check <file>.mjs` minimum. Runtime-persistence
  changes must run the complete plugin suite from a clean Node process and the
  affected syntax checks:

  ```bash
  NODE_DISABLE_COMPILE_CACHE=1 node --test --test-reporter=dot plugins/mnemo-vault/tests/*.test.mjs
  node --check plugins/mnemo-vault/scripts/redaction.mjs
  node --check plugins/mnemo-vault/scripts/history-vault-guard.mjs
  node --check plugins/mnemo-vault/scripts/vault-ops.mjs
  node --check plugins/mnemo-vault/scripts/transcript-preextract.mjs
  node --check plugins/mnemo-vault/scripts/codex-history.mjs
  git diff --check
  ```

  A history-changing contribution must cover the managed-vault, redaction, and
  path-containment contracts. In particular, it must not restore or catalog
  data outside a complete managed vault, persist data when bundled redaction
  cannot load, or expand catalog documents through traversal or symlink paths.
- For commands / skills: load with `claude --plugin-dir .` and verify the slash command appears + executes without crashing.
- For redaction rules: add a sample to `config/redaction-rules.json` test cases and verify match.

### PR Workflow
- Branch off `master` with prefix `westkite1201/<topic>` (or your own GitHub user prefix if external contributor).
- Run `/pr-prep` skill if you have it — generates PR record + cross-checks.
- PR title in Korean preferred but English OK. Body should explain **why** not just **what**.

## Privacy / Secret Hygiene (CRITICAL)

Mnemo-vault auto-captures `git diff` in `session-save`. This means **your contribution PRs may inadvertently expose secrets if you developed against a real vault**.

Before opening a PR:
1. `grep -rIn -E '(sk-[a-zA-Z0-9]{20,}|AKIA[0-9A-Z]{16}|password\s*=)' .`
2. Check `_archive/` and `qa/` for stray test data with real-looking credentials.
3. If you committed sensitive data, **stop**, rewrite history (`git filter-repo`), and rotate the leaked credential.

## Areas Where Help Is Most Wanted

| Area | Why | Difficulty |
|------|-----|----------|
| Windows / Linux platform validation | Mac-only testing leaves gaps | Medium |
| Redaction rule additions for new secret formats | Keeps default protection current | Easy |
| Recall eval gold queries for non-Korean projects | Bias toward Korean users | Easy-Medium |
| Codex hooks compatibility testing | Less coverage than Claude side | Medium |
| Logo / branding assets | Currently borrows Obsidian logo | Design-only |

## License

By contributing, you agree your contributions are licensed under the project's MIT License. See [`LICENSE`](LICENSE).

The MIT license preserves dual copyright (current maintainer + original `hongdangmoo49` author). Your contributions add to this collective copyright but do not establish a separate license.

## Communication

- **GitHub Issues** — bugs, feature requests
- **GitHub Discussions** — architecture / design questions (if enabled)
- **Direct email to the maintainer** — security issues only (so they can be triaged before public disclosure)

---

Thanks for reading. The bar for contributions is "doesn't make the project worse" — small improvements are very welcome.
