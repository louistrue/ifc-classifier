import type { ElementRef } from "./element-set";

export interface ModelOccurrenceLookup {
  /** Type object expressID -> expressIDs of its occurrences (empty when unused). */
  types: ReadonlyMap<number, ArrayLike<number>>;
  /** IfcMaterial expressID -> expressIDs of occurrences using it (empty when unused). */
  materials: ReadonlyMap<number, ArrayLike<number>>;
}

/** Per-model lookup keyed by modelID, or a single model's lookup when all elements belong to it. */
export type OccurrenceLookup =
  | ReadonlyMap<number, ModelOccurrenceLookup>
  | ModelOccurrenceLookup;

function isPerModelLookup(
  lookup: OccurrenceLookup,
): lookup is ReadonlyMap<number, ModelOccurrenceLookup> {
  return typeof (lookup as ReadonlyMap<number, ModelOccurrenceLookup>).get === "function";
}

/**
 * Expands a mixed list of occurrences, type objects and materials into unique
 * occurrence references. Plain occurrences stay as-is; unused types and
 * materials expand to nothing.
 */
export function expandToOccurrences(
  elements: Iterable<ElementRef>,
  lookup: OccurrenceLookup,
): ElementRef[] {
  const byModel = isPerModelLookup(lookup) ? lookup : null;
  const single = byModel ? null : (lookup as ModelOccurrenceLookup);

  const seen = new Map<number, Set<number>>();
  const result: ElementRef[] = [];

  let lastModelID = Number.NaN;
  let lastSeen: Set<number> | undefined;
  let lastLookup: ModelOccurrenceLookup | undefined;

  for (const { modelID, expressID } of elements) {
    if (modelID !== lastModelID) {
      lastModelID = modelID;
      lastSeen = seen.get(modelID);
      if (!lastSeen) {
        lastSeen = new Set<number>();
        seen.set(modelID, lastSeen);
      }
      lastLookup = byModel ? byModel.get(modelID) : single!;
    }

    const expanded =
      lastLookup?.types.get(expressID) ?? lastLookup?.materials.get(expressID);

    if (expanded !== undefined) {
      for (let i = 0; i < expanded.length; i++) {
        const occID = expanded[i];
        if (!lastSeen!.has(occID)) {
          lastSeen!.add(occID);
          result.push({ modelID, expressID: occID });
        }
      }
    } else if (!lastSeen!.has(expressID)) {
      lastSeen!.add(expressID);
      result.push({ modelID, expressID });
    }
  }

  return result;
}
