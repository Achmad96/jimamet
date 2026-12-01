import { useEffect, useRef } from "react";

/**
 * Silently re-run a loader on window focus, tab visibility return, and a visible-only interval.
 * Throttles back-to-back focus + visibilitychange events within 1s into a single fetch.
 */
export function useAutoRefresh(
  callback: () => void,
  intervalMs: number,
  enabled = true
) {
  const cbRef = useRef(callback);
  const lastRunRef = useRef(0);

  useEffect(() => {
    cbRef.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled) return;

    const trigger = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastRunRef.current < 1000) return;
      lastRunRef.current = now;
      cbRef.current();
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") trigger();
    };

    window.addEventListener("focus", trigger);
    document.addEventListener("visibilitychange", onVisibility);
    const timer = intervalMs > 0 ? setInterval(trigger, intervalMs) : null;

    return () => {
      window.removeEventListener("focus", trigger);
      document.removeEventListener("visibilitychange", onVisibility);
      if (timer) clearInterval(timer);
    };
  }, [intervalMs, enabled]);
}
