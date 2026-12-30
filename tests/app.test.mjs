import test from "node:test";
import assert from "node:assert/strict";
import { flattenArrivals, flattenStops, includesRoute, normalizeFavoriteStops, normalizeRoute, normalizeRoutePath, orderStopsByIds, toggleFavoriteStop } from "../data.mjs";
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

test("route stop ordering follows the itinerary instead of alphabetical names", () => {
  const ordered = orderStopsByIds([2, 1], [
    { id: "1", name: "A Bến" },
    { id: "2", name: "Z Trạm" },
  ]);
  assert.deepEqual(ordered.map((stop) => stop.id), ["2", "1"]);
});

test("route geometry is paired and invalid coordinates are rejected", () => {
  assert.deepEqual(normalizeRoutePath({ lat: [10.7, "10.8"], lng: [106.6, "106.7"] }), [
    [10.7, 106.6],
    [10.8, 106.7],
  ]);
  assert.deepEqual(normalizeRoutePath({ lat: [10.7], lng: [] }), []);
  assert.deepEqual(normalizeRoutePath({ lat: [Number.NaN, 10.8], lng: [106.6, 106.7] }), []);
});

test("stop response shapes are flattened and deduplicated by stop id", () => {
  const stops = flattenStops({
    iBus_Stops: [{ StopId: 7, Name: "Trạm A", Routes: "20, 88", Street: "Đường A", Lat: 10.7, Lng: 106.7 }],
    another: [{ stopId: 7, name: "Trạm A mới" }, { StopId: 9, Name: "Trạm B" }],
  });
  assert.deepEqual(stops.map(({ id }) => id), ["7", "9"]);
  assert.equal(stops[0].address, "Đường A");
  assert.equal(stops[0].lat, 10.7);
  assert.equal(stops[0].lng, 106.7);
});

test("arrival response is filtered by route and sorted by seconds remaining", () => {
  const result = flattenArrivals([
    { rNo: "20", vN: "Bến xe", arrs: [{ v: "50A1", t: 240, d: 800 }, { v: "50A2", t: 80 }] },
    { rNo: "120", arrs: [{ v: "50A3", t: 30 }] },
  ], "20");
  assert.deepEqual(result.map(({ vehicle }) => vehicle), ["50A2", "50A1"]);
  assert.equal(result[0].seconds, 80);
});

test("favorite stops are normalized, deduplicated and retain quick-select details", () => {
  const favorites = normalizeFavoriteStops([
    { id: 7, name: " Trạm A ", routeNumber: 20, address: "Đường A", lat: null, lng: null },
    { id: "7", name: "Trạm trùng" },
    { id: null, name: "Không hợp lệ" },
  ]);
  assert.deepEqual(favorites, [{ id:"7", name:"Trạm A", address:"Đường A", routeNumber:"20", routes:"", lat:null, lng:null }]);
});
test("toggling a favorite adds it once and removes it by stable stop id", () => {
  const stop = { id:42, name:"Bến xe", routeNumber:"20", lat:10.7, lng:106.7 };
  const added = toggleFavoriteStop([], stop);
  assert.equal(added.length, 1); assert.equal(added[0].id, "42");
  assert.deepEqual(toggleFavoriteStop(added, {...stop, id:"42"}), []);
});
