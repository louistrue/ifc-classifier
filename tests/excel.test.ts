import assert from "node:assert/strict";
import { test } from "node:test";
import { exportClassificationsToExcel } from "../services/classification-export-service";
import { parseClassificationsFromExcel } from "../services/classification-import-service";
import { exportRulesToExcel } from "../services/rule-export-service";
import { parseRulesFromExcel } from "../services/rule-import-service";

const asFile = (data: ArrayBuffer) => new File([data], "data.xlsx");

test("classifications survive an Excel round trip", async () => {
  const items = [
    { code: "C2.1", name: "Außenwand & Fassade", color: "#ff0000", elements: [{ modelID: 0, expressID: 12 }, { modelID: 1, expressID: 7 }] },
    { code: "007", name: "", color: "#00ff00", elements: [] },
  ];
  const file = asFile(exportClassificationsToExcel(Object.fromEntries(items.map((i) => [i.code, i]))));
  assert.deepEqual(await parseClassificationsFromExcel(file), items);
});

test("rules survive an Excel round trip", async () => {
  const rules = [
    {
      id: "r1", name: "Wände", description: "alle", classificationCode: "C2.1", active: true, matchType: "any" as const,
      conditions: [
        { property: "ifcType", operator: "equals", value: "IfcWall" },
        { property: "Name", operator: "contains", value: "außen" },
      ],
    },
    { id: "r2", name: "Off", description: "", classificationCode: "D", active: false, matchType: "all" as const, conditions: [{ property: "Name", operator: "equals", value: "x" }] },
  ];
  assert.deepEqual(await parseRulesFromExcel(asFile(exportRulesToExcel(rules))), rules);
});
