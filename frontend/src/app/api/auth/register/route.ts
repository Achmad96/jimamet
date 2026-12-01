import { NextResponse } from "next/server";
import { buildProxyClientHeaders, DJANGO_API, parseJsonSafe, setAuthCookies } from "../_cookies";

export async function POST(request: Request) {
  try {
    const body = await request.json();

    const djangoRes = await fetch(`${DJANGO_API}/auth/register/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...buildProxyClientHeaders(request),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });

    const data = await parseJsonSafe(djangoRes);

    if (!djangoRes.ok || !data) {
      return NextResponse.json(
        { error: data?.error || data?.detail || "Registrasi gagal." },
        { status: djangoRes.ok ? 502 : djangoRes.status }
      );
    }

    const response = NextResponse.json({
      success: true,
      user: data.user,
      role: data.role || "user",
    });

    if (data.token) {
      setAuthCookies(response, data.token, data.role, request);
    }

    return response;
  } catch {
    return NextResponse.json(
      { error: "Tidak dapat terhubung ke server." },
      { status: 502 }
    );
  }
}
