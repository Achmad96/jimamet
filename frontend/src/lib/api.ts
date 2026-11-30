/**
 * Jimamet API Client
 * All requests go through Next.js API routes (proxy) which handle
 * auth tokens via HttpOnly cookies. The browser never sees raw tokens.
 *
 * Includes in-memory request caching with TTL for frequently-accessed data.
 */

// ═══════════════════════════════════════════════════
//  IN-MEMORY REQUEST CACHE
// ═══════════════════════════════════════════════════

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const _cache = new Map<string, CacheEntry<unknown>>();

/** TTLs in milliseconds */
const CACHE_TTL = {
  profile: 5 * 60 * 1000,       // 5 min
  dashboard: 30 * 1000,          // 30s
  coachSessions: 15 * 1000,      // 15s
  foodRecords: 60 * 1000,        // 1 min
} as const;

function cacheGet<T>(key: string): T | null {
  const entry = _cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    _cache.delete(key);
    return null;
  }
  return entry.data as T;
}

function cacheSet(key: string, data: unknown, ttlMs: number) {
  _cache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

function cacheInvalidate(...prefixes: string[]) {
  for (const key of _cache.keys()) {
    if (prefixes.some((p) => key.startsWith(p))) {
      _cache.delete(key);
    }
  }
}

/** Clear all client cache (e.g. on logout) */
function clearApiCache() {
  _cache.clear();
}

// ── Base Fetch Helper ──
// All requests go through the Next.js proxy with explicit portal role isolation
function getPortalRole(): "ahli_gizi" | "user" {
  if (typeof window !== "undefined" && window.location.pathname.startsWith("/ahli-gizi")) {
    return "ahli_gizi";
  }
  return "user";
}

function getPortalHeaders(): Record<string, string> {
  return { "X-Portal-Role": getPortalRole() };
}

async function apiFetch(
  endpoint: string,
  options: RequestInit = {}
): Promise<Response> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...getPortalHeaders(),
    ...(options.headers as Record<string, string>),
  };

  return fetch(`/api/proxy${endpoint}`, {
    ...options,
    headers,
  });
}

// ═══════════════════════════════════════════════════
//  AUTH
// ═══════════════════════════════════════════════════

export async function apiRegister(data: {
  username: string;
  email: string;
  password: string;
  full_name: string;
  age?: number;
  weight?: number;
  height?: number;
  activity_level?: string;
}) {
  const res = await fetch("/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const json = await res.json();
  return { ok: res.ok, data: json };
}

export async function apiLogin(data: { username: string; password: string }) {
  const res = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const json = await res.json();
  if (res.ok) clearApiCache();
  return { ok: res.ok, data: json };
}

export async function apiLogout() {
  const res = await fetch("/api/auth/logout", {
    method: "POST",
    headers: getPortalHeaders(),
  });
  clearApiCache();
  return { ok: res.ok };
}

export async function apiGetMe() {
  const cacheKey = `me:${getPortalRole()}`;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cached = cacheGet<{ ok: boolean; data: any }>(cacheKey);
  if (cached) return cached;

  const res = await fetch("/api/auth/me", {
    headers: getPortalHeaders(),
  });
  const json = await safeJson(res);
  const result = { ok: res.ok, data: json };
  if (res.ok) cacheSet(cacheKey, result, CACHE_TTL.dashboard);
  return result;
}

// ═══════════════════════════════════════════════════
//  USER PROFILE (cached 5 min)
// ═══════════════════════════════════════════════════

export async function apiGetProfile() {
  const cacheKey = "profile";
  const cached = cacheGet<{ ok: boolean; data: unknown }>(cacheKey);
  if (cached) return cached;

  const res = await apiFetch("/profile/");
  const json = await safeJson(res);
  const result = { ok: res.ok, data: json };
  if (res.ok) cacheSet(cacheKey, result, CACHE_TTL.profile);
  return result;
}

export async function apiUpdateProfile(data: Record<string, unknown>) {
  const res = await apiFetch("/profile/update/", {
    method: "PUT",
    body: JSON.stringify(data),
  });
  const json = await safeJson(res);
  // Invalidate profile + dashboard + auth/me caches on successful mutation
  if (res.ok) cacheInvalidate("profile", "dashboard", "me");
  return { ok: res.ok, data: json };
}

// ═══════════════════════════════════════════════════
//  FOOD RECORDS (cached 1 min)
// ═══════════════════════════════════════════════════

export async function apiListFoodRecords(params?: {
  limit?: number;
  offset?: number;
}) {
  const qs = new URLSearchParams();
  if (params?.limit !== undefined) qs.set("limit", String(params.limit));
  if (params?.offset !== undefined) qs.set("offset", String(params.offset));
  const query = qs.toString() ? `?${qs.toString()}` : "";
  const cacheKey = `foodRecords:${query}`;

  if (!query) {
    const cached = cacheGet<{ ok: boolean; data: unknown }>(cacheKey);
    if (cached) return cached;
  }

  const res = await apiFetch(`/food/${query}`);
  const json = await safeJson(res);
  const result = { ok: res.ok, data: json };
  if (res.ok && !query) cacheSet(cacheKey, result, CACHE_TTL.foodRecords);
  return result;
}

export async function apiDeleteFoodRecord(id: string) {
  const res = await apiFetch(`/food/${id}/delete/`, { method: "DELETE" });
  if (res.ok) cacheInvalidate("foodRecords", "dashboard");
  return { ok: res.ok };
}

export async function apiCreateFoodRecord(data: {
  food_name: string;
  calories: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  fiber?: number;
  sugar?: number;
  consumed_at?: string;
  image_url?: string;
}) {
  const res = await apiFetch("/food/create/", {
    method: "POST",
    body: JSON.stringify(data),
  });
  const json = await res.json();
  // Invalidate food + dashboard caches
  cacheInvalidate("foodRecords", "dashboard");
  return { ok: res.ok, data: json };
}

// ═══════════════════════════════════════════════════
//  DASHBOARD SUMMARY (cached 30s)
// ═══════════════════════════════════════════════════

export async function apiDashboardSummary(date?: string) {
  const query = date ? `?date=${date}` : "";
  const cacheKey = `dashboard:${query}`;
  const cached = cacheGet<{ ok: boolean; data: unknown }>(cacheKey);
  if (cached) return cached;

  const res = await apiFetch(`/dashboard/summary/${query}`);
  const json = await safeJson(res);
  const result = { ok: res.ok, data: json };
  if (res.ok) cacheSet(cacheKey, result, CACHE_TTL.dashboard);
  return result;
}

// ═══════════════════════════════════════════════════
//  CONSULTATIONS (Coach → Nutritionist)
// ═══════════════════════════════════════════════════

export async function apiListConsultations() {
  const res = await apiFetch("/consultations/");
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

export async function apiCreateConsultation(coach_message: string) {
  const res = await apiFetch("/consultations/create/", {
    method: "POST",
    body: JSON.stringify({ coach_message }),
  });
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

export async function apiUpdateConsultation(
  id: string,
  data: { status?: string; nutritionist_notes?: string; handled_by?: string }
) {
  const res = await apiFetch(`/consultations/${id}/update/`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

export async function apiDeleteConsultation(id: string) {
  const res = await apiFetch(`/consultations/${id}/delete/`, {
    method: "DELETE",
  });
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

export async function apiGetPatientDetails(consultationId: string) {
  const res = await apiFetch(`/consultations/${consultationId}/patient/`);
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

// ═══════════════════════════════════════════════════
//  CONSULTATION CHAT (User <-> Nutritionist)
// ═══════════════════════════════════════════════════

export async function apiListChat(consultationId: string) {
  const res = await apiFetch(`/consultations/${consultationId}/chat/`);
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

export async function apiSendChat(consultationId: string, message: string) {
  const res = await apiFetch(`/consultations/${consultationId}/chat/send/`, {
    method: "POST",
    body: JSON.stringify({ message }),
  });
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

export async function apiDeleteChat(chatId: string) {
  const res = await apiFetch(`/chat/${chatId}/delete/`, {
    method: "DELETE",
  });
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

// ═══════════════════════════════════════════════════
//  NUTRICOACH AI (Coach Sessions - cached 15s)
// ═══════════════════════════════════════════════════

export async function apiListCoachSessions() {
  const cacheKey = "coachSessions:list";
  const cached = cacheGet<{ ok: boolean; data: unknown }>(cacheKey);
  if (cached) return cached;

  const res = await apiFetch("/coach/sessions/");
  const json = await safeJson(res);
  const result = { ok: res.ok, data: json };
  if (res.ok) cacheSet(cacheKey, result, CACHE_TTL.coachSessions);
  return result;
}

export async function apiCreateCoachSession(title?: string) {
  const res = await apiFetch("/coach/sessions/create/", {
    method: "POST",
    body: JSON.stringify(title ? { title } : {}),
  });
  const json = await safeJson(res);
  cacheInvalidate("coachSessions");
  return { ok: res.ok, data: json };
}

export async function apiGetCoachSession(sessionId: string) {
  const res = await apiFetch(`/coach/sessions/${sessionId}/`);
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

export async function apiDeleteCoachSession(sessionId: string) {
  const res = await apiFetch(`/coach/sessions/${sessionId}/delete/`, {
    method: "DELETE",
  });
  const json = await safeJson(res);
  cacheInvalidate("coachSessions");
  return { ok: res.ok, data: json };
}

export async function apiSendCoachMessage(sessionId: string, message: string) {
  const res = await apiFetch(`/coach/sessions/${sessionId}/chat/`, {
    method: "POST",
    body: JSON.stringify({ message }),
  });
  const json = await safeJson(res);
  // Invalidate session list cache since updated_at changes
  cacheInvalidate("coachSessions");
  return { ok: res.ok, data: json };
}


// ═══════════════════════════════════════════════════
//  FOOD DETECTION (Real-time Vision & Video)
// ═══════════════════════════════════════════════════

export async function apiGetWsToken(): Promise<string | null> {
  // Tickets are single-use and short-lived; always fetch a fresh ticket per connection
  try {
    const res = await apiFetch("/auth/ws-token/");
    if (!res.ok) return null;
    const json = await res.json();
    return json?.ws_token || null;
  } catch {
    return null;
  }
}

export function getWsConsultationUrl(consultationId: string, wsToken?: string | null): string {
  const query = wsToken ? `?ws_token=${encodeURIComponent(wsToken)}` : "";
  if (process.env.NEXT_PUBLIC_WS_URL) {
    return `${process.env.NEXT_PUBLIC_WS_URL.replace(/\/$/, "")}/ws/consultation/${consultationId}/${query}`;
  }
  if (typeof window !== "undefined") {
    const isHttps = window.location.protocol === "https:";
    const host = window.location.hostname || "127.0.0.1";
    const proto = isHttps ? "wss:" : "ws:";
    return `${proto}//${host}:8000/ws/consultation/${consultationId}/${query}`;
  }
  return `ws://127.0.0.1:8000/ws/consultation/${consultationId}/${query}`;
}

export function isDetectWsSupported(): boolean {
  if (process.env.NEXT_PUBLIC_WS_URL) return true;
  if (typeof window !== "undefined") {
    // Local Daphne runs plain ws:// on port 8000; over HTTPS dev mode,
    // use same-origin /api/proxy/detect-frame to avoid Mixed Content / TLS errors.
    return window.location.protocol === "http:";
  }
  return true;
}

export function getWsDetectUrl(wsToken?: string | null): string {
  const query = wsToken ? `?ws_token=${encodeURIComponent(wsToken)}` : "";
  if (process.env.NEXT_PUBLIC_WS_URL) {
    return `${process.env.NEXT_PUBLIC_WS_URL.replace(/\/$/, "")}/ws/detect-stream/${query}`;
  }
  if (typeof window !== "undefined") {
    const isHttps = window.location.protocol === "https:";
    const host = window.location.hostname || "127.0.0.1";
    const proto = isHttps ? "wss:" : "ws:";
    return `${proto}//${host}:8000/ws/detect-stream/${query}`;
  }
  return `ws://127.0.0.1:8000/ws/detect-stream/${query}`;
}

async function safeJson(res: Response) {
  try {
    return await res.json();
  } catch {
    const msg = `Respons server tidak valid (HTTP ${res.status}).`;
    return { status: "error", error: msg, message: msg };
  }
}

export async function apiDetectFood(formData: FormData, fast = false) {
  const res = await fetch(`/api/proxy/detect-food?fast=${fast ? "1" : "0"}`, {
    method: "POST",
    headers: getPortalHeaders(),
    body: formData,
  });
  const json = await safeJson(res);
  return { ok: res.ok, status: res.status, data: json };
}

export async function apiDetectFrame(payload: {
  frame: string;
  conf?: number;
  imgsz?: number;
  fast?: boolean;
}) {
  const res = await apiFetch("/detect-frame/", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  const json = await safeJson(res);
  return { ok: res.ok, status: res.status, data: json };
}

export async function apiDetectVideo(formData: FormData) {
  const res = await fetch("/api/proxy/detect-video", {
    method: "POST",
    headers: getPortalHeaders(),
    body: formData,
  });
  const json = await safeJson(res);
  return { ok: res.ok, status: res.status, data: json };
}
