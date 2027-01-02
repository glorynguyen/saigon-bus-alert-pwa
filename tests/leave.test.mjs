import test from "node:test";
import assert from "node:assert/strict";
import { settle, startApp } from "./helpers/app-harness.mjs";

test("picks the first bus that can still be reached on foot", async () => {
  await startApp();
  const { leavePlan } = await import("../leave.mjs?plan");
  const plan = leavePlan([80, 700], 400);
  assert.equal(plan.walk, 390);
  assert.deepEqual([plan.index, plan.spare], [1, 310]);
  assert.equal(leavePlan([80], 400).index, -1);
});

test("counts down to leaving and notifies once", async (t) => {
  let now = 1_000_000;
  t.mock.method(Date, "now", () => now);
  const app = await startApp({ api: { "/api/eta": () => [{ rNo: "20", arrs: [{ t: 700, v: "51B" }] }] } });
  globalThis.navigator.geolocation = {
    watchPosition: (onPosition) => { onPosition({ coords: { latitude: 10.0114, longitude: 106, accuracy: 10 } }); return 1; },
    clearWatch() {},
  };
  let tick;
  globalThis.setInterval = (callback, ms) => { if (ms === 5_000) tick = callback; return 1; };
  await import("../leave.mjs?flow");
  await app.fire(app.stops()[0]);
  await app.fire(app.element("monitor-button"));
  await app.fire(app.element("leave-toggle"));
  const info = () => app.element("leave-info").textContent;
  const leaving = () => app.notifications.filter((item) => item.tag === "leave-now").length;
  assert.match(info(), /5 phút nữa hãy đi/);
  assert.equal(leaving(), 0);
  now += 25_000;
  globalThis.fetch = async () => Response.json([{ rNo: "20", arrs: [{ t: 450, v: "51B" }] }]);
  now += 10_000;
  await tick();
  await tick();
  await settle();
  assert.match(info(), /ĐI NGAY/);
  assert.equal(leaving(), 1);
});
