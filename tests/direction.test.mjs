import test from "node:test";
import assert from "node:assert/strict";
import { onRequestGet } from "../functions/api/route-stops.js";

test("requests the stops of one direction", async (t) => {
  let url;
  t.mock.method(globalThis, "fetch", async (input) => { url = input; return new Response("[]"); });
  await onRequestGet({ request: new Request("https://x.test/api/route-stops?routeId=42&varId=83") });
  assert.equal(url, "https://apicms.ebms.vn/businfo/getstopsbyvar/42/83");
});

test("rejects a missing direction", async () => {
  const response = await onRequestGet({ request: new Request("https://x.test/api/route-stops?routeId=42") });
  assert.equal(response.status, 400);
});
