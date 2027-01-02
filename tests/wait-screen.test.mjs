import test from "node:test";
import assert from "node:assert/strict";
import { startApp } from "./helpers/app-harness.mjs";

async function waiting(options) {
  const app = await startApp(options);
  await app.fire(app.stops()[0]);
  await app.fire(app.element("monitor-button"));
  return app;
}

test("starting to monitor opens the waiting screen with the map", async () => {
  const app = await waiting();
  assert.equal(app.element("wait-screen").hidden, false);
  assert.equal(app.element("wait-time").textContent, "2 phút");
  assert.match(app.element("wait-stop").textContent, /Chùa Pháp Võ/);
  assert.ok(app.element("wait-map").children.includes(app.element("route-map")));
});

test("the countdown moves between polls", async (t) => {
  let now = 1_000_000;
  t.mock.method(Date, "now", () => now);
  const ticks = {};
  const app = await startApp();
  globalThis.setInterval = (callback, ms) => { ticks[ms] = callback; return 1; };
  await app.fire(app.stops()[0]);
  await app.fire(app.element("monitor-button"));
  now += 30_000;
  ticks[1000]();
  assert.equal(app.element("wait-time").textContent, "Sắp đến");
  assert.match(app.element("wait-detail").textContent, /30 giây trước/);
});

test("boarding stops monitoring and closes the screen", async () => {
  const app = await waiting();
  await app.fire(app.element("wait-boarded"));
  assert.equal(app.element("wait-screen").hidden, true);
  assert.equal(app.element("monitor-button").textContent, "Bắt đầu theo dõi");
  assert.ok(app.element("map-home").children.includes(app.element("route-map")));
});

test("minimising keeps monitoring and the screen can be reopened", async () => {
  const app = await waiting();
  await app.fire(app.element("wait-minimize"));
  assert.equal(app.element("wait-screen").hidden, true);
  assert.equal(app.element("monitor-button").textContent, "Dừng theo dõi");
  await app.fire(app.element("wait-open"));
  assert.equal(app.element("wait-screen").hidden, false);
});

test("the waiting screen shows ETA errors", async () => {
  const app = await waiting({ api: { "/api/eta": () => new Response("", { status: 502 }) } });
  assert.equal(app.element("wait-time").textContent, "—");
  assert.match(app.element("wait-status").textContent, /HTTP 502/);
});
