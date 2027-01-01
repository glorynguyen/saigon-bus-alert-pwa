import test from "node:test";
import assert from "node:assert/strict";
import { startApp } from "./helpers/app-harness.mjs";

test("one tap restores direction, stop and reminder, then starts monitoring", async () => {
  const first = await startApp();
  await first.fire(first.stops()[1]);
  first.element("reminder-minutes").value = "10";
  await first.fire(first.element("trip-work-save"));
  await first.fire(first.element("direction-button"));
  first.element("reminder-minutes").value = "2";

  await first.fire(first.element("trip-work"));

  assert.ok(first.calls.includes("/api/eta?stopId=1144"));
  assert.equal(first.element("reminder-minutes").value, "10");
  assert.equal(first.element("monitor-button").textContent, "Dừng theo dõi");
  assert.equal(JSON.parse(first.storage["saigon-bus-alert-route"]).varId, 84);
});

test("saved trips survive a reload and empty ones stay disabled", async () => {
  const first = await startApp();
  await first.fire(first.stops()[0]);
  await first.fire(first.element("trip-home-save"));
  const second = await startApp({ storage: first.storage });
  assert.match(second.element("trip-home").textContent, /Tuyến 20 · Chùa Pháp Võ/);
  assert.equal(second.element("trip-home").disabled, false);
  assert.equal(second.element("trip-work").disabled, true);
});

test("saving without a chosen stop explains what to do", async () => {
  const app = await startApp();
  await app.fire(app.element("trip-work-save"));
  assert.match(app.element("trip-status").textContent, /chọn một trạm/);
  assert.equal(app.storage["saigon-bus-alert-trips"], undefined);
});
