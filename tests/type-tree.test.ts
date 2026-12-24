import assert from "node:assert/strict";
import { test } from "node:test";
import {
  classNodeKey,
  filterClassIndex,
  formatInstanceLabel,
  instanceNodeKey,
  typeGroupKey,
  uncachedInstanceIdsInRange,
  visibleTypeRows,
} from "../lib/type-tree";
import type { ClassIndex, TypeGroup } from "../services/type-index";

function makeClassIndex(): ClassIndex {
  const colTypeA: TypeGroup = {
    typeId: 10,
    typeName: "COL-TypeA",
    instances: Uint32Array.from([101, 102]),
  };
  const colTypeB: TypeGroup = {
    typeId: 11,
    typeName: "PILLAR-B",
    instances: Uint32Array.from([103]),
  };
  const untypedWalls: TypeGroup = {
    typeId: "UNDEFINED",
    typeName: "",
    instances: Uint32Array.from([201, 202]),
  };
  const untypedSlabs: TypeGroup = {
    typeId: "UNDEFINED",
    typeName: "",
    instances: Uint32Array.from([301]),
  };

  return new Map([
    [
      "IFCCOLUMN",
      {
        totalCount: 3,
        typeGroups: new Map<TypeGroup["typeId"], TypeGroup>([
          [10, colTypeA],
          [11, colTypeB],
        ]),
      },
    ],
    [
      "IFCWALL",
      {
        totalCount: 2,
        typeGroups: new Map<TypeGroup["typeId"], TypeGroup>([
          ["UNDEFINED", untypedWalls],
        ]),
      },
    ],
    [
      "IFCSLAB",
      {
        totalCount: 1,
        typeGroups: new Map<TypeGroup["typeId"], TypeGroup>([
          ["UNDEFINED", untypedSlabs],
        ]),
      },
    ],
  ]);
}

test("formatInstanceLabel renders Name with STEP id or falls back to Element <id>", () => {
  assert.deepEqual(formatInstanceLabel(1234, "Column A1"), {
    kind: "named",
    name: "Column A1",
    stepId: "#1234",
  });
  assert.deepEqual(formatInstanceLabel(1234, "  Column A1  "), {
    kind: "named",
    name: "Column A1",
    stepId: "#1234",
  });
  assert.deepEqual(formatInstanceLabel(1234, ""), {
    kind: "fallback",
    text: "Element 1234",
  });
  assert.deepEqual(formatInstanceLabel(1234, "   "), {
    kind: "fallback",
    text: "Element 1234",
  });
  assert.deepEqual(formatInstanceLabel(1234, null), {
    kind: "fallback",
    text: "Element 1234",
  });
  assert.deepEqual(formatInstanceLabel(1234, undefined), {
    kind: "fallback",
    text: "Element 1234",
  });
});

test("filterClassIndex matches type names, filters non-matching type groups, and updates counts", () => {
  const index = makeClassIndex();
  const natural = (c: string) =>
    c === "IFCCOLUMN" ? "Column" : c === "IFCWALL" ? "Wall" : "Slab";

  // Search by type name
  const byType = filterClassIndex(index, "col-typea", false, natural);
  assert.deepEqual([...byType.classIndex.keys()], ["IFCCOLUMN"]);
  assert.equal(byType.classIndex.get("IFCCOLUMN")?.totalCount, 2);
  assert.deepEqual(
    [...byType.classIndex.get("IFCCOLUMN")!.typeGroups.keys()],
    [10],
  );
  assert.equal(byType.matchedByTypeClassNames.has("IFCCOLUMN"), true);

  // Search by class natural name keeps all type groups under that class
  const byClass = filterClassIndex(index, "column", false, natural);
  assert.equal(byClass.classIndex.get("IFCCOLUMN")?.totalCount, 3);
  assert.deepEqual(
    [...byClass.classIndex.get("IFCCOLUMN")!.typeGroups.keys()],
    [10, 11],
  );

  // Power user off hides untyped-only classes
  const hiddenUntyped = filterClassIndex(index, "wall", false, natural);
  assert.equal(hiddenUntyped.classIndex.size, 0);

  // Power user on includes untyped-only classes
  const shownUntyped = filterClassIndex(index, "wall", true, natural);
  assert.deepEqual([...shownUntyped.classIndex.keys()], ["IFCWALL"]);
});

test("visibleTypeRows flattens models, respects collapse even after search, and gives unique keys", () => {
  const index = makeClassIndex();
  const models = [
    { id: "m-loading", name: "Loading.ifc", modelID: null, classIndex: null },
    { id: "m-0", name: "Building.ifc", modelID: 0, classIndex: index },
  ];

  // Collapsed by default: loading row + model row + 3 class rows
  const collapsed = visibleTypeRows(models, new Set());
  assert.deepEqual(
    collapsed.map((r) => r.kind),
    ["loading", "model", "class", "class", "class"],
  );

  // Expanding class + type includes its instances; collapsing the class hides them again
  const colClassKey = classNodeKey(0, "IFCCOLUMN");
  const colTypeKey = typeGroupKey(0, "IFCCOLUMN", 10);
  const expanded = visibleTypeRows(models, new Set([colClassKey, colTypeKey]));
  assert.deepEqual(
    expanded.map((r) => r.key),
    [
      "model-loading-m-loading",
      "model-types-0",
      colClassKey,
      colTypeKey,
      instanceNodeKey(0, 101),
      instanceNodeKey(0, 102),
      typeGroupKey(0, "IFCCOLUMN", 11),
      classNodeKey(0, "IFCWALL"),
      classNodeKey(0, "IFCSLAB"),
    ],
  );

  // Two classes with UNDEFINED type groups produce distinct row keys
  const bothUntyped = visibleTypeRows(
    models,
    new Set([classNodeKey(0, "IFCWALL"), classNodeKey(0, "IFCSLAB")]),
  );
  assert.equal(
    new Set(bothUntyped.map((r) => r.key)).size,
    bothUntyped.length,
  );
});

test("uncachedInstanceIdsInRange requests only visible rows plus overscan and skips cached IDs", () => {
  const largeInstances = Uint32Array.from({ length: 30_000 }, (_, i) => i + 1);
  const bigIndex: ClassIndex = new Map([
    [
      "IFCCOLUMN",
      {
        totalCount: 30_000,
        typeGroups: new Map([
          [10, { typeId: 10, typeName: "COL-TypeA", instances: largeInstances }],
        ]),
      },
    ],
  ]);

  const rows = visibleTypeRows(
    [{ id: "m0", name: "Big.ifc", modelID: 0, classIndex: bigIndex }],
    new Set([classNodeKey(0, "IFCCOLUMN"), typeGroupKey(0, "IFCCOLUMN", 10)]),
  );
  assert.equal(rows.length, 30_003);

  // Visible window rows 100..115 with overscan 5 -> rows 95..120 -> expressIDs 93..118 (26 IDs)
  const cached = new Set([95, 100]);
  const missing = uncachedInstanceIdsInRange(
    rows,
    100,
    115,
    (_modelID, id) => cached.has(id),
    5,
  );
  const requested = missing.get(0) ?? [];
  assert.equal(requested.length, 24);
  assert.equal(requested[0], 93);
  assert.equal(requested[requested.length - 1], 118);
  assert.equal(requested.includes(95), false);
  assert.equal(requested.includes(100), false);
  // Out-of-window IDs are never requested
  assert.equal(requested.includes(1), false);
  assert.equal(requested.includes(30_000), false);
});

test("a model without matching classes keeps its row", () => {
  const rows = visibleTypeRows([{ id: "a", name: "a.ifc", modelID: 0, classIndex: new Map() }], new Set());
  assert.deepEqual(rows.map(({ kind, key }) => [kind, key]), [["model", "model-types-0"]]);
});
