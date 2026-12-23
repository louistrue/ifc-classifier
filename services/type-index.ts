import { IFCRELDEFINESBYTYPE, type IfcAPI } from "web-ifc";

export interface TypeGroup {
  typeId: number | "UNDEFINED";
  /** Empty for the instances without a type. */
  typeName: string;
  instances: Uint32Array<ArrayBuffer>;
}

/** The instances of every IFC class in a model, grouped by their type object. */
export type ClassIndex = Map<
  string,
  { totalCount: number; typeGroups: Map<TypeGroup["typeId"], TypeGroup> }
>;

export function buildClassIndex(api: IfcAPI, modelID: number) {
  const typeOf = new Map<number, number>();
  const relations = api.GetLineIDsWithType(modelID, IFCRELDEFINESBYTYPE);
  for (let i = 0; i < relations.size(); i++) {
    try {
      const relation = api.GetLine(modelID, relations.get(i), false);
      const typeId = relation.RelatingType?.value;
      if (!typeId || !Array.isArray(relation.RelatedObjects)) continue;
      for (const object of relation.RelatedObjects) typeOf.set(object.value, typeId);
    } catch (error) {
      console.warn(`Error processing type relation ${relations.get(i)}:`, error);
    }
  }

  const names = new Map<number, string>();
  const nameOf = (typeId: number) => {
    let name = names.get(typeId);
    if (name === undefined) {
      try {
        const line = api.GetLine(modelID, typeId, false);
        name = String(line.Name?.value || line.ObjectType?.value || `Type ${typeId}`);
      } catch {
        name = `Type ${typeId}`;
      }
      names.set(typeId, name);
    }
    return name;
  };

  const index: ClassIndex = new Map();
  const buffers: ArrayBuffer[] = [];
  for (const typeCode of api.GetIfcEntityList(modelID)) {
    const className = api.GetNameFromTypeCode(typeCode);
    if (!className || className.startsWith("IFC_") || className === "IFCROOT") continue;
    const ids = api.GetLineIDsWithType(modelID, typeCode);
    const totalCount = ids.size();
    if (totalCount === 0) continue;

    const groups = new Map<number, number[]>();
    const untyped: number[] = [];
    for (let i = 0; i < totalCount; i++) {
      const id = ids.get(i);
      const typeId = typeOf.get(id);
      if (typeId === undefined) {
        untyped.push(id);
        continue;
      }
      const group = groups.get(typeId);
      if (group) group.push(id);
      else groups.set(typeId, [id]);
    }

    const typeGroups = new Map<TypeGroup["typeId"], TypeGroup>();
    const add = (typeId: TypeGroup["typeId"], typeName: string, members: number[]) => {
      const instances = Uint32Array.from(members);
      buffers.push(instances.buffer);
      typeGroups.set(typeId, { typeId, typeName, instances });
    };
    for (const [typeId, members] of groups) add(typeId, nameOf(typeId), members);
    if (untyped.length > 0) add("UNDEFINED", "", untyped);
    index.set(className, { totalCount, typeGroups });
  }
  return { index, buffers };
}
