// The browser loads the web-ifc engine from public/. It is copied from the
// installed package, so the wasm always matches the JavaScript that drives it.
import { copyFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const target = new URL("public/wasm/web-ifc/", root);

mkdirSync(target, { recursive: true });
copyFileSync(
  fileURLToPath(new URL("node_modules/web-ifc/web-ifc.wasm", root)),
  fileURLToPath(new URL("web-ifc.wasm", target)),
);
