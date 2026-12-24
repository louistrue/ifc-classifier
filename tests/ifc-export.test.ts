import assert from "node:assert/strict";
import { test } from "node:test";
import { classify, entities, fetched, ifcFile, runtimes, validate, WALL_1, WALL_2 } from "./export-harness";
import { exportIfcWithClassificationsService as exportIfc, IfcExportError } from "../services/ifc-export-service";

const WALL_TYPE = 20;
const MAT_CONCRETE = 30;
const MAT_STEEL = 31;
const MAT_GLASS = 32;
const LAYER_SET = 42;
const POINT = 8;

function richModel(schema: string, extraLines: string[] = []): ArrayBuffer {
  const is2x3 = /^ifc2x3/i.test(schema);
  const mat = (id: number, name: string, desc: string, cat: string) =>
    is2x3 ? `#${id}=IFCMATERIAL('${name}');` : `#${id}=IFCMATERIAL('${name}',${desc},${cat});`;
  const lines = [
    `#${WALL_TYPE}=IFCWALLTYPE('3YvctVUKr0kugbFTf53O01',#5,'WallType A',$,$,$,$,$,$,.STANDARD.);`,
    `#21=IFCRELDEFINESBYTYPE('3YvctVUKr0kugbFTf53O02',#5,$,$,(#${WALL_1},#${WALL_2}),#${WALL_TYPE});`,
    mat(MAT_CONCRETE, "Concrete", "'C30/37'", "'concrete'"),
    mat(MAT_STEEL, "Steel", "$", "'steel'"),
    mat(MAT_GLASS, "Glass", "$", "'glass'"),
    `#40=IFCMATERIALLIST((#${MAT_CONCRETE},#${MAT_STEEL}));`,
    is2x3
      ? `#41=IFCMATERIALLAYER(#${MAT_CONCRETE},0.2,$);`
      : `#41=IFCMATERIALLAYER(#${MAT_CONCRETE},0.2,$,'Core',$,$,$);`,
    is2x3
      ? `#${LAYER_SET}=IFCMATERIALLAYERSET((#41),'Wall Layers');`
      : `#${LAYER_SET}=IFCMATERIALLAYERSET((#41),'Wall Layers',$);`,
    is2x3
      ? `#43=IFCMATERIALLAYERSETUSAGE(#${LAYER_SET},.AXIS2.,.POSITIVE.,0.);`
      : `#43=IFCMATERIALLAYERSETUSAGE(#${LAYER_SET},.AXIS2.,.POSITIVE.,0.,$);`,
    `#44=IFCRELASSOCIATESMATERIAL('3YvctVUKr0kugbFTf53O03',#5,$,$,(#${WALL_TYPE}),#${LAYER_SET});`,
    `#45=IFCRELASSOCIATESMATERIAL('3YvctVUKr0kugbFTf53O04',#5,$,$,(#${WALL_1}),#43);`,
    `#46=IFCRELASSOCIATESMATERIAL('3YvctVUKr0kugbFTf53O05',#5,$,$,(#${WALL_2}),#40);`,
  ];
  if (!is2x3) {
    lines.push(
      `#14=IFCWALL('3YvctVUKr0kugbFTf53O06',#5,'Wand 3',$,$,$,$,$,$);`,
      `#15=IFCWALL('3YvctVUKr0kugbFTf53O07',#5,'Wand 4',$,$,$,$,$,$);`,
      `#16=IFCWALL('3YvctVUKr0kugbFTf53O0A',#5,'Wand 5',$,$,$,$,$,$);`,
      `#50=IFCMATERIALCONSTITUENT('Glazing',$,#${MAT_GLASS},$,$);`,
      `#51=IFCMATERIALCONSTITUENTSET('Window Composite',$,(#50));`,
      `#52=IFCCARTESIANPOINT((0.,0.));`,
      `#53=IFCAXIS2PLACEMENT2D(#52,$);`,
      `#54=IFCRECTANGLEPROFILEDEF(.AREA.,$,#53,0.2,0.3);`,
      `#55=IFCMATERIALPROFILE('Section',$,#${MAT_STEEL},#54,$,$);`,
      `#56=IFCMATERIALPROFILESET('Beam Profile',$,(#55),$);`,
      `#57=IFCMATERIALPROFILESETUSAGE(#56,$,$);`,
      `#58=IFCRELASSOCIATESMATERIAL('3YvctVUKr0kugbFTf53O08',#5,$,$,(#14),#51);`,
      `#59=IFCRELASSOCIATESMATERIAL('3YvctVUKr0kugbFTf53O09',#5,$,$,(#15),#57);`,
      `#60=IFCMATERIALPROFILE('End',$,#${MAT_CONCRETE},#54,$,$);`,
      `#61=IFCMATERIALPROFILESET('Beam End',$,(#60),$);`,
      `#62=IFCMATERIALPROFILESETUSAGETAPERING(#56,$,$,#61,$);`,
      `#63=IFCRELASSOCIATESMATERIAL('3YvctVUKr0kugbFTf53O0B',#5,$,$,(#16),#62);`,
    );
  }
  lines.push(...extraLines);
  return ifcFile(schema, { extra: lines.join("\n") });
}

function refIdOf(ifc: Uint8Array, code: string): string {
  const line = new TextDecoder()
    .decode(ifc)
    .split(/\r?\n/)
    .find((l) => /^#\d+=IFCCLASSIFICATIONREFERENCE\(/.test(l) && l.includes(`'${code}'`));
  assert.ok(line, `classification reference ${code} not found`);
  return line.match(/^#(\d+)=/)![1];
}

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

  test(`${schema}: type objects use IfcRelAssociatesClassification and re-export adds nothing`, async () => {
    const data = classify("Ss_25_10", "Wall systems", WALL_TYPE);
    const first = await exportIfc(richModel(schema), data, FULL);
    const refId = refIdOf(first, "Ss_25_10");
    assert.equal(entities(first, "IFCRELASSOCIATESCLASSIFICATION").length, 1);
    assert.match(entities(first, "IFCRELASSOCIATESCLASSIFICATION")[0], new RegExp(`\\(#${WALL_TYPE}\\),#${refId}\\)`));
    assert.deepEqual(await validate(first), []);

    const second = await exportIfc(first.buffer, data, FULL);
    for (const type of ["IFCCLASSIFICATION", "IFCCLASSIFICATIONREFERENCE", "IFCRELASSOCIATESCLASSIFICATION"]) {
      assert.deepEqual(entities(second, type), entities(first, type), type);
    }
    assert.deepEqual(await validate(second), []);
  });

  test(`${schema}: materials use the schema-valid relation, preserve material sets, and re-export adds nothing`, async () => {
    const data = classify("Pr_20_31", "Concrete and steel", MAT_CONCRETE, MAT_STEEL);
    const first = await exportIfc(richModel(schema), data, FULL);
    const refId = refIdOf(first, "Pr_20_31");
    assert.equal(entities(first, "IFCRELASSOCIATESCLASSIFICATION").length, 0);

    if (is2x3) {
      assert.equal(entities(first, "IFCEXTERNALREFERENCERELATIONSHIP").length, 0);
      assert.deepEqual(entities(first, "IFCMATERIALCLASSIFICATIONRELATIONSHIP"), [
        `IFCMATERIALCLASSIFICATIONRELATIONSHIP((#${refId}),#${MAT_CONCRETE});`,
        `IFCMATERIALCLASSIFICATIONRELATIONSHIP((#${refId}),#${MAT_STEEL});`,
      ]);
    } else {
      assert.equal(entities(first, "IFCMATERIALCLASSIFICATIONRELATIONSHIP").length, 0);
      assert.deepEqual(entities(first, "IFCEXTERNALREFERENCERELATIONSHIP"), [
        `IFCEXTERNALREFERENCERELATIONSHIP($,$,#${refId},(#${MAT_CONCRETE},#${MAT_STEEL}));`,
      ]);
    }

    // Existing material structures survive the round-trip intact.
    assert.equal(entities(first, "IFCMATERIALLIST").length, 1);
    assert.equal(entities(first, "IFCMATERIALLAYERSET").length, 1);
    assert.equal(entities(first, "IFCMATERIALLAYERSETUSAGE").length, 1);
    if (!is2x3) {
      assert.equal(entities(first, "IFCMATERIALCONSTITUENTSET").length, 1);
      assert.equal(entities(first, "IFCMATERIALPROFILESET").length, 2);
      assert.equal(entities(first, "IFCMATERIALPROFILESETUSAGETAPERING").length, 1);
      assert.equal(entities(first, "IFCMATERIALPROFILESETUSAGE").length, 1);
    }
    assert.deepEqual(await validate(first), []);

    const second = await exportIfc(first.buffer, data, FULL);
    for (const type of [
      "IFCCLASSIFICATION",
      "IFCCLASSIFICATIONREFERENCE",
      "IFCEXTERNALREFERENCERELATIONSHIP",
      "IFCMATERIALCLASSIFICATIONRELATIONSHIP",
    ]) {
      assert.deepEqual(entities(second, type), entities(first, type), type);
    }

    // Adding a second code to an already-classified material stays schema-valid
    // (IFC2X3 reuses the single SET [0:1] relation per material).
    const both = { ...data, ...classify("Pr_20_85", "Structural", MAT_CONCRETE) };
    const third = await exportIfc(second.buffer, both, FULL);
    const ref1 = refIdOf(third, "Pr_20_31");
    const ref2 = refIdOf(third, "Pr_20_85");
    if (is2x3) {
      const rels = entities(third, "IFCMATERIALCLASSIFICATIONRELATIONSHIP");
      assert.equal(rels.length, 2);
      assert.ok(rels.includes(`IFCMATERIALCLASSIFICATIONRELATIONSHIP((#${ref1},#${ref2}),#${MAT_CONCRETE});`));
    } else {
      assert.equal(entities(third, "IFCEXTERNALREFERENCERELATIONSHIP").length, 2);
    }
    assert.deepEqual(await validate(third), []);

    // Re-exporting both codes adds nothing.
    const fourth = await exportIfc(third.buffer, both, FULL);
    for (const type of [
      "IFCCLASSIFICATIONREFERENCE",
      "IFCEXTERNALREFERENCERELATIONSHIP",
      "IFCMATERIALCLASSIFICATIONRELATIONSHIP",
    ]) {
      assert.deepEqual(entities(fourth, type), entities(third, type), type);
    }
  });

  test(`${schema}: one code can cover occurrence, type, and material with one shared reference`, async () => {
    const mixed = classify("MIX_1", "Mixed", WALL_1, WALL_TYPE, MAT_CONCRETE);
    const first = await exportIfc(richModel(schema), mixed, FULL);
    assert.equal(entities(first, "IFCCLASSIFICATIONREFERENCE").length, 1);
    const refId = refIdOf(first, "MIX_1");
    assert.match(
      entities(first, "IFCRELASSOCIATESCLASSIFICATION")[0],
      new RegExp(`\\(#${WALL_1},#${WALL_TYPE}\\),#${refId}\\)`)
    );
    if (is2x3) {
      assert.deepEqual(entities(first, "IFCMATERIALCLASSIFICATIONRELATIONSHIP"), [
        `IFCMATERIALCLASSIFICATIONRELATIONSHIP((#${refId}),#${MAT_CONCRETE});`,
      ]);
    } else {
      assert.deepEqual(entities(first, "IFCEXTERNALREFERENCERELATIONSHIP"), [
        `IFCEXTERNALREFERENCERELATIONSHIP($,$,#${refId},(#${MAT_CONCRETE}));`,
      ]);
    }
    assert.deepEqual(await validate(first), []);

    // Re-exporting the same mixed code adds nothing.
    const second = await exportIfc(first.buffer, mixed, FULL);
    for (const type of [
      "IFCCLASSIFICATIONREFERENCE",
      "IFCRELASSOCIATESCLASSIFICATION",
      "IFCEXTERNALREFERENCERELATIONSHIP",
      "IFCMATERIALCLASSIFICATIONRELATIONSHIP",
    ]) {
      assert.deepEqual(entities(second, type), entities(first, type), type);
    }

    // Reusing an existing reference when later adding a type and material.
    const occOnly = await exportIfc(richModel(schema), classify("MIX_1", "Mixed", WALL_1), FULL);
    const extended = await exportIfc(occOnly.buffer, mixed, FULL);
    assert.equal(entities(extended, "IFCCLASSIFICATIONREFERENCE").length, 1);
    assert.deepEqual(await validate(extended), []);
  });

  test(`${schema}: non-classifiable entities are skipped and fail with NO_ELEMENTS when nothing remains`, async () => {
    const partial = await exportIfc(richModel(schema), classify("A", "a", POINT, LAYER_SET, MAT_CONCRETE), CUSTOM);
    assert.equal(entities(partial, "IFCCLASSIFICATIONREFERENCE").length, 1);
    assert.equal(entities(partial, "IFCRELASSOCIATESCLASSIFICATION").length, 0);
    assert.deepEqual(await validate(partial), []);

    await assert.rejects(
      exportIfc(richModel(schema), classify("A", "a", POINT, LAYER_SET), CUSTOM),
      (err: unknown) => err instanceof IfcExportError && err.code === "NO_ELEMENTS"
    );
  });

  if (!is2x3) {
    test(`${schema}: pre-existing IfcMaterialClassificationRelationship is recognized without duplicating`, async () => {
      const existing = [
        `#80=IFCCLASSIFICATION('CRB','2020','2020-03-01','eBKP-H','Kosten','https://example.com',('.'));`,
        `#81=IFCCLASSIFICATIONREFERENCE($,'M1','Concrete',#80,$,$);`,
        `#82=IFCMATERIALCLASSIFICATIONRELATIONSHIP((#81),#${MAT_CONCRETE});`,
      ];
      const out = await exportIfc(richModel(schema, existing), classify("M1", "Concrete", MAT_CONCRETE), FULL);
      assert.equal(entities(out, "IFCCLASSIFICATIONREFERENCE").length, 1);
      assert.equal(entities(out, "IFCMATERIALCLASSIFICATIONRELATIONSHIP").length, 1);
      assert.equal(entities(out, "IFCEXTERNALREFERENCERELATIONSHIP").length, 0);
      assert.deepEqual(await validate(out), []);

      // Adding another material to M1 reuses #81 and skips MAT_CONCRETE.
      const added = await exportIfc(
        out.buffer,
        classify("M1", "Concrete", MAT_CONCRETE, MAT_STEEL),
        FULL,
      );
      assert.equal(entities(added, "IFCCLASSIFICATIONREFERENCE").length, 1);
      assert.deepEqual(entities(added, "IFCEXTERNALREFERENCERELATIONSHIP"), [
        `IFCEXTERNALREFERENCERELATIONSHIP($,$,#81,(#${MAT_STEEL}));`,
      ]);
      assert.deepEqual(await validate(added), []);
    });

    test(`${schema}: nested ReferencedSource chain is recognized and reused for occurrences, types and materials`, async () => {
      const existing = [
        `#80=IFCCLASSIFICATION('CRB','2020','2020-03-01','eBKP-H','Kosten','https://example.com',('.'));`,
        `#81=IFCCLASSIFICATIONREFERENCE($,'P','Parent',#80,$,$);`,
        `#82=IFCCLASSIFICATIONREFERENCE($,'A','Child A',#81,$,$);`,
        `#83=IFCRELASSOCIATESCLASSIFICATION('3YvctVUKr0kugbFTf53O10',#5,$,$,(#${WALL_1},#${WALL_TYPE}),#82);`,
        `#84=IFCEXTERNALREFERENCERELATIONSHIP($,$,#82,(#${MAT_CONCRETE}));`,
      ];
      const same = classify("A", "Child A", WALL_1, WALL_TYPE, MAT_CONCRETE);
      const out = await exportIfc(richModel(schema, existing), same, FULL);
      assert.equal(entities(out, "IFCCLASSIFICATIONREFERENCE").length, 2);
      assert.equal(entities(out, "IFCRELASSOCIATESCLASSIFICATION").length, 1);
      assert.equal(entities(out, "IFCEXTERNALREFERENCERELATIONSHIP").length, 1);
      assert.deepEqual(await validate(out), []);

      // New occurrence and material reuse #82 without creating a root-level reference.
      const extended = await exportIfc(
        out.buffer,
        classify("A", "Child A", WALL_1, WALL_2, WALL_TYPE, MAT_CONCRETE, MAT_STEEL),
        FULL,
      );
      assert.equal(entities(extended, "IFCCLASSIFICATIONREFERENCE").length, 2);
      assert.equal(entities(extended, "IFCRELASSOCIATESCLASSIFICATION").length, 2);
      assert.match(entities(extended, "IFCRELASSOCIATESCLASSIFICATION")[1], new RegExp(`\\(#${WALL_2}\\),#82\\)`));
      assert.deepEqual(entities(extended, "IFCEXTERNALREFERENCERELATIONSHIP")[1],
        `IFCEXTERNALREFERENCERELATIONSHIP($,$,#82,(#${MAT_STEEL}));`);
      assert.deepEqual(await validate(extended), []);
    });
  }

  test(`${schema}: duplicate references for the same code are all checked and new links reuse the first in file order`, async () => {
    const existing = is2x3
      ? [
          `#79=IFCCALENDARDATE(1,3,2020);`,
          `#80=IFCCLASSIFICATION('CRB','2020',#79,'eBKP-H');`,
          `#81=IFCCLASSIFICATIONREFERENCE($,'A','First A',#80);`,
          `#83=IFCCLASSIFICATIONREFERENCE($,'A','Second A',#80);`,
          `#84=IFCRELASSOCIATESCLASSIFICATION('3YvctVUKr0kugbFTf53O11',#5,$,$,(#${WALL_1}),#81);`,
          `#85=IFCRELASSOCIATESCLASSIFICATION('3YvctVUKr0kugbFTf53O12',#5,$,$,(#${WALL_TYPE}),#83);`,
          `#86=IFCMATERIALCLASSIFICATIONRELATIONSHIP((#81),#${MAT_CONCRETE});`,
        ]
      : [
          `#80=IFCCLASSIFICATION('CRB','2020','2020-03-01','eBKP-H','Kosten','https://example.com',('.'));`,
          `#81=IFCCLASSIFICATIONREFERENCE($,'A','First A',#80,$,$);`,
          `#82=IFCCLASSIFICATIONREFERENCE($,'P','Parent',#80,$,$);`,
          `#83=IFCCLASSIFICATIONREFERENCE($,'A','Second A',#82,$,$);`,
          `#84=IFCRELASSOCIATESCLASSIFICATION('3YvctVUKr0kugbFTf53O11',#5,$,$,(#${WALL_1}),#81);`,
          `#85=IFCRELASSOCIATESCLASSIFICATION('3YvctVUKr0kugbFTf53O12',#5,$,$,(#${WALL_TYPE}),#83);`,
          `#86=IFCEXTERNALREFERENCERELATIONSHIP($,$,#81,(#${MAT_CONCRETE}));`,
        ];

    const same = classify("A", "A", WALL_1, WALL_TYPE, MAT_CONCRETE);
    const out = await exportIfc(richModel(schema, existing), same, FULL);
    const expectedRefs = is2x3 ? 2 : 3;
    assert.equal(entities(out, "IFCCLASSIFICATIONREFERENCE").length, expectedRefs);
    assert.equal(entities(out, "IFCRELASSOCIATESCLASSIFICATION").length, 2);
    assert.equal(
      entities(out, is2x3 ? "IFCMATERIALCLASSIFICATIONRELATIONSHIP" : "IFCEXTERNALREFERENCERELATIONSHIP").length,
      1,
    );
    assert.deepEqual(await validate(out), []);

    // New occurrence and material link to #81 (the first reference for code A in file order).
    const extended = await exportIfc(
      out.buffer,
      classify("A", "A", WALL_1, WALL_2, WALL_TYPE, MAT_CONCRETE, MAT_STEEL),
      FULL,
    );
    assert.equal(entities(extended, "IFCCLASSIFICATIONREFERENCE").length, expectedRefs);
    const assocRels = entities(extended, "IFCRELASSOCIATESCLASSIFICATION");
    assert.equal(assocRels.length, 3);
    assert.match(assocRels[2], new RegExp(`\\(#${WALL_2}\\),#81\\)`));
    if (is2x3) {
      const matRels = entities(extended, "IFCMATERIALCLASSIFICATIONRELATIONSHIP");
      assert.equal(matRels.length, 2);
      assert.ok(matRels.includes(`IFCMATERIALCLASSIFICATIONRELATIONSHIP((#81),#${MAT_STEEL});`));
    } else {
      const extRels = entities(extended, "IFCEXTERNALREFERENCERELATIONSHIP");
      assert.equal(extRels.length, 2);
      assert.equal(extRels[1], `IFCEXTERNALREFERENCERELATIONSHIP($,$,#81,(#${MAT_STEEL}));`);
    }
    assert.deepEqual(await validate(extended), []);
  });
}

test("a cycle in ReferencedSource does not hang export", async () => {
  const cyclic = [
    `#81=IFCCLASSIFICATIONREFERENCE($,'A','Loop 1',#82,$,$);`,
    `#82=IFCCLASSIFICATIONREFERENCE($,'B','Loop 2',#81,$,$);`,
  ];
  const out = await exportIfc(richModel("IFC4", cyclic), classify("A", "A", WALL_1), FULL);
  assert.equal(entities(out, "IFCCLASSIFICATIONREFERENCE").length, 3);
  assert.equal(entities(out, "IFCRELASSOCIATESCLASSIFICATION").length, 1);
});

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
