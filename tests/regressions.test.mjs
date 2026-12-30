import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { fetchJson } from "../data.mjs";
import { onRequestGet as getStops } from "../functions/api/stops.js";

test("browser scripts parse without syntax errors", () => {
  for (const file of ["app.mjs", "data.mjs", "version.mjs", "sw.js"]) {
    execFileSync(process.execPath, ["--check", fileURLToPath(new URL(`../${file}`, import.meta.url))], { stdio: "pipe" });
  }
});

test("fetchJson reports the HTTP status for non-JSON error pages", async () => {
  const fetchImpl = async () => new Response("<!doctype html>", { status: 522 });
  await assert.rejects(fetchJson("/api/eta", { fetchImpl }), /HTTP 522/);
});

test("fetchJson rejects an error body sent with HTTP 200", async () => {
  const fetchImpl = async () => Response.json({ error: "blocked" });
  await assert.rejects(fetchJson("/api/eta", { fetchImpl }), /blocked/);
});

test("proxy turns an HTML response from EBMS into a 502", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("<html></html>", { status: 200 }));
  const response = await getStops();
  assert.equal(response.status, 502);
  assert.equal(response.headers.get("cache-control"), "no-store");
});
