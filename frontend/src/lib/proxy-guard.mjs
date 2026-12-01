/**
 * Shared proxy path allowlist & traversal guard for /api/proxy/[...path].
 */

const ALLOWED_API_PREFIXES = new Set([
  "health",
  "ready",
  "auth",
  "profile",
  "food",
  "dashboard",
  "consultations",
  "chat",
  "coach",
  "detect-food",
  "detect-frame",
  "detect-video",
]);

const SAFE_SEGMENT_RE = /^[A-Za-z0-9._-]+$/;
const PUBLIC_PROXY_PREFIXES = new Set(["health", "ready"]);
const BLOCKED_AUTH_SUBPATHS = new Set(["webhook", "login", "register"]);

/**
 * @param {string[]} segments
 * @returns {boolean}
 */
export function isAllowedProxyPath(segments) {
  if (!Array.isArray(segments) || segments.length === 0) return false;
  if (!ALLOWED_API_PREFIXES.has(segments[0])) return false;
  // Block internal webhooks and credential routes that must go through HttpOnly /api/auth/*
  if (segments[0] === "auth" && BLOCKED_AUTH_SUBPATHS.has(segments[1])) return false;
  return segments.every(
    (seg) =>
      typeof seg === "string" &&
      seg.length > 0 &&
      seg !== "." &&
      seg !== ".." &&
      SAFE_SEGMENT_RE.test(seg)
  );
}

/**
 * @param {string[]} segments
 * @returns {boolean}
 */
export function isPublicProxyPath(segments) {
  return Array.isArray(segments) && segments.length > 0 && PUBLIC_PROXY_PREFIXES.has(segments[0]);
}

/**
 * Read a Web ReadableStream into an ArrayBuffer while aborting immediately if maxBytes is exceeded.
 * Returns null when the body exceeds maxBytes so callers can respond with HTTP 413 without OOM.
 *
 * @param {ReadableStream<Uint8Array>} stream
 * @param {number} maxBytes
 * @returns {Promise<ArrayBuffer | null>}
 */
export async function readBoundedBody(stream, maxBytes) {
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out.buffer;
}

/**
 * Determine whether auth cookies should carry the Secure attribute.
 * Honors explicit COOKIE_SECURE override, then inspects X-Forwarded-Proto / request URL
 * so HTTP-only VPS IP deployments still accept login cookies while HTTPS stays Secure.
 *
 * @param {Request} [request]
 * @param {Record<string, string | undefined>} [env]
 * @returns {boolean}
 */
export function shouldUseSecureCookie(request, env = process.env) {
  const override = env.COOKIE_SECURE?.trim().toLowerCase();
  if (override === "true" || override === "1") return true;
  if (override === "false" || override === "0") return false;

  if (request) {
    const forwardedProto = request.headers
      .get("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim()
      .toLowerCase();
    if (forwardedProto) {
      return forwardedProto === "https";
    }
    return request.url.startsWith("https://");
  }

  return env.NODE_ENV === "production";
}
