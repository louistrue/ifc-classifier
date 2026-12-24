import type { IfcAPI } from "web-ifc";

const SKIP_MATERIAL_PSET_ATTRS = new Set(["expressID", "type", "Material", "Name", "Description"]);

function collectPropertyListNames(
  ifcApi: IfcAPI,
  modelID: number,
  setName: string,
  list: unknown,
  nameOf: Map<number, string | undefined>,
  names: Set<string>,
) {
  const entries = Array.isArray(list)
    ? list
    : typeof list === "object" && list !== null && "value" in list && Array.isArray((list as { value: unknown }).value)
      ? (list as { value: unknown[] }).value
      : [];
  for (const entry of entries) {
    const id = typeof entry === "object" && entry !== null && "value" in entry ? (entry as { value: unknown }).value : undefined;
    if (typeof id !== "number") continue;
    if (!nameOf.has(id)) nameOf.set(id, ifcApi.GetLine(modelID, id)?.Name?.value);
    const name = nameOf.get(id);
    if (name) names.add(`${setName}.${name}`);
  }
}

/** The names of all properties in the property sets and material property sets of a model, as "Set.Property". */
export function propertyNames(ifcApi: IfcAPI, modelID: number): string[] {
  const names = new Set<string>();
  const nameOf = new Map<number, string | undefined>();
  const propertySets = ifcApi.GetLineIDsWithType(
    modelID,
    ifcApi.GetTypeCodeFromName("IFCPROPERTYSET"),
  );
  for (let i = 0; i < propertySets.size(); i++) {
    try {
      const set = ifcApi.GetLine(modelID, propertySets.get(i));
      if (!set?.Name?.value || !Array.isArray(set.HasProperties)) continue;
      collectPropertyListNames(ifcApi, modelID, set.Name.value, set.HasProperties, nameOf, names);
    } catch (error) {
      console.debug(`Skipping property set ${propertySets.get(i)}:`, error);
    }
  }

  const materialPsetIds = new Set<number>();
  const addMaterialPsets = (typeCode: number, includeInherited: boolean) => {
    const ids = ifcApi.GetLineIDsWithType(modelID, typeCode, includeInherited);
    for (let i = 0; i < ids.size(); i++) materialPsetIds.add(ids.get(i));
  };
  const baseCode = ifcApi.GetTypeCodeFromName("IFCMATERIALPROPERTIES");
  if (baseCode) addMaterialPsets(baseCode, true);
  for (const code of ifcApi.GetIfcEntityList(modelID)) {
    const name = ifcApi.GetNameFromTypeCode(code)?.toUpperCase();
    if (name && name.endsWith("MATERIALPROPERTIES")) addMaterialPsets(code, false);
  }
  for (const id of materialPsetIds) {
    try {
      const set = ifcApi.GetLine(modelID, id, false);
      if (!set) continue;
      const setName =
        (typeof set.Name?.value === "string" && set.Name.value) ||
        ifcApi.GetNameFromTypeCode(set.type);
      if (!setName) continue;
      if (set.Properties) {
        collectPropertyListNames(ifcApi, modelID, setName, set.Properties, nameOf, names);
      } else if (set.ExtendedProperties) {
        collectPropertyListNames(ifcApi, modelID, setName, set.ExtendedProperties, nameOf, names);
      } else {
        for (const [key, raw] of Object.entries(set)) {
          if (SKIP_MATERIAL_PSET_ATTRS.has(key) || raw === null || raw === undefined) continue;
          const value = typeof raw === "object" && "value" in raw ? (raw as { value: unknown }).value : raw;
          if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
            names.add(`${setName}.${key}`);
          }
        }
      }
    } catch (error) {
      console.debug(`Skipping material property set ${id}:`, error);
    }
  }

  return Array.from(names);
}
