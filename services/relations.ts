import {
  IFCRELASSOCIATESMATERIAL,
  IFCRELDEFINESBYPROPERTIES,
  IFCRELDEFINESBYTYPE,
  type IfcAPI,
} from "web-ifc";

const RELATIONS = {
  propertySets: [IFCRELDEFINESBYPROPERTIES, "RelatingPropertyDefinition"],
  types: [IFCRELDEFINESBYTYPE, "RelatingType"],
  materials: [IFCRELASSOCIATESMATERIAL, "RelatingMaterial"],
} as const;

export type RelationKind = keyof typeof RELATIONS;
type Index = Map<number, number[]>;

const indexes = new WeakMap<IfcAPI, Map<string, Index>>();

const referencedIds = (value: any): number[] =>
  Array.isArray(value)
    ? value.flatMap(referencedIds)
    : typeof value?.value === "number"
      ? [value.value]
      : value?.value
        ? referencedIds(value.value)
        : [];

function buildIndex(api: IfcAPI, modelID: number, kind: RelationKind): Index {
  const [type, relating] = RELATIONS[kind];
  const index: Index = new Map();
  const relations = api.GetLineIDsWithType(modelID, type, true);
  for (let i = 0; i < relations.size(); i++) {
    const relation = api.GetLine(modelID, relations.get(i), false);
    const targets = referencedIds(relation[relating]);
    for (const object of referencedIds(relation.RelatedObjects)) {
      const related = index.get(object);
      if (related) related.push(...targets);
      else index.set(object, [...targets]);
    }
  }
  return index;
}

/**
 * Express IDs of the property sets, types or materials of an object. The
 * relations are read once per model: `api.properties` searches all of them
 * again for every object.
 */
export function relatedIds(
  api: IfcAPI,
  modelID: number,
  kind: RelationKind,
  expressID: number,
): number[] {
  let models = indexes.get(api);
  if (!models) indexes.set(api, (models = new Map()));
  const key = `${modelID} ${kind}`;
  let index = models.get(key);
  if (!index) models.set(key, (index = buildIndex(api, modelID, kind)));
  return index.get(expressID) ?? [];
}

export function forgetRelations(api: IfcAPI, modelID: number) {
  for (const kind of Object.keys(RELATIONS)) indexes.get(api)?.delete(`${modelID} ${kind}`);
}
