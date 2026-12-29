import assert from "node:assert/strict";
import { test } from "node:test";
import type { ParserRequest, Port } from "../services/ifc-parser";
import { IfcParser } from "../services/ifc-parser-client";

test("synchronous postMessage failures reject with the original error and leave no pending requests", async () => {
  const error = new DOMException("Cannot clone request", "DataCloneError");
  const client = new IfcParser({
    onmessage: null,
    postMessage() {
      throw error;
    },
  });

  for (let i = 0; i < 3; i++) {
    await assert.rejects(client.objects(0), (reason: unknown) => reason === error);
    assert.equal(client["pending"].size, 0);
  }
});

test("a failed send preserves an in-flight request for the same model and allows retries", async () => {
  const sent: number[] = [];
  const port: Port = {
    onmessage: null,
    postMessage(message) {
      sent.push((message as ParserRequest).id);
      if (sent.length === 2) throw new Error("Send failed");
    },
  };
  const client = new IfcParser(port);
  const first = client.objects(0);
  await assert.rejects(client.objects(0), /Send failed/);
  assert.deepEqual([...client["pending"].keys()], [sent[0]]);

  const retry = client.objects(0);
  const objects = [{ expressID: 42, type: "IFCWALL" }];
  port.onmessage?.(new MessageEvent("message", { data: { id: sent[2], result: [] } }));
  port.onmessage?.(new MessageEvent("message", { data: { id: sent[0], result: objects } }));
  assert.deepEqual(await retry, []);
  assert.deepEqual(await first, objects);
  assert.equal(client["pending"].size, 0);
});
