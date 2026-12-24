import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { IfcAPI, IFCWALL, IFCWINDOW } from "web-ifc";
import {
  evaluateConditionOperator,
  matchesRuleConditions,
  resolveConditionValue,
} from "../lib/rule-matcher";
import {
  getAllElementProperties,
  type ParsedElementProperties,
} from "../services/ifc-properties";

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
