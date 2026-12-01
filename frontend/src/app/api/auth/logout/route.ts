import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  clearAuthCookies,
  DJANGO_API,
  readPortalToken,
  resolvePortalRole,
} from "../_cookies";

export async function POST(request: Request) {
  try {
    const cookieStore = await cookies();
    const portal = resolvePortalRole(request);
    const token = readPortalToken(cookieStore, portal);

    if (token) {
      await fetch(`${DJANGO_API}/auth/logout/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Token ${token}`,
        },
      }).catch(() => {
        // Ignore upstream errors so browser cookies are always cleared
      });
    }

    const response = NextResponse.json({ success: true });
    clearAuthCookies(response, portal, request);
    return response;
  } catch {
    return NextResponse.json({ error: "Logout gagal." }, { status: 500 });
  }
}
