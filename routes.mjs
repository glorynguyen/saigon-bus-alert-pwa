import { normalizeRoute } from "./data.mjs";

// EBMS dùng PascalCase; so khớp không phân biệt hoa thường cho chắc.
function field(item, name) {
  const key = Object.keys(item ?? {}).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : item[key];
}

export function findRoute(payload, routeNumber) {
  const target = normalizeRoute(routeNumber);
  const match = (Array.isArray(payload) ? payload : []).find((item) => normalizeRoute(field(item, "RouteNo")) === target);
  const id = Number(field(match, "RouteId"));
  return Number.isInteger(id) && id > 0 ? { id, number: String(field(match, "RouteNo")).trim() } : null;
}

export function parseDirections(payload) {
  return (Array.isArray(payload) ? payload : [])
    .map((item, index) => {
      const start = field(item, "StartStop"), end = field(item, "EndStop");
      return {
        id: Number(field(item, "RouteVarId")),
        label: start && end ? `${start} → ${end}` : field(item, "RouteVarName") || `Chiều ${index + 1}`,
      };
    })
    .filter((direction) => Number.isInteger(direction.id) && direction.id > 0);
}
