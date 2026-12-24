import assert from "node:assert/strict";
import { test } from "node:test";
import { countClassifiedObjects } from "../lib/classifications";
import type { ModelOccurrenceLookup } from "../lib/expand-occurrences";
import { withoutModel } from "../lib/without-model";

const el = (modelID: number, expressID: number) => ({ modelID, expressID });

test("removing a model takes its elements out of every classification", () => {
  const classifications: Record<string, { name: string; elements?: ReturnType<typeof el>[] }> = {
    A: { name: "A", elements: [el(0, 1), el(1, 1), el(0, 2)] },
    B: { name: "B", elements: [el(1, 5)] },
    C: { name: "C", elements: [] },
    D: { name: "D" },
  };
  const result: typeof classifications = withoutModel(classifications, 0);
  assert.deepEqual<unknown>(result, {
    ...classifications,
    A: { name: "A", elements: [el(1, 1)] },
  });
  assert.equal(result.B, classifications.B);
  assert.equal(classifications.A.elements?.length, 3);
});

test("removing a model also removes its classified types and materials", () => {
  const lookups = new Map<number, ModelOccurrenceLookup>([
    [0, { types: new Map([[100, [1]]]), materials: new Map([[200, [1]]]) }],
    [1, { types: new Map([[100, [5]]]), materials: new Map([[200, [5]]]) }],
  ]);
  const classifications = {
    A: {
      name: "Mixed",
      elements: [el(0, 1), el(0, 100), el(0, 200), el(1, 5), el(1, 100), el(1, 200)],
    },
    B: {
      name: "Model 0 materials only",
      elements: [el(0, 200)],
    },
  };

  const remaining = withoutModel(classifications, 0);
  assert.deepEqual(remaining.A.elements, [el(1, 5), el(1, 100), el(1, 200)]);
  assert.deepEqual(remaining.B.elements, []);

  lookups.delete(0);
  assert.deepEqual(countClassifiedObjects(remaining.A.elements, lookups), {
    total: 3,
    elements: 1,
    types: 1,
    materials: 1,
  });
  assert.deepEqual(countClassifiedObjects(remaining.B.elements, lookups), {
    total: 0,
    elements: 0,
    types: 0,
    materials: 0,
  });
});
