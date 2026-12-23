import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultExportFileName, normalizeExportFileName } from "../lib/export-file-name";

test("default name", () => {
  assert.equal(defaultExportFileName("House.ifc"), "House_classified.ifc");
  assert.equal(defaultExportFileName("House.IFC"), "House_classified.ifc");
  assert.equal(defaultExportFileName("House_classified.ifc"), "House_classified.ifc");
  assert.equal(defaultExportFileName("House v1.2"), "House v1.2_classified.ifc");
  assert.equal(defaultExportFileName(""), "model_classified.ifc");
});

test("user input becomes a valid file name", () => {
  const name = (input: string) => normalizeExportFileName(input, "fallback.ifc");
  assert.equal(name("Neubau Süd"), "Neubau Süd.ifc");
  assert.equal(name(" a.ifc "), "a.ifc");
  assert.equal(name("a.IFC"), "a.ifc");
  assert.equal(name("v1.2"), "v1.2.ifc");
  assert.equal(name("a/b\\c:d"), "a_b_c_d.ifc");
  assert.equal(name("a. "), "a.ifc");
  for (const empty of ["", "   ", ".ifc", "."]) assert.equal(name(empty), "fallback.ifc");
});
