import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  UNICLASS_EXPORT_DESCRIPTION,
  UNICLASS_TABLES,
  buildUniclassExportMeta,
  getUniclassTableCode,
  isUniclassCode,
  uniclassTableFromSetting,
} from "../lib/uniclass";

interface RawClassification {
  code: string;
  name: string;
  color: string;
  elements: unknown[];
}

const DATA_DIR = path.resolve(process.cwd(), "public/data");

function loadJson(filename: string): RawClassification[] {
  return JSON.parse(readFileSync(path.join(DATA_DIR, filename), "utf8")) as RawClassification[];
}

test("Uniclass table list puts Ss, EF, Pr first and covers all 12 tables", () => {
  assert.deepEqual(
    UNICLASS_TABLES.slice(0, 3).map((t) => t.code),
    ["Ss", "EF", "Pr"],
  );
  assert.equal(UNICLASS_TABLES.length, 12);
  assert.equal(uniclassTableFromSetting("uniclass")?.code, "Pr");
  assert.equal(uniclassTableFromSetting("uniclass_ss")?.code, "Ss");
  assert.equal(uniclassTableFromSetting("uniclass_ef")?.code, "EF");
  assert.equal(uniclassTableFromSetting("ebkph"), undefined);
});

test("recognises valid Uniclass 2015 codes across all tables", () => {
  const valid = [
    ["Ac_05", "Ac"],
    ["Co_20_10", "Co"],
    ["EF_25_10", "EF"],
    ["En_20_15_20", "En"],
    ["FI_60_53", "FI"],
    ["PM_10_10", "PM"],
    ["Pr_15_31_04_02", "Pr"],
    ["Ro_10", "Ro"],
    ["SL_20_15_30", "SL"],
    ["Ss_25_10_30_25", "Ss"],
    ["TE_10_20", "TE"],
    ["Zz_20_10", "Zz"],
  ] as const;

  for (const [code, expectedTable] of valid) {
    assert.equal(isUniclassCode(code), true, `expected ${code} to match`);
    assert.equal(getUniclassTableCode(code), expectedTable);
  }
});

test("rejects malformed codes, unknown prefixes, bare roots, and non-Uniclass systems", () => {
  const invalid = [
    "",
    "Ss",
    "Pr",
    "EF",
    "Ss_1",
    "Ss_123",
    "Ss_15_",
    "Ss_15_ab",
    "ss_15",
    "PR_15",
    "Xx_15_10",
    "Ma_10_20",
    "Ss-15-10",
    " Ss_15",
    "Ss_15 ",
    "C02.01",
    "211.1",
  ];
  for (const code of invalid) {
    assert.equal(isUniclassCode(code), false, `expected ${JSON.stringify(code)} not to match`);
    assert.equal(getUniclassTableCode(code), null);
  }

  for (const filename of ["ebkph.json", "cfc.json", "eccc_bat.json"]) {
    const items = loadJson(filename);
    assert.ok(items.length > 0, `${filename} should not be empty`);
    for (const item of items) {
      assert.equal(
        isUniclassCode(item.code),
        false,
        `${filename} code ${JSON.stringify(item.code)} must not match Uniclass`,
      );
    }
  }
});

test("export metadata uses one table-independent description across Ss, EF, Pr, and mixed tables", () => {
  const ssCodes = new Set(loadJson("uniclass_ss.json").map((item) => item.code));
  const efCodes = new Set(loadJson("uniclass_ef.json").map((item) => item.code));
  const prCodes = new Set(loadJson("uniclass_pr.json").map((item) => item.code));
  const loaded = { Ss: ssCodes, EF: efCodes, Pr: prCodes };

  const ssOnly = buildUniclassExportMeta(["Ss_25_10", "Ss_30_10"], loaded);
  const efOnly = buildUniclassExportMeta(["EF_15", "EF_25_10"], loaded);
  const mixedSsEf = buildUniclassExportMeta(["Ss_25_10", "EF_15"], loaded);
  const mixedPrSs = buildUniclassExportMeta(["Pr_15_31", "Ss_25_10"], loaded);

  for (const meta of [ssOnly, efOnly, mixedSsEf, mixedPrSs]) {
    assert.equal(meta.description, UNICLASS_EXPORT_DESCRIPTION);
    assert.equal(meta.description, "Uniclass 2015 classification tables");
  }

  assert.deepEqual(ssOnly, {
    name: "Uniclass 2015",
    source: "NBS",
    edition: "1",
    editionDate: "2024-08-16",
    description: "Uniclass 2015 classification tables",
    referenceTokens: ["_"],
  });
  assert.deepEqual(efOnly, ssOnly);
  assert.deepEqual(mixedSsEf, ssOnly);
  assert.deepEqual(mixedPrSs, {
    name: "Uniclass 2015",
    source: "NBS",
    description: "Uniclass 2015 classification tables",
    referenceTokens: ["_"],
  });
});

test("export metadata states edition only when every assigned Uniclass code is in an already-loaded app table", () => {
  const prCodes = new Set(loadJson("uniclass_pr.json").map((item) => item.code));
  const ssCodes = new Set(loadJson("uniclass_ss.json").map((item) => item.code));

  assert.equal(prCodes.has("Pr_15_31"), true);
  assert.equal(prCodes.has("Pr_20_29_57_02"), false);

  // Bundled Pr code with bundled Pr loaded -> v1.11.
  assert.deepEqual(buildUniclassExportMeta(["Pr_15_31"], { Pr: prCodes }), {
    name: "Uniclass 2015",
    source: "NBS",
    edition: "v1.11",
    description: "Uniclass 2015 classification tables",
    referenceTokens: ["_"],
  });

  // bSDD-only Pr code not in bundled Pr -> no edition even when Pr is loaded.
  const withoutEdition = {
    name: "Uniclass 2015",
    source: "NBS",
    description: "Uniclass 2015 classification tables",
    referenceTokens: ["_"],
  };
  assert.deepEqual(buildUniclassExportMeta(["Pr_20_29_57_02"], { Pr: prCodes }), withoutEdition);
  assert.deepEqual(
    buildUniclassExportMeta(["Pr_15_31", "Pr_20_29_57_02"], { Pr: prCodes }),
    withoutEdition,
  );

  // Table not yet loaded -> no edition.
  assert.deepEqual(buildUniclassExportMeta(["Pr_15_31"], {}), withoutEdition);
  assert.deepEqual(buildUniclassExportMeta(["Ss_25_10"], {}), withoutEdition);

  // Assigned codes spanning two bSDD tables when only one table is loaded -> no edition.
  assert.deepEqual(buildUniclassExportMeta(["Ss_25_10", "EF_15"], { Ss: ssCodes }), withoutEdition);

  // Unknown code in an otherwise loaded non-Pr table -> no edition.
  assert.deepEqual(buildUniclassExportMeta(["Ss_25_10", "Ss_99_99"], { Ss: ssCodes }), withoutEdition);

  // A code of another system, exported below the same IfcClassification -> no edition.
  assert.deepEqual(buildUniclassExportMeta(["Ss_25_10", "A01.01"], { Ss: ssCodes }), withoutEdition);
});

test("all 12 Uniclass static data files have valid codes, prefixes, counts, names, colors, and sort order", () => {
  const hexColorRe = /^#[0-9a-f]{6}$/i;

  for (const table of UNICLASS_TABLES) {
    const filename = path.basename(table.file);
    const items = loadJson(filename);

    assert.equal(
      items.length,
      table.count,
      `${filename}: expected ${table.count} items, got ${items.length}`,
    );

    const seen = new Set<string>();
    let prevCode = "";

    for (const item of items) {
      assert.equal(typeof item.code, "string");
      assert.equal(getUniclassTableCode(item.code), table.code, `${filename}: unexpected code ${item.code}`);
      assert.ok(!seen.has(item.code), `${filename}: duplicate code ${item.code}`);
      seen.add(item.code);

      assert.ok(
        typeof item.name === "string" && item.name.trim().length > 0,
        `${filename}: empty name for ${item.code}`,
      );
      assert.match(item.color, hexColorRe, `${filename}: invalid color for ${item.code}`);
      assert.deepEqual(item.elements, []);

      if (prevCode) {
        assert.ok(prevCode < item.code, `${filename}: not sorted at ${prevCode} -> ${item.code}`);
      }
      prevCode = item.code;
    }
  }
});
