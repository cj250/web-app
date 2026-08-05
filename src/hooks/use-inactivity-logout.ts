import { useEffect, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";

import { useAuth } from "./use-auth";

const IDLE_TIMEOUT_MS = 1000 * 60 * 20; // 20 minutes
const REFRESH_ON_ACTIVITY_MS = 1000 * 60 * 10; // 10 minutes

export function useInactivityLogout() {
  const { user, ready, logout, refresh } = useAuth();
  const navigate = useNavigate();
  const timeoutRef = useRef<number | null>(null);
  const lastRefreshRef = useRef<number>(0);

  const clearTimer = () => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  };

  const scheduleTimer = () => {
    clearTimer();
    timeoutRef.current = window.setTimeout(async () => {
      await logout();
      navigate({ to: "/login", search: { reason: "inactive" } });
    }, IDLE_TIMEOUT_MS);
  };

  useEffect(() => {
    if (!ready || !user) return undefined;

    const updateSession = async () => {
      const now = Date.now();
      if (now - lastRefreshRef.current > REFRESH_ON_ACTIVITY_MS) {
        const refreshed = await refresh();
        if (!refreshed) {
          await logout();
          navigate({ to: "/login", search: { reason: "inactive" } });
          return;
        }
        lastRefreshRef.current = Date.now();
      }
      scheduleTimer();
    };

    const handleActivity = () => {
      void updateSession();
    };

    const events = ["mousemove", "keydown", "click", "scroll", "touchstart"];
    for (const event of events) {
      window.addEventListener(event, handleActivity);
    }

    lastRefreshRef.current = Date.now();
    scheduleTimer();

    return () => {
      clearTimer();
      for (const event of events) {
        window.removeEventListener(event, handleActivity);
      }
    };
  }, [ready, user, refresh, logout, navigate]);
}
