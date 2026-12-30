import { flattenArrivals, flattenStops, includesRoute } from "./data.mjs";
import { isNewerVersion } from "./version.mjs";
const POLL_INTERVAL_MS = 45_000;
const ALERT_DEDUPE_MS = 10 * 60_000;
const ALERTS_KEY = "saigon-bus-alert-alerted";
const UPDATE_CHECK_INTERVAL_MS = 60_000;
const APP_VERSION = document.querySelector('meta[name="app-version"]').content;

async function fetchJson(url) {
  const response = await fetch(url, { headers: { Accept: "application/json" }, cache: "no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `API trả về HTTP ${response.status}`);
  return data;
}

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

let selectedStop = null;
let pollTimer = null;
let latestArrivals = [];
let latestVersion = null;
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

function readAlertHistory() {
  try {
    const saved = JSON.parse(localStorage.getItem(ALERTS_KEY) || "{}");
    return Object.fromEntries(Object.entries(saved).filter(([, timestamp]) => Date.now() - timestamp < ALERT_DEDUPE_MS));
  } catch {
    return {};
  }
}

function saveAlertHistory() {
  localStorage.setItem(ALERTS_KEY, JSON.stringify(alertedVehicles));
}

function setMonitorMessage(message, active = false) {
  monitorStatus.classList.toggle("is-active", active);
  monitorStatus.lastElementChild.textContent = message;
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

function sendArrivalAlerts(arrivals) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const thresholdSeconds = Number(reminderMinutes.value) * 60;
  const now = Date.now();
  for (const arrival of arrivals) {
    if (arrival.seconds > thresholdSeconds) continue;
    const identity = arrival.vehicle || `${arrival.route}:${arrival.destination}`;
    const key = `${selectedStop.id}:${identity}`;
    if (now - (alertedVehicles[key] ?? 0) < ALERT_DEDUPE_MS) continue;
    alertedVehicles[key] = now;
    new Notification(`Xe tuyến ${arrival.route} sắp tới`, {
      body: `${arrival.vehicle ? `Xe ${arrival.vehicle} · ` : ""}${selectedStop.name} · còn khoảng ${formatMinutes(arrival.seconds)}.`,
      icon: "./icon.svg",
      tag: key,
      renotify: false,
    });
  }
  saveAlertHistory();
}

async function pollArrivals() {
  if (!selectedStop) return;
  try {
    const payload = await fetchJson(`/api/eta?stopId=${encodeURIComponent(selectedStop.id)}`);
    latestArrivals = flattenArrivals(payload, routeInput.value);
    renderArrivals(latestArrivals);
    sendArrivalAlerts(latestArrivals);
    const checkedAt = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date());
    setMonitorMessage(`Đang theo dõi · cập nhật lúc ${checkedAt}`, true);
  } catch (error) {
    setMonitorMessage(`Không lấy được ETA: ${error.message}`);
  }
}

function startMonitoring() {
  if (!selectedStop) return;
  if (pollTimer) clearInterval(pollTimer);
  pollArrivals();
  pollTimer = setInterval(() => {
    if (document.visibilityState === "visible") pollArrivals();
  }, POLL_INTERVAL_MS);
  monitorButton.textContent = "Dừng theo dõi";
  monitorButton.dataset.running = "true";
}

function stopMonitoring() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
  monitorButton.textContent = "Bắt đầu theo dõi";
  monitorButton.dataset.running = "false";
  setMonitorMessage("Đã dừng theo dõi");
}

function selectStop(stop) {
  selectedStop = stop;
  selectedStopLabel.textContent = `${stop.name}${stop.address ? ` · ${stop.address}` : ""} (mã trạm ${stop.id})`;
  monitorButton.disabled = false;
  stopResults.querySelectorAll(".stop-option").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.stopId === stop.id));
  });
  arrivalsContainer.replaceChildren();
  setMonitorMessage("Đã chọn trạm · sẵn sàng theo dõi");
}

function renderStopOptions(stops) {
  stopResults.replaceChildren();
  if (stops.length === 0) {
    stopResults.innerHTML = '<p class="empty-arrivals">Không tìm thấy trạm có tuyến này trong danh sách.</p>';
    return;
  }
  for (const stop of stops.slice(0, 30)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "stop-option";
    button.dataset.stopId = stop.id;
    button.setAttribute("aria-pressed", "false");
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
    stopResults.append(button);
  }
}

searchForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const routeNumber = routeInput.value.trim();
  if (!routeNumber) return;
  stopResults.replaceChildren();
  searchStatus.textContent = "Đang tìm trạm tuyến…";
  monitorButton.disabled = true;
  try {
    const stops = flattenStops(await fetchJson("/api/stops"))
      .filter((stop) => includesRoute(stop.routes, routeNumber))
      .sort((a, b) => a.name.localeCompare(b.name, "vi"));
    renderStopOptions(stops);
    searchStatus.textContent = `Tìm thấy ${stops.length} trạm có tuyến ${routeNumber}.`;
  } catch (error) {
    searchStatus.textContent = `Không thể tải danh sách trạm: ${error.message}. Có thể API đang chặn kết nối từ trình duyệt/mạng của bạn.`;
  }
});

monitorButton.addEventListener("click", () => {
  if (monitorButton.dataset.running === "true") stopMonitoring();
  else startMonitoring();
});

notifyButton.addEventListener("click", async () => {
  if (!("Notification" in window)) {
    setMonitorMessage("Trình duyệt này không hỗ trợ thông báo.");
    return;
  }
  const permission = await Notification.requestPermission();
  if (permission === "granted") {
    notifyButton.textContent = "Đã cho phép thông báo";
    setMonitorMessage("Thông báo đã bật");
    if (latestArrivals.length) sendArrivalAlerts(latestArrivals);
  } else {
    setMonitorMessage("Bạn chưa cho phép thông báo trong trình duyệt.");
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    checkForUpdate();
    if (pollTimer) pollArrivals();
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

checkForUpdate();
setInterval(() => {
  if (document.visibilityState === "visible") checkForUpdate();
}, UPDATE_CHECK_INTERVAL_MS);
