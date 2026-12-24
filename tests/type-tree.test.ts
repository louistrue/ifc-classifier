import assert from "node:assert/strict";
import { test } from "node:test";
import {
  chunkIds,
  collectMissingInstanceIds,
  filterClassIndex,
  formatInstanceLabel,
  loadInstanceNamesInBatches,
  mergeModelNames,
  pruneModelCache,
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
  const natural = (c: string) => (c === "IFCCOLUMN" ? "Column" : "Wall");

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

test("collectMissingInstanceIds only requests uncached IDs of expanded type groups", () => {
  const index = makeClassIndex();
  const models = [
    { modelID: 0, classIndex: index, matchedByTypeClassNames: new Set<string>() },
  ];
  const known = new Map<number, Map<number, string | null>>([
    [0, new Map([[101, "Column A1"]])],
  ]);

  // Collapsed class/type -> nothing requested
  assert.equal(
    collectMissingInstanceIds(models, new Set(), known).size,
    0,
  );
  // Expanded class only -> nothing requested
  assert.equal(
    collectMissingInstanceIds(models, new Set(["0-class-IFCCOLUMN"]), known).size,
    0,
  );
  // Expanded class + type -> only uncached 102 requested
  const missing = collectMissingInstanceIds(
    models,
    new Set(["0-class-IFCCOLUMN", "0-type-10"]),
    known,
  );
  assert.deepEqual(missing.get(0), [102]);
});

test("loadInstanceNamesInBatches chunks large sets, drops removed models, and ignores late results", async () => {
  const ids = Array.from({ length: 1200 }, (_, i) => i + 1);
  assert.deepEqual(
    chunkIds(ids, 500).map((b) => b.length),
    [500, 500, 200],
  );

  // Batching and caching across batches
  const calls: number[][] = [];
  let cache = new Map<number, Map<number, string | null>>();
  let active = new Set([1]);
  await loadInstanceNamesInBatches({
    missingByModel: new Map([[1, [10, 11, 12, 13, 14]]]),
    batchSize: 2,
    fetchBatch: async (_modelID, batch) => {
      calls.push(batch);
      return new Map(batch.map((id) => [id, `Name ${id}`]));
    },
    isActive: (modelID) => active.has(modelID),
    onBatch: (modelID, fetched) => {
      cache = mergeModelNames(cache, modelID, fetched, active);
    },
  });
  assert.deepEqual(calls, [[10, 11], [12, 13], [14]]);
  assert.equal(cache.get(1)?.get(14), "Name 14");

  // Dropping a model removes its cached names
  active = new Set();
  cache = pruneModelCache(cache, active);
  assert.equal(cache.size, 0);

  // Late response arriving after model removal is ignored and subsequent batches are skipped
  const lateCalls: number[][] = [];
  let resolveBatch!: (value: Map<number, string | null>) => void;
  let modelStillLoaded = true;
  const delivered: number[] = [];

  const run = loadInstanceNamesInBatches({
    missingByModel: new Map([[2, [1, 2, 3, 4]]]),
    batchSize: 2,
    fetchBatch: async (_modelID, batch) => {
      lateCalls.push(batch);
      return new Promise((resolve) => {
        resolveBatch = resolve;
      });
    },
    isActive: () => modelStillLoaded,
    onBatch: (_modelID, fetched) => {
      delivered.push(...fetched.keys());
    },
  });

  // Model removed before the first batch resolves
  modelStillLoaded = false;
  resolveBatch(new Map([[1, "Late 1"], [2, "Late 2"]]));
  await run;

  assert.deepEqual(lateCalls, [[1, 2]]);
  assert.deepEqual(delivered, []);
});
