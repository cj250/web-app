import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";

import { useAuth } from "@/hooks/use-auth";
import { useRequireAdmin } from "@/lib/route-guards";
import type { PublicUser, UserRole } from "@/lib/types";
import { ROLE_LABELS, authFetch } from "@/lib/auth";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Admin — Task Management" },
      {
        name: "description",
        content: "Manage users and roles for the task app.",
      },
    ],
  }),
  component: Admin,
});

const roles: UserRole[] = ["ADMIN", "EDITOR", "USER"];

function Admin() {
  const navigate = useNavigate();
  const { user, ready } = useRequireAdmin();
  const { logout } = useAuth();
  // Listing users is shared with EDITORs, but only ADMINs may change roles
  // (the server enforces this too).
  const canChangeRoles = user?.role === "ADMIN";
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!ready) return;
    if (!user) return;

    void authFetch("/api/users")
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("Unable to load users.");
        }
        const body = await response.json();
        setUsers(body.users);
      })
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Unable to load users."),
      );
  }, [ready, user]);

  const updateRole = async (userId: string, role: UserRole) => {
    setError(null);
    setSaving(true);
    try {
      const response = await authFetch(`/api/users/${userId}/role`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      if (!response.ok) {
        const body = await response.text();
        throw new Error(body || "Unable to update role.");
      }
      const data = await response.json();
      setUsers((prev) =>
        prev.map((item) => (item.id === userId ? data.user : item)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update role.");
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate({ to: "/login" });
  };

  const userCount = useMemo(() => users.length, [users]);

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-5xl px-6 py-16 sm:py-20">
        <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm uppercase tracking-[0.2em] text-muted-foreground">
              Administration
            </p>
            <h1 className="mt-3 font-display text-5xl sm:text-6xl leading-none text-foreground">
              Admin panel
            </h1>
            <p className="mt-2 text-muted-foreground">
              Manage users and roles for your task management workspace.
            </p>
          </div>
          <button
            onClick={handleLogout}
            className="rounded-xl border border-border bg-background px-4 py-3 text-sm font-medium text-foreground transition hover:bg-muted"
          >
            Sign out
          </button>
        </header>

        <div className="rounded-3xl border border-border bg-surface-elevated p-6 shadow-sm">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-border sm:flex-row sm:items-end">
            <div>
              <p className="text-sm text-muted-foreground">
                Users in the system
              </p>
              <p className="mt-1 text-3xl font-semibold text-foreground">
                {userCount}
              </p>
            </div>
            <div className="text-sm text-muted-foreground">
              {canChangeRoles
                ? "Change any user's role."
                : "Role changes require an admin account."}
            </div>
          </div>

          {error ? (
            <div className="mt-4 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
              {error}
            </div>
          ) : null}

          <div className="mt-6 overflow-hidden rounded-3xl border border-border">
            <div className="grid grid-cols-[1.5fr_2fr_1fr] gap-4 border-b border-border bg-muted px-6 py-4 text-xs uppercase tracking-[0.2em] text-muted-foreground">
              <span>Name</span>
              <span>Email</span>
              <span>Role</span>
            </div>
            <div className="divide-y divide-border">
              {users.map((item) => (
                <div
                  key={item.id}
                  className="grid grid-cols-[1.5fr_2fr_1fr] gap-4 px-6 py-4 items-center text-sm"
                >
                  <div>
                    <div className="font-medium text-foreground">
                      {item.name}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      ID: {item.id}
                    </div>
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {item.email}
                  </div>
                  <div>
                    <select
                      value={item.role}
                      disabled={!canChangeRoles}
                      onChange={(event) =>
                        canChangeRoles &&
                        updateRole(item.id, event.target.value as UserRole)
                      }
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent-warm"
                    >
                      {roles.map((role) => (
                        <option key={role} value={role}>
                          {ROLE_LABELS[role]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ))}
            </div>
          </div>
          {saving ? (
            <p className="mt-4 text-sm text-muted-foreground">
              Saving role changes…
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
