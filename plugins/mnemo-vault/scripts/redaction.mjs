import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const REDACTION_POLICY_SCHEMA = "mnemo-vault/redaction-rules/v1";

export class RedactionPolicyError extends Error {
  constructor(message, options = {}) {
    super(message, options);
    this.name = "RedactionPolicyError";
  }
}

export async function loadBundledRedactor(moduleUrl = import.meta.url) {
  const rulesPath = fileURLToPath(new URL("../config/redaction-rules.json", moduleUrl));
  return await loadRedactorFromFile(rulesPath);
}

export async function loadRedactorFromFile(rulesPath) {
  let source;
  try {
    source = await readFile(rulesPath, "utf8");
  } catch (error) {
    throw new RedactionPolicyError(`unable to read redaction policy: ${rulesPath}`, { cause: error });
  }

  let policy;
  try {
    policy = JSON.parse(source);
  } catch (error) {
    throw new RedactionPolicyError(`invalid redaction policy JSON: ${rulesPath}`, { cause: error });
  }

  const rules = validatePolicy(policy, rulesPath);
  const compiled = rules.map((rule) => {
    try {
      return {
        ...rule,
        regex: new RegExp(rule.pattern, "g"),
        shouldApply: rule.auto_apply === true,
      };
    } catch (error) {
      throw new RedactionPolicyError(`invalid regular expression in redaction rule ${rule.id}: ${rulesPath}`, { cause: error });
    }
  });

  return createRedactor(compiled, rulesPath);
}

export function redactJsonValue(redactor, value) {
  if (typeof value === "string") return redactor.apply(value);
  if (Array.isArray(value)) return value.map((item) => redactJsonValue(redactor, item));
  if (isPlainObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, nested]) => [key, redactJsonValue(redactor, nested)]));
  }
  return value;
}

function validatePolicy(policy, rulesPath) {
  if (!isPlainObject(policy) || policy.schema !== REDACTION_POLICY_SCHEMA || !Array.isArray(policy.rules)) {
    throw new RedactionPolicyError(`invalid redaction policy schema: ${rulesPath}`);
  }

  return policy.rules.map((rule, index) => {
    if (
      !isPlainObject(rule) ||
      typeof rule.id !== "string" ||
      rule.id.length === 0 ||
      typeof rule.pattern !== "string" ||
      typeof rule.mask !== "string" ||
      typeof rule.confidence !== "number" ||
      !Number.isFinite(rule.confidence) ||
      typeof rule.auto_apply !== "boolean" ||
      typeof rule.category !== "string" ||
      rule.category.length === 0
    ) {
      throw new RedactionPolicyError(`invalid redaction rule at index ${index}: ${rulesPath}`);
    }
    return rule;
  });
}

function createRedactor(compiled, rulesPath) {
  const stats = {
    rulesPath,
    warning: "",
    redactedCount: 0,
    redactedCategories: new Set(),
    redactionSkipped: 0,
    appliedRules: new Map(),
  };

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

function isPlainObject(value) {
  if (!value || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
