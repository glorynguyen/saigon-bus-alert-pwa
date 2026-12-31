import { proxyEbms } from "../_lib/ebms.js";

export function onRequestGet({ request }) {
  const routeId = new URL(request.url).searchParams.get("routeId");
  if (!/^\d{1,6}$/.test(routeId ?? "")) {
    return Response.json(
      { error: "Thiếu hoặc sai mã tuyến." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  return proxyEbms(`/businfo/getvarsbyroute/${routeId}`, 3600);
}
