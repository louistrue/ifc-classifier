import assert from "node:assert/strict";
import { test } from "node:test";
import {
  filterMaterials,
  materialInstanceNodeKey,
  materialNodeKey,
  visibleMaterialRows,
} from "../lib/material-tree";
import { uncachedInstanceIdsInRange } from "../lib/type-tree";
import type { ModelMaterial } from "../services/material-index";

function makeMaterials(): ModelMaterial[] {
  return [
    {
      expressID: 30,
      name: "Concrete",
      description: "C30/37 structural",
      category: "Mineral",
      occurrences: Uint32Array.from([1, 2]),
    },
    {
      expressID: 31,
      name: "Insulation",
      category: "Thermal",
      occurrences: Uint32Array.from([2, 3]),
    },
    {
      expressID: 32,
      name: "Unused Steel",
      category: "Metal",
      occurrences: Uint32Array.from([]),
    },
  ];
}

test("filterMaterials searches name, category, description, and expressID and sorts by name", () => {
  const materials = makeMaterials();
  assert.deepEqual(
    filterMaterials(materials, "").map((m) => m.name),
    ["Concrete", "Insulation", "Unused Steel"],
  );
  assert.deepEqual(
    filterMaterials(materials, "c30").map((m) => m.expressID),
    [30],
  );
  assert.deepEqual(
    filterMaterials(materials, "thermal").map((m) => m.expressID),
    [31],
  );
  assert.deepEqual(
    filterMaterials(materials, "32").map((m) => m.expressID),
    [32],
  );
  assert.deepEqual(filterMaterials(materials, "glass"), []);
});

test("visibleMaterialRows gives unique keys even when one element uses multiple materials", () => {
  const materials = makeMaterials();
  const models = [
    { id: "m-loading", name: "Loading.ifc", modelID: null, materials: null },
    { id: "m-0", name: "Building.ifc", modelID: 0, materials },
  ];

  // Collapsed: loading + model + 3 materials
  const collapsed = visibleMaterialRows(models, new Set());
  assert.deepEqual(
    collapsed.map((r) => r.kind),
    ["loading", "model", "material", "material", "material"],
  );

  // Expanding both Concrete (1, 2) and Insulation (2, 3) lists occurrence 2 twice with distinct keys
  const expanded = visibleMaterialRows(
    models,
    new Set([materialNodeKey(0, 30), materialNodeKey(0, 31), materialNodeKey(0, 32)]),
  );
  assert.deepEqual(
    expanded.map((r) => r.key),
    [
      "model-materials-loading-m-loading",
      "model-materials-0",
      materialNodeKey(0, 30),
      materialInstanceNodeKey(0, 30, 1),
      materialInstanceNodeKey(0, 30, 2),
      materialNodeKey(0, 31),
      materialInstanceNodeKey(0, 31, 2),
      materialInstanceNodeKey(0, 31, 3),
      materialNodeKey(0, 32), // unused material has no occurrences to expand
    ],
  );
  assert.equal(new Set(expanded.map((r) => r.key)).size, expanded.length);
});

test("uncachedInstanceIdsInRange fetches only visible material occurrences plus overscan", () => {
  const occurrences = Uint32Array.from({ length: 10_000 }, (_, i) => i + 1);
  const rows = visibleMaterialRows(
    [
      {
        id: "m0",
        name: "Big.ifc",
        modelID: 0,
        materials: [{ expressID: 30, name: "Concrete", occurrences }],
      },
    ],
    new Set([materialNodeKey(0, 30)]),
  );
  assert.equal(rows.length, 10_002);

  const cached = new Set([50, 55]);
  const missing = uncachedInstanceIdsInRange(
    rows,
    50,
    60,
    (_modelID, id) => cached.has(id),
    5,
  );
  const requested = missing.get(0) ?? [];
  // Rows 45..65 -> expressIDs 44..64 (21 IDs minus 2 cached = 19)
  assert.equal(requested.length, 19);
  assert.equal(requested[0], 44);
  assert.equal(requested[requested.length - 1], 64);
  assert.equal(requested.includes(50), false);
  assert.equal(requested.includes(55), false);
});
