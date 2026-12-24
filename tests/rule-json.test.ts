import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  parseRulesFromJson,
  RuleImportError,
  validateImportedRules,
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

test("valid rule JSON parses and normalizes defaults, including unnamed rules", () => {
  const input = [
    {
      id: "rule-1",
      name: "",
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
      name: "",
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

test("empty JSON array fails with EMPTY_RULES", () => {
  expectError("[]", "EMPTY_RULES");
});

test("rule with no conditions fails with INVALID_RULE", () => {
  expectError(
    JSON.stringify([
      {
        id: "r1",
        name: "Matches everything",
        classificationCode: "A1",
        conditions: [],
      },
    ]),
    "INVALID_RULE",
  );
});

test("duplicate rule IDs keep the first and assign unique string IDs to later duplicates", () => {
  const baseCondition = [{ property: "Name", operator: "contains", value: "W" }];
  const parsed = parseRulesFromJson(
    JSON.stringify([
      { id: "r1", name: "First", classificationCode: "A", conditions: baseCondition },
      { id: "r1", name: "Second", classificationCode: "B", conditions: baseCondition },
      { id: "r1-2", name: "Existing r1-2", classificationCode: "C", conditions: baseCondition },
      { id: 42, name: "Numeric 1", classificationCode: "D", conditions: baseCondition },
      { id: 42, name: "Numeric 2", classificationCode: "E", conditions: baseCondition },
    ]),
  );

  assert.equal(parsed[0].id, "r1");
  assert.equal(parsed[2].id, "r1-2");
  assert.notEqual(parsed[1].id, "r1");
  assert.notEqual(parsed[1].id, "r1-2");
  assert.equal(parsed[3].id, "42");
  assert.equal(typeof parsed[3].id, "string");
  assert.equal(typeof parsed[4].id, "string");
  assert.notEqual(parsed[4].id, "42");
  assert.equal(new Set(parsed.map((r) => r.id)).size, parsed.length);

  // Shared validator produces identical deduplication directly
  const direct = validateImportedRules([
    { id: "dup", name: "A", classificationCode: "X", conditions: baseCondition },
    { id: "dup", name: "B", classificationCode: "Y", conditions: baseCondition },
  ]);
  assert.equal(direct[0].id, "dup");
  assert.notEqual(direct[1].id, "dup");
});

test("invalid rule shapes fail with INVALID_RULE", () => {
  const validCond = [{ property: "Name", operator: "equals", value: "X" }];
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
        conditions: validCond,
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
        conditions: validCond,
      },
    ]),
    "INVALID_RULE",
  );
});

test("rule target round-trips in JSON, omits default, and rejects unknown targets", () => {
  const baseCond = [{ property: "Name", operator: "contains", value: "Concrete" }];
  const input = [
    { id: "r1", name: "Default", classificationCode: "A1", conditions: baseCond },
    { id: "r2", name: "Elements", classificationCode: "A2", target: "elements", conditions: baseCond },
    { id: "r3", name: "Types", classificationCode: "A3", target: "types", conditions: baseCond },
    { id: "r4", name: "Materials", classificationCode: "A4", target: "materials", conditions: baseCond },
  ];

  const parsed = parseRulesFromJson(JSON.stringify(input));
  assert.equal("target" in parsed[0], false);
  assert.equal(parsed[1].target, "elements");
  assert.equal(parsed[2].target, "types");
  assert.equal(parsed[3].target, "materials");
  assert.deepEqual(parseRulesFromJson(JSON.stringify(parsed)), parsed);

  for (const badTarget of ["all", "spaces", "", 42, null, true]) {
    expectError(
      JSON.stringify([
        { id: "bad", name: "Bad", classificationCode: "A1", target: badTarget, conditions: baseCond },
      ]),
      "INVALID_RULE",
    );
  }
});

test("every rule import error code is translated in all four languages", () => {
  const codes = [
    "INVALID_JSON",
    "NOT_ARRAY",
    "EMPTY_RULES",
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
