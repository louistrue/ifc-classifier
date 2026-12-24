import type { ModelMaterial } from "../services/material-index";

export function materialNodeKey(modelID: number, expressID: number): string {
  return `${modelID}-material-${expressID}`;
}

/** Includes materialID because an occurrence using multiple materials appears under each one. */
export function materialInstanceNodeKey(
  modelID: number,
  materialID: number,
  expressID: number,
): string {
  return `${modelID}-material-${materialID}-instance-${expressID}`;
}

export function filterMaterials(
  materials: readonly ModelMaterial[],
  searchQuery: string,
): ModelMaterial[] {
  const query = searchQuery.trim().toLowerCase();
  const filtered = query
    ? materials.filter((material) => {
        if (material.name.toLowerCase().includes(query)) return true;
        if (material.category?.toLowerCase().includes(query)) return true;
        if (material.description?.toLowerCase().includes(query)) return true;
        if (String(material.expressID).includes(query)) return true;
        return false;
      })
    : materials.slice();

  return filtered.sort(
    (a, b) => a.name.localeCompare(b.name) || a.expressID - b.expressID,
  );
}

export interface MaterialTreeModelInput {
  id: string;
  name: string;
  modelID: number | null;
  /** Null while the model's materials are still loading. */
  materials: readonly ModelMaterial[] | null;
}

export type MaterialTreeRow =
  | { kind: "loading"; key: string; modelId: string; modelName: string }
  | {
      kind: "model";
      key: string;
      modelId: string;
      modelName: string;
      modelID: number;
      materialCount: number;
    }
  | {
      kind: "material";
      key: string;
      modelID: number;
      material: ModelMaterial;
      isExpanded: boolean;
    }
  | {
      kind: "instance";
      key: string;
      modelID: number;
      materialID: number;
      expressID: number;
    };

/** Flattens loaded models and their expanded materials/occurrences for virtualized rendering. */
export function visibleMaterialRows(
  models: readonly MaterialTreeModelInput[],
  expandedNodeKeys: ReadonlySet<string>,
): MaterialTreeRow[] {
  const rows: MaterialTreeRow[] = [];

  for (const { id, name, modelID, materials } of models) {
    if (modelID === null || materials === null) {
      rows.push({
        kind: "loading",
        key: `model-materials-loading-${id}`,
        modelId: id,
        modelName: name,
      });
      continue;
    }

    rows.push({
      kind: "model",
      key: `model-materials-${modelID}`,
      modelId: id,
      modelName: name,
      modelID,
      materialCount: materials.length,
    });

    for (const material of materials) {
      const mKey = materialNodeKey(modelID, material.expressID);
      const isExpanded =
        material.occurrences.length > 0 && expandedNodeKeys.has(mKey);
      rows.push({
        kind: "material",
        key: mKey,
        modelID,
        material,
        isExpanded,
      });
      if (!isExpanded) continue;

      const { occurrences } = material;
      for (let i = 0; i < occurrences.length; i++) {
        const expressID = occurrences[i];
        rows.push({
          kind: "instance",
          key: materialInstanceNodeKey(modelID, material.expressID, expressID),
          modelID,
          materialID: material.expressID,
          expressID,
        });
      }
    }
  }

  return rows;
}
