import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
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
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const djangoRes = await fetch(`${DJANGO_API}/auth/me/`, {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Token ${token}`,
      },
      signal: AbortSignal.timeout(10000),
    });

    if (!djangoRes.ok) {
      const response = NextResponse.json(
        { error: "Token tidak valid." },
        { status: 401 }
      );
      clearAuthCookies(response, portal, request);
      return response;
    }

    const data = await parseJsonSafe(djangoRes);
    if (!data) {
      return NextResponse.json(
        { error: "Respons server tidak valid." },
        { status: 502 }
      );
    }
    return NextResponse.json(data);
  } catch {
    return NextResponse.json(
      { error: "Gagal mengambil data user." },
      { status: 500 }
    );
  }
}
