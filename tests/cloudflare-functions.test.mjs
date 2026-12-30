import test from "node:test";
import assert from "node:assert/strict";
import { onRequestGet as getStops } from "../functions/api/stops.js";
import { onRequestGet as getEta } from "../functions/api/eta.js";
import { onRequestGet as getRoute20Path } from "../functions/api/route20-path.js";

test("stops function fetches the fixed EBMS bounds through Cloudflare", async (t) => {
  const mockedFetch = t.mock.method(globalThis, "fetch", async () =>
    new Response("[]", { status: 200 }),
  );

  const response = await getStops();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "public, max-age=3600");
  assert.equal(mockedFetch.mock.calls[0].arguments[0],
    "https://apicms.ebms.vn/businfo/getstopsinbounds/106/10.3/107.65/11.6");
  assert.equal(mockedFetch.mock.calls[0].arguments[1].headers.Origin,
    "https://buyttphcm.com.vn");
});

test("ETA function rejects invalid stop IDs without contacting EBMS", async (t) => {
  const mockedFetch = t.mock.method(globalThis, "fetch", async () =>
    new Response("[]", { status: 200 }),
  );

  const response = await getEta({ request: new Request("https://app.test/api/eta?stopId=1%2F2") });

  assert.equal(response.status, 400);
  assert.equal(mockedFetch.mock.callCount(), 0);
});

test("ETA function requests the selected stop from EBMS", async (t) => {
  const mockedFetch = t.mock.method(globalThis, "fetch", async () =>
    new Response("[]", { status: 200 }),
  );

  const response = await getEta({ request: new Request("https://app.test/api/eta?stopId=26") });

  assert.equal(response.status, 200);
  assert.equal(mockedFetch.mock.calls[0].arguments[0],
    "https://apicms.ebms.vn/prediction/predictbystopid/26");
});

test("route map function requests the Nhà Bè to Bến Thành route geometry", async (t) => {
  const mockedFetch = t.mock.method(globalThis, "fetch", async () =>
    new Response(JSON.stringify({ lat: [10.7, 10.8], lng: [106.7, 106.8] }), { status: 200 }),
  );

  const response = await getRoute20Path();

  assert.equal(response.status, 200);
  assert.equal(mockedFetch.mock.calls[0].arguments[0],
    "https://apicms.ebms.vn/businfo/getpathsbyvar/42/84");
});
