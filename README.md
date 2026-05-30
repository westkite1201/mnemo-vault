<p align="center">
  <br/>
  ◯ ─────────── ◯
  <br/><br/>
  <img src="https://upload.wikimedia.org/wikipedia/commons/1/10/2023_Obsidian_logo.svg" width="120" alt="Obsidian">
  <br/><br/>
  <strong>M N E M O - V A U L T</strong>
  <br/><br/>
  ◯ ─────────── ◯
  <br/>
</p>

<p align="center">
  <strong>Stop forgetting. Start remembering.</strong>
  <br/>
  <sub>Give your AI coding agents a permanent, evolving second brain — with <em>measurable recall</em> and <em>privacy-first</em> design.</sub>
</p>

<p align="center">
  <a href="README.md">English</a> | <a href="README.ko.md">한국어</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="License"></a>
  <img src="https://img.shields.io/badge/Claude_Code-Plugin-purple" alt="Claude Code">
  <img src="https://img.shields.io/badge/Codex-Plugin-blue" alt="Codex">
  <img src="https://img.shields.io/badge/version-v0.4-orange" alt="v0.4">
</p>

<p align="center">
  <a href="#-quick-start">Quick Start</a> ·
  <a href="USAGE.md">Usage</a> ·
  <a href="#-why-mnemo-vault">Why</a> ·
  <a href="#%EF%B8%8F-how-it-works">How It Works</a> ·
  <a href="#-commands">Commands</a> ·
  <a href="#%EF%B8%8F-privacy--secret-redaction-v04">Privacy</a> ·
  <a href="#-recall-evaluation-v03">Evaluation</a>
</p>

> **🧠 Mnemo-vault — v0.4.2**
> A rebranded fork of [`hongdangmoo49/oh-my-obsidian`](https://github.com/hongdangmoo49/oh-my-obsidian)
> with setup-friction removal (v0.2), ranked recall + eval harness (v0.3),
> and redaction + hygiene (v0.4). Full changelog in [`MOD-NOTES.md`](MOD-NOTES.md).

> ## ⚠️ Before You Install — Read This
>
> **Privacy / Secret Leakage Risk**
> `session-save` auto-captures `git diff` and tool output. These can contain API keys, DB passwords, and PII. Mnemo-vault ships 24 bundled redaction rules and records redaction metadata, but **review [`config/PRIVACY.md`](config/PRIVACY.md) before first use**. Never commit your vault publicly without auditing it once.
>
> **Offline by Default**
> `grep`, `catalog`, and `ranked` recall/eval modes run locally with Node.js and Git. No Anthropic API key is required for the shipped helper path.
>
> **Platform Support**
> Tested mainly on **macOS** (Apple Silicon + Intel). Windows / Linux paths exist but are **experimental** — file an issue if you hit platform-specific breakage.

**Mnemo-vault transforms Claude Code / Codex into agents with infinite memory.**

AI coding agents are brilliant but amnesiac. Mnemo-vault bridges this gap by integrating an Obsidian vault directly into your workflow.
**Auto-analysis setup → project folder inside one Obsidian vault → evidence-backed session records → ranked recall** — a full memory lifecycle, with automatic secret redaction so credentials never leak into your vault.

> **About the name**: *Mnemo* (Greek Μνήμη — the goddess of memory) + *Vault* (a secure store).
> "The vault of memory" — symbolizing the AI agent's permanent recall.

---

## 🧐 Why Mnemo-vault?

Most AI coding agents start every session with a blank slate.

| Problem | What Happens | v0.4 Fix |
| :--- | :--- | :--- |
| **Amnesia** | The AI forgets *why* a decision was made last week | `session-save` captures git diff + **alternatives considered + failed attempts + unresolved risks** |
| **Lost Context** | You paste the same context over and over | `recall` uses 3-stage hybrid search (grep + catalog + local weighted ranking) — no embeddings needed |
| **Unmeasured Recall** | "Vibes-based" evaluation only | `eval` measures **precision@5 / recall@5 / MRR** with 30 gold queries |
| **Secret Leakage** | Auto-saving git diff = API keys land in your vault | **24 bundled regex rules** auto-mask high-confidence secrets and record redaction metadata |
| **Memory Noise** | Duplicates / broken links / stale notes pile up over time | `hygiene` cleans duplicates / broken wikilinks / stale notes (archive only, never delete) |
| **Setup Friction** | Hard to bootstrap a clean folder structure | **Auto-analysis** (3-way project type) + 1 confirmation, no 6-round interview |

---

## ⚡ Quick Start

For the short practical setup and daily-use flow, see [`USAGE.md`](USAGE.md).

### Claude Code

```bash
# 1. Add the marketplace
/plugin marketplace add https://github.com/westkite1201/mnemo-vault

# 2. Install
/plugin install mnemo-vault@mv
```

Or run from a local checkout:

```bash
claude --plugin-dir /path/to/mnemo-vault
```

**Initialize** — run the auto-analysis setup wizard:

```
> /mnemo-vault:setup
```

### Codex

```bash
codex plugin marketplace add westkite1201/mnemo-vault
```

Inside Codex, open `/plugins`, install `mnemo-vault`, then ask:

```text
Set up an Obsidian vault for this project.
```

After setup, use natural-language prompts or explicit skill invocation:

```text
What did we decide last time about the vault layout?
Save this session to the Obsidian vault.
$mnemo-vault-recall Find our prior vault-layout decision.
```

<details>
<summary><strong>What happens during setup (v0.2 auto-analysis)?</strong></summary>

1. Detect / guide install of the Obsidian desktop app (preflight)
2. **Phase 1 — Auto-analysis** (3-way `project_type`)
   - Detect `package.json` / `pyproject.toml` / `go.mod` / etc. → `code` (full analysis)
   - README + dirs + git history with no code signals → `content` (notes/learning repo)
   - None of the above → `new` (1 fallback question)
3. **Phase 2** — `vault-architect` agent proposes a folder tree from the analysis
4. **One user confirmation** → create/update `Projects/<project>/` inside the selected vault
5. (Optional) Obsidian Git mode (`safe` / `manual` / `team-sync`) — separate approval
6. (Optional) `/mnemo-vault:restore-history` to import past Claude/Codex sessions

The original v0.1 6-round interview is deprecated but preserved as an edge-case fallback.

</details>

---

## ⚙️ How It Works

```text
    [ Claude Code / Codex ] <---> [ mnemo-vault ] <---> [ Obsidian Vault ]
              |                        |                       |
              |                        ↓                       |
              |           [ Skills · Agents · Hooks ]          |
              +-----------( Git Sync )-------------------------+
```

| Phase | Action | Command |
| :--- | :--- | :--- |
| **Initialize** | Auto-analyze project identity → tailored project folder inside one vault | `setup` (auto-analysis + vault-architect) |
| **Research** | Create/refresh a durable codebase architecture and navigation guide | `codebase-research` |
| **Work** | Recall past decisions / failures / risks via ranked local search | `recall` (3-stage hybrid) |
| **Decide** | Capture durable decisions immediately while rationale is fresh | `decision` / decision-capture skill |
| **Document** | On session end, capture git diff + decisions + failures + risks | `session-save` (evidence-backed + auto-redaction) |
| **Checkpoint** | Before PR/ship/merge/deploy, capture branch metadata + tests + risks | `pr-checkpoint` |
| **Verify** | Quantify recall quality and memory-system health | `eval`, `health` |
| **Maintain** | Auto-clean duplicates / broken links / stale notes | `hygiene` |
| **Evolve** | Reorganize folder structure as the project grows | `refactor` |

---

## 💻 Commands

13 commands cover the full memory lifecycle.

| Command | Role | Description |
| :--- | :--- | :--- |
| `/mnemo-vault:setup` | **Bootstrap** | Auto-analysis + vault-architect to build a tailored vault |
| `/mnemo-vault:codebase-research` | **Research** | Create or refresh `codebase-deep-research.md` plus a machine-readable index |
| `/mnemo-vault:decision` | **Decide** | Save an important architecture/product/API/security decision immediately |
| `/mnemo-vault:session-save` | **Record** | Capture git diff + decisions + failures + risks + auto-redaction |
| `/mnemo-vault:pr-checkpoint` | **Checkpoint** | Required PR/ship boundary note with branch metadata, checks, risks, and redaction |
| `/mnemo-vault:recall <query>` | **Retrieve** | 3-stage hybrid (grep + catalog + local ranking) |
| `/mnemo-vault:eval` | **Evaluate (v0.3)** | precision/recall/MRR with 30 gold queries |
| `/mnemo-vault:health` | **Diagnose (v0.3)** | 9-point health check + safe auto-fix |
| `/mnemo-vault:hygiene` | **Clean (v0.4)** | duplicates / broken links / stale notes (archive only, no deletes) |
| `/mnemo-vault:refactor` | **Evolve** | Vault audit + safe folder migration |
| `/mnemo-vault:restore-history` | **Import** | Replay past sessions from `~/.claude/history.jsonl` / `~/.codex/sessions/` |
| `/mnemo-vault:enable-auto-save` | **Hooks** | Verify Claude Code plugin hooks and point Codex users to approved `.codex/` hook setup |
| `/mnemo-vault:vault` | **Manage** | Vault list / add / organize |

In Codex, use natural-language prompts or `$mnemo-vault-<skill>` to invoke skills directly.

---

## 🤖 The Agents

| Agent | Role | Core Question |
| :--- | :--- | :--- |
| **Vault Architect** | Folder-structure design (structured JSON I/O, 230-line manual) | *"What's the optimal vault tree for this analysis?"* |
| **Vault Auditor** | Vault diagnostics | *"Where are the bottlenecks and overgrown folders?"* |
| **Migration Verifier** | Safe folder-move verification | *"Will this move cause data loss or nested overlaps?"* |
| **Transcript Summarizer** | Session transcript → structured summary (used by restore-history) | *"What's worth preserving from this conversation?"* |
| ~~Socratic Interviewer~~ | (Deprecated since v0.2; preserved as edge-case fallback) | — |

---

## 🛡️ Privacy & Secret Redaction (v0.4)

`session-save` auto-captures git diffs and tool outputs — which **frequently contain API keys, DB passwords, and PII.**
Once committed to a vault that gets pushed, those secrets are exposed permanently.

**Shipped defense**:

```
[1] config/redaction-rules.json — 24 regex rules with auto-masking
    └─ auto_apply: true   → replaced before the note is written
    └─ auto_apply: false  → counted as redaction_skipped and left visible for audit

[2] session-save Step 2.5 — helper-enforced redacted_count / redacted_categories / redaction_skipped metadata

[3] _private/ folder isolation — documented manual pattern; automatic routing is a v0.5 candidate
```

See [`config/PRIVACY.md`](config/PRIVACY.md) for incident-response procedures (recovering from a leaked secret),
false-positive handling, and corporate-domain whitelist patterns.

---

## 📊 Recall Evaluation (v0.3)

Move beyond "feels good" to **measurable** recall quality:

```bash
node qa/recall-eval/eval.mjs --vault "$OBSIDIAN_VAULT" --mode ranked
```

- **30 gold queries** ([`qa/recall-eval/gold-queries.json`](qa/recall-eval/gold-queries.json))
  — balanced across 30 categories: exact-match-decision, troubleshooting-recall, time-bounded, vague-question, negative-case, etc.
- **Three modes**: `grep` (baseline) / `catalog` (metadata) / `ranked` (local weighted ranking)
- **Metrics**: precision@5, recall@5, MRR, pass_rate, per-category breakdown
- Empty-vault baseline: 13.3% (only the 4 negative cases pass). Real-vault target: ranked 60–80%.

Use this data to make **future decisions (e.g. introducing embeddings) data-driven**, not vibes-driven.

---

## 🔧 Prerequisites

- **Node.js 18+** (zero external dependencies — built-in modules only)
- **Git** (for repo-local Codex hooks + optional vault sync)
- **Obsidian Desktop App** (auto-detected/installed during preflight)
- A project-specific **Obsidian Vault path** (set `OBSIDIAN_VAULT` or let `setup` create one)

---

## 📂 Plugin Structure

```
mnemo-vault/
├── .claude-plugin/plugin.json       # Claude plugin manifest
├── .agents/plugins/marketplace.json # Codex marketplace
├── commands/                         # 13 slash commands
├── agents/                           # 5 sub-agents
├── skills/                           # 4 auto-active skills
├── hooks/                            # Claude Code SessionStart/Stop hooks
├── config/                           # 🆕 v0.4
│   ├── redaction-rules.json          # 24 secret patterns
│   └── PRIVACY.md                    # redaction + incident-response guide
├── qa/                               # 🆕 v0.3
│   └── recall-eval/                  # 30 gold queries + eval engine
├── plugins/mnemo-vault/              # Codex plugin surface
│   └── scripts/                      # Node.js backend (5.6K LOC)
├── scripts/                          # Install scripts (Mac/Linux/Windows)
├── docker-compose.yml                # Dev container (Rocky 9.3 + Node 24)
├── docs/                             # Implementation plans
├── MOD-NOTES.md                      # ⭐ v0.2–0.4 mod changelog
├── WORKFLOW.md                       # 4 workflow scenarios
└── USAGE_SCENARIOS.md                # Usage scenarios
```

---

## 👥 Team Onboarding

```bash
git clone <vault-repo>
cd <vault>/scripts/team-setup
./install.sh        # Mac/Linux
.\install.ps1       # Windows
```

`setup` auto-generates these cross-platform scripts so teammates onboard in seconds.

---

## 🔐 Permission Boundaries

The following **always require explicit approval** (both Claude Code and Codex):

- Package-manager installs, shell-profile mutation
- Third-party Obsidian Git downloads / community plugin enablement
- Auto-sync / team-sync, git remote changes, push operations
- Vault file overwrite / move / delete / reconcile

Codex-only:
- Codex config-pointer creation, official hooks installation, `.codex/*` edits

---

## 🗺️ Mod Roadmap

| Version | Highlights | Status |
|---------|-----------|--------|
| v0.1 (upstream oh-my-obsidian) | Base setup / recall / session-save / refactor / vault | baseline |
| **v0.2** | Auto-analysis setup + evidence-backed session-save | ✅ |
| **v0.3** | Ranked recall + eval harness + health diagnostics | ✅ |
| **v0.4** | Hygiene + redaction + PRIVACY guide + **mnemo-vault rebrand** | ✅ (current) |
| v0.5+ | Embedding option, time-series trends, cross-project search UX | exploring |

See [`MOD-NOTES.md`](MOD-NOTES.md) for full details.

---

## 📜 PR 기록

| 날짜 | PR | 요약 |
|------|-----|------|
| 2026-05-30 | [v0.4.2 plugin cache refresh](docs/pr/2026-05-30-v0.4.2-plugin-cache-refresh.md) | Claude Code가 lifecycle hook 수정본을 새 cache로 받도록 plugin/marketplace 버전 bump |
| 2026-04-28 | [v0.4.1 ship-readiness 패치](docs/pr/2026-04-28-v0.4.1-hardening.md) | README 경고 배너, setup Privacy 동의 단계, offline ranked recall 안내, CONTRIBUTING + Issue 템플릿 |
| 2026-04-28 | [백업 파일 정리 + vault-manager skill rename](docs/pr/2026-04-28-cleanup-backups.md) | `.original.md` 백업본 `_archive/`로 이동, `obsidian-vault-manager` → `vault-manager` rename |
| 2026-04-28 | [LICENSE 파일 추가 (MIT + dual copyright)](docs/pr/2026-04-28-license-setup.md) | MIT 본문 + 현재 저자(SeoyeonKim) + 원본 저자(hongdangmoo49) dual copyright |
| 2026-04-28 | [Mnemo-vault 리브랜드 + v0.4 마개조 초도 커밋](docs/pr/2026-04-28-mnemo-vault-rebrand.md) | `oh-my-obsidian` → `mnemo-vault` 전면 리브랜드 + v0.2~v0.4 마개조 결과물 첫 push |

---

<p align="center">
  <em>"A measurable, secure second brain for your AI."</em>
  <br/><br/>
  <strong>Mnemo-vault</strong> · v0.4
  <br/><br/>
  <code>MIT License</code>
</p>
