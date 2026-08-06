import { useEffect, useState, useCallback, useRef } from "react";
import { authFetch } from "../lib/auth";
import { useAuth } from "./use-auth";

export type Priority = "low" | "med" | "high";
export type TaskStatus = "todo" | "in_progress" | "done";
export type Task = {
  id: string;
  title: string;
  status: TaskStatus;
  priority: Priority;
  createdAt: number;
  dueDate?: number;
  category?: string;
  description?: string;
  userId?: string;
  projectId?: string;
  assignee?: { id: string; name: string; email: string };
};

export const MAX_TITLE = 140;
export const MAX_DESCRIPTION = 500;

export const CATEGORIES = [
  "Work",
  "Personal",
  "Shopping",
  "Health",
  "Learning",
] as const;

export function validateTitle(
  raw: string,
): { ok: true; value: string } | { ok: false; error: string } {
  const value = raw.trim().replace(/\s+/g, " ");
  if (!value) return { ok: false, error: "Task can't be empty." };
  if (value.length > MAX_TITLE)
    return { ok: false, error: `Keep it under ${MAX_TITLE} characters.` };
  return { ok: true, value };
}

export function isOverdue(task: Task): boolean {
  if (!task.dueDate || task.status === "done") return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return task.dueDate < today.getTime();
}

export function formatDueDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

async function fetchTasks(projectId?: string): Promise<Task[]> {
  const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
  const res = await authFetch(`/api/tasks${qs}`);
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data.tasks) ? data.tasks : [];
}

// Tasks now live in the database (see src/lib/tasks-store.ts) and are fetched
// through /api/tasks instead of localStorage, so they persist across devices
// and are tied to the logged-in user's account. Pass { projectId } to scope
// the hook to a single project (used by the project detail page).
export function useTasks(opts?: { projectId?: string }) {
  const projectId = opts?.projectId;
  const { ready } = useAuth();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    if (!ready) return;
    mounted.current = true;
    setHydrated(false);
    fetchTasks(projectId).then((loaded) => {
      if (mounted.current) {
        setTasks(loaded);
        setHydrated(true);
      }
    });
    return () => {
      mounted.current = false;
    };
  }, [projectId, ready]);

  const addTask = useCallback(
    (input: Omit<Task, "id" | "createdAt" | "status"> & { status?: TaskStatus }) => {
      // Optimistic placeholder while the request is in flight.
      const tempId = `temp-${crypto.randomUUID()}`;
      const optimistic: Task = {
        id: tempId,
        title: input.title,
        status: input.status ?? "todo",
        priority: input.priority,
        createdAt: Date.now(),
        dueDate: input.dueDate,
        category: input.category,
        description: input.description,
        projectId: input.projectId,
      };
      setTasks((prev) => [optimistic, ...prev]);

      authFetch("/api/tasks", {
        method: "POST",
        body: JSON.stringify(input),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.task) {
            setTasks((prev) => prev.map((t) => (t.id === tempId ? data.task : t)));
          } else {
            setTasks((prev) => prev.filter((t) => t.id !== tempId));
          }
        })
        .catch(() => {
          setTasks((prev) => prev.filter((t) => t.id !== tempId));
        });

      return optimistic;
    },
    [],
  );

  const updateTask = useCallback((id: string, patch: Partial<Omit<Task, "id" | "createdAt">>) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    authFetch(`/api/tasks/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.task) {
          setTasks((prev) => prev.map((t) => (t.id === id ? data.task : t)));
        }
      })
      .catch(() => {});
  }, []);

  const removeTask = useCallback((id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    authFetch(`/api/tasks/${id}`, { method: "DELETE" }).catch(() => {});
  }, []);

  const cycleStatus = useCallback((id: string) => {
    const order: TaskStatus[] = ["todo", "in_progress", "done"];
    setTasks((prev) => {
      const next = prev.map((t) => {
        if (t.id !== id) return t;
        const idx = order.indexOf(t.status);
        return { ...t, status: order[(idx + 1) % order.length] };
      });
      const updated = next.find((t) => t.id === id);
      if (updated) {
        authFetch(`/api/tasks/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ status: updated.status }),
        }).catch(() => {});
      }
      return next;
    });
  }, []);

  const clearDone = useCallback(() => {
    setTasks((prev) => prev.filter((t) => t.status !== "done"));
    authFetch("/api/tasks/clear-done", { method: "POST" }).catch(() => {});
  }, []);

  return {
    tasks,
    setTasks,
    hydrated,
    addTask,
    updateTask,
    removeTask,
    cycleStatus,
    clearDone,
  };
}
