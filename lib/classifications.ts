import type { ElementRef } from "./element-set";
import type { ModelOccurrenceLookup } from "./expand-occurrences";
import { isUniclassCode } from "./uniclass";

export interface ClassificationObjectCounts {
  total: number;
  elements: number;
  types: number;
  materials: number;
}

/** Counts how many classified objects are occurrences, type objects, and materials. */
export function countClassifiedObjects(
  items: readonly ElementRef[] | undefined,
  lookups: ReadonlyMap<number, ModelOccurrenceLookup>,
): ClassificationObjectCounts {
  let elements = 0;
  let types = 0;
  let materials = 0;
  for (const item of items ?? []) {
    const lookup = lookups.get(item.modelID);
    if (lookup?.types.has(item.expressID)) {
      types++;
    } else if (lookup?.materials.has(item.expressID)) {
      materials++;
    } else {
      elements++;
    }
  }
  return { total: elements + types + materials, elements, types, materials };
}

export type ExportClassificationPreset =
  | "ebkp"
  | "eccc_bat"
  | "cfc"
  | "uniclass"
  | "custom";

export interface ExportPresetCatalogs {
  ebkp: ReadonlySet<string>;
  eccc_bat: ReadonlySet<string>;
  cfc: ReadonlySet<string>;
}

/**
 * Adds incoming classifications whose code is not already present, preserving
 * existing entries (and their assigned elements) untouched. Returns `existing`
 * itself when nothing is added so state updates can bail out.
 */
export function mergeNewClassifications<
  T extends { code: string; elements?: unknown[] },
>(
  existing: Record<string, T>,
  incoming: readonly T[],
): Record<string, T> {
  let next: Record<string, T> | null = null;
  for (const item of incoming) {
    if (!item.code) continue;
    const current = next ?? existing;
    if (Object.prototype.hasOwnProperty.call(current, item.code)) continue;
    if (!next) next = { ...existing };
    const elements = item.elements ? item.elements.slice() : [];
    next[item.code] = { ...item, elements } as T;
  }
  return next ?? existing;
}

/**
 * Picks the default export classification system for a model. When the model
 * has assigned codes, the system matching the most distinct assigned codes wins
 * (ties keep ebkp > eccc_bat > cfc > uniclass; zero matches gives custom). When
 * no codes are assigned on that model, falls back to the loaded codes using the
 * same priority order.
 */
export function pickDefaultExportPreset(
  assignedCodes: Iterable<string>,
  loadedCodes: Iterable<string>,
  catalogs: ExportPresetCatalogs,
): ExportClassificationPreset {
  const matchers: ReadonlyArray<
    readonly [Exclude<ExportClassificationPreset, "custom">, (code: string) => boolean]
  > = [
    ["ebkp", (code) => catalogs.ebkp.has(code)],
    ["eccc_bat", (code) => catalogs.eccc_bat.has(code)],
    ["cfc", (code) => catalogs.cfc.has(code)],
    ["uniclass", isUniclassCode],
  ];

  const assigned = Array.from(new Set(assignedCodes));
  if (assigned.length > 0) {
    let best: ExportClassificationPreset = "custom";
    let bestCount = 0;
    for (const [preset, matches] of matchers) {
      let count = 0;
      for (const code of assigned) {
        if (matches(code)) count++;
      }
      if (count > bestCount) {
        best = preset;
        bestCount = count;
      }
    }
    return best;
  }

  const loaded = Array.from(new Set(loadedCodes));
  for (const [preset, matches] of matchers) {
    if (loaded.some(matches)) return preset;
  }
  return "custom";
}
