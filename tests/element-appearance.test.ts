import assert from "node:assert/strict";
import { test } from "node:test";
import { elementAppearance, type AppearanceState } from "../lib/element-appearance";
import { ElementSet } from "../lib/element-set";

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

test("ElementSet reports what is new and tells models apart", () => {
  const set = new ElementSet([el(1)]);
  assert.equal(set.add(el(1)), false);
  assert.equal(set.add(el(1, 1)), true);
  assert.equal(set.has(el(1, 2)), false);
  assert.deepEqual([...set.idsIn(1)], [1]);
});
