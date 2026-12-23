const IFC_EXTENSION = /\.ifc$/i;

/** "House.IFC" -> "House_classified.ifc" */
export function defaultExportFileName(modelName: string): string {
  const base =
    modelName.trim().replace(IFC_EXTENSION, "").replace(/_classified$/, "") || "model";
  return `${base}_classified.ifc`;
}

/**
 * Turns user input into a valid file name ending in .ifc. Returns the fallback
 * when nothing usable is left.
 */
export function normalizeExportFileName(input: string, fallback: string): string {
  const base = input
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_") // not allowed on Windows
    .trim()
    .replace(IFC_EXTENSION, "")
    .replace(/[. ]+$/, "");
  return base ? `${base}.ifc` : fallback;
}
