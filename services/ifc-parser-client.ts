import type { ParsedElementProperties } from "./ifc-properties";
import type { ParserMethods, ParserReply, Port } from "./ifc-parser";
import type { ClassIndex } from "./type-index";

type Result<M extends keyof ParserMethods> = Awaited<ReturnType<ParserMethods[M]>>;
type Batch = { expressIDs: number[]; result: Promise<Result<"properties">> };

/** The page's side of the web-ifc worker. */
export class IfcParser {
  private pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  private nextId = 0;
  private failure: Error | null = null;
  private typeNames = new Map<number, string>();
  private batches = new Map<number, Batch>();
  private names = new Map<number, Promise<string[]>>();
  private classIndexes = new Map<number, Promise<ClassIndex>>();
  private elementNameCache = new Map<number, Map<number, string | null>>();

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

  /** Elements asked for at the same time are read with one request. */
  async properties(modelID: number, expressID: number): Promise<ParsedElementProperties> {
    let batch = this.batches.get(modelID);
    if (!batch) {
      const expressIDs: number[] = [];
      const result = Promise.resolve().then(() => {
        this.batches.delete(modelID);
        return this.call("properties", modelID, expressIDs);
      });
      this.batches.set(modelID, (batch = { expressIDs, result }));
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
    this.call("close", modelID).catch((error) => console.error("Error closing model:", error));
  }

  /** Rejects everything that is open and all further requests. */
  fail(error: Error) {
    this.failure = error;
    this.pending.forEach(({ reject }) => reject(error));
    this.pending.clear();
  }

  private once<T>(results: Map<number, Promise<T>>, modelID: number, read: () => Promise<T>) {
    let result = results.get(modelID);
    if (!result) {
      result = read();
      results.set(modelID, result);
      result.catch(() => results.delete(modelID));
    }
    return result;
  }

  private call<M extends keyof ParserMethods>(
    method: M,
    ...args: Parameters<ParserMethods[M]>
  ): Promise<Result<M>> {
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.port.postMessage({ id, method, args }, []);
    });
  }
}
