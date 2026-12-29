import { ElementSet, type ElementRef } from "./element-set";
import {
  expandToOccurrences,
  type ModelOccurrenceLookup,
  type OccurrenceLookup,
} from "./expand-occurrences";

export interface AppearanceState {
  classifications: Record<string, { color?: string; elements?: ElementRef[] }>;
  highlightedClassificationCode: string | null;
  /** When non-null (active rule preview), overrides the highlighted classification's elements. */
  previewElements?: ElementRef[] | null;
  showAllClassificationColors: boolean;
  userHiddenElements: ElementRef[];
  selectedElements: ElementRef[];
  /** Per-model or single-model type/material -> occurrence lookup. */
  occurrenceLookup?: OccurrenceLookup;
  /** Precomputed tints from buildClassificationTints; computed on demand when omitted. */
  precomputedTints?: ReadonlyMap<number, Tint>;
}

export interface Appearance {
  visible: boolean;
  /** "original" and "selected" have a fixed material, a tint is a colour with an opacity. */
  material: "original" | "selected" | Tint;
}

export interface Tint {
  color: string;
  opacity: number;
}

const UNCLASSIFIED: Tint = { color: "#cccccc", opacity: 0.1 };
const FALLBACK_COLOR = "#808080";

function isPerModelLookup(
  lookup: OccurrenceLookup,
): lookup is ReadonlyMap<number, ModelOccurrenceLookup> {
  return typeof (lookup as ReadonlyMap<number, ModelOccurrenceLookup>).get === "function";
}

function modelLookupFor(
  modelID: number,
  lookup?: OccurrenceLookup,
): ModelOccurrenceLookup | undefined {
  if (!lookup) return undefined;
  return isPerModelLookup(lookup) ? lookup.get(modelID) : lookup;
}

function toPerModelLookup(
  modelID: number,
  lookup: OccurrenceLookup,
): ReadonlyMap<number, ModelOccurrenceLookup> {
  if (isPerModelLookup(lookup)) return lookup;
  return new Map([[modelID, lookup]]);
}

/**
 * Builds the occurrence colour map for one model with precedence:
 * direct element classification > type classification > material classification.
 * Within the same tier (including an element with several materials), the first
 * classification in stable iteration order wins.
 */
export function buildClassificationTints(
  modelID: number,
  classifications: Record<string, { color?: string; elements?: ElementRef[] }>,
  lookup?: OccurrenceLookup,
): Map<number, Tint> {
  const tints = new Map<number, Tint>();
  const modelLookup = modelLookupFor(modelID, lookup);
  const entries = Object.values(classifications);

  // Pass 1: direct occurrence classifications (highest precedence)
  for (const { color, elements } of entries) {
    if (!elements || elements.length === 0) continue;
    const tint = { color: color || FALLBACK_COLOR, opacity: 0.9 };
    for (const el of elements) {
      if (el?.modelID !== modelID) continue;
      if (
        modelLookup &&
        (modelLookup.types.has(el.expressID) || modelLookup.materials.has(el.expressID))
      ) {
        continue;
      }
      if (!tints.has(el.expressID)) tints.set(el.expressID, tint);
    }
  }

  if (!modelLookup) return tints;

  // Pass 2: type classifications (win over material classifications)
  for (const { color, elements } of entries) {
    if (!elements || elements.length === 0) continue;
    const tint = { color: color || FALLBACK_COLOR, opacity: 0.9 };
    for (const el of elements) {
      if (el?.modelID !== modelID) continue;
      const occurrences = modelLookup.types.get(el.expressID);
      if (!occurrences) continue;
      for (let i = 0; i < occurrences.length; i++) {
        const occID = occurrences[i];
        if (!tints.has(occID)) tints.set(occID, tint);
      }
    }
  }

  // Pass 3: material classifications (first classification in stable order wins)
  for (const { color, elements } of entries) {
    if (!elements || elements.length === 0) continue;
    const tint = { color: color || FALLBACK_COLOR, opacity: 0.9 };
    for (const el of elements) {
      if (el?.modelID !== modelID) continue;
      const occurrences = modelLookup.materials.get(el.expressID);
      if (!occurrences) continue;
      for (let i = 0; i < occurrences.length; i++) {
        const occID = occurrences[i];
        if (!tints.has(occID)) tints.set(occID, tint);
      }
    }
  }

  return tints;
}

// Selection only needs membership in this model. Expand directly into the set
// in the same order as expandToOccurrences, without creating occurrence refs.
function selectedIdsInModel(
  modelID: number,
  elements: ElementRef[],
  lookup?: ModelOccurrenceLookup,
): Set<number> {
  const selected = new Set<number>();
  for (const element of elements) {
    if (element.modelID !== modelID) continue;
    const { expressID } = element;
    const occurrences = lookup?.types.get(expressID) ?? lookup?.materials.get(expressID);
    if (occurrences === undefined) {
      selected.add(expressID);
    } else {
      for (let i = 0; i < occurrences.length; i++) selected.add(occurrences[i]);
    }
  }
  return selected;
}

/**
 * Prepares the lookups for one model and returns how each of its elements
 * looks. In rising priority: classification colours, the highlighted
 * classification or rule preview, elements hidden by the user, the selection.
 */
export function elementAppearance(
  modelID: number,
  state: AppearanceState,
): (expressID: number) => Appearance {
  const perModel = state.occurrenceLookup
    ? toPerModelLookup(modelID, state.occurrenceLookup)
    : null;

  const expand = (refs: Iterable<ElementRef>): Iterable<ElementRef> =>
    perModel ? expandToOccurrences(refs, perModel) : refs;

  const hidden = new ElementSet(expand(state.userHiddenElements)).idsIn(modelID);
  const selected = selectedIdsInModel(modelID, state.selectedElements, perModel?.get(modelID));

  const tints: ReadonlyMap<number, Tint> | null = state.showAllClassificationColors
    ? (state.precomputedTints ??
        buildClassificationTints(modelID, state.classifications, state.occurrenceLookup))
    : null;

  const highlighted = state.highlightedClassificationCode
    ? state.classifications[state.highlightedClassificationCode]
    : undefined;
  const isPreview = state.previewElements != null;
  const rawHighlighted =
    state.previewElements != null
      ? state.previewElements.filter(Boolean)
      : (highlighted?.elements?.filter(Boolean) ?? []);
  const expandedHighlighted = perModel
    ? expandToOccurrences(rawHighlighted, perModel)
    : rawHighlighted;
  const members = new ElementSet(expandedHighlighted).idsIn(modelID);
  const isolates = expandedHighlighted.length > 0;
  const highlightColor = highlighted?.color || (isPreview ? FALLBACK_COLOR : undefined);
  const highlight = highlightColor ? { color: highlightColor, opacity: 0.7 } : null;

  return (expressID) => {
    if (selected.has(expressID)) return { visible: true, material: "selected" };
    if (hidden.has(expressID)) return { visible: false, material: "original" };
    if (members.has(expressID) && highlight) return { visible: true, material: highlight };
    if (isolates && !members.has(expressID)) return { visible: false, material: "original" };
    if (tints) {
      return { visible: true, material: tints.get(expressID) ?? UNCLASSIFIED };
    }
    return { visible: true, material: "original" };
  };
}
