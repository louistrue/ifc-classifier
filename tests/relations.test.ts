import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { IfcAPI, IFCWINDOW, IFCWINDOWTYPE, Properties } from "web-ifc";
import { getAllElementProperties } from "../services/ifc-properties";
import { relatedIds } from "../services/relations";
import { IFCElementExtractor } from "../services/ifc-element-extractor";

const api = new IfcAPI();
let model: number;

before(async () => {
  await api.Init();
  api.properties = new Properties(api);
  const file = readFileSync(new URL("fixtures/sample.ifc", import.meta.url), "utf8");
  const windowType = /#(\d+) ?= ?IFCWINDOWTYPE/.exec(file)?.[1];
  const end = file.lastIndexOf("ENDSEC;");
  const materials = `#900001=IFCMATERIAL('Wood',$,'wood');
#900002=IFCRELASSOCIATESMATERIAL('0000000000000000000A01',$,$,$,(#${windowType}),#900001);
`;
  model = api.OpenModel(new TextEncoder().encode(file.slice(0, end) + materials + file.slice(end)));
});

test("the relations are those web-ifc finds for each object", async () => {
  const ids = (lines: { expressID: number }[]) => lines.map((line) => line.expressID);
  for (const { expressID } of IFCElementExtractor.getObjects(api, model)) {
    assert.deepEqual(
      relatedIds(api, model, "propertySets", expressID),
      ids(await api.properties.getPropertySets(model, expressID)),
    );
    assert.deepEqual(
      relatedIds(api, model, "types", expressID),
      ids(await api.properties.getTypeProperties(model, expressID)),
    );
  }
  const type = api.GetLineIDsWithType(model, IFCWINDOWTYPE).get(0);
  assert.deepEqual(relatedIds(api, model, "materials", type), [900001]);
});

test("an element has the material of its type", async () => {
  const window = api.GetLineIDsWithType(model, IFCWINDOW).get(0);
  const { propertySets } = await getAllElementProperties(api, model, window);
  assert.deepEqual(propertySets["Material: Wood"], { Category: "wood" });
});
