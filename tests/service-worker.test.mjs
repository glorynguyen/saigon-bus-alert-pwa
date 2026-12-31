import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import vm from "node:vm";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

function loadWorker(cacheKeys = []) {
  const listeners = {}, deleted = [];
  const context = {
    URL,
    self: { location: { origin: "https://app.test" }, addEventListener: (type, listener) => { listeners[type] = listener; }, skipWaiting() {}, clients: { claim() {} } },
    caches: { keys: async () => cacheKeys, delete: async (key) => deleted.push(key), open: async () => ({ put() {} }), match: async () => "cached" },
    fetch: async () => { throw new Error("offline"); },
  };
  vm.runInNewContext(`${read("sw.js")}\nthis.shell = SHELL_FILES; this.cacheName = CACHE_NAME;`, context);
  const respond = (url) => {
    let response;
    listeners.fetch({ request: { method: "GET", url }, respondWith: (value) => { response = value; } });
    return response;
  };
  return { context, listeners, deleted, respond };
}

test("every cached shell file exists", () => {
  for (const file of loadWorker().context.shell) assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), file);
});

test("every module imported by the app is cached", () => {
  const { shell } = loadWorker().context;
  for (const [, file] of read("app.mjs").matchAll(/from "(\.\/[^"]+)"/g)) assert.ok(shell.includes(file), file);
});

test("API responses are never served from the cache", async () => {
  const { respond } = loadWorker();
  await assert.rejects(respond("https://app.test/api/eta?stopId=1"), /offline/);
  assert.equal(await respond("https://app.test/app.mjs"), "cached");
});

test("activation removes old caches only", async () => {
  const current = loadWorker().context.cacheName;
  const { listeners, deleted } = loadWorker(["saigon-bus-alert-v1", current]);
  let done;
  listeners.activate({ waitUntil: (promise) => { done = promise; } });
  await done;
  assert.deepEqual(deleted, ["saigon-bus-alert-v1"]);
});

test("version.json matches the version in index.html", () => {
  const { version } = JSON.parse(read("version.json"));
  assert.ok(read("index.html").includes(`name="app-version" content="${version}"`));
});
