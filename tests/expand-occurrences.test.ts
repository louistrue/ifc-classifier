import assert from "node:assert/strict";
import { test } from "node:test";
import { expandToOccurrences, type ModelOccurrenceLookup } from "../lib/expand-occurrences";
import type { ElementRef } from "../lib/element-set";

const el = (expressID: number, modelID = 0): ElementRef => ({ modelID, expressID });

test("occurrences stay as-is and duplicates are removed", () => {
  const lookup: ModelOccurrenceLookup = { types: new Map(), materials: new Map() };
  assert.deepEqual(
    expandToOccurrences([el(10), el(20), el(10), el(30)], lookup),
    [el(10), el(20), el(30)],
  );
});

test("types and materials expand to occurrences without duplicates", () => {
  const lookup: ModelOccurrenceLookup = {
    types: new Map([
      [100, Uint32Array.from([1, 2, 3])],
      [101, Uint32Array.from([])],
    ]),
    materials: new Map([
      [200, Uint32Array.from([2, 3, 4])],
      [201, Uint32Array.from([])],
    ]),
  };

  assert.deepEqual(
    expandToOccurrences([el(5), el(100), el(200), el(1), el(101), el(201)], lookup),
    [el(5), el(1), el(2), el(3), el(4)],
  );
});

test("unused types and materials expand to nothing instead of passing through", () => {
  const lookup: ModelOccurrenceLookup = {
    types: new Map([[100, []]]),
    materials: new Map([[200, []]]),
  };
  assert.deepEqual(expandToOccurrences([el(100), el(200)], lookup), []);
});

test("per-model lookup isolates expressIDs across models", () => {
  const lookups = new Map<number, ModelOccurrenceLookup>([
    [0, { types: new Map([[100, [1, 2]]]), materials: new Map([[200, [2, 3]]]) }],
    [1, { types: new Map([[100, [10, 20]]]), materials: new Map() }],
  ]);

  assert.deepEqual(
    expandToOccurrences([el(100, 0), el(200, 0), el(100, 1), el(1, 1), el(7, 2), el(7, 2)], lookups),
    [el(1, 0), el(2, 0), el(3, 0), el(10, 1), el(20, 1), el(1, 1), el(7, 2)],
  );
});

test("handles 100k ids quickly without duplicates", () => {
  const count = 100_000;
  const half = Uint32Array.from({ length: count / 2 }, (_, i) => i + 1);
  const overlap = Uint32Array.from({ length: count / 2 }, (_, i) => i + count / 4 + 1);
  const lookup: ModelOccurrenceLookup = {
    types: new Map([[1_000_001, half]]),
    materials: new Map([[2_000_001, overlap]]),
  };

  const input: ElementRef[] = [el(1_000_001), el(2_000_001)];
  for (let i = 1; i <= count; i++) input.push(el(i));

  const start = performance.now();
  const expanded = expandToOccurrences(input, lookup);
  const elapsedMs = performance.now() - start;

  assert.equal(expanded.length, count);
  assert.equal(expanded[0].expressID, 1);
  assert.equal(expanded[expanded.length - 1].expressID, count);
  assert.ok(elapsedMs < 2000, `expected < 2000ms for 100k ids, took ${elapsedMs.toFixed(1)}ms`);
});
