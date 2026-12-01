import { NextResponse } from "next/server";
import {
  isJsonContentType,
  isSameOriginRequest,
  readBoundedJsonObject,
} from "@/lib/proxy-guard.mjs";
import { buildProxyClientHeaders, DJANGO_API, parseJsonSafe, setAuthCookies } from "../_cookies";

const MAX_AUTH_JSON_BYTES = 8192;

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { error: "Permintaan lintas origin ditolak." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (!isJsonContentType(request)) {
    return NextResponse.json(
      { error: "Content-Type harus application/json." },
      { status: 415, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = await readBoundedJsonObject(request, MAX_AUTH_JSON_BYTES);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.error },
      { status: parsed.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const djangoRes = await fetch(`${DJANGO_API}/auth/login/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...buildProxyClientHeaders(request),
      },
      body: JSON.stringify(parsed.data),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });

    const data = await parseJsonSafe(djangoRes);

    if (!djangoRes.ok || !data) {
      return NextResponse.json(
        { error: data?.error || data?.detail || "Login gagal." },
        {
          status: djangoRes.ok ? 502 : djangoRes.status,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }

    if (typeof data.token !== "string" || !data.token) {
      return NextResponse.json(
        { error: "Respons autentikasi tidak valid." },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }

    const response = NextResponse.json(
      {
        success: true,
        user: data.user,
        role: data.role,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
    setAuthCookies(response, data.token, data.role, request);
    return response;
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "TimeoutError";
    return NextResponse.json(
      { error: isTimeout ? "Permintaan login melebihi batas waktu." : "Tidak dapat terhubung ke server." },
      { status: isTimeout ? 504 : 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
