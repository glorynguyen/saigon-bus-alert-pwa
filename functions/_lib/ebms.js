const EBMS_BASE_URL = "https://apicms.ebms.vn";

const responseHeaders = {
  "Cache-Control": "no-store",
  "Content-Type": "application/json; charset=utf-8",
};

export async function proxyEbms(path, cacheSeconds = 20) {
  try {
    const upstream = await fetch(`${EBMS_BASE_URL}${path}`, {
      headers: {
        Accept: "application/json",
        Origin: "https://buyttphcm.com.vn",
        Referer: "https://buyttphcm.com.vn/",
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (!upstream.ok) {
      return Response.json(
        { error: `EBMS trả về HTTP ${upstream.status}` },
        { status: 502, headers: responseHeaders },
      );
    }

    const body = await upstream.text();
    // Trang chặn của WAF thường là HTML với HTTP 200.
    if (!/^\s*[\[{]/.test(body)) {
      return Response.json(
        { error: "EBMS trả về dữ liệu không phải JSON (có thể đang chặn kết nối)." },
        { status: 502, headers: responseHeaders },
      );
    }

    return new Response(body, {
      headers: {
        ...responseHeaders,
        "Cache-Control": `public, max-age=${cacheSeconds}`,
      },
    });
  } catch (error) {
    console.error("EBMS proxy request failed:", error);
    return Response.json(
      { error: "Cloudflare không kết nối được tới máy chủ EBMS." },
      { status: 502, headers: responseHeaders },
    );
  }
}
