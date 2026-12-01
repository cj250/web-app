import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { useRequireAuth } from "@/lib/route-guards";
import {
  CheckCircle2,
  ListTodo,
  Flame,
  TrendingUp,
  AlertTriangle,
  Clock,
} from "lucide-react";

import {
  useTasks,
  isOverdue,
  type Priority,
  type TaskStatus,
} from "@/hooks/use-tasks";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Operations Dashboard — UEDCL" },
      { name: "description", content: "UEDCL network operations at a glance." },
      { property: "og:title", content: "UEDCL Operations Dashboard" },
      {
        property: "og:description",
        content: "Network work, faults, and maintenance progress.",
      },
    ],
  }),
  component: Dashboard,
});

const priorityLabel: Record<Priority, string> = {
  high: "High",
  med: "Medium",
  low: "Low",
};
const priorityBar: Record<Priority, string> = {
  high: "bg-destructive",
  med: "bg-accent-warm",
  low: "bg-muted-foreground",
};

const statusLabel: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
};

function Dashboard() {
  const { user, ready } = useRequireAuth();
  const { tasks, hydrated } = useTasks();

  const stats = useMemo(() => {
    const done = tasks.filter((t) => t.status === "done").length;
    const inProgress = tasks.filter((t) => t.status === "in_progress").length;
    const total = tasks.length;
    const active = total - done;
    const overdue = tasks.filter((t) => isOverdue(t)).length;
    const pct = total === 0 ? 0 : Math.round((done / total) * 100);

    const byPriority: Record<Priority, { total: number; done: number }> = {
      high: { total: 0, done: 0 },
      med: { total: 0, done: 0 },
      low: { total: 0, done: 0 },
    };
    const byStatus: Record<TaskStatus, number> = {
      todo: 0,
      in_progress: 0,
      done: 0,
    };
    const byCategory: Record<string, number> = {};

    for (const t of tasks) {
      byPriority[t.priority].total += 1;
      if (t.status === "done") byPriority[t.priority].done += 1;
      byStatus[t.status] += 1;
      if (t.category)
        byCategory[t.category] = (byCategory[t.category] ?? 0) + 1;
    }

    const highActive = byPriority.high.total - byPriority.high.done;
    const recent = [...tasks]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 5);
    const overdueTasks = tasks.filter((t) => isOverdue(t)).slice(0, 5);
    const topCategories = Object.entries(byCategory)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    return {
      total,
      done,
      active,
      inProgress,
      overdue,
      pct,
      byPriority,
      byStatus,
      highActive,
      recent,
      overdueTasks,
      topCategories,
    };
  }, [tasks]);

  if (!ready || !user) return null;

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-4xl px-6 py-16 sm:py-20">
        <header className="mb-10">
          <p className="text-sm uppercase tracking-[0.2em] text-muted-foreground">
            Operations overview
          </p>
          <h1 className="mt-3 font-display text-5xl sm:text-6xl leading-none text-foreground">
            UEDCL desk
          </h1>
          <p className="mt-4 text-muted-foreground">
            {hydrated && stats.total === 0
              ? "No operations yet. Add work to see the network view."
              : "Faults, connections, inspections, and network work at a glance."}
          </p>
        </header>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <StatCard
            icon={<ListTodo className="h-4 w-4" />}
            label="Total"
            value={stats.total}
          />
          <StatCard
            icon={<TrendingUp className="h-4 w-4" />}
            label="Active"
            value={stats.active}
          />
          <StatCard
            icon={<Clock className="h-4 w-4" />}
            label="In progress"
            value={stats.inProgress}
          />
          <StatCard
            icon={<CheckCircle2 className="h-4 w-4" />}
            label="Done"
            value={stats.done}
          />
          <StatCard
            icon={<Flame className="h-4 w-4" />}
            label="High priority"
            value={stats.highActive}
            hint="active"
          />
          <StatCard
            icon={<AlertTriangle className="h-4 w-4" />}
            label="Overdue"
            value={stats.overdue}
            highlight={stats.overdue > 0}
          />
        </div>

        <section className="mt-10 rounded-xl border border-border bg-surface-elevated p-6">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-2xl text-foreground">
              Completion
            </h2>
            <span className="text-sm text-muted-foreground">{stats.pct}%</span>
          </div>
          <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full bg-primary transition-all duration-500"
              style={{ width: `${stats.pct}%` }}
            />
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            {stats.done} of {stats.total} completed
          </p>
        </section>

        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          <section className="rounded-xl border border-border bg-surface-elevated p-6">
            <h2 className="font-display text-2xl text-foreground">By status</h2>
            <ul className="mt-4 space-y-3">
              {(["todo", "in_progress", "done"] as TaskStatus[]).map((s) => {
                const count = stats.byStatus[s];
                const pct =
                  stats.total === 0
                    ? 0
                    : Math.round((count / stats.total) * 100);
                return (
                  <li key={s}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-foreground">
                        {statusLabel[s]}
                      </span>
                      <span className="text-muted-foreground">{count}</span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full bg-primary transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="rounded-xl border border-border bg-surface-elevated p-6">
            <h2 className="font-display text-2xl text-foreground">
              By priority
            </h2>
            <ul className="mt-4 space-y-4">
              {(["high", "med", "low"] as Priority[]).map((p) => {
                const { total, done } = stats.byPriority[p];
                const pct = total === 0 ? 0 : Math.round((done / total) * 100);
                return (
                  <li key={p}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-foreground">
                        {priorityLabel[p]}
                      </span>
                      <span className="text-muted-foreground">
                        {done} / {total}
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={`h-full ${priorityBar[p]} transition-all duration-500`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        {stats.topCategories.length > 0 && (
          <section className="mt-6 rounded-xl border border-border bg-surface-elevated p-6">
            <h2 className="font-display text-2xl text-foreground">
              By category
            </h2>
            <ul className="mt-4 flex flex-wrap gap-2">
              {stats.topCategories.map(([cat, count]) => (
                <li
                  key={cat}
                  className="rounded-lg bg-muted px-3 py-1.5 text-sm text-foreground"
                >
                  {cat} <span className="text-muted-foreground">({count})</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {stats.overdueTasks.length > 0 && (
          <section className="mt-6 rounded-xl border border-destructive/30 bg-surface-elevated p-6">
            <h2 className="font-display text-2xl text-destructive">Overdue</h2>
            <ul className="mt-4 divide-y divide-border">
              {stats.overdueTasks.map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-3">
                  <span
                    className={`inline-block h-2 w-2 shrink-0 rounded-full ${priorityBar[t.priority]}`}
                    aria-hidden
                  />
                  <span className="flex-1 truncate text-sm text-foreground">
                    {t.title}
                  </span>
                  <span className="text-xs font-medium text-destructive">
                    {t.dueDate &&
                      new Date(t.dueDate).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                      })}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="mt-6 rounded-xl border border-border bg-surface-elevated p-6">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-2xl text-foreground">Recent</h2>
            <Link
              to="/"
              className="text-xs text-muted-foreground transition hover:text-foreground"
            >
              View all
            </Link>
          </div>
          {stats.recent.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">Nothing yet.</p>
          ) : (
            <ul className="mt-4 divide-y divide-border">
              {stats.recent.map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-3">
                  <span
                    className={`inline-block h-2 w-2 shrink-0 rounded-full ${priorityBar[t.priority]}`}
                    aria-hidden
                  />
                  <span
                    className={`flex-1 truncate text-sm ${
                      t.status === "done"
                        ? "text-muted-foreground line-through"
                        : "text-foreground"
                    }`}
                  >
                    {t.title}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {statusLabel[t.status]}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  hint,
  highlight,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  hint?: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border bg-surface-elevated p-4 ${
        highlight ? "border-destructive/40" : "border-border"
      }`}
    >
      <div className="flex items-center gap-2 text-muted-foreground">
        {icon}
        <span className="text-xs uppercase tracking-wider">{label}</span>
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        <span
          className={`font-display text-3xl leading-none ${
            highlight ? "text-destructive" : "text-foreground"
          }`}
        >
          {value}
        </span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
    </div>
  );
}
