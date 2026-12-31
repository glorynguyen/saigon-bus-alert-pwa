// DOM, Leaflet và API giả, vừa đủ để chạy app.mjs trong Node mà không cần thư viện.
class Element {
  children = []; dataset = {}; style = {}; attributes = {}; listeners = {};
  className = ""; value = ""; disabled = false; hidden = false; text = "";
  classList = { toggle() {} };
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.text = ""; this.children = nodes; }
  set textContent(value) { this.replaceChildren(); this.text = String(value); }
  get textContent() { return this.text + this.children.map((child) => child.textContent).join(""); }
  set innerHTML(value) { this.textContent = value.replace(/<[^>]*>/g, ""); }
  get lastElementChild() { return this.children.at(-1); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener(type, listener) { this.listeners[type] = listener; }
  descendants() { return this.children.flatMap((child) => [child, ...child.descendants()]); }
}

export const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const stop = (id, name) => ({ StopId: id, Name: name, Routes: "20", Lat: 10.015, Lng: 106 });
let run = 0;

export async function startApp({ storage = {}, api = {} } = {}) {
  const elements = {};
  const element = (id) => (elements[id] ??= new Element());
  element("route-number").value = "20";
  element("reminder-minutes").value = "3";
  element("monitor-button").disabled = true;
  element("monitor-status").append(new Element());

  const calls = [], notifications = [], markers = [];
  const layer = () => {
    const self = { addTo: () => self, bindTooltip: () => self, bindPopup: () => self, on: () => self, remove() {}, clearLayers() {}, setView() {}, fitBounds() {}, invalidateSize() {} };
    return self;
  };
  const L = { map: layer, tileLayer: layer, layerGroup: layer, polyline: layer, circleMarker: layer, divIcon: () => ({}), latLngBounds: (points) => points, marker: (position) => (markers.push(position), layer()) };

  const responses = {
    "/api/route-stops": (url) => (url.searchParams.get("varId") === "83" ? [stop(35, "Bến xe Sài Gòn")] : [stop(1142, "Chùa Pháp Võ"), stop(1144, "Agribank")]),
    "/api/path": () => ({ lat: [10, 10.01, 10.02], lng: [106, 106, 106] }),
    "/api/eta": () => [{ r: 42, v: 84, rNo: "20", arrs: [{ d: 552.5, t: 80, v: "51B27888" }] }],
    "/api/routes": () => [{ RouteId: 18, RouteNo: "110" }],
    "/api/vars": () => [{ RouteVarId: 1, StartStop: "Hiệp Phước", EndStop: "Phước Lộc" }],
    "/api/stops": () => [stop(7, "Trạm trong danh mục")],
    "/version.json": () => ({ version: "1.0.0" }),
    ...api,
  };

  const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  define("document", {
    visibilityState: "visible",
    addEventListener() {},
    createElement: () => new Element(),
    querySelector: (selector) => (selector.startsWith("meta") ? { content: "1.0.0" } : element(selector.slice(1))),
    querySelectorAll: (selector) => {
      const names = selector.split(",").map((part) => part.trim().slice(1));
      return Object.values(elements).flatMap((item) => item.descendants()).filter((item) => names.includes(item.className));
    },
  });
  // Như Chrome trên Android: quyền đã cấp nhưng không cho gọi new Notification().
  const Notification = class { static permission = "granted"; constructor() { throw new TypeError("Illegal constructor"); } };
  define("Notification", Notification);
  define("L", L);
  define("window", { L, Notification });
  define("location", { protocol: "https:", reload() {} });
  define("navigator", { serviceWorker: { register: async () => ({}), getRegistration: async () => ({ active: {}, showNotification: async (title, options) => notifications.push({ title, ...options }) }) } });
  define("localStorage", { getItem: (key) => storage[key] ?? null, setItem: (key, value) => { storage[key] = String(value); } });
  define("requestAnimationFrame", () => 0);
  define("setInterval", () => 1);
  define("clearInterval", () => {});
  define("fetch", async (input) => {
    const url = new URL(input, "https://app.test/");
    calls.push(url.pathname + url.search);
    const body = responses[url.pathname](url);
    return body instanceof Response ? body : Response.json(body);
  });

  await import(`../../app.mjs?run=${++run}`);
  await settle();

  const fire = async (target, type = "click") => {
    await target.listeners[type]?.({ preventDefault() {}, stopPropagation() {} });
    await settle();
  };
  return {
    element, calls, notifications, markers, storage, responses, fire,
    stops: () => element("route20-stops").descendants().filter((item) => item.className === "route-stop"),
    status: () => element("monitor-status").lastElementChild.textContent,
    search: async (routeNumber) => {
      element("route-number").value = routeNumber;
      await fire(element("search-form"), "submit");
    },
  };
}
