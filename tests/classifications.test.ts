import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeNewClassifications } from "../lib/classifications";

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
