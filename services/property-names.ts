import type { IfcAPI } from "web-ifc";

/** The names of all properties in the property sets of a model, as "Set.Property". */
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
      for (const { value: id } of set.HasProperties) {
        if (!nameOf.has(id)) nameOf.set(id, ifcApi.GetLine(modelID, id)?.Name?.value);
        const name = nameOf.get(id);
        if (name) names.add(`${set.Name.value}.${name}`);
      }
    } catch (error) {
      console.debug(`Skipping property set ${propertySets.get(i)}:`, error);
    }
  }
  return Array.from(names);
}
