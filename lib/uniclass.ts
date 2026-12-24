import type { ClassificationSystemMeta } from "../services/ifc-export-service";

export type UniclassTableCode =
  | "Ac"
  | "Co"
  | "EF"
  | "En"
  | "FI"
  | "PM"
  | "Pr"
  | "Ro"
  | "SL"
  | "Ss"
  | "TE"
  | "Zz";

export interface UniclassTableInfo {
  code: UniclassTableCode;
  name: string;
  file: string;
  /** Stored value in localStorage appSettings.defaultClassification. */
  settingValue: string;
  count: number;
}

/**
 * All 12 Uniclass 2015 tables served by bSDD (no Materials table exists).
 * Ordered with Ss, EF, and Pr first for the UI, then the rest alphabetically.
 * Pr keeps settingValue "uniclass" so existing saved settings stay valid.
 */
export const UNICLASS_TABLES: readonly UniclassTableInfo[] = [
  { code: "Ss", name: "Systems", file: "/data/uniclass_ss.json", settingValue: "uniclass_ss", count: 2271 },
  { code: "EF", name: "Elements/functions", file: "/data/uniclass_ef.json", settingValue: "uniclass_ef", count: 80 },
  { code: "Pr", name: "Products", file: "/data/uniclass_pr.json", settingValue: "uniclass", count: 7891 },
  { code: "Ac", name: "Activities", file: "/data/uniclass_ac.json", settingValue: "uniclass_ac", count: 918 },
  { code: "Co", name: "Complexes", file: "/data/uniclass_co.json", settingValue: "uniclass_co", count: 382 },
  { code: "En", name: "Entities", file: "/data/uniclass_en.json", settingValue: "uniclass_en", count: 472 },
  { code: "FI", name: "Form of information", file: "/data/uniclass_fi.json", settingValue: "uniclass_fi", count: 94 },
  { code: "PM", name: "Project management", file: "/data/uniclass_pm.json", settingValue: "uniclass_pm", count: 534 },
  { code: "Ro", name: "Roles", file: "/data/uniclass_ro.json", settingValue: "uniclass_ro", count: 224 },
  { code: "SL", name: "Spaces/locations", file: "/data/uniclass_sl.json", settingValue: "uniclass_sl", count: 857 },
  { code: "TE", name: "Tools and equipment", file: "/data/uniclass_te.json", settingValue: "uniclass_te", count: 809 },
  { code: "Zz", name: "CAD", file: "/data/uniclass_zz.json", settingValue: "uniclass_zz", count: 129 },
] as const;

export const PRIMARY_UNICLASS_TABLE_COUNT = 3;

export const UNICLASS_TABLE_BY_CODE: Readonly<Record<UniclassTableCode, UniclassTableInfo>> =
  Object.fromEntries(UNICLASS_TABLES.map((table) => [table.code, table])) as Record<
    UniclassTableCode,
    UniclassTableInfo
  >;

const UNICLASS_CODE_RE = /^(Ac|Co|EF|En|FI|PM|Pr|Ro|SL|Ss|TE|Zz)_\d{2}(?:_\d{2})*$/;

/** Returns the Uniclass 2015 table prefix when `code` matches the Uniclass pattern. */
export function getUniclassTableCode(code: string): UniclassTableCode | null {
  const match = UNICLASS_CODE_RE.exec(code);
  return match ? (match[1] as UniclassTableCode) : null;
}

export function isUniclassCode(code: string): boolean {
  return getUniclassTableCode(code) !== null;
}

/** Unique Uniclass tables present in `codes`, sorted alphabetically by table code. */
export function detectUniclassTables(codes: Iterable<string>): UniclassTableCode[] {
  const seen = new Set<UniclassTableCode>();
  for (const code of codes) {
    const table = getUniclassTableCode(code);
    if (table) seen.add(table);
  }
  return Array.from(seen).sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
}

export function uniclassTableFromSetting(settingValue: string): UniclassTableInfo | undefined {
  if (settingValue === "uniclass_pr") return UNICLASS_TABLE_BY_CODE.Pr;
  return UNICLASS_TABLES.find((table) => table.settingValue === settingValue);
}

/**
 * Builds IFC classification-system metadata for Uniclass 2015 exports from the
 * codes actually used. Bundled Pr carries v1.11 while the bSDD-generated tables
 * come from dictionary version "1" (released 2024-08-16); when both are mixed,
 * edition fields are omitted rather than inventing a combined edition.
 */
export function buildUniclassExportMeta(codes: Iterable<string>): ClassificationSystemMeta {
  const tables = detectUniclassTables(codes);
  const description =
    tables.length === 0
      ? "Uniclass 2015"
      : tables.length === 1
        ? `Table ${tables[0]} – ${UNICLASS_TABLE_BY_CODE[tables[0]].name}`
        : `Tables ${tables.map((code) => `${code} – ${UNICLASS_TABLE_BY_CODE[code].name}`).join(", ")}`;

  const meta: ClassificationSystemMeta = {
    name: "Uniclass 2015",
    source: "NBS",
    description,
    referenceTokens: ["_"],
  };

  if (tables.length === 1 && tables[0] === "Pr") {
    meta.edition = "v1.11";
  } else if (tables.length > 0 && !tables.includes("Pr")) {
    meta.edition = "1";
    meta.editionDate = "2024-08-16";
  }

  return meta;
}
