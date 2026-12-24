import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { MessageChannel } from "node:worker_threads";
import { IfcAPI, IFCWALL, IFCWINDOW } from "web-ifc";
import { createParser, plain, serveParser, type ParserRequest, type Port } from "../services/ifc-parser";
import { IfcParser, isModelClosedError, ModelClosedError } from "../services/ifc-parser-client";
import { getAllElementProperties } from "../services/ifc-properties";
import { readGeometry } from "../services/model-geometry";

const api = new IfcAPI();
const channel = new MessageChannel();
// Node's types leave out `onmessage`
const [port1, port2] = [channel.port1, channel.port2] as unknown as [Port, Port];
const file = readFileSync(new URL("fixtures/sample.ifc", import.meta.url));
const url = `data:application/octet-stream;base64,${file.toString("base64")}`;
let parser: IfcParser;
let requests: string[] = [];

before(async () => {
  Object.assign(globalThis, { window: { location: { href: "http://localhost/" } } });
  const methods = createParser(api);
  await methods.init();
  serveParser(port2, methods);
  const answer = port2.onmessage!;
  port2.onmessage = (event) => {
    requests.push(event.data.method);
    return answer(event);
  };
  parser = new IfcParser(port1);
});
after(() => channel.port1.close());

const open = async () => {
  const model = await parser.open(url);
  requests = [];
  return model;
};
const idsOf = (modelID: number, type: number) => Array.from(api.GetLineIDsWithType(modelID, type));

test("a model comes back with its file and the names of its classes", async () => {
  const { modelID, file: returned, types } = await open();
  assert.deepEqual(Buffer.from(returned), file);
  const [code] = types.find(([, name]) => name.toUpperCase() === "IFCWINDOW")!;
  assert.equal(code, IFCWINDOW);
  assert.equal(parser.typeName(IFCWINDOW)?.toUpperCase(), "IFCWINDOW");
  parser.close(modelID);
});

test("the geometry arrives as it was read", async () => {
  const { modelID } = await open();
  const identity = Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 1 : 0));
  const received = await parser.geometry(modelID, identity);
  const { geometry, buffers } = readGeometry(api, modelID);
  assert.deepEqual(received, geometry);
  assert.ok(received.expressIDs.length > 0);
  assert.ok(buffers.length < geometry.shapes.length + 5, "shapes share buffers");
  parser.close(modelID);
});

test("properties keep their numbers between threads", async () => {
  const { modelID } = await open();
  const seen: number[] = [];
  const compare = (expected: any, actual: any, path: string) => {
    if (typeof expected !== "object" || expected === null) {
      assert.equal(actual, expected, path);
      return;
    }
    if ("internalValue" in expected) {
      seen.push(expected.value);
      assert.equal(actual.value, expected.value, path);
      return;
    }
    for (const key of Object.keys(expected)) compare(expected[key], actual[key], `${path}.${key}`);
  };
  for (const id of [...idsOf(modelID, IFCWINDOW), ...idsOf(modelID, IFCWALL)]) {
    compare(await getAllElementProperties(api, modelID, id), await parser.properties(modelID, id), `#${id}`);
  }
  const line = api.GetLine(modelID, idsOf(modelID, IFCWINDOW)[0], false);
  assert.equal(line.OverallHeight.value, 1.5);
  assert.notEqual(structuredClone(line.OverallHeight).value, 1.5, "which is why results are made plain");
  assert.equal(structuredClone(plain(line)).OverallHeight.value, 1.5);
  assert.ok(seen.length > 0);
  parser.close(modelID);
});

test("elements asked for together are read with one request, and one failure stays its own", async () => {
  const { modelID } = await open();
  const windows = idsOf(modelID, IFCWINDOW);
  const results = await Promise.allSettled([...windows, 99999999].map((id) => parser.properties(modelID, id)));
  assert.deepEqual(requests, ["properties"]);
  assert.deepEqual(results.map(({ status }) => status), [...windows.map(() => "fulfilled"), "rejected"]);
  parser.close(modelID);
});

test("elements by class, and the types with their instances", async () => {
  const { modelID } = await open();
  const windows = idsOf(modelID, IFCWINDOW);
  const elements = await parser.elementsOfClasses(modelID, ["IFCWINDOW"]);
  assert.deepEqual(elements.map(({ expressID }) => expressID).sort(), windows.sort());

  const index = await parser.classIndex(modelID);
  assert.equal(await parser.classIndex(modelID), index, "read once");
  const { totalCount, typeGroups } = [...index].find(([name]) => name.toUpperCase() === "IFCWINDOW")![1];
  assert.equal(totalCount, windows.length);
  const [group] = typeGroups.values();
  assert.equal(group.typeName, "Window type 0");
  assert.deepEqual([...group.instances].sort(), windows);
  parser.close(modelID);
});

test("the spatial tree has the storeys with their elements", async () => {
  const { modelID } = await open();
  const count: Record<string, number> = {};
  const visit = (node: { type: string; children: any[] }) => {
    count[node.type.toUpperCase()] = (count[node.type.toUpperCase()] ?? 0) + 1;
    node.children.forEach(visit);
  };
  visit((await parser.spatialTree(modelID))!);
  assert.deepEqual(count, {
    IFCPROJECT: 1, IFCSITE: 1, IFCBUILDING: 1, IFCBUILDINGSTOREY: 2, IFCWALL: 4, IFCWINDOW: 4, IFCPIPESEGMENT: 4,
  });
  parser.close(modelID);
});

test("element names are fetched in a batch, cached per model, and dropped on close", async () => {
  const { modelID } = await open();
  const windows = idsOf(modelID, IFCWINDOW);
  assert.equal(parser.cachedElementName(modelID, windows[0]), undefined);

  // #458 is an IFCRELDEFINESBYTYPE whose Name is $ (unset)
  const first = await parser.elementNames(modelID, [...windows, 458, 99999999]);
  assert.deepEqual(requests, ["elementNames"]);
  assert.deepEqual(
    windows.map((id) => first.get(id)).sort(),
    ["Window 2", "Window 3", "Window 8", "Window 9"],
  );
  assert.equal(first.get(458), null);
  assert.equal(first.get(99999999), null);
  assert.equal(parser.cachedElementName(modelID, windows[0]), first.get(windows[0]));
  assert.equal(parser.cachedElementName(modelID, 458), null);

  // Second request for the same IDs hits the cache without messaging the worker
  requests = [];
  const second = await parser.elementNames(modelID, windows);
  assert.deepEqual(requests, []);
  assert.deepEqual(
    windows.map((id) => second.get(id)).sort(),
    ["Window 2", "Window 3", "Window 8", "Window 9"],
  );

  // Closing drops the cache and rejects later reads
  parser.close(modelID);
  assert.equal(parser.cachedElementName(modelID, windows[0]), undefined);
  await assert.rejects(parser.elementNames(modelID, windows));
});

test("late elementNames responses arriving after close are ignored", async () => {
  const replies: Array<() => void> = [];
  const delayedPort: Port = {
    onmessage: null,
    postMessage(message: any) {
      if (message.method === "elementNames") {
        replies.push(() =>
          delayedPort.onmessage?.({
            data: { id: message.id, result: ["Column A1"] },
          } as MessageEvent),
        );
      } else if (message.method === "close") {
        delayedPort.onmessage?.({
          data: { id: message.id, result: undefined },
        } as MessageEvent);
      }
    },
  };
  const delayedParser = new IfcParser(delayedPort);
  const pending = delayedParser.elementNames(7, [1234]);
  delayedParser.close(7);
  replies.forEach((deliver) => deliver());
  await assert.rejects(pending, /was closed/);
  assert.equal(delayedParser.cachedElementName(7, 1234), undefined);
});

test("a closed model can be closed again, and has nothing more to read", async () => {
  const { modelID } = await open();
  parser.close(modelID);
  parser.close(modelID);
  await assert.rejects(parser.properties(modelID, 1));
  assert.equal(api.IsModelOpen(modelID), false);
});

test("a file that cannot be fetched is an error, and later files still open", async () => {
  await assert.rejects(parser.open("data:broken"));
  const { modelID } = await open();
  parser.close(modelID);
});

test("when the worker stops, open and further requests are rejected", async () => {
  const silent: Port = { postMessage: () => {}, onmessage: null };
  const stopped = new IfcParser(silent);
  const open = stopped.objects(0);
  stopped.fail(new Error("stopped"));
  await assert.rejects(open, /stopped/);
  await assert.rejects(stopped.objects(0), /stopped/);
});

test("closing a model rejects in-flight requests, ignores late replies, and does not affect a reopened model with the same id", async () => {
  const sent: ParserRequest[] = [];
  const port: Port = {
    postMessage(message) {
      sent.push(message as ParserRequest);
    },
    onmessage: null,
  };
  const reply = (id: number, result: unknown) => {
    port.onmessage?.({ data: { id, result } } as MessageEvent);
  };
  const lastOf = (method: ParserRequest["method"]) => {
    const req = [...sent].reverse().find((r) => r.method === method);
    assert.ok(req, `expected request ${method}`);
    return req;
  };

  const client = new IfcParser(port);

  // Open first model with modelID 0.
  const open1 = client.open("http://localhost/first.ifc");
  reply(lastOf("open").id, { modelID: 0, file: new ArrayBuffer(0), types: [], coordination: [] });
  assert.equal((await open1).modelID, 0);

  // Start in-flight calls on model 0 and flush the properties batch so it is in flight too.
  const staleObjects = client.objects(0);
  const staleObjectsReq = lastOf("objects");
  const staleMaterials = client.materials(0);
  const staleIndexReq = lastOf("materialIndex");
  const staleProps = client.properties(0, 11);
  await Promise.resolve();
  const stalePropsReq = lastOf("properties");

  // Also queue a properties call that has not flushed before close().
  const queuedProps = client.properties(0, 12);

  // Close model 0 while all four calls are still pending.
  client.close(0);
  const closeReq = lastOf("close");

  await Promise.all(
    [staleObjects, staleMaterials, staleProps, queuedProps].map((pending) =>
      assert.rejects(pending, (err: unknown) => {
        assert.ok(err instanceof ModelClosedError);
        assert.ok(isModelClosedError(err));
        assert.equal(err.modelID, 0);
        return true;
      }),
    ),
  );
  reply(closeReq.id, undefined);
  // The queued batch never sent a properties request to the worker.
  assert.equal(sent.filter((r) => r.method === "properties").length, 1);

  // Reopen a second model that reuses modelID 0.
  const open2 = client.open("http://localhost/second.ifc");
  reply(lastOf("open").id, { modelID: 0, file: new ArrayBuffer(0), types: [], coordination: [] });
  assert.equal((await open2).modelID, 0);

  const freshObjects = client.objects(0);
  const freshObjectsReq = lastOf("objects");
  const freshMaterials = client.materials(0);
  const freshIndexReq = lastOf("materialIndex");
  const freshProps = client.properties(0, 11);
  await Promise.resolve();
  const freshPropsReq = lastOf("properties");

  // Late replies for the closed model arrive before the new model's replies and must be ignored.
  reply(staleObjectsReq.id, [{ expressID: 999, type: "STALE" }]);
  reply(staleIndexReq.id, {
    materials: [{ expressID: 999, name: "Stale", occurrences: Uint32Array.from([999]) }],
    types: new Map(),
  });
  reply(stalePropsReq.id, [{ modelID: 0, expressID: 11, ifcType: "STALE", attributes: {}, propertySets: {} }]);

  // Deliver the new model's replies.
  reply(freshObjectsReq.id, [{ expressID: 42, type: "IFCWALL" }]);
  reply(freshIndexReq.id, {
    materials: [{ expressID: 30, name: "Fresh", occurrences: Uint32Array.from([42]) }],
    types: new Map(),
  });
  reply(freshPropsReq.id, [{ modelID: 0, expressID: 11, ifcType: "IFCWALL", attributes: {}, propertySets: {} }]);

  assert.deepEqual(await freshObjects, [{ expressID: 42, type: "IFCWALL" }]);
  assert.equal((await freshMaterials)[0].name, "Fresh");
  assert.equal((await freshProps).ifcType, "IFCWALL");
});
