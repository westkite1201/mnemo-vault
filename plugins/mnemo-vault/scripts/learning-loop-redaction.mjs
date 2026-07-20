import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_PERSISTED_TEXT_LENGTH = 240;
const REDACTION_POLICY_SCHEMA = "mnemo-vault/redaction-rules/v1";
const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const defaultConfigPath = join(scriptDirectory, "..", "config", "redaction-rules.json");
const validatedPolicyRules = new WeakMap();

export async function loadRedactionPolicy({ configPath = defaultConfigPath } = {}) {
  let parsed;
  try {
    parsed = JSON.parse(await readFile(configPath, "utf8"));
  } catch (error) {
    throw new Error(`redaction policy could not be loaded: ${error.message}`);
  }

  if (!parsed || Array.isArray(parsed) || typeof parsed !== "object" || parsed.schema !== REDACTION_POLICY_SCHEMA || !Array.isArray(parsed.rules)) {
    throw new Error("redaction policy is malformed: expected schema and rules array");
  }

  const rules = parsed.rules.map((rule, index) => compileRule(rule, index));
  if (!rules.some((rule) => rule.autoApply)) {
    throw new Error("redaction policy is malformed: at least one active rule is required");
  }
  const policy = { configPath, rules };
  validatedPolicyRules.set(policy, rules);
  return policy;
}

export async function redactForLearningLoop(value, { policy, configPath } = {}) {
  const activePolicy = policy || await loadRedactionPolicy({ configPath });
  const rules = validatedPolicyRules.get(activePolicy);
  if (!rules) throw new Error("redaction policy must be loaded by loadRedactionPolicy");
  let text = removeControls(String(value ?? ""));
  let redactedCount = 0;
  let redactionSkipped = 0;
  const categories = new Set();

  for (const rule of rules) {
    const matches = text.match(rule.regex);
    if (!matches || matches.length === 0) continue;
    if (!rule.autoApply) {
      redactionSkipped += matches.length;
      continue;
    }
    text = text.replace(rule.regex, () => rule.mask);
    redactedCount += matches.length;
    categories.add(rule.category);
  }

  return {
    text: text.slice(0, MAX_PERSISTED_TEXT_LENGTH),
    redactedCount,
    redactedCategories: [...categories].sort(),
    redactionSkipped,
  };
}

export const redactLearningLoopText = redactForLearningLoop;

function compileRule(rule, index) {
  if (!rule || Array.isArray(rule) || typeof rule !== "object" || typeof rule.pattern !== "string" || rule.pattern.length === 0) {
    throw new Error(`redaction policy is malformed: rule ${index + 1} has no pattern`);
  }

  const autoApply = rule.auto_apply === true;
  let regex;
  try {
    regex = new RegExp(rule.pattern, "g");
  } catch (error) {
    if (autoApply) {
      throw new Error(`redaction policy is invalid: active rule ${rule.id || index + 1} has an invalid regex (${error.message})`);
    }
    return {
      autoApply: false,
      category: safeCategory(rule.category),
      mask: "",
      regex: /$^/g,
    };
  }

  return {
    autoApply,
    category: safeCategory(rule.category),
    mask: removeControls(typeof rule.mask === "string" && rule.mask.length > 0 ? rule.mask : `<REDACTED:${rule.id || "secret"}>`),
    regex,
  };
}

function safeCategory(category) {
  return typeof category === "string" && category.length > 0 ? category : "uncategorized";
}

function removeControls(value) {
  return value.replace(/[\u0000-\u001F\u007F-\u009F]/g, "");
}
