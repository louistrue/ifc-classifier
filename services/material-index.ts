import {
  IFCRELASSOCIATESMATERIAL,
  IFCRELDEFINESBYTYPE,
  type IfcAPI,
} from "web-ifc";
import { extractPropertiesFromList } from "./ifc-properties";

export interface ModelMaterial {
  expressID: number;
  name: string;
  description?: string;
  category?: string;
  /** Occurrences using this material directly or inherited from their type. */
  occurrences: Uint32Array<ArrayBuffer>;
}

export interface MaterialProperties {
  modelID: number;
  expressID: number;
  name: string;
  description?: string;
  category?: string;
  propertySets: Record<string, Record<string, unknown>>;
}

export interface OccurrenceLookupData {
  /** Type object expressID -> occurrences of that type (empty when unused). */
  types: Map<number, Uint32Array<ArrayBuffer>>;
  /** IfcMaterial expressID -> occurrences using that material (empty when unused). */
  materials: Map<number, Uint32Array<ArrayBuffer>>;
}

/** Combined payload transferred once from the worker for both materials() and occurrenceLookup(). */
export interface ModelMaterialIndex {
  materials: ModelMaterial[];
  types: Map<number, Uint32Array<ArrayBuffer>>;
}

interface MaterialMeta {
  expressID: number;
  name: string;
  description?: string;
  category?: string;
}

const SKIP_PSET_ATTRS = new Set(["expressID", "type", "Material", "Name", "Description"]);

const propertySetIndexes = new WeakMap<IfcAPI, Map<number, Map<number, number[]>>>();

function referencedIds(value: unknown): number[] {
  if (Array.isArray(value)) return value.flatMap(referencedIds);
  if (typeof value === "object" && value !== null && "value" in value) {
    const inner = (value as { value: unknown }).value;
    if (typeof inner === "number") return [inner];
    if (inner) return referencedIds(inner);
  }
  return [];
}

function optionalString(field: unknown): string | undefined {
  if (typeof field === "string") return field;
  if (typeof field === "object" && field !== null && "value" in field) {
    const value = (field as { value: unknown }).value;
    if (typeof value === "string") return value;
  }
  return undefined;
}

function resolveModelMaterialsAndTypes(api: IfcAPI, modelID: number) {
  const metas: MaterialMeta[] = [];
  const materialOccurrences = new Map<number, number[]>();

  const materialCode = api.GetTypeCodeFromName("IFCMATERIAL");
  if (materialCode) {
    const ids = api.GetLineIDsWithType(modelID, materialCode);
    for (let i = 0; i < ids.size(); i++) {
      const expressID = ids.get(i);
      try {
        const line = api.GetLine(modelID, expressID, false);
        const name = optionalString(line?.Name) ?? "";
        const description = optionalString(line?.Description);
        const category = optionalString(line?.Category);
        metas.push({
          expressID,
          name,
          ...(description !== undefined ? { description } : {}),
          ...(category !== undefined ? { category } : {}),
        });
        materialOccurrences.set(expressID, []);
      } catch (error) {
        console.warn(`Error reading material ${expressID}:`, error);
      }
    }
  }

  // Track every IfcTypeObject (including unused types) so types never leak into
  // material occurrences and unused types expand to 0 occurrences.
  const typeIds = new Set<number>();
  const typeOccurrences = new Map<number, number[]>();
  const typeObjectCode = api.GetTypeCodeFromName("IFCTYPEOBJECT");
  if (typeObjectCode) {
    const ids = api.GetLineIDsWithType(modelID, typeObjectCode, true);
    for (let i = 0; i < ids.size(); i++) {
      const id = ids.get(i);
      typeIds.add(id);
      typeOccurrences.set(id, []);
    }
  }

  const typeOf = new Map<number, number>();
  const typeRels = api.GetLineIDsWithType(modelID, IFCRELDEFINESBYTYPE, true);
  for (let i = 0; i < typeRels.size(); i++) {
    try {
      const relation = api.GetLine(modelID, typeRels.get(i), false);
      const [typeId] = referencedIds(relation?.RelatingType);
      if (typeId === undefined) continue;
      typeIds.add(typeId);
      if (!typeOccurrences.has(typeId)) typeOccurrences.set(typeId, []);
      for (const occId of referencedIds(relation?.RelatedObjects)) {
        typeOf.set(occId, typeId);
      }
    } catch (error) {
      console.warn(`Error processing type relation ${typeRels.get(i)}:`, error);
    }
  }
  for (const [occId, typeId] of typeOf) {
    if (typeIds.has(occId)) continue;
    typeOccurrences.get(typeId)!.push(occId);
  }

  // Memoize IfcMaterialSelect resolution so shared LayerSets/ProfileSets/ConstituentSets
  // are parsed once even when thousands of usages reference them.
  const resolvedSelect = new Map<number, number[]>();
  const visiting = new Set<number>();

  const resolveMaterialSelect = (id: number): number[] => {
    const cached = resolvedSelect.get(id);
    if (cached !== undefined) return cached;
    if (materialOccurrences.has(id)) {
      const direct = [id];
      resolvedSelect.set(id, direct);
      return direct;
    }
    if (visiting.has(id)) return [];
    visiting.add(id);

    let result: number[] = [];
    try {
      const line = api.GetLine(modelID, id, false);
      const typeName = line?.type ? api.GetNameFromTypeCode(line.type)?.toUpperCase() : undefined;
      const collect = (field: unknown) => {
        const ids = referencedIds(field);
        const found: number[] = [];
        for (const childId of ids) {
          for (const matId of resolveMaterialSelect(childId)) {
            if (!found.includes(matId)) found.push(matId);
          }
        }
        return found;
      };

      switch (typeName) {
        case "IFCMATERIAL":
          result = materialOccurrences.has(id) ? [id] : [];
          break;
        case "IFCMATERIALLIST":
          result = collect(line.Materials);
          break;
        case "IFCMATERIALLAYERSETUSAGE":
          result = collect(line.ForLayerSet);
          break;
        case "IFCMATERIALLAYERSET":
          result = collect(line.MaterialLayers);
          break;
        case "IFCMATERIALLAYER":
        case "IFCMATERIALLAYERWITHOFFSETS":
          result = collect(line.Material);
          break;
        case "IFCMATERIALPROFILESETUSAGE":
          result = collect(line.ForProfileSet);
          break;
        case "IFCMATERIALPROFILESETUSAGETAPERING":
          result = collect([line.ForProfileSet, line.ForProfileEndSet]);
          break;
        case "IFCMATERIALPROFILESET":
          result = collect(line.MaterialProfiles);
          break;
        case "IFCMATERIALPROFILE":
        case "IFCMATERIALPROFILEWITHOFFSETS":
          result = collect(line.Material);
          break;
        case "IFCMATERIALCONSTITUENTSET":
          result = collect(line.MaterialConstituents);
          break;
        case "IFCMATERIALCONSTITUENT":
          result = collect(line.Material);
          break;
      }
    } catch (error) {
      console.warn(`Error resolving material select ${id}:`, error);
    } finally {
      visiting.delete(id);
    }

    resolvedSelect.set(id, result);
    return result;
  };

  // Read every IfcRelAssociatesMaterial once. Keeping an entry even when mats is empty
  // lets an occurrence's own material association override its type's.
  const directMaterials = new Map<number, number[]>();
  const matRels = api.GetLineIDsWithType(modelID, IFCRELASSOCIATESMATERIAL, true);
  for (let i = 0; i < matRels.size(); i++) {
    try {
      const relation = api.GetLine(modelID, matRels.get(i), false);
      const [relatingId] = referencedIds(relation?.RelatingMaterial);
      if (relatingId === undefined) continue;
      const mats = resolveMaterialSelect(relatingId);
      for (const objId of referencedIds(relation?.RelatedObjects)) {
        const existing = directMaterials.get(objId);
        if (!existing) {
          directMaterials.set(objId, [...mats]);
        } else {
          for (const matId of mats) {
            if (!existing.includes(matId)) existing.push(matId);
          }
        }
      }
    } catch (error) {
      console.warn(`Error processing material relation ${matRels.get(i)}:`, error);
    }
  }

  for (const [objId, mats] of directMaterials) {
    if (typeIds.has(objId)) continue;
    for (const matId of mats) materialOccurrences.get(matId)?.push(objId);
  }
  for (const [occId, typeId] of typeOf) {
    if (typeIds.has(occId) || directMaterials.has(occId)) continue;
    const mats = directMaterials.get(typeId);
    if (!mats) continue;
    for (const matId of mats) materialOccurrences.get(matId)?.push(occId);
  }

  return { metas, typeOccurrences, materialOccurrences };
}

/** Builds materials and type-to-occurrences in one pass without duplicating buffers. */
export function buildMaterialIndex(api: IfcAPI, modelID: number) {
  const { metas, typeOccurrences, materialOccurrences } = resolveModelMaterialsAndTypes(api, modelID);
  const materialBuffers: ArrayBuffer[] = [];
  const typeBuffers: ArrayBuffer[] = [];

  const materials: ModelMaterial[] = metas.map((meta) => {
    const occurrences = Uint32Array.from(materialOccurrences.get(meta.expressID) ?? []);
    materialBuffers.push(occurrences.buffer);
    return { ...meta, occurrences };
  });

  const types = new Map<number, Uint32Array<ArrayBuffer>>();
  for (const [typeId, members] of typeOccurrences) {
    const arr = Uint32Array.from(members);
    typeBuffers.push(arr.buffer);
    types.set(typeId, arr);
  }

  const index: ModelMaterialIndex = { materials, types };
  return { index, buffers: [...materialBuffers, ...typeBuffers], materialBuffers };
}

/** Reads every IfcMaterial in the model together with the occurrences using it. */
export function buildMaterials(api: IfcAPI, modelID: number) {
  const { index, materialBuffers } = buildMaterialIndex(api, modelID);
  return { materials: index.materials, buffers: materialBuffers };
}

/** Builds type-id -> occurrences and material-id -> occurrences lookups for one model. */
export function buildOccurrenceLookup(api: IfcAPI, modelID: number) {
  const { index, buffers } = buildMaterialIndex(api, modelID);
  const materials = new Map<number, Uint32Array<ArrayBuffer>>();
  for (const material of index.materials) {
    materials.set(material.expressID, material.occurrences);
  }
  const lookup: OccurrenceLookupData = { types: index.types, materials };
  return { lookup, buffers };
}

function materialPropertySetIds(api: IfcAPI, modelID: number, materialId: number): number[] {
  let models = propertySetIndexes.get(api);
  if (!models) propertySetIndexes.set(api, (models = new Map()));
  let index = models.get(modelID);
  if (!index) {
    index = new Map();
    const seen = new Set<number>();
    const addType = (typeCode: number, includeInherited: boolean) => {
      const ids = api.GetLineIDsWithType(modelID, typeCode, includeInherited);
      for (let i = 0; i < ids.size(); i++) seen.add(ids.get(i));
    };

    const baseCode = api.GetTypeCodeFromName("IFCMATERIALPROPERTIES");
    if (baseCode) addType(baseCode, true);
    // Fallback for IFC2X3 concrete material property subtypes in case abstract inheritance is incomplete.
    for (const code of api.GetIfcEntityList(modelID)) {
      const name = api.GetNameFromTypeCode(code)?.toUpperCase();
      if (name && name.endsWith("MATERIALPROPERTIES")) addType(code, false);
    }

    for (const psetId of seen) {
      try {
        const line = api.GetLine(modelID, psetId, false);
        const [matId] = referencedIds(line?.Material);
        if (matId === undefined) continue;
        const list = index.get(matId);
        if (list) list.push(psetId);
        else index.set(matId, [psetId]);
      } catch (error) {
        console.warn(`Error indexing material properties ${psetId}:`, error);
      }
    }
    models.set(modelID, index);
  }
  return index.get(materialId) ?? [];
}

/** Clears the cached material-property index for a closed model. */
export function forgetMaterialProperties(api: IfcAPI, modelID: number) {
  propertySetIndexes.get(api)?.delete(modelID);
}

/** Reads an IfcMaterial's metadata and all material property sets attached to it. */
export async function readMaterialProperties(
  api: IfcAPI,
  modelID: number,
  expressID: number,
): Promise<MaterialProperties> {
  const line = api.GetLine(modelID, expressID, false);
  const typeName = line?.type ? api.GetNameFromTypeCode(line.type)?.toUpperCase() : undefined;
  if (typeName !== "IFCMATERIAL") {
    throw new Error(`Entity ${expressID} is not an IfcMaterial`);
  }

  const name = optionalString(line.Name) ?? "";
  const description = optionalString(line.Description);
  const category = optionalString(line.Category);
  const propertySets: Record<string, Record<string, unknown>> = {};

  for (const psetId of materialPropertySetIds(api, modelID, expressID)) {
    try {
      const pset = api.GetLine(modelID, psetId, false);
      if (!pset) continue;
      const psetTypeName = api.GetNameFromTypeCode(pset.type) || `MaterialProperties_${psetId}`;
      const psetName = optionalString(pset.Name) || psetTypeName;

      let props: Record<string, unknown>;
      if (pset.Properties) {
        props = await extractPropertiesFromList(api, modelID, pset.Properties);
      } else if (pset.ExtendedProperties) {
        props = await extractPropertiesFromList(api, modelID, pset.ExtendedProperties);
      } else {
        // IFC2X3 specialized subtypes (thermal, mechanical, general, etc.) store scalar attributes directly.
        props = {};
        for (const [key, raw] of Object.entries(pset)) {
          if (SKIP_PSET_ATTRS.has(key) || raw === null || raw === undefined) continue;
          const value =
            typeof raw === "object" && "value" in raw
              ? (raw as { value: unknown }).value
              : raw;
          if (
            typeof value === "string" ||
            typeof value === "number" ||
            typeof value === "boolean"
          ) {
            props[key] = value;
          }
        }
      }

      if (Object.keys(props).length > 0) {
        propertySets[psetName] = { ...propertySets[psetName], ...props };
      }
    } catch (error) {
      console.warn(`Error reading material property set ${psetId}:`, error);
    }
  }

  return {
    modelID,
    expressID,
    name,
    ...(description !== undefined ? { description } : {}),
    ...(category !== undefined ? { category } : {}),
    propertySets,
  };
}
