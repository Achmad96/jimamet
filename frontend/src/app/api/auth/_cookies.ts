import { NextResponse } from "next/server";
import { shouldUseSecureCookie } from "@/lib/proxy-guard.mjs";

type PortalRole = "ahli_gizi" | "user";

// Prefer runtime server-only INTERNAL_API_URL so VPS deploys don't bake localhost at build time
export const DJANGO_API = (
  process.env.INTERNAL_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "http://127.0.0.1:8000/api"
)
  .trim()
  .replace(/\/$/, "");

const USER_TOKEN_COOKIE = "auth_token_user";
const AG_TOKEN_COOKIE = "auth_token_ag";
export const AUTH_ROLE_COOKIE = "auth_role";
const LEGACY_TOKEN_COOKIE = "auth_token";
const AUTH_COOKIE_MAX_AGE = 60 * 60 * 24 * 7;

function getAuthCookieBase(request?: Request) {
  return {
    httpOnly: true,
    secure: shouldUseSecureCookie(request),
    sameSite: "lax" as const,
    path: "/",
  };
}

export function buildProxyClientHeaders(request: Request): Record<string, string> {
  const headers: Record<string, string> = {};
  const rawXff = request.headers.get("x-forwarded-for");
  // Take rightmost XFF entry (appended by Nginx/reverse proxy) so clients cannot spoof left-hand IPs
  const clientIp =
    rawXff?.split(",").at(-1)?.trim() ||
    request.headers.get("cf-connecting-ip")?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "";
  if (clientIp) {
    headers["X-Forwarded-For"] = clientIp;
  }
  const secret = process.env.TRUSTED_PROXY_SECRET?.trim();
  if (secret) {
    headers["X-Proxy-Secret"] = secret;
  }
  return headers;
}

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
  role: unknown,
  request?: Request
) {
  const cookieBase = getAuthCookieBase(request);
  const normalized = normalizeAuthRole(role);
  const tokenCookieName =
    normalized === "ahli_gizi" ? AG_TOKEN_COOKIE : USER_TOKEN_COOKIE;

  response.cookies.set({
    ...cookieBase,
    name: tokenCookieName,
    value: token,
    maxAge: AUTH_COOKIE_MAX_AGE,
  });
  response.cookies.set({
    ...cookieBase,
    name: AUTH_ROLE_COOKIE,
    value: normalized,
    maxAge: AUTH_COOKIE_MAX_AGE,
  });
  // Clear legacy shared cookie so old single-role sessions cannot bleed across portals
  response.cookies.set({
    ...cookieBase,
    name: LEGACY_TOKEN_COOKIE,
    value: "",
    maxAge: 0,
  });
}

export function clearAuthCookies(
  response: NextResponse,
  portal: PortalRole | null = null,
  request?: Request
) {
  const cookieBase = getAuthCookieBase(request);
  if (!portal || portal === "ahli_gizi") {
    response.cookies.set({
      ...cookieBase,
      name: AG_TOKEN_COOKIE,
      value: "",
      maxAge: 0,
    });
  }
  if (!portal || portal === "user") {
    response.cookies.set({
      ...cookieBase,
      name: USER_TOKEN_COOKIE,
      value: "",
      maxAge: 0,
    });
  }
  response.cookies.set({
    ...cookieBase,
    name: LEGACY_TOKEN_COOKIE,
    value: "",
    maxAge: 0,
  });
  if (!portal) {
    response.cookies.set({
      ...cookieBase,
      name: AUTH_ROLE_COOKIE,
      value: "",
      maxAge: 0,
    });
  }
}
