/**
 * Shared proxy path allowlist & traversal guard for /api/proxy/[...path].
 */

export const ALLOWED_API_PREFIXES = new Set([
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

/**
 * @param {string[]} segments
 * @returns {boolean}
 */
export function isAllowedProxyPath(segments) {
  if (!Array.isArray(segments) || segments.length === 0) return false;
  if (!ALLOWED_API_PREFIXES.has(segments[0])) return false;
  // Never allow browser proxy access to internal webhook routes
  if (segments[0] === "auth" && segments[1] === "webhook") return false;
  return segments.every(
    (seg) =>
      typeof seg === "string" &&
      seg.length > 0 &&
      seg !== "." &&
      seg !== ".." &&
      SAFE_SEGMENT_RE.test(seg)
  );
}
