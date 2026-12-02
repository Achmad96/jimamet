import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  hasValidPortalRoleHeader,
  isSameOriginRequest,
} from "@/lib/proxy-guard.mjs";
import {
  buildProxyClientHeaders,
  clearAuthCookies,
  DJANGO_API,
  readPortalToken,
  resolvePortalRole,
} from "../_cookies";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request) || !hasValidPortalRoleHeader(request)) {
    return NextResponse.json(
      { error: "Permintaan logout lintas origin ditolak." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const cookieStore = await cookies();
    const portal = resolvePortalRole(request);
    const token = readPortalToken(cookieStore, portal);

    if (token) {
      await fetch(`${DJANGO_API}/auth/logout/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...buildProxyClientHeaders(request),
          Authorization: `Token ${token}`,
        },
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      }).catch(() => {
        // Ignore upstream errors so browser cookies are always cleared
      });
    }

    const response = NextResponse.json(
      { success: true },
      { headers: { "Cache-Control": "no-store" } }
    );
    clearAuthCookies(response, portal, request);
    return response;
  } catch {
    return NextResponse.json(
      { error: "Logout gagal." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
