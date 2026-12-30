export async function fetchJson(url, { fetchImpl = fetch, timeoutMs = 15_000 } = {}) {
  let response, text;
  try {
    response = await fetchImpl(url, { headers: { Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
    text = await response.text();
  } catch (error) {
    const message = error.name === "TimeoutError" ? "Máy chủ phản hồi quá lâu" : "Không kết nối được, hãy kiểm tra mạng";
    throw new Error(message, { cause: error });
  }
  const httpError = `Máy chủ trả về HTTP ${response.status}`;
  const invalid = "Máy chủ trả về dữ liệu không hợp lệ";
  let data;
  try { data = JSON.parse(text); }
  catch (error) { throw new Error(response.ok ? invalid : httpError, { cause: error }); }
  if (data?.error) throw new Error(String(data.error).replace(/\.$/, ""));
  if (!response.ok) throw new Error(httpError);
  if (!data || typeof data !== "object") throw new Error(invalid);
  return data;
}

export function normalizeFavoriteStops(stops) {
  if (!Array.isArray(stops)) return [];
  const unique = new Map();
  for (const stop of stops) {
    if (!stop || stop.id === undefined || stop.id === null || !String(stop.name ?? "").trim()) continue;
    const id = String(stop.id);
    if (unique.has(id)) continue;
    unique.set(id, { id, name: String(stop.name).trim(), address: String(stop.address ?? ""),
      routeNumber: String(stop.routeNumber ?? ""), routes: stop.routes ?? "",
      lat: stop.lat == null || !Number.isFinite(Number(stop.lat)) ? null : Number(stop.lat),
      lng: stop.lng == null || !Number.isFinite(Number(stop.lng)) ? null : Number(stop.lng) });
  }
  return [...unique.values()];
}
export function toggleFavoriteStop(favorites, stop) {
  if (!stop || stop.id === undefined || stop.id === null) return normalizeFavoriteStops(favorites);
  const id = String(stop.id), current = normalizeFavoriteStops(favorites);
  return current.some(item => item.id === id) ? current.filter(item => item.id !== id)
    : normalizeFavoriteStops([...current, stop]);
}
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
              distance: Number(arrival.d ?? NaN),
              routeId: value.r,
              varId: value.v,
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

// EBMS không trả toạ độ xe: lùi từ trạm dọc đường tuyến một đoạn bằng khoảng cách còn lại.
export function estimateBusPosition(path, stop, distance, maxOffset = 150) {
  if (!Number.isFinite(stop?.lat) || !Number.isFinite(stop?.lng) || !Number.isFinite(distance) || distance < 0) return null;
  const mx = 111_320 * Math.cos((stop.lat * Math.PI) / 180);
  const points = path.map(([lat, lng]) => [(lng - stop.lng) * mx, (lat - stop.lat) * 110_540]);
  const along = [0];
  let nearest = null;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const dx = points[i][0] - ax, dy = points[i][1] - ay, length = Math.hypot(dx, dy);
    const t = length ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (length * length))) : 0;
    const offset = Math.hypot(ax + t * dx, ay + t * dy);
    if (!nearest || offset < nearest.offset) nearest = { offset, at: along[i - 1] + t * length };
    along.push(along[i - 1] + length);
  }
  if (!nearest || nearest.offset > maxOffset || distance > nearest.at) return null;
  const target = nearest.at - distance;
  let i = 1;
  while (i < along.length - 1 && along[i] < target) i++;
  const t = along[i] === along[i - 1] ? 0 : (target - along[i - 1]) / (along[i] - along[i - 1]);
  return [0, 1].map((axis) => path[i - 1][axis] + t * (path[i][axis] - path[i - 1][axis]));
}
