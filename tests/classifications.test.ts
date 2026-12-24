import assert from "node:assert/strict";
import { test } from "node:test";
import {
  countClassifiedObjects,
  mergeNewClassifications,
  pickDefaultExportPreset,
  type ExportPresetCatalogs,
} from "../lib/classifications";
import type { ModelOccurrenceLookup } from "../lib/expand-occurrences";

interface TestClassification {
  code: string;
  name: string;
  color: string;
  elements?: Array<{ modelID: number; expressID: number }>;
}

test("batch merge adds missing classes in one step without overwriting existing ones or their elements", () => {
  const existingItem: TestClassification = {
    code: "Ss_25_10",
    name: "Custom edited wall systems",
    color: "#112233",
    elements: [{ modelID: 0, expressID: 42 }],
  };
  const existing: Record<string, TestClassification> = {
    Ss_25_10: existingItem,
  };

  const incoming: TestClassification[] = [
    { code: "Ss_25_10", name: "Wall systems", color: "#aaaaaa", elements: [] },
    { code: "Ss_25_20", name: "Roof systems", color: "#bbbbbb", elements: [] },
    { code: "Ss_25_20", name: "Duplicate should be ignored", color: "#cccccc", elements: [] },
    { code: "Ss_30_10", name: "Frame systems", color: "#dddddd" },
  ];

  const merged = mergeNewClassifications(existing, incoming);

  // Existing item and its assigned elements remain untouched.
  assert.equal(merged.Ss_25_10, existingItem);
  assert.deepEqual(merged.Ss_25_10.elements, [{ modelID: 0, expressID: 42 }]);

  // New items are added once with isolated element arrays.
  assert.deepEqual(merged.Ss_25_20, {
    code: "Ss_25_20",
    name: "Roof systems",
    color: "#bbbbbb",
    elements: [],
  });
  assert.notEqual(merged.Ss_25_20.elements, incoming[1].elements);
  assert.deepEqual(merged.Ss_30_10, {
    code: "Ss_30_10",
    name: "Frame systems",
    color: "#dddddd",
    elements: [],
  });

  // Does not mutate the original map.
  assert.deepEqual(Object.keys(existing), ["Ss_25_10"]);
});

test("batch merge returns the original object reference when every incoming code already exists", () => {
  const existing: Record<string, TestClassification> = {
    EF_15: { code: "EF_15", name: "Site elements", color: "#24d422", elements: [] },
  };
  const merged = mergeNewClassifications(existing, [
    { code: "EF_15", name: "Different name", color: "#000000", elements: [] },
  ]);
  assert.equal(merged, existing);
});

const CATALOGS: ExportPresetCatalogs = {
  ebkp: new Set(["A01.01", "C02.01", "C02.02"]),
  eccc_bat: new Set(["A01.01", "E01.01"]),
  cfc: new Set(["00", "211"]),
};

test("pickDefaultExportPreset picks Uniclass when eBKP-H and Ss are loaded but only Ss_15 is assigned", () => {
  const loaded = ["A01.01", "C02.01", "Ss_15", "Ss_20"];
  assert.equal(pickDefaultExportPreset(["Ss_15"], loaded, CATALOGS), "uniclass");
});

test("pickDefaultExportPreset lets the system covering the most assigned codes win and breaks ties by priority", () => {
  const loaded = ["A01.01", "C02.01", "E01.01", "211", "Ss_15", "Ss_20"];

  // 2 Uniclass vs 1 eBKP-H -> Uniclass wins.
  assert.equal(pickDefaultExportPreset(["C02.01", "Ss_15", "Ss_20"], loaded, CATALOGS), "uniclass");
  // Duplicate assigned code does not inflate count (1 Uniclass vs 1 eBKP-H -> ebkp wins tie).
  assert.equal(pickDefaultExportPreset(["Ss_15", "Ss_15", "C02.01"], loaded, CATALOGS), "ebkp");
  // Ties follow ebkp > eccc_bat > cfc > uniclass.
  assert.equal(pickDefaultExportPreset(["A01.01"], loaded, CATALOGS), "ebkp");
  assert.equal(pickDefaultExportPreset(["E01.01", "211"], loaded, CATALOGS), "eccc_bat");
  assert.equal(pickDefaultExportPreset(["211", "Ss_15"], loaded, CATALOGS), "cfc");
  // 2 CFC vs 1 eCCC-Bat -> CFC wins.
  assert.equal(pickDefaultExportPreset(["E01.01", "00", "211"], loaded, CATALOGS), "cfc");
});

test("pickDefaultExportPreset returns custom when assigned codes match no preset", () => {
  const loaded = ["A01.01", "Ss_15", "MY_CODE"];
  assert.equal(pickDefaultExportPreset(["MY_CODE"], loaded, CATALOGS), "custom");
});

test("pickDefaultExportPreset falls back to loaded codes by priority when no codes are assigned on the model", () => {
  assert.equal(pickDefaultExportPreset([], ["A01.01", "Ss_15"], CATALOGS), "ebkp");
  assert.equal(pickDefaultExportPreset([], ["E01.01", "211", "Ss_15"], CATALOGS), "eccc_bat");
  assert.equal(pickDefaultExportPreset([], ["211", "Ss_15"], CATALOGS), "cfc");
  assert.equal(pickDefaultExportPreset([], ["Ss_15"], CATALOGS), "uniclass");
  assert.equal(pickDefaultExportPreset([], ["MY_CODE"], CATALOGS), "custom");
});

test("countClassifiedObjects splits elements, types, and materials across models", () => {
  const lookups = new Map<number, ModelOccurrenceLookup>([
    [
      0,
      {
        types: new Map([
          [100, Uint32Array.from([1, 2])],
          [101, Uint32Array.from([])],
        ]),
        materials: new Map([
          [200, Uint32Array.from([1])],
          [201, Uint32Array.from([])],
        ]),
      },
    ],
    [
      1,
      {
        types: new Map([[10, Uint32Array.from([5])]]),
        materials: new Map([[20, Uint32Array.from([5])]]),
      },
    ],
  ]);

  assert.deepEqual(
    countClassifiedObjects(
      [
        { modelID: 0, expressID: 1 },
        { modelID: 0, expressID: 2 },
        { modelID: 0, expressID: 100 },
        { modelID: 0, expressID: 101 },
        { modelID: 0, expressID: 200 },
        { modelID: 1, expressID: 20 },
        { modelID: 2, expressID: 99 }, // model without lookup counts as element
      ],
      lookups,
    ),
    { total: 7, elements: 3, types: 2, materials: 2 },
  );

  assert.deepEqual(countClassifiedObjects(undefined, lookups), {
    total: 0,
    elements: 0,
    types: 0,
    materials: 0,
  });
});
