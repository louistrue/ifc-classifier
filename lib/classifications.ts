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
    next[item.code] = {
      ...item,
      elements: item.elements ? [...item.elements] : [],
    };
  }
  return next ?? existing;
}
