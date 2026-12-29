import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildClassificationTints,
  elementAppearance,
  type AppearanceState,
} from "../lib/element-appearance";
import { ElementSet } from "../lib/element-set";
import type { ModelOccurrenceLookup } from "../lib/expand-occurrences";

const el = (expressID: number, modelID = 0) => ({ modelID, expressID });
const state = (changes: Partial<AppearanceState> = {}): AppearanceState => ({
  classifications: {
    A: { color: "#ff0000", elements: [el(1), el(2)] },
    B: { color: "#00ff00", elements: [el(2), el(3), el(9, 1)] },
    empty: { color: "#0000ff", elements: [] },
  },
  highlightedClassificationCode: null,
  showAllClassificationColors: false,
  userHiddenElements: [],
  selectedElements: [],
  ...changes,
});

test("elements keep their own material by default", () => {
  assert.deepEqual(elementAppearance(0, state())(1), { visible: true, material: "original" });
});

test("classification colours: the first classification wins, the rest fades", () => {
  const of = elementAppearance(0, state({ showAllClassificationColors: true }));
  assert.deepEqual(of(2), { visible: true, material: { color: "#ff0000", opacity: 0.9 } });
  assert.deepEqual(of(3), { visible: true, material: { color: "#00ff00", opacity: 0.9 } });
  assert.deepEqual(of(9), { visible: true, material: { color: "#cccccc", opacity: 0.1 } });
});

test("a highlighted classification isolates its elements, an empty one does not", () => {
  const of = elementAppearance(0, state({ highlightedClassificationCode: "A" }));
  assert.deepEqual(of(1), { visible: true, material: { color: "#ff0000", opacity: 0.7 } });
  assert.equal(of(3).visible, false);
  const none = elementAppearance(0, state({ highlightedClassificationCode: "empty" }));
  assert.deepEqual(none(3), { visible: true, material: "original" });
});

test("hidden beats colours, selected beats hidden, other models do not matter", () => {
  const of = elementAppearance(0, state({
    showAllClassificationColors: true,
    userHiddenElements: [el(1), el(2), el(3, 1)],
    selectedElements: [el(2), el(1, 1)],
  }));
  assert.equal(of(1).visible, false);
  assert.deepEqual(of(2), { visible: true, material: "selected" });
  assert.equal(of(3).visible, true);
});

test("selection expands only local types and materials, including overlaps and unused IDs", () => {
  const local: ModelOccurrenceLookup = {
    types: new Map([[100, [1, 1, 2]], [101, []]]),
    materials: new Map([[100, [4]], [101, [5]], [200, [2, 3]], [201, []]]),
  };
  const other: ModelOccurrenceLookup = {
    types: new Map([[100, [6]]]),
    materials: new Map(),
  };
  const selection = state({
    selectedElements: [el(100), el(100, 1), el(2), el(200), el(200), el(101), el(201)],
    userHiddenElements: [el(3)],
    previewElements: [el(6, 1)],
    occurrenceLookup: new Map([[0, local], [1, other]]),
  });
  const selected = { visible: true, material: "selected" };
  const hidden = { visible: false, material: "original" };
  for (const occurrenceLookup of [selection.occurrenceLookup, local]) {
    const of = elementAppearance(0, { ...selection, occurrenceLookup });
    for (const id of [1, 2, 3]) assert.deepEqual(of(id), selected);
    // A type wins even when empty. Expanded source IDs are never selected.
    for (const id of [4, 5, 6, 100, 101, 200, 201]) assert.deepEqual(of(id), hidden);
  }
  const ofOther = elementAppearance(1, selection);
  assert.deepEqual(ofOther(6), selected);
  assert.deepEqual(ofOther(1), hidden);
});

test("selection keeps direct IDs when the model or the entire lookup is missing", () => {
  const other: ModelOccurrenceLookup = { types: new Map([[100, [1]]]), materials: new Map() };
  for (const occurrenceLookup of [undefined, new Map([[0, other]])]) {
    const of = elementAppearance(1, state({
      occurrenceLookup,
      selectedElements: [el(100, 1), el(1), el(100, 1)],
    }));
    assert.deepEqual(of(100), { visible: true, material: "selected" });
    assert.deepEqual(of(1), { visible: true, material: "original" });
  }
});

test("ElementSet reports what is new and tells models apart", () => {
  const set = new ElementSet([el(1)]);
  assert.equal(set.add(el(1)), false);
  assert.equal(set.add(el(1, 1)), true);
  assert.equal(set.has(el(1, 2)), false);
  assert.deepEqual([...set.idsIn(1)], [1]);
});

test("colour precedence: direct element wins over type, type wins over material, multi-material is stable", () => {
  const lookup: ModelOccurrenceLookup = {
    types: new Map([
      [100, Uint32Array.from([1, 2])],
      [101, Uint32Array.from([])], // unused type
    ]),
    materials: new Map([
      [200, Uint32Array.from([1, 2, 3, 4])],
      [201, Uint32Array.from([3, 5])],
      [202, Uint32Array.from([])], // unused material
    ]),
  };

  // Deliberately list material classification FIRST, type SECOND, direct LAST
  const classifications = {
    MAT_A: { color: "#111111", elements: [el(200), el(202)] },
    MAT_B: { color: "#222222", elements: [el(201)] },
    TYPE_C: { color: "#333333", elements: [el(100), el(101)] },
    DIRECT_D: { color: "#444444", elements: [el(1)] },
  };

  const of = elementAppearance(0, {
    classifications,
    highlightedClassificationCode: null,
    showAllClassificationColors: true,
    userHiddenElements: [],
    selectedElements: [],
    occurrenceLookup: lookup,
  });

  // 1 has direct + type + material -> direct wins
  assert.deepEqual(of(1), { visible: true, material: { color: "#444444", opacity: 0.9 } });
  // 2 has type + material -> type wins
  assert.deepEqual(of(2), { visible: true, material: { color: "#333333", opacity: 0.9 } });
  // 3 has two materials (200 in MAT_A, 201 in MAT_B) -> first classification wins stably
  assert.deepEqual(of(3), { visible: true, material: { color: "#111111", opacity: 0.9 } });
  // 4 has only material 200 -> MAT_A
  assert.deepEqual(of(4), { visible: true, material: { color: "#111111", opacity: 0.9 } });
  // 5 has only material 201 -> MAT_B
  assert.deepEqual(of(5), { visible: true, material: { color: "#222222", opacity: 0.9 } });
  // 6 is unclassified -> faded
  assert.deepEqual(of(6), { visible: true, material: { color: "#cccccc", opacity: 0.1 } });
  // Unused type/material IDs themselves do not pollute tints
  assert.deepEqual(of(101), { visible: true, material: { color: "#cccccc", opacity: 0.1 } });
  assert.deepEqual(of(202), { visible: true, material: { color: "#cccccc", opacity: 0.1 } });

  // Precomputed tints match and can be reused without re-expanding
  const precomputed = buildClassificationTints(0, classifications, lookup);
  assert.equal(precomputed.get(1)?.color, "#444444");
  assert.equal(precomputed.get(2)?.color, "#333333");
  assert.equal(precomputed.get(3)?.color, "#111111");
  const ofPrecomputed = elementAppearance(0, {
    classifications: {},
    highlightedClassificationCode: null,
    showAllClassificationColors: true,
    userHiddenElements: [],
    selectedElements: [],
    precomputedTints: precomputed,
  });
  assert.deepEqual(ofPrecomputed(2), { visible: true, material: { color: "#333333", opacity: 0.9 } });
});

test("highlighting, rule preview, selection, and hiding expand types and materials to occurrences", () => {
  const lookup: ModelOccurrenceLookup = {
    types: new Map([
      [100, Uint32Array.from([1, 2])],
      [101, Uint32Array.from([])],
    ]),
    materials: new Map([
      [200, Uint32Array.from([2, 3])],
      [201, Uint32Array.from([])],
    ]),
  };

  const classifications = {
    BY_TYPE: { color: "#ff0000", elements: [el(100)] },
    BY_MAT: { color: "#00ff00", elements: [el(200)] },
    UNUSED: { color: "#0000ff", elements: [el(101), el(201)] },
  };

  // Highlighting a classification with a type colours & isolates its occurrences
  const highlightType = elementAppearance(0, {
    classifications,
    highlightedClassificationCode: "BY_TYPE",
    showAllClassificationColors: false,
    userHiddenElements: [],
    selectedElements: [],
    occurrenceLookup: lookup,
  });
  assert.deepEqual(highlightType(1), { visible: true, material: { color: "#ff0000", opacity: 0.7 } });
  assert.deepEqual(highlightType(2), { visible: true, material: { color: "#ff0000", opacity: 0.7 } });
  assert.equal(highlightType(3).visible, false);

  // Highlighting a classification containing only unused types/materials does not hide the model
  const highlightUnused = elementAppearance(0, {
    classifications,
    highlightedClassificationCode: "UNUSED",
    showAllClassificationColors: false,
    userHiddenElements: [],
    selectedElements: [],
    occurrenceLookup: lookup,
  });
  assert.deepEqual(highlightUnused(1), { visible: true, material: "original" });
  assert.deepEqual(highlightUnused(3), { visible: true, material: "original" });

  // Rule preview uses previewElements instead of classification's currently stored elements
  const previewMat = elementAppearance(0, {
    classifications,
    highlightedClassificationCode: "BY_TYPE",
    previewElements: [el(200)],
    showAllClassificationColors: false,
    userHiddenElements: [],
    selectedElements: [],
    occurrenceLookup: lookup,
  });
  assert.equal(previewMat(1).visible, false);
  assert.deepEqual(previewMat(2), { visible: true, material: { color: "#ff0000", opacity: 0.7 } });
  assert.deepEqual(previewMat(3), { visible: true, material: { color: "#ff0000", opacity: 0.7 } });

  // Selection and hiding expand types/materials to their occurrences
  const selAndHide = elementAppearance(0, {
    classifications,
    highlightedClassificationCode: null,
    showAllClassificationColors: false,
    userHiddenElements: [el(200)],
    selectedElements: [el(100)],
    occurrenceLookup: lookup,
  });
  assert.deepEqual(selAndHide(1), { visible: true, material: "selected" });
  assert.deepEqual(selAndHide(2), { visible: true, material: "selected" }); // selected beats hidden
  assert.equal(selAndHide(3).visible, false); // hidden through material 200
});
