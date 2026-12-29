import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyClassificationAction,
  type ClassificationAction,
} from "../lib/classification-assignments";
import type { ElementRef } from "../lib/element-set";

const wall = { modelID: 0, expressID: 42 };
const otherWall = { modelID: 1, expressID: 42 };
const door = { modelID: 0, expressID: 17 };
const windowRef = { modelID: 0, expressID: 50 };

function fixture() {
  const items: Record<string, { name: string; elements?: ElementRef[] }> = {
    A: { name: "First", elements: [wall, door, wall, windowRef] },
    B: { name: "Second", elements: [otherWall, wall] },
    C: { name: "Unassigned" },
    D: { name: "Empty", elements: [] },
    E: { name: "Unrelated", elements: [otherWall] },
  };
  return items;
}

test("assign appends new model and express ID pairs in first-selection order", () => {
  const before = fixture();
  const selection = [door, otherWall, { ...otherWall }, { ...wall }, windowRef];
  const after = applyClassificationAction(before, { type: "assign", code: "A" }, selection);

  assert.deepEqual(after.A, {
    name: "First",
    elements: [wall, door, wall, windowRef, otherWall],
  });
  assert.equal(after.A.elements?.[4], otherWall);
  assert.equal(after.B, before.B);
  assert.deepEqual(before, fixture());

  const initialized = applyClassificationAction(
    before,
    { type: "assign", code: "C" },
    selection,
  );
  assert.deepEqual(initialized.C.elements, [door, otherWall, wall, windowRef]);
  assert.equal(initialized.C.elements?.[1], otherWall);
  assert.equal(before.C.elements, undefined);
});

test("unassign removes every matching occurrence from only the target code", () => {
  const before = fixture();
  const after = applyClassificationAction(before, { type: "unassign", code: "A" }, [
    { ...wall },
    wall,
    otherWall,
  ]);

  assert.deepEqual(after.A.elements, [door, windowRef]);
  assert.equal(after.A.elements?.[0], door);
  assert.equal(after.B, before.B);
  assert.deepEqual(before, fixture());
});

test("clear removes selected pairs across codes and shares untouched entries", () => {
  const before = fixture();
  const after = applyClassificationAction(before, { type: "clear" }, [door, wall, { ...wall }]);

  assert.deepEqual(Object.keys(after), Object.keys(before));
  assert.deepEqual(after.A.elements, [windowRef]);
  assert.deepEqual(after.B.elements, [otherWall]);
  assert.equal(after.B.elements?.[0], otherWall);
  for (const code of ["C", "D", "E"]) assert.equal(after[code], before[code]);
  assert.deepEqual(before, fixture());
});

test("empty, missing and redundant actions preserve state identity", () => {
  const before = fixture();
  function assertNoChange(action: ClassificationAction, selection: ElementRef[]) {
    assert.equal(applyClassificationAction(before, action, selection), before);
  }

  for (const type of ["assign", "unassign"] as const) {
    assertNoChange({ type, code: "B" }, []);
    assertNoChange({ type, code: "missing" }, [wall]);
  }
  assertNoChange({ type: "clear" }, []);
  assertNoChange({ type: "clear" }, [{ modelID: 2, expressID: 42 }]);
  assertNoChange({ type: "assign", code: "A" }, [{ ...wall }, door]);
  for (const code of ["C", "D", "E"]) {
    assertNoChange({ type: "unassign", code }, [wall]);
  }
});
