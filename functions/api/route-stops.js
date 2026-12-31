import { proxyEbms } from "../_lib/ebms.js";

export function onRequestGet({ request }) {
  const params = new URL(request.url).searchParams;
  const routeId = params.get("routeId"), varId = params.get("varId");
  if (![routeId, varId].every((value) => /^\d{1,6}$/.test(value ?? ""))) {
    return Response.json(
      { error: "Thiếu hoặc sai mã tuyến." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  return proxyEbms(`/businfo/getstopsbyvar/${routeId}/${varId}`, 3600);
}
