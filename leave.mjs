// Nhắc giờ ra trạm: ước tính thời gian đi bộ từ GPS rồi so với giờ xe đến.
import { fetchJson, flattenArrivals } from "./data.mjs";

const WALK_METERS_PER_MINUTE = 80;
const DETOUR = 1.3; // đường thật dài hơn đường chim bay
const ENABLED_KEY = "saigon-bus-alert-walk";

// seconds: giờ đến của các xe, sớm nhất trước. Chọn xe đầu tiên còn đi bộ kịp.
export function leavePlan(seconds, meters) {
  const walk = ((meters * DETOUR) / WALK_METERS_PER_MINUTE) * 60;
  // Trễ dưới 1 phút vẫn coi là kịp, để GPS nhảy nhẹ không đổi sang chuyến sau.
  const index = seconds.findIndex((value) => value >= walk - 60);
  return { walk, index, spare: index < 0 ? null : seconds[index] - walk };
}

const $ = (selector) => document.querySelector(selector);
let enabled = false;
try { enabled = localStorage.getItem(ENABLED_KEY) === "1"; } catch { /* Mặc định tắt. */ }
let watchId = null;
let position = null;
let problem = "";
let stopKey = "";
let arrivals = [];
let receivedAt = 0;
let fetchedAt = 0;
let alerted = "";

function selectedStop() {
  try { return JSON.parse(localStorage.getItem("saigon-bus-alert-stop")); }
  catch { return null; }
}

async function notify(body) {
  navigator.vibrate?.([400, 200, 400]);
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  try {
    const options = { body, icon: "./icon.svg", tag: "leave-now" };
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration?.active) await registration.showNotification("Đi ngay để kịp xe", options);
    else new Notification("Đi ngay để kịp xe", options);
  } catch (error) {
    console.warn("Không gửi được thông báo:", error);
  }
}

function render(stop) {
  $("#leave-toggle").textContent = enabled ? "Tắt nhắc giờ ra trạm" : "🚶 Nhắc giờ ra trạm";
  const show = (text) => { $("#leave-info").textContent = text; };
  if (!enabled || !stop) return show("");
  if (!Number.isFinite(stop.lat) || !Number.isFinite(stop.lng)) return show("Trạm này không có toạ độ.");
  if (problem) return show(problem);
  if (!position) return show("Đang lấy vị trí của bạn…");
  const meters = Math.hypot((position.latitude - stop.lat) * 110_540, (position.longitude - stop.lng) * 111_320 * Math.cos((stop.lat * Math.PI) / 180));
  if (meters < 60) return show("Bạn đã ở trạm.");
  const age = (Date.now() - receivedAt) / 1000;
  const plan = leavePlan(arrivals.map((arrival) => arrival.seconds - age), meters);
  const walk = `Đi bộ khoảng ${Math.max(1, Math.round(plan.walk / 60))} phút`;
  if (plan.index < 0) return show(`${walk} · chưa có chuyến nào đi kịp.`);
  const bus = plan.index ? "chuyến sau" : "chuyến này";
  if (plan.spare >= 120) return show(`${walk} · ${Math.floor(plan.spare / 60)} phút nữa hãy đi (${bus}).`);
  show(`${walk} · ĐI NGAY để kịp ${bus}.`);
  const key = `${stopKey}:${arrivals[plan.index].vehicle}`;
  if (alerted !== key) {
    alerted = key;
    notify(`${walk} tới ${stop.name}.`);
  }
}

function stopWatching() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = position = null;
  problem = "";
}

async function tick() {
  const running = $("#monitor-button").dataset.running === "true";
  const stop = running ? selectedStop() : null;
  if (!enabled || !stop) {
    stopWatching();
    return render(stop);
  }
  if (!navigator.geolocation) {
    problem = "Trình duyệt này không lấy được vị trí.";
    return render(stop);
  }
  watchId ??= navigator.geolocation.watchPosition(
    ({ coords }) => {
      problem = coords.accuracy > 150 ? "Tín hiệu GPS yếu, chưa tính được." : "";
      position = coords;
      render(selectedStop());
    },
    () => { problem = "Chưa lấy được vị trí. Hãy kiểm tra quyền vị trí."; render(selectedStop()); },
    { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
  );
  const key = `${stop.id}:${stop.routeNumber}`;
  if (key !== stopKey || Date.now() - fetchedAt >= 30_000) {
    if (key !== stopKey) arrivals = [];
    stopKey = key;
    fetchedAt = Date.now();
    try {
      const payload = await fetchJson(`/api/eta?stopId=${encodeURIComponent(stop.id)}`);
      arrivals = flattenArrivals(payload, stop.routeNumber);
      receivedAt = Date.now();
    } catch (error) {
      console.warn("Không lấy được ETA để tính giờ đi bộ:", error);
      arrivals = [];
    }
  }
  render(stop);
}

$("#leave-toggle").addEventListener("click", () => {
  enabled = !enabled;
  try { localStorage.setItem(ENABLED_KEY, enabled ? "1" : "0"); }
  catch (error) { console.warn("Không lưu được lựa chọn:", error); }
  return tick();
});
setInterval(tick, 5_000);
render(null);
