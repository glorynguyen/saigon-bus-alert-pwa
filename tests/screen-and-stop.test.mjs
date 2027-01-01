import test from "node:test";
import assert from "node:assert/strict";
import { settle, startApp } from "./helpers/app-harness.mjs";

async function monitorWithWakeLock() {
  const app = await startApp();
  const locks = [];
  globalThis.navigator.wakeLock = {
    request: async () => {
      const lock = { released: false, addEventListener() {}, release: async () => { lock.released = true; } };
      locks.push(lock);
      return lock;
    },
  };
  await app.fire(app.stops()[0]);
  await app.fire(app.element("monitor-button"));
  return { app, locks };
}

test("keeps the screen on only while monitoring", async () => {
  const { app, locks } = await monitorWithWakeLock();
  assert.equal(locks.length, 1);
  assert.equal(locks[0].released, false);
  await app.fire(app.element("monitor-button"));
  await settle();
  assert.equal(locks[0].released, true);
});

test("restores the chosen stop after a reload", async () => {
  const first = await startApp();
  await first.fire(first.stops()[1]);
  const second = await startApp({ storage: first.storage });
  assert.match(second.element("selected-stop").textContent, /Agribank/);
  assert.equal(second.element("monitor-button").disabled, false);
  assert.equal(second.stops()[1].attributes["aria-pressed"], "true");
});

test("does not restore a stop after switching direction", async () => {
  const first = await startApp();
  await first.fire(first.stops()[0]);
  await first.fire(first.element("direction-button"));
  const second = await startApp({ storage: first.storage });
  assert.equal(second.element("monitor-button").disabled, true);
});
