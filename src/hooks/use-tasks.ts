import { useEffect, useState, useCallback, useRef } from "react";
import { authFetch } from "../lib/auth";
import { useAuth } from "./use-auth";

export type Priority = "low" | "med" | "high";
export type TaskStatus = "todo" | "in_progress" | "done";

export type TaskAssignee = {
  userId: string;
  name: string;
  email: string;
  completed: boolean;
  completedAt?: number;
};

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
  assignedBy?: { id: string; name: string; email: string };
  assignees: TaskAssignee[];
  completionRate: number; // 0..1
};

export const MAX_TITLE = 140;
export const MAX_DESCRIPTION = 500;

export const CATEGORIES = [
  "Fault Response",
  "New Connections",
  "Network Build",
  "Inspection",
  "Maintenance",
  "Metering",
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

// Percentage of assignees who've marked their portion of the task complete,
// as a whole number 0–100. 0 for a task with no assignees.
export function completionPercent(task: Task): number {
  return Math.round((task.completionRate ?? 0) * 100);
}

async function fetchTasks(projectId?: string): Promise<Task[]> {
  const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
  const res = await authFetch(`/api/tasks${qs}`);
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data.tasks) ? data.tasks : [];
}

type AddTaskInput = {
  title: string;
  priority: Priority;
  status?: TaskStatus;
  dueDate?: number;
  category?: string;
  description?: string;
  projectId?: string;
  assigneeIds?: string[]; // ADMIN/EDITOR only; omit to assign to yourself
};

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
  // Mirror of the latest tasks so cycleStatus can compute the next status
  // without firing the API call from inside a state updater (which React
  // may invoke twice in development, sending duplicate requests).
  const tasksRef = useRef<Task[]>([]);

  useEffect(() => {
    tasksRef.current = tasks;
  }, [tasks]);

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

  const addTask = useCallback((input: AddTaskInput) => {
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
      assignees: [],
      completionRate: 0,
    };
    setTasks((prev) => [optimistic, ...prev]);

    authFetch("/api/tasks", {
      method: "POST",
      body: JSON.stringify(input),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.task) {
          setTasks((prev) =>
            prev.map((t) => (t.id === tempId ? data.task : t)),
          );
        } else {
          setTasks((prev) => prev.filter((t) => t.id !== tempId));
        }
      })
      .catch(() => {
        setTasks((prev) => prev.filter((t) => t.id !== tempId));
      });

    return optimistic;
  }, []);

  const updateTask = useCallback(
    (
      id: string,
      patch: Partial<
        Omit<Task, "id" | "createdAt" | "assignees" | "completionRate">
      >,
    ) => {
      setTasks((prev) =>
        prev.map((t) => (t.id === id ? { ...t, ...patch } : t)),
      );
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
    },
    [],
  );

  const removeTask = useCallback((id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    authFetch(`/api/tasks/${id}`, { method: "DELETE" }).catch(() => {});
  }, []);

  const cycleStatus = useCallback((id: string) => {
    const order: TaskStatus[] = ["todo", "in_progress", "done"];
    const current = tasksRef.current.find((t) => t.id === id);
    if (!current) return;
    const nextStatus =
      order[(order.indexOf(current.status) + 1) % order.length];

    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, status: nextStatus } : t)),
    );
    authFetch(`/api/tasks/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: nextStatus }),
    }).catch(() => {});
  }, []);

  // Toggle one person's own completion on a (possibly shared) task, without
  // affecting anyone else assigned to it.
  const toggleAssigneeCompletion = useCallback(
    (taskId: string, userId: string, completed: boolean) => {
      setTasks((prev) =>
        prev.map((t) => {
          if (t.id !== taskId) return t;
          const assignees = t.assignees.map((a) =>
            a.userId === userId ? { ...a, completed } : a,
          );
          const completionRate =
            assignees.length > 0
              ? assignees.filter((a) => a.completed).length / assignees.length
              : 0;
          return { ...t, assignees, completionRate };
        }),
      );
      authFetch(`/api/tasks/${taskId}/assignees/${userId}/completion`, {
        method: "PATCH",
        body: JSON.stringify({ completed }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.task) {
            setTasks((prev) =>
              prev.map((t) => (t.id === taskId ? data.task : t)),
            );
          }
        })
        .catch(() => {});
    },
    [],
  );

  const addAssignees = useCallback((taskId: string, userIds: string[]) => {
    return authFetch(`/api/tasks/${taskId}/assignees`, {
      method: "POST",
      body: JSON.stringify({ userIds }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.task) {
          setTasks((prev) =>
            prev.map((t) => (t.id === taskId ? data.task : t)),
          );
        }
        return data?.task as Task | undefined;
      });
  }, []);

  const removeAssignee = useCallback((taskId: string, userId: string) => {
    return authFetch(`/api/tasks/${taskId}/assignees/${userId}`, {
      method: "DELETE",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.task) {
          setTasks((prev) =>
            prev.map((t) => (t.id === taskId ? data.task : t)),
          );
        }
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
    toggleAssigneeCompletion,
    addAssignees,
    removeAssignee,
  };
}
