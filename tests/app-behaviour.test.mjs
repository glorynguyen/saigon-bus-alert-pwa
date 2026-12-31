import test from "node:test";
import assert from "node:assert/strict";
import { startApp } from "./helpers/app-harness.mjs";

async function monitorFirstStop(options) {
  const app = await startApp(options);
  await app.fire(app.stops()[0]);
  await app.fire(app.element("monitor-button"));
  return app;
}

test("loads route 20 by default", async () => {
  const app = await startApp();
  assert.equal(app.stops().length, 2);
  assert.ok(app.calls.includes("/api/route-stops?routeId=42&varId=84"));
});

test("monitoring notifies through the service worker and draws the bus", async () => {
  const app = await monitorFirstStop();
  assert.match(app.status(), /^Đang theo dõi/);
  assert.equal(app.notifications.length, 1);
  assert.match(app.notifications[0].body, /51B27888/);
  assert.equal(app.markers.length, 1);
});

test("an ETA failure shows the HTTP status and clears old arrivals", async () => {
  const app = await monitorFirstStop();
  app.responses["/api/eta"] = () => new Response("<html>", { status: 522 });
  await app.fire(app.stops()[0]);
  assert.match(app.status(), /HTTP 522/);
  assert.equal(app.element("arrivals").textContent, "");
});

test("changing stop while monitoring polls the new stop", async () => {
  const app = await monitorFirstStop();
  await app.fire(app.stops()[1]);
  assert.ok(app.calls.includes("/api/eta?stopId=1144"));
  assert.equal(app.element("monitor-button").textContent, "Dừng theo dõi");
});

test("a search that finds no route keeps monitoring", async () => {
  const app = await monitorFirstStop();
  await app.search("999");
  assert.equal(app.element("monitor-button").disabled, false);
  assert.equal(app.element("monitor-button").textContent, "Dừng theo dõi");
});

test("loading another route stops monitoring and clears the chosen stop", async () => {
  const app = await monitorFirstStop();
  await app.search("110");
  assert.equal(app.element("monitor-button").disabled, true);
  assert.equal(app.element("monitor-button").textContent, "Bắt đầu theo dõi");
});

test("switching direction loads other stops, stops monitoring and is remembered", async () => {
  const app = await monitorFirstStop();
  await app.fire(app.element("direction-button"));
  assert.match(app.stops()[0].textContent, /Bến xe Sài Gòn/);
  assert.equal(app.element("monitor-button").disabled, true);
  assert.equal(JSON.parse(app.storage["saigon-bus-alert-route"]).varId, 83);
});

test("a failed direction switch keeps the current stops", async () => {
  const app = await startApp();
  app.responses["/api/route-stops"] = () => new Response("", { status: 502 });
  await app.fire(app.element("direction-button"));
  assert.equal(app.stops().length, 2);
  assert.match(app.element("route20-status").textContent, /HTTP 502/);
});

test("searching another route loads its direction", async () => {
  const app = await startApp();
  await app.search("110");
  assert.equal(app.element("route-name").textContent, "110");
  assert.equal(app.element("direction-label").textContent, "Hiệp Phước → Phước Lộc");
  assert.ok(app.calls.includes("/api/route-stops?routeId=18&varId=1"));
});

test("an unknown route falls back to the stop catalogue", async () => {
  const app = await startApp();
  await app.search("20");
  assert.match(app.element("search-status").textContent, /Không thấy tuyến 20/);
  assert.match(app.element("stop-results").textContent, /Trạm trong danh mục/);
});

test("favourites outside the current route are dimmed", async () => {
  const favorites = [{ id: "1", name: "Trên tuyến", routeNumber: "20" }, { id: "2", name: "Tuyến khác", routeNumber: "110" }];
  const app = await startApp({ storage: { "saigon-bus-alert-favorite-stops": JSON.stringify(favorites) } });
  assert.deepEqual(app.element("favorite-stops").children.map((row) => row.style.opacity), [undefined, "0.45"]);
});
