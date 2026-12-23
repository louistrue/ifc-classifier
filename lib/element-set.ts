export interface ElementRef {
  modelID: number;
  expressID: number;
}

const NO_IDS: ReadonlySet<number> = new Set();

/** Elements grouped by model, for lookups that do not depend on their number. */
export class ElementSet {
  private byModel = new Map<number, Set<number>>();

  constructor(elements: Iterable<ElementRef> = []) {
    for (const element of elements) this.add(element);
  }

  /** Returns false when the element was already present. */
  add({ modelID, expressID }: ElementRef): boolean {
    let ids = this.byModel.get(modelID);
    if (!ids) this.byModel.set(modelID, (ids = new Set()));
    if (ids.has(expressID)) return false;
    ids.add(expressID);
    return true;
  }

  has({ modelID, expressID }: ElementRef): boolean {
    return this.byModel.get(modelID)?.has(expressID) ?? false;
  }

  idsIn(modelID: number): ReadonlySet<number> {
    return this.byModel.get(modelID) ?? NO_IDS;
  }
}
