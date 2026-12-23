// Writes classifications into an IFC file with IfcOpenShell, running in Pyodide.
import type { PyodideInterface } from "pyodide";
import { PYTHON_IFC_EXPORT_SCRIPT } from "./ifc-export-script";

declare global {
  interface Window {
    loadPyodide?: (config?: { indexURL?: string }) => Promise<PyodideInterface>;
  }
}

// The Pyodide release has to match the wheels' ABI, see
// public/wasm/ifcopenshell/README.md before changing either.
const PYODIDE_VERSION = "0.29.5";
const PYODIDE_BASE_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;
const IFCOPENSHELL_BASE_PATH = "/wasm/ifcopenshell/0.9.1-a963c38";

type ParseSchema = "IFC2X3" | "IFC4" | "IFC4X3_ADD2";

export type IfcExportErrorCode =
  | "RUNTIME_LOAD_FAILED"
  | "RUNTIME_CRASHED"
  | "INVALID_FILE"
  | "UNSUPPORTED_SCHEMA"
  | "SCHEMA_MISMATCH"
  | "INVALID_EDITION_DATE"
  | "NO_ELEMENTS"
  | "PROCESSING_FAILED";

/** `code` selects the translated message, `detail` is the technical reason. */
export class IfcExportError extends Error {
  constructor(
    readonly code: IfcExportErrorCode,
    readonly detail: string = ""
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "IfcExportError";
  }
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

// --- Schema detection ---

/** Reads the identifier from FILE_SCHEMA in the file header. */
export function readDeclaredSchema(buffer: ArrayBuffer): string | null {
  // The header comes first and is small; do not decode the whole model.
  const head = new TextDecoder("latin1").decode(
    new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 256 * 1024))
  );
  return head.match(/FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/i)?.[1] ?? null;
}

/**
 * Maps a declared schema to the one IfcOpenShell parses it with. Addenda and
 * corrigenda share the entity set of their final version. IFC4X1, IFC4X2 and
 * the IFC4X3 release candidates do not, so they are not supported.
 */
export function resolveParseSchema(declared: string): ParseSchema | null {
  const schema = declared.trim().toUpperCase();
  if (/^IFC2X3(_TC\d)?$/.test(schema)) return "IFC2X3";
  if (/^IFC4(_ADD\d)?(_TC\d)?$/.test(schema)) return "IFC4";
  if (/^IFC4X3(_ADD\d)?(_TC\d)?$/.test(schema)) return "IFC4X3_ADD2";
  return null;
}

// --- Pyodide runtime ---

interface Runtime {
  pyodide: PyodideInterface;
  schemas: Set<ParseSchema>;
}

let runtimePromise: Promise<Runtime> | null = null;

function loadPyodideScript(): Promise<void> {
  if (typeof window.loadPyodide === "function") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `${PYODIDE_BASE_URL}pyodide.js`;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error(`Could not load ${script.src}`));
    };
    document.head.appendChild(script);
  });
}

async function installWheel(pyodide: PyodideInterface, name: string) {
  const url = `${IFCOPENSHELL_BASE_PATH}/${name}.whl`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  pyodide.unpackArchive(await response.arrayBuffer(), "wheel");
}

async function createRuntime(): Promise<Runtime> {
  await loadPyodideScript();
  const pyodide = await window.loadPyodide!({ indexURL: PYODIDE_BASE_URL });
  // numpy is the only dependency IfcOpenShell needs without geometry.
  await Promise.all([
    pyodide.loadPackage("numpy"),
    installWheel(pyodide, "core"),
    installWheel(pyodide, "python"),
  ]);
  pyodide.runPython(PYTHON_IFC_EXPORT_SCRIPT);
  return { pyodide, schemas: new Set() };
}

async function getRuntime(schema: ParseSchema): Promise<Runtime> {
  try {
    runtimePromise ??= createRuntime();
    const runtime = await runtimePromise;
    // Has to be in place before the first file of this schema is opened.
    if (!runtime.schemas.has(schema)) {
      await installWheel(runtime.pyodide, `schema_${schema.toLowerCase()}`);
      runtime.schemas.add(schema);
    }
    return runtime;
  } catch (error) {
    runtimePromise = null; // retry from scratch on the next export
    throw new IfcExportError("RUNTIME_LOAD_FAILED", errorText(error));
  }
}

// --- Export ---

/** Classification code -> data to write. */
export interface ExportClassificationData {
  [code: string]: {
    name: string;
    code: string;
    color?: string;
    elements: Array<{ modelID: number; expressID: number }>;
  };
}

export interface ClassificationSystemMeta {
  name?: string;
  source?: string;
  edition?: string;
  editionDate?: string; // YYYY-MM-DD
  description?: string;
  specification?: string; // URL or URI
  referenceTokens?: string[];
}

const INPUT_PATH = "/tmp/export_input.ifc";
const OUTPUT_PATH = "/tmp/export_output.ifc";

/**
 * Adds classifications to an IFC file and returns the new file content.
 * @throws {IfcExportError} with the reason when the export is not possible.
 */
export async function exportIfcWithClassificationsService(
  ifcFileBuffer: ArrayBuffer,
  classifications: ExportClassificationData,
  classificationMeta: ClassificationSystemMeta = {}
): Promise<Uint8Array<ArrayBuffer>> {
  const declaredSchema = readDeclaredSchema(ifcFileBuffer);
  if (!declaredSchema) {
    throw new IfcExportError("INVALID_FILE", "FILE_SCHEMA not found in the header");
  }
  const parseSchema = resolveParseSchema(declaredSchema);
  if (!parseSchema) {
    throw new IfcExportError("UNSUPPORTED_SCHEMA", declaredSchema);
  }

  const { pyodide } = await getRuntime(parseSchema);

  let result: { code?: IfcExportErrorCode; detail?: string };
  let output: Uint8Array<ArrayBuffer> | null = null;
  try {
    pyodide.FS.writeFile(INPUT_PATH, new Uint8Array(ifcFileBuffer));
    const exportIfc = pyodide.globals.get("export_ifc");
    try {
      result = JSON.parse(
        exportIfc(
          INPUT_PATH,
          OUTPUT_PATH,
          declaredSchema,
          parseSchema,
          JSON.stringify({ meta: classificationMeta, classifications })
        )
      );
    } finally {
      exportIfc.destroy();
    }
    if (!result.code) {
      // Pyodide returns a copy backed by a plain ArrayBuffer.
      output = pyodide.FS.readFile(OUTPUT_PATH) as Uint8Array<ArrayBuffer>;
    }
    for (const path of [INPUT_PATH, OUTPUT_PATH]) {
      if (pyodide.FS.analyzePath(path).exists) pyodide.FS.unlink(path);
    }
  } catch (error) {
    // The script reports its own errors, so whatever arrives here (C++ abort,
    // out of memory) leaves Pyodide unusable. Start fresh on the next export.
    runtimePromise = null;
    throw new IfcExportError("RUNTIME_CRASHED", errorText(error));
  }

  if (result.code) throw new IfcExportError(result.code, result.detail);
  return output!;
}

// --- Helper function for downloading ---
export function downloadFile(content: BlobPart, fileName: string, contentType: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type: contentType }));
  a.download = fileName;
  document.body.appendChild(a); // Required for Firefox
  a.click();
  document.body.removeChild(a);
  // Some browsers read the blob after click() returns.
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
