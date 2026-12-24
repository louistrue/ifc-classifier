import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { MessageChannel } from "node:worker_threads";
import { IfcAPI } from "web-ifc";
import { expandToOccurrences } from "../lib/expand-occurrences";
import { createParser, serveParser, type Port } from "../services/ifc-parser";
import { IfcParser } from "../services/ifc-parser-client";

const api = new IfcAPI();
const channel = new MessageChannel();
// Node's types leave out `onmessage`
const [port1, port2] = [channel.port1, channel.port2] as unknown as [Port, Port];
let parser: IfcParser;
let requests: string[] = [];

before(async () => {
  Object.assign(globalThis, { window: { location: { href: "http://localhost/" } } });
  const methods = createParser(api);
  await methods.init();
  serveParser(port2, methods);
  const answer = port2.onmessage!;
  port2.onmessage = (event) => {
    requests.push(event.data.method);
    return answer(event);
  };
  parser = new IfcParser(port1);
});
after(() => channel.port1.close());

const WALL_1 = 11; // typed by WALL_TYPE + LayerSetUsage (Concrete, Insulation, plus air-gap & repeated Concrete)
const WALL_2 = 12; // typed by WALL_TYPE, inherits LayerSet (Concrete, Insulation)
const WALL_3 = 14; // typed by WALL_TYPE, overridden directly with Steel
const WALL_4 = 15; // untyped, direct MaterialList (Wood, Steel)
const WALL_5 = 16; // IFC4+: ConstituentSet (Glass, Aluminium)
const WALL_6 = 17; // IFC4+: ProfileSetUsage (Steel)
const WALL_7 = 18; // IFC4+: typed by BEAM_TYPE which has ProfileSet (Steel)
const WALL_8 = 19; // IFC4+: ProfileSetUsageTapering (start: Steel, end: Steel + Aluminium)

const WALL_TYPE = 20;
const UNUSED_TYPE = 22;
const BEAM_TYPE = 23;

const MAT_CONCRETE = 30;
const MAT_STEEL = 31;
const MAT_INSULATION = 32;
const MAT_WOOD = 33;
const MAT_GLASS = 34;
const MAT_ALUMINIUM = 35;
const MAT_UNUSED = 36;

function materialFixture(schema: string): string {
  const is2x3 = /^ifc2x3/i.test(schema);
  const wallEnd = is2x3 ? "$,$,$,$,$" : "$,$,$,$,$,$";
  const mat = (id: number, name: string, desc: string, cat: string) =>
    is2x3 ? `#${id}=IFCMATERIAL('${name}');` : `#${id}=IFCMATERIAL('${name}',${desc},${cat});`;
  const layer = (id: number, matRef: string, thickness: string) =>
    is2x3
      ? `#${id}=IFCMATERIALLAYER(${matRef},${thickness},$);`
      : `#${id}=IFCMATERIALLAYER(${matRef},${thickness},$,$,$,$,$);`;

  const lines = [
    `#1=IFCPERSON($,'A',$,$,$,$,$,$);`,
    `#2=IFCORGANIZATION($,'O',$,$,$);`,
    `#3=IFCPERSONANDORGANIZATION(#1,#2,$);`,
    `#4=IFCAPPLICATION(#2,'1','x','x');`,
    `#5=IFCOWNERHISTORY(#3,#4,$,.ADDED.,$,$,$,1);`,
    `#6=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);`,
    `#7=IFCUNITASSIGNMENT((#6));`,
    `#8=IFCCARTESIANPOINT((0.,0.,0.));`,
    `#9=IFCAXIS2PLACEMENT3D(#8,$,$);`,
    `#10=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#9,$);`,
    `#13=IFCPROJECT('0YvctVUKr0kugbFTf53O9L',#5,'P',$,$,$,$,(#10),#7);`,
    `#${WALL_1}=IFCWALL('1YvctVUKr0kugbFTf53O01',#5,'Wall 1',${wallEnd});`,
    `#${WALL_2}=IFCWALL('1YvctVUKr0kugbFTf53O02',#5,'Wall 2',${wallEnd});`,
    `#${WALL_3}=IFCWALL('1YvctVUKr0kugbFTf53O03',#5,'Wall 3',${wallEnd});`,
    `#${WALL_4}=IFCWALL('1YvctVUKr0kugbFTf53O04',#5,'Wall 4',${wallEnd});`,
    `#${WALL_TYPE}=IFCWALLTYPE('2YvctVUKr0kugbFTf53O01',#5,'WallType A',$,$,$,$,$,$,.STANDARD.);`,
    `#${UNUSED_TYPE}=IFCWALLTYPE('2YvctVUKr0kugbFTf53O02',#5,'Unused Type',$,$,$,$,$,$,.STANDARD.);`,
    `#21=IFCRELDEFINESBYTYPE('2YvctVUKr0kugbFTf53O03',#5,$,$,(#${WALL_1},#${WALL_2},#${WALL_3}),#${WALL_TYPE});`,
    mat(MAT_CONCRETE, "Concrete", "'C30/37 structural'", "'concrete'"),
    mat(MAT_STEEL, "Steel", "$", "'steel'"),
    mat(MAT_INSULATION, "Insulation", "$", "$"),
    mat(MAT_WOOD, "Wood", "'Spruce'", "'wood'"),
    mat(MAT_UNUSED, "Unused", "$", "$"),
    // LayerSet with repeated Concrete and an air-gap layer (Material = $)
    layer(41, `#${MAT_CONCRETE}`, "0.2"),
    layer(42, `#${MAT_INSULATION}`, "0.1"),
    layer(43, "$", "0.02"),
    layer(44, `#${MAT_CONCRETE}`, "0.05"),
    is2x3
      ? `#45=IFCMATERIALLAYERSET((#41,#42,#43,#44),'Wall Layers');`
      : `#45=IFCMATERIALLAYERSET((#41,#42,#43,#44),'Wall Layers',$);`,
    is2x3
      ? `#46=IFCMATERIALLAYERSETUSAGE(#45,.AXIS2.,.POSITIVE.,0.);`
      : `#46=IFCMATERIALLAYERSETUSAGE(#45,.AXIS2.,.POSITIVE.,0.,$);`,
    `#47=IFCMATERIALLIST((#${MAT_WOOD},#${MAT_STEEL}));`,
    `#48=IFCRELASSOCIATESMATERIAL('3YvctVUKr0kugbFTf53O01',#5,$,$,(#${WALL_TYPE},#${UNUSED_TYPE}),#45);`,
    `#49=IFCRELASSOCIATESMATERIAL('3YvctVUKr0kugbFTf53O02',#5,$,$,(#${WALL_1}),#46);`,
    `#50=IFCRELASSOCIATESMATERIAL('3YvctVUKr0kugbFTf53O03',#5,$,$,(#${WALL_3}),#${MAT_STEEL});`,
    `#51=IFCRELASSOCIATESMATERIAL('3YvctVUKr0kugbFTf53O04',#5,$,$,(#${WALL_4}),#47);`,
    `#70=IFCPROPERTYSINGLEVALUE('MassDensity',$,IFCREAL(2400.),$);`,
    `#71=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('REI 90'),$);`,
  ];

  if (is2x3) {
    lines.push(
      `#72=IFCEXTENDEDMATERIALPROPERTIES(#${MAT_CONCRETE},(#70,#71),$,'Pset_CustomMaterial');`,
      `#73=IFCTHERMALMATERIALPROPERTIES(#${MAT_CONCRETE},1000.,$,$,1.8);`,
    );
  } else {
    lines.push(
      `#${WALL_5}=IFCWALL('1YvctVUKr0kugbFTf53O05',#5,'Wall 5',${wallEnd});`,
      `#${WALL_6}=IFCWALL('1YvctVUKr0kugbFTf53O06',#5,'Wall 6',${wallEnd});`,
      `#${WALL_7}=IFCWALL('1YvctVUKr0kugbFTf53O07',#5,'Wall 7',${wallEnd});`,
      `#${WALL_8}=IFCWALL('1YvctVUKr0kugbFTf53O08',#5,'Wall 8',${wallEnd});`,
      `#${BEAM_TYPE}=IFCWALLTYPE('2YvctVUKr0kugbFTf53O04',#5,'Profiled Type',$,$,$,$,$,$,.STANDARD.);`,
      `#24=IFCRELDEFINESBYTYPE('2YvctVUKr0kugbFTf53O05',#5,$,$,(#${WALL_7}),#${BEAM_TYPE});`,
      mat(MAT_GLASS, "Glass", "$", "'glass'"),
      mat(MAT_ALUMINIUM, "Aluminium", "$", "'aluminium'"),
      `#60=IFCMATERIALCONSTITUENT('Glazing',$,#${MAT_GLASS},$,$);`,
      `#61=IFCMATERIALCONSTITUENT('Frame',$,#${MAT_ALUMINIUM},$,$);`,
      `#62=IFCMATERIALCONSTITUENTSET('Curtain Composite',$,(#60,#61));`,
      `#63=IFCCARTESIANPOINT((0.,0.));`,
      `#64=IFCAXIS2PLACEMENT2D(#63,$);`,
      `#65=IFCRECTANGLEPROFILEDEF(.AREA.,$,#64,0.2,0.3);`,
      `#66=IFCMATERIALPROFILE('Section',$,#${MAT_STEEL},#65,$,$);`,
      `#67=IFCMATERIALPROFILESET('Beam Profile',$,(#66),$);`,
      `#68=IFCMATERIALPROFILESETUSAGE(#67,$,$);`,
      `#69=IFCRELASSOCIATESMATERIAL('3YvctVUKr0kugbFTf53O05',#5,$,$,(#${WALL_5}),#62);`,
      `#74=IFCRELASSOCIATESMATERIAL('3YvctVUKr0kugbFTf53O06',#5,$,$,(#${WALL_6}),#68);`,
      `#75=IFCRELASSOCIATESMATERIAL('3YvctVUKr0kugbFTf53O07',#5,$,$,(#${BEAM_TYPE}),#67);`,
      `#76=IFCMATERIALPROFILE('End Steel',$,#${MAT_STEEL},#65,$,$);`,
      `#77=IFCMATERIALPROFILE('End Alu',$,#${MAT_ALUMINIUM},#65,$,$);`,
      `#78=IFCMATERIALPROFILESET('Beam End Profile',$,(#76,#77),$);`,
      `#79=IFCMATERIALPROFILESETUSAGETAPERING(#67,$,$,#78,$);`,
      `#80=IFCRELASSOCIATESMATERIAL('3YvctVUKr0kugbFTf53O08',#5,$,$,(#${WALL_8}),#79);`,
      `#72=IFCMATERIALPROPERTIES('Pset_MaterialCommon',$,(#70,#71),#${MAT_CONCRETE});`,
    );
  }

  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('synthetic'),'2;1');
FILE_NAME('materials.ifc','2026-01-01T00:00:00',(''),(''),'','','');
FILE_SCHEMA(('${schema}'));
ENDSEC;
DATA;
${lines.join("\n")}
ENDSEC;
END-ISO-10303-21;
`;
}

async function openSchema(schema: string) {
  const url = `data:application/octet-stream;base64,${Buffer.from(materialFixture(schema), "utf8").toString("base64")}`;
  const model = await parser.open(url);
  requests = [];
  return model.modelID;
}

const sorted = (ids: ArrayLike<number>) => Array.from(ids).sort((a, b) => a - b);

for (const schema of ["IFC2X3", "IFC4", "IFC4X3_ADD2"]) {
  const is2x3 = schema === "IFC2X3";

  test(`${schema}: resolves materials, inheritance, overrides, sets, and properties`, async () => {
    const modelID = await openSchema(schema);
    try {
      const mats = await parser.materials(modelID);
      const byId = new Map(mats.map((m) => [m.expressID, m]));

      // Concrete: WALL_1 (LayerSetUsage, deduplicated across 2 layers) and WALL_2 (inherited from WALL_TYPE).
      // WALL_3 overrides WALL_TYPE with Steel, and UNUSED_TYPE is a type so it never appears as an occurrence.
      const concrete = byId.get(MAT_CONCRETE)!;
      assert.equal(concrete.name, "Concrete");
      assert.equal(concrete.description, is2x3 ? undefined : "C30/37 structural");
      assert.equal(concrete.category, is2x3 ? undefined : "concrete");
      assert.deepEqual(sorted(concrete.occurrences), [WALL_1, WALL_2]);

      assert.deepEqual(sorted(byId.get(MAT_INSULATION)!.occurrences), [WALL_1, WALL_2]);
      assert.deepEqual(sorted(byId.get(MAT_WOOD)!.occurrences), [WALL_4]);
      assert.deepEqual(sorted(byId.get(MAT_UNUSED)!.occurrences), []);

      if (is2x3) {
        assert.deepEqual(sorted(byId.get(MAT_STEEL)!.occurrences), [WALL_3, WALL_4]);
      } else {
        // Steel: WALL_3 (override), WALL_4 (MaterialList), WALL_6 (ProfileSetUsage),
        // WALL_7 (inherited ProfileSet), WALL_8 (Tapering start+end, deduplicated)
        assert.deepEqual(sorted(byId.get(MAT_STEEL)!.occurrences), [WALL_3, WALL_4, WALL_6, WALL_7, WALL_8]);
        assert.deepEqual(sorted(byId.get(MAT_GLASS)!.occurrences), [WALL_5]);
        // Aluminium: WALL_5 (ConstituentSet) and WALL_8 (Tapering ForProfileEndSet)
        assert.deepEqual(sorted(byId.get(MAT_ALUMINIUM)!.occurrences), [WALL_5, WALL_8]);
      }

      // Material properties
      const concreteProps = await parser.materialProperties(modelID, MAT_CONCRETE);
      assert.equal(concreteProps.expressID, MAT_CONCRETE);
      assert.equal(concreteProps.name, "Concrete");
      if (is2x3) {
        assert.equal(concreteProps.description, undefined);
        assert.equal(concreteProps.category, undefined);
        assert.deepEqual(concreteProps.propertySets["Pset_CustomMaterial"], {
          MassDensity: 2400,
          FireRating: "REI 90",
        });
        const thermalEntry = Object.entries(concreteProps.propertySets).find(
          ([k]) => k.toUpperCase() === "IFCTHERMALMATERIALPROPERTIES",
        );
        assert.ok(thermalEntry, "expected IfcThermalMaterialProperties");
        assert.deepEqual(thermalEntry[1], {
          SpecificHeatCapacity: 1000,
          ThermalConductivity: 1.8,
        });
      } else {
        assert.equal(concreteProps.description, "C30/37 structural");
        assert.equal(concreteProps.category, "concrete");
        assert.deepEqual(concreteProps.propertySets["Pset_MaterialCommon"], {
          MassDensity: 2400,
          FireRating: "REI 90",
        });
      }

      const unusedProps = await parser.materialProperties(modelID, MAT_UNUSED);
      assert.deepEqual(unusedProps.propertySets, {});
      await assert.rejects(parser.materialProperties(modelID, WALL_1));

      // Occurrence lookup & expandToOccurrences
      const lookup = await parser.occurrenceLookup(modelID);
      assert.deepEqual(sorted(lookup.types.get(WALL_TYPE)!), [WALL_1, WALL_2, WALL_3]);
      assert.deepEqual(sorted(lookup.types.get(UNUSED_TYPE)!), []);
      assert.deepEqual(sorted(lookup.materials.get(MAT_CONCRETE)!), [WALL_1, WALL_2]);
      assert.deepEqual(sorted(lookup.materials.get(MAT_UNUSED)!), []);

      const expanded = expandToOccurrences(
        [
          { modelID, expressID: WALL_4 },
          { modelID, expressID: WALL_TYPE },
          { modelID, expressID: MAT_STEEL },
          { modelID, expressID: UNUSED_TYPE },
          { modelID, expressID: MAT_UNUSED },
        ],
        lookup,
      );
      const expectedExpanded = is2x3
        ? [WALL_1, WALL_2, WALL_3, WALL_4]
        : [WALL_1, WALL_2, WALL_3, WALL_4, WALL_6, WALL_7, WALL_8];
      assert.deepEqual(
        expanded.map((e) => e.expressID).sort((a, b) => a - b),
        expectedExpanded,
      );

      // Materials must NOT join objects()
      const objectIds = new Set((await parser.objects(modelID)).map((e) => e.expressID));
      assert.ok(objectIds.has(WALL_1));
      assert.ok(objectIds.has(WALL_TYPE));
      for (const m of mats) {
        assert.equal(objectIds.has(m.expressID), false, `material #${m.expressID} must not be in objects()`);
      }
    } finally {
      parser.close(modelID);
    }
  });
}

test("materials and occurrenceLookup share one worker call, one copy, and are forgotten on close", async () => {
  const modelID = await openSchema("IFC4");
  const mats1 = await parser.materials(modelID);
  const lookup1 = await parser.occurrenceLookup(modelID);
  const mats2 = await parser.materials(modelID);
  const lookup2 = await parser.occurrenceLookup(modelID);
  assert.equal(mats1, mats2);
  assert.equal(lookup1, lookup2);
  for (const material of mats1) {
    assert.equal(
      lookup1.materials.get(material.expressID),
      material.occurrences,
      "material occurrences share one Uint32Array copy",
    );
  }

  const props1 = await parser.materialProperties(modelID, MAT_CONCRETE);
  const props2 = await parser.materialProperties(modelID, MAT_CONCRETE);
  assert.equal(props1, props2);

  assert.deepEqual(requests, ["materialIndex", "materialProperties"]);

  parser.close(modelID);

  // Reverse order after reopen: occurrenceLookup first, then materials, still one worker call.
  const reopened = await openSchema("IFC4");
  const lookup3 = await parser.occurrenceLookup(reopened);
  const mats3 = await parser.materials(reopened);
  await parser.materialProperties(reopened, MAT_CONCRETE);
  assert.deepEqual(requests, ["materialIndex", "materialProperties"]);
  for (const material of mats3) {
    assert.equal(lookup3.materials.get(material.expressID), material.occurrences);
  }
  parser.close(reopened);
});
