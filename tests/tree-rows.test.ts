import test from "node:test";
import assert from "node:assert/strict";
import { descendantIds, visibleTreeRows } from "../lib/tree-rows";

interface Node {
  expressID: number;
  children: Node[];
}
const node = (expressID: number, ...children: Node[]): Node => ({ expressID, children });
const tree = node(1, node(2, node(3), node(4)), node(5, node(6)));
const keyOf = (n: Node) => String(n.expressID);

test("only children of expanded nodes are visible, in tree order", () => {
  const rows = visibleTreeRows(tree, new Set(["1", "2"]), keyOf);
  assert.deepEqual(
    rows.map((row) => [row.key, row.level]),
    [["1", 0], ["2", 1], ["3", 2], ["4", 2], ["5", 1]],
  );
});

test("a collapsed parent hides expanded nodes below it", () => {
  assert.deepEqual(
    visibleTreeRows(tree, new Set(["2", "5"]), keyOf).map((row) => row.key),
    ["1"],
  );
});

test("descendant ids include the node itself", () => {
  assert.deepEqual(descendantIds(tree), [1, 2, 3, 4, 5, 6]);
});
