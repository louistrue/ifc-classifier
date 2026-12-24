import assert from "node:assert/strict";
import { test } from "node:test";
import { createUniclassLoader } from "../lib/uniclass-loader";

const items = [{ code: "Ss_15", name: "Earthworks", color: "#ca7b1b", elements: [] }];

test("a table is downloaded once, also when it is asked for again while it loads", async () => {
  const urls: string[] = [];
  const loader = createUniclassLoader(async (url) => {
    urls.push(url);
    return Response.json(items);
  });
  assert.deepEqual(loader.loaded(), {});

  const [first, second] = await Promise.all([loader.load("Ss"), loader.load("Ss")]);
  assert.deepEqual(first, items);
  assert.equal(second, first);
  assert.equal(await loader.load("Ss"), first);
  assert.deepEqual(urls, ["/data/uniclass_ss.json"]);
  assert.deepEqual(loader.loaded(), { Ss: items });
});

test("a failed or empty download is reported and can be retried", async () => {
  const responses = [new Response(null, { status: 503 }), Response.json([]), Response.json(items)];
  const loader = createUniclassLoader(async () => responses.shift()!);

  await assert.rejects(loader.load("Ss"), /HTTP 503/);
  await assert.rejects(loader.load("Ss"), /Empty or invalid/);
  assert.deepEqual(loader.loaded(), {});
  assert.deepEqual(await loader.load("Ss"), items);
});
