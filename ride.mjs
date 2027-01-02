// Nhắc xuống xe: sau khi bấm "Đã lên xe", theo GPS dọc các trạm tới trạm xuống.
import { fetchJson, flattenStops, normalizeRoute } from "./data.mjs";

const PREPARE_STOPS = 2;
const ARRIVE_METERS = 300;
const MAX_OFFSET_METERS = 250;
const DESTINATIONS_KEY = "saigon-bus-alert-destinations";

// stops bắt đầu ở trạm lên và kết thúc ở trạm xuống; fromIndex là trạm đã qua gần nhất.
export function rideProgress(stops, position, fromIndex = 0) {
  const mx = 111_320 * Math.cos((position.lat * Math.PI) / 180);
  const points = stops.map((stop) => [(stop.lng - position.lng) * mx, (stop.lat - position.lat) * 110_540]);
  const along = [0];
  for (let i = 1; i < points.length; i++) {
    along.push(along[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  }
  const search = (first, last) => {
    let best = null;
    for (let i = Math.max(1, first); i <= Math.min(points.length - 1, last); i++) {
      const [ax, ay] = points[i - 1];
      const dx = points[i][0] - ax, dy = points[i][1] - ay, length = Math.hypot(dx, dy);
      const t = length ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (length * length))) : 0;
      const offset = Math.hypot(ax + t * dx, ay + t * dy);
      if (!best || offset < best.offset) best = { offset, at: along[i - 1] + t * length };
    }
    return best;
  };
  // Tìm gần chỗ đang đứng trước, để đường vòng lại không làm nhảy cóc.
  let match = search(fromIndex, fromIndex + 5);
  if (!match || match.offset > MAX_OFFSET_METERS) match = search(fromIndex + 1, points.length - 1);
  if (!match || match.offset > MAX_OFFSET_METERS) return null;
  const passed = along.findLastIndex((distance) => distance <= match.at + 40);
  return { passed, stopsLeft: points.length - 1 - passed, metersLeft: Math.round(along.at(-1) - match.at) };
}

const $ = (selector) => document.querySelector(selector);
const rideScreen = $("#ride-screen");
let ride = null;
let ahead = [];
let destinationKey = "";
let opening = 0;
let watchId = null;
let gpsTimer = null;
let wakeLock = null;
let audio = null;
let lastFixAt = 0;

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); }
  catch { return null; }
}

function show(title, count, detail) {
  $("#ride-title").textContent = title;
  $("#ride-count").textContent = count;
  $("#ride-detail").textContent = detail;
}

async function keepAwake() {
  if (!ride || wakeLock || !navigator.wakeLock || document.visibilityState !== "visible") return;
  try {
    const lock = await navigator.wakeLock.request("screen");
    if (!ride || wakeLock) return void (await lock.release());
    wakeLock = lock;
    lock.addEventListener("release", () => { if (wakeLock === lock) wakeLock = null; });
  } catch (error) {
    console.warn("Không giữ được màn hình sáng:", error);
  }
}

// AudioContext phải được tạo ngay trong lúc người dùng bấm thì mới phát được tiếng.
function prepareSound() {
  const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!Context) return;
  audio ??= new Context();
  audio.resume?.();
}

function beep(times) {
  if (!audio) return;
  for (let i = 0; i < times; i++) {
    const tone = audio.createOscillator();
    tone.frequency.value = 880;
    tone.connect(audio.destination);
    tone.start(audio.currentTime + i * 0.5);
    tone.stop(audio.currentTime + i * 0.5 + 0.3);
  }
}

async function alarm(title, body, times) {
  navigator.vibrate?.(Array(times).fill([500, 200]).flat());
  beep(times);
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration?.active) await registration.showNotification(title, { body, icon: "./icon.svg", tag: title });
    else new Notification(title, { body, icon: "./icon.svg", tag: title });
  } catch (error) {
    console.warn("Không gửi được thông báo:", error);
  }
}

function onPosition({ coords }) {
  if (!ride) return;
  const destination = ride.stops.at(-1).name;
  if (coords.accuracy > 150) {
    $("#ride-detail").textContent = "Tín hiệu GPS yếu, hãy tự để ý trạm.";
    return;
  }
  const progress = rideProgress(ride.stops, { lat: coords.latitude, lng: coords.longitude }, ride.passed);
  if (!progress) {
    $("#ride-detail").textContent = "Vị trí của bạn chưa khớp với tuyến.";
    return;
  }
  lastFixAt = Date.now();
  ride.passed = Math.max(ride.passed, progress.passed);
  $("#ride-count").textContent = progress.stopsLeft ? `${progress.stopsLeft} trạm` : "Tới nơi";
  $("#ride-detail").textContent = `còn khoảng ${progress.metersLeft} m`;
  if (!ride.arrived && progress.metersLeft <= ARRIVE_METERS) {
    ride.arrived = ride.prepared = true;
    $("#ride-title").textContent = `Xuống xe: ${destination}`;
    alarm("Xuống xe ngay", destination, 5);
  } else if (!ride.prepared && progress.stopsLeft <= PREPARE_STOPS) {
    ride.prepared = true;
    $("#ride-title").textContent = `Chuẩn bị xuống: ${destination}`;
    alarm("Chuẩn bị xuống", `${destination} · còn ${progress.stopsLeft} trạm`, 2);
  }
}

function onPositionError(error) {
  $("#ride-detail").textContent = error.code === 1
    ? "Bạn chưa cho phép dùng vị trí nên app không nhắc được."
    : "Chưa lấy được vị trí, hãy tự để ý trạm.";
}

function stopTracking() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  if (gpsTimer) clearInterval(gpsTimer);
  watchId = gpsTimer = null;
  wakeLock?.release().catch((error) => console.warn("Không nhả được màn hình:", error));
  wakeLock = null;
  ride = null;
}

function choose(index) {
  prepareSound();
  stopTracking();
  ride = { stops: ahead.slice(0, index + 1), passed: 0, prepared: false, arrived: false };
  try { localStorage.setItem(DESTINATIONS_KEY, JSON.stringify({ ...read(DESTINATIONS_KEY), [destinationKey]: ahead[index].id })); }
  catch (error) { console.warn("Không lưu được trạm xuống:", error); }
  $("#ride-stops").replaceChildren();
  $("#ride-change").hidden = false;
  show(`Xuống tại: ${ahead[index].name}`, `${index} trạm`, "Đang lấy vị trí…");
  if (!navigator.geolocation) {
    $("#ride-detail").textContent = "Trình duyệt này không lấy được vị trí.";
    return;
  }
  lastFixAt = Date.now();
  watchId = navigator.geolocation.watchPosition(onPosition, onPositionError, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30_000 });
  gpsTimer = setInterval(() => {
    if (Date.now() - lastFixAt > 60_000) $("#ride-detail").textContent = "Mất tín hiệu GPS, hãy tự để ý trạm.";
  }, 10_000);
  keepAwake();
}

function showPicker() {
  stopTracking();
  $("#ride-change").hidden = true;
  show("Bạn xuống ở đâu?", "", "");
  $("#ride-stops").replaceChildren(...ahead.slice(1).map((stop, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "stop-option";
    button.textContent = `${i + 1}. ${stop.name}`;
    button.addEventListener("click", () => choose(i + 1));
    return button;
  }));
}

async function openRide() {
  prepareSound();
  const run = ++opening;
  const stop = read("saigon-bus-alert-stop");
  const view = read("saigon-bus-alert-route");
  ahead = [];
  rideScreen.hidden = false;
  $("#ride-change").hidden = true;
  $("#ride-stops").replaceChildren();
  show("Bạn xuống ở đâu?", "", "Đang tải các trạm phía trước…");
  try {
    if (!stop || !view || normalizeRoute(view.route.number) !== normalizeRoute(stop.routeNumber)) {
      throw new Error("Trạm lên không thuộc tuyến đang xem");
    }
    const stops = flattenStops(await fetchJson(`/api/route-stops?routeId=${view.route.id}&varId=${view.varId}`))
      .filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lng));
    if (run !== opening) return;
    const start = stops.findIndex((item) => item.id === String(stop.id));
    if (start < 0 || start === stops.length - 1) throw new Error("Không thấy trạm nào phía trước trạm bạn lên");
    ahead = stops.slice(start);
    destinationKey = `${view.route.id}/${view.varId}/${stop.id}`;
    // Đã từng chọn trạm xuống từ trạm này thì dùng lại luôn.
    const saved = ahead.findIndex((item) => item.id === read(DESTINATIONS_KEY)?.[destinationKey]);
    if (saved > 0) choose(saved);
    else showPicker();
  } catch (error) {
    if (run === opening) show("Không nhắc xuống được", "", error.message);
  }
}

function endRide() {
  opening += 1;
  stopTracking();
  rideScreen.hidden = true;
}

$("#wait-boarded").addEventListener("click", openRide);
$("#ride-change").addEventListener("click", showPicker);
$("#ride-end").addEventListener("click", endRide);
document.addEventListener("visibilitychange", keepAwake);
