import assert from "node:assert/strict";
import { test } from "node:test";
import {
  candidatesForRule,
  createRuleObjectCache,
  type RuleCandidateSource,
} from "../lib/rule-matcher";

const wall = { expressID: 1, type: "IFCWALL" };
const column = { expressID: 2, type: "IFCCOLUMN" };
const wallType = { expressID: 3, type: "IFCWALLTYPE" };
const point = { expressID: 4, type: "IFCCARTESIANPOINT" };
const candidates = [column, point, wallType, wall];
const classRule = {
  matchType: "any" as const,
  conditions: candidates.map(({ type }) => ({
    property: "Ifc Class",
    operator: "equals",
    value: type,
  })),
};

function createSource(load: RuleCandidateSource["objects"]): RuleCandidateSource {
  return {
    ...createRuleObjectCache(load),
    elementsOfClasses: async () => candidates,
    occurrenceLookup: async () => ({
      types: new Map([[wallType.expressID, [wall.expressID]]]),
      materials: new Map(),
    }),
    materials: async () => [],
  };
}

test("only explicit elements rules build object membership, once even for concurrent rules", async () => {
  let loads = 0;
  let visits = 0;
  // Track reads on the object snapshot separately from the class candidates.
  const snapshot = [wall, column, wallType].map((el) => ({
    type: el.type,
    get expressID() {
      visits++;
      return el.expressID;
    },
  }));
  const source = createSource(async () => {
    loads++;
    return snapshot;
  });

  assert.deepEqual(await candidatesForRule(classRule, source), candidates);
  assert.deepEqual(await candidatesForRule({ ...classRule, target: "types" }, source), [wallType]);
  assert.deepEqual(await candidatesForRule({ conditions: [], target: "materials" }, source), []);
  assert.equal(loads, 0);
  assert.equal(await candidatesForRule({ conditions: [] }, source), snapshot);
  assert.equal(loads, 1);
  assert.equal(visits, 0);

  const rule = { ...classRule, target: "elements" as const };
  const results = await Promise.all([candidatesForRule(rule, source), candidatesForRule(rule, source)]);
  assert.deepEqual(results, [[column, wall], [column, wall]]);
  assert.deepEqual(await candidatesForRule(rule, source), [column, wall]);
  assert.equal(visits, snapshot.length);
  assert.equal(loads, 1);
});

test("each source uses its own object IDs even when the loader is reused", async () => {
  let objects = [wall, wallType];
  const load = async () => objects;
  const first = createSource(load);
  const rule = { ...classRule, target: "elements" as const };
  assert.deepEqual(await candidatesForRule(rule, first), [wall]);

  objects = [column];
  const second = createSource(load);
  assert.deepEqual(await candidatesForRule(rule, second), [column]);
  assert.deepEqual(await candidatesForRule({ conditions: [], target: "elements" }, first), [wall]);
});
