export const VALID_RULE_OPERATORS = new Set([
  "equals",
  "notEquals",
  "contains",
  "greaterThan",
  "lessThan",
]);

export type RuleImportErrorCode =
  | "INVALID_JSON"
  | "NOT_ARRAY"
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
  classificationCode: string;
  active: boolean;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Parses and validates rules imported from a JSON string before they replace
 * existing state. Throws `RuleImportError` on invalid syntax or shape.
 */
export function parseRulesFromJson(json: string): ValidatedRule[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new RuleImportError("INVALID_JSON", `Invalid JSON: ${detail}`);
  }

  if (!Array.isArray(parsed)) {
    throw new RuleImportError("NOT_ARRAY", "Rules JSON must be an array");
  }

  return parsed.map((entry, index) => {
    if (!isPlainObject(entry)) {
      throw new RuleImportError(
        "INVALID_RULE",
        `Rule at index ${index} must be an object`,
      );
    }

    if (typeof entry.id !== "string" || entry.id.trim().length === 0) {
      throw new RuleImportError(
        "INVALID_RULE",
        `Rule at index ${index} is missing a valid id`,
      );
    }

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

    if (!Array.isArray(entry.conditions)) {
      throw new RuleImportError(
        "INVALID_RULE",
        `Rule at index ${index} must have a conditions array`,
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
      id: entry.id,
      name: entry.name,
      description: entry.description ?? "",
      conditions,
      classificationCode: entry.classificationCode,
      active: entry.active ?? true,
    };
    if (entry.matchType !== undefined) {
      rule.matchType = entry.matchType;
    }
    return rule;
  });
}
