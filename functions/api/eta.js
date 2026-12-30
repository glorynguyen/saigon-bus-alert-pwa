import { proxyEbms } from "../_lib/ebms.js";

export function onRequestGet({ request }) {
  const stopId = new URL(request.url).searchParams.get("stopId");
  if (!stopId || !/^\d{1,8}$/.test(stopId)) {
    return Response.json(
      { error: "Thiếu hoặc sai mã trạm." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  return proxyEbms(`/prediction/predictbystopid/${stopId}`);
}
