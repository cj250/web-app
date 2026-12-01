import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { useRequireAdmin } from "@/lib/route-guards";
import { authFetch } from "@/lib/auth";

export const Route = createFileRoute("/activity")({
  head: () => ({
    meta: [
      { title: "Activity Log — Task Management" },
      {
        name: "description",
        content: "Audit trail of actions across the app.",
      },
    ],
  }),
  component: ActivityLog,
});

type ActivityEntry = {
  id: string;
  userId?: string;
  userName?: string;
  action: string;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  createdAt: number;
};

const ACTION_LABELS: Record<string, string> = {
  "user.login": "Logged in",
  "user.registered": "Registered",
  "user.role_changed": "Changed a user's role",
  "task.created": "Created a task",
  "task.updated": "Updated a task",
  "task.deleted": "Deleted a task",
  "task.assignee_added": "Added task assignee(s)",
  "task.assignee_removed": "Removed a task assignee",
  "project.created": "Created a project",
  "project.updated": "Updated a project",
  "project.deleted": "Deleted a project",
  "project.member_added": "Added project member(s)",
  "project.member_removed": "Removed a project member",
};

function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

function formatWhen(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function ActivityLog() {
  const { user, ready } = useRequireAdmin();
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionFilter, setActionFilter] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready || !user) return;
    setLoading(true);
    const qs = actionFilter
      ? `?action=${encodeURIComponent(actionFilter)}`
      : "";
    authFetch(`/api/activity${qs}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("Unable to load activity log.");
        const data = await res.json();
        setEntries(Array.isArray(data.entries) ? data.entries : []);
      })
      .catch((err) =>
        setError(
          err instanceof Error ? err.message : "Unable to load activity log.",
        ),
      )
      .finally(() => setLoading(false));
  }, [ready, user, actionFilter]);

  if (!ready || !user) return null;

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-3xl px-6 py-16 sm:py-20">
        <header className="mb-8">
          <p className="text-sm uppercase tracking-[0.2em] text-muted-foreground">
            Audit trail
          </p>
          <h1 className="mt-3 font-display text-5xl sm:text-6xl leading-none text-foreground">
            Activity Log
          </h1>
          <p className="mt-4 max-w-2xl text-muted-foreground">
            Recent account, task, and project actions across the app, most
            recent first.
          </p>
        </header>

        <div className="mb-4 flex items-center gap-2">
          <label className="text-xs text-muted-foreground">
            Filter by action:
          </label>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs outline-none"
          >
            <option value="">All actions</option>
            {Object.entries(ACTION_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>

        {error ? (
          <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
            {error}
          </div>
        ) : loading ? (
          <div className="text-sm text-muted-foreground">Loading…</div>
        ) : entries.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
            No activity recorded yet.
          </div>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface-elevated">
            {entries.map((entry) => (
              <li
                key={entry.id}
                className="flex items-start justify-between gap-4 px-4 py-3 text-sm"
              >
                <div>
                  <span className="font-medium text-foreground">
                    {entry.userName ?? "Unknown user"}
                  </span>{" "}
                  <span className="text-muted-foreground">
                    {actionLabel(entry.action).toLowerCase()}
                  </span>
                  {entry.entityType ? (
                    <span className="text-muted-foreground">
                      {" "}
                      ({entry.entityType.toLowerCase()})
                    </span>
                  ) : null}
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {formatWhen(entry.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
