export const VALID_RULE_OPERATORS = new Set([
  "equals",
  "notEquals",
  "contains",
  "greaterThan",
  "lessThan",
]);

export type RuleTarget = "elements" | "types" | "materials";

export const VALID_RULE_TARGETS = new Set<string>([
  "elements",
  "types",
  "materials",
]);

export type RuleImportErrorCode =
  | "INVALID_JSON"
  | "NOT_ARRAY"
  | "EMPTY_RULES"
  | "INVALID_RULE";

export class RuleImportError extends Error {
  constructor(
    public readonly code: RuleImportErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "RuleImportError";
  }
}

export interface ValidatedRuleCondition {
  property: string;
  operator: string;
  value: string | number | boolean;
}

export interface ValidatedRule {
  id: string;
  name: string;
  description: string;
  conditions: ValidatedRuleCondition[];
  matchType?: "all" | "any";
  target?: RuleTarget;
  classificationCode: string;
  active: boolean;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeRuleId(raw: unknown, index: number): string {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return String(raw);
  }
  if (typeof raw === "string" && raw.trim().length > 0) {
    return raw;
  }
  throw new RuleImportError(
    "INVALID_RULE",
    `Rule at index ${index} is missing a valid id`,
  );
}

/**
 * Validates and normalizes imported rules (shared by JSON and Excel import).
 * Rejects empty lists, malformed rules, empty condition lists, and unsupported
 * operators; keeps the first occurrence of duplicate IDs and assigns unique
 * string IDs to later duplicates.
 */
export function validateImportedRules(entries: unknown): ValidatedRule[] {
  if (!Array.isArray(entries)) {
    throw new RuleImportError("NOT_ARRAY", "Rules must be an array");
  }

  if (entries.length === 0) {
    throw new RuleImportError("EMPTY_RULES", "The file contains no rules");
  }

  const validated: ValidatedRule[] = entries.map((entry, index) => {
    if (!isPlainObject(entry)) {
      throw new RuleImportError(
        "INVALID_RULE",
        `Rule at index ${index} must be an object`,
      );
    }

    const id = normalizeRuleId(entry.id, index);

    if (typeof entry.name !== "string") {
      throw new RuleImportError(
        "INVALID_RULE",
        `Rule at index ${index} must have a string name`,
      );
    }

    if (
      entry.description !== undefined &&
      typeof entry.description !== "string"
    ) {
      throw new RuleImportError(
        "INVALID_RULE",
        `Rule at index ${index} has a non-string description`,
      );
    }

    if (typeof entry.classificationCode !== "string") {
      throw new RuleImportError(
        "INVALID_RULE",
        `Rule at index ${index} must have a string classificationCode`,
      );
    }

    if (entry.active !== undefined && typeof entry.active !== "boolean") {
      throw new RuleImportError(
        "INVALID_RULE",
        `Rule at index ${index} has a non-boolean active flag`,
      );
    }

    if (
      entry.matchType !== undefined &&
      entry.matchType !== "all" &&
      entry.matchType !== "any"
    ) {
      throw new RuleImportError(
        "INVALID_RULE",
        `Rule at index ${index} has an invalid matchType`,
      );
    }

    if (
      entry.target !== undefined &&
      (typeof entry.target !== "string" || !VALID_RULE_TARGETS.has(entry.target))
    ) {
      throw new RuleImportError(
        "INVALID_RULE",
        `Rule at index ${index} has an invalid target`,
      );
    }

    if (!Array.isArray(entry.conditions) || entry.conditions.length === 0) {
      throw new RuleImportError(
        "INVALID_RULE",
        `Rule at index ${index} must have at least one condition`,
      );
    }

    const conditions: ValidatedRuleCondition[] = entry.conditions.map(
      (cond, condIndex) => {
        if (!isPlainObject(cond)) {
          throw new RuleImportError(
            "INVALID_RULE",
            `Condition ${condIndex} of rule ${index} must be an object`,
          );
        }
        if (
          typeof cond.property !== "string" ||
          cond.property.trim().length === 0
        ) {
          throw new RuleImportError(
            "INVALID_RULE",
            `Condition ${condIndex} of rule ${index} is missing a property`,
          );
        }
        if (
          typeof cond.operator !== "string" ||
          !VALID_RULE_OPERATORS.has(cond.operator)
        ) {
          throw new RuleImportError(
            "INVALID_RULE",
            `Condition ${condIndex} of rule ${index} has an unsupported operator`,
          );
        }
        if (
          typeof cond.value !== "string" &&
          typeof cond.value !== "number" &&
          typeof cond.value !== "boolean"
        ) {
          throw new RuleImportError(
            "INVALID_RULE",
            `Condition ${condIndex} of rule ${index} must have a string, number, or boolean value`,
          );
        }
        return {
          property: cond.property,
          operator: cond.operator,
          value: cond.value,
        };
      },
    );

    const rule: ValidatedRule = {
      id,
      name: entry.name,
      description: entry.description ?? "",
      conditions,
      classificationCode: entry.classificationCode,
      active: entry.active ?? true,
    };
    if (entry.matchType !== undefined) {
      rule.matchType = entry.matchType;
    }
    if (entry.target !== undefined) {
      rule.target = entry.target as RuleTarget;
    }
    return rule;
  });

  // Keep the first occurrence of each ID; give later duplicates unique IDs
  // without colliding with any other ID present in the file.
  const reservedIds = new Set(validated.map((r) => r.id));
  const seenIds = new Set<string>();
  for (const rule of validated) {
    if (!seenIds.has(rule.id)) {
      seenIds.add(rule.id);
      continue;
    }
    let suffix = 2;
    let candidate = `${rule.id}-${suffix}`;
    while (reservedIds.has(candidate)) {
      suffix++;
      candidate = `${rule.id}-${suffix}`;
    }
    rule.id = candidate;
    reservedIds.add(candidate);
    seenIds.add(candidate);
  }

  return validated;
}

/**
 * Parses and validates rules imported from a JSON string before they replace
 * existing state. Throws `RuleImportError` on invalid syntax, empty list, or shape.
 */
export function parseRulesFromJson(json: string): ValidatedRule[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new RuleImportError("INVALID_JSON", `Invalid JSON: ${detail}`);
  }

  return validateImportedRules(parsed);
}
