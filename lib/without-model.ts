type Classified = { elements?: { modelID: number }[] };

/**
 * Drops the elements of a removed model from every classification. Web-ifc
 * does not give a model its old ID back, so they could never match again.
 */
export function withoutModel<T extends Classified>(
  classifications: Record<string, T>,
  modelID: number,
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(classifications).map(([code, item]) => {
      const elements = item.elements?.filter((el) => el.modelID !== modelID);
      return [code, elements?.length === item.elements?.length ? item : { ...item, elements }];
    }),
  );
}
