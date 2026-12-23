# Architecture Overview

The IFC Classifier application is built with modern web technologies and runs entirely in the browser. This document summarizes the major components and how they interact.

## Tech Stack

- **Next.js** and **React** provide the core web framework.
- **TypeScript** is used across the code base.
- **Three.js** with **@react-three/fiber** renders the 3D scene.
- **Tailwind CSS**, **Shadcn/ui** and **Radix UI** supply styling and accessible UI primitives.
- **web-ifc** parses IFC files directly in the browser through WebAssembly.
- **IfcOpenShell** is loaded via Pyodide to export IFC files with proper `IfcClassificationReference` entities.

These technologies are listed in the project README for quick reference.

## Frontend Structure

The project uses Next.js 14 with the `app/` directory. Pages such as `page.tsx` and layout components live here. Global styles are defined in `app/globals.css`.

All application state related to IFC models lives in `context/ifc-context.tsx`, which defines a React context with functions for loading models, selecting elements and applying classifications.

UI components are placed in the `components/` folder. Key files include `ifc-viewer.tsx` for the 3D viewer and `ifc-model.tsx` for loading IFC geometry.

## IFC Parsing with web-ifc

Parsing is handled by the `web-ifc` engine, which runs in a web worker so that the page stays usable while it reads a file. The page never holds an `IfcAPI` of its own, a second one would need the memory of every model twice.

- `services/ifc-parser.worker.ts` creates the `IfcAPI` and answers requests.
- `services/ifc-parser.ts` has the requests it understands (`createParser`): opening a model, its geometry, spatial tree, classes and properties.
- `services/ifc-parser-client.ts` is the page's side, available as `parser` from the IFC context. Properties asked for at the same time are combined into one request, so work over many elements goes through `lib/map-in-groups.ts`.

Results are copied between the threads, large buffers are handed over instead. `web-ifc` keeps numbers in objects whose `value` is a getter, and getters are lost on the way, so results with lines of the file pass through `plain()` first. Lists should be reduced in the worker: a large file has millions of lines.

Every answer can come after the model was removed or the selection changed, so check for that before using one. `parser.close(modelID)` frees a model and can be called more than once.

The WebAssembly module is loaded from `public/wasm/web-ifc`. `scripts/copy-wasm.mjs` copies it there from the installed package before `npm run dev` and `npm run build`, so it always matches the JavaScript version. Geometry is rendered with Three.js via React Three Fiber.

## IFC Export with IfcOpenShell

To write IFC files with classification data, the app uses IfcOpenShell compiled to WebAssembly, running in Pyodide. Nothing of this is loaded until the first export:

1. `services/ifc-export-service.ts` reads the schema from the file header and rejects unsupported ones (supported: IFC2X3, IFC4, IFC4X3).
2. Pyodide and numpy come from the CDN, the modular IfcOpenShell wheels from `public/wasm/ifcopenshell/`. Only the schema wheel the file needs is fetched. See the README there for versions and how to update them.
3. The Python script in `services/ifc-export-script.ts` opens the model, attaches `IfcClassificationReference` entities and writes the result.

Failures throw an `IfcExportError`. Its `code` selects the translated message (`exportErrors` in `public/locales`), `detail` carries the technical reason. If Pyodide itself crashes, the instance is discarded and the next export starts a new one.

`npm test` runs the same service in Node against IFC2X3, IFC4 and IFC4X3 files.

## Data Flow

1. Users load an IFC file in the browser. `web-ifc` parses it in the worker and the viewer displays it.
2. Classifications and rules are managed in React state. Users can assign codes to elements through the UI.
3. When exporting, the current classification data and raw IFC file are sent to the Pyodide runtime. IfcOpenShell writes the new classification relationships and returns the resulting IFC text.
4. The user can download the modified file locally. No IFC data leaves the browser.

## Directory Overview

- `app/` – Next.js pages and global providers
- `components/` – React components including the viewer and panels
- `context/` – shared React context for model state
- `services/` – functions for importing/exporting classifications and IFC files

Together these pieces form a purely client-side application that reads, visualizes, classifies and exports IFC models without server dependencies.
