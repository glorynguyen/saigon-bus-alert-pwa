export function normalizeRoute(value) {
  return String(value ?? "").trim().replace(/^0+(?=\d)/, "").toLocaleLowerCase("vi");
}

export function flattenStops(payload) {
  const found = new Map();
  const visit = (value) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== "object") return;
    const stopId = value.StopId ?? value.stopId ?? value.id;
    if (stopId !== undefined && stopId !== null) {
      const id = String(stopId);
      const previous = found.get(id);
      found.set(String(stopId), {
        id,
        name: value.Name ?? value.name ?? value.StopName ?? previous?.name ?? `Trạm ${stopId}`,
        address: [value.AddressNo, value.Street, value.Ward].filter(Boolean).join(" ") || previous?.address || "",
        routes: value.Routes ?? value.routes ?? previous?.routes ?? "",
        lat: Number(value.Lat ?? value.lat ?? previous?.lat),
        lng: Number(value.Lng ?? value.lng ?? previous?.lng),
      });
      return;
    }
    Object.values(value).forEach(visit);
  };
  visit(payload);
  return [...found.values()];
}

export function includesRoute(routes, routeNumber) {
  const target = normalizeRoute(routeNumber);
  const values = Array.isArray(routes) ? routes : String(routes ?? "").split(",");
  return values.some((value) => normalizeRoute(value) === target);
}

export function orderStopsByIds(stopIds, stops) {
  const stopsById = new Map(stops.map((stop) => [String(stop.id), stop]));
  return stopIds.map((id) => stopsById.get(String(id))).filter(Boolean);
}

export function normalizeRoutePath(payload) {
  if (!Array.isArray(payload?.lat) || !Array.isArray(payload?.lng) || payload.lat.length !== payload.lng.length) {
    return [];
  }
  const points = payload.lat.map((lat, index) => [Number(lat), Number(payload.lng[index])]);
  return points.length > 1 && points.every(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng))
    ? points
    : [];
}

export function flattenArrivals(payload, routeNumber) {
  const results = [];
  const visit = (value) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value.arrs)) {
      if (normalizeRoute(value.rNo ?? value.routeNo) === normalizeRoute(routeNumber)) {
        for (const arrival of value.arrs) {
          const seconds = Number(arrival.t ?? arrival.seconds);
          if (Number.isFinite(seconds) && seconds >= 0) {
            results.push({
              route: String(value.rNo ?? value.routeNo ?? routeNumber),
              destination: value.vN ?? value.destination ?? "",
              vehicle: String(arrival.v ?? arrival.vehicle ?? ""),
              seconds,
              distance: Number(arrival.d),
              speed: Number(arrival.s),
              updatedAt: arrival.dts ?? null,
            });
          }
        }
      }
      return;
    }
    Object.values(value).forEach(visit);
  };
  visit(payload);
  return results.sort((a, b) => a.seconds - b.seconds);
}
