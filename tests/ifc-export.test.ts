import assert from "node:assert/strict";
import { test } from "node:test";
import { classify, entities, fetched, ifcFile, runtimes, validate, WALL_1, WALL_2 } from "./export-harness";
import { exportIfcWithClassificationsService as exportIfc } from "../services/ifc-export-service";

const CUSTOM = { name: "MyClassification" };
const FULL = {
  name: "eBKP-H",
  source: "CRB",
  edition: "2020",
  editionDate: "2020-03-01",
  description: "Kosten",
  specification: "https://example.com",
  referenceTokens: ["."],
};

// All schemas share one runtime here, as in a browser session.
for (const schema of ["IFC2X3", "IFC4", "IFC4X3_ADD2"]) {
  const is2x3 = schema === "IFC2X3";

  test(`${schema}: name-only system gives a valid file`, async () => {
    const out = await exportIfc(ifcFile(schema), classify("C2.1", "Wände", WALL_1, WALL_2), CUSTOM);
    assert.deepEqual(entities(out, "IFCCLASSIFICATION"), [
      is2x3
        ? "IFCCLASSIFICATION('Not specified','Not specified',$,'MyClassification');"
        : "IFCCLASSIFICATION($,$,$,'MyClassification',$,$,$);",
    ]);
    assert.match(entities(out, "IFCCLASSIFICATIONREFERENCE")[0], /'C2\.1','W\\X2\\00E4\\X0\\nde'/);
    assert.match(entities(out, "IFCRELASSOCIATESCLASSIFICATION")[0], /\(#11,#12\)/);
    assert.deepEqual(await validate(out), []);
  });

  test(`${schema}: all metadata fields give a valid file`, async () => {
    const out = await exportIfc(ifcFile(schema), classify("C2.1", "Wand", WALL_1), FULL);
    const [system] = entities(out, "IFCCLASSIFICATION");
    if (is2x3) {
      assert.match(system, /^IFCCLASSIFICATION\('CRB','2020',#\d+,'eBKP-H'\);$/);
      assert.deepEqual(entities(out, "IFCCALENDARDATE"), ["IFCCALENDARDATE(1,3,2020);"]);
    } else {
      assert.equal(
        system,
        "IFCCLASSIFICATION('CRB','2020','2020-03-01','eBKP-H','Kosten','https://example.com',('.'));"
      );
    }
    assert.deepEqual(await validate(out), []);
  });

  test(`${schema}: re-exporting adds nothing twice`, async () => {
    const data = classify("C2.1", "Wand", WALL_1);
    const first = await exportIfc(ifcFile(schema), data, FULL);
    const second = await exportIfc(first.buffer, data, FULL);
    for (const type of ["IFCCLASSIFICATION", "IFCCLASSIFICATIONREFERENCE", "IFCRELASSOCIATESCLASSIFICATION", "IFCCALENDARDATE"]) {
      assert.deepEqual(entities(second, type), entities(first, type), type);
    }

    // New codes and elements join the existing system.
    const third = await exportIfc(
      second.buffer,
      { ...classify("C2.1", "Wand", WALL_1, WALL_2), ...classify("C3", "Neu", WALL_2) },
      FULL
    );
    assert.equal(entities(third, "IFCCLASSIFICATION").length, 1);
    assert.equal(entities(third, "IFCCLASSIFICATIONREFERENCE").length, 2);
    assert.equal(entities(third, "IFCRELASSOCIATESCLASSIFICATION").length, 3);
    assert.deepEqual(await validate(third), []);
  });

  test(`${schema}: works without an IfcOwnerHistory`, async () => {
    const out = await exportIfc(ifcFile(schema, { ownerHistory: false }), classify("A", "a", WALL_1), CUSTOM);
    assert.equal(entities(out, "IFCOWNERHISTORY").length, 1);
    assert.match(entities(out, "IFCPERSON")[0], /^IFCPERSON\('N\/A','User','Default'/);
  });

  test(`${schema}: a different edition is a separate system`, async () => {
    const data = classify("A", "a", WALL_1);
    const first = await exportIfc(ifcFile(schema), data, { name: "S", source: "x", edition: "1" });
    const second = await exportIfc(first.buffer, data, { name: "S", source: "x", edition: "2" });
    assert.equal(entities(second, "IFCCLASSIFICATION").length, 2);
  });
}

test("files written by the old exporter are completed on re-export", async () => {
  const extra = "#20=IFCCLASSIFICATION($,$,$,'MyClassification');";
  const out = await exportIfc(ifcFile("IFC2X3", { extra }), classify("A", "a", WALL_1), {
    ...CUSTOM,
    edition: "2",
  });
  assert.deepEqual(entities(out, "IFCCLASSIFICATION"), [
    "IFCCLASSIFICATION('Not specified','2',$,'MyClassification');",
  ]);
});

test("one runtime served all schemas and each wheel was fetched once", () => {
  assert.equal(runtimes.length, 1);
  assert.deepEqual([...fetched].sort(), ["core", "python", "schema_ifc2x3", "schema_ifc4", "schema_ifc4x3_add2"]);
});

for (const declared of ["IFC4X3", "IFC4X3_ADD1", "IFC4X3_TC1", "IFC4_ADD2", "IFC4_ADD2_TC1", "ifc4", "Ifc2x3"]) {
  test(`declared schema ${declared} is accepted and kept`, async () => {
    const out = await exportIfc(ifcFile(declared), classify("A", "a", WALL_1), CUSTOM);
    assert.ok(new TextDecoder().decode(out).includes(`FILE_SCHEMA(('${declared}'));`));
    assert.equal(entities(out, "IFCRELASSOCIATESCLASSIFICATION").length, 1);
  });
}
