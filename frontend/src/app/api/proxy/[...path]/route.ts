import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { isAllowedProxyPath } from "@/lib/proxy-guard.mjs";

const DJANGO_API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";

/**
 * Catch-all proxy route.
 * Forwards allowlisted requests from /api/proxy/[...path] -> Django /api/[...path]
 * Streams request bodies without buffering 25MB uploads in RAM and enforces timeouts.
 */
async function handler(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  try {
    const { path } = await params;
    if (!isAllowedProxyPath(path)) {
      return NextResponse.json({ error: "Forbidden proxy path." }, { status: 403 });
    }

    const cookieStore = await cookies();
    const token = cookieStore.get("auth_token")?.value;

    const djangoPath = path.join("/");
    const url = new URL(request.url);
    const queryString = url.search;
    const targetUrl = `${DJANGO_API}/${djangoPath}/${queryString}`;

    const headers: Record<string, string> = {};
    const contentType = request.headers.get("content-type");
    if (contentType) {
      headers["Content-Type"] = contentType;
    }
    if (token) {
      headers["Authorization"] = `Token ${token}`;
    }

    const hasBody = ["POST", "PUT", "PATCH"].includes(request.method) && request.body !== null;
    const timeoutMs = path[0] === "detect-video" ? 90000 : 30000;
    const isMultipart = contentType?.toLowerCase().includes("multipart/form-data") ?? false;
    const contentLength = request.headers.get("content-length");

    let forwardBody: BodyInit | undefined;
    let useDuplex = false;
    if (hasBody) {
      if (isMultipart && contentLength) {
        // Stream large multipart uploads with explicit Content-Length so Daphne/ASGI reads full body
        headers["Content-Length"] = contentLength;
        forwardBody = request.body;
        useDuplex = true;
      } else {
        // Buffer JSON/small bodies so undici sends exact Content-Length instead of chunked encoding
        // (Daphne/DRF drops body on chunked requests lacking Content-Length)
        const buf = await request.arrayBuffer();
        forwardBody = buf;
        headers["Content-Length"] = String(buf.byteLength);
      }
    }

    const fetchOptions: RequestInit & { duplex?: "half" } = {
      method: request.method,
      headers,
      signal: AbortSignal.timeout(timeoutMs),
      ...(forwardBody !== undefined
        ? { body: forwardBody, ...(useDuplex ? { duplex: "half" as const } : {}) }
        : {}),
    };

    const djangoRes = await fetch(targetUrl, fetchOptions);

    if (djangoRes.status === 401) {
      const response = NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      response.cookies.set({
        name: "auth_token",
        value: "",
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 0,
      });
      response.cookies.set({
        name: "auth_role",
        value: "",
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 0,
      });
      return response;
    }

    if (djangoRes.status === 204) {
      return new NextResponse(null, { status: 204 });
    }

    const rawText = await djangoRes.text();
    if (!rawText) {
      return new NextResponse(null, { status: djangoRes.status });
    }
    try {
      const data = JSON.parse(rawText);
      return NextResponse.json(data, { status: djangoRes.status });
    } catch {
      return NextResponse.json(
        { error: "Upstream response was not JSON." },
        { status: djangoRes.status >= 400 ? djangoRes.status : 502 }
      );
    }
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "TimeoutError";
    return NextResponse.json(
      { error: isTimeout ? "Permintaan melebihi batas waktu." : "Tidak dapat terhubung ke server." },
      { status: isTimeout ? 504 : 502 }
    );
  }
}

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
