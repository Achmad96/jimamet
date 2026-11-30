import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_ROLE_COOKIE,
  readPortalToken,
} from "@/app/api/auth/_cookies";

/**
 * Next.js Proxy - runs server-side BEFORE any page renders.
 * Enforces role-isolated authentication via per-portal HttpOnly cookies.
 */
export function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const userToken = readPortalToken(request.cookies, "user");
  const agToken = readPortalToken(request.cookies, "ahli_gizi");
  const lastRole = request.cookies.get(AUTH_ROLE_COOKIE)?.value;

  const isDashboardRoute = pathname.startsWith("/dashboard");
  const isNutritionistRoute = pathname.startsWith("/ahli-gizi");

  if (isNutritionistRoute && !agToken) {
    return NextResponse.redirect(new URL("/login?role=ahli_gizi", request.url));
  }
  if (isDashboardRoute && !userToken) {
    return NextResponse.redirect(new URL("/login?role=user", request.url));
  }

  // Redirect already-authenticated users away from auth pages unless explicitly switching portals
  const isAuthPage = pathname === "/login" || pathname === "/register";
  const requestedRole = searchParams.get("role");
  if (isAuthPage && !requestedRole) {
    if (lastRole === "ahli_gizi" && agToken) {
      return NextResponse.redirect(new URL("/ahli-gizi", request.url));
    }
    if (userToken) {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
    if (agToken) {
      return NextResponse.redirect(new URL("/ahli-gizi", request.url));
    }
  } else if (isAuthPage && requestedRole === "ahli_gizi" && agToken) {
    return NextResponse.redirect(new URL("/ahli-gizi", request.url));
  } else if (isAuthPage && requestedRole === "user" && userToken) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/ahli-gizi/:path*",
    "/login",
    "/register",
  ],
};
