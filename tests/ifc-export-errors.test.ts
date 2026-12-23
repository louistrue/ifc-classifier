import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { version as pyodideVersion } from "pyodide";
import { classify, entities, failing, ifcFile, requestedIndexUrls, runtimes, WALL_1 } from "./export-harness";
import {
  exportIfcWithClassificationsService as exportIfc,
  IfcExportError,
  type ClassificationSystemMeta,
} from "../services/ifc-export-service";

const META = { name: "S" };
const DATA = classify("A", "a", WALL_1);

async function failure(file: ArrayBuffer, data = DATA, meta: ClassificationSystemMeta = META) {
  try {
    await exportIfc(file, data, meta);
  } catch (error) {
    assert.ok(error instanceof IfcExportError, String(error));
    return { code: error.code, detail: error.detail };
  }
  assert.fail("export should have failed");
}

const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;

test("a failed download is reported and the next export retries", async () => {
  failing.add("core");
  const { code, detail } = await failure(ifcFile("IFC4"));
  failing.clear();
  assert.equal(code, "RUNTIME_LOAD_FAILED");
  assert.match(detail, /core\.whl: HTTP 503/);
  assert.equal(entities(await exportIfc(ifcFile("IFC4"), DATA, META), "IFCCLASSIFICATION").length, 1);
});

test("the CDN runtime is the version tested here", () => {
  assert.ok(requestedIndexUrls.length > 0);
  for (const url of requestedIndexUrls) assert.ok(url?.includes(`/v${pyodideVersion}/`), url);
});

test("unsupported schemas are named", async () => {
  for (const schema of ["IFC4X1", "IFC4X3_RC4", "IFC2X2_FINAL"]) {
    assert.deepEqual(await failure(ifcFile(schema)), { code: "UNSUPPORTED_SCHEMA", detail: schema });
  }
});

test("files that are not IFC are rejected", async () => {
  assert.equal((await failure(bytes("hello"))).code, "INVALID_FILE");
  assert.equal((await failure(bytes(""))).code, "INVALID_FILE");
  assert.equal((await failure(bytes("FILE_SCHEMA(('IFC4'));"))).code, "INVALID_FILE");
});

test("invalid edition dates are rejected in every schema", async () => {
  for (const schema of ["IFC2X3", "IFC4", "IFC4X3_ADD2"]) {
    assert.deepEqual(await failure(ifcFile(schema), DATA, { ...META, editionDate: "March 2020" }), {
      code: "INVALID_EDITION_DATE",
      detail: "March 2020",
    });
  }
});

test("unknown elements are skipped, but not when all are unknown", async () => {
  const out = await exportIfc(ifcFile("IFC4"), classify("A", "a", WALL_1, 9999), META);
  assert.match(entities(out, "IFCRELASSOCIATESCLASSIFICATION")[0], /\(#11\)/);
  assert.equal((await failure(ifcFile("IFC4"), classify("A", "a", 9999))).code, "NO_ELEMENTS");
});

test("the export refuses to drop data the schema does not know", async () => {
  assert.deepEqual(
    await failure(ifcFile("IFC4", { extra: "#30=IFCROAD('3YvctVUKr0kugbFTf53O9L',$,'R',$,$,$,$,$,$,$);" })),
    { code: "SCHEMA_MISMATCH", detail: "IFCROAD" }
  );
  // Plain IFC4X3 has ScaleY and ScaleZ here, ADD2 removed them.
  const extra = "#30=IFCPROJECTEDCRS('EPSG:2056',$,$,$,$,$,$);\n#31=IFCMAPCONVERSION(#10,#30,1.,2.,3.,1.,0.,1.,2.,3.);";
  assert.deepEqual(await failure(ifcFile("IFC4X3", { extra })), { code: "SCHEMA_MISMATCH", detail: "#31" });
});

test("after a Pyodide crash the next export starts a new runtime", async () => {
  const before = runtimes.length;
  const crashed = runtimes[before - 1];
  crashed.FS.writeFile = () => {
    throw new WebAssembly.RuntimeError("memory access out of bounds");
  };
  assert.deepEqual(await failure(ifcFile("IFC4")), {
    code: "RUNTIME_CRASHED",
    detail: "memory access out of bounds",
  });
  assert.equal((await exportIfc(ifcFile("IFC4"), DATA, META)).length > 0, true);
  assert.equal(runtimes.length, before + 1);
});

test("every error code is translated in every language", () => {
  const codes = [
    "RUNTIME_LOAD_FAILED", "RUNTIME_CRASHED", "INVALID_FILE", "UNSUPPORTED_SCHEMA",
    "SCHEMA_MISMATCH", "INVALID_EDITION_DATE", "NO_ELEMENTS", "PROCESSING_FAILED",
  ];
  for (const lang of ["en", "de", "fr", "it"]) {
    const file = path.join(__dirname, `../public/locales/${lang}/common.json`);
    const { exportErrors } = JSON.parse(readFileSync(file, "utf8"));
    assert.deepEqual(Object.keys(exportErrors).sort(), [...codes].sort(), lang);
  }
});
