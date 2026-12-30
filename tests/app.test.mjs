import test from "node:test";
import assert from "node:assert/strict";
import { flattenArrivals, flattenStops, includesRoute, normalizeRoute } from "../data.mjs";
import { isNewerVersion } from "../version.mjs";

test("release version comparison detects newer SemVer without treating downgrades as updates", () => {
  assert.equal(isNewerVersion("1.1.0", "1.2.0"), true);
  assert.equal(isNewerVersion("1.1.0", "1.1.0"), false);
  assert.equal(isNewerVersion("1.1.0", "1.0.9"), false);
  assert.equal(isNewerVersion("1.1.0", "latest"), false);
});

test("route matching normalizes whitespace and leading zeroes but avoids partial matches", () => {
  assert.equal(normalizeRoute(" 020 "), "20");
  assert.equal(includesRoute("01, 20, 139", "20"), true);
  assert.equal(includesRoute("120, 201", "20"), false);
});

test("stop response shapes are flattened and deduplicated by stop id", () => {
  const stops = flattenStops({
    iBus_Stops: [{ StopId: 7, Name: "Trạm A", Routes: "20, 88", Street: "Đường A" }],
    another: [{ stopId: 7, name: "Trạm A mới" }, { StopId: 9, Name: "Trạm B" }],
  });
  assert.deepEqual(stops.map(({ id }) => id), ["7", "9"]);
  assert.equal(stops[0].address, "Đường A");
});

test("arrival response is filtered by route and sorted by seconds remaining", () => {
  const result = flattenArrivals([
    { rNo: "20", vN: "Bến xe", arrs: [{ v: "50A1", t: 240, d: 800 }, { v: "50A2", t: 80 }] },
    { rNo: "120", arrs: [{ v: "50A3", t: 30 }] },
  ], "20");
  assert.deepEqual(result.map(({ vehicle }) => vehicle), ["50A2", "50A1"]);
  assert.equal(result[0].seconds, 80);
});
