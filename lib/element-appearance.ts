import { ElementSet, type ElementRef } from "./element-set";

export interface AppearanceState {
  classifications: Record<string, { color?: string; elements?: ElementRef[] }>;
  highlightedClassificationCode: string | null;
  showAllClassificationColors: boolean;
  userHiddenElements: ElementRef[];
  selectedElements: ElementRef[];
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

/**
 * Prepares the lookups for one model and returns how each of its elements
 * looks. In rising priority: classification colours, the highlighted
 * classification, elements hidden by the user, the selection.
 */
export function elementAppearance(
  modelID: number,
  state: AppearanceState,
): (expressID: number) => Appearance {
  const hidden = new ElementSet(state.userHiddenElements).idsIn(modelID);
  const selected = new ElementSet(state.selectedElements).idsIn(modelID);

  // An element in several classifications takes the colour of the first one.
  const tints = new Map<number, Tint>();
  if (state.showAllClassificationColors) {
    for (const { color, elements } of Object.values(state.classifications)) {
      const tint = { color: color || FALLBACK_COLOR, opacity: 0.9 };
      for (const el of elements ?? []) {
        if (el?.modelID === modelID && !tints.has(el.expressID)) tints.set(el.expressID, tint);
      }
    }
  }

  const highlighted = state.highlightedClassificationCode
    ? state.classifications[state.highlightedClassificationCode]
    : undefined;
  const members = new ElementSet(highlighted?.elements?.filter(Boolean)).idsIn(modelID);
  const isolates = Boolean(highlighted?.elements?.length);
  const highlight = highlighted?.color ? { color: highlighted.color, opacity: 0.7 } : null;

  return (expressID) => {
    if (selected.has(expressID)) return { visible: true, material: "selected" };
    if (hidden.has(expressID)) return { visible: false, material: "original" };
    if (members.has(expressID) && highlight) return { visible: true, material: highlight };
    if (isolates && !members.has(expressID)) return { visible: false, material: "original" };
    if (state.showAllClassificationColors) {
      return { visible: true, material: tints.get(expressID) ?? UNCLASSIFIED };
    }
    return { visible: true, material: "original" };
  };
}
