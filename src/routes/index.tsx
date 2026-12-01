import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, useMemo, useRef } from "react";
import {
  Check,
  Plus,
  Trash2,
  Circle,
  Flag,
  Pencil,
  X,
  Search,
  Calendar,
  Tag,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

import {
  useTasks,
  validateTitle,
  MAX_TITLE,
  MAX_DESCRIPTION,
  CATEGORIES,
  isOverdue,
  formatDueDate,
  completionPercent,
  type Priority,
  type Task,
  type TaskStatus,
} from "@/hooks/use-tasks";
import { useProjects } from "@/hooks/use-projects";
import { useRequireAuth } from "@/lib/route-guards";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Operations Desk — UEDCL" },
      {
        name: "description",
        content:
          "Coordinate UEDCL faults, connections, inspections, and network work.",
      },
      { property: "og:title", content: "UEDCL Operations Desk" },
      {
        property: "og:description",
        content:
          "Coordinate UEDCL faults, connections, inspections, and network work.",
      },
    ],
  }),
  component: Index,
});

type Filter = "all" | "active" | "done";

const priorityStyles: Record<Priority, string> = {
  low: "text-muted-foreground",
  med: "text-accent-warm",
  high: "text-destructive",
};

const statusLabels: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
};

function Index() {
  const navigate = useNavigate();
  const { user, ready } = useRequireAuth();
  const [allUsers, setAllUsers] = useState<
    { id: string; name: string; email: string }[]
  >([]);
  const {
    tasks,
    addTask,
    updateTask,
    removeTask,
    cycleStatus,
    clearDone,
    toggleAssigneeCompletion,
  } = useTasks();
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<Priority>("med");
  const [category, setCategory] = useState<string>("");
  const [dueDate, setDueDate] = useState("");
  const [description, setDescription] = useState("");
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [projectId, setProjectId] = useState<string>("");
  const { projects } = useProjects();
  const [showDetails, setShowDetails] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    if (!user) {
      navigate({ to: "/login" });
    }
    // Fetch all users for assigner UI when allowed
    if (user && (user.role === "ADMIN" || user.role === "EDITOR")) {
      void (async () => {
        try {
          const res = await fetch("/api/users", {
            method: "GET",
            credentials: "include",
          });
          if (!res.ok) return;
          const data = await res.json();
          if (Array.isArray(data.users)) {
            setAllUsers(
              data.users.map(
                (u: { id: string; name: string; email: string }) => ({
                  id: u.id,
                  name: u.name,
                  email: u.email,
                }),
              ),
            );
          }
        } catch {
          // ignore
        }
      })();
    }
  }, [navigate, ready, user]);

  const usedCategories = useMemo(() => {
    const set = new Set<string>(CATEGORIES);
    for (const t of tasks) if (t.category) set.add(t.category);
    return [...set].sort();
  }, [tasks]);

  const filtered = useMemo(() => {
    let list = tasks;

    if (filter === "active") list = list.filter((t) => t.status !== "done");
    else if (filter === "done") list = list.filter((t) => t.status === "done");

    if (categoryFilter !== "all") {
      list = list.filter((t) => t.category === categoryFilter);
    }

    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.description?.toLowerCase().includes(q) ||
          t.category?.toLowerCase().includes(q),
      );
    }

    const order: Record<Priority, number> = { high: 0, med: 1, low: 2 };
    const statusOrder: Record<TaskStatus, number> = {
      todo: 0,
      in_progress: 1,
      done: 2,
    };

    return [...list].sort((a, b) => {
      if (a.status !== b.status)
        return statusOrder[a.status] - statusOrder[b.status];
      if (order[a.priority] !== order[b.priority])
        return order[a.priority] - order[b.priority];
      if (a.dueDate && b.dueDate) return a.dueDate - b.dueDate;
      if (a.dueDate) return -1;
      if (b.dueDate) return 1;
      return b.createdAt - a.createdAt;
    });
  }, [tasks, filter, categoryFilter, search]);

  const stats = useMemo(() => {
    const done = tasks.filter((t) => t.status === "done").length;
    const overdue = tasks.filter((t) => isOverdue(t)).length;
    return { total: tasks.length, done, active: tasks.length - done, overdue };
  }, [tasks]);

  if (!ready || !user) return null;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const result = validateTitle(title);
    if (!result.ok) {
      setAddError(result.error);
      return;
    }
    setAddError(null);
    addTask({
      title: result.value,
      priority,
      category: category || undefined,
      dueDate: dueDate ? new Date(dueDate).getTime() : undefined,
      description: description.trim() || undefined,
      assigneeIds: assigneeIds.length > 0 ? assigneeIds : undefined,
      projectId: projectId || undefined,
    });
    setTitle("");
    setPriority("med");
    setCategory("");
    setDueDate("");
    setDescription("");
    setAssigneeIds([]);
    setProjectId("");
    setShowDetails(false);
  };

  const saveEdit = (
    id: string,
    nextTitle: string,
    nextPriority: Priority,
    nextCategory: string,
    nextDueDate: string,
    nextDescription: string,
    nextStatus: TaskStatus,
    nextAssignee?: string | null,
  ) => {
    updateTask(id, {
      title: nextTitle,
      priority: nextPriority,
      category: nextCategory || undefined,
      dueDate: nextDueDate ? new Date(nextDueDate).getTime() : undefined,
      description: nextDescription.trim() || undefined,
      status: nextStatus,
      userId: nextAssignee ?? undefined,
    });
    setEditingId(null);
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-2xl px-6 py-16 sm:py-24">
        <header className="mb-10">
          <p className="text-sm uppercase tracking-[0.2em] text-muted-foreground">
            {new Date().toLocaleDateString(undefined, {
              weekday: "long",
              month: "long",
              day: "numeric",
            })}
          </p>
          <h1 className="mt-3 font-display text-5xl sm:text-6xl leading-none text-foreground">
            Task Manager
          </h1>
          <p className="mt-4 text-muted-foreground">
            {stats.total === 0
              ? "A clean slate. Add your first task below."
              : `${stats.active} active · ${stats.done} done${stats.overdue > 0 ? ` · ${stats.overdue} overdue` : ""}`}
          </p>
        </header>

        <form
          onSubmit={handleAdd}
          noValidate
          className={`rounded-xl border bg-surface-elevated shadow-sm transition focus-within:shadow-md ${
            addError
              ? "border-destructive"
              : "border-border focus-within:border-accent-warm"
          }`}
        >
          <div className="flex items-center gap-2 p-2">
            <input
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (addError) setAddError(null);
              }}
              placeholder="Add a task…"
              maxLength={MAX_TITLE}
              aria-invalid={addError ? true : false}
              aria-describedby={addError ? "add-error" : undefined}
              className="flex-1 bg-transparent px-3 py-2 text-base outline-none placeholder:text-muted-foreground"
            />
            <div className="flex items-center gap-1 rounded-lg bg-muted p-1">
              {(["low", "med", "high"] as Priority[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPriority(p)}
                  className={`rounded-md px-2 py-1 text-xs font-medium capitalize transition ${
                    priority === p
                      ? "bg-surface-elevated text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
            <button
              type="submit"
              className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground transition hover:opacity-90"
              aria-label="Add task"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          {showDetails && (
            <div className="space-y-3 border-t border-border px-4 py-3">
              <div className="flex flex-wrap gap-3">
                <div className="flex min-w-[140px] flex-1 flex-col gap-1">
                  <label className="text-xs text-muted-foreground">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent-warm"
                  >
                    <option value="">None</option>
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex min-w-[140px] flex-1 flex-col gap-1">
                  <label className="text-xs text-muted-foreground">
                    Due date
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent-warm"
                  />
                </div>
                <div className="flex min-w-[140px] flex-1 flex-col gap-1">
                  <label className="text-xs text-muted-foreground">
                    Project
                  </label>
                  <select
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent-warm"
                  >
                    <option value="">No project</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-xs text-muted-foreground">
                  Description (optional)
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={MAX_DESCRIPTION}
                  rows={2}
                  placeholder="Add notes…"
                  className="resize-none rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent-warm"
                />
              </div>
              {(user.role === "ADMIN" || user.role === "EDITOR") &&
              allUsers.length > 0 ? (
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">
                    Assign to (leave empty to assign to yourself; pick several
                    to share the task)
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {allUsers.map((u) => {
                      const checked = assigneeIds.includes(u.id);
                      return (
                        <label
                          key={u.id}
                          className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs ${
                            checked
                              ? "border-accent-warm bg-accent-warm/10 text-foreground"
                              : "border-border text-muted-foreground"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setAssigneeIds((prev) =>
                                e.target.checked
                                  ? [...prev, u.id]
                                  : prev.filter((id) => id !== u.id),
                              )
                            }
                            className="sr-only"
                          />
                          {u.name}
                        </label>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            className="flex w-full items-center justify-center gap-1 border-t border-border py-2 text-xs text-muted-foreground transition hover:text-foreground"
          >
            {showDetails ? (
              <>
                <ChevronUp className="h-3 w-3" /> Hide details
              </>
            ) : (
              <>
                <ChevronDown className="h-3 w-3" /> Add category, due date, or
                notes
              </>
            )}
          </button>
        </form>
        {addError && (
          <p
            id="add-error"
            role="alert"
            className="mt-2 text-xs text-destructive"
          >
            {addError}
          </p>
        )}

        <div className="mt-6 flex items-center gap-2 rounded-xl border border-border bg-surface-elevated px-3 py-2">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tasks…"
            className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="text-muted-foreground hover:text-foreground"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-muted p-1">
              {(["all", "active", "done"] as Filter[]).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition ${
                    filter === f
                      ? "bg-surface-elevated text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
            {usedCategories.length > 0 && (
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-lg border border-border bg-surface-elevated px-3 py-1.5 text-xs outline-none"
              >
                <option value="all">All categories</option>
                {usedCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </div>
          {stats.done > 0 && (
            <button
              onClick={clearDone}
              className="text-xs text-muted-foreground transition hover:text-foreground"
            >
              Clear your completed tasks
            </button>
          )}
        </div>

        <ul className="mt-6 space-y-2">
          {filtered.length === 0 && (
            <li className="rounded-xl border border-dashed border-border py-16 text-center text-sm text-muted-foreground">
              {search
                ? "No tasks match your search."
                : filter === "done"
                  ? "Nothing completed yet."
                  : "Nothing here. Enjoy the quiet."}
            </li>
          )}
          {filtered.map((task) =>
            editingId === task.id ? (
              <EditRow
                key={task.id}
                task={task}
                allUsers={allUsers}
                currentUser={user}
                onCancel={() => setEditingId(null)}
                onSave={saveEdit}
                onDelete={() => {
                  removeTask(task.id);
                  setEditingId(null);
                }}
              />
            ) : (
              <TaskRow
                key={task.id}
                task={task}
                currentUserId={user.id}
                onCycle={() => cycleStatus(task.id)}
                onEdit={() => setEditingId(task.id)}
                onDelete={() => removeTask(task.id)}
                onToggleAssignee={(userId, completed) =>
                  toggleAssigneeCompletion(task.id, userId, completed)
                }
              />
            ),
          )}
        </ul>
      </div>
    </div>
  );
}

function TaskRow({
  task,
  currentUserId,
  onCycle,
  onEdit,
  onDelete,
  onToggleAssignee,
}: {
  task: Task;
  currentUserId: string;
  onCycle: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onToggleAssignee: (userId: string, completed: boolean) => void;
}) {
  const overdue = isOverdue(task);
  const done = task.status === "done";
  const inProgress = task.status === "in_progress";

  return (
    <li className="group rounded-xl border border-border bg-surface-elevated px-4 py-3 transition hover:border-accent-warm/50">
      <div className="flex items-center gap-3">
        <button
          onClick={onCycle}
          title={statusLabels[task.status]}
          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition ${
            done
              ? "border-accent-warm bg-accent-warm text-accent-warm-foreground"
              : inProgress
                ? "border-accent-warm bg-accent-warm/20 text-accent-warm"
                : "border-border hover:border-accent-warm"
          }`}
          aria-label={`Status: ${statusLabels[task.status]}. Click to change.`}
        >
          {done ? (
            <Check className="h-3.5 w-3.5" />
          ) : inProgress ? (
            <span className="h-2 w-2 rounded-full bg-accent-warm" />
          ) : (
            <Circle className="h-3 w-3 opacity-0" />
          )}
        </button>
        <button
          type="button"
          onDoubleClick={onEdit}
          className={`flex-1 text-left text-base transition ${
            done ? "text-muted-foreground line-through" : "text-foreground"
          }`}
          title="Double-click to edit"
        >
          {task.title}
        </button>
        <div className="flex shrink-0 items-center gap-2">
          {task.category && (
            <span className="hidden items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground sm:flex">
              <Tag className="h-3 w-3" />
              {task.category}
            </span>
          )}
          {task.dueDate && (
            <span
              className={`hidden items-center gap-1 text-xs sm:flex ${
                overdue
                  ? "font-medium text-destructive"
                  : "text-muted-foreground"
              }`}
            >
              <Calendar className="h-3 w-3" />
              {formatDueDate(task.dueDate)}
            </span>
          )}
          <Flag className={`h-3.5 w-3.5 ${priorityStyles[task.priority]}`} />
          <button
            onClick={onEdit}
            className="text-muted-foreground opacity-0 transition hover:text-foreground group-hover:opacity-100"
            aria-label="Edit task"
          >
            <Pencil className="h-4 w-4" />
          </button>
          <button
            onClick={onDelete}
            className="text-muted-foreground opacity-0 transition hover:text-destructive group-hover:opacity-100"
            aria-label="Delete task"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="mt-2 ml-9 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        {task.assignedBy ? (
          <span>Assigned by: {task.assignedBy.name}</span>
        ) : null}
        {task.assignees.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {task.assignees.map((a) => (
              <label
                key={a.userId}
                className={`flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 ${
                  a.completed
                    ? "border-accent-warm/60 bg-accent-warm/10 text-foreground"
                    : "border-border"
                }`}
                title={
                  a.userId === currentUserId
                    ? "Click to toggle your completion"
                    : a.name
                }
              >
                <input
                  type="checkbox"
                  checked={a.completed}
                  onChange={(e) => onToggleAssignee(a.userId, e.target.checked)}
                  disabled={a.userId !== currentUserId}
                  className="h-3 w-3"
                />
                {a.name}
              </label>
            ))}
            {task.assignees.length > 1 ? (
              <span className="rounded-full bg-muted px-2 py-0.5 font-medium text-foreground">
                {completionPercent(task)}% complete
              </span>
            ) : null}
          </div>
        ) : (
          <span>Unassigned</span>
        )}
      </div>
      {(task.description || task.category || task.dueDate) && (
        <div className="mt-2 ml-9 flex flex-wrap items-center gap-2 sm:hidden">
          {task.category && (
            <span className="flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              <Tag className="h-3 w-3" />
              {task.category}
            </span>
          )}
          {task.dueDate && (
            <span
              className={`flex items-center gap-1 text-xs ${
                overdue
                  ? "font-medium text-destructive"
                  : "text-muted-foreground"
              }`}
            >
              <Calendar className="h-3 w-3" />
              {formatDueDate(task.dueDate)}
            </span>
          )}
        </div>
      )}
      {task.description && (
        <p className="mt-2 ml-9 text-sm text-muted-foreground line-clamp-2">
          {task.description}
        </p>
      )}
    </li>
  );
}

function EditRow({
  task,
  onCancel,
  onSave,
  onDelete,
  allUsers,
  currentUser,
}: {
  task: Task;
  onCancel: () => void;
  onSave: (
    id: string,
    title: string,
    priority: Priority,
    category: string,
    dueDate: string,
    description: string,
    status: TaskStatus,
    assignee?: string | null,
  ) => void;
  onDelete: () => void;
  allUsers: { id: string; name: string; email: string }[];
  currentUser: { id: string; name: string; email: string; role: string };
}) {
  const [value, setValue] = useState(task.title);
  const [priority, setPriority] = useState<Priority>(task.priority);
  const [category, setCategory] = useState(task.category ?? "");
  const [dueDate, setDueDate] = useState(
    task.dueDate ? new Date(task.dueDate).toISOString().slice(0, 10) : "",
  );
  const [description, setDescription] = useState(task.description ?? "");
  const [status, setStatus] = useState<TaskStatus>(task.status);
  const [error, setError] = useState<string | null>(null);
  const [assignee, setAssignee] = useState<string | undefined>(
    task.userId ?? undefined,
  );
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const result = validateTitle(value);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onSave(
      task.id,
      result.value,
      priority,
      category,
      dueDate,
      description,
      status,
      assignee ?? null,
    );
  };

  return (
    <li className="rounded-xl border border-accent-warm bg-surface-elevated px-4 py-3 shadow-sm">
      <form onSubmit={submit} noValidate className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              if (error) setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                onCancel();
              }
            }}
            maxLength={MAX_TITLE}
            aria-invalid={error ? true : false}
            className="min-w-0 flex-1 bg-transparent px-1 py-1 text-base text-foreground outline-none"
          />
          <div className="flex items-center gap-1 rounded-lg bg-muted p-1">
            {(["low", "med", "high"] as Priority[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPriority(p)}
                className={`rounded-md px-2 py-1 text-xs font-medium capitalize transition ${
                  priority === p
                    ? "bg-surface-elevated text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as TaskStatus)}
            className="rounded-lg border border-border bg-background px-2 py-1.5 text-xs outline-none"
          >
            <option value="todo">To do</option>
            <option value="in_progress">In progress</option>
            <option value="done">Done</option>
          </select>
          {currentUser &&
            (currentUser.role === "ADMIN" || currentUser.role === "EDITOR") && (
              <select
                value={assignee ?? ""}
                onChange={(e) => setAssignee(e.target.value || undefined)}
                className="rounded-lg border border-border bg-background px-2 py-1.5 text-xs outline-none"
              >
                <option value="">Assign to me</option>
                {allUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.email})
                  </option>
                ))}
              </select>
            )}
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-lg border border-border bg-background px-2 py-1.5 text-xs outline-none"
          >
            <option value="">No category</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="rounded-lg border border-border bg-background px-2 py-1.5 text-xs outline-none"
          />
        </div>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={MAX_DESCRIPTION}
          rows={2}
          placeholder="Description…"
          className="w-full resize-none rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none"
        />
        <div className="flex items-center gap-2">
          <button
            type="submit"
            className="flex h-8 items-center justify-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition hover:opacity-90"
          >
            Save
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition hover:text-foreground"
            aria-label="Cancel edit"
          >
            <X className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition hover:text-destructive"
            aria-label="Delete task"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </li>
  );
}
