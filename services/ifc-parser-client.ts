import type { ParsedElementProperties } from "./ifc-properties";
import type { ParserMethods, ParserReply, Port } from "./ifc-parser";
import type { MaterialProperties, ModelMaterial, OccurrenceLookupData } from "./material-index";
import type { ClassIndex } from "./type-index";

type Result<M extends keyof ParserMethods> = Awaited<ReturnType<ParserMethods[M]>>;
type Batch = {
  expressIDs: number[];
  result: Promise<Result<"properties">>;
  closed?: ModelClosedError;
};
type CachedMaterialIndex = {
  materials: ModelMaterial[];
  lookup: OccurrenceLookupData;
};

/** Raised for in-flight requests whose model is closed before a reply arrives. */
export class ModelClosedError extends Error {
  constructor(readonly modelID: number) {
    super(`Model ${modelID} was closed`);
    this.name = "ModelClosedError";
  }
}

export function isModelClosedError(error: unknown): error is ModelClosedError {
  return error instanceof ModelClosedError;
}

/** The page's side of the web-ifc worker. */
export class IfcParser {
  private pending = new Map<
    number,
    { resolve: (value: any) => void; reject: (error: Error) => void; modelID?: number }
  >();
  private nextId = 0;
  private failure: Error | null = null;
  private typeNames = new Map<number, string>();
  private batches = new Map<number, Batch>();
  private names = new Map<number, Promise<string[]>>();
  private classIndexes = new Map<number, Promise<ClassIndex>>();
  private elementNameCache = new Map<number, Map<number, string | null>>();
  private materialIndexes = new Map<number, Promise<CachedMaterialIndex>>();
  private materialProps = new Map<number, Map<number, Promise<MaterialProperties>>>();

  constructor(private port: Port) {
    port.onmessage = ({ data }: MessageEvent<ParserReply>) => {
      const request = this.pending.get(data.id);
      this.pending.delete(data.id);
      if (data.error === undefined) request?.resolve(data.result);
      else request?.reject(new Error(data.error));
    };
  }

  /** Starts web-ifc in a worker of its own. */
  static async start() {
    const worker = new Worker(new URL("./ifc-parser.worker.ts", import.meta.url), { type: "module" });
    const parser = new IfcParser(worker);
    worker.onerror = (event) => parser.fail(new Error(event.message || "The IFC worker has stopped"));
    try {
      await parser.call("init", new URL("/wasm/web-ifc/", window.location.href).href);
    } catch (error) {
      worker.terminate();
      throw error;
    }
    return { parser, stop: () => {
      parser.fail(new Error("The IFC worker was stopped"));
      worker.terminate();
    } };
  }

  async open(url: string) {
    const model = await this.call("open", new URL(url, window.location.href).href);
    for (const [code, name] of model.types) this.typeNames.set(code, name);
    return model;
  }

  geometry(modelID: number, transformation: number[]) {
    return this.call("geometry", modelID, transformation);
  }

  spatialTree(modelID: number) {
    return this.call("spatialTree", modelID);
  }

  elementsOfClasses(modelID: number, classes: string[]) {
    return this.call("elementsOfClasses", modelID, classes);
  }

  objects(modelID: number) {
    return this.call("objects", modelID);
  }

  propertyNames(modelID: number) {
    return this.once(this.names, modelID, () => this.call("propertyNames", modelID));
  }

  classIndex(modelID: number) {
    return this.once(this.classIndexes, modelID, () => this.call("classIndex", modelID));
  }

  /** Returns the cached Name of an element, null if known absent, or undefined if not yet fetched. */
  cachedElementName(modelID: number, expressID: number): string | null | undefined {
    return this.elementNameCache.get(modelID)?.get(expressID);
  }

  /** Reads and caches element Names per model; drops late results if the model closes in flight. */
  async elementNames(modelID: number, expressIDs: number[]): Promise<Map<number, string | null>> {
    let cache = this.elementNameCache.get(modelID);
    const missing: number[] = [];
    const seen = new Set<number>();
    for (const id of expressIDs) {
      if (seen.has(id) || cache?.has(id)) continue;
      seen.add(id);
      missing.push(id);
    }

    if (missing.length > 0) {
      if (!cache) {
        cache = new Map();
        this.elementNameCache.set(modelID, cache);
      }
      const targetCache = cache;
      let fetched: (string | null)[];
      try {
        fetched = await this.call("elementNames", modelID, missing);
      } catch (error) {
        if (this.elementNameCache.get(modelID) === targetCache && targetCache.size === 0) {
          this.elementNameCache.delete(modelID);
        }
        throw error;
      }
      if (this.elementNameCache.get(modelID) !== targetCache) {
        return new Map();
      }
      missing.forEach((id, index) => {
        targetCache.set(id, fetched[index] ?? null);
      });
    }

    const result = new Map<number, string | null>();
    if (cache) {
      for (const id of expressIDs) {
        if (cache.has(id)) result.set(id, cache.get(id)!);
      }
    }
    return result;
  }

  materials(modelID: number): Promise<ModelMaterial[]> {
    return this.readMaterialIndex(modelID).then(({ materials }) => materials);
  }

  materialProperties(modelID: number, expressID: number) {
    let byModel = this.materialProps.get(modelID);
    if (!byModel) this.materialProps.set(modelID, (byModel = new Map()));
    return this.once(byModel, expressID, () => this.call("materialProperties", modelID, expressID));
  }

  occurrenceLookup(modelID: number): Promise<OccurrenceLookupData> {
    return this.readMaterialIndex(modelID).then(({ lookup }) => lookup);
  }

  /** Elements asked for at the same time are read with one request. */
  async properties(modelID: number, expressID: number): Promise<ParsedElementProperties> {
    let batch = this.batches.get(modelID);
    if (!batch) {
      const expressIDs: number[] = [];
      const nextBatch: Batch = {
        expressIDs,
        result: Promise.resolve().then(() => {
          if (this.batches.get(modelID) === nextBatch) this.batches.delete(modelID);
          if (nextBatch.closed) throw nextBatch.closed;
          return this.call("properties", modelID, expressIDs);
        }),
      };
      this.batches.set(modelID, (batch = nextBatch));
    }
    const index = batch.expressIDs.push(expressID) - 1;
    const properties = (await batch.result)[index];
    if (!properties) throw new Error(`Cannot read the properties of ${expressID}`);
    return properties;
  }

  /** The class name of a type code that occurs in one of the opened models. */
  typeName(code: number) {
    return this.typeNames.get(code);
  }

  /** Can be called more than once for a model. */
  close(modelID: number) {
    this.names.delete(modelID);
    this.classIndexes.delete(modelID);
    this.elementNameCache.delete(modelID);
    this.materialIndexes.delete(modelID);
    this.materialProps.delete(modelID);

    const closedError = new ModelClosedError(modelID);
    const batch = this.batches.get(modelID);
    if (batch) {
      this.batches.delete(modelID);
      batch.closed = closedError;
    }
    for (const [id, entry] of this.pending) {
      if (entry.modelID === modelID) {
        this.pending.delete(id);
        entry.reject(closedError);
      }
    }

    this.call("close", modelID).catch((error) => console.error("Error closing model:", error));
  }

  /** Rejects everything that is open and all further requests. */
  fail(error: Error) {
    this.failure = error;
    this.pending.forEach(({ reject }) => reject(error));
    this.pending.clear();
  }

  private readMaterialIndex(modelID: number) {
    return this.once(this.materialIndexes, modelID, async () => {
      const { materials, types } = await this.call("materialIndex", modelID);
      // Share each material's Uint32Array between materials() and occurrenceLookup().
      const byMaterial = new Map<number, Uint32Array<ArrayBuffer>>();
      for (const material of materials) byMaterial.set(material.expressID, material.occurrences);
      return { materials, lookup: { types, materials: byMaterial } };
    });
  }

  private once<T>(results: Map<number, Promise<T>>, key: number, read: () => Promise<T>) {
    let result = results.get(key);
    if (!result) {
      result = read();
      results.set(key, result);
      result.catch(() => {
        if (results.get(key) === result) results.delete(key);
      });
    }
    return result;
  }

  private call<M extends keyof ParserMethods>(
    method: M,
    ...args: Parameters<ParserMethods[M]>
  ): Promise<Result<M>> {
    if (this.failure) return Promise.reject(this.failure);
    const modelID =
      method !== "init" && method !== "open" && method !== "close"
        ? (args[0] as number)
        : undefined;
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject, modelID });
      try {
        this.port.postMessage({ id, method, args }, []);
      } catch (error) {
        this.pending.delete(id);
        reject(error);
      }
    });
  }
}
