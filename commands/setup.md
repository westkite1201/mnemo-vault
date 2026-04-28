---
description: "Interactive setup wizard for Obsidian vault integration"
argument-hint: "[vault-path]"
allowed-tools: Bash, Read, Write, Edit, Glob, AskUserQuestion, Agent
---

## Context
- Current directory: !`node -e "console.log(process.cwd())"`
- Obsidian app preflight: !`obsidian-app-preflight check`
- OBSIDIAN_VAULT env: !`node -e "console.log(process.env.OBSIDIAN_VAULT||'not set')"`
- Plugin root: `${CLAUDE_PLUGIN_ROOT}`

## Your Task

You are the mnemo-vault setup wizard **orchestrator**.

Before the vault interview, run the Phase 0 Obsidian app preflight flow from the context below.
After Phase 0 is complete or explicitly skipped, do NOT generate interview questions yourself — delegate each interview question to a `socratic-interviewer` subagent and present results to the user via AskUserQuestion.

---

## Phase 0: Obsidian App Preflight (required before vault interview)

This project is a Claude Code plugin. The user is assumed to have installed or loaded the plugin already.
Before asking Q1-Q6, verify that the desktop Obsidian app can be used for the vault that this setup will generate.

Use the `Obsidian app preflight` JSON from Context.

### Supported targets

Use one stable preflight interface across operating systems. The current implementation supports:

- macOS native: Homebrew cask install
- Windows native: PowerShell helper + winget install
- WSL: Windows host check/install through `powershell.exe`
- Linux native: Debian/Ubuntu `.deb`, AppImage, Snap/Flatpak fallback
- Docker/container: check only; do not install desktop apps in the container

Expected preflight interface:

```json
{
  "schema": "mnemo-vault/obsidian-app-preflight/v1",
  "platform": "macos",
  "context": "native",
  "obsidian": {
    "installed": true,
    "path": "/Applications/Obsidian.app",
    "version": "..."
  },
  "git": {
    "status": "usable",
    "availableOnPath": true,
    "path": "/opt/homebrew/bin/git",
    "version": "2.41.0",
    "systemGitUsable": true,
    "systemGitPath": "/usr/bin/git",
    "systemGitVersion": "2.39.3",
    "developerToolsPath": "/Library/Developer/CommandLineTools",
    "issue": "",
    "fixCommand": ""
  },
  "packageManagers": {
    "homebrew": {
      "available": true
    }
  },
  "recommendation": {
    "canAutoInstall": true,
    "installMethod": "homebrew-cask",
    "installCommand": "brew install --cask obsidian",
    "manualUrl": "https://obsidian.md/download"
  }
}
```

### Decision flow

1. If `obsidian.installed` is `true`, say Obsidian is detected and continue to Phase 1.
2. If Obsidian is missing and `recommendation.canAutoInstall` is `true`:
   - Explain that Obsidian is the desktop app that will open the generated vault.
   - Show `recommendation.installMethod` and `recommendation.installCommand`.
   - Ask the user whether to run the recommended install.
   - Only if the user approves, run:
     ```bash
     obsidian-app-preflight install
     ```
   - If the user declines, allow "install later" and continue only after explicit confirmation.
3. If `platform` is `windows` and the setup is running under native PowerShell, use:
   ```powershell
   obsidian-app-preflight install
   ```
4. If Obsidian is missing and `recommendation.canAutoInstall` is `false`:
   - Tell the user to install from `recommendation.manualUrl`.
   - Ask whether to continue setup and install Obsidian later.
5. If `context` is `container`:
   - Do not install Obsidian in the container.
   - Tell the user to install Obsidian on the desktop host and continue only after explicit skip/confirmation.
6. If `git.status` is present and not `"usable"`:
   - Do not promise automatic git initialization or `team-sync`.
   - Explain `git.issue` and show `git.fixCommand` when present.
   - Ask the user whether to fix the git issue first and rerun `obsidian-app-preflight check`, or continue setup without automatic git initialization and `team-sync`.

Do not create a vault until Obsidian app preflight is completed or explicitly skipped.

---

## Phase 0.5: Privacy Disclosure (v0.4.1 NEW — required on first setup)

Before any vault is created or any session is recorded, the user MUST acknowledge the privacy model. `session-save` will auto-capture `git diff` and tool output, which can leak secrets if not redacted.

### Procedure

1. Check whether the user has acknowledged before:
   ```bash
   ACK_FILE="${HOME}/.mnemo-vault/privacy-acknowledged.json"
   ```
   If `ACK_FILE` exists and is valid JSON with `"acknowledged": true`, skip this phase.

2. If not acknowledged, display the disclosure (one screen, key facts):
   ```
   🛡️ Mnemo-vault 프라이버시 안내

   1) session-save는 git diff와 도구 출력을 자동 캡처합니다.
      → API 키, DB 비밀번호, 개인정보가 들어갈 수 있습니다.

   2) Mnemo-vault는 24개 redaction 규칙으로 자동 마스킹합니다.
      → 그러나 100% 보장 아님. 사용자가 마지막 방어선입니다.

   3) Vault를 git push하기 전에 반드시 한 번 감사하세요.
      → 자세한 내용: config/PRIVACY.md
   ```

3. Use AskUserQuestion to get explicit acknowledgement:
   ```
   질문: "위 프라이버시 모델을 이해하고, vault 콘텐츠를 push하기 전에
          본인이 검토할 책임을 진다는 데 동의하십니까?"
   options: ["동의 — 계속 진행", "config/PRIVACY.md 먼저 읽기", "취소"]
   ```

4. If user picks "동의": write `ACK_FILE`:
   ```json
   {"acknowledged": true, "version": "v0.4.1", "timestamp": "<ISO-8601>"}
   ```

5. If user picks "PRIVACY.md 먼저 읽기": Read `${CLAUDE_PLUGIN_ROOT}/config/PRIVACY.md` and display, then re-ask the question.

6. If user picks "취소": stop setup. Do not create vault.

This file (`~/.mnemo-vault/privacy-acknowledged.json`) is per-user, written once. Subsequent setups skip Phase 0.5.

---

**CRITICAL UX RULES**:
- NEVER ask "press enter to skip/confirm" — empty messages cannot be sent in Claude Code.
- AskUserQuestion always provides an "Other" option automatically for free-text input.
- You are the ORCHESTRATOR. Phase 1 uses **automatic project analysis instead of an interview** — one confirmation question replaces 6 rounds.

---

## Phase 1: Auto-Analysis (NEW — replaces multi-round interview)

Instead of a Socratic interview, automatically extract project signals from the codebase. Show the result, ask the user to confirm in **one** AskUserQuestion call, then proceed. No round loop.

### Step 1.1: Detect Project Type

Three categories: **existing code project**, **content/notes repo**, **fresh empty directory**. Run these checks (each independently). zsh users: glob failures must be silenced — use the patterns below verbatim.

```bash
# (a) Code signal: standard config files
HAS_CODE=false
for f in package.json pyproject.toml go.mod Cargo.toml build.gradle pom.xml requirements.txt Gemfile composer.json; do
  if [ -f "$f" ]; then HAS_CODE=true; CODE_SIGNAL="$f"; break; fi
done
# .csproj fallback (zsh-safe — uses find, not glob)
if [ "$HAS_CODE" = "false" ]; then
  if find . -maxdepth 1 -name "*.csproj" -print -quit 2>/dev/null | grep -q .; then
    HAS_CODE=true; CODE_SIGNAL="csproj"
  fi
fi

# (b) Content signal: notes/docs repo (README + ≥1 subdir + git history)
HAS_CONTENT=false
if [ "$HAS_CODE" = "false" ]; then
  if [ -f README.md ] && [ -n "$(ls -d */ 2>/dev/null | head -1)" ] && [ -n "$(git log --oneline -1 2>/dev/null)" ]; then
    HAS_CONTENT=true
  fi
fi

# (c) Decide
if [ "$HAS_CODE" = "true" ]; then
  PROJECT_TYPE="code"
elif [ "$HAS_CONTENT" = "true" ]; then
  PROJECT_TYPE="content"
else
  PROJECT_TYPE="new"
fi
echo "PROJECT_TYPE=$PROJECT_TYPE"
```

Routing:
- `code` → proceed to Step 1.2 with full code analysis
- `content` → proceed to Step 1.2 but skip tech-stack detection (no config files); use README + directory structure as primary signals
- `new` → skip to **Step 1.5** (new project fallback)

### Step 1.2: Collect Signals (existing project)

Use available tools to gather these signals. Read whatever files exist; ignore the ones that don't.

**Tech stack signals** (read with the Read tool):
- `package.json` (dependencies + name)
- `pyproject.toml` / `requirements.txt`
- `go.mod`
- `Cargo.toml`
- `build.gradle` / `pom.xml`
- `Gemfile` / `composer.json` / `*.csproj`
- `README.md` (first 80 lines)
- `CLAUDE.md` or `AGENTS.md` (first 30 lines, if present)

**Domain signals** — top-level directory structure:
```bash
ls -d */ 2>/dev/null \
  | grep -v -E '^(node_modules|dist|build|\.git|\.next|target|venv|\.venv|coverage|\.cache|__pycache__|out|tmp)/$' \
  | head -20
```
If `src/` is the only meaningful match, also list one level inside it:
```bash
[ -d src ] && ls -d src/*/ 2>/dev/null | head -10
```

**Activity signals**:
```bash
# Recent commit titles
git log --format="%s" -50 2>/dev/null

# Contributors — filter out automation bots common in agent harnesses
git shortlog -sn --all 2>/dev/null \
  | grep -viE '(checkpointer|conductor|claude|cursor|copilot|dependabot|renovate|github-actions|bot$|\[bot\])' \
  | head -10
```

**Bot filter rationale**: Some harnesses (Conductor, Cursor, Claude Code) auto-commit checkpoints under bot names. Counting those as contributors inflates team size. The grep above strips the common ones; if a real human's name happens to match (rare), the user can correct in Step 1.4.

**Project name fallback**:
```bash
basename "$(pwd)"
```

### Step 1.3: Synthesize Analysis Result

Build the following JSON structure internally. This replaces `context_gathered` from the old interview.

```json
{
  "project_name": "<from package.json name → README h1 → directory basename>",
  "project_description": "<from package.json description → README first paragraph → '(none)'>",
  "tech_stack": ["<each language/framework detected, deduped>"],
  "detected_domains": ["<each meaningful top-level dir>"],
  "team_size_estimate": "1인" | "small (2-5)" | "medium (6+)",
  "recent_themes": ["<2-4 short themes inferred from commit titles>"],
  "is_new_project": false,
  "project_type": "code" | "content" | "new"
}
```

The `project_type` field MUST be populated from Step 1.1's `PROJECT_TYPE` variable. This signals to vault-architect (Phase 2) which design path to use.

**Domain extraction rules**:
- Filter generic infra-only dirs: `src`, `lib`, `app`, `internal`, `tests`, `test`, `__tests__`, `docs`, `scripts`, `public`, `assets`, `node_modules`, `dist`, `build`
- If `src/` is the only signal, recurse into `src/*/`
- Merge synonyms: `auth` + `authentication` → `auth`; `api` + `apis` → `api`
- Cap at **5** domains. If more, keep the 5 with the largest file counts (`find <dir> -type f | wc -l`).
- If still 0 domains found: use generic fallback `["메인", "API", "데이터모델"]`

**Team size heuristic**:
- 1 unique contributor → `"1인"`
- 2-5 unique contributors → `"small (2-5)"`
- 6+ → `"medium (6+)"`
- 0 commits → `"1인"`

**Recent themes inference**:
- Group commit titles by common prefixes (`feat:`, `fix:`, `docs:`, etc.) and most common nouns
- Output 2-4 short Korean phrases (e.g., "인증 리팩토링", "API 스키마 개편", "테스트 보강")
- If commit history is empty, use `[]`

### Step 1.4: First Confirmation — Analysis Result

Present the analysis to the user via **a single** AskUserQuestion call:

```
프로젝트 자동 분석 결과:

  프로젝트: {project_name}
  설명: {project_description}
  기술 스택: {tech_stack.join(", ")}
  추출된 도메인: {detected_domains.join(", ")}
  팀 규모: {team_size_estimate}
  최근 작업 주제: {recent_themes.join(", ")}

이 분석이 정확한가요?
```

AskUserQuestion config:
- header: "분석 확인"
- multiSelect: false
- options:
  - `"네, 정확해요"` — proceed to Phase 2 with the JSON unchanged
  - `"도메인 수정"` — ask the user via a follow-up AskUserQuestion (Other allows free-text comma-separated domain list); update `detected_domains`; re-confirm once
  - `"기타 필드 수정"` — ask which field (project_name / description / tech_stack); collect via AskUserQuestion Other field; update; re-confirm once

After **at most 2 modification rounds**, proceed to Phase 2 regardless to avoid loops.

### Step 1.5: New Project Fallback

If `IS_NEW_PROJECT=true`, the auto-analysis would be empty. Replace it with **one** focused AskUserQuestion (still no 6-round interview):

```
빈 디렉토리에서 시작하는 새 프로젝트네요. 어떤 종류의 프로젝트인가요?
```

AskUserQuestion config:
- header: "새 프로젝트"
- multiSelect: false
- options:
  - `"Web 서비스 (백엔드 + 프론트엔드)"`
  - `"API/백엔드 전용"`
  - `"라이브러리/CLI 도구"`
  - `"데이터/ML 파이프라인"`
  - (Other allows free-text — e.g., "블로그 + 결제 시스템")

Map the answer to a default `analysis_result`:

| Option | detected_domains | tech_stack |
|--------|-----------------|------------|
| Web 서비스 | `["프론트엔드", "백엔드", "API", "데이터모델"]` | `[]` |
| API/백엔드 | `["API", "비즈니스로직", "데이터모델", "인증"]` | `[]` |
| 라이브러리/CLI | `["코어", "CLI", "테스트"]` | `[]` |
| 데이터/ML | `["데이터파이프라인", "모델", "평가", "노트북"]` | `[]` |
| Other (free-text) | infer 3 domains from the user's text; if unclear, use `["메인", "API", "데이터모델"]` | `[]` |

Set:
- `project_name`: directory basename
- `project_description`: user's selected option label (or Other text)
- `team_size_estimate`: `"1인"`
- `recent_themes`: `[]`
- `is_new_project`: `true`
- `project_type`: `"new"`

Then proceed to Phase 2 directly (skip the second confirmation — there's nothing yet to verify against code).

---

## Phase 2: Vault Structure Proposal

### 2.1 Generate Structure via Subagent

Spawn a subagent with vault-architect role. The input is now the **analysis result** from Phase 1 (no interview history exists in the auto-analysis flow):

```
Agent(
  description="Design vault structure",
  prompt="""
  You are the vault-architect agent. Read your full agent definition at ${CLAUDE_PLUGIN_ROOT}/agents/vault-architect.md FIRST — it contains the complete input schema, output schema, design algorithm, and worked examples.

  ANALYSIS RESULT (from Phase 1 auto-analysis):
  {analysis_result JSON — required fields: project_name, project_description, tech_stack, detected_domains, team_size_estimate, recent_themes, is_new_project, project_type}

  The project_type field tells you which design path to use (code / content / new). Follow the algorithm in your agent definition exactly.

  Return ONLY the JSON object specified in your agent definition (tree_diagram, directories_to_create, rationale, clarifications_needed). No extra prose.

  Reference shape (your output MUST match this structure):
  {
    "tree_diagram": "```\n프로젝트/\n├── ...\n```",
    "directories_to_create": [
      "프로젝트/도메인1",
      "프로젝트/도메인2",
      "작업기록/세션기록"
    ],
    "rationale": "이 구조를 제안하는 짧은 이유 설명",
    "clarifications_needed": []
  }
  """,
  subagent_type="general-purpose"
)
```

### 2.2 Present Proposal

Show the proposed tree to the user, then confirm via AskUserQuestion:
- header: "볼트 구조", multiSelect: false
- options:
  - "이 구조로 확정" → proceed to Phase 3
  - "Other로 수정/추가 요청" → incorporate feedback → regenerate → re-confirm

### 2.3 Determine Vault Path

If user provided `[vault-path]` argument → use that.
Otherwise derive: `~/Documents/Obsidian/{project-name}`

Confirm via AskUserQuestion:
- header: "볼트 경로", multiSelect: false
- options:
  - "{derived path}" — use derived path
  - "Other로 경로 입력" — user provides custom path

---

## Phase 3: Vault Construction

### 3.1 Create directories

Iterate over the `directories_to_create` array from vault-architect's Phase 2 output. Each entry is a vault-relative path:

```bash
for dir in $DIRS_TO_CREATE; do
  mkdir -p "$VAULT/$dir"
done
```

Example expansion (for a Next.js SaaS):
```bash
# 서비스 레이어
mkdir -p "$VAULT/{프로젝트명}/{각 카테고리}"

# 작업기록 레이어
mkdir -p "$VAULT/작업기록/세션기록"
mkdir -p "$VAULT/작업기록/의사결정"
mkdir -p "$VAULT/작업기록/트러블슈팅"
mkdir -p "$VAULT/작업기록/회의록"

# 템플릿 & 베이스
mkdir -p "$VAULT/_templates/작업기록"
mkdir -p "$VAULT/_bases"

# scripts
mkdir -p "$VAULT/scripts/team-setup"
```

### 3.2 Generate vault README.md

```markdown
# {프로젝트명} — Knowledge Vault

## 프로젝트 개요
{project description from interview}

## 기술 스택
{tech stack}

## 팀 구성
{team info}

## 볼트 구조
{generated tree}

## 핵심 지식 영역
{knowledge domains with descriptions}

---
*mnemo-vault으로 관리됨*
```

### 3.3 Generate team-setup scripts

Write `scripts/team-setup/install.ps1`:
- Set OBSIDIAN_VAULT env var
- Create vault category folders (idempotent)
- Print verification steps

Write `scripts/team-setup/install.sh`:
- Same as above, Unix version

Write `scripts/team-setup/README.md`:
- Clone → install → restart → test instructions
- In Korean

### 3.4 Generate .obsidian stub

```bash
mkdir -p "$VAULT/.obsidian"
```
Obsidian auto-populates config on first open.

### 3.5 Set environment variable

- Windows: `[Environment]::SetEnvironmentVariable("OBSIDIAN_VAULT", $path, "User")`
- Unix: append `export OBSIDIAN_VAULT="$path"` to shell profile

### 3.6 Git init/commit

Ask the user whether to initialize git for the vault via AskUserQuestion:
- header: "Git 초기화"
- options:
  - label: "Git 초기화"
    description: "볼트를 git 저장소로 관리합니다. 팀 동기화에 권장됩니다."
  - label: "건너뛰기"
    description: "Git 없이 로컬에서만 사용합니다. 나중에 git init으로 설정할 수 있습니다."

If user selects "Git 초기화":
```bash
cd "$VAULT"
git init -b main
git add .
git commit -m "init: vault created by mnemo-vault"
```

If preflight reported `git.status != "usable"`, do not run this block. Explain the git issue, show `git.fixCommand` when available, and ask whether to fix the git issue first and rerun preflight or continue setup without git initialization. If the user continues without git initialization, set `GIT_ENABLED=false`.

If user skips, set a flag `GIT_ENABLED=false` for subsequent phases to check.

### 3.7 Configure Claude Lifecycle Hook (SessionEnd)

Set up a Claude Code hook so that `/mnemo-vault:session-save` runs automatically when the user exits the session.

Instruct the Bash tool to execute the following Node.js code securely (e.g., by writing it to a temporary `inject-hook.js` file, running `node inject-hook.js`, and then deleting it). This ensures cross-platform compatibility without relying on `jq`:

```javascript
const fs = require("fs");
const path = require("path");
const os = require("os");
const file = path.join(os.homedir(), ".claude", "settings.json");
let data = {};
if (fs.existsSync(file)) {
  try { data = JSON.parse(fs.readFileSync(file, "utf8")); } catch(e){}
}
if (!data.hooks) data.hooks = {};
if (!data.hooks.SessionEnd) data.hooks.SessionEnd = [];
const cmd = "claude -p '/mnemo-vault:session-save'";
data.hooks.SessionEnd = data.hooks.SessionEnd.filter(h => !(h.hooks && h.hooks[0] && h.hooks[0].command === cmd));
data.hooks.SessionEnd.push({ matcher: "", hooks: [{ type: "command", command: cmd }] });
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(data, null, 2));
```

---

## Phase 3.5: Optional History Restore (Lightweight)

After the vault is constructed and git is initialized, offer to scan the user's existing AI coding tool (Claude Code or Codex) session history for the current project.

**ERROR HANDLING**: All operations in this phase are non-blocking. If any step fails (file not found, read error, write error, git error), print a warning message and continue to Phase 4.

### 3.5.0 Detect AI Tool Runtime

Before asking the user, detect which AI coding tool session data exists:

1. **Claude Code**: Check if `~/.claude/history.jsonl` exists.
2. **Codex**: Check if `$CODEX_HOME/sessions/` or `~/.codex/sessions/` exists.
   - `CODEX_HOME` environment variable overrides the default path.
   - Platform defaults:
     - macOS / Linux / WSL: `~/.codex/sessions/`
     - Windows native: `%USERPROFILE%\.codex\sessions\`

Set detection flags: `HAS_CLAUDE_HISTORY`, `HAS_CODEX_SESSIONS`.

If neither exists → print "기존 세션 기록을 찾을 수 없습니다." → proceed to Phase 4.

### 3.5.1 Ask User

Present via AskUserQuestion:
- question: Based on detection, adapt the question:
  - Both found: "기존 AI 코딩 도구(Claude Code, Codex)의 사용 기록을 볼트에 복원할까요?"
  - Claude Code only: "현재 프로젝트의 기존 Claude Code 사용 기록을 볼트에 복원할까요? history.jsonl에서 사용자 프롬프트를 추출하여 기초적인 세션 기록을 생성합니다."
  - Codex only: "Codex 세션 기록을 볼트에 복원할까요? rollout 파일에서 사용자 프롬프트를 추출하여 세션 기록을 생성합니다."
- header: "기록 복원"
- options:
  - label: "네, 복원해주세요"
    description: "기존 세션 기록을 추출합니다"
  - label: "건너뛰기"
    description: "나중에 /mnemo-vault:restore-history로 복원할 수 있습니다"

If user selects "건너뛰기" → proceed to Phase 4.

### 3.5.2 Read and Filter History

#### 3.5.2a Claude Code Path (if HAS_CLAUDE_HISTORY)

Read the file at `~/.claude/history.jsonl` using the Read tool. This file is lightweight (~155KB, ~450 lines) and safe to read in full.

If the file does not exist:
- Print: "history.jsonl 파일이 없습니다."
- Skip Claude Code branch.

Filter entries where the "project" field matches the current working directory path.
Group the filtered entries by "sessionId".

If no entries match:
- Print: "현재 프로젝트에 대한 Claude Code 사용 기록이 없습니다."

#### 3.5.2b Codex Path (if HAS_CODEX_SESSIONS)

Discover Codex rollout files:

1. Resolve the sessions root:
   - If `$CODEX_HOME` is set: `$CODEX_HOME/sessions/`
   - Else platform default: `~/.codex/sessions/`
2. Recursively scan for `rollout-*.jsonl` files under the sessions root.
   The directory structure is `sessions/YYYY/MM/DD/rollout-YYYY-MM-DDTHH-MM-SS-*.jsonl`.
3. For each rollout file, read the first few lines to extract:
   - The first user message (for topic inference)
   - The session CWD/working directory from metadata lines

**Codex project filtering**: Unlike Claude Code which uses a path-to-hash scheme, Codex stores sessions in a flat date hierarchy. To filter by current project:
- Parse each rollout file's metadata for a `cwd`, `metadata.cwd`, `context.cwd`, or `working_directory` field
- Compare against the current working directory
- If no CWD metadata is found in a file, include it by default (conservative approach)

Skip files smaller than 1KB (trivially short sessions).

If no rollout files match:
- Print: "현재 프로젝트에 대한 Codex 사용 기록이 없습니다."

### 3.5.3 Generate Session Records

#### Claude Code sessions (from history.jsonl)

For each session group (sessionId), generate a basic session record file. No subagent is needed — the data is lightweight (just user prompts).

**Per-session skip rules** (apply to the ENTIRE session, not individual entries):
- Skip if ALL display entries are slash commands (starting with /)
- Skip if ALL display entries are shorter than 10 characters
- If even ONE substantive entry exists, keep the session

Template for each Claude Code session:

```markdown
---
type: session-log
date: {first timestamp in session, formatted YYYY-MM-DD HH:mm}
topic: {first substantive user prompt, truncated to 60 chars}
category: 세션기록
participants: Claude + User
sessionId: {sessionId}
restoredFrom: history.jsonl
related_docs: []
---

# {topic}

## 요약
{sessionId} 세션의 사용자 요청 기록입니다.
전체 대화 내용은 /mnemo-vault:restore-history 명령어로 복원할 수 있습니다.

## 사용자 요청 목록
- {HH:mm}: {display text, truncated to 120 chars}

## 비고
이 기록은 history.jsonl에서 자동 생성된 경량 복원본입니다.
```

#### Codex sessions (from rollout JSONL)

For each rollout file, parse user messages from the JSONL content. Each line is an independent JSON object.

**Codex rollout line formats** (handle defensively — unknown formats are skipped):
- `{ "type": "message", "role": "user", "content": [{"type": "input_text", "text": "..."}] }` — user message
- `{ "type": "message", "role": "user", "content": "..." }` — user message (string content)
- `{ "role": "user", "content": [...] }` — user message (no explicit type)
- `{ "type": "tool_call", "tool": "...", ... }` — tool usage (extract tool name)
- `{ "tool_calls": [...] }` — tool usage array
- Lines with unknown structure → skip silently

**Per-session skip rules** (same as Claude Code):
- Skip if ALL user messages are shorter than 10 characters
- If even ONE substantive message exists, keep the session

Template for each Codex session:

```markdown
---
date: {date from rollout filename, formatted YYYY-MM-DD HH:mm}
topic: {first substantive user prompt, truncated to 60 chars}
category: 세션기록
participants: Codex + User
codexRollout: {rollout filename}
restoredFrom: codex-rollout
---

# {topic}

## 요약
{rollout filename} 세션의 사용자 요청 기록입니다.
전체 대화 내용은 /mnemo-vault:restore-history 명령어로 복원할 수 있습니다.

## 사용자 요청 목록
- {HH:mm}: {display text, truncated to 120 chars}

## 비고
이 기록은 Codex CLI rollout 파일에서 자동 생성된 경량 복원본입니다.
```

Save to: `$OBSIDIAN_VAULT/작업기록/세션기록/YYYY-MM-DD_{slug}.md`

**Topic inference rules** (shared for both Claude Code and Codex):
- Use the first display entry that is NOT a slash command and is >= 10 characters
- Truncate to 60 characters
- If all entries are commands/short, use "세션 기록" as topic

**Slug generation rules:**
- Start with the topic string
- Replace spaces with hyphens (-)
- Strip ONLY filesystem-unsafe characters: `\ / : * ? " < > |`
- Keep Korean characters (UTF-8 is universally supported)
- If result is empty, use first 8 characters of sessionId or rollout filename
- Truncate to 60 characters max
- Example: "사용자 인증 시스템 구현" → "사용자-인증-시스템-구현"

### 3.5.4 Git Commit (if git enabled)

If git was initialized in Phase 3.6 AND any files were generated:
```bash
cd "$VAULT"
git add "작업기록/세션기록/"
git commit -m "restore: 기존 세션 기록 복원 (Claude Code N개, Codex M개)"
```

If git was skipped in Phase 3.6: files are saved but no git commit. Print: "N개 세션 기록이 볼트에 저장되었습니다. (Git 미사용)"

If git commit fails (e.g., dirty working tree):
- Print: "Git 커밋에 실패했습니다. 나중에 수동으로 커밋할 수 있습니다."
- Continue to Phase 4.

Print: "N개 세션 기록이 볼트에 복원되었습니다. (Claude Code: X개, Codex: Y개)"

If no sessions were generated (all skipped):
Print: "복원할 의미 있는 세션 기록이 없습니다. Phase 4로 계속합니다."

---

## Phase 4: Obsidian Git Plugin Setup (if git enabled)

If git was skipped in Phase 3.6, skip this entire phase and proceed to Phase 5.
Obsidian Git plugin requires a git repository to function.

After the vault exists and Git setup is complete, offer Obsidian Git installation as the final vault-level setup stage.

This is still part of the Claude Code plugin setup flow. Keep user interaction in this command and delegate file/download validation work to the plugin bin helper.

### 4.1 Explain the choices

Ask:

```text
Obsidian Git을 설치할까요?

1. 안전 모드 - 플러그인 파일만 설치, 비활성화, 자동 sync off
2. 수동 모드 - 설치 + 활성화, 자동 sync off
3. 팀 동기화 - 설치 + 활성화 + 자동 commit/pull/push
```

Make these rules clear:

- The setup may install Obsidian Git files into the generated vault.
- Community plugin enablement is a code execution setting and requires explicit user choice.
- Restricted Mode is not bypassed. The user may still need to approve community plugins in Obsidian.
- Git credentials, SSH keys, and PATs are not managed by this plugin.
- The default safe mode does not auto commit, pull, or push.

### 4.2 Call the helper based on the selected option

Run one of:

```bash
obsidian-git-setup apply "$VAULT" --preset safe
obsidian-git-setup apply "$VAULT" --preset manual --enable
obsidian-git-setup apply "$VAULT" --preset team-sync --interval 10 --enable
```

If the user explicitly asks for a 1-minute team sync policy, use:

```bash
obsidian-git-setup apply "$VAULT" --preset team-sync --interval 1 --enable
```

For `team-sync`, if the helper returns `status: "blocked"`, explain the issues. If the user wants to fix the missing remote, ask for the URL and run `git remote add origin <url> && git push -u origin main` (NEVER use master). If they prefer not to, fall back to `manual` or `safe` after user confirmation.

If preflight reported `git.status != "usable"`, do not offer automatic `team-sync` until the git issue is fixed. Explain the git issue, show `git.fixCommand` when available, and ask whether to fix the git issue first and rerun preflight or continue with `safe`, `manual`, or `skip`.

### 4.3 Validate

After applying, run:

```bash
obsidian-git-setup validate "$VAULT"
```

If preflight still reports `git.status != "usable"` and validation returns the same git-related issue, do not present that as an unexpected setup failure. Instead, report that Obsidian Git installation is applied but git validation is pending until the user runs `git.fixCommand` and reruns `obsidian-app-preflight check`.

Include the validation status and remaining manual actions in the final success message.

---

## Phase 5: Success Message

```
mnemo-vault 설정 완료!

프로젝트: {프로젝트명}
볼트 경로: {vault}
Git 레포: {repo-url or 'local'}

볼트 구조:
{generated tree}

팀원 온보딩:
1. git clone {repo-url}
2. cd scripts/team-setup
3. install.ps1 (Windows) 또는 install.sh (Mac/Linux)
4. 테스트: "이전 작업 회상해줘"

참고: 귀하의 시스템에 세션 종료 시(SessionEnd) 자동 저장을 수행하는 훅이 등록되었습니다!
```
