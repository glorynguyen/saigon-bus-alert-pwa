import { estimateBusPosition, fetchJson, flattenArrivals, flattenStops, includesRoute, normalizeFavoriteStops, normalizeRoute, normalizeRoutePath, toggleFavoriteStop } from "./data.mjs";
import { isNewerVersion } from "./version.mjs";
import { findRoute, parseDirections } from "./routes.mjs";
const POLL_INTERVAL_MS = 45_000;
const NEAR_POLL_INTERVAL_MS = 15_000;
const REMINDER_KEY = "saigon-bus-alert-reminder";
const TRIPS_KEY = "saigon-bus-alert-trips";
const TRIPS = { work: "Đi làm", home: "Về nhà" };
const ALERT_DEDUPE_MS = 10 * 60_000;
const ALERTS_KEY = "saigon-bus-alert-alerted";
const FAVORITES_KEY = "saigon-bus-alert-favorite-stops";
const UPDATE_CHECK_INTERVAL_MS = 60_000;
const DIRECTION_KEY = "saigon-bus-alert-direction";
const ROUTE_KEY = "saigon-bus-alert-route";
const STOP_KEY = "saigon-bus-alert-stop";
const DEFAULT_ROUTE = {
  id: 42,
  number: "20",
  directions: [{ id: 84, label: "Nhà Bè → Bến Thành" }, { id: 83, label: "Bến Thành → Nhà Bè" }],
};
const APP_VERSION = document.querySelector('meta[name="app-version"]').content;

const $ = (selector) => document.querySelector(selector);
const searchForm = $("#search-form");
const routeInput = $("#route-number");
const searchStatus = $("#search-status");
const stopResults = $("#stop-results");
const selectedStopLabel = $("#selected-stop");
const monitorButton = $("#monitor-button");
const monitorStatus = $("#monitor-status");
const arrivalsContainer = $("#arrivals");
const notifyButton = $("#notify-button");
const reminderMinutes = $("#reminder-minutes");
const updateBanner = $("#update-banner");
const updateMessage = $("#update-message");
const updateButton = $("#update-button");
const route20Status = $("#route20-status");
const route20StopList = $("#route20-stops");
const favoriteStopList = $("#favorite-stops");
const routeMapElement = $("#route-map");
const directionButton = $("#direction-button");
const directionLabel = $("#direction-label");
const routeName = $("#route-name");
const tripStatus = $("#trip-status");
const waitScreen = $("#wait-screen");
const waitOpen = $("#wait-open");
const waitStatus = $("#wait-status");

let selectedStop = null;
let selectedRoute = "";
let monitorSession = 0;
let pollTimer = null;
let latestArrivals = [];
let latestVersion = null;
let stopsCatalog = null;
let route20Stops = [];
let currentSearchStops = [];
let favoriteStops = readFavoriteStops();
let route20Map = null;
let routeLayer = null;
let { route: currentRoute, varId: activeVarId } = readView();
let loadToken = 0;
let busLayer = null;
let stopHighlight = null;
let needsBusFit = false;
let wakeLock = null;
let lastPollAt = 0;
let tripRun = 0;
let waitTimer = null;
let receivedAt = 0;
let trips = readTrips();
const routePaths = new Map();
const alertedVehicles = readAlertHistory();

$("#app-version").textContent = `v${APP_VERSION}`;

async function checkForUpdate() {
  try {
    const response = await fetch(`./version.json?check=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const release = await response.json();
    if (isNewerVersion(APP_VERSION, release.version)) {
      latestVersion = release.version;
      updateMessage.textContent = `Phiên bản v${latestVersion} đã sẵn sàng. Cập nhật sẽ tải lại ứng dụng.`;
      updateBanner.hidden = false;
    }
  } catch (error) {
    console.warn("Không kiểm tra được phiên bản mới:", error);
  }
}

function readView() {
  try {
    const saved = JSON.parse(localStorage.getItem(ROUTE_KEY));
    if (saved?.route?.directions?.some((direction) => direction.id === saved.varId)) return saved;
  } catch { /* Không đọc được thì dùng tuyến mặc định. */ }
  let varId = 84;
  try { if (localStorage.getItem(DIRECTION_KEY) === "83") varId = 83; }
  catch { /* Giữ chiều mặc định. */ }
  return { route: DEFAULT_ROUTE, varId };
}

function readSelectedStop() {
  try { return normalizeFavoriteStops([JSON.parse(localStorage.getItem(STOP_KEY))])[0]; }
  catch { return undefined; }
}
function saveSelectedStop(stop) {
  try { localStorage.setItem(STOP_KEY, JSON.stringify(stop)); }
  catch (error) { console.warn("Không lưu được trạm đang chọn:", error); }
}

// Giữ màn hình sáng khi đang theo dõi, vì app chỉ lấy ETA lúc đang hiển thị.
async function keepScreenOn() {
  if (wakeLock || !navigator.wakeLock || document.visibilityState !== "visible" || monitorButton.dataset.running !== "true") return;
  try {
    const lock = await navigator.wakeLock.request("screen");
    if (wakeLock || monitorButton.dataset.running !== "true") return void (await lock.release());
    wakeLock = lock;
    lock.addEventListener("release", () => { if (wakeLock === lock) wakeLock = null; });
  } catch (error) {
    console.warn("Không giữ được màn hình sáng:", error);
  }
}
function releaseScreen() {
  wakeLock?.release().catch((error) => console.warn("Không nhả được màn hình:", error));
  wakeLock = null;
}

function restoreReminderMinutes() {
  try {
    const saved = localStorage.getItem(REMINDER_KEY);
    if (["2", "3", "5", "10"].includes(saved)) reminderMinutes.value = saved;
  } catch { /* Giữ mức nhắc mặc định. */ }
}

function saveReminderMinutes() {
  try { localStorage.setItem(REMINDER_KEY, reminderMinutes.value); }
  catch (error) { console.warn("Không lưu được mức nhắc:", error); }
}

function readTrips() {
  try {
    const saved = JSON.parse(localStorage.getItem(TRIPS_KEY)) ?? {};
    return Object.fromEntries(Object.entries(saved).filter(([, trip]) => trip?.stop?.id && trip.stop.name));
  } catch { return {}; }
}

function renderTrips() {
  for (const [key, title] of Object.entries(TRIPS)) {
    const trip = trips[key];
    const button = $(`#trip-${key}`);
    button.textContent = trip ? `▶ ${title} · Tuyến ${trip.stop.routeNumber} · ${trip.stop.name}` : `${title} · chưa lưu`;
    button.disabled = !trip;
  }
}

function saveTrip(key) {
  if (!selectedStop) {
    tripStatus.textContent = "Hãy chọn một trạm bên dưới trước, rồi bấm Lưu.";
    return;
  }
  // Chỉ lưu chiều đang xem khi trạm đã chọn thật sự thuộc chiều đó.
  const onView = normalizeRoute(selectedRoute) === normalizeRoute(currentRoute.number) && route20Stops.some((stop) => stop.id === selectedStop.id);
  trips[key] = {
    stop: normalizeFavoriteStops([{ ...selectedStop, routeNumber: selectedRoute }])[0],
    reminder: reminderMinutes.value,
    view: onView ? { route: currentRoute, varId: activeVarId } : null,
  };
  try {
    localStorage.setItem(TRIPS_KEY, JSON.stringify(trips));
    tripStatus.textContent = `Đã lưu “${TRIPS[key]}”: tuyến ${selectedRoute}, ${selectedStop.name}, nhắc trước ${reminderMinutes.value} phút.`;
  } catch (error) {
    tripStatus.textContent = "Không lưu được. Lộ trình sẽ mất khi đóng app.";
  }
  renderTrips();
}

async function runTrip(key) {
  const trip = trips[key];
  if (!trip) return;
  const run = ++tripRun;
  // Phải xin quyền ngay trong lúc bấm, trước mọi await.
  if ("Notification" in window && Notification.permission === "default") {
    Notification.requestPermission().catch((error) => console.warn("Không xin được quyền thông báo:", error));
  }
  tripStatus.textContent = `Đang mở “${TRIPS[key]}”…`;
  const { view } = trip;
  if (view && (view.route.id !== currentRoute.id || view.varId !== activeVarId)) {
    await loadDirection(view.route, view.varId);
    if (run !== tripRun) return;
  }
  reminderMinutes.value = trip.reminder;
  saveReminderMinutes();
  selectStop(trip.stop);
  if (monitorButton.dataset.running !== "true") startMonitoring();
  openWaitScreen();
  tripStatus.textContent = "Notification" in window && Notification.permission === "denied"
    ? "Đang theo dõi, nhưng trình duyệt đang chặn thông báo."
    : "";
}

// Lấy ETA dày hơn khi có xe sắp chạm mốc nhắc, để thông báo không trễ.
function pollDelayMs() {
  const threshold = Number(reminderMinutes.value) * 60;
  const near = latestArrivals.some((arrival) => arrival.seconds > threshold && arrival.seconds <= threshold + 90);
  return near ? NEAR_POLL_INTERVAL_MS : POLL_INTERVAL_MS;
}

function readFavoriteStops() {
  try { return normalizeFavoriteStops(JSON.parse(localStorage.getItem(FAVORITES_KEY) || "[]")); }
  catch { return []; }
}
function saveFavoriteStops() {
  try { localStorage.setItem(FAVORITES_KEY, JSON.stringify(favoriteStops)); }
  catch (error) { console.warn("Không lưu được trạm yêu thích:", error); }
}
function isFavoriteStop(stop) { return favoriteStops.some(item => item.id === String(stop.id)); }
function createFavoriteButton(stop) {
  const button = document.createElement("button"), favorite = isFavoriteStop(stop);
  button.type = "button"; button.className = "favorite-toggle";
  button.textContent = favorite ? "★" : "☆";
  button.setAttribute("aria-label", favorite ? "Bỏ yêu thích " + stop.name : "Thêm " + stop.name + " vào yêu thích");
  button.setAttribute("aria-pressed", String(favorite));
  button.title = favorite ? "Bỏ yêu thích" : "Thêm vào yêu thích";
  button.addEventListener("click", event => {
    event.stopPropagation();
    favoriteStops = toggleFavoriteStop(favoriteStops, {...stop, routeNumber: stop.routeNumber || routeInput.value.trim()});
    saveFavoriteStops(); renderFavoriteStops();
    if (currentSearchStops.length) renderStopOptions(currentSearchStops);
    renderRoute20StopList();
  });
  return button;
}
function isOnCurrentRoute(stop) {
  return includesRoute(stop.routes, currentRoute.number) || normalizeRoute(stop.routeNumber) === normalizeRoute(currentRoute.number);
}
function renderFavoriteStops() {
  favoriteStopList.replaceChildren();
  if (!favoriteStops.length) {
    const empty = document.createElement("p"); empty.className = "favorite-empty";
    empty.textContent = "Chưa có trạm yêu thích. Chạm ☆ bên cạnh một trạm để lưu lại.";
    favoriteStopList.append(empty); return;
  }
  for (const stop of favoriteStops) {
    const row = document.createElement("div"); row.className = "favorite-stop-row";
    if (!isOnCurrentRoute(stop)) row.style.opacity = "0.45";
    const select = document.createElement("button"); select.type = "button"; select.className = "favorite-stop";
    const details = document.createElement("span"), name = document.createElement("strong"), meta = document.createElement("small");
    name.textContent = stop.name;
    meta.textContent = [stop.routeNumber ? "Tuyến " + stop.routeNumber : "", stop.address || "Mã trạm " + stop.id].filter(Boolean).join(" · ");
    details.append(name, meta);
    const arrow = document.createElement("span"); arrow.className = "arrow"; arrow.textContent = "›";
    select.append(details, arrow); select.addEventListener("click", () => selectStop(stop));
    row.append(select, createFavoriteButton(stop)); favoriteStopList.append(row);
  }
}
function readAlertHistory() {
  try {
    const saved = JSON.parse(localStorage.getItem(ALERTS_KEY) || "{}");
    return Object.fromEntries(Object.entries(saved).filter(([, timestamp]) => Date.now() - timestamp < ALERT_DEDUPE_MS));
  } catch {
    return {};
  }
}

function saveAlertHistory() {
  try { localStorage.setItem(ALERTS_KEY, JSON.stringify(alertedVehicles)); }
  catch (error) { console.warn("Không lưu được lịch sử nhắc:", error); }
}

function setMonitorMessage(message, active = false) {
  monitorStatus.classList.toggle("is-active", active);
  monitorStatus.lastElementChild.textContent = message;
  waitStatus.textContent = message;
}

// Đếm ngược từ lần nhận dữ liệu gần nhất, để thấy app vẫn đang chạy giữa hai lần hỏi.
function renderWaitScreen() {
  if (waitScreen.hidden || !selectedStop) return;
  $("#wait-stop").textContent = `Tuyến ${selectedRoute} · ${selectedStop.name}`;
  $("#wait-warning").textContent = "Notification" in window && Notification.permission === "denied" ? "Trình duyệt đang chặn thông báo." : "";
  const next = latestArrivals[0];
  const age = Math.round((Date.now() - receivedAt) / 1000);
  $("#wait-time").textContent = next ? formatMinutes(Math.max(0, next.seconds - age)) : "—";
  if (next) $("#wait-detail").textContent = `${next.vehicle ? `Xe ${next.vehicle} · ` : ""}dữ liệu nhận ${age} giây trước`;
  else $("#wait-detail").textContent = receivedAt ? "Chưa có dự báo xe" : "Đang tải dự báo…";
}

// Chỉ có một bản đồ, nên chuyển nó qua lại giữa trang chính và màn hình chờ.
function openWaitScreen() {
  if (monitorButton.dataset.running !== "true") return;
  waitScreen.hidden = false;
  $("#wait-map").append(routeMapElement);
  requestAnimationFrame(() => route20Map?.invalidateSize());
  waitTimer ??= setInterval(renderWaitScreen, 1000);
  renderWaitScreen();
}
function closeWaitScreen() {
  if (waitTimer) clearInterval(waitTimer);
  waitTimer = null;
  waitScreen.hidden = true;
  $("#map-home").append(routeMapElement);
  requestAnimationFrame(() => route20Map?.invalidateSize());
}

function formatMinutes(seconds) {
  const minutes = Math.ceil(seconds / 60);
  return minutes <= 1 ? "Sắp đến" : `${minutes} phút`;
}

function renderArrivals(arrivals) {
  arrivalsContainer.replaceChildren();
  if (arrivals.length === 0) {
    arrivalsContainer.innerHTML = '<p class="empty-arrivals">Chưa có dự báo xe tuyến này tại trạm. Ứng dụng sẽ kiểm tra lại.</p>';
    return;
  }
  for (const arrival of arrivals.slice(0, 5)) {
    const card = document.createElement("div");
    card.className = "arrival";
    const details = document.createElement("div");
    const route = document.createElement("strong");
    route.textContent = `Tuyến ${arrival.route}${arrival.destination ? ` · ${arrival.destination}` : ""}`;
    const vehicle = document.createElement("small");
    vehicle.textContent = arrival.vehicle ? `Xe ${arrival.vehicle}` : "Thông tin xe đang cập nhật";
    const time = document.createElement("div");
    time.className = "arrival-time";
    time.textContent = formatMinutes(arrival.seconds);
    details.append(route, vehicle);
    card.append(details, time);
    arrivalsContainer.append(card);
  }
}

async function showNotification(title, options) {
  // Chrome trên Android chỉ cho phép thông báo qua service worker.
  const registration = await navigator.serviceWorker?.getRegistration();
  if (registration?.active) await registration.showNotification(title, options);
  else new Notification(title, options);
}

async function sendArrivalAlerts(arrivals, stop) {
  if (!stop || !("Notification" in window) || Notification.permission !== "granted") return;
  const thresholdSeconds = Number(reminderMinutes.value) * 60;
  const now = Date.now();
  for (const arrival of arrivals) {
    if (arrival.seconds > thresholdSeconds) continue;
    const identity = arrival.vehicle || `${arrival.route}:${arrival.destination}`;
    const key = `${stop.id}:${identity}`;
    if (now - (alertedVehicles[key] ?? 0) < ALERT_DEDUPE_MS) continue;
    alertedVehicles[key] = now;
    try {
      await showNotification(`Xe tuyến ${arrival.route} sắp tới`, {
        body: `${arrival.vehicle ? `Xe ${arrival.vehicle} · ` : ""}${stop.name} · còn khoảng ${formatMinutes(arrival.seconds)}.`,
        icon: "./icon.svg",
        tag: key,
        renotify: false,
      });
    } catch (error) {
      delete alertedVehicles[key];
      throw error;
    }
  }
  saveAlertHistory();
}

function focusStop(stop) {
  busLayer?.clearLayers();
  stopHighlight?.remove();
  needsBusFit = true;
  if (!route20Map || !Number.isFinite(stop.lat) || !Number.isFinite(stop.lng)) return;
  stopHighlight = L.circleMarker([stop.lat, stop.lng], { radius: 13, color: "#d05b3f", weight: 4, fill: false, interactive: false }).addTo(route20Map);
  route20Map.setView([stop.lat, stop.lng], 16);
}

async function loadRoutePath(routeId, varId) {
  const key = `${routeId}/${varId}`;
  if (routePaths.has(key)) return routePaths.get(key);
  try {
    const path = normalizeRoutePath(await fetchJson(`/api/path?routeId=${encodeURIComponent(routeId)}&varId=${encodeURIComponent(varId)}`));
    if (path.length) routePaths.set(key, path);
    return path;
  } catch (error) {
    console.warn("Không tải được đường đi của xe:", error);
    return [];
  }
}

// Leaflet hiểu chuỗi là HTML, nên dữ liệu từ API phải đưa vào dưới dạng văn bản.
function textNodeFor(text) {
  const element = document.createElement("span");
  element.textContent = text;
  return element;
}

async function showBuses(arrivals, stop, session) {
  if (!route20Map) return;
  const buses = [];
  for (const arrival of arrivals.slice(0, 3)) {
    const path = await loadRoutePath(arrival.routeId, arrival.varId);
    const position = estimateBusPosition(path, stop, arrival.distance);
    if (position) buses.push({ arrival, position });
  }
  if (session !== monitorSession) return;
  busLayer ??= L.layerGroup().addTo(route20Map);
  busLayer.clearLayers();
  if (!arrivals.length) return;
  const icon = L.divIcon({ html: '<span style="font-size:28px;line-height:32px">🚌</span>', className: "", iconSize: [32, 32] });
  for (const { arrival, position } of buses) {
    L.marker(position, { icon, zIndexOffset: 1000 })
      .bindTooltip(textNodeFor(`${arrival.vehicle || "Xe"} · ${formatMinutes(arrival.seconds)} · vị trí ước tính`))
      .addTo(busLayer);
  }
  const note = document.createElement("p");
  note.className = "empty-arrivals";
  note.textContent = buses.length
    ? "🚌 Vị trí xe trên bản đồ là ước tính theo khoảng cách, không phải GPS."
    : "Chưa ước tính được vị trí xe trên bản đồ.";
  arrivalsContainer.append(note);
  if (needsBusFit && buses.length) {
    route20Map.fitBounds(L.latLngBounds([[stop.lat, stop.lng], buses[0].position]), { padding: [40, 40], maxZoom: 16 });
    needsBusFit = false;
  }
}

async function pollArrivals() {
  if (!selectedStop) return;
  const session = monitorSession;
  const stop = selectedStop;
  lastPollAt = Date.now();
  try {
    const payload = await fetchJson(`/api/eta?stopId=${encodeURIComponent(stop.id)}`);
    if (session !== monitorSession) return;
    latestArrivals = flattenArrivals(payload, selectedRoute);
    receivedAt = Date.now();
    renderArrivals(latestArrivals);
    renderWaitScreen();
    showBuses(latestArrivals, stop, session).catch((error) => console.warn("Không vẽ được xe:", error));
  } catch (error) {
    if (session !== monitorSession) return;
    latestArrivals = [];
    receivedAt = Date.now();
    arrivalsContainer.replaceChildren();
    busLayer?.clearLayers();
    renderWaitScreen();
    setMonitorMessage(`Không lấy được ETA: ${error.message}. Sẽ thử lại.`);
    return;
  }
  const checkedAt = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date());
  const status = `Đang theo dõi · cập nhật lúc ${checkedAt}${wakeLock ? " · giữ màn hình sáng" : ""}`;
  setMonitorMessage(status, true);
  try {
    await sendArrivalAlerts(latestArrivals, stop);
  } catch (error) {
    console.warn("Không gửi được thông báo:", error);
    if (session === monitorSession) setMonitorMessage(`${status} · Không gửi được thông báo: ${error.message}`, true);
  }
}

function startMonitoring() {
  if (!selectedStop) return;
  if (pollTimer) clearInterval(pollTimer);
  monitorSession += 1;
  receivedAt = 0;
  setMonitorMessage("Đang tải ETA…", true);
  pollArrivals();
  // Vẫn hỏi khi app chạy nền; trình duyệt nào đóng băng tab thì timer tự dừng.
  pollTimer = setInterval(() => {
    // Trừ hao 1 giây vì timer có thể chạy sớm một chút.
    if (Date.now() - lastPollAt >= pollDelayMs() - 1000) pollArrivals();
  }, NEAR_POLL_INTERVAL_MS);
  monitorButton.textContent = "Dừng theo dõi";
  monitorButton.dataset.running = "true";
  waitOpen.hidden = false;
  renderWaitScreen();
  keepScreenOn();
}

function stopMonitoring() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
  monitorSession += 1;
  latestArrivals = [];
  busLayer?.clearLayers();
  monitorButton.textContent = "Bắt đầu theo dõi";
  monitorButton.dataset.running = "false";
  waitOpen.hidden = true;
  closeWaitScreen();
  releaseScreen();
  setMonitorMessage("Đã dừng theo dõi");
}

function selectStop(stop) {
  selectedStop = stop;
  selectedRoute = String(stop.routeNumber || routeInput.value).trim();
  if (stop.routeNumber) routeInput.value = stop.routeNumber;
  saveSelectedStop({ ...stop, routeNumber: selectedRoute });
  selectedStopLabel.textContent = `${stop.name}${stop.address ? ` · ${stop.address}` : ""} (mã trạm ${stop.id})`;
  monitorButton.disabled = false;
  document.querySelectorAll(".stop-option, .route-stop").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.stopId === stop.id));
  });
  latestArrivals = [];
  arrivalsContainer.replaceChildren();
  focusStop(stop);
  if (monitorButton.dataset.running === "true") startMonitoring();
  else setMonitorMessage("Đã chọn trạm · sẵn sàng theo dõi");
}

function renderStopOptions(stops) {
  currentSearchStops = stops;
  stopResults.replaceChildren();
  if (stops.length === 0) {
    stopResults.innerHTML = '<p class="empty-arrivals">Không tìm thấy trạm có tuyến này trong danh sách.</p>';
    return;
  }
  for (const stop of stops.slice(0, 30)) {
    const row = document.createElement("div");
    row.className = "stop-option-row";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "stop-option";
    button.dataset.stopId = stop.id;
    button.setAttribute("aria-pressed", String(selectedStop?.id === stop.id));
    const text = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = stop.name;
    const address = document.createElement("small");
    address.textContent = stop.address || `Mã trạm ${stop.id}`;
    const arrow = document.createElement("span");
    arrow.className = "arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "›";
    text.append(name, address);
    button.append(text, arrow);
    button.addEventListener("click", () => selectStop(stop));
    row.append(button, createFavoriteButton(stop));
    stopResults.append(row);
  }
}

function renderRoute20Stops(stops, routePath) {
  route20StopList.replaceChildren();
  route20Stops = stops;
  const mappedStops = stops.filter((stop) => Number.isFinite(stop.lat) && Number.isFinite(stop.lng));
  if (mappedStops.length === 0) {
    routeMapElement.textContent = "Không có tọa độ để hiển thị bản đồ.";
    return;
  }

  if (window.L) {
    if (!route20Map) {
      routeMapElement.textContent = "";
      route20Map = L.map(routeMapElement, { scrollWheelZoom: false });
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(route20Map);
    }
    routeLayer?.remove();
    routeLayer = L.layerGroup().addTo(route20Map);
    const stopPoints = mappedStops.map((stop) => [stop.lat, stop.lng]);
    const linePoints = routePath.length > 1 ? routePath : stopPoints;
    L.polyline(linePoints, { color: "#0b6b50", weight: 4, opacity: 0.8 }).addTo(routeLayer);
    mappedStops.forEach((stop) => {
      const index = stops.indexOf(stop);
      const isTerminal = index === 0 || index === stops.length - 1;
      const marker = L.circleMarker([stop.lat, stop.lng], {
        radius: isTerminal ? 8 : 6,
        color: "#fff",
        weight: 2,
        fillColor: isTerminal ? "#d05b3f" : "#0b6b50",
        fillOpacity: 1,
      }).addTo(routeLayer);
      marker.bindTooltip(String(index + 1), { permanent: true, direction: "center", className: "route-marker-number" });
      marker.on("click", () => selectStop(stop));
      const popup = document.createElement("div");
      popup.className = "map-popup";
      const name = document.createElement("strong");
      name.textContent = `${index + 1}. ${stop.name}`;
      const select = document.createElement("button");
      select.type = "button";
      select.textContent = "Chọn trạm";
      select.addEventListener("click", () => selectStop(stop));
      popup.append(name, select);
      marker.bindPopup(popup);
    });
    route20Map.fitBounds(L.latLngBounds(stopPoints), { padding: [18, 18] });
  } else {
    routeMapElement.textContent = "Không tải được thư viện bản đồ. Bạn vẫn có thể chọn trạm theo danh sách.";
  }

  renderFavoriteStops();
  renderRoute20StopList();
  route20Status.textContent = routePath.length > 1
    ? `${stops.length} trạm`
    : `${stops.length} trạm · đường nối theo thứ tự trạm`;
  requestAnimationFrame(() => route20Map?.invalidateSize());
}

function renderRoute20StopList() {
  route20StopList.replaceChildren();
  route20Stops.forEach((stop, index) => {
    const row = document.createElement("div");
    row.className = "route-stop-row";
    row.dataset.stopId = stop.id;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "route-stop";
    button.dataset.stopId = stop.id;
    button.setAttribute("aria-pressed", String(selectedStop?.id === stop.id));
    const number = document.createElement("span");
    number.className = "route-stop-number";
    number.textContent = String(index + 1);
    const text = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = stop.name;
    const address = document.createElement("small");
    address.textContent = stop.address || `Mã trạm ${stop.id}`;
    text.append(name, address);
    button.append(number, text);
    button.addEventListener("click", () => selectStop(stop));
    row.append(button, createFavoriteButton(stop));
    route20StopList.append(row);
  });
}

async function loadStopsCatalog() {
  if (stopsCatalog) return stopsCatalog;
  const stops = flattenStops(await fetchJson("/api/stops"));
  if (stops.length === 0) throw new Error("Danh sách trạm đang trống");
  stopsCatalog = stops;
  return stops;
}

function clearSelection() {
  if (monitorButton.dataset.running === "true") stopMonitoring();
  selectedStop = null;
  saveSelectedStop(null);
  latestArrivals = [];
  arrivalsContainer.replaceChildren();
  busLayer?.clearLayers();
  stopHighlight?.remove();
  monitorButton.disabled = true;
  selectedStopLabel.textContent = "Chọn một trạm ở phía trên để bắt đầu.";
  setMonitorMessage("Chưa theo dõi trạm nào");
}

function showRouteHeader() {
  routeName.textContent = currentRoute.number;
  directionLabel.textContent = currentRoute.directions.find((direction) => direction.id === activeVarId)?.label ?? "";
  directionButton.disabled = currentRoute.directions.length < 2;
}

async function loadDirection(route, varId) {
  const token = ++loadToken;
  directionButton.disabled = true;
  route20Status.textContent = "Đang tải lộ trình…";
  try {
    const [payload, routePath] = await Promise.all([
      fetchJson(`/api/route-stops?routeId=${route.id}&varId=${varId}`),
      loadRoutePath(route.id, varId),
    ]);
    const stops = flattenStops(payload).map((stop) => ({ ...stop, routeNumber: route.number }));
    if (stops.length === 0) throw new Error("Chiều này chưa có trạm");
    if (token !== loadToken) return false;
    if (route.id !== currentRoute.id || varId !== activeVarId) clearSelection();
    currentRoute = route;
    activeVarId = varId;
    try { localStorage.setItem(ROUTE_KEY, JSON.stringify({ route, varId })); }
    catch (error) { console.warn("Không lưu được tuyến đang xem:", error); }
    routeInput.value = route.number;
    showRouteHeader();
    renderRoute20Stops(stops, routePath);
    if (selectedStop) focusStop(selectedStop);
    return true;
  } catch (error) {
    if (token === loadToken) route20Status.textContent = `Không tải được tuyến ${route.number}: ${error.message}`;
    return false;
  } finally {
    if (token === loadToken) directionButton.disabled = currentRoute.directions.length < 2;
  }
}

directionButton.addEventListener("click", () => {
  const { directions } = currentRoute;
  const index = directions.findIndex((direction) => direction.id === activeVarId);
  loadDirection(currentRoute, directions[(index + 1) % directions.length].id);
});

async function showStopsFromCatalog(routeNumber, reason) {
  try {
    const stops = (await loadStopsCatalog())
      .filter((stop) => includesRoute(stop.routes, routeNumber))
      .sort((a, b) => a.name.localeCompare(b.name, "vi"))
      .map((stop) => ({ ...stop, routeNumber }));
    renderStopOptions(stops);
    searchStatus.textContent = `${reason.message}. Tìm thấy ${stops.length} trạm có tuyến ${routeNumber} (gộp cả hai chiều).`;
  } catch (error) {
    searchStatus.textContent = `Không thể tải danh sách trạm: ${error.message}. Có thể API đang chặn kết nối từ trình duyệt/mạng của bạn.`;
  }
}

searchForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const routeNumber = routeInput.value.trim();
  if (!routeNumber) return;
  stopResults.replaceChildren();
  currentSearchStops = [];
  searchStatus.textContent = "Đang tìm tuyến…";
  try {
    const route = findRoute(await fetchJson("/api/routes"), routeNumber);
    if (!route) throw new Error(`Không thấy tuyến ${routeNumber} trong danh sách tuyến`);
    const directions = parseDirections(await fetchJson(`/api/vars?routeId=${route.id}`));
    if (directions.length === 0) throw new Error("Không đọc được các chiều của tuyến");
    if (!(await loadDirection({ ...route, directions }, directions[0].id))) throw new Error("Không tải được trạm của tuyến");
    searchStatus.textContent = `Đã tải tuyến ${route.number} ở phía trên.`;
    route20Status.scrollIntoView?.({ behavior: "smooth", block: "center" });
  } catch (error) {
    await showStopsFromCatalog(routeNumber, error);
  }
});

reminderMinutes.addEventListener("change", saveReminderMinutes);

for (const key of Object.keys(TRIPS)) {
  $(`#trip-${key}`).addEventListener("click", () => runTrip(key));
  $(`#trip-${key}-save`).addEventListener("click", () => saveTrip(key));
}

monitorButton.addEventListener("click", () => {
  if (monitorButton.dataset.running === "true") stopMonitoring();
  else {
    startMonitoring();
    openWaitScreen();
  }
});
waitOpen.addEventListener("click", openWaitScreen);
$("#wait-minimize").addEventListener("click", closeWaitScreen);
$("#wait-boarded").addEventListener("click", stopMonitoring);

notifyButton.addEventListener("click", async () => {
  if (!("Notification" in window)) {
    setMonitorMessage("Trình duyệt này không hỗ trợ thông báo.");
    return;
  }
  const permission = await Notification.requestPermission();
  if (permission === "granted") {
    notifyButton.textContent = "Đã cho phép thông báo";
    setMonitorMessage("Thông báo đã bật");
    try { await sendArrivalAlerts(latestArrivals, selectedStop); }
    catch (error) { setMonitorMessage(`Không gửi được thông báo: ${error.message}`); }
  } else {
    setMonitorMessage("Bạn chưa cho phép thông báo trong trình duyệt.");
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    checkForUpdate();
    if (pollTimer) {
      pollArrivals();
      keepScreenOn();
    }
  }
});

updateButton.addEventListener("click", async () => {
  if (!latestVersion) return;
  updateButton.disabled = true;
  updateButton.textContent = "Đang cập nhật…";
  if (pollTimer) clearInterval(pollTimer);
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    await registration?.update();
  } catch (error) {
    console.warn("Không kiểm tra được service worker mới:", error);
  }
  location.reload();
});

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("./sw.js").catch((error) => {
    console.error("Không đăng ký được service worker:", error);
  });
}

if ("Notification" in window && Notification.permission === "granted") {
  notifyButton.textContent = "Thông báo đã được cho phép";
}

restoreReminderMinutes();
renderTrips();
showRouteHeader();
renderFavoriteStops();
const savedStop = readSelectedStop();
if (savedStop) selectStop(savedStop);
loadDirection(currentRoute, activeVarId);
checkForUpdate();
setInterval(() => {
  if (document.visibilityState === "visible") checkForUpdate();
}, UPDATE_CHECK_INTERVAL_MS);
