import assert from "node:assert/strict";
import { test } from "node:test";
import * as XLSX from "xlsx";
import { RuleImportError, type RuleImportErrorCode } from "../lib/rule-json";
import { exportClassificationsToExcel } from "../services/classification-export-service";
import { parseClassificationsFromExcel } from "../services/classification-import-service";
import { exportRulesToExcel } from "../services/rule-export-service";
import { parseRulesFromExcel } from "../services/rule-import-service";

const asFile = (data: ArrayBuffer) => new File([data], "data.xlsx");

function workbookFile(rows: unknown[][]): File {
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Sheet1");
  return asFile(XLSX.write(workbook, { type: "array", bookType: "xlsx" }));
}

async function expectExcelError(file: File, expectedCode: RuleImportErrorCode) {
  await assert.rejects(parseRulesFromExcel(file), (error: unknown) => {
    assert.ok(error instanceof RuleImportError, String(error));
    assert.equal(error.code, expectedCode);
    return true;
  });
}

test("classifications survive an Excel round trip", async () => {
  const items = [
    { code: "C2.1", name: "Außenwand & Fassade", color: "#ff0000", elements: [{ modelID: 0, expressID: 12 }, { modelID: 1, expressID: 7 }] },
    { code: "007", name: "", color: "#00ff00", elements: [] },
  ];
  const file = asFile(exportClassificationsToExcel(Object.fromEntries(items.map((i) => [i.code, i]))));
  assert.deepEqual(await parseClassificationsFromExcel(file), items);
});

test("rules survive an Excel round trip, including unnamed rules", async () => {
  const rules = [
    {
      id: "r1", name: "Wände", description: "alle", classificationCode: "C2.1", active: true, matchType: "any" as const,
      conditions: [
        { property: "ifcType", operator: "equals", value: "IfcWall" },
        { property: "Name", operator: "contains", value: "außen" },
      ],
    },
    { id: "r2", name: "Off", description: "", classificationCode: "D", active: false, matchType: "all" as const, conditions: [{ property: "Name", operator: "equals", value: "x" }] },
    { id: "r3", name: "", description: "", classificationCode: "E", active: true, matchType: "all" as const, conditions: [{ property: "Type Name", operator: "contains", value: "COL-" }] },
  ];
  assert.deepEqual(await parseRulesFromExcel(asFile(exportRulesToExcel(rules))), rules);
});

test("older Excel exports without a matchType column keep loading", async () => {
  const file = workbookFile([
    ["id", "name", "description", "classificationCode", "active", "property1", "operator1", "value1"],
    ["old-1", "Columns", "Legacy export", "C04", 1, "Type Name", "contains", "COL-"],
    ["", "", "", "", "", "", "", ""],
  ]);
  assert.deepEqual(await parseRulesFromExcel(file), [
    {
      id: "old-1",
      name: "Columns",
      description: "Legacy export",
      classificationCode: "C04",
      active: true,
      matchType: "all",
      conditions: [{ property: "Type Name", operator: "contains", value: "COL-" }],
    },
  ]);
});

test("Excel rules deduplicate IDs and preserve numeric IDs as strings", async () => {
  const file = workbookFile([
    ["id", "name", "description", "classificationCode", "active", "matchType", "property1", "operator1", "value1"],
    [101, "First", "", "A", 1, "all", "Ifc Class", "equals", "IfcWall"],
    [101, "Second", "", "B", 1, "all", "Ifc Class", "equals", "IfcSlab"],
    ["r1", "Third", "", "C", 1, "all", "Ifc Class", "equals", "IfcBeam"],
    ["r1", "Fourth", "", "D", 1, "all", "Ifc Class", "equals", "IfcColumn"],
  ]);
  const parsed = await parseRulesFromExcel(file);
  assert.equal(parsed[0].id, "101");
  assert.equal(typeof parsed[0].id, "string");
  assert.equal(typeof parsed[1].id, "string");
  assert.notEqual(parsed[1].id, "101");
  assert.equal(parsed[2].id, "r1");
  assert.notEqual(parsed[3].id, "r1");
  assert.equal(new Set(parsed.map((r) => r.id)).size, 4);
});

test("Excel rejects unrelated workbooks, classification exports, empty rule sheets, missing conditions, and bad operators", async () => {
  // Unrelated workbook
  await expectExcelError(
    workbookFile([["SKU", "Qty"], ["X", 2]]),
    "INVALID_RULE",
  );

  // Classifications export imported into rules
  const classificationsFile = asFile(
    exportClassificationsToExcel({
      A1: { code: "A1", name: "Wall", color: "#ff0000", elements: [] },
    }),
  );
  await expectExcelError(classificationsFile, "INVALID_RULE");

  // Valid headers but no usable rows
  await expectExcelError(
    workbookFile([
      ["id", "name", "description", "classificationCode", "active", "matchType", "property1", "operator1", "value1"],
      ["", "", "", "", "", "", "", "", ""],
    ]),
    "EMPTY_RULES",
  );

  // Rule with no conditions
  await expectExcelError(
    workbookFile([
      ["id", "name", "description", "classificationCode", "active", "matchType", "property1", "operator1", "value1"],
      ["r1", "No conditions", "", "A1", 1, "all", "", "", ""],
    ]),
    "INVALID_RULE",
  );

  // Unsupported operator
  await expectExcelError(
    workbookFile([
      ["id", "name", "description", "classificationCode", "active", "matchType", "property1", "operator1", "value1"],
      ["r1", "Bad op", "", "A1", 1, "all", "Name", "regex", ".*"],
    ]),
    "INVALID_RULE",
  );
});

test("Excel conditions are found by their headers, wherever the columns are", async () => {
  const conditions = [
    { property: "Ifc Class", operator: "equals", value: "IfcColumn" },
    { property: "Type Name", operator: "contains", value: "COL-" },
  ];
  const [rule] = await parseRulesFromExcel(
    workbookFile([
      ["id", "name", "classificationCode", "property1", "operator1", "value1", "active", "Property 2", "Operator 2", "Value 2"],
      ["r1", "Columns", "C04", "Ifc Class", "equals", "IfcColumn", 1, "Type Name", "contains", "COL-"],
    ]),
  );
  assert.deepEqual(rule.conditions, conditions);

  // A deleted operator column must not turn the rule into a broader one
  await expectExcelError(
    workbookFile([
      ["id", "name", "classificationCode", "active", "property1", "operator1", "value1", "property2", "value2"],
      ["r1", "Columns", "C04", 1, "Ifc Class", "equals", "IfcColumn", "Type Name", "COL-"],
    ]),
    "INVALID_RULE",
  );

  // Neither must columns copied without renaming their headers
  await expectExcelError(
    workbookFile([
      ["id", "name", "classificationCode", "active", "property1", "operator1", "value1", "Property 1", "Operator 1", "Value 1"],
      ["r1", "Columns", "C04", 1, "Ifc Class", "equals", "IfcColumn", "Type Name", "contains", "COL-"],
    ]),
    "INVALID_RULE",
  );
});

test("Excel round-trips rule target, keeps files without target working, and rejects unknown targets", async () => {
  const rules = [
    {
      id: "r-default",
      name: "Default",
      description: "",
      classificationCode: "C01",
      active: true,
      matchType: "all" as const,
      conditions: [{ property: "Ifc Class", operator: "equals", value: "IfcWall" }],
    },
    {
      id: "r-elements",
      name: "Elements",
      description: "occ",
      classificationCode: "C02",
      active: true,
      matchType: "all" as const,
      target: "elements" as const,
      conditions: [
        { property: "Ifc Class", operator: "equals", value: "IfcColumn" },
        { property: "Name", operator: "contains", value: "C-" },
      ],
    },
    {
      id: "r-types",
      name: "Types",
      description: "",
      classificationCode: "C03",
      active: true,
      matchType: "any" as const,
      target: "types" as const,
      conditions: [{ property: "Type Name", operator: "contains", value: "WT-" }],
    },
    {
      id: "r-materials",
      name: "Materials",
      description: "",
      classificationCode: "C04",
      active: false,
      matchType: "all" as const,
      target: "materials" as const,
      conditions: [{ property: "Category", operator: "equals", value: "Concrete" }],
    },
  ];

  const roundTripped = await parseRulesFromExcel(asFile(exportRulesToExcel(rules)));
  assert.deepEqual(roundTripped, rules);
  assert.equal("target" in roundTripped[0], false);

  // Target column in a non-standard position does not shift condition columns
  const reordered = await parseRulesFromExcel(
    workbookFile([
      ["id", "name", "classificationCode", "active", "property1", "operator1", "value1", "Target"],
      ["r1", "Concrete", "M01", 1, "Name", "contains", "Concrete", "Materials"],
    ]),
  );
  assert.equal(reordered[0].target, "materials");
  assert.deepEqual(reordered[0].conditions, [
    { property: "Name", operator: "contains", value: "Concrete" },
  ]);

  // Unknown target in Excel is rejected
  await expectExcelError(
    workbookFile([
      ["id", "name", "description", "classificationCode", "active", "matchType", "target", "property1", "operator1", "value1"],
      ["r1", "Bad", "", "C01", 1, "all", "unknown", "Name", "equals", "X"],
    ]),
    "INVALID_RULE",
  );
});
