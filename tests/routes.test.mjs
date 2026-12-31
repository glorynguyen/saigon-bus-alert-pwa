import test from "node:test";
import assert from "node:assert/strict";
import { findRoute, parseDirections } from "../routes.mjs";

const routes = [{ RouteId: 1, RouteName: "Ga Ba Son", RouteNo: "01" }, { RouteId: 42, RouteName: "Bến Thành - Nhà Bè", RouteNo: "20" }];

test("maps a route number to its id", () => {
  assert.deepEqual(findRoute(routes, "20"), { id: 42, number: "20" });
  assert.deepEqual(findRoute(routes, "1"), { id: 1, number: "01" });
  assert.equal(findRoute(routes, "999"), null);
});

test("labels each direction of a route", () => {
  const directions = parseDirections([
    { RouteVarId: 83, StartStop: "A", EndStop: "B" },
    { RouteVarId: 84, RouteVarName: "Lượt về" },
  ]);
  assert.deepEqual(directions, [{ id: 83, label: "A → B" }, { id: 84, label: "Lượt về" }]);
  assert.deepEqual(parseDirections({}), []);
});
