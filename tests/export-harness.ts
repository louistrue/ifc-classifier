// Runs the browser export service in Node: Pyodide comes from the dev
// dependency instead of the CDN, the wheels from public/ instead of HTTP.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { loadPyodide, type PyodideInterface } from "pyodide";

export const runtimes: PyodideInterface[] = [];
export const fetched: string[] = [];
export const failing = new Set<string>();

const publicDir = path.join(__dirname, "../public");
const realFetch = globalThis.fetch;

globalThis.fetch = (async (input: any, init?: any) => {
  const url = String(input);
  if (!url.startsWith("/wasm/")) return realFetch(input, init);
  fetched.push(path.basename(url, ".whl"));
  if (failing.has(path.basename(url, ".whl"))) return new Response(null, { status: 503 });
  return new Response(new Uint8Array(await readFile(path.join(publicDir, url))));
}) as typeof fetch;

export const requestedIndexUrls: (string | undefined)[] = [];

(globalThis as any).window = {
  loadPyodide: async (config?: { indexURL?: string }) => {
    requestedIndexUrls.push(config?.indexURL);
    const pyodide = await loadPyodide({ stdout() {}, stderr() {} });
    runtimes.push(pyodide);
    return pyodide;
  },
};

export const WALL_1 = 11;
export const WALL_2 = 12;

/** A minimal IFC file with two walls, valid in the given schema. */
export function ifcFile(
  schema: string,
  { extra = "", ownerHistory = true }: { extra?: string; ownerHistory?: boolean } = {}
): ArrayBuffer {
  const history = ownerHistory ? "#5" : "$";
  const wallEnd = /^ifc2x3/i.test(schema) ? "$,$,$,$,$" : "$,$,$,$,$,$";
  const text = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('test.ifc','2026-01-01T00:00:00',(''),(''),'','','');
FILE_SCHEMA(('${schema}'));
ENDSEC;
DATA;
${ownerHistory ? `#1=IFCPERSON($,'A',$,$,$,$,$,$);
#2=IFCORGANIZATION($,'O',$,$,$);
#3=IFCPERSONANDORGANIZATION(#1,#2,$);
#4=IFCAPPLICATION(#2,'1','x','x');
#5=IFCOWNERHISTORY(#3,#4,$,.ADDED.,$,$,$,1);` : ""}
#6=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);
#7=IFCUNITASSIGNMENT((#6));
#8=IFCCARTESIANPOINT((0.,0.,0.));
#9=IFCAXIS2PLACEMENT3D(#8,$,$);
#10=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#9,$);
#${WALL_1}=IFCWALL('1YvctVUKr0kugbFTf53O9L',${history},'Wand \\X2\\00E4\\X0\\',${wallEnd});
#${WALL_2}=IFCWALL('2YvctVUKr0kugbFTf53O9L',${history},'Wand 2',${wallEnd});
#13=IFCPROJECT('0YvctVUKr0kugbFTf53O9L',${history},'P',$,$,$,$,(#10),#7);
${extra}
ENDSEC;
END-ISO-10303-21;
`;
  return new TextEncoder().encode(text).buffer as ArrayBuffer;
}

/** Entity lines of the given type, without the leading "#id=". */
export function entities(ifc: Uint8Array, type: string): string[] {
  return new TextDecoder()
    .decode(ifc)
    .split(/\r?\n/)
    .filter((line) => new RegExp(`^#\\d+=${type}\\(`).test(line))
    .map((line) => line.replace(/^#\d+=/, ""));
}

export function classify(code: string, name: string, ...expressIDs: number[]) {
  return {
    [code]: { name, code, elements: expressIDs.map((expressID) => ({ modelID: 0, expressID })) },
  };
}

/** Schema violations found by IfcOpenShell's own validator. */
export async function validate(ifc: Uint8Array): Promise<string[]> {
  const pyodide = runtimes[runtimes.length - 1];
  // Needed by the validator only. Not loaded up front, so that a missing
  // dependency of the export itself still fails the tests.
  await pyodide.loadPackage("typing-extensions");
  pyodide.FS.writeFile("/tmp/validate.ifc", ifc);
  return JSON.parse(
    pyodide.runPython(`
import json, ifcopenshell, ifcopenshell.validate
_logger = ifcopenshell.validate.json_logger()
ifcopenshell.validate.validate(ifcopenshell.open("/tmp/validate.ifc"), _logger)
json.dumps([str(s["message"]) for s in _logger.statements])`)
  );
}
