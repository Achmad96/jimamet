import { NextRequest, NextResponse } from "next/server";

/**
 * Next.js Proxy — runs server-side BEFORE any page renders.
 * Enforces authentication and role-based routing via HttpOnly cookies.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const authToken = request.cookies.get("auth_token")?.value;
  const authRole = request.cookies.get("auth_role")?.value;
  const isNutritionist = Boolean(
    authToken?.startsWith("ag_") ||
    authRole === "ahli_gizi" ||
    authRole === "nutritionist"
  );

  const isDashboardRoute = pathname.startsWith("/dashboard");
  const isNutritionistRoute = pathname.startsWith("/ahli-gizi");

  if ((isDashboardRoute || isNutritionistRoute) && !authToken) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  // Enforce role boundaries on protected routes
  if (isNutritionistRoute && !isNutritionist) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }
  if (isDashboardRoute && isNutritionist) {
    return NextResponse.redirect(new URL("/ahli-gizi", request.url));
  }

  // Redirect already-authenticated users away from auth pages
  const isAuthPage = pathname === "/login" || pathname === "/register";
  if (isAuthPage && authToken) {
    const target = isNutritionist ? "/ahli-gizi" : "/dashboard";
    return NextResponse.redirect(new URL(target, request.url));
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
