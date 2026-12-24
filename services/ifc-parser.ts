import type { IfcAPI } from "web-ifc";
import { IFCElementExtractor } from "./ifc-element-extractor";
import { getAllElementProperties, type ParsedElementProperties } from "./ifc-properties";
import {
  buildMaterialIndex,
  buildMaterials,
  buildOccurrenceLookup,
  forgetMaterialProperties,
  readMaterialProperties,
} from "./material-index";
import { readGeometry } from "./model-geometry";
import { propertyNames } from "./property-names";
import { forgetRelations } from "./relations";
import { clearModelRelationshipCache, fetchFullSpatialStructure } from "./spatial-tree";
import { buildClassIndex } from "./type-index";

export interface ModelElement {
  expressID: number;
  type: string;
}

const buffersOf = new WeakMap<object, ArrayBuffer[]>();

/** Marks the buffers of a result that are handed over instead of copied. */
function handOver<T extends object>(result: T, buffers: ArrayBuffer[]): T {
  buffersOf.set(result, buffers);
  return result;
}

/**
 * Everything the page asks of web-ifc. It runs in a worker, so arguments and
 * results have to be data that can be passed between threads.
 */
export function createParser(api: IfcAPI) {
  return {
    async init(wasmPath?: string) {
      if (wasmPath) api.SetWasmPath(wasmPath, true);
      await api.Init();
    },

    async open(url: string) {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Failed to fetch: ${response.status} ${response.statusText}`);
      const file = await response.arrayBuffer();
      // The original coordinates are kept, so that several models line up
      const settings = { COORDINATE_TO_ORIGIN: false, USE_FAST_BOOLS: true };
      const modelID = api.OpenModel(new Uint8Array(file), settings);
      if (modelID < 0) throw new Error("web-ifc cannot open the file");
      const types = api
        .GetIfcEntityList(modelID)
        .map((code): [number, string] => [code, api.GetNameFromTypeCode(code)]);
      const coordination = api.GetCoordinationMatrix(modelID);
      return handOver({ modelID, file, types, coordination }, [file]);
    },

    geometry(modelID: number, transformation: number[]) {
      api.SetGeometryTransformation(modelID, transformation);
      const { geometry, buffers } = readGeometry(api, modelID);
      return handOver(geometry, buffers);
    },

    async spatialTree(modelID: number) {
      return plain(await fetchFullSpatialStructure(api, modelID));
    },

    propertyNames: (modelID: number) => propertyNames(api, modelID),

    classIndex(modelID: number) {
      const { index, buffers } = buildClassIndex(api, modelID);
      return handOver(index, buffers);
    },

    materialIndex(modelID: number) {
      const { index, buffers } = buildMaterialIndex(api, modelID);
      return handOver(index, buffers);
    },

    materials(modelID: number) {
      const { materials, buffers } = buildMaterials(api, modelID);
      return handOver(materials, buffers);
    },

    async materialProperties(modelID: number, expressID: number) {
      return plain(await readMaterialProperties(api, modelID, expressID));
    },

    occurrenceLookup(modelID: number) {
      const { lookup, buffers } = buildOccurrenceLookup(api, modelID);
      return handOver(lookup, buffers);
    },

    /** The elements of the given classes, in upper case. */
    elementsOfClasses(modelID: number, classes: string[]): ModelElement[] {
      const wanted = new Set(classes);
      return IFCElementExtractor.getAllElements(api, modelID)
        .filter(({ type }) => wanted.has(type.toUpperCase()))
        .map(({ expressID, type }) => ({ expressID, type }));
    },

    /** Every object and type object of the model. */
    objects: (modelID: number): ModelElement[] =>
      IFCElementExtractor.getObjects(api, modelID).map(({ expressID, type }) => ({ expressID, type })),

    /** The Name attribute of each element, in the order of the IDs, null when absent or unreadable. */
    elementNames(modelID: number, expressIDs: number[]): (string | null)[] {
      if (!api.IsModelOpen(modelID)) {
        throw new Error(`Model ${modelID} is closed`);
      }
      return expressIDs.map((expressID) => {
        try {
          const line = api.GetLine(modelID, expressID, false);
          const raw = line?.Name?.value;
          if (typeof raw === "string") {
            const trimmed = raw.trim();
            return trimmed.length > 0 ? trimmed : null;
          }
          return null;
        } catch {
          return null;
        }
      });
    },

    /** In the order of the IDs, null for elements that cannot be read. */
    async properties(modelID: number, expressIDs: number[]) {
      const result: (ParsedElementProperties | null)[] = [];
      for (const expressID of expressIDs) {
        try {
          result.push(plain(await getAllElementProperties(api, modelID, expressID)));
        } catch (error) {
          console.warn(`Cannot read the properties of ${expressID}:`, error);
          result.push(null);
        }
      }
      return result;
    },

    close(modelID: number) {
      if (!api.IsModelOpen(modelID)) return;
      api.CloseModel(modelID);
      IFCElementExtractor.clearCache(modelID, api);
      forgetRelations(api, modelID);
      forgetMaterialProperties(api, modelID);
      clearModelRelationshipCache(modelID);
    },
  };
}

export type ParserMethods = ReturnType<typeof createParser>;

/**
 * web-ifc reads numbers into objects whose `value` is a getter, and getters
 * are lost between threads.
 */
export function plain<T>(value: T): T {
  if (typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) return value.map(plain) as T;
  const copy: Record<string, unknown> = {};
  if ("internalValue" in value && "value" in value) {
    if ("type" in value) copy.type = value.type;
    copy.value = value.value;
    return copy as T;
  }
  for (const [key, entry] of Object.entries(value)) copy[key] = plain(entry);
  return copy as T;
}

export interface Port {
  postMessage(message: unknown, transfer: Transferable[]): void;
  onmessage: ((event: MessageEvent) => void) | null;
}

export type ParserRequest = { id: number; method: keyof ParserMethods; args: unknown[] };
export type ParserReply = { id: number; result?: unknown; error?: string };

/** Answers the requests of `IfcParser` on the other end of the port. */
export function serveParser(port: Port, methods: ParserMethods) {
  port.onmessage = async ({ data }: MessageEvent<ParserRequest>) => {
    const { id, method, args } = data;
    try {
      const run = methods[method] as (...args: unknown[]) => unknown;
      const result = await run(...args);
      const buffers = typeof result === "object" && result !== null ? buffersOf.get(result) : undefined;
      port.postMessage({ id, result } satisfies ParserReply, buffers ?? []);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      port.postMessage({ id, error: message } satisfies ParserReply, []);
    }
  };
}
