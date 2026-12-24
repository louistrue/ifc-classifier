import type { ClassIndex, TypeGroup } from "../services/type-index";

export const NAME_OVERSCAN = 20;

export type InstanceLabel =
  | { kind: "named"; name: string; stepId: string }
  | { kind: "fallback"; text: string };

export function classNodeKey(modelID: number, className: string): string {
  return `${modelID}-class-${className}`;
}

export function typeGroupKey(
  modelID: number,
  className: string,
  typeId: TypeGroup["typeId"],
): string {
  return `${modelID}-type-${className}-${typeId}`;
}

export function instanceNodeKey(modelID: number, expressID: number): string {
  return `${modelID}-instance-${expressID}`;
}

export function formatInstanceLabel(
  expressID: number,
  name: string | null | undefined,
): InstanceLabel {
  if (typeof name === "string") {
    const trimmed = name.trim();
    if (trimmed.length > 0) {
      return { kind: "named", name: trimmed, stepId: `#${expressID}` };
    }
  }
  return { kind: "fallback", text: `Element ${expressID}` };
}

export function hasActualTypes(classData: {
  totalCount: number;
  typeGroups: Map<TypeGroup["typeId"], TypeGroup>;
}): boolean {
  if (classData.typeGroups.size === 1 && classData.typeGroups.has("UNDEFINED")) {
    return false;
  }
  return classData.typeGroups.size > 1 || !classData.typeGroups.has("UNDEFINED");
}

export interface FilteredClassIndex {
  classIndex: ClassIndex;
  matchedClassNames: Set<string>;
  /** Classes that matched at least one type group name during search. */
  matchedByTypeClassNames: Set<string>;
}

export function filterClassIndex(
  classIndex: ClassIndex,
  searchQuery: string,
  showClassesWithoutTypes: boolean,
  getNaturalClassName: (className: string) => string,
): FilteredClassIndex {
  const baseIndex: ClassIndex = new Map();
  for (const [className, classData] of classIndex) {
    if (showClassesWithoutTypes || hasActualTypes(classData)) {
      baseIndex.set(className, classData);
    }
  }

  const query = searchQuery.trim().toLowerCase();
  const matchedClassNames = new Set<string>();
  const matchedByTypeClassNames = new Set<string>();

  if (!query) {
    return { classIndex: baseIndex, matchedClassNames, matchedByTypeClassNames };
  }

  const searchFilteredIndex: ClassIndex = new Map();
  for (const [className, classData] of baseIndex) {
    const naturalName = getNaturalClassName(className);
    const classMatches =
      className.toLowerCase().includes(query) ||
      naturalName.toLowerCase().includes(query);

    const matchingTypeGroups = new Map<TypeGroup["typeId"], TypeGroup>();
    let matchingTotalCount = 0;
    for (const [typeId, typeGroup] of classData.typeGroups) {
      if (typeGroup.typeName.toLowerCase().includes(query)) {
        matchingTypeGroups.set(typeId, typeGroup);
        matchingTotalCount += typeGroup.instances.length;
      }
    }

    if (classMatches) {
      searchFilteredIndex.set(className, classData);
      matchedClassNames.add(className);
      if (matchingTypeGroups.size > 0) {
        matchedByTypeClassNames.add(className);
      }
    } else if (matchingTypeGroups.size > 0) {
      searchFilteredIndex.set(className, {
        totalCount: matchingTotalCount,
        typeGroups: matchingTypeGroups,
      });
      matchedClassNames.add(className);
      matchedByTypeClassNames.add(className);
    }
  }

  return {
    classIndex: searchFilteredIndex,
    matchedClassNames,
    matchedByTypeClassNames,
  };
}

export interface TypeTreeModelInput {
  id: string;
  name: string;
  modelID: number | null;
  /** Null while the model's class index is still loading. */
  classIndex: ClassIndex | null;
}

export type TypeTreeRow =
  | { kind: "loading"; key: string; modelId: string; modelName: string }
  | {
      kind: "model";
      key: string;
      modelId: string;
      modelName: string;
      modelID: number;
      totalCount: number;
    }
  | {
      kind: "class";
      key: string;
      modelID: number;
      className: string;
      totalCount: number;
      isExpanded: boolean;
    }
  | {
      kind: "type";
      key: string;
      modelID: number;
      className: string;
      typeGroup: TypeGroup;
      isExpanded: boolean;
    }
  | {
      kind: "instance";
      key: string;
      modelID: number;
      expressID: number;
    };

/** Flattens loaded models and their expanded classes/types/instances for virtualized rendering. */
export function visibleTypeRows(
  models: readonly TypeTreeModelInput[],
  expandedNodeKeys: ReadonlySet<string>,
): TypeTreeRow[] {
  const rows: TypeTreeRow[] = [];

  for (const { id, name, modelID, classIndex } of models) {
    if (modelID === null || classIndex === null) {
      rows.push({
        kind: "loading",
        key: `model-loading-${id}`,
        modelId: id,
        modelName: name,
      });
      continue;
    }

    let modelTotalCount = 0;
    for (const classData of classIndex.values()) {
      modelTotalCount += classData.totalCount;
    }
    rows.push({
      kind: "model",
      key: `model-types-${modelID}`,
      modelId: id,
      modelName: name,
      modelID,
      totalCount: modelTotalCount,
    });

    for (const [className, classData] of classIndex) {
      const cKey = classNodeKey(modelID, className);
      const isClassExpanded = expandedNodeKeys.has(cKey);
      rows.push({
        kind: "class",
        key: cKey,
        modelID,
        className,
        totalCount: classData.totalCount,
        isExpanded: isClassExpanded,
      });
      if (!isClassExpanded) continue;

      for (const typeGroup of classData.typeGroups.values()) {
        const tKey = typeGroupKey(modelID, className, typeGroup.typeId);
        const isTypeExpanded = expandedNodeKeys.has(tKey);
        rows.push({
          kind: "type",
          key: tKey,
          modelID,
          className,
          typeGroup,
          isExpanded: isTypeExpanded,
        });
        if (!isTypeExpanded) continue;

        const { instances } = typeGroup;
        for (let i = 0; i < instances.length; i++) {
          const expressID = instances[i];
          rows.push({
            kind: "instance",
            key: instanceNodeKey(modelID, expressID),
            modelID,
            expressID,
          });
        }
      }
    }
  }

  return rows;
}

export interface TreeRowLike {
  kind: string;
}

function isInstanceRow(
  row: TreeRowLike,
): row is { kind: "instance"; modelID: number; expressID: number } {
  return (
    row.kind === "instance" &&
    "modelID" in row &&
    "expressID" in row &&
    typeof (row as { modelID?: unknown }).modelID === "number" &&
    typeof (row as { expressID?: unknown }).expressID === "number"
  );
}

/**
 * Collects uncached instance IDs for the currently rendered row range plus overscan,
 * grouped by modelID.
 */
export function uncachedInstanceIdsInRange(
  rows: readonly TreeRowLike[],
  startIndex: number,
  stopIndex: number,
  isCached: (modelID: number, expressID: number) => boolean,
  overscan: number = NAME_OVERSCAN,
): Map<number, number[]> {
  const missing = new Map<number, number[]>();
  if (rows.length === 0 || stopIndex < startIndex) return missing;

  const from = Math.max(0, startIndex - overscan);
  const to = Math.min(rows.length - 1, stopIndex + overscan);
  const seen = new Map<number, Set<number>>();

  for (let i = from; i <= to; i++) {
    const row = rows[i];
    if (!isInstanceRow(row)) continue;
    if (isCached(row.modelID, row.expressID)) continue;
    let modelSeen = seen.get(row.modelID);
    if (!modelSeen) {
      modelSeen = new Set();
      seen.set(row.modelID, modelSeen);
    }
    if (modelSeen.has(row.expressID)) continue;
    modelSeen.add(row.expressID);
    let ids = missing.get(row.modelID);
    if (!ids) {
      ids = [];
      missing.set(row.modelID, ids);
    }
    ids.push(row.expressID);
  }

  return missing;
}
