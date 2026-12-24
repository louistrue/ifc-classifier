import assert from "node:assert/strict";
import { test } from "node:test";
import { createUniclassStore } from "../lib/uniclass-store";

const items = [{ code: "Ss_15", name: "Earthworks", color: "#ca7b1b", elements: [] }];

/** A store whose downloads finish when the test says so. */
function deferredStore() {
  const urls: string[] = [];
  const answers: ((response: Response) => void)[] = [];
  const store = createUniclassStore((url) => {
    urls.push(url);
    return new Promise((resolve) => answers.push(resolve));
  });
  return { store, urls, answer: (response: Response) => answers.shift()!(response) };
}

test("a table is downloaded once and every subscriber sees it load", async () => {
  const { store, urls, answer } = deferredStore();
  const first = store.load("Ss");

  // A panel opened while the download runs
  const seen: unknown[] = [];
  const unsubscribe = store.subscribe(() => seen.push(store.getState()));
  assert.equal(store.getState().loading.Ss, true);
  const second = store.load("Ss");

  answer(Response.json(items));
  assert.deepEqual(await first, items);
  assert.deepEqual(await second, items);
  assert.deepEqual(await store.load("Ss"), items);
  assert.deepEqual(urls, ["/data/uniclass_ss.json"]);
  assert.equal(seen.at(-1), store.getState());
  assert.deepEqual(store.getState().tables.Ss, items);
  assert.equal(store.getState().loading.Ss, false);

  unsubscribe();
  const count = seen.length;
  store.dismissError("Ss");
  assert.equal(seen.length, count);
});

test("a failed or empty download is kept as an error until it is retried or dismissed", async () => {
  const { store, answer } = deferredStore();

  let load = store.load("Ss");
  answer(new Response(null, { status: 503 }));
  assert.equal(await load, null);
  assert.match(store.getState().errors.Ss!, /HTTP 503/);
  assert.equal(store.getState().loading.Ss, false);

  load = store.load("Ss");
  assert.equal(store.getState().errors.Ss, undefined);
  answer(Response.json([]));
  assert.equal(await load, null);
  assert.match(store.getState().errors.Ss!, /Empty or invalid/);
  store.dismissError("Ss");
  assert.equal(store.getState().errors.Ss, undefined);

  load = store.load("Ss");
  answer(Response.json(items));
  assert.deepEqual(await load, items);
});

test("a reset drops a running download, unless the table is picked again", async () => {
  const { store, urls, answer } = deferredStore();
  const dropped = store.load("Ss");
  store.reset();
  assert.deepEqual(store.getState().loading, {});

  const pickedAgain = store.load("Ss");
  assert.equal(store.getState().loading.Ss, true);
  answer(Response.json(items));
  assert.equal(await dropped, null);
  assert.deepEqual(await pickedAgain, items);
  assert.equal(urls.length, 1);
  assert.equal(store.getState().loading.Ss, false);

  const failing = store.load("EF");
  store.reset();
  answer(new Response(null, { status: 503 }));
  assert.equal(await failing, null);
  assert.deepEqual(store.getState().errors, {});
});
