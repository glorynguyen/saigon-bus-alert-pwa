import test from "node:test";
import assert from "node:assert/strict";
import { estimateBusPosition, flattenArrivals } from "../data.mjs";

const path = [[10, 106], [10.01, 106], [10.02, 106]];
const stop = { lat: 10.015, lng: 106.0001 };

test("places the bus behind the stop along the path", () => {
  const [lat, lng] = estimateBusPosition(path, stop, 1105.4);
  assert.ok(Math.abs(lat - 10.005) < 1e-6 && Math.abs(lng - 106) < 1e-9);
});

test("returns null when the position cannot be trusted", () => {
  assert.equal(estimateBusPosition(path, stop, 5000), null);
  assert.equal(estimateBusPosition(path, { lat: 10.015, lng: 106.01 }, 100), null);
  assert.equal(estimateBusPosition([], stop, 100), null);
});

test("keeps route, direction and distance from a real EBMS response", () => {
  const payload = [{ r: 42, v: 84, rNo: "20", arrs: [{ d: 552.5, t: 80, v: "51B27888" }] }];
  const [arrival] = flattenArrivals(payload, "20");
  assert.deepEqual([arrival.routeId, arrival.varId, arrival.distance], [42, 84, 552.5]);
});
