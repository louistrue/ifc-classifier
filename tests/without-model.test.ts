import assert from "node:assert/strict";
import { test } from "node:test";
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
