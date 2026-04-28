#!/usr/bin/env node
/**
 * recall-eval/eval.mjs
 *
 * Recall quality evaluation harness.
 *
 * Reads gold-queries.json, executes each query against the configured recall
 * mechanism (grep / catalog / ranked), and computes precision@5, recall@5, MRR.
 *
 * Output: results-{timestamp}.json with per-query and aggregate metrics.
 *
 * Usage:
 *   node eval.mjs --vault "$OBSIDIAN_VAULT" --mode grep
 *   node eval.mjs --vault "$OBSIDIAN_VAULT" --mode catalog
 *   node eval.mjs --vault "$OBSIDIAN_VAULT" --mode ranked
 *   node eval.mjs --vault "$OBSIDIAN_VAULT" --mode grep --queries-file custom.json
 */

import { readFile, writeFile, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TOP_K = 5;

const args = parseArgs(process.argv.slice(2));

main().catch((err) => {
  printJson({ status: "failed", error: err.message });
  process.exit(1);
});

async function main() {
  if (!args.vault) {
    throw new Error("--vault is required");
  }
  if (!await pathExists(args.vault)) {
    throw new Error(`vault directory not found: ${args.vault}`);
  }

  const queriesFile = args.queriesFile || join(__dirname, "gold-queries.json");
  const queries = JSON.parse(await readFile(queriesFile, "utf-8")).queries;

  const mode = args.mode || "grep";
  if (!["grep", "catalog", "ranked"].includes(mode)) {
    throw new Error(`unknown mode: ${mode}. use grep | catalog | ranked`);
  }

  const results = [];
  for (const q of queries) {
    const recallResult = await executeRecall(q.query, args.vault, mode);
    const metrics = computeMetrics(q, recallResult);
    results.push({
      id: q.id,
      category: q.category,
      query: q.query,
      expected_notes: q.expected_notes,
      expected_min_rank: q.expected_min_rank,
      retrieved_top_k: recallResult.slice(0, TOP_K),
      ...metrics,
    });
  }

  const aggregate = aggregateMetrics(results);
  const output = {
    schema: "mnemo-vault/recall-eval/results/v1",
    timestamp: new Date().toISOString(),
    vault: args.vault,
    mode,
    total_queries: queries.length,
    aggregate,
    by_category: byCategoryMetrics(results),
    per_query: results,
  };

  if (args.outFile) {
    await writeFile(args.outFile, JSON.stringify(output, null, 2));
    console.error(`Results written to ${args.outFile}`);
  }
  printJson(output);
}

/**
 * Execute a recall query using the specified mode.
 * Returns an array of vault-relative paths in ranked order.
 */
async function executeRecall(query, vaultPath, mode) {
  if (mode === "grep") {
    return await executeGrepRecall(query, vaultPath);
  }
  if (mode === "catalog") {
    return await executeCatalogRecall(query, vaultPath);
  }
  if (mode === "ranked") {
    return await executeRankedRecall(query, vaultPath);
  }
  return [];
}

async function executeGrepRecall(query, vaultPath, limit = TOP_K) {
  const keywords = extractKeywords(query);
  if (keywords.length === 0) return [];
  const pattern = keywords.join("|");

  return new Promise((resolveFn) => {
    const proc = spawn("grep", [
      "-ril",
      "-E",
      pattern,
      vaultPath,
      "--include=*.md",
    ]);
    let stdout = "";
    proc.stdout.on("data", (chunk) => (stdout += chunk));
    proc.on("close", () => {
      const matches = stdout
        .split("\n")
        .filter((l) => l.trim())
        .map((l) => l.replace(vaultPath + "/", "").replace(vaultPath, ""))
        .slice(0, limit);
      resolveFn(matches);
    });
    proc.on("error", () => resolveFn([]));
  });
}

async function executeCatalogRecall(query, vaultPath, limit = TOP_K) {
  const catalogPath = join(vaultPath, ".mnemo-vault", "session-catalog.json");
  if (!await pathExists(catalogPath)) return [];

  try {
    const catalog = JSON.parse(await readFile(catalogPath, "utf-8"));
    const sessions = catalog.sessions || [];
    const keywords = extractKeywords(query);

    const scored = sessions
      .filter((s) => s.documentPath)
      .map((s) => {
        const haystack = [
          s.firstUserMessage || "",
          s.topic || "",
          (s.toolsUsed || []).join(" "),
        ].join(" ").toLowerCase();
        let score = 0;
        for (const kw of keywords) {
          if (haystack.includes(kw.toLowerCase())) score += 1;
        }
        return { path: s.documentPath, score };
      })
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    return scored.map((s) => s.path);
  } catch {
    return [];
  }
}

async function executeRankedRecall(query, vaultPath) {
  const candidates = unique([
    ...(await executeGrepRecall(query, vaultPath, 25)),
    ...(await executeCatalogRecall(query, vaultPath, 25)),
  ]);
  if (candidates.length === 0) return [];

  const keywords = extractKeywords(query);
  const phrase = query.trim().toLowerCase();
  const scored = [];
  for (const path of candidates) {
    try {
      const content = await readFile(join(vaultPath, path), "utf-8");
      const frontmatter = extractFrontmatter(content).toLowerCase();
      const heading = extractHeading(content).toLowerCase();
      const body = content.toLowerCase();
      let score = 0;
      if (phrase && body.includes(phrase)) score += 12;
      for (const keyword of keywords) {
        if (path.toLowerCase().includes(keyword)) score += 7;
        if (frontmatter.includes(keyword)) score += 5;
        if (heading.includes(keyword)) score += 4;
        if (body.includes(keyword)) score += 2;
      }
      scored.push({ path, score });
    } catch {
      scored.push({ path, score: 0 });
    }
  }

  return scored
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
    .slice(0, TOP_K)
    .map((item) => item.path);
}

function extractFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return match ? match[1] : "";
}

function extractHeading(content) {
  const match = content.match(/^#\s+(.+)$/m);
  return match ? match[1] : "";
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

/**
 * Extract keywords from a Korean/English query.
 * Strips stopwords, splits on whitespace and common Korean particles.
 */
function extractKeywords(query) {
  const stopwords = new Set([
    "어떻게", "했지", "했더라", "하지", "했나", "했어", "했었나",
    "어떤", "뭐", "뭘", "뭐였지", "뭐였더라",
    "전에", "지난", "지난주", "오늘", "어제", "최근",
    "관련", "이거", "그거", "저거", "이게",
    "어디", "왜", "언제", "누가",
    "the", "a", "an", "is", "was", "we", "did", "how", "what", "when", "where",
  ]);
  return query
    .replace(/[?.,!]/g, " ")
    .split(/[\s은는이가을를도에서의로]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !stopwords.has(w.toLowerCase()));
}

function computeMetrics(query, retrieved) {
  const expected = new Set(query.expected_notes);
  const top5 = retrieved.slice(0, TOP_K);

  if (expected.size === 0) {
    // Negative case: success = no relevant results
    return {
      precision_at_5: top5.length === 0 ? 1 : 0,
      recall_at_5: 1, // always 1 for negative case
      mrr: top5.length === 0 ? 1 : 0,
      passed_min_rank: top5.length === 0,
      negative_case: true,
    };
  }

  const hits = top5.filter((r) => expected.has(r));
  const precision = top5.length > 0 ? hits.length / top5.length : 0;
  const recall = expected.size > 0 ? hits.length / expected.size : 0;

  let firstRank = 0;
  for (let i = 0; i < top5.length; i++) {
    if (expected.has(top5[i])) {
      firstRank = i + 1;
      break;
    }
  }
  const mrr = firstRank > 0 ? 1 / firstRank : 0;

  const passedMinRank = query.expected_min_rank == null
    ? true
    : firstRank > 0 && firstRank <= query.expected_min_rank;

  return {
    precision_at_5: precision,
    recall_at_5: recall,
    mrr,
    first_rank: firstRank,
    passed_min_rank: passedMinRank,
    hits: hits.length,
    expected_count: expected.size,
    negative_case: false,
  };
}

function aggregateMetrics(results) {
  const n = results.length;
  if (n === 0) return null;
  const sum = (arr, key) => arr.reduce((a, r) => a + (r[key] || 0), 0);
  const passed = results.filter((r) => r.passed_min_rank).length;

  return {
    n,
    precision_at_5_mean: sum(results, "precision_at_5") / n,
    recall_at_5_mean: sum(results, "recall_at_5") / n,
    mrr_mean: sum(results, "mrr") / n,
    pass_rate: passed / n,
    passed,
    failed: n - passed,
  };
}

function byCategoryMetrics(results) {
  const byCat = {};
  for (const r of results) {
    if (!byCat[r.category]) {
      byCat[r.category] = { count: 0, passed: 0, mrr_sum: 0 };
    }
    byCat[r.category].count += 1;
    byCat[r.category].passed += r.passed_min_rank ? 1 : 0;
    byCat[r.category].mrr_sum += r.mrr;
  }
  for (const cat of Object.keys(byCat)) {
    const e = byCat[cat];
    byCat[cat] = {
      count: e.count,
      pass_rate: e.passed / e.count,
      mrr_mean: e.mrr_sum / e.count,
    };
  }
  return byCat;
}

function parseArgs(argv) {
  const result = { vault: "", mode: "grep", queriesFile: "", outFile: "" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--vault") result.vault = argv[++i];
    else if (a === "--mode") result.mode = argv[++i];
    else if (a === "--queries-file") result.queriesFile = argv[++i];
    else if (a === "--out") result.outFile = argv[++i];
  }
  return result;
}

async function pathExists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

function printJson(obj) {
  console.log(JSON.stringify(obj, null, 2));
}
