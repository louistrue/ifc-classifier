import type { ClassIndex, TypeGroup } from "../services/type-index";

export const INSTANCE_NAME_BATCH_SIZE = 500;

export type InstanceLabel =
  | { kind: "named"; name: string; stepId: string }
  | { kind: "fallback"; text: string };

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

export function chunkIds(
  ids: readonly number[],
  batchSize: number = INSTANCE_NAME_BATCH_SIZE,
): number[][] {
  const size = Math.max(1, batchSize);
  const chunks: number[][] = [];
  for (let i = 0; i < ids.length; i += size) {
    chunks.push(ids.slice(i, i + size));
  }
  return chunks;
}

export function pruneModelCache<V>(
  cache: Map<number, V>,
  activeModelIds: ReadonlySet<number>,
): Map<number, V> {
  let changed = false;
  for (const modelID of cache.keys()) {
    if (!activeModelIds.has(modelID)) {
      changed = true;
      break;
    }
  }
  if (!changed) return cache;

  const next = new Map<number, V>();
  for (const [modelID, value] of cache) {
    if (activeModelIds.has(modelID)) next.set(modelID, value);
  }
  return next;
}

export function mergeModelNames(
  prev: Map<number, Map<number, string | null>>,
  modelID: number,
  incoming: ReadonlyMap<number, string | null>,
  activeModelIds: ReadonlySet<number>,
): Map<number, Map<number, string | null>> {
  if (!activeModelIds.has(modelID) || incoming.size === 0) {
    return prev;
  }
  const next = new Map(prev);
  const existing = prev.get(modelID);
  const merged = existing ? new Map(existing) : new Map<number, string | null>();
  for (const [id, name] of incoming) {
    merged.set(id, name);
  }
  next.set(modelID, merged);
  return next;
}

/** Collects uncached instance IDs for currently expanded type groups. */
export function collectMissingInstanceIds(
  models: ReadonlyArray<{
    modelID: number | null;
    classIndex: ClassIndex;
    matchedByTypeClassNames: ReadonlySet<string>;
  }>,
  expandedNodeKeys: ReadonlySet<string>,
  knownByModel: ReadonlyMap<number, ReadonlyMap<number, string | null>>,
): Map<number, number[]> {
  const missingByModel = new Map<number, number[]>();

  for (const { modelID, classIndex, matchedByTypeClassNames } of models) {
    if (modelID === null) continue;
    const known = knownByModel.get(modelID);
    const seen = new Set<number>();
    const missing: number[] = [];

    for (const [className, classData] of classIndex) {
      const classKey = `${modelID}-class-${className}`;
      if (
        !expandedNodeKeys.has(classKey) &&
        !matchedByTypeClassNames.has(className)
      ) {
        continue;
      }
      for (const typeGroup of classData.typeGroups.values()) {
        const typeKey = `${modelID}-type-${typeGroup.typeId}`;
        if (!expandedNodeKeys.has(typeKey)) continue;
        for (let i = 0; i < typeGroup.instances.length; i++) {
          const expressID = typeGroup.instances[i];
          if (known?.has(expressID) || seen.has(expressID)) continue;
          seen.add(expressID);
          missing.push(expressID);
        }
      }
    }

    if (missing.length > 0) {
      missingByModel.set(modelID, missing);
    }
  }

  return missingByModel;
}

export interface BatchLoadOptions {
  missingByModel: ReadonlyMap<number, readonly number[]>;
  batchSize?: number;
  fetchBatch: (
    modelID: number,
    ids: number[],
  ) => Promise<Map<number, string | null>>;
  isActive: (modelID: number) => boolean;
  onBatch: (modelID: number, fetched: Map<number, string | null>) => void;
}

/**
 * Fetches missing instance names in batches, stopping and ignoring late results
 * as soon as `isActive(modelID)` becomes false (collapse, unmount, or model removal).
 */
export async function loadInstanceNamesInBatches({
  missingByModel,
  batchSize = INSTANCE_NAME_BATCH_SIZE,
  fetchBatch,
  isActive,
  onBatch,
}: BatchLoadOptions): Promise<void> {
  for (const [modelID, ids] of missingByModel) {
    for (const batch of chunkIds(ids, batchSize)) {
      if (!isActive(modelID)) break;
      let fetched: Map<number, string | null>;
      try {
        fetched = await fetchBatch(modelID, batch);
      } catch {
        break;
      }
      if (!isActive(modelID)) break;
      if (fetched.size > 0) {
        onBatch(modelID, fetched);
      }
    }
  }
}
