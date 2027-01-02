import test from "node:test";
import assert from "node:assert/strict";
import { settle, startApp } from "./helpers/app-harness.mjs";

async function monitor(t, seconds) {
  let now = 1_000_000;
  t.mock.method(Date, "now", () => now);
  const app = await startApp({ api: { "/api/eta": () => [{ rNo: "20", arrs: [{ t: seconds, v: "51B" }] }] } });
  let tick;
  globalThis.setInterval = (callback, ms) => { if (ms === 15_000) tick = callback; return 1; };
  await app.fire(app.stops()[0]);
  await app.fire(app.element("monitor-button"));
  const polls = () => app.calls.filter((url) => url.startsWith("/api/eta")).length;
  const advance = async (ms) => { now += ms; tick(); await settle(); };
  return { app, polls, advance };
}

test("keeps polling when the app is in the background", async (t) => {
  const { polls, advance } = await monitor(t, 900);
  globalThis.document.visibilityState = "hidden";
  await advance(45_000);
  assert.equal(polls(), 2);
});

test("polls every 45 seconds while the bus is far away", async (t) => {
  const { polls, advance } = await monitor(t, 900);
  await advance(15_000);
  assert.equal(polls(), 1);
  await advance(30_000);
  assert.equal(polls(), 2);
});

test("polls every 15 seconds when a bus is close to the reminder time", async (t) => {
  const { polls, advance } = await monitor(t, 220);
  await advance(15_000);
  assert.equal(polls(), 2);
});

test("remembers the reminder time", async () => {
  const first = await startApp();
  first.element("reminder-minutes").value = "10";
  await first.fire(first.element("reminder-minutes"), "change");
  const second = await startApp({ storage: first.storage });
  assert.equal(second.element("reminder-minutes").value, "10");
});
