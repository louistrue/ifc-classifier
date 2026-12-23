import assert from "node:assert/strict";
import { test } from "node:test";
import { mapInGroups } from "../lib/map-in-groups";

test("results keep the order, and the calls of a group start together", async () => {
  const items = Array.from({ length: 450 }, (_, i) => i);
  let running = 0;
  let most = 0;
  const results = await mapInGroups(items, async (item) => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve, item % 3));
    running--;
    return item * 2;
  });
  assert.deepEqual(results, items.map((item) => item * 2));
  assert.equal(most, 200);
});
