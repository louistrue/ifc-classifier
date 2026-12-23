# IfcOpenShell wheels for the IFC export

Unmodified copies of the modular IfcOpenShell WebAssembly wheels published at
https://github.com/IfcOpenShell/wasm-wheels/tree/main/modular/0.9.1%2Ba963c38,
renamed so the export service can address them without URL-encoding.
IfcOpenShell is LGPL-3.0-or-later; the licence texts are inside each wheel.

| File here | Upstream wheel | SHA-256 |
| --- | --- | --- |
| `core.whl` | `ifcopenshell-0.9.1+a963c38-cp313-cp313-pyemscripten_2025_0_wasm32.whl` | `c6471ffda789e534a3a86291071726b72170d97cb5ecb6e67559dfe5546e54b0` |
| `python.whl` | `ifcopenshell_pure_python-0.9.1+a963c38-py3-none-any.whl` | `31241f65e0b92274fb0e7d7972af6ab8d1a590169d2e7ae79768d9e314307771` |
| `schema_ifc2x3.whl` | `ifcopenshell_parse_schema_ifc2x3-0.9.1+a963c38-…` | `b189566c4cae71540161e14ec3ff5d7132e0fd4c161c4b9da2479cb13a15edc8` |
| `schema_ifc4.whl` | `ifcopenshell_parse_schema_ifc4-0.9.1+a963c38-…` | `a996cf0041c366b0ddc407406c94c7f0ea9c2ba0ddae05e58aa2b62c97bea3fd` |
| `schema_ifc4x3_add2.whl` | `ifcopenshell_parse_schema_ifc4x3_add2-0.9.1+a963c38-…` | `cafc3e719c5e88c13669c8d7ea24157a2c9236885e113be6b260323711d25d76` |

`core.whl` and `python.whl` are always loaded; only the schema wheel matching the
exported file is fetched. The geometry wheels are not needed for the export.

## Updating

1. Put the new wheels in a new `<version>-<commit>` folder and update
   `IFCOPENSHELL_BASE_PATH` in `services/ifc-export-service.ts`.
2. The wheel tags (`cp313`, `pyemscripten_2025_0`) must match the Pyodide release:
   0.29.x at the time of writing. Change `PYODIDE_VERSION` and the `pyodide` dev
   dependency together.
3. Run `npm test`, which exports real files through every schema.

Do not use the single-file 0.9.0 / 0.9.0.post1 wheels: they contain no schemas.
