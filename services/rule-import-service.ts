import * as XLSX from "xlsx";
import type { Rule } from "@/context/ifc-context";
import { RuleImportError, validateImportedRules } from "../lib/rule-json";

function isEmptyCell(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  );
}

function isEmptyRow(row: unknown[] | undefined): boolean {
  return !row || row.length === 0 || row.every(isEmptyCell);
}

/**
 * The columns "property1 | operator1 | value1 | property2 | ..." by their headers,
 * so that a moved or inserted column cannot shift or drop a condition.
 */
function findConditionColumns(header: string[]) {
  const names = header.map((name) => name.toLowerCase().replace(/[\s_-]/g, ""));
  const numbers = new Set(
    names.flatMap((name) => name.match(/^(?:property|operator|value)(\d+)$/)?.[1] ?? []),
  );
  return Array.from(numbers, (number) => {
    const [property, operator, value] = ["property", "operator", "value"].map((part) =>
      names.indexOf(part + number),
    );
    const found = names.filter((name) => /^(property|operator|value)/.test(name) && name.replace(/^\D+/, "") === number);
    if (found.length !== 3 || property === -1 || operator === -1 || value === -1) {
      throw new RuleImportError("INVALID_RULE", `Condition ${number} needs one property, one operator and one value column`);
    }
    return { property, operator, value };
  });
}

/**
 * Parse and validate an Excel file into Rule objects.
 *
 * Expected format (header row in first sheet):
 * id | name | description | classificationCode | active | [matchType] | [target] | property1 | operator1 | value1 | ...
 *
 * Older exports omit matchType and target. Uses the same validator as JSON import.
 */
export async function parseRulesFromExcel(file: File): Promise<Rule[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array" });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new RuleImportError("EMPTY_RULES", "The workbook has no sheets");
  }
  const sheet = workbook.Sheets[sheetName];
  const rows: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1 });
  if (rows.length === 0) {
    throw new RuleImportError("EMPTY_RULES", "The sheet is empty");
  }

  const header: string[] = (rows[0] ?? []).map((h) => String(h ?? "").trim());
  const idx = (name: string) => header.indexOf(name);

  const nameIdx = idx("name");
  const classificationCodeIdx = idx("classificationCode");
  const activeIdx = idx("active");
  if (nameIdx === -1 || classificationCodeIdx === -1 || activeIdx === -1) {
    throw new RuleImportError(
      "INVALID_RULE",
      "Excel rules sheet must include name, classificationCode, and active columns",
    );
  }

  const idIdx = idx("id");
  const descriptionIdx = idx("description");
  const matchTypeIdx = idx("matchType");
  const targetIdx = header.findIndex((h) => h.toLowerCase() === "target");
  const conditionColumns = findConditionColumns(header);

  const rawRules: unknown[] = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (isEmptyRow(row)) continue;

    const rawId = idIdx !== -1 ? row[idIdx] : undefined;
    const id = !isEmptyCell(rawId)
      ? String(rawId)
      : `rule-${Date.now()}-${i}`;

    const rawName = row[nameIdx];
    const name = rawName !== undefined && rawName !== null ? String(rawName) : "";

    const rawDescription = descriptionIdx !== -1 ? row[descriptionIdx] : undefined;
    const description =
      rawDescription !== undefined && rawDescription !== null
        ? String(rawDescription)
        : "";

    const rawClassificationCode = row[classificationCodeIdx];
    const classificationCode =
      rawClassificationCode !== undefined && rawClassificationCode !== null
        ? String(rawClassificationCode)
        : "";

    const activeRaw = row[activeIdx];
    const activeText = String(activeRaw ?? "").trim().toLowerCase();
    const active = activeText !== "false" && activeRaw !== 0 && activeText !== "0";

    const rawMatchType = matchTypeIdx !== -1 ? row[matchTypeIdx] : undefined;
    const matchType =
      matchTypeIdx !== -1 && !isEmptyCell(rawMatchType)
        ? String(rawMatchType).trim().toLowerCase()
        : "all";

    const rawTarget = targetIdx !== -1 ? row[targetIdx] : undefined;
    const target =
      targetIdx !== -1 && !isEmptyCell(rawTarget)
        ? String(rawTarget).trim().toLowerCase()
        : undefined;

    const conditions: Array<{ property: unknown; operator: unknown; value: unknown }> = [];
    for (const columns of conditionColumns) {
      const property = row[columns.property];
      const operator = row[columns.operator];
      const value = row[columns.value];
      if (isEmptyCell(property) && isEmptyCell(operator) && isEmptyCell(value)) {
        continue;
      }
      conditions.push({
        property: property !== undefined && property !== null ? String(property) : "",
        operator: operator !== undefined && operator !== null ? String(operator) : "",
        value: value ?? "",
      });
    }

    rawRules.push({
      id,
      name,
      description,
      classificationCode,
      active,
      matchType,
      ...(target !== undefined ? { target } : {}),
      conditions,
    });
  }

  return validateImportedRules(rawRules);
}
