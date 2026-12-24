import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { IfcAPI, IFCWALL, IFCWINDOW } from "web-ifc";
import {
  candidateClassesForRule,
  candidatesForRule,
  evaluateConditionOperator,
  matchesRuleConditions,
  materialMetaToParsedProperties,
  materialToParsedProperties,
  resolveConditionValue,
  type RuleCandidateSource,
} from "../lib/rule-matcher";
import {
  getAllElementProperties,
  type ParsedElementProperties,
} from "../services/ifc-properties";
import { readMaterialProperties } from "../services/material-index";
import { propertyNames } from "../services/property-names";

function makeProps(
  overrides: Partial<ParsedElementProperties> = {},
): ParsedElementProperties {
  return {
    modelID: 0,
    expressID: 100,
    ifcType: "IFCCOLUMN",
    attributes: {
      Name: { value: "Column A1" },
      ObjectType: null,
    },
    propertySets: {
      "Element Attributes": {
        Name: "Column A1",
        ObjectType: null,
      },
    },
    ...overrides,
  };
}

test("Type Name matches contains, equals, and notEquals case-insensitively", async () => {
  const column = { expressID: 100, type: "IFCCOLUMN" };
  const props = makeProps({ typeName: "COL-TypeA" });
  const load = async () => props;

  assert.equal(
    await matchesRuleConditions(
      column,
      [{ property: "Type Name", operator: "contains", value: "COL-" }],
      "all",
      load,
    ),
    true,
  );
  assert.equal(
    await matchesRuleConditions(
      column,
      [{ property: "Type Name", operator: "contains", value: "col-typea" }],
      "all",
      load,
    ),
    true,
  );
  assert.equal(
    await matchesRuleConditions(
      column,
      [{ property: "Type Name", operator: "contains", value: "BEAM-" }],
      "all",
      load,
    ),
    false,
  );
  assert.equal(
    await matchesRuleConditions(
      column,
      [{ property: "Type Name", operator: "equals", value: "COL-TypeA" }],
      "all",
      load,
    ),
    true,
  );
  assert.equal(
    await matchesRuleConditions(
      column,
      [{ property: "Type Name", operator: "equals", value: "COL-TypeB" }],
      "all",
      load,
    ),
    false,
  );
  assert.equal(
    await matchesRuleConditions(
      column,
      [{ property: "Type Name", operator: "notEquals", value: "COL-TypeA" }],
      "all",
      load,
    ),
    false,
  );
  assert.equal(
    await matchesRuleConditions(
      column,
      [{ property: "Type Name", operator: "notEquals", value: "COL-TypeB" }],
      "all",
      load,
    ),
    true,
  );
});

test("missing Type Name behaves consistently with other missing attributes", async () => {
  const wall = { expressID: 200, type: "IFCWALL" };
  const props = makeProps({
    expressID: 200,
    ifcType: "IFCWALL",
    typeName: undefined,
    attributes: { Name: { value: "Wall 1" }, ObjectType: null },
    propertySets: { "Element Attributes": { Name: "Wall 1", ObjectType: null } },
  });
  const load = async () => props;

  for (const [operator, value, expected] of [
    ["contains", "COL-", false],
    ["equals", "COL-TypeA", false],
    ["equals", "", false],
    ["notEquals", "COL-TypeA", true],
    ["notEquals", "", true],
  ] as const) {
    const typeNameResult = await matchesRuleConditions(
      wall,
      [{ property: "Type Name", operator, value }],
      "all",
      load,
    );
    const missingObjectTypeResult = await matchesRuleConditions(
      wall,
      [{ property: "ObjectType", operator, value }],
      "all",
      load,
    );
    const missingPsetResult = await matchesRuleConditions(
      wall,
      [{ property: "Pset_WallCommon.Reference", operator, value }],
      "all",
      load,
    );

    assert.equal(typeNameResult, expected, `Type Name ${operator} ${value}`);
    assert.equal(
      typeNameResult,
      missingObjectTypeResult,
      `Type Name matches ObjectType for ${operator} ${value}`,
    );
    assert.equal(
      typeNameResult,
      missingPsetResult,
      `Type Name matches missing PSet for ${operator} ${value}`,
    );
  }
});

test("ObjectType stays literal and does not fall back to Type Name", async () => {
  const column = { expressID: 100, type: "IFCCOLUMN" };
  const withoutObjectType = makeProps({
    typeName: "COL-TypeA",
    attributes: { Name: { value: "Column A1" }, ObjectType: null },
  });
  assert.equal(
    await matchesRuleConditions(
      column,
      [{ property: "ObjectType", operator: "contains", value: "COL-" }],
      "all",
      async () => withoutObjectType,
    ),
    false,
  );

  const withObjectType = makeProps({
    typeName: "OTHER-Type",
    attributes: { Name: { value: "Column A1" }, ObjectType: { value: "COL-Occurrence" } },
  });
  assert.equal(
    await matchesRuleConditions(
      column,
      [{ property: "ObjectType", operator: "contains", value: "COL-" }],
      "all",
      async () => withObjectType,
    ),
    true,
  );
  assert.equal(
    await matchesRuleConditions(
      column,
      [{ property: "Type Name", operator: "contains", value: "COL-" }],
      "all",
      async () => withObjectType,
    ),
    false,
  );
});

test("Ifc Class equals IfcColumn AND Type Name contains COL-", async () => {
  const conditions = [
    { property: "Ifc Class", operator: "equals", value: "IfcColumn" },
    { property: "Type Name", operator: "contains", value: "COL-" },
  ];

  assert.equal(
    await matchesRuleConditions(
      { expressID: 1, type: "IFCCOLUMN" },
      conditions,
      "all",
      async () => makeProps({ expressID: 1, typeName: "COL-TypeA" }),
    ),
    true,
  );

  assert.equal(
    await matchesRuleConditions(
      { expressID: 2, type: "IFCCOLUMN" },
      conditions,
      "all",
      async () => makeProps({ expressID: 2, typeName: "BEAM-TypeA" }),
    ),
    false,
  );

  assert.equal(
    await matchesRuleConditions(
      { expressID: 3, type: "IFCCOLUMN" },
      conditions,
      "all",
      async () => makeProps({ expressID: 3, typeName: undefined }),
    ),
    false,
  );

  // Ifc Class fails first, so properties are not even fetched
  let fetched = false;
  assert.equal(
    await matchesRuleConditions(
      { expressID: 4, type: "IFCBEAM" },
      conditions,
      "all",
      async () => {
        fetched = true;
        return makeProps({ expressID: 4, ifcType: "IFCBEAM", typeName: "COL-TypeA" });
      },
    ),
    false,
  );
  assert.equal(fetched, false);
});

test("property sets, type-derived PSets, booleans, numbers, and OR logic remain intact", async () => {
  const wall = { expressID: 10, type: "IFCWALL" };
  const props = makeProps({
    expressID: 10,
    ifcType: "IFCWALL",
    propertySets: {
      "Pset_WallCommon (from Type: WallType1)": {
        IsExternal: true,
        ThermalTransmittance: { value: 0.25 },
      },
      "Material: Concrete": {
        Density: 2400,
      },
    },
  });

  assert.equal(
    resolveConditionValue("Pset_WallCommon.IsExternal", wall, props).value,
    true,
  );
  assert.equal(
    resolveConditionValue("Material.Density", wall, props).value,
    2400,
  );
  assert.equal(
    evaluateConditionOperator("Pset_WallCommon.IsExternal", true, "equals", "yes"),
    true,
  );
  assert.equal(
    evaluateConditionOperator("Material.Density", 2400, "greaterThan", "2000"),
    true,
  );
  assert.equal(
    await matchesRuleConditions(
      wall,
      [
        { property: "Ifc Class", operator: "equals", value: "IfcColumn" },
        { property: "Pset_WallCommon.ThermalTransmittance", operator: "lessThan", value: "0.5" },
      ],
      "any",
      async () => props,
    ),
    true,
  );
});

test("candidateClassesForRule handles matchType any and all so Apply matches Preview", async () => {
  // Example 1: "Ifc Class equals IfcColumn OR Type Name contains COL-"
  // Must check all objects so a wall typed COL-A matches just like in Preview
  const orMixedRule = {
    matchType: "any" as const,
    conditions: [
      { property: "Ifc Class", operator: "equals", value: "IfcColumn" },
      { property: "Type Name", operator: "contains", value: "COL-" },
    ],
  };
  assert.equal(candidateClassesForRule(orMixedRule), null);

  const wallTypedColA = { expressID: 50, type: "IFCWALL" };
  assert.equal(
    await matchesRuleConditions(
      wallTypedColA,
      orMixedRule.conditions,
      orMixedRule.matchType,
      async () => makeProps({ expressID: 50, ifcType: "IFCWALL", typeName: "COL-A" }),
    ),
    true,
  );
  // Untyped column matches on the first OR branch without loading properties
  let loadedForColumn = false;
  assert.equal(
    await matchesRuleConditions(
      { expressID: 51, type: "IFCCOLUMN" },
      orMixedRule.conditions,
      orMixedRule.matchType,
      async () => {
        loadedForColumn = true;
        return makeProps({ expressID: 51, typeName: undefined });
      },
    ),
    true,
  );
  assert.equal(loadedForColumn, false);

  // Example 2: "Ifc Class equals IfcWall OR Ifc Class equals IfcColumn"
  // Pre-filter stays valid for both classes and matches without loading properties
  const orClassOnlyRule = {
    matchType: "any" as const,
    conditions: [
      { property: "Ifc Class", operator: "equals", value: "IfcWall" },
      { property: "Ifc Class", operator: "equals", value: "IfcColumn" },
    ],
  };
  assert.deepEqual(candidateClassesForRule(orClassOnlyRule), ["IFCWALL", "IFCCOLUMN"]);

  let propLoads = 0;
  const failIfLoaded = async () => {
    propLoads++;
    return makeProps();
  };
  assert.equal(
    await matchesRuleConditions(
      { expressID: 60, type: "IFCWALL" },
      orClassOnlyRule.conditions,
      orClassOnlyRule.matchType,
      failIfLoaded,
    ),
    true,
  );
  assert.equal(
    await matchesRuleConditions(
      { expressID: 61, type: "IFCCOLUMN" },
      orClassOnlyRule.conditions,
      orClassOnlyRule.matchType,
      failIfLoaded,
    ),
    true,
  );
  assert.equal(
    await matchesRuleConditions(
      { expressID: 62, type: "IFCBEAM" },
      orClassOnlyRule.conditions,
      orClassOnlyRule.matchType,
      failIfLoaded,
    ),
    false,
  );
  assert.equal(propLoads, 0);

  // AND ("all") rules keep class pre-filtering unchanged
  assert.deepEqual(
    candidateClassesForRule({
      matchType: "all",
      conditions: [
        { property: "Ifc Class", operator: "equals", value: "IfcColumn" },
        { property: "Type Name", operator: "contains", value: "COL-" },
      ],
    }),
    ["IFCCOLUMN"],
  );
  assert.equal(
    candidateClassesForRule({
      matchType: "all",
      conditions: [{ property: "Type Name", operator: "contains", value: "COL-" }],
    }),
    null,
  );
  assert.equal(
    candidateClassesForRule({
      matchType: "all",
      conditions: [{ property: "Ifc Class", operator: "contains", value: "WALL" }],
    }),
    null,
  );
});

const api = new IfcAPI();
let modelID = -1;

before(async () => {
  await api.Init();
  const file = readFileSync(new URL("fixtures/sample.ifc", import.meta.url));
  modelID = api.OpenModel(new Uint8Array(file));
});

after(() => {
  if (modelID >= 0 && api.IsModelOpen(modelID)) api.CloseModel(modelID);
});

test("getAllElementProperties exposes typeName for typed elements and omits it when untyped", async () => {
  const windowId = api.GetLineIDsWithType(modelID, IFCWINDOW).get(0);
  const windowProps = await getAllElementProperties(api, modelID, windowId);
  assert.equal(windowProps.typeName, "Window type 0");
  assert.equal(windowProps.propertySets["Type Name"], undefined);

  const wallId = api.GetLineIDsWithType(modelID, IFCWALL).get(0);
  const wallProps = await getAllElementProperties(api, modelID, wallId);
  assert.equal(wallProps.typeName, undefined);
});

test("candidatesForRule filters by target while keeping undefined default unchanged", async () => {
  const allObjects = [
    { expressID: 1, type: "IFCWALL" },
    { expressID: 2, type: "IFCCOLUMN" },
    { expressID: 10, type: "IFCWALLTYPE" },
    { expressID: 11, type: "IFCCOLUMNTYPE" },
  ];
  const materials = [
    { expressID: 30, name: "Concrete", category: "concrete", occurrences: Uint32Array.from([1]) },
    { expressID: 31, name: "Steel", category: "steel", occurrences: Uint32Array.from([2]) },
  ];
  const source: RuleCandidateSource = {
    elementsOfClasses: async (classes) => {
      const set = new Set(classes);
      return allObjects.filter((el) => set.has(el.type));
    },
    objects: async () => allObjects,
    materials: async () => materials,
    occurrenceLookup: async () => ({
      types: new Map([
        [10, Uint32Array.from([1])],
        [11, Uint32Array.from([2])],
      ]),
      materials: new Map([
        [30, Uint32Array.from([1])],
        [31, Uint32Array.from([2])],
      ]),
    }),
  };

  const nameCond = [{ property: "Name", operator: "contains", value: "W" }];

  // undefined = elements and types (unchanged default)
  assert.deepEqual(
    (await candidatesForRule({ conditions: nameCond }, source)).map((c) => c.expressID),
    [1, 2, 10, 11],
  );

  // elements = occurrences only
  assert.deepEqual(
    (await candidatesForRule({ target: "elements", conditions: nameCond }, source)).map((c) => c.expressID),
    [1, 2],
  );
  // elements with IfcWallType class filter matches nothing
  assert.deepEqual(
    await candidatesForRule(
      { target: "elements", conditions: [{ property: "Ifc Class", operator: "equals", value: "IfcWallType" }] },
      source,
    ),
    [],
  );

  // elements never include entities that are no objects
  const point = { expressID: 42, type: "IFCCARTESIANPOINT" };
  assert.deepEqual(
    await candidatesForRule(
      { target: "elements", conditions: [{ property: "Ifc Class", operator: "equals", value: "IfcCartesianPoint" }] },
      { ...source, elementsOfClasses: async () => [point] },
    ),
    [],
  );

  // types = type objects only
  assert.deepEqual(
    (await candidatesForRule({ target: "types", conditions: nameCond }, source)).map((c) => c.expressID),
    [10, 11],
  );
  // types with IfcWall class filter matches nothing; IfcWallType matches only the type
  assert.deepEqual(
    await candidatesForRule(
      { target: "types", conditions: [{ property: "Ifc Class", operator: "equals", value: "IfcWall" }] },
      source,
    ),
    [],
  );
  assert.deepEqual(
    (await candidatesForRule(
      { target: "types", conditions: [{ property: "Ifc Class", operator: "equals", value: "IfcWallType" }] },
      source,
    )).map((c) => c.expressID),
    [10],
  );

  // materials = IfcMaterial only
  assert.deepEqual(
    (await candidatesForRule({ target: "materials", conditions: nameCond }, source)).map((c) => c.expressID),
    [30, 31],
  );
  // materials with non-material Ifc Class filter returns empty
  assert.deepEqual(
    await candidatesForRule(
      { target: "materials", conditions: [{ property: "Ifc Class", operator: "equals", value: "IfcWall" }] },
      source,
    ),
    [],
  );
  // materials with IfcMaterial class filter returns all materials
  assert.deepEqual(
    (await candidatesForRule(
      { target: "materials", conditions: [{ property: "Ifc Class", operator: "equals", value: "IfcMaterial" }] },
      source,
    )).map((c) => c.expressID),
    [30, 31],
  );
});

test("types target reads own attributes, own property sets, and both Name and Type Name", async () => {
  const wallType = { expressID: 20, type: "IFCWALLTYPE" };
  const typeProps = makeProps({
    expressID: 20,
    ifcType: "IFCWALLTYPE",
    typeName: undefined,
    attributes: { Name: { value: "EXT-Wall-240" }, PredefinedType: { value: "STANDARD" } },
    propertySets: {
      "Element Attributes": { Name: "EXT-Wall-240", PredefinedType: "STANDARD" },
      Pset_WallCommon: { IsExternal: true },
    },
  });
  const load = async () => typeProps;

  // Under target: "types", both Name and Type Name read the type's own Name
  assert.equal(
    await matchesRuleConditions(
      wallType,
      [{ property: "Name", operator: "contains", value: "EXT-Wall" }],
      "all",
      load,
      "types",
    ),
    true,
  );
  assert.equal(
    await matchesRuleConditions(
      wallType,
      [{ property: "Type Name", operator: "equals", value: "EXT-Wall-240" }],
      "all",
      load,
      "types",
    ),
    true,
  );
  assert.equal(
    await matchesRuleConditions(
      wallType,
      [{ property: "Pset_WallCommon.IsExternal", operator: "equals", value: true }],
      "all",
      load,
      "types",
    ),
    true,
  );

  // Under default target (undefined), Type Name on a type object stays undefined (unchanged default)
  assert.equal(
    await matchesRuleConditions(
      wallType,
      [{ property: "Type Name", operator: "contains", value: "EXT-Wall" }],
      "all",
      load,
      undefined,
    ),
    false,
  );
});

test("materials target matches Name, Description, Category, material PSets, and ignores nonsensical conditions", async () => {
  const mat = { expressID: 30, type: "IFCMATERIAL" };
  const matProps = materialToParsedProperties({
    modelID: 0,
    expressID: 30,
    name: "Concrete C30/37",
    description: "Structural ready-mix",
    category: "Concrete",
    propertySets: {
      Pset_MaterialCommon: { MassDensity: 2400 },
      Pset_MaterialThermal: { ThermalConductivity: 1.8 },
    },
  });
  const load = async () => matProps;

  assert.equal(
    await matchesRuleConditions(
      mat,
      [
        { property: "Name", operator: "contains", value: "C30" },
        { property: "Description", operator: "contains", value: "structural" },
        { property: "Category", operator: "equals", value: "concrete" },
        { property: "Pset_MaterialCommon.MassDensity", operator: "greaterThan", value: 2000 },
      ],
      "all",
      load,
      "materials",
    ),
    true,
  );

  // Inapplicable conditions do not match materials (even with notEquals) and do not load properties
  let loaded = false;
  const trackLoad = async () => {
    loaded = true;
    return matProps;
  };
  for (const prop of ["Type Name", "ObjectType", "GlobalId", "Tag", "PredefinedType"]) {
    assert.equal(
      await matchesRuleConditions(
        mat,
        [{ property: prop, operator: "notEquals", value: "anything" }],
        "all",
        trackLoad,
        "materials",
      ),
      false,
      `${prop} notEquals must not match materials`,
    );
  }
  assert.equal(loaded, false);

  // In an OR rule, an inapplicable condition does not prevent a valid branch from matching
  assert.equal(
    await matchesRuleConditions(
      mat,
      [
        { property: "Type Name", operator: "notEquals", value: "anything" },
        { property: "Category", operator: "equals", value: "Concrete" },
      ],
      "any",
      load,
      "materials",
    ),
    true,
  );

  // Metadata-only helper exposes Name, Description, Category without worker property call
  const metaProps = materialMetaToParsedProperties(0, {
    expressID: 30,
    name: "Steel",
    category: "Metal",
    occurrences: Uint32Array.from([]),
  });
  assert.equal(resolveConditionValue("Name", mat, metaProps, "materials").value, "Steel");
  assert.equal(resolveConditionValue("Category", mat, metaProps, "materials").value, "Metal");
  assert.equal(resolveConditionValue("Description", mat, metaProps, "materials").value, undefined);
});

test("type object HasPropertySets and material property sets work end-to-end against IFC4", async () => {
  const ifc = [
    "ISO-10303-21;",
    "HEADER;",
    "FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');",
    "FILE_NAME('t.ifc','2026-01-01T00:00:00',(''),(''),'','','');",
    "FILE_SCHEMA(('IFC4'));",
    "ENDSEC;",
    "DATA;",
    "#1=IFCPERSON($,'A',$,$,$,$,$,$);",
    "#2=IFCORGANIZATION($,'O',$,$,$);",
    "#3=IFCPERSONANDORGANIZATION(#1,#2,$);",
    "#4=IFCAPPLICATION(#2,'1','x','x');",
    "#5=IFCOWNERHISTORY(#3,#4,$,.ADDED.,$,$,$,1);",
    "#10=IFCPROJECT('0YvctVUKr0kugbFTf53O9L',#5,'P',$,$,$,$,$,$);",
    "#11=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('REI 90'),$);",
    "#12=IFCPROPERTYSET('0YvctVUKr0kugbFTf53O9M',#5,'Pset_WallCommon',$,(#11));",
    "#20=IFCWALLTYPE('0YvctVUKr0kugbFTf53O9N',#5,'EXT-240',$,$,(#12),$,$,$,.STANDARD.);",
    "#30=IFCMATERIAL('Concrete','Structural','Concrete');",
    "#31=IFCPROPERTYSINGLEVALUE('MassDensity',$,IFCREAL(2400.),$);",
    "#32=IFCMATERIALPROPERTIES('Pset_MaterialCommon',$,(#31),#30);",
    "ENDSEC;",
    "END-ISO-10303-21;",
  ].join("\n");

  const tempModel = api.OpenModel(new TextEncoder().encode(ifc));
  try {
    const typeProps = await getAllElementProperties(api, tempModel, 20);
    assert.equal(typeProps.propertySets["Pset_WallCommon"]?.FireRating, "REI 90");
    assert.equal(
      await matchesRuleConditions(
        { expressID: 20, type: "IFCWALLTYPE" },
        [
          { property: "Type Name", operator: "equals", value: "EXT-240" },
          { property: "Pset_WallCommon.FireRating", operator: "equals", value: "REI 90" },
        ],
        "all",
        async () => typeProps,
        "types",
      ),
      true,
    );

    const matProps = materialToParsedProperties(await readMaterialProperties(api, tempModel, 30));
    assert.equal(
      await matchesRuleConditions(
        { expressID: 30, type: "IFCMATERIAL" },
        [
          { property: "Category", operator: "equals", value: "Concrete" },
          { property: "Pset_MaterialCommon.MassDensity", operator: "equals", value: 2400 },
        ],
        "all",
        async () => matProps,
        "materials",
      ),
      true,
    );

    assert.ok(propertyNames(api, tempModel).includes("Pset_MaterialCommon.MassDensity"));
  } finally {
    api.CloseModel(tempModel);
  }
});

test("conditions that do not exist on the target never match", async () => {
  const wallType = makeProps({ ifcType: "IFCWALLTYPE" });
  assert.equal(
    await matchesRuleConditions(
      { expressID: 20, type: "IFCWALLTYPE" },
      [{ property: "ObjectType", operator: "notEquals", value: "x" }],
      "all",
      async () => wallType,
      "types",
    ),
    false,
  );

  const material = materialToParsedProperties({
    modelID: 0,
    expressID: 30,
    name: "Concrete",
    propertySets: { MaterialOther: { X: "yes" } },
  });
  const matches = (property: string) =>
    matchesRuleConditions(
      { expressID: 30, type: "IFCMATERIAL" },
      [{ property, operator: "equals", value: "yes" }],
      "all",
      async () => material,
      "materials",
    );
  assert.equal(await matches("Material.X"), false);
  assert.equal(await matches("MaterialOther.X"), true);
});
