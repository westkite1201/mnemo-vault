#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  basenameWithoutExtension,
  catalogPath,
  contentHash,
  nowIso,
  normalizeVaultRelativePath,
  pathExists,
  resolveVault,
  sanitizePathSegment,
  slugifyAscii,
  typeFromCategory,
  uniqueValues,
  validatePlannedVaultTarget,
  writeJsonAtomic,
} from "./vault-core.mjs";

const args = parseArgs(process.argv.slice(2));
const scriptDir = dirname(fileURLToPath(import.meta.url));
const CODEBASE_RESEARCH_SCHEMA = "mnemo-vault/codebase-research/v1";
const CODEBASE_RESEARCH_MARKER = "Managed by mnemo-vault codebase-research";
const CODEBASE_SCAN_FILE_LIMIT = 2500;
const CODEBASE_READ_BYTES = 160_000;
const CODEBASE_IGNORE_DIRS = new Set([
  ".cache",
  ".codex",
  ".context",
  ".git",
  ".gstack",
  ".mnemo-vault",
  ".next",
  ".nuxt",
  ".obsidian",
  ".output",
  ".parcel-cache",
  ".pnpm-store",
  ".pytest_cache",
  ".turbo",
  ".venv",
  "build",
  "coverage",
  "dist",
  "node_modules",
  "out",
  "target",
  "tmp",
  "vendor",
  "venv",
  "__pycache__",
]);

main().catch((error) => {
  printJson({
    status: "failed",
    action: args.action || "unknown",
    issues: [error.message],
  });
  process.exit(1);
});

async function main() {
  const action = args.action;
  if (!["recall", "session-save", "pr-checkpoint", "codebase-research", "vault"].includes(action)) {
    throw new Error(`unknown action: ${action || ""}`);
  }

  if (action === "recall") {
    const result = await recall();
    printJson(result);
    process.exit(result.status === "failed" ? 1 : 0);
    return;
  }

  if (action === "session-save") {
    const result = await sessionSave();
    printJson(result);
    process.exit(result.status === "failed" ? 1 : 0);
    return;
  }

  if (action === "pr-checkpoint") {
    const result = await prCheckpoint();
    printJson(result);
    process.exit(result.status === "ok" ? 0 : 1);
    return;
  }

  if (action === "codebase-research") {
    const result = await codebaseResearch();
    printJson(result);
    process.exit(result.status === "ok" ? 0 : 1);
    return;
  }

  const result = await vaultCommand();
  printJson(result);
  process.exit(result.status === "failed" ? 1 : 0);
}

function parseArgs(argv) {
  const parsed = {
    action: argv[0] || "",
    subaction: argv[0] === "vault" ? argv[1] || "" : "",
    query: "",
    topic: "",
    title: "",
    category: "",
    relativeDir: "",
    detail: "",
    detailFile: "",
    body: "",
    bodyFile: "",
    commitMessage: "",
    planToken: "",
    type: "",
    moves: [],
    files: [],
    participants: [],
    decisions: [],
    nextSteps: [],
    tags: [],
    relatedDocs: [],
    services: [],
    checks: [],
    prUrl: "",
    baseBranch: "",
    headBranch: "",
    mode: "grep",
    projectRoot: "",
    includeEvidence: true,
  };

  const startIndex = argv[0] === "vault" ? 2 : 1;
  for (let index = startIndex; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--query") parsed.query = argv[++index] || "";
    else if (arg === "--topic") parsed.topic = argv[++index] || "";
    else if (arg === "--title") parsed.title = argv[++index] || "";
    else if (arg === "--category") parsed.category = argv[++index] || "";
    else if (arg === "--relative-dir") parsed.relativeDir = argv[++index] || "";
    else if (arg === "--detail") parsed.detail = argv[++index] || "";
    else if (arg === "--detail-file") parsed.detailFile = argv[++index] || "";
    else if (arg === "--body") parsed.body = argv[++index] || "";
    else if (arg === "--body-file") parsed.bodyFile = argv[++index] || "";
    else if (arg === "--commit-message") parsed.commitMessage = argv[++index] || "";
    else if (arg === "--plan-token") parsed.planToken = argv[++index] || "";
    else if (arg === "--type") parsed.type = argv[++index] || "";
    else if (arg === "--move") parsed.moves.push(argv[++index] || "");
    else if (arg === "--file") parsed.files.push(argv[++index] || "");
    else if (arg === "--participant") parsed.participants.push(argv[++index] || "");
    else if (arg === "--decision") parsed.decisions.push(argv[++index] || "");
    else if (arg === "--next-step") parsed.nextSteps.push(argv[++index] || "");
    else if (arg === "--tag") parsed.tags.push(argv[++index] || "");
    else if (arg === "--related-doc") parsed.relatedDocs.push(argv[++index] || "");
    else if (arg === "--service") parsed.services.push(argv[++index] || "");
    else if (arg === "--check") parsed.checks.push(argv[++index] || "");
    else if (arg === "--pr-url") parsed.prUrl = argv[++index] || "";
    else if (arg === "--base") parsed.baseBranch = argv[++index] || "";
    else if (arg === "--head") parsed.headBranch = argv[++index] || "";
    else if (arg === "--mode") parsed.mode = argv[++index] || "grep";
    else if (arg === "--project-root") parsed.projectRoot = argv[++index] || "";
    else if (arg === "--no-evidence") parsed.includeEvidence = false;
    else throw new Error(`unknown argument: ${arg}`);
  }

  return parsed;
}

async function recall() {
  const query = String(args.query || "").trim();
  if (!query) throw new Error("--query is required");
  if (!["grep", "catalog", "ranked"].includes(args.mode)) {
    throw new Error("--mode must be grep, catalog, or ranked");
  }
  const vault = await resolveManagedVault({ allowIncomplete: true });
  if (!vault.ok) return vault;

  const keywords = uniqueValues(query.split(/\s+/).map((part) => part.trim().toLowerCase())).slice(0, 8);

  // --- Step 1: Catalog search (supplement) ---
  const catalog = await loadSessionCatalog(vault.vaultPath);
  const catalogResults = catalog
    ? scoreCatalogEntries(catalog.sessions || [], keywords)
    : [];

  if (args.mode === "catalog") {
    return {
      status: "ok",
      action: "recall",
      query,
      mode: args.mode,
      source: "catalog",
      results: catalogResults.slice(0, 10).map(buildCatalogOnlyResult),
      guidance: catalogResults.length === 0 ? ["No catalog matches. Try --mode grep or run restore-history first."] : [],
    };
  }

  // --- Step 2: Full vault walk (always runs for grep/ranked) ---
  const files = await collectMarkdownFiles(vault.vaultPath);
  const results = [];

  for (const file of files) {
    const content = await readFile(file, "utf8");
    const lowerContent = content.toLowerCase();
    const lowerBase = basename(file).toLowerCase();
    let score = 0;
    let firstHit = -1;
    for (const keyword of keywords) {
      if (!keyword) continue;
      if (lowerBase.includes(keyword)) score += 5;
      const hit = lowerContent.indexOf(keyword);
      if (hit >= 0) {
        score += 3;
        if (firstHit === -1 || hit < firstHit) firstHit = hit;
      }
    }
    if (score === 0) continue;
    const fileStat = await stat(file);
    const relPath = relative(vault.vaultPath, file).replace(/\\/g, "/");
    results.push({
      path: relPath,
      category: classifyPath(relPath),
      type: extractTypeFromFrontmatter(content),
      excerpt: extractExcerpt(content, firstHit),
      score,
      modifiedAt: fileStat.mtime.toISOString(),
    });
  }

  // --- Step 3: Expand catalog matches and merge ---
  const seenPaths = new Set(results.map((r) => r.path));
  if (catalogResults.length > 0) {
    const expandedResults = await expandCatalogMatches(vault.vaultPath, catalogResults, keywords);
    for (const entry of expandedResults) {
      if (!seenPaths.has(entry.path)) {
        seenPaths.add(entry.path);
        results.push(entry);
      }
    }
  }

  if (args.mode === "ranked") {
    applyLocalRankedScoring(results, keywords, query);
  } else {
    results.sort((left, right) => {
      if (right.score !== left.score) return right.score - left.score;
      return right.modifiedAt.localeCompare(left.modifiedAt);
    });
  }

  return {
    status: "ok",
    action: "recall",
    query,
    mode: args.mode,
    source: args.mode === "ranked" ? "local-ranked" : "vault-walk",
    results: results.slice(0, 10),
    guidance: results.length === 0 ? ["Run the setup skill if the vault is empty or not configured."] : [],
  };
}

async function sessionSave() {
  const vault = await resolveManagedVault({ autoCreateProject: true });
  if (!vault.ok) return vault;

  const topic = String(args.topic || "").trim();
  if (!topic) throw new Error("--topic is required");
  const categoryName = mapWorkCategory(args.category || "세션기록");
  const noteType = args.type || typeFromCategory(categoryName);
  const rawDetails = await resolveTextInput(args.detail, args.detailFile);
  const title = topic;
  const evidence = args.includeEvidence ? collectProjectEvidence(args.projectRoot || process.env.MNEMO_VAULT_PROJECT_ROOT || process.env.PWD || process.cwd()) : emptyEvidence();

  const autoRelated = await searchRelatedDocs(vault.vaultPath, topic, args.tags);
  const allRelatedDocs = uniqueValues([
    ...args.relatedDocs.map((d) => d.replace(/\\/g, "/")),
    ...autoRelated,
  ]);

  const redactor = await loadRedactor();
  const noteInput = redactSessionInput(redactor, {
    title,
    topic,
    category: categoryName,
    type: noteType,
    details: rawDetails,
    decisions: uniqueValues(args.decisions),
    nextSteps: uniqueValues(args.nextSteps),
    files: uniqueValues(args.files),
    participants: uniqueValues(args.participants),
    tags: uniqueValues(args.tags),
    services: uniqueValues(args.services),
    relatedDocs: allRelatedDocs,
    evidence,
  });
  const noteBody = renderSessionNote({
    ...noteInput,
    redaction: redactor.summary(),
  });
  const redactionSummary = redactor.summary();
  const preExistingGit = inspectGitRepository(vault.vaultPath);
  const reserved = await reserveDatedMarkdownTarget(
    vault.vaultPath,
    `작업기록/${categoryName}`,
    noteInput.topic,
    extractStatusPaths(preExistingGit.status)
  );
  await writeReservedMarkdownTarget(reserved, noteBody);
  const git =
    preExistingGit.isGitRepo && preExistingGit.status.length > 0
      ? {
          attempted: false,
          committed: false,
          reason: `skipped commit because pre-existing git changes make session-save ambiguous: ${preExistingGit.status.join(", ")}`,
        }
      : await maybeCommitPaths(vault.vaultPath, [reserved.relativePath], args.commitMessage || `docs: ${categoryName} - ${noteInput.topic}`);

  return {
    status: "ok",
    action: "session-save",
    topic: noteInput.topic,
    type: noteType,
    relatedDocs: noteInput.relatedDocs,
    redaction: redactionSummary,
    evidence: {
      gitAvailable: evidence.gitAvailable,
      diffTruncated: evidence.diffTruncated,
    },
    relativePath: reserved.relativePath,
    git,
  };
}

async function prCheckpoint() {
  const vault = await resolveManagedVault({ autoCreateProject: true });
  if (!vault.ok) return vault;

  const metadata = collectPrMetadata(args.projectRoot, {
    title: args.title || args.topic,
    prUrl: args.prUrl,
    baseBranch: args.baseBranch,
    headBranch: args.headBranch,
    checks: uniqueValues(args.checks),
  });
  const rawDetails = await resolveTextInput(args.detail, args.detailFile);
  const topic = String(args.topic || `PR: ${metadata.title || metadata.headBranch || "checkpoint"}`).trim();
  const categoryName = "세션기록";
  const noteType = "pr-checkpoint";
  const checkpointTags = uniqueValues(["pr", "checkpoint", ...args.tags]);
  const checkpointFiles = uniqueValues([...args.files, ...metadata.changedFiles]);
  const relatedDocs = uniqueValues([
    ...args.relatedDocs,
    ...(await searchRelatedDocs(vault.vaultPath, topic, checkpointTags)),
  ]);
  const evidence = args.includeEvidence ? collectProjectEvidence(args.projectRoot) : emptyEvidence();
  const redactor = await loadRedactor();
  const noteInput = redactSessionInput(redactor, {
    title: topic,
    topic,
    category: categoryName,
    type: noteType,
    details: renderPrCheckpointDetails(metadata, rawDetails),
    decisions: uniqueValues([
      ...args.decisions,
      "PR checkpoint saved before pull request, merge, or deploy boundary.",
    ]),
    nextSteps: args.nextSteps,
    files: checkpointFiles,
    participants: uniqueValues(args.participants),
    tags: checkpointTags,
    services: uniqueValues(args.services),
    relatedDocs,
    evidence,
  });
  const redactionSummary = redactor.summary();
  const preExistingGit = inspectGitRepository(vault.vaultPath);
  const reserved = await reserveDatedMarkdownTarget(
    vault.vaultPath,
    `작업기록/${categoryName}`,
    noteInput.topic,
    extractStatusPaths(preExistingGit.status)
  );
  await writeReservedMarkdownTarget(reserved, renderSessionNote({ ...noteInput, redaction: redactionSummary }));
  const git =
    preExistingGit.isGitRepo && preExistingGit.status.length > 0
      ? {
          attempted: false,
          committed: false,
          reason: `skipped commit because pre-existing git changes make pr-checkpoint ambiguous: ${preExistingGit.status.join(", ")}`,
        }
      : await maybeCommitPaths(vault.vaultPath, [reserved.relativePath], args.commitMessage || `docs: PR checkpoint - ${noteInput.topic}`);

  return {
    status: "ok",
    action: "pr-checkpoint",
    topic: noteInput.topic,
    type: noteType,
    checkpoint: {
      title: metadata.title,
      prUrl: metadata.prUrl,
      baseBranch: metadata.baseBranch,
      headBranch: metadata.headBranch,
      baseRef: metadata.baseRef,
      repoRoot: metadata.repoRoot,
      gitAvailable: metadata.gitAvailable,
      commitCount: metadata.commits.length,
      changedFileCount: metadata.changedFiles.length,
      checks: metadata.checks,
    },
    relatedDocs: noteInput.relatedDocs,
    redaction: redactionSummary,
    evidence: {
      gitAvailable: evidence.gitAvailable,
      diffTruncated: evidence.diffTruncated,
    },
    relativePath: reserved.relativePath,
    git,
  };
}

async function codebaseResearch() {
  const vault = await resolveManagedVault({ autoCreateProject: true });
  if (!vault.ok) return vault;

  const projectRoot = resolve(args.projectRoot || process.env.MNEMO_VAULT_PROJECT_ROOT || process.env.PWD || process.cwd());
  const rawResearchNotes = await resolveTextInput(args.detail, args.detailFile);
  const research = await buildCodebaseResearch(projectRoot, rawResearchNotes);
  const redactor = await loadRedactor();
  const redactedResearch = redactJsonValue(redactor, research);
  redactedResearch.redaction = redactor.summary();

  const serviceRoot = inferServiceRoot(vault.setupState);
  const markdownRelativePath = `${serviceRoot}/Project_context/codebase-deep-research.md`;
  const jsonRelativePath = ".mnemo-vault/codebase-research.json";
  const markdownTarget = await validatePlannedVaultTarget(vault.vaultPath, markdownRelativePath);
  const jsonTarget = await validatePlannedVaultTarget(vault.vaultPath, jsonRelativePath);
  await assertManagedCodebaseResearchTarget(markdownTarget.targetPath);

  const preExistingGit = inspectGitRepository(vault.vaultPath);
  redactedResearch.artifacts = {
    markdownPath: markdownTarget.normalized,
    jsonPath: jsonTarget.normalized,
  };
  const markdown = renderCodebaseResearchMarkdown(redactedResearch);
  await writeJsonAtomic(jsonTarget.targetPath, redactedResearch);
  await writeManagedTextFile(markdownTarget.targetPath, markdown);
  const setupStateChanged = await ensureCodebaseResearchManagedArtifacts(vault, [
    { relativePath: jsonRelativePath, kind: "config" },
    { relativePath: markdownRelativePath, kind: "file" },
  ]);
  const changedPaths = setupStateChanged
    ? [jsonTarget.normalized, markdownTarget.normalized, ".mnemo-vault/setup-state.json"]
    : [jsonTarget.normalized, markdownTarget.normalized];
  const git =
    preExistingGit.isGitRepo && preExistingGit.status.length > 0
      ? {
          attempted: false,
          committed: false,
          reason: `skipped commit because pre-existing git changes make codebase-research ambiguous: ${preExistingGit.status.join(", ")}`,
        }
      : await maybeCommitPaths(vault.vaultPath, changedPaths, args.commitMessage || "docs: refresh codebase deep research");

  return {
    status: "ok",
    action: "codebase-research",
    schema: redactedResearch.schema,
    projectRoot: redactedResearch.projectRoot,
    lastScannedCommit: redactedResearch.lastScannedCommit,
    fileCount: redactedResearch.source.fileCount,
    fileCountTruncated: redactedResearch.source.truncated,
    markdownPath: redactedResearch.artifacts.markdownPath,
    jsonPath: redactedResearch.artifacts.jsonPath,
    redaction: redactedResearch.redaction,
    git,
  };
}

async function vaultCommand() {
  const subaction = args.subaction;
  const vault = await resolveManagedVault({ allowIncomplete: true, autoCreateProject: subaction === "add" });
  if (!vault.ok) return vault;

  if (subaction === "list") return await listVault(vault);
  if (subaction === "add") return await addDocument(vault);
  if (subaction === "organize-plan") return await organizePlan(vault);
  if (subaction === "organize-apply") return await organizeApply(vault);
  if (subaction === "health-check") return await healthCheck(vault);
  throw new Error(`unknown vault subaction: ${subaction || ""}`);
}

async function listVault(vault) {
  const serviceRoot = inferServiceRoot(vault.setupState);
  const serviceCounts = await collectChildMarkdownCounts(join(vault.vaultPath, serviceRoot));
  const workCounts = await collectChildMarkdownCounts(join(vault.vaultPath, "작업기록"));
  return {
    status: "ok",
    action: "vault-list",
    serviceRoot,
    serviceCounts,
    workCounts,
  };
}

async function addDocument(vault) {
  requireCompleteSetup(vault.setupState);
  const title = String(args.title || "").trim();
  if (!title) throw new Error("--title is required");
  const body = await resolveTextInput(args.body, args.bodyFile);
  if (!body.trim()) throw new Error("--body or --body-file is required");

  const relativeDir = normalizeAddTarget(vault.setupState, args.relativeDir, args.category);
  assertNotReservedMetadataPath(relativeDir);
  const pathCategory = classifyPath(relativeDir);
  const noteBody = renderGenericNote({
    title,
    body,
    tags: uniqueValues(args.tags),
    category: pathCategory,
    type: args.type || typeFromCategory(pathCategory),
    services: uniqueValues(args.services),
    relatedDocs: uniqueValues(args.relatedDocs),
  });
  const preExistingGit = inspectGitRepository(vault.vaultPath);
  const reserved = await reserveDatedMarkdownTarget(
    vault.vaultPath,
    relativeDir,
    title,
    extractStatusPaths(preExistingGit.status)
  );
  await writeReservedMarkdownTarget(reserved, noteBody);
  const git =
    preExistingGit.isGitRepo && preExistingGit.status.length > 0
      ? {
          attempted: false,
          committed: false,
          reason: `skipped commit because pre-existing git changes make vault-add ambiguous: ${preExistingGit.status.join(", ")}`,
        }
      : await maybeCommitPaths(
          vault.vaultPath,
          [reserved.relativePath],
          args.commitMessage || `docs: add ${title}`
        );

  return {
    status: "ok",
    action: "vault-add",
    relativePath: reserved.relativePath,
    git,
  };
}

async function organizePlan(vault) {
  const suggestions = await buildOrganizeSuggestions(vault.vaultPath);
  const planToken = contentHash(JSON.stringify(suggestions));
  return {
    status: "ok",
    action: "vault-organize-plan",
    planToken,
    suggestions,
  };
}

async function buildOrganizeSuggestions(vaultPath) {
  const files = await collectMarkdownFiles(vaultPath);
  const suggestions = [];
  for (const file of files) {
    const rel = relative(vaultPath, file).replace(/\\/g, "/");
    if (rel === "README.md") continue;
    if (rel.startsWith("작업기록/") || rel.startsWith(".obsidian/") || rel.startsWith(".git/") || rel.startsWith(".mnemo-vault/")) {
      continue;
    }
    const segments = rel.split("/");
    if (segments.length === 1) {
      suggestions.push({
        from: rel,
        to: `작업기록/세션기록/${basename(rel)}`,
        reason: "Root-level markdown file is outside managed categories.",
      });
    }
  }
  return suggestions;
}

async function organizeApply(vault) {
  requireCompleteSetup(vault.setupState);
  if (args.moves.length === 0) throw new Error("at least one --move src:dest is required");
  const suggestions = await buildOrganizeSuggestions(vault.vaultPath);
  const expectedPlanToken = contentHash(JSON.stringify(suggestions));
  if (!args.planToken || args.planToken !== expectedPlanToken) {
    throw new Error("organize-apply requires a matching --plan-token from vault organize-plan");
  }
  const allowedMoves = new Set(suggestions.map((item) => `${item.from}:${item.to}`));
  const preExistingGit = inspectGitRepository(vault.vaultPath);
  const changedPaths = [];
  for (const move of args.moves) {
    if (!allowedMoves.has(move)) throw new Error(`move is not part of the current organize plan: ${move}`);
    const [from, to] = move.split(":");
    if (!from || !to) throw new Error(`invalid move spec: ${move}`);
    assertNotReservedMetadataPath(from);
    assertNotReservedMetadataPath(to);
    const fromInfo = await validatePlannedVaultTarget(vault.vaultPath, from);
    const toInfo = await validatePlannedVaultTarget(vault.vaultPath, to);
    if (!(await pathExists(fromInfo.targetPath))) throw new Error(`source path does not exist: ${from}`);
    if (await pathExists(toInfo.targetPath)) throw new Error(`target path already exists: ${to}`);
    await mkdir(dirname(toInfo.targetPath), { recursive: true });
    await rename(fromInfo.targetPath, toInfo.targetPath);
    changedPaths.push(fromInfo.normalized, toInfo.normalized);
  }
  let git;
  if (preExistingGit.isGitRepo && preExistingGit.status.length > 0) {
    git = {
      attempted: false,
      committed: false,
      reason: `skipped commit because pre-existing git changes make organize ambiguous: ${preExistingGit.status.join(", ")}`,
    };
  } else {
    git = await maybeCommitPaths(vault.vaultPath, uniqueValues(changedPaths), args.commitMessage || "docs: organize vault");
  }
  return {
    status: "ok",
    action: "vault-organize-apply",
    moves: args.moves,
    git,
  };
}

async function healthCheck(vault) {
  const files = await collectMarkdownFiles(vault.vaultPath);
  const missingManagedArtifacts = [];
  for (const entry of vault.setupState.managedArtifacts || []) {
    const target = join(vault.vaultPath, ...normalizeVaultRelativePath(entry.relativePath).split("/"));
    if (!(await pathExists(target))) missingManagedArtifacts.push(entry.relativePath);
  }
  const git = inspectGitRepository(vault.vaultPath);
  const healthy = vault.setupState.status === "complete" && missingManagedArtifacts.length === 0;
  return {
    status: healthy ? "ok" : "needs-attention",
    action: "vault-health-check",
    setupStatus: vault.setupState.status,
    totalMarkdownFiles: files.length,
    missingManagedArtifacts,
    git,
  };
}

async function resolveManagedVault(options = {}) {
  const resolved = await resolveVault({
    autoCreateProject: options.autoCreateProject === true,
    cwd: args.projectRoot || process.env.MNEMO_VAULT_PROJECT_ROOT || process.env.PWD || process.cwd(),
  });
  if (!resolved.ok) {
    return {
      ok: false,
      status: resolved.status || "action_required_env",
      issues: resolved.issues,
      guidance: ["Run the mnemo-vault setup skill first."],
    };
  }
  if (!options.allowIncomplete && resolved.setupState.status !== "complete") {
    return {
      ok: false,
      status: "failed",
      issues: [`setup-state status is ${resolved.setupState.status}`],
      guidance: ["Complete or reconcile setup before mutating the vault."],
    };
  }
  return { ok: true, ...resolved };
}

async function collectMarkdownFiles(rootDir) {
  const entries = [];
  await walk(rootDir);
  return entries;

  async function walk(currentDir) {
    const dirEntries = await readdir(currentDir, { withFileTypes: true });
    for (const entry of dirEntries) {
      if (entry.name === ".git" || entry.name === ".obsidian" || entry.name === ".mnemo-vault") continue;
      const fullPath = join(currentDir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile() && entry.name.endsWith(".md")) {
        entries.push(fullPath);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Codebase research helpers
// ---------------------------------------------------------------------------

async function buildCodebaseResearch(projectRoot, agentResearchNotes) {
  const git = collectCodebaseGit(projectRoot);
  const repoRoot = git.repoRoot || projectRoot;
  const allFiles = await collectCodebaseFileList(repoRoot, git.gitAvailable);
  const scannedFiles = allFiles.slice(0, CODEBASE_SCAN_FILE_LIMIT);
  const summary = await summarizeProjectIdentity(repoRoot, scannedFiles);
  const commands = await detectCodebaseCommands(repoRoot, scannedFiles);
  const tests = detectCodebaseTests(scannedFiles);
  const frameworkSignals = collectFrameworkSignals(scannedFiles);

  return {
    schema: CODEBASE_RESEARCH_SCHEMA,
    generatedAt: nowIso(),
    projectRoot: repoRoot,
    lastScannedCommit: git.headCommit,
    git,
    summary,
    source: {
      fileCount: allFiles.length,
      scannedFileCount: scannedFiles.length,
      truncated: allFiles.length > scannedFiles.length,
      scanLimit: CODEBASE_SCAN_FILE_LIMIT,
      ignoredDirectories: [...CODEBASE_IGNORE_DIRS].sort(),
    },
    languages: summarizeLanguages(scannedFiles),
    frameworkSignals,
    configFiles: collectResearchConfigFiles(scannedFiles),
    directories: summarizeCodebaseDirectories(scannedFiles),
    entrypoints: detectCodebaseEntryPoints(scannedFiles),
    commands,
    tests,
    repositorySurfaces: collectRepositorySurfaces(scannedFiles),
    agentResearchNotes: String(agentResearchNotes || "").trim(),
    risksAndFollowups: buildCodebaseResearchFollowups({
      git,
      allFiles,
      scannedFiles,
      commands,
      tests,
      frameworkSignals,
    }),
  };
}

function collectCodebaseGit(projectRoot) {
  const root = resolve(projectRoot || process.cwd());
  if (!commandExists("git")) {
    return emptyCodebaseGit(root, "git command not available");
  }
  const repoCheck = run("git", ["-C", root, "rev-parse", "--show-toplevel"]);
  if (repoCheck.status !== 0) {
    return emptyCodebaseGit(root, "project root is not a git repository");
  }
  const repoRoot = repoCheck.stdout.trim() || root;
  const headCommit = run("git", ["-C", repoRoot, "rev-parse", "HEAD"]).stdout.trim();
  const shortHead = run("git", ["-C", repoRoot, "rev-parse", "--short", "HEAD"]).stdout.trim();
  const branch = run("git", ["-C", repoRoot, "branch", "--show-current"]).stdout.trim();
  const remoteUrl = safeRemoteUrl(run("git", ["-C", repoRoot, "remote", "get-url", "origin"]).stdout.trim());
  const status = run("git", ["-C", repoRoot, "status", "--short"]).stdout.trim().split("\n").filter(Boolean);
  return {
    available: true,
    issue: "",
    repoRoot,
    branch,
    headCommit,
    shortHead,
    remoteUrl,
    status,
  };
}

function emptyCodebaseGit(root, issue) {
  return {
    available: false,
    issue,
    repoRoot: root,
    branch: "",
    headCommit: "",
    shortHead: "",
    remoteUrl: "",
    status: [],
  };
}

function safeRemoteUrl(remoteUrl) {
  if (!remoteUrl) return "";
  try {
    const parsed = new URL(remoteUrl);
    parsed.username = "";
    parsed.password = "";
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return remoteUrl.replace(/:\/\/[^/@]+@/, "://");
  }
}

async function collectCodebaseFileList(repoRoot, gitAvailable) {
  const files = gitAvailable ? collectCodebaseFilesFromGit(repoRoot) : [];
  const fallbackFiles = files.length > 0 ? files : await collectCodebaseFilesFromFs(repoRoot);
  return uniqueValues(fallbackFiles.map(normalizeRelativeFile).filter(shouldScanCodebaseFile)).sort();
}

function collectCodebaseFilesFromGit(repoRoot) {
  const tracked = run("git", ["-C", repoRoot, "ls-files", "-z"]).stdout.split("\0").filter(Boolean);
  const untracked = run("git", ["-C", repoRoot, "ls-files", "--others", "--exclude-standard", "-z"])
    .stdout.split("\0")
    .filter(Boolean)
    .filter((file) => !isLocalMetadataFile(file));
  return [...tracked, ...untracked];
}

async function collectCodebaseFilesFromFs(repoRoot) {
  const files = [];
  await walk(repoRoot, "");
  return files;

  async function walk(currentDir, relativeDir) {
    let entries = [];
    try {
      entries = await readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const rel = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (CODEBASE_IGNORE_DIRS.has(entry.name)) continue;
        await walk(join(currentDir, entry.name), rel);
      } else if (entry.isFile()) {
        files.push(rel);
      }
    }
  }
}

function normalizeRelativeFile(file) {
  return String(file || "").replace(/\\/g, "/").replace(/^\.\/+/, "");
}

function shouldScanCodebaseFile(file) {
  if (!file || isLocalMetadataFile(file)) return false;
  if (file.includes("\0")) return false;
  const segments = file.split("/");
  if (segments.some((segment) => CODEBASE_IGNORE_DIRS.has(segment))) return false;
  if (segments.some((segment) => segment === "." || segment === "..")) return false;
  return true;
}

async function summarizeProjectIdentity(repoRoot, files) {
  const readme = await readFirstSmallText(repoRoot, files, [
    "README.md",
    "README.ko.md",
    "project-context.md",
    "project-context.ko.md",
    "SPEC.md",
  ]);
  const manifest = await readFirstSmallText(repoRoot, files, ["package.json", "pyproject.toml", "go.mod", "Cargo.toml"]);
  const name = inferProjectNameFromManifest(manifest.content) || inferProjectNameFromReadme(readme.content) || basename(repoRoot);
  return {
    name,
    primaryReadme: readme.relativePath,
    intro: extractMarkdownIntro(readme.content),
    manifest: manifest.relativePath,
  };
}

async function readFirstSmallText(repoRoot, files, candidates) {
  for (const relativePath of candidates) {
    if (!files.includes(relativePath)) continue;
    const content = await readTextFileIfSmall(join(repoRoot, ...relativePath.split("/")));
    if (content) return { relativePath, content };
  }
  return { relativePath: "", content: "" };
}

async function readTextFileIfSmall(filePath) {
  try {
    const fileStat = await stat(filePath);
    if (fileStat.size > CODEBASE_READ_BYTES) return "";
    return await readFile(filePath, "utf8");
  } catch {
    return "";
  }
}

function inferProjectNameFromManifest(content) {
  if (!content) return "";
  try {
    const parsed = JSON.parse(content);
    if (parsed && typeof parsed.name === "string") return parsed.name;
  } catch {
    // Non-JSON manifests are handled below.
  }
  const match = content.match(/^\s*name\s*=\s*["']([^"']+)["']/m) || content.match(/^module\s+(.+)$/m);
  return match ? match[1].trim() : "";
}

function inferProjectNameFromReadme(content) {
  const match = String(content || "").match(/^#\s+(.+)$/m);
  return match ? match[1].trim() : "";
}

function extractMarkdownIntro(content) {
  const lines = String(content || "").split(/\r?\n/);
  const useful = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("[!") || trimmed.startsWith("<") || trimmed.startsWith("```")) continue;
    if (trimmed.startsWith("#")) {
      useful.push(trimmed.replace(/^#+\s*/, ""));
    } else if (!trimmed.startsWith("|") && !trimmed.startsWith("---")) {
      useful.push(trimmed);
    }
    if (useful.join(" ").length > 360 || useful.length >= 4) break;
  }
  return useful.join(" ").slice(0, 500);
}

function summarizeLanguages(files) {
  const counts = new Map();
  for (const file of files) {
    const language = languageNameForFile(file);
    counts.set(language, (counts.get(language) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([language, count]) => ({ language, count }))
    .sort((left, right) => right.count - left.count || left.language.localeCompare(right.language))
    .slice(0, 12);
}

function languageNameForFile(file) {
  const base = basename(file).toLowerCase();
  const ext = extname(base);
  if (base === "dockerfile") return "Dockerfile";
  if (base === "makefile") return "Makefile";
  if ([".md", ".mdx"].includes(ext)) return "Markdown";
  if ([".js", ".mjs", ".cjs", ".jsx"].includes(ext)) return "JavaScript";
  if ([".ts", ".tsx", ".mts", ".cts"].includes(ext)) return "TypeScript";
  if (ext === ".json") return "JSON";
  if ([".yml", ".yaml"].includes(ext)) return "YAML";
  if (ext === ".toml") return "TOML";
  if (ext === ".py") return "Python";
  if (ext === ".sh") return "Shell";
  if (ext === ".ps1") return "PowerShell";
  if (ext === ".go") return "Go";
  if (ext === ".rs") return "Rust";
  if ([".css", ".scss"].includes(ext)) return "CSS";
  if ([".html", ".htm"].includes(ext)) return "HTML";
  return ext ? ext.slice(1).toUpperCase() : "Other";
}

function summarizeCodebaseDirectories(files) {
  const groups = new Map();
  for (const file of files) {
    const top = file.includes("/") ? file.split("/")[0] : ".";
    const group = groups.get(top) || { path: top, fileCount: 0, examples: [] };
    group.fileCount += 1;
    if (group.examples.length < 5) group.examples.push(file);
    groups.set(top, group);
  }
  return [...groups.values()]
    .map((entry) => ({
      ...entry,
      purpose: inferTopDirectoryPurpose(entry.path, entry.examples),
    }))
    .sort((left, right) => {
      if (right.fileCount !== left.fileCount) return right.fileCount - left.fileCount;
      return left.path.localeCompare(right.path);
    })
    .slice(0, 20);
}

function inferTopDirectoryPurpose(path, examples) {
  if (path === ".") return "Repository-level documentation and configuration.";
  if (path === "plugins") return "Codex plugin implementation, hooks, skills, scripts, templates, and tests.";
  if (path === "commands") return "Claude Code slash commands.";
  if (path === "skills") return "Legacy Claude skill surface kept for compatibility.";
  if (path === "scripts") return "Repository-level setup and preflight helpers.";
  if (path === "hooks") return "Legacy hook configuration and shell hook entrypoints.";
  if (path === "docs") return "Design notes, implementation plans, handoffs, and release notes.";
  if (path === "qa") return "Quality and recall evaluation fixtures/scripts.";
  if (path === "agents") return "Vault planning and migration agent prompts.";
  if (path === "config") return "Shared configuration such as privacy and redaction rules.";
  if (path === "docker") return "Container build and runtime support.";
  if (examples.some((file) => file.includes("/test") || file.endsWith(".test.mjs"))) return "Tests and validation support.";
  return "Project files grouped by repository convention.";
}

function detectCodebaseEntryPoints(files) {
  const entrypoints = [];
  addMatches("Plugin helper script", files, /^plugins\/[^/]+\/scripts\/[^/]+\.(mjs|js|ts)$/);
  addMatches("Codex hook runner", files, /^plugins\/[^/]+\/hooks\/[^/]+\.(mjs|js|ts)$/);
  addMatches("Codex skill", files, /^plugins\/[^/]+\/skills\/[^/]+\/SKILL\.md$/);
  addMatches("Claude slash command", files, /^commands\/[^/]+\.md$/);
  addMatches("Executable bin", files, /^bin\/[^/]+$/);
  addMatches("Repository script", files, /^scripts\/[^/]+\.(mjs|js|sh|ps1)$/);
  addMatches("Docker entry", files, /(^docker-compose\.ya?ml$|^docker\/.+\/Dockerfile$|^Dockerfile$)/);
  return entrypoints.slice(0, 40);

  function addMatches(role, haystack, pattern) {
    for (const file of haystack) {
      if (pattern.test(file)) entrypoints.push({ path: file, role });
      if (entrypoints.length >= 40) return;
    }
  }
}

function detectCodebaseTests(files) {
  const testFiles = files.filter((file) =>
    /(^|\/)(tests?|__tests__)\/.+/.test(file) ||
    /\.(test|spec)\.(mjs|js|ts|tsx|py)$/.test(file) ||
    file.startsWith("qa/")
  );
  const suites = [];
  const nodeTestDirs = uniqueValues(testFiles.filter((file) => /\.(test|spec)\.mjs$/.test(file)).map((file) => dirname(file).replace(/\\/g, "/")));
  if (nodeTestDirs.length > 0) {
    suites.push({ command: `node --test ${nodeTestDirs[0]}/*.test.mjs`, reason: "Node test runner files detected by naming convention." });
  }
  if (files.some((file) => file.startsWith("qa/recall-eval/"))) {
    suites.push({ command: "node qa/recall-eval/eval.mjs", reason: "Recall quality evaluation harness." });
  }
  if (files.some((file) => /^scripts\/test-.+\.sh$/.test(file))) {
    suites.push({ command: "bash scripts/test-*.sh", reason: "Shell smoke tests for legacy setup/preflight scripts." });
  }
  return {
    fileCount: testFiles.length,
    files: testFiles.slice(0, 40),
    suggestedSuites: suites,
  };
}

async function detectCodebaseCommands(repoRoot, files) {
  const commands = [];
  for (const packageJson of files.filter((file) => basename(file) === "package.json").slice(0, 8)) {
    commands.push(...await readPackageScriptCommands(repoRoot, packageJson));
  }
  for (const makefile of files.filter((file) => basename(file).toLowerCase() === "makefile").slice(0, 4)) {
    commands.push(...await readMakefileCommands(repoRoot, makefile));
  }
  const nodeTestDirs = uniqueValues(files.filter((file) => /\.(test|spec)\.mjs$/.test(file)).map((file) => dirname(file).replace(/\\/g, "/")));
  if (nodeTestDirs.length > 0) {
    commands.push({ command: `node --test ${nodeTestDirs[0]}/*.test.mjs`, source: "detected Node test files" });
  }
  const checkTarget = files.find((file) => file === "plugins/mnemo-vault/scripts/vault-ops.mjs") || files.find((file) => file.endsWith(".mjs"));
  if (checkTarget) {
    commands.push({ command: `node --check ${checkTarget}`, source: "detected ESM helper scripts" });
  }
  return uniqueCommands(commands).slice(0, 30);
}

async function readPackageScriptCommands(repoRoot, relativePath) {
  const content = await readTextFileIfSmall(join(repoRoot, ...relativePath.split("/")));
  if (!content) return [];
  try {
    const parsed = JSON.parse(content);
    return Object.entries(parsed.scripts || {}).map(([name, script]) => ({
      command: `npm run ${name}`,
      source: relativePath,
      detail: String(script || ""),
    }));
  } catch {
    return [];
  }
}

async function readMakefileCommands(repoRoot, relativePath) {
  const content = await readTextFileIfSmall(join(repoRoot, ...relativePath.split("/")));
  if (!content) return [];
  return content
    .split(/\r?\n/)
    .map((line) => line.match(/^([A-Za-z0-9_.-]+):(?:\s|$)/))
    .filter(Boolean)
    .map((match) => ({ command: `make ${match[1]}`, source: relativePath }));
}

function uniqueCommands(commands) {
  const seen = new Set();
  const result = [];
  for (const command of commands) {
    if (!command.command || seen.has(command.command)) continue;
    seen.add(command.command);
    result.push(command);
  }
  return result;
}

function collectFrameworkSignals(files) {
  const signals = [];
  if (files.some((file) => file.endsWith(".mjs") || file.endsWith(".cjs"))) signals.push("Node.js CLI / ESM helper scripts");
  if (files.some((file) => /^plugins\/[^/]+\/\.codex-plugin\/plugin\.json$/.test(file))) signals.push("Codex plugin manifest");
  if (files.some((file) => /^plugins\/[^/]+\/skills\/[^/]+\/SKILL\.md$/.test(file))) signals.push("Codex skills");
  if (files.some((file) => /^commands\/[^/]+\.md$/.test(file))) signals.push("Claude Code slash commands");
  if (files.some((file) => file.includes("/hooks/") || file.startsWith("hooks/"))) signals.push("Codex/Claude hook integration");
  if (files.some((file) => file.endsWith("redaction-rules.json"))) signals.push("Redaction and privacy rules");
  if (files.some((file) => file === "docker-compose.yml" || file.endsWith("/Dockerfile"))) signals.push("Docker support");
  if (files.some((file) => file.startsWith("qa/"))) signals.push("QA and recall evaluation harness");
  return signals;
}

function collectRepositorySurfaces(files) {
  return {
    codexSkills: files.filter((file) => /^plugins\/[^/]+\/skills\/[^/]+\/SKILL\.md$/.test(file)).slice(0, 40),
    claudeCommands: files.filter((file) => /^commands\/[^/]+\.md$/.test(file)).slice(0, 40),
    pluginScripts: files.filter((file) => /^plugins\/[^/]+\/scripts\/[^/]+\.(mjs|js|ts)$/.test(file)).slice(0, 40),
    hooks: files.filter((file) => file.includes("/hooks/") || file.startsWith("hooks/")).slice(0, 40),
    templates: files.filter((file) => file.includes("/templates/")).slice(0, 40),
  };
}

function collectResearchConfigFiles(files) {
  const configPatterns = [
    /^package\.json$/,
    /^pyproject\.toml$/,
    /^go\.mod$/,
    /^Cargo\.toml$/,
    /^docker-compose\.ya?ml$/,
    /^Dockerfile$/,
    /(^|\/)\.codex-plugin\/plugin\.json$/,
    /(^|\/)config-snippets\/.+/,
    /(^|\/)redaction-rules\.json$/,
    /(^|\/)hooks\.json$/,
  ];
  return files.filter((file) => configPatterns.some((pattern) => pattern.test(file))).slice(0, 60);
}

function buildCodebaseResearchFollowups({ git, allFiles, scannedFiles, commands, tests, frameworkSignals }) {
  const followups = [];
  if (!git.available) followups.push(`Git metadata unavailable: ${git.issue}`);
  if (allFiles.length > scannedFiles.length) {
    followups.push(`Codebase scan truncated at ${CODEBASE_SCAN_FILE_LIMIT} files; refresh with a narrower project root if needed.`);
  }
  if (commands.length === 0) followups.push("No runnable commands were detected automatically; add manual build/test commands to the research notes.");
  if (tests.fileCount === 0) followups.push("No test files were detected by naming convention.");
  if (frameworkSignals.length === 0) followups.push("No framework signals were detected; add manual architecture notes for this project.");
  if (git.status.length > 0) followups.push("Working tree had local changes during scan; refresh after the branch is clean for a stable baseline.");
  return followups;
}

function renderCodebaseResearchMarkdown(research) {
  return `---
type: codebase-research
date: ${research.generatedAt}
schema: ${research.schema}
source_repo: ${research.git.remoteUrl || research.projectRoot}
last_scanned_commit: ${research.lastScannedCommit || "unknown"}
status: active
managed_by: mnemo-vault
---

# Codebase Deep Research

> ${CODEBASE_RESEARCH_MARKER}. Refresh with \`codebase-research\`; manual edits in this generated file may be replaced.

## Executive Summary

- Project: ${research.summary.name || basename(research.projectRoot)}
- Repository: ${research.projectRoot}
- Branch: ${research.git.branch || "unknown"}
- Commit: ${research.git.shortHead || research.lastScannedCommit || "unknown"}
- Files scanned: ${research.source.scannedFileCount} / ${research.source.fileCount}${research.source.truncated ? " (truncated)" : ""}
- Primary readme: ${research.summary.primaryReadme || "not detected"}

${research.summary.intro || "No README summary was detected."}

## Architecture Map

${renderMarkdownTable(
  ["Path", "Files", "Purpose", "Examples"],
  research.directories.map((entry) => [
    entry.path,
    String(entry.fileCount),
    entry.purpose,
    entry.examples.map((file) => `\`${file}\``).join("<br>"),
  ])
)}

## Repository Surfaces

- Codex skills: ${research.repositorySurfaces.codexSkills.length}
- Claude commands: ${research.repositorySurfaces.claudeCommands.length}
- Plugin scripts: ${research.repositorySurfaces.pluginScripts.length}
- Hooks: ${research.repositorySurfaces.hooks.length}
- Templates: ${research.repositorySurfaces.templates.length}

## Entrypoints

${renderObjectList(research.entrypoints, (entry) => `- \`${entry.path}\` - ${entry.role}`)}

## Commands

${renderObjectList(research.commands, (entry) => `- \`${entry.command}\`${entry.source ? ` (${entry.source})` : ""}${entry.detail ? ` - ${entry.detail}` : ""}`)}

## Tests

- Detected test/eval files: ${research.tests.fileCount}

${renderObjectList(research.tests.suggestedSuites, (entry) => `- \`${entry.command}\` - ${entry.reason}`)}

## Languages

${renderMarkdownTable(
  ["Language", "Files"],
  research.languages.map((entry) => [entry.language, String(entry.count)])
)}

## Framework And Integration Signals

${renderStringList(research.frameworkSignals)}

## Important Config Files

${renderStringList(research.configFiles.map((file) => `\`${file}\``))}

## Agent Research Notes

${research.agentResearchNotes || "No manual agent research notes were supplied for this refresh."}

## Risks And Follow-Ups

${renderStringList(research.risksAndFollowups)}

## Machine Index

- JSON index: \`${research.artifacts.jsonPath}\`
- Schema: \`${research.schema}\`
- Last scanned commit: \`${research.lastScannedCommit || "unknown"}\`
- Redacted values: ${research.redaction.redactedCount}
`;
}

function renderMarkdownTable(headers, rows) {
  if (rows.length === 0) return "- None detected";
  const headerLine = `| ${headers.join(" | ")} |`;
  const separator = `| ${headers.map(() => ":---").join(" | ")} |`;
  const rowLines = rows.map((row) => `| ${row.map((cell) => String(cell || "").replace(/\n/g, "<br>").replace(/\|/g, "\\|")).join(" | ")} |`);
  return [headerLine, separator, ...rowLines].join("\n");
}

function renderObjectList(items, renderItem) {
  if (!items || items.length === 0) return "- None detected";
  return items.map(renderItem).join("\n");
}

function renderStringList(items) {
  if (!items || items.length === 0) return "- None detected";
  return items.map((item) => `- ${item}`).join("\n");
}

async function assertManagedCodebaseResearchTarget(targetPath) {
  if (!(await pathExists(targetPath))) return;
  const existing = await readFile(targetPath, "utf8");
  if (!existing.includes(CODEBASE_RESEARCH_MARKER) && !existing.includes("type: codebase-research")) {
    throw new Error("codebase research target already exists but is not managed by mnemo-vault");
  }
}

async function writeManagedTextFile(targetPath, body) {
  await mkdir(dirname(targetPath), { recursive: true });
  await writeFile(targetPath, body, "utf8");
}

async function ensureCodebaseResearchManagedArtifacts(vault, artifacts) {
  const setupState = vault.setupState;
  const existing = new Set((setupState.managedArtifacts || []).map((entry) => entry.relativePath));
  const additions = artifacts
    .filter((entry) => !existing.has(entry.relativePath))
    .map((entry) => ({
      relativePath: entry.relativePath,
      kind: entry.kind,
      planned: true,
      applied: true,
      label: "codebase-research",
    }));
  if (additions.length === 0) return false;
  setupState.managedArtifacts = [...(setupState.managedArtifacts || []), ...additions];
  setupState.updatedAt = nowIso();
  await writeJsonAtomic(join(vault.vaultPath, ".mnemo-vault", "setup-state.json"), setupState);
  return true;
}

function redactJsonValue(redactor, value) {
  if (typeof value === "string") return redactor.apply(value);
  if (Array.isArray(value)) return value.map((item) => redactJsonValue(redactor, item));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, nested]) => [key, redactJsonValue(redactor, nested)]));
  }
  return value;
}

// ---------------------------------------------------------------------------
// Catalog helpers
// ---------------------------------------------------------------------------

async function loadSessionCatalog(vaultPath) {
  const catPath = catalogPath(vaultPath);
  if (!(await pathExists(catPath))) return null;
  try {
    return JSON.parse(await readFile(catPath, "utf8"));
  } catch {
    return null;
  }
}

function scoreCatalogEntries(sessions, keywords) {
  const results = [];
  for (const entry of sessions) {
    if (entry.isEmptySession) continue;
    let score = 0;

    const topic = (entry.topic || "").toLowerCase();
    const firstMsg = (entry.firstUserMessage || "").toLowerCase();
    const files = (entry.filesModified || []).join(" ").toLowerCase();
    const tools = (entry.toolsUsed || []).join(" ").toLowerCase();

    for (const kw of keywords) {
      if (!kw) continue;
      if (topic.includes(kw)) score += 5;
      if (firstMsg.includes(kw)) score += 3;
      if (files.includes(kw)) score += 2;
      if (tools.includes(kw)) score += 1;
    }

    if (score > 0) {
      results.push({ ...entry, score });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, 10);
}

async function expandCatalogMatches(vaultPath, catalogMatches, keywords) {
  const results = [];

  for (const match of catalogMatches) {
    if (match.documentGenerated && match.documentPath) {
      // Read the actual document for full excerpt
      const docPath = join(vaultPath, match.documentPath.replace(/\\/g, "/"));
      try {
        const content = await readFile(docPath, "utf8");
        const lowerContent = content.toLowerCase();
        let firstHit = -1;
        for (const kw of keywords) {
          if (!kw) continue;
          const hit = lowerContent.indexOf(kw);
          if (hit >= 0 && (firstHit === -1 || hit < firstHit)) firstHit = hit;
        }
        const fileStat = await stat(docPath);
        results.push({
          path: match.documentPath,
          category: match.category || classifyPath(match.documentPath),
          type: extractTypeFromFrontmatter(content),
          excerpt: extractExcerpt(content, firstHit),
          score: match.score,
          modifiedAt: fileStat.mtime.toISOString(),
          source: "catalog+document",
        });
      } catch {
        // Document might have been deleted; include catalog metadata only
        results.push(buildCatalogOnlyResult(match));
      }
    } else {
      // No document generated yet — return catalog metadata
      results.push(buildCatalogOnlyResult(match));
    }
  }

  return results;
}

function buildCatalogOnlyResult(entry) {
  const lines = [
    `date: ${entry.date || ""} ${entry.startTime || ""}`,
    `source: ${entry.source || ""}`,
    `firstUserMessage: ${entry.firstUserMessage || ""}`,
    `tools: ${(entry.toolsUsed || []).join(", ")}`,
    `files: ${(entry.filesModified || []).join(", ")}`,
  ];
  if (entry.errorSignalCount > 0) {
    lines.push(`errors: ${(entry.errorSignals || []).slice(0, 3).join("; ")}`);
  }
  return {
    path: entry.sourceFile || "",
    category: entry.category || "",
    type: null,
    excerpt: lines.join("\n"),
    score: entry.score,
    modifiedAt: entry.date || "",
    source: "catalog-only",
    note: "이 세션은 아직 상세 문서가 생성되지 않았습니다.",
  };
}

function extractExcerpt(content, firstHit) {
  const lines = content.split("\n");
  if (firstHit < 0) return lines.slice(0, 6).join("\n");
  let seen = 0;
  let lineIndex = 0;
  while (lineIndex < lines.length && seen + lines[lineIndex].length + 1 <= firstHit) {
    seen += lines[lineIndex].length + 1;
    lineIndex += 1;
  }
  const start = Math.max(0, lineIndex - 2);
  return lines.slice(start, start + 5).join("\n");
}

function classifyPath(relativePath) {
  const normalized = relativePath.replace(/\\/g, "/");
  if (normalized.startsWith("작업기록/세션기록")) return "세션기록";
  if (normalized.startsWith("작업기록/의사결정")) return "의사결정";
  if (normalized.startsWith("작업기록/트러블슈팅")) return "트러블슈팅";
  if (normalized.startsWith("작업기록/회의록")) return "회의록";
  return "서비스";
}

function extractTypeFromFrontmatter(content) {
  const match = content.match(/^---\r?\n[\s\S]*?^type:\s*(.+)$/m);
  return match ? match[1].trim() : null;
}

function applyLocalRankedScoring(results, keywords, query) {
  const phrase = query.trim().toLowerCase();
  for (const result of results) {
    const haystack = [
      result.path,
      result.category,
      result.type || "",
      result.excerpt,
    ].join("\n").toLowerCase();
    let score = 0;
    if (phrase && haystack.includes(phrase)) score += 12;
    for (const keyword of keywords) {
      if (!keyword) continue;
      if (result.path.toLowerCase().includes(keyword)) score += 7;
      if ((result.type || "").toLowerCase().includes(keyword)) score += 5;
      if (result.category.toLowerCase().includes(keyword)) score += 4;
      if (result.excerpt.toLowerCase().includes(keyword)) score += 3;
    }
    result.score = Math.max(result.score || 0, score);
    result.whyMatched = buildWhyMatched(result, keywords, phrase);
  }
  results.sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score;
    return right.modifiedAt.localeCompare(left.modifiedAt);
  });
}

function buildWhyMatched(result, keywords, phrase) {
  const reasons = [];
  const lowerPath = result.path.toLowerCase();
  const lowerExcerpt = result.excerpt.toLowerCase();
  if (phrase && lowerExcerpt.includes(phrase)) reasons.push("exact phrase in excerpt");
  const pathHits = keywords.filter((keyword) => lowerPath.includes(keyword));
  if (pathHits.length > 0) reasons.push(`path contains ${pathHits.slice(0, 3).join(", ")}`);
  const excerptHits = keywords.filter((keyword) => lowerExcerpt.includes(keyword));
  if (excerptHits.length > 0) reasons.push(`excerpt contains ${excerptHits.slice(0, 3).join(", ")}`);
  if (result.type) reasons.push(`type: ${result.type}`);
  return reasons.slice(0, 3).join("; ") || "ranked by local keyword relevance";
}

async function searchRelatedDocs(vaultPath, topic, tagInput, maxResults = 5) {
  const keywords = uniqueValues(
    [...topic.split(/\s+/), ...(Array.isArray(tagInput) ? tagInput : [])]
      .map((s) => String(s || "").trim().toLowerCase())
      .filter((k) => k.length >= 2)
  ).slice(0, 6);

  if (keywords.length === 0) return [];

  const files = await collectMarkdownFiles(vaultPath);
  const scored = [];

  for (const file of files) {
    const content = await readFile(file, "utf8");
    const lower = content.toLowerCase();
    const base = basename(file).toLowerCase();
    let score = 0;
    for (const kw of keywords) {
      if (base.includes(kw)) score += 5;
      if (lower.includes(kw)) score += 3;
    }
    if (score > 0) {
      scored.push({
        relativePath: relative(vaultPath, file).replace(/\\/g, "/"),
        score,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxResults).map((r) => r.relativePath);
}

function renderSessionNote({ title, topic, category, type, details, decisions, nextSteps, files, participants, tags, services, relatedDocs, evidence, redaction }) {
  const timestamp = new Date().toISOString();
  const participantText = participants.length > 0 ? participants.join(", ") : "Codex, User";
  const tagText = tags.length > 0 ? tags.join(", ") : "";
  const serviceText = services.length > 0 ? services.join(", ") : "";
  const relatedDocText = relatedDocs.length > 0 ? relatedDocs.join(", ") : "";
  const relatedWikiLinks = relatedDocs.length > 0
    ? relatedDocs.map((doc) => `- [[${basenameWithoutExtension(doc)}]]`).join("\n")
    : "- None";
  return `---
type: ${type}
date: ${timestamp}
topic: ${topic}
category: ${category}
participants: [${participantText}]
services: [${serviceText}]
tags: [${tagText}]
related_docs: [${relatedDocText}]
redacted_count: ${redaction.redactedCount}
redacted_categories: [${redaction.redactedCategories.join(", ")}]
redaction_skipped: ${redaction.redactionSkipped}
git_unavailable: ${evidence.gitAvailable ? "false" : "true"}
diff_truncated: ${evidence.diffTruncated ? "true" : "false"}
status: done
---

# ${title}

## Summary

${details || "Session summary recorded by mnemo-vault."}

## Code Evidence

${renderEvidence(evidence)}

## Decisions

${decisions.length > 0 ? decisions.map((item) => `- ${item}`).join("\n") : "- None recorded"}

## Files

${files.length > 0 ? files.map((item) => `- \`${item}\``).join("\n") : "- None recorded"}

## Next Steps

${nextSteps.length > 0 ? nextSteps.map((item) => `- [ ] ${item}`).join("\n") : "- [ ] None recorded"}

## 관련 문서

${relatedWikiLinks}
`;
}

function renderEvidence(evidence) {
  if (!evidence.gitAvailable) {
    return "- Git repository not available for the project root.";
  }
  const sections = [];
  if (evidence.status.length > 0) {
    sections.push(["### Working Tree", fenced("text", evidence.status.join("\n"))].join("\n\n"));
  }
  if (evidence.numstat.length > 0) {
    sections.push(["### Changed Files", fenced("text", evidence.numstat.join("\n"))].join("\n\n"));
  }
  if (evidence.untracked.length > 0) {
    sections.push(["### Untracked Files", evidence.untracked.map((file) => `- ${file}`).join("\n")].join("\n\n"));
  }
  if (evidence.recentCommits.length > 0) {
    sections.push(["### Recent Commits", evidence.recentCommits.map((commit) => `- ${commit}`).join("\n")].join("\n\n"));
  }
  if (evidence.diffExcerpt) {
    sections.push(["### Diff Excerpt", fenced("diff", evidence.diffExcerpt)].join("\n\n"));
    if (evidence.diffTruncated) sections.push("Diff excerpt truncated to 300 lines.");
  }
  return sections.length > 0 ? sections.join("\n\n") : "- No git changes detected.";
}

function fenced(language, value) {
  return `\`\`\`${language}\n${value}\n\`\`\``;
}

function renderGenericNote({ title, body, tags, category, type, services, relatedDocs }) {
  const timestamp = new Date().toISOString();
  const tagText = tags.length > 0 ? tags.join(", ") : "";
  const serviceText = services.length > 0 ? services.join(", ") : "";
  const relatedDocText = relatedDocs.length > 0 ? relatedDocs.join(", ") : "";
  const relatedWikiLinks = relatedDocs.length > 0
    ? relatedDocs.map((doc) => `- [[${basenameWithoutExtension(doc)}]]`).join("\n")
    : "- None";
  return `---
type: ${type}
date: ${timestamp}
topic: ${title}
category: ${category}
services: [${serviceText}]
tags: [${tagText}]
related_docs: [${relatedDocText}]
---

# ${title}

${body}

## 관련 문서

${relatedWikiLinks}
`;
}

async function reserveDatedMarkdownTarget(vaultPath, relativeDir, title, blockedRelativePaths = []) {
  const normalizedDir = normalizeVaultRelativePath(relativeDir);
  const baseSlug = slugifyAscii(title, "note");
  const date = new Date().toISOString().slice(0, 10);
  let suffix = 0;
  const blocked = new Set(blockedRelativePaths);

  while (true) {
    const filename = suffix === 0 ? `${date}_${baseSlug}.md` : `${date}_${baseSlug}_${suffix + 1}.md`;
    const relativePath = `${normalizedDir}/${filename}`;
    const target = await validatePlannedVaultTarget(vaultPath, relativePath);
    if (!(await pathExists(target.targetPath)) && !blocked.has(target.normalized)) {
      return {
        relativePath: target.normalized,
        targetPath: target.targetPath,
      };
    }
    suffix += 1;
  }
}

async function writeReservedMarkdownTarget(target, body) {
  await mkdir(dirname(target.targetPath), { recursive: true });
  await writeFile(target.targetPath, body, { encoding: "utf8", flag: "wx" });
}

function mapWorkCategory(input) {
  const category = String(input || "").trim();
  if (["세션기록", "session", "session-log"].includes(category)) return "세션기록";
  if (["의사결정", "decision", "adr"].includes(category)) return "의사결정";
  if (["트러블슈팅", "troubleshooting", "issue"].includes(category)) return "트러블슈팅";
  if (["회의록", "meeting", "meeting-notes"].includes(category)) return "회의록";
  return category || "세션기록";
}

function inferServiceRoot(setupState) {
  const candidate = (setupState.managedArtifacts || [])
    .map((entry) => entry.relativePath)
    .find((relativePath) =>
      !relativePath.startsWith(".") &&
      !relativePath.startsWith("작업기록") &&
      !relativePath.startsWith("scripts")
    );
  return candidate || sanitizePathSegment(setupState.projectName, "Project");
}

async function collectChildMarkdownCounts(rootDir) {
  if (!(await pathExists(rootDir))) return [];
  const entries = await readdir(rootDir, { withFileTypes: true });
  const counts = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const childDir = join(rootDir, entry.name);
    const files = await collectMarkdownFiles(childDir);
    counts.push({ name: entry.name, count: files.length });
  }
  return counts;
}

async function resolveTextInput(text, filePath) {
  if (filePath) return await readFile(filePath, "utf8");
  return text || "";
}

async function loadRedactor() {
  const candidatePaths = uniqueValues([
    join(scriptDir, "..", "config", "redaction-rules.json"),
    join(scriptDir, "..", "..", "..", "config", "redaction-rules.json"),
    process.env.CLAUDE_PLUGIN_ROOT ? join(process.env.CLAUDE_PLUGIN_ROOT, "config", "redaction-rules.json") : "",
  ].filter(Boolean));
  for (const rulesPath of candidatePaths) {
    if (!(await pathExists(rulesPath))) continue;
    try {
      const parsed = JSON.parse(await readFile(rulesPath, "utf8"));
      return createRedactor(parsed.rules || [], rulesPath);
    } catch {
      return createRedactor([], rulesPath, "invalid redaction rules json");
    }
  }
  return createRedactor([], "", "redaction rules not found");
}

function createRedactor(rules, rulesPath = "", warning = "") {
  const compiled = [];
  const stats = {
    rulesPath,
    warning,
    redactedCount: 0,
    redactedCategories: new Set(),
    redactionSkipped: 0,
    appliedRules: new Map(),
  };

  for (const rule of rules) {
    try {
      compiled.push({
        ...rule,
        regex: new RegExp(rule.pattern, "g"),
        shouldApply: rule.auto_apply === true,
      });
    } catch {
      stats.redactionSkipped += 1;
    }
  }

  return {
    apply(value) {
      let text = String(value || "");
      for (const rule of compiled) {
        const matches = text.match(rule.regex);
        if (!matches || matches.length === 0) continue;
        if (!rule.shouldApply) {
          stats.redactionSkipped += matches.length;
          continue;
        }
        text = text.replace(rule.regex, rule.mask || `<REDACTED:${rule.id || "secret"}>`);
        stats.redactedCount += matches.length;
        if (rule.category) stats.redactedCategories.add(rule.category);
        const key = rule.id || rule.category || "unknown";
        stats.appliedRules.set(key, (stats.appliedRules.get(key) || 0) + matches.length);
      }
      return text;
    },
    summary() {
      return {
        rulesPath: stats.rulesPath,
        warning: stats.warning,
        redactedCount: stats.redactedCount,
        redactedCategories: [...stats.redactedCategories].sort(),
        redactionSkipped: stats.redactionSkipped,
        appliedRules: [...stats.appliedRules.entries()].map(([ruleId, count]) => ({ ruleId, count })),
      };
    },
  };
}

function redactSessionInput(redactor, input) {
  return {
    ...input,
    title: redactor.apply(input.title),
    topic: redactor.apply(input.topic),
    details: redactor.apply(input.details),
    decisions: input.decisions.map((item) => redactor.apply(item)),
    nextSteps: input.nextSteps.map((item) => redactor.apply(item)),
    files: input.files.map((item) => redactor.apply(item)),
    participants: input.participants.map((item) => redactor.apply(item)),
    tags: input.tags.map((item) => redactor.apply(item)),
    services: input.services.map((item) => redactor.apply(item)),
    relatedDocs: input.relatedDocs.map((item) => redactor.apply(item)),
    evidence: redactEvidence(redactor, input.evidence),
  };
}

function redactEvidence(redactor, evidence) {
  return {
    ...evidence,
    status: evidence.status.map((line) => redactor.apply(line)),
    numstat: evidence.numstat.map((line) => redactor.apply(line)),
    untracked: evidence.untracked.map((line) => redactor.apply(line)),
    recentCommits: evidence.recentCommits.map((line) => redactor.apply(line)),
    diffExcerpt: redactor.apply(evidence.diffExcerpt),
  };
}

function collectPrMetadata(projectRoot, options = {}) {
  const root = resolve(projectRoot || process.cwd());
  const checks = uniqueValues(options.checks || []);
  if (!commandExists("git")) {
    return emptyPrMetadata(root, options, checks, "git command not available");
  }

  const repoCheck = run("git", ["-C", root, "rev-parse", "--show-toplevel"]);
  if (repoCheck.status !== 0) {
    return emptyPrMetadata(root, options, checks, "project root is not a git repository");
  }

  const repoRoot = repoCheck.stdout.trim() || root;
  const headBranch =
    String(options.headBranch || "").trim() ||
    run("git", ["-C", repoRoot, "branch", "--show-current"]).stdout.trim() ||
    run("git", ["-C", repoRoot, "rev-parse", "--short", "HEAD"]).stdout.trim();
  const baseBranch = String(options.baseBranch || "").trim() || inferDefaultBaseBranch(repoRoot);
  const baseRef = resolveBaseRef(repoRoot, baseBranch);
  const title = String(options.title || "").trim() || headBranch || "PR checkpoint";
  const prUrl = String(options.prUrl || "").trim();
  const remoteUrl = run("git", ["-C", repoRoot, "remote", "get-url", "origin"]).stdout.trim();
  const upstream = run("git", ["-C", repoRoot, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]).stdout.trim();
  const commits = baseRef
    ? run("git", ["-C", repoRoot, "log", "--oneline", `${baseRef}...HEAD`]).stdout.trim().split("\n").filter(Boolean)
    : run("git", ["-C", repoRoot, "log", "--since=1 hour ago", "--oneline"]).stdout.trim().split("\n").filter(Boolean);
  const committedChangedFiles = baseRef
    ? run("git", ["-C", repoRoot, "diff", "--name-only", `${baseRef}...HEAD`]).stdout.trim().split("\n").filter(Boolean)
    : [];
  const workingTreeChangedFiles = run("git", ["-C", repoRoot, "diff", "--name-only", "HEAD"]).stdout.trim().split("\n").filter(Boolean);
  const untrackedFiles = run("git", ["-C", repoRoot, "ls-files", "--others", "--exclude-standard"]).stdout.trim().split("\n").filter(Boolean)
    .filter((file) => !isLocalMetadataFile(file));
  const changedFiles = uniqueValues([...committedChangedFiles, ...workingTreeChangedFiles, ...untrackedFiles]);
  const aheadBehind = baseRef ? parseAheadBehind(run("git", ["-C", repoRoot, "rev-list", "--left-right", "--count", `${baseRef}...HEAD`]).stdout) : null;

  return {
    gitAvailable: true,
    issue: "",
    repoRoot,
    remoteUrl,
    upstream,
    title,
    prUrl,
    baseBranch,
    baseRef,
    headBranch,
    commits,
    changedFiles,
    aheadBehind,
    checks,
  };
}

function isLocalMetadataFile(file) {
  return file === ".DS_Store" ||
    file.startsWith(".codex/") ||
    file.startsWith(".context/") ||
    file.startsWith(".gstack/");
}

function emptyPrMetadata(root, options, checks, issue) {
  return {
    gitAvailable: false,
    issue,
    repoRoot: root,
    remoteUrl: "",
    upstream: "",
    title: String(options.title || "").trim() || "PR checkpoint",
    prUrl: String(options.prUrl || "").trim(),
    baseBranch: String(options.baseBranch || "").trim(),
    baseRef: "",
    headBranch: String(options.headBranch || "").trim(),
    commits: [],
    changedFiles: [],
    aheadBehind: null,
    checks,
  };
}

function inferDefaultBaseBranch(repoRoot) {
  const originHead = run("git", ["-C", repoRoot, "symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]).stdout.trim();
  if (originHead.startsWith("origin/")) return originHead.slice("origin/".length);
  if (gitRefExists(repoRoot, "refs/remotes/origin/master")) return "master";
  if (gitRefExists(repoRoot, "refs/remotes/origin/main")) return "main";
  if (gitRefExists(repoRoot, "master")) return "master";
  if (gitRefExists(repoRoot, "main")) return "main";
  return "";
}

function resolveBaseRef(repoRoot, baseBranch) {
  if (!baseBranch) return "";
  const candidates = baseBranch.startsWith("origin/") || baseBranch.startsWith("refs/")
    ? [baseBranch]
    : [`origin/${baseBranch}`, baseBranch];
  return candidates.find((candidate) => gitRefExists(repoRoot, candidate)) || "";
}

function gitRefExists(repoRoot, ref) {
  return run("git", ["-C", repoRoot, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).status === 0;
}

function parseAheadBehind(output) {
  const [behindRaw, aheadRaw] = String(output || "").trim().split(/\s+/);
  const behind = Number.parseInt(behindRaw, 10);
  const ahead = Number.parseInt(aheadRaw, 10);
  if (Number.isNaN(behind) || Number.isNaN(ahead)) return null;
  return { behind, ahead };
}

function renderPrCheckpointDetails(metadata, extraDetails) {
  const lines = [
    "PR checkpoint captured before pull request, merge, or deploy boundary.",
    "",
    "### PR Boundary",
    `- title: ${metadata.title || "unspecified"}`,
    `- repository: ${metadata.repoRoot || "unknown"}`,
    `- remote: ${metadata.remoteUrl || "unknown"}`,
    `- base: ${metadata.baseRef || metadata.baseBranch || "unknown"}`,
    `- head: ${metadata.headBranch || "unknown"}`,
  ];

  if (metadata.prUrl) lines.push(`- pr_url: ${metadata.prUrl}`);
  if (metadata.upstream) lines.push(`- upstream: ${metadata.upstream}`);
  if (metadata.aheadBehind) {
    lines.push(`- ahead_behind: ahead ${metadata.aheadBehind.ahead}, behind ${metadata.aheadBehind.behind}`);
  }
  if (metadata.issue) lines.push(`- git_issue: ${metadata.issue}`);

  lines.push("", "### Checks");
  lines.push(metadata.checks.length > 0 ? metadata.checks.map((check) => `- ${check}`).join("\n") : "- Not recorded");

  lines.push("", "### Commits Since Base");
  lines.push(metadata.commits.length > 0 ? metadata.commits.map((commit) => `- ${commit}`).join("\n") : "- None detected");

  lines.push("", "### Changed Files Since Base");
  lines.push(metadata.changedFiles.length > 0 ? metadata.changedFiles.map((file) => `- \`${file}\``).join("\n") : "- None detected");

  if (String(extraDetails || "").trim()) {
    lines.push("", "### Operator Notes", String(extraDetails).trim());
  }

  return lines.join("\n");
}

function collectProjectEvidence(projectRoot) {
  const root = resolve(projectRoot || process.cwd());
  if (!commandExists("git")) return emptyEvidence();
  const repoCheck = run("git", ["-C", root, "rev-parse", "--show-toplevel"]);
  if (repoCheck.status !== 0) return emptyEvidence();
  const repoRoot = repoCheck.stdout.trim() || root;
  const numstat = run("git", ["-C", repoRoot, "diff", "HEAD", "--numstat"]).stdout.trim().split("\n").filter(Boolean);
  const rawDiff = run("git", ["-C", repoRoot, "diff", "HEAD"]).stdout;
  const diffLines = rawDiff.split("\n");
  const untracked = run("git", ["-C", repoRoot, "ls-files", "--others", "--exclude-standard"]).stdout.trim().split("\n").filter(Boolean);
  const recentCommits = run("git", ["-C", repoRoot, "log", "--since=1 hour ago", "--format=%h %s"]).stdout.trim().split("\n").filter(Boolean);
  const status = run("git", ["-C", repoRoot, "status", "--short"]).stdout.trim().split("\n").filter(Boolean);
  return {
    gitAvailable: true,
    repoRoot,
    status,
    numstat,
    untracked,
    recentCommits,
    diffExcerpt: diffLines.slice(0, 300).join("\n").trim(),
    diffTruncated: diffLines.length > 300,
  };
}

function emptyEvidence() {
  return {
    gitAvailable: false,
    repoRoot: "",
    status: [],
    numstat: [],
    untracked: [],
    recentCommits: [],
    diffExcerpt: "",
    diffTruncated: false,
  };
}

function normalizeAddTarget(setupState, relativeDir, category) {
  if (relativeDir) return normalizeVaultRelativePath(relativeDir);
  if (category) return `작업기록/${mapWorkCategory(category)}`;
  return `작업기록/세션기록`;
}

function assertNotReservedMetadataPath(relativePath) {
  const normalized = normalizeVaultRelativePath(relativePath);
  if (
    normalized === ".git" ||
    normalized === ".obsidian" ||
    normalized === ".mnemo-vault" ||
    normalized.startsWith(".git/") ||
    normalized.startsWith(".obsidian/") ||
    normalized.startsWith(".mnemo-vault/")
  ) {
    throw new Error(`reserved metadata paths are not allowed: ${normalized}`);
  }
}

function requireCompleteSetup(setupState) {
  if (setupState.status !== "complete") {
    throw new Error(`setup-state status is ${setupState.status}`);
  }
}

async function maybeCommitPaths(vaultPath, relativePaths, commitMessage) {
  const inspection = inspectGitRepository(vaultPath, relativePaths);
  if (!inspection.isGitRepo) {
    return {
      attempted: false,
      committed: false,
      reason: "vault is not a git repository",
    };
  }

  if (inspection.unsafePaths.length > 0) {
    return {
      attempted: false,
      committed: false,
      reason: `skipped commit because unrelated git paths are dirty or staged: ${inspection.unsafePaths.join(", ")}`,
    };
  }

  const add = run("git", ["-C", vaultPath, "add", "--", ...relativePaths]);
  if (add.status !== 0) {
    return {
      attempted: true,
      committed: false,
      reason: add.stderr || add.stdout,
    };
  }

  const commit = run("git", ["-C", vaultPath, "commit", "-m", commitMessage]);
  if (commit.status !== 0) {
    return {
      attempted: true,
      committed: false,
      reason: commit.stderr || commit.stdout,
    };
  }

  const verify = run("git", ["-C", vaultPath, "diff", "--cached", "--name-only", "--", ...relativePaths]);
  return {
    attempted: true,
    committed: true,
    commit: run("git", ["-C", vaultPath, "rev-parse", "--short", "HEAD"]).stdout.trim(),
    indexClear: verify.stdout.trim().length === 0,
  };
}

function inspectGitRepository(vaultPath, allowedRelativePaths = []) {
  if (!commandExists("git")) {
    return { available: false, isGitRepo: false, unsafePaths: [], status: [] };
  }
  const repoCheck = run("git", ["-C", vaultPath, "rev-parse", "--is-inside-work-tree"]);
  if (repoCheck.status !== 0) {
    return { available: true, isGitRepo: false, unsafePaths: [], status: [] };
  }
  const status = run("git", ["-C", vaultPath, "-c", "core.quotepath=false", "status", "--porcelain=v1", "--untracked-files=all"]);
  const unsafePaths = collectUnsafeGitPaths(status.stdout, allowedRelativePaths);
  return {
    available: true,
    isGitRepo: true,
    unsafePaths,
    status: status.stdout.trim().split("\n").filter(Boolean),
  };
}

function collectUnsafeGitPaths(statusOutput, allowedRelativePaths) {
  const allowed = new Set(allowedRelativePaths);
  const unsafe = [];
  for (const line of statusOutput.split("\n")) {
    if (!line.trim()) continue;
    for (const path of parseGitStatusPaths(line)) {
      if (!allowed.has(path)) unsafe.push(path);
    }
  }
  return uniqueValues(unsafe);
}

function extractStatusPaths(statusLines) {
  return uniqueValues(statusLines.flatMap((line) => parseGitStatusPaths(line)));
}

function parseGitStatusPaths(line) {
  const raw = line.slice(3).trim();
  if (!raw) return [];
  if (raw.includes(" -> ")) {
    const [from, to] = raw.split(" -> ");
    return [decodeGitPath(from), decodeGitPath(to)];
  }
  return [decodeGitPath(raw)];
}

function decodeGitPath(value) {
  const trimmed = value.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed.slice(1, -1).replace(/\\"/g, '"');
    }
  }
  return trimmed;
}

function commandExists(command) {
  return spawnSync(command, ["--version"], { stdio: "ignore" }).status === 0;
}

function run(command, commandArgs) {
  const result = spawnSync(command, commandArgs, { encoding: "utf8" });
  return {
    status: result.status ?? 1,
    stdout: result.stdout || "",
    stderr: result.stderr || "",
  };
}

function printJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}
