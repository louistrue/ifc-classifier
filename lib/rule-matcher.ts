import { isModelClosedError } from "../services/ifc-parser-client";
import type { ParsedElementProperties } from "../services/ifc-properties";

export interface RuleConditionLike {
  property: string;
  operator: string;
  value: string | number | boolean;
}

export interface RuleElementLike {
  expressID?: number;
  type: string;
}

export interface RuleCandidateInput {
  conditions: RuleConditionLike[];
  matchType?: "all" | "any";
}

/**
 * Returns the upper-cased IFC class names a rule can possibly match, or `null`
 * when the rule must be evaluated against all objects of the model.
 */
export function candidateClassesForRule(
  rule: RuleCandidateInput,
): string[] | null {
  if (rule.conditions.length === 0) return null;

  const matchType = rule.matchType ?? "all";
  const classes = new Set<string>();

  if (matchType === "any") {
    for (const condition of rule.conditions) {
      if (
        condition.property !== "Ifc Class" ||
        condition.operator !== "equals"
      ) {
        return null;
      }
      classes.add(String(condition.value).toUpperCase());
    }
    return Array.from(classes);
  }

  for (const condition of rule.conditions) {
    if (
      condition.property === "Ifc Class" &&
      condition.operator === "equals"
    ) {
      classes.add(String(condition.value).toUpperCase());
    }
  }
  return classes.size > 0 ? Array.from(classes) : null;
}

const MATERIAL_GROUPS = [
  "material",
  "layerset",
  "materiallist",
  "material properties",
  "materialinfo",
];

function unwrapValue(value: unknown): unknown {
  if (typeof value === "object" && value !== null && "value" in value) {
    return (value as { value: unknown }).value;
  }
  return value;
}

function convertToBoolean(val: unknown): boolean | undefined {
  if (typeof val === "boolean") return val;
  if (typeof val === "number") {
    if (val === 1) return true;
    if (val === 0) return false;
  }
  if (typeof val === "string") {
    if (["true", "yes", "1"].includes(val)) return true;
    if (["false", "no", "0"].includes(val)) return false;
  }
  return undefined;
}

/**
 * Resolves a rule condition property for an element.
 * Returns `{ valid: false }` for malformed dotted property names.
 */
export function resolveConditionValue(
  property: string,
  element: RuleElementLike,
  itemProps: ParsedElementProperties | null,
): { valid: boolean; value: unknown } {
  if (property === "Ifc Class") {
    return { valid: true, value: element.type };
  }

  if (!itemProps) {
    return { valid: false, value: undefined };
  }

  if (property === "Type Name") {
    return { valid: true, value: itemProps.typeName };
  }

  if (property.includes(".")) {
    const [psetName, propName] = property.split(".");
    if (!psetName || !propName) {
      return { valid: false, value: undefined };
    }

    const propertySets = itemProps.propertySets || {};
    let candidate: unknown = propertySets[psetName]?.[propName];

    // Type-derived property sets carry a "(from Type: …)" suffix
    if (candidate === undefined) {
      for (const [groupName, groupProps] of Object.entries(propertySets)) {
        if (
          groupName === psetName ||
          groupName.startsWith(psetName + " (from Type:")
        ) {
          const val = (groupProps as Record<string, unknown> | undefined)?.[propName];
          if (val !== undefined) {
            candidate = val;
            break;
          }
        }
      }
    }

    if (candidate === undefined) {
      const lowerPset = psetName.toLowerCase();
      if (MATERIAL_GROUPS.includes(lowerPset)) {
        for (const [groupName, groupProps] of Object.entries(propertySets)) {
          const gLower = groupName.toLowerCase();
          if (MATERIAL_GROUPS.some((prefix) => gLower.startsWith(prefix))) {
            const val = (groupProps as Record<string, unknown> | undefined)?.[propName];
            if (val !== undefined) {
              candidate = val;
              break;
            }
          }
        }
      }
    }

    return {
      valid: true,
      value: candidate !== undefined ? unwrapValue(candidate) : undefined,
    };
  }

  // Direct occurrence attributes (ObjectType stays literal without falling back to typeName)
  const attributes =
    itemProps.attributes || itemProps.propertySets?.["Element Attributes"];
  if (attributes && attributes[property] !== undefined) {
    return { valid: true, value: unwrapValue(attributes[property]) };
  }
  const nodeProp = (element as unknown as Record<string, unknown>)[property];
  if (nodeProp) {
    if (
      typeof nodeProp === "object" &&
      nodeProp !== null &&
      Object.prototype.hasOwnProperty.call(nodeProp, "value")
    ) {
      return { valid: true, value: (nodeProp as { value: unknown }).value };
    }
    return { valid: true, value: nodeProp };
  }

  return { valid: true, value: undefined };
}

/**
 * Evaluates a single operator comparison.
 * Returns `null` when the operator is not supported.
 */
export function evaluateConditionOperator(
  property: string,
  elementValue: unknown,
  operator: string,
  ruleValue: unknown,
): boolean | null {
  const normElementValue =
    property === "Ifc Class"
      ? typeof elementValue === "string"
        ? elementValue.toUpperCase()
        : elementValue
      : typeof elementValue === "string"
        ? elementValue.toLowerCase()
        : elementValue;
  const normRuleValue =
    property === "Ifc Class"
      ? typeof ruleValue === "string"
        ? ruleValue.toUpperCase()
        : ruleValue
      : typeof ruleValue === "string"
        ? ruleValue.toLowerCase()
        : ruleValue;

  const valFromElement = convertToBoolean(normElementValue);
  const valFromRule = convertToBoolean(normRuleValue);

  switch (operator) {
    case "equals":
      if (valFromElement !== undefined && valFromRule !== undefined) {
        return valFromElement === valFromRule;
      }
      if (valFromElement !== undefined || valFromRule !== undefined) {
        return false;
      }
      return normElementValue === normRuleValue;

    case "notEquals":
      if (valFromElement !== undefined && valFromRule !== undefined) {
        return valFromElement !== valFromRule;
      }
      if (valFromElement !== undefined || valFromRule !== undefined) {
        return true;
      }
      return normElementValue !== normRuleValue;

    case "contains":
      return (
        typeof normElementValue === "string" &&
        typeof normRuleValue === "string" &&
        normElementValue.includes(normRuleValue)
      );

    case "greaterThan": {
      const numElementValue = parseFloat(String(normElementValue));
      const numRuleValue = parseFloat(String(normRuleValue));
      return (
        !isNaN(numElementValue) &&
        !isNaN(numRuleValue) &&
        numElementValue > numRuleValue
      );
    }

    case "lessThan": {
      const numElementValue = parseFloat(String(normElementValue));
      const numRuleValue = parseFloat(String(normRuleValue));
      return (
        !isNaN(numElementValue) &&
        !isNaN(numRuleValue) &&
        numElementValue < numRuleValue
      );
    }

    default:
      return null;
  }
}

/**
 * Checks whether an element satisfies a list of rule conditions.
 * Properties are loaded lazily at most once per element and skipped for "Ifc Class".
 */
export async function matchesRuleConditions(
  element: RuleElementLike,
  conditions: RuleConditionLike[],
  matchType: "all" | "any",
  getProperties: () => Promise<ParsedElementProperties | null>,
): Promise<boolean> {
  let itemProps: ParsedElementProperties | null = null;
  let propsLoaded = false;

  for (const condition of conditions) {
    if (condition.property !== "Ifc Class" && !propsLoaded) {
      propsLoaded = true;
      try {
        itemProps = await getProperties();
      } catch (e) {
        if (!isModelClosedError(e)) {
          console.warn(
            `Error fetching element properties for ${element.expressID}:`,
            e,
          );
        }
        return false;
      }
      if (!itemProps) {
        console.warn(
          `No properties available for ${element.expressID} to check ${condition.property}`,
        );
        return false;
      }
    }

    const resolved = resolveConditionValue(
      condition.property,
      element,
      itemProps,
    );
    if (!resolved.valid) {
      console.warn("Invalid Pset property format:", condition.property);
      return false;
    }

    const conditionMet = evaluateConditionOperator(
      condition.property,
      resolved.value,
      condition.operator,
      condition.value,
    );
    if (conditionMet === null) {
      console.warn("Unsupported operator:", condition.operator);
      return false;
    }

    if (matchType === "all") {
      if (!conditionMet) return false;
    } else if (conditionMet) {
      return true;
    }
  }

  return matchType === "all";
}
