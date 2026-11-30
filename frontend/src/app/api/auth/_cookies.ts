import { NextResponse } from "next/server";

type PortalRole = "ahli_gizi" | "user";

export const DJANGO_API =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";

const USER_TOKEN_COOKIE = "auth_token_user";
const AG_TOKEN_COOKIE = "auth_token_ag";
export const AUTH_ROLE_COOKIE = "auth_role";
const LEGACY_TOKEN_COOKIE = "auth_token";
const AUTH_COOKIE_MAX_AGE = 60 * 60 * 24 * 7;

const AUTH_COOKIE_BASE = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

export async function parseJsonSafe(res: Response) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function normalizeAuthRole(role: unknown): PortalRole {
  return role === "ahli_gizi" || role === "nutritionist" ? "ahli_gizi" : "user";
}

export function resolvePortalRole(request: Request): PortalRole | null {
  const headerRole = request.headers.get("x-portal-role")?.trim();
  if (headerRole === "ahli_gizi" || headerRole === "nutritionist") return "ahli_gizi";
  if (headerRole === "user") return "user";

  const referer = request.headers.get("referer");
  if (referer) {
    try {
      const { pathname } = new URL(referer);
      if (pathname.startsWith("/ahli-gizi")) return "ahli_gizi";
      if (pathname.startsWith("/dashboard")) return "user";
    } catch {}
  }
  return null;
}

interface CookieReader {
  get(name: string): { value: string } | undefined;
}

export function readPortalToken(
  cookieStore: CookieReader,
  portal: PortalRole | null
): string | undefined {
  const legacy = cookieStore.get(LEGACY_TOKEN_COOKIE)?.value;
  const agToken =
    cookieStore.get(AG_TOKEN_COOKIE)?.value ||
    (legacy?.startsWith("ag_") ? legacy : undefined);
  const userToken =
    cookieStore.get(USER_TOKEN_COOKIE)?.value ||
    (legacy && !legacy.startsWith("ag_") ? legacy : undefined);

  if (portal === "ahli_gizi") return agToken;
  if (portal === "user") return userToken;

  const savedRole = cookieStore.get(AUTH_ROLE_COOKIE)?.value;
  if (savedRole === "ahli_gizi" || savedRole === "nutritionist") {
    return agToken || userToken;
  }
  return userToken || agToken;
}

export function setAuthCookies(
  response: NextResponse,
  token: string,
  role: unknown
) {
  const normalized = normalizeAuthRole(role);
  const tokenCookieName =
    normalized === "ahli_gizi" ? AG_TOKEN_COOKIE : USER_TOKEN_COOKIE;

  response.cookies.set({
    ...AUTH_COOKIE_BASE,
    name: tokenCookieName,
    value: token,
    maxAge: AUTH_COOKIE_MAX_AGE,
  });
  response.cookies.set({
    ...AUTH_COOKIE_BASE,
    name: AUTH_ROLE_COOKIE,
    value: normalized,
    maxAge: AUTH_COOKIE_MAX_AGE,
  });
  // Clear legacy shared cookie so old single-role sessions cannot bleed across portals
  response.cookies.set({
    ...AUTH_COOKIE_BASE,
    name: LEGACY_TOKEN_COOKIE,
    value: "",
    maxAge: 0,
  });
}

export function clearAuthCookies(
  response: NextResponse,
  portal: PortalRole | null = null
) {
  if (!portal || portal === "ahli_gizi") {
    response.cookies.set({
      ...AUTH_COOKIE_BASE,
      name: AG_TOKEN_COOKIE,
      value: "",
      maxAge: 0,
    });
  }
  if (!portal || portal === "user") {
    response.cookies.set({
      ...AUTH_COOKIE_BASE,
      name: USER_TOKEN_COOKIE,
      value: "",
      maxAge: 0,
    });
  }
  response.cookies.set({
    ...AUTH_COOKIE_BASE,
    name: LEGACY_TOKEN_COOKIE,
    value: "",
    maxAge: 0,
  });
  if (!portal) {
    response.cookies.set({
      ...AUTH_COOKIE_BASE,
      name: AUTH_ROLE_COOKIE,
      value: "",
      maxAge: 0,
    });
  }
}
