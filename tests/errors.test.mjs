import test from "node:test";
import assert from "node:assert/strict";
import { fetchJson } from "../data.mjs";
import { onRequestGet as getPath } from "../functions/api/path.js";
import { onRequestGet as getRoutes } from "../functions/api/routes.js";
import { onRequestGet as getVars } from "../functions/api/vars.js";

const request = (query) => ({ request: new Request(`https://app.test/api?${query}`) });

test("fetchJson explains timeouts, network failures and unusable bodies", async () => {
  const failing = (error) => async () => { throw error; };
  await assert.rejects(fetchJson("/x", { fetchImpl: failing(new DOMException("slow", "TimeoutError")) }), /quá lâu/);
  await assert.rejects(fetchJson("/x", { fetchImpl: failing(new TypeError("Failed to fetch")) }), /Không kết nối được/);
  await assert.rejects(fetchJson("/x", { fetchImpl: async () => new Response("null") }), /không hợp lệ/);
});

test("path, vars and routes functions call the matching EBMS endpoints", async (t) => {
  const mocked = t.mock.method(globalThis, "fetch", async () => new Response("[]"));
  await getPath(request("routeId=42&varId=84"));
  await getVars(request("routeId=42"));
  await getRoutes();
  assert.deepEqual(mocked.mock.calls.map((call) => call.arguments[0].replace("https://apicms.ebms.vn", "")),
    ["/businfo/getpathsbyvar/42/84", "/businfo/getvarsbyroute/42", "/businfo/getallroute"]);
});

test("path and vars functions reject bad ids without calling EBMS", async (t) => {
  const mocked = t.mock.method(globalThis, "fetch", async () => new Response("[]"));
  assert.equal((await getPath(request("routeId=42&varId=a"))).status, 400);
  assert.equal((await getVars(request("routeId=../1"))).status, 400);
  assert.equal(mocked.mock.callCount(), 0);
});

test("the proxy turns EBMS failures into uncached 502 responses", async (t) => {
  t.mock.method(console, "error", () => {});
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response("", { status: 403 }));
  const forbidden = await getRoutes();
  assert.match((await forbidden.json()).error, /HTTP 403/);
  upstream.mock.mockImplementation(async () => { throw new TypeError("network"); });
  const offline = await getRoutes();
  for (const response of [forbidden, offline]) {
    assert.equal(response.status, 502);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
});
