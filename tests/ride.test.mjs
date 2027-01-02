import test from "node:test";
import assert from "node:assert/strict";
import { startApp } from "./helpers/app-harness.mjs";

// Năm trạm trên một đường thẳng, cách nhau khoảng 332 m.
const line = [1142, 2, 3, 4, 5].map((id, i) => ({ StopId: id, Name: `Trạm ${i}`, Routes: "20", Lat: 10 + i * 0.003, Lng: 106 }));
let run = 0;

async function board(storage) {
  const app = await startApp({ storage, api: { "/api/route-stops": () => line } });
  const gps = { cleared: 0 };
  globalThis.navigator.geolocation = {
    watchPosition: (onPosition, onError) => { Object.assign(gps, { onError, move: (lat, accuracy = 10) => onPosition({ coords: { latitude: lat, longitude: 106, accuracy } }) }); return 7; },
    clearWatch: () => { gps.cleared += 1; },
  };
  const { rideProgress } = await import(`../ride.mjs?run=${++run}`);
  await app.fire(app.stops()[0]);
  await app.fire(app.element("monitor-button"));
  await app.fire(app.element("wait-boarded"));
  const text = (id) => app.element(id).textContent;
  const alerts = () => app.notifications.map((item) => item.title).filter((title) => title.includes("uống"));
  return { app, gps, text, alerts, rideProgress };
}

test("progress counts the stops left and rejects positions off the route", async () => {
  const { rideProgress } = await board();
  const stops = line.map((item) => ({ lat: item.Lat, lng: item.Lng }));
  const middle = rideProgress(stops, { lat: 10.006, lng: 106 });
  assert.equal(middle.stopsLeft, 2);
  assert.ok(Math.abs(middle.metersLeft - 663) < 3);
  assert.equal(rideProgress(stops, { lat: 10.006, lng: 106.01 }), null);
});

test("warns two stops before and again when arriving", async () => {
  const { app, gps, text, alerts } = await board();
  await app.fire(app.element("ride-stops").children.at(-1));
  gps.move(10.001);
  assert.deepEqual(alerts(), []);
  gps.move(10.0062);
  gps.move(10.0065);
  await app.fire(app.element("ride-title"), "none");
  assert.deepEqual(alerts(), ["Chuẩn bị xuống"]);
  gps.move(10.011);
  await app.fire(app.element("ride-title"), "none");
  assert.deepEqual(alerts(), ["Chuẩn bị xuống", "Xuống xe ngay"]);
  assert.match(text("ride-title"), /Xuống xe: Trạm 4/);
});

test("remembers the destination for the same boarding stop", async () => {
  const first = await board();
  await first.app.fire(first.app.element("ride-stops").children.at(-1));
  const second = await board(first.app.storage);
  assert.match(second.text("ride-title"), /Xuống tại: Trạm 4/);
});

test("says when GPS cannot be used and stops tracking on finish", async () => {
  const { app, gps, text, alerts } = await board();
  await app.fire(app.element("ride-stops").children.at(-1));
  gps.move(10.012, 500);
  assert.match(text("ride-detail"), /GPS yếu/);
  gps.onError({ code: 1 });
  assert.match(text("ride-detail"), /chưa cho phép/);
  assert.deepEqual(alerts(), []);
  await app.fire(app.element("ride-end"));
  assert.equal(app.element("ride-screen").hidden, true);
  assert.equal(gps.cleared, 1);
});
