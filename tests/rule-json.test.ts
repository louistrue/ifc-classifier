import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  parseRulesFromJson,
  RuleImportError,
  type RuleImportErrorCode,
} from "../lib/rule-json";

function expectError(json: string, expectedCode: RuleImportErrorCode) {
  assert.throws(
    () => parseRulesFromJson(json),
    (error: unknown) => {
      assert.ok(error instanceof RuleImportError, String(error));
      assert.equal(error.code, expectedCode);
      return true;
    },
  );
}

test("valid rule JSON parses and normalizes defaults", () => {
  const input = [
    {
      id: "rule-1",
      name: "Columns",
      classificationCode: "C04.01",
      conditions: [
        { property: "Ifc Class", operator: "equals", value: "IfcColumn" },
        { property: "Type Name", operator: "contains", value: "COL-" },
      ],
    },
    {
      id: "rule-2",
      name: "Disabled",
      description: "Inactive rule",
      classificationCode: "D01",
      active: false,
      matchType: "any",
      conditions: [{ property: "Name", operator: "notEquals", value: "X" }],
    },
  ];

  assert.deepEqual(parseRulesFromJson(JSON.stringify(input)), [
    {
      id: "rule-1",
      name: "Columns",
      description: "",
      classificationCode: "C04.01",
      active: true,
      conditions: [
        { property: "Ifc Class", operator: "equals", value: "IfcColumn" },
        { property: "Type Name", operator: "contains", value: "COL-" },
      ],
    },
    {
      id: "rule-2",
      name: "Disabled",
      description: "Inactive rule",
      classificationCode: "D01",
      active: false,
      matchType: "any",
      conditions: [{ property: "Name", operator: "notEquals", value: "X" }],
    },
  ]);
  assert.deepEqual(parseRulesFromJson("[]"), []);
});

test("bundled eBKP-H rules JSON passes validation", () => {
  const file = path.join(__dirname, "../public/data/ebkph_rules.json");
  const rules = parseRulesFromJson(readFileSync(file, "utf8"));
  assert.ok(rules.length > 0);
});

test("malformed JSON syntax fails with INVALID_JSON", () => {
  expectError("{not valid json", "INVALID_JSON");
  expectError("", "INVALID_JSON");
});

test("non-array JSON fails with NOT_ARRAY", () => {
  expectError("{}", "NOT_ARRAY");
  expectError('"rules"', "NOT_ARRAY");
  expectError("null", "NOT_ARRAY");
  expectError("42", "NOT_ARRAY");
});

test("invalid rule shapes fail with INVALID_RULE", () => {
  expectError("[null]", "INVALID_RULE");
  expectError("[{}]", "INVALID_RULE");
  // Classifications file imported by mistake
  expectError(
    JSON.stringify([{ code: "A1", name: "Wall", color: "#ff0000" }]),
    "INVALID_RULE",
  );
  // Missing conditions array
  expectError(
    JSON.stringify([
      { id: "r1", name: "X", classificationCode: "A1", conditions: "bad" },
    ]),
    "INVALID_RULE",
  );
  // Unsupported operator
  expectError(
    JSON.stringify([
      {
        id: "r1",
        name: "X",
        classificationCode: "A1",
        conditions: [{ property: "Type Name", operator: "regex", value: ".*" }],
      },
    ]),
    "INVALID_RULE",
  );
  // Missing condition value
  expectError(
    JSON.stringify([
      {
        id: "r1",
        name: "X",
        classificationCode: "A1",
        conditions: [{ property: "Type Name", operator: "contains" }],
      },
    ]),
    "INVALID_RULE",
  );
  // Invalid matchType
  expectError(
    JSON.stringify([
      {
        id: "r1",
        name: "X",
        classificationCode: "A1",
        matchType: "xor",
        conditions: [],
      },
    ]),
    "INVALID_RULE",
  );
  // Non-boolean active flag
  expectError(
    JSON.stringify([
      {
        id: "r1",
        name: "X",
        classificationCode: "A1",
        active: "yes",
        conditions: [],
      },
    ]),
    "INVALID_RULE",
  );
});

test("every rule import error code is translated in all four languages", () => {
  const codes = [
    "INVALID_JSON",
    "NOT_ARRAY",
    "INVALID_RULE",
    "READ_FAILED",
    "EXCEL_FAILED",
  ];
  for (const lang of ["en", "de", "fr", "it"]) {
    const file = path.join(__dirname, `../public/locales/${lang}/common.json`);
    const { rules } = JSON.parse(readFileSync(file, "utf8"));
    assert.deepEqual(Object.keys(rules.importErrors).sort(), [...codes].sort(), lang);
  }
});
