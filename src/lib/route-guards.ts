import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";

import { useAuth } from "@/hooks/use-auth";

export function useRequireAuth() {
  const { user, ready } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!ready) return;
    if (!user) {
      navigate({ to: "/login" });
    }
  }, [navigate, ready, user]);

  return { user, ready };
}

export function useRequireAdmin() {
  const { user, ready } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!ready) return;
    if (!user) {
      navigate({ to: "/login" });
      return;
    }
    if (user.role !== "ADMIN" && user.role !== "EDITOR") {
      navigate({ to: "/dashboard" });
    }
  }, [navigate, ready, user]);

  return { user, ready };
}
