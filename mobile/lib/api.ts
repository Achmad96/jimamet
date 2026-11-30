/**
 * Jimamet Mobile API Client (React Native / Expo)
 * 1:1 Parity with Web API client, adapted with SecureStore for token management.
 */

import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import Constants from 'expo-constants';

const TOKEN_KEY = 'jimamet_auth_token';

// Production builds should set EXPO_PUBLIC_API_URL (https://...) & EXPO_PUBLIC_WS_URL (wss://...)
const envApiUrl = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/$/, '');
const envWsUrl = process.env.EXPO_PUBLIC_WS_URL?.trim().replace(/\/$/, '');

// Automatically detect host IP from Expo Metro bundler or EXPO_PUBLIC_API_HOST env var (local dev)
const envHost = process.env.EXPO_PUBLIC_API_HOST?.trim();
const detectedExpoHost =
  Constants.expoConfig?.hostUri?.split(':')[0] ||
  (Constants as any)?.manifest2?.extra?.expoGo?.debuggerHost?.split(':')[0] ||
  (Constants as any)?.manifest?.debuggerHost?.split(':')[0] ||
  Constants.experienceUrl?.split('://')[1]?.split(':')[0]?.split('/')[0];

export const HOST_CANDIDATES = Array.from(
  new Set(
    [
      envHost,
      detectedExpoHost,
      '10.0.2.2',
      '127.0.0.1',
    ].filter(Boolean)
  )
) as string[];

let activeHost = envHost || detectedExpoHost || '127.0.0.1';

// Screen cache reset listeners registered by tab screens so logout clears all in-memory user data
const logoutResetListeners = new Set<() => void>();
export function registerCacheReset(fn: () => void) {
  logoutResetListeners.add(fn);
}
function clearMobileCache() {
  logoutResetListeners.forEach((fn) => {
    try { fn(); } catch {}
  });
}

// Unauthorized (401) listeners registered by root layout to bounce expired/revoked sessions to login
const unauthorizedListeners = new Set<() => void>();
export function onUnauthorized(fn: () => void) {
  unauthorizedListeners.add(fn);
  return () => {
    unauthorizedListeners.delete(fn);
  };
}
async function handleUnauthorizedResponse(endpoint: string, res: Response): Promise<Response> {
  if (
    res.status === 401 &&
    !endpoint.startsWith('/auth/login') &&
    !endpoint.startsWith('/auth/register')
  ) {
    await removeAuthToken();
    clearMobileCache();
    unauthorizedListeners.forEach((fn) => {
      try { fn(); } catch {}
    });
  }
  return res;
}

export function getActiveHost() {
  return Platform.OS === 'web' ? '127.0.0.1' : activeHost;
}

export function setActiveHost(newHost: string) {
  if (newHost && newHost.trim()) {
    activeHost = newHost.trim().replace(/^https?:\/\//, '').replace(/:8000.*$/, '').replace(/\/.*$/, '');
  }
}

export function getApiBaseUrl() {
  if (envApiUrl) return envApiUrl;
  return `http://${getActiveHost()}:8000/api`;
}

function getWsBaseUrl() {
  if (envWsUrl) return envWsUrl;
  if (envApiUrl) {
    return envApiUrl.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:').replace(/\/api$/, '');
  }
  return `ws://${getActiveHost()}:8000`;
}

// ═══════════════════════════════════════════════════
//  TOKEN MANAGEMENT
// ═══════════════════════════════════════════════════

let memoryToken: string | null = null;

export async function getAuthToken(): Promise<string | null> {
  if (memoryToken) return memoryToken;
  try {
    const stored = await SecureStore.getItemAsync(TOKEN_KEY);
    if (stored) memoryToken = stored;
    return stored;
  } catch {
    return null;
  }
}

async function setAuthToken(token: string): Promise<void> {
  memoryToken = token;
  try {
    await SecureStore.setItemAsync(TOKEN_KEY, token);
  } catch (e) {
    console.warn('SecureStore setItem failed:', e);
  }
}

async function removeAuthToken(): Promise<void> {
  memoryToken = null;
  try {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  } catch (e) {
    console.warn('SecureStore deleteItem failed:', e);
  }
}

// ── Base Fetch Helper ──
async function apiFetch(endpoint: string, options: RequestInit = {}): Promise<Response> {
  const token = await getAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Token ${token}` } : {}),
    ...(options.headers as Record<string, string>),
  };

  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;

  const isChat = cleanEndpoint.includes('/chat');
  const isDetect = cleanEndpoint.includes('detect');
  // AI chat can fall back across providers (9Router -> Gemini/OpenRouter), so give it extra budget
  const timeoutMs = isChat ? 45000 : isDetect ? 35000 : 4000;

  // If an explicit HTTPS/production API URL is configured, use it directly without cleartext LAN fallback
  if (envApiUrl) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${envApiUrl}${cleanEndpoint}`, {
        ...options,
        headers,
        signal: controller.signal,
      });
      return await handleUnauthorizedResponse(cleanEndpoint, res);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  if (Platform.OS === 'web') {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`http://127.0.0.1:8000/api${cleanEndpoint}`, {
        ...options,
        headers,
        signal: controller.signal,
      });
      return await handleUnauthorizedResponse(cleanEndpoint, res);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  // Try activeHost first with full timeout; fallback probes stay fast (2s) so UI never freezes for 75s
  const hostsToTry = [activeHost, ...HOST_CANDIDATES.filter((h) => h !== activeHost)];
  for (let i = 0; i < hostsToTry.length; i++) {
    const host = hostsToTry[i];
    const attemptTimeout = i === 0 ? timeoutMs : Math.min(timeoutMs, 2000);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), attemptTimeout);
    const targetUrl = `http://${host}:8000/api${cleanEndpoint}`;

    try {
      const res = await fetch(targetUrl, {
        ...options,
        headers,
        signal: controller.signal,
      });
      activeHost = host;
      clearTimeout(timeoutId);
      return await handleUnauthorizedResponse(cleanEndpoint, res);
    } catch {
      clearTimeout(timeoutId);
    }
  }

  return {
    ok: false,
    status: 503,
    json: async () => ({ error: 'Koneksi ke server gagal. Pastikan terhubung ke Wi-Fi / Hotspot PC.' }),
  } as Response;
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
  goal?: string;
}) {
  const res = await apiFetch('/auth/register/', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  const json = await res.json();
  if (res.ok && json.token) {
    await setAuthToken(json.token);
  }
  return { ok: res.ok, data: json };
}

export async function apiLogin(data: { username: string; password: string }) {
  const res = await apiFetch('/auth/login/', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  const json = await res.json();
  if (res.ok && json.token) {
    await setAuthToken(json.token);
  }
  return { ok: res.ok, data: json };
}

export async function apiLogout() {
  await apiFetch('/auth/logout/', { method: 'POST' });
  await removeAuthToken();
  clearMobileCache();
  return { ok: true };
}

export async function apiGetMe() {
  const token = await getAuthToken();
  if (!token) return { ok: false, data: null };
  const res = await apiFetch('/auth/me/');
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

// ═══════════════════════════════════════════════════
//  USER PROFILE
// ═══════════════════════════════════════════════════

export async function apiGetProfile() {
  const res = await apiFetch('/profile/');
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

export async function apiUpdateProfile(data: Record<string, unknown>) {
  const res = await apiFetch('/profile/update/', {
    method: 'PUT',
    body: JSON.stringify(data),
  });
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

// ═══════════════════════════════════════════════════
//  DASHBOARD & SUMMARY
// ═══════════════════════════════════════════════════

export async function apiDashboardSummary(date?: string) {
  const query = date ? `?date=${date}` : '';
  const res = await apiFetch(`/dashboard/summary/${query}`);
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

async function safeJson(res: Response) {
  try {
    return await res.json();
  } catch {
    return { error: `Respons server tidak valid (HTTP ${res.status}).` };
  }
}

// ═══════════════════════════════════════════════════
//  FOOD RECORDS
// ═══════════════════════════════════════════════════

export async function apiListFoodRecords(params?: {
  limit?: number;
  offset?: number;
}) {
  const qs = new URLSearchParams();
  if (params?.limit !== undefined) qs.set('limit', String(params.limit));
  if (params?.offset !== undefined) qs.set('offset', String(params.offset));
  const query = qs.toString() ? `?${qs.toString()}` : '';
  const res = await apiFetch(`/food/${query}`);
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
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
  const res = await apiFetch('/food/create/', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

export async function apiDeleteFoodRecord(id: string) {
  const res = await apiFetch(`/food/${id}/delete/`, { method: 'DELETE' });
  return { ok: res.ok };
}

// ═══════════════════════════════════════════════════
//  NUTRICOACH AI CHAT
// ═══════════════════════════════════════════════════

export async function apiListCoachSessions() {
  const res = await apiFetch('/coach/sessions/');
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

export async function apiCreateCoachSession(title?: string) {
  const res = await apiFetch('/coach/sessions/create/', {
    method: 'POST',
    body: JSON.stringify(title ? { title } : {}),
  });
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

export async function apiGetCoachSession(sessionId: string) {
  const res = await apiFetch(`/coach/sessions/${sessionId}/`);
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

export async function apiDeleteCoachSession(sessionId: string) {
  const res = await apiFetch(`/coach/sessions/${sessionId}/delete/`, {
    method: 'DELETE',
  });
  return { ok: res.ok };
}

export async function apiSendCoachMessage(sessionId: string, message: string) {
  const res = await apiFetch(`/coach/sessions/${sessionId}/chat/`, {
    method: 'POST',
    body: JSON.stringify({ message }),
  });
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

// ═══════════════════════════════════════════════════
//  FOOD DETECTION (VISION & CAMERA)
// ═══════════════════════════════════════════════════

export async function apiDetectFrame(payload: {
  frame: string;
  conf?: number;
  imgsz?: number;
  fast?: boolean;
}) {
  const res = await apiFetch('/detect-frame/', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const json = await safeJson(res);
  return { ok: res.ok, status: res.status, data: json };
}

// ═══════════════════════════════════════════════════
//  CONSULTATION REAL-TIME
// ═══════════════════════════════════════════════════

export async function apiListConsultations() {
  const res = await apiFetch('/consultations/');
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

export async function apiCreateConsultation(coach_message: string) {
  const res = await apiFetch('/consultations/create/', {
    method: 'POST',
    body: JSON.stringify({ coach_message }),
  });
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

export async function apiDeleteConsultation(consultationId: string) {
  const res = await apiFetch(`/consultations/${consultationId}/delete/`, {
    method: 'DELETE',
  });
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

export async function apiListChat(consultationId: string) {
  const res = await apiFetch(`/consultations/${consultationId}/chat/`);
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

export async function apiSendChat(consultationId: string, message: string) {
  const res = await apiFetch(`/consultations/${consultationId}/chat/send/`, {
    method: 'POST',
    body: JSON.stringify({ message }),
  });
  const json = await safeJson(res);
  return { ok: res.ok, data: json };
}

async function apiGetWsToken(): Promise<string | null> {
  try {
    const res = await apiFetch('/auth/ws-token/');
    if (!res.ok) return null;
    const json = await safeJson(res);
    return json?.ws_token || null;
  } catch {
    return null;
  }
}

export async function getWsConsultationUrl(consultationId: string): Promise<string> {
  // Prefer short-lived single-use ws_token so long-lived session tokens never enter WS URL logs
  const wsToken = await apiGetWsToken();
  const query = wsToken ? `?ws_token=${encodeURIComponent(wsToken)}` : '';
  return `${getWsBaseUrl()}/ws/consultation/${consultationId}/${query}`;
}

