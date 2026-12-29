import type { ModelElement } from "../services/ifc-parser";
import { isModelClosedError } from "../services/ifc-parser-client";
import type { ParsedElementProperties } from "../services/ifc-properties";
import type { MaterialProperties, ModelMaterial } from "../services/material-index";
import type { ModelOccurrenceLookup } from "./expand-occurrences";
import type { RuleTarget } from "./rule-json";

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
  target?: RuleTarget;
}

export interface RuleCandidate {
  expressID: number;
  type: string;
  /** Present for IfcMaterial candidates so Name/Description/Category need no worker call. */
  material?: ModelMaterial;
}

export interface RuleCandidateSource {
  elementsOfClasses: (classes: string[]) => Promise<ModelElement[]>;
  objects: () => Promise<ModelElement[]>;
  objectIDs?: () => Promise<ReadonlySet<number>>;
  materials: () => Promise<ModelMaterial[]>;
  occurrenceLookup: () => Promise<ModelOccurrenceLookup>;
}

function collectObjectIDs(objects: ModelElement[]): ReadonlySet<number> {
  return new Set(objects.map((el) => el.expressID));
}

/** Share one object snapshot and its lazy membership index within a single model and rule run. */
export function createRuleObjectCache(loadObjects: RuleCandidateSource["objects"]) {
  let objectsPromise: Promise<ModelElement[]> | undefined;
  let idsPromise: Promise<ReadonlySet<number>> | undefined;
  const objects = () => (objectsPromise ??= loadObjects());
  return {
    objects,
    objectIDs: () => (idsPromise ??= objects().then(collectObjectIDs)),
  };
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

const MATERIAL_ATTRIBUTES = new Set(["Name", "Description", "Category"]);

/**
 * Selects the candidate objects for a rule in one model, respecting both
 * `rule.target` and class pre-filtering. Shared by Apply and Preview so both
 * evaluate the exact same set of objects.
 */
export async function candidatesForRule(
  rule: RuleCandidateInput,
  source: RuleCandidateSource,
): Promise<RuleCandidate[]> {
  const candidateClasses = candidateClassesForRule(rule);

  if (rule.target === "materials") {
    if (candidateClasses !== null && !candidateClasses.includes("IFCMATERIAL")) {
      return [];
    }
    const materials = await source.materials();
    return materials.map((material) => ({
      expressID: material.expressID,
      type: "IFCMATERIAL",
      material,
    }));
  }

  const base =
    candidateClasses !== null
      ? await source.elementsOfClasses(candidateClasses)
      : await source.objects();

  if (rule.target === undefined) {
    return base;
  }

  const lookup = await source.occurrenceLookup();
  if (rule.target === "types") {
    return base.filter((el) => lookup.types.has(el.expressID));
  }
  // target === "elements": occurrences only. A class filter can also name
  // entities that are no objects, such as IfcCartesianPoint.
  const objectIDs = source.objectIDs
    ? await source.objectIDs()
    : collectObjectIDs(await source.objects());
  return base.filter((el) => objectIDs.has(el.expressID) && !lookup.types.has(el.expressID));
}

/** Converts MaterialProperties into ParsedElementProperties for rule evaluation and ModelInfo. */
export function materialToParsedProperties(
  props: MaterialProperties,
): ParsedElementProperties {
  const attributes: Record<string, unknown> = {
    Name: props.name,
    ...(props.description !== undefined ? { Description: props.description } : {}),
    ...(props.category !== undefined ? { Category: props.category } : {}),
  };
  return {
    modelID: props.modelID,
    expressID: props.expressID,
    ifcType: "IFCMATERIAL",
    attributes,
    propertySets: {
      "Element Attributes": attributes,
      ...props.propertySets,
    },
  };
}

/** Lightweight ParsedElementProperties from ModelMaterial metadata (no property sets). */
export function materialMetaToParsedProperties(
  modelID: number,
  material: ModelMaterial,
): ParsedElementProperties {
  return materialToParsedProperties({
    modelID,
    expressID: material.expressID,
    name: material.name,
    ...(material.description !== undefined ? { description: material.description } : {}),
    ...(material.category !== undefined ? { category: material.category } : {}),
    propertySets: {},
  });
}

/** True when any condition on a materials rule reads a dotted material property set. */
export function needsMaterialPropertySets(
  conditions: readonly RuleConditionLike[],
): boolean {
  return conditions.some((c) => c.property.includes("."));
}

/** True when a condition property does not exist on the given rule target. */
export function isInapplicableForTarget(
  property: string,
  target?: RuleTarget,
): boolean {
  // Only occurrences have an ObjectType
  if (target === "types") return property === "ObjectType";
  if (target !== "materials") return false;
  if (property === "Ifc Class" || property.includes(".")) return false;
  return !MATERIAL_ATTRIBUTES.has(property);
}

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
 * Resolves a rule condition property for an element, type, or material.
 * Returns `{ valid: false }` for malformed dotted property names and
 * `{ valid: true, value: undefined, inapplicable: true }` for properties that
 * make no sense on the rule's target.
 */
export function resolveConditionValue(
  property: string,
  element: RuleElementLike,
  itemProps: ParsedElementProperties | null,
  target?: RuleTarget,
): { valid: boolean; value: unknown; inapplicable?: boolean } {
  if (property === "Ifc Class") {
    return { valid: true, value: element.type };
  }

  if (isInapplicableForTarget(property, target)) {
    return { valid: true, value: undefined, inapplicable: true };
  }

  if (!itemProps) {
    return { valid: false, value: undefined };
  }

  if (property === "Type Name") {
    if (target === "types") {
      const attributes =
        itemProps.attributes || itemProps.propertySets?.["Element Attributes"];
      const rawName = attributes?.Name;
      return {
        valid: true,
        value: rawName !== undefined ? unwrapValue(rawName) : undefined,
      };
    }
    return { valid: true, value: itemProps.typeName };
  }

  if (property.includes(".")) {
    const dot = property.indexOf(".");
    const psetName = property.slice(0, dot);
    const propName = property.slice(dot + 1);
    if (!psetName || !propName) {
      return { valid: false, value: undefined };
    }

    const propertySets = itemProps.propertySets || {};
    let candidate: unknown = propertySets[psetName]?.[propName];

    // Type-derived property sets carry a "(from Type: …)" suffix
    if (candidate === undefined && target !== "materials") {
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

    if (candidate === undefined && target !== "materials") {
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

  // Direct attributes (ObjectType stays literal without falling back to typeName)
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
 * Checks whether an element, type, or material satisfies a list of rule conditions.
 * Properties are loaded lazily at most once per candidate and skipped for "Ifc Class"
 * and inapplicable conditions.
 */
export async function matchesRuleConditions(
  element: RuleElementLike,
  conditions: RuleConditionLike[],
  matchType: "all" | "any",
  getProperties: () => Promise<ParsedElementProperties | null>,
  target?: RuleTarget,
): Promise<boolean> {
  let itemProps: ParsedElementProperties | null = null;
  let propsLoaded = false;

  for (const condition of conditions) {
    if (isInapplicableForTarget(condition.property, target)) {
      if (matchType === "all") return false;
      continue;
    }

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
      target,
    );
    if (resolved.inapplicable) {
      if (matchType === "all") return false;
      continue;
    }
    if (!resolved.valid) {
      console.warn("Invalid Pset property format:", condition.property);
      if (matchType === "all") return false;
      continue;
    }

    const conditionMet = evaluateConditionOperator(
      condition.property,
      resolved.value,
      condition.operator,
      condition.value,
    );
    if (conditionMet === null) {
      console.warn("Unsupported operator:", condition.operator);
      if (matchType === "all") return false;
      continue;
    }

    if (matchType === "all") {
      if (!conditionMet) return false;
    } else if (conditionMet) {
      return true;
    }
  }

  return matchType === "all";
}
