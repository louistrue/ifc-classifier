import { ElementSet, type ElementRef } from "./element-set";

export type ClassificationAction =
  | { type: "assign" | "unassign"; code: string }
  | { type: "clear" };

/** Apply one selection without replacing unchanged classifications or reordering elements. */
export function applyClassificationAction<T extends { elements?: ElementRef[] }>(
  classifications: Record<string, T>,
  action: ClassificationAction,
  selection: readonly ElementRef[],
): Record<string, T> {
  if (!selection.length) return classifications;
  if (action.type !== "clear" && !Object.hasOwn(classifications, action.code)) {
    return classifications;
  }

  if (action.type === "assign") {
    const item = classifications[action.code];
    const existing = item.elements ?? [];
    const seen = new ElementSet(existing);
    // Keep existing duplicates, but append only the first occurrence of each new ref.
    const additions = selection.filter((element) => seen.add(element));
    if (!additions.length) return classifications;
    return {
      ...classifications,
      [action.code]: { ...item, elements: [...existing, ...additions] },
    };
  }

  const selected = new ElementSet(selection);
  const codes = action.type === "clear" ? Object.keys(classifications) : [action.code];
  let next: Record<string, T> | undefined;
  for (const code of codes) {
    const item = classifications[code];
    if (!item.elements?.length) continue;
    const remaining = item.elements.filter((element) => !selected.has(element));
    if (remaining.length === item.elements.length) continue;
    next ??= { ...classifications };
    next[code] = { ...item, elements: remaining };
  }
  return next ?? classifications;
}
