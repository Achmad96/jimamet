import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  buildProxyClientHeaders,
  clearAuthCookies,
  DJANGO_API,
  parseJsonSafe,
  readPortalToken,
  resolvePortalRole,
} from "../_cookies";

export async function GET(request: Request) {
  try {
    const cookieStore = await cookies();
    const portal = resolvePortalRole(request);
    const token = readPortalToken(cookieStore, portal);

    if (!token) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const djangoRes = await fetch(`${DJANGO_API}/auth/me/`, {
      headers: {
        "Content-Type": "application/json",
        ...buildProxyClientHeaders(request),
        Authorization: `Token ${token}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });

    if (djangoRes.status === 401) {
      const response = NextResponse.json(
        { error: "Token tidak valid." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
      clearAuthCookies(response, portal, request);
      return response;
    }

    if (!djangoRes.ok) {
      const errData = await parseJsonSafe(djangoRes);
      return NextResponse.json(
        { error: errData?.error || errData?.detail || "Gagal memverifikasi sesi." },
        { status: djangoRes.status, headers: { "Cache-Control": "no-store" } }
      );
    }

    const data = await parseJsonSafe(djangoRes);
    if (!data) {
      return NextResponse.json(
        { error: "Respons server tidak valid." },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json(
      { error: "Gagal mengambil data user." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
