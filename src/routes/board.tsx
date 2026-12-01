import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Calendar, Flag, GripVertical, Tag } from "lucide-react";

import {
  useTasks,
  isOverdue,
  formatDueDate,
  type Task,
  type TaskStatus,
} from "@/hooks/use-tasks";
import { useRequireAuth } from "@/lib/route-guards";

export const Route = createFileRoute("/board")({
  head: () => ({
    meta: [
      { title: "Board — Task Management" },
      { name: "description", content: "Kanban board view of your tasks." },
    ],
  }),
  component: Board,
});

const columns: { status: TaskStatus; label: string; accent: string }[] = [
  { status: "todo", label: "To do", accent: "border-t-muted-foreground" },
  {
    status: "in_progress",
    label: "In progress",
    accent: "border-t-accent-warm",
  },
  { status: "done", label: "Done", accent: "border-t-primary" },
];

const priorityStyles: Record<Task["priority"], string> = {
  low: "text-muted-foreground",
  med: "text-accent-warm",
  high: "text-destructive",
};

function Board() {
  const { user, ready } = useRequireAuth();
  const { tasks, updateTask } = useTasks();
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<TaskStatus | null>(null);

  const grouped = useMemo(() => {
    const map: Record<TaskStatus, Task[]> = {
      todo: [],
      in_progress: [],
      done: [],
    };
    const order = { high: 0, med: 1, low: 2 } as const;
    for (const t of tasks) map[t.status].push(t);
    for (const key of Object.keys(map) as TaskStatus[]) {
      map[key].sort((a, b) => {
        if (order[a.priority] !== order[b.priority])
          return order[a.priority] - order[b.priority];
        return b.createdAt - a.createdAt;
      });
    }
    return map;
  }, [tasks]);

  if (!ready || !user) return null;

  const moveTask = (id: string, status: TaskStatus) => {
    const task = tasks.find((t) => t.id === id);
    if (task && task.status !== status) updateTask(id, { status });
  };

  const handleDragStart = (id: string) => (e: React.DragEvent) => {
    e.dataTransfer.setData("text/plain", id);
    e.dataTransfer.effectAllowed = "move";
    setDraggingId(id);
  };

  const handleDragEnd = () => {
    setDraggingId(null);
    setDropTarget(null);
  };

  const handleDragOver = (status: TaskStatus) => (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDropTarget(status);
  };

  const handleDrop = (status: TaskStatus) => (e: React.DragEvent) => {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain");
    if (id) moveTask(id, status);
    setDraggingId(null);
    setDropTarget(null);
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-6xl px-6 py-16 sm:py-20">
        <header className="mb-10">
          <p className="text-sm uppercase tracking-[0.2em] text-muted-foreground">
            Kanban
          </p>
          <h1 className="mt-3 font-display text-5xl sm:text-6xl leading-none text-foreground">
            Board
          </h1>
          <p className="mt-4 text-muted-foreground">
            Drag and drop tasks between columns to update their status.
          </p>
        </header>

        <div className="grid gap-4 md:grid-cols-3">
          {columns.map((col) => {
            const isDropTarget =
              dropTarget === col.status && draggingId !== null;
            return (
              <section
                key={col.status}
                onDragOver={handleDragOver(col.status)}
                onDragLeave={() => setDropTarget(null)}
                onDrop={handleDrop(col.status)}
                className={`rounded-xl border border-border bg-surface-elevated border-t-4 transition-colors ${col.accent} ${
                  isDropTarget
                    ? "border-accent-warm bg-accent-warm/5 ring-2 ring-accent-warm/30"
                    : ""
                }`}
              >
                <div className="flex items-center justify-between border-b border-border px-4 py-3">
                  <h2 className="font-display text-lg text-foreground">
                    {col.label}
                  </h2>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                    {grouped[col.status].length}
                  </span>
                </div>
                <ul className="min-h-[120px] space-y-2 p-3">
                  {grouped[col.status].length === 0 && (
                    <li
                      className={`rounded-lg border border-dashed py-8 text-center text-xs transition-colors ${
                        isDropTarget
                          ? "border-accent-warm text-accent-warm"
                          : "border-border text-muted-foreground"
                      }`}
                    >
                      {isDropTarget ? "Drop here" : "Empty"}
                    </li>
                  )}
                  {grouped[col.status].map((task) => (
                    <BoardCard
                      key={task.id}
                      task={task}
                      isDragging={draggingId === task.id}
                      onDragStart={handleDragStart(task.id)}
                      onDragEnd={handleDragEnd}
                    />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function BoardCard({
  task,
  isDragging,
  onDragStart,
  onDragEnd,
}: {
  task: Task;
  isDragging: boolean;
  onDragStart: (e: React.DragEvent) => void;
  onDragEnd: () => void;
}) {
  const overdue = isOverdue(task);

  return (
    <li
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={`cursor-grab rounded-lg border border-border bg-background p-3 shadow-sm transition active:cursor-grabbing ${
        isDragging ? "opacity-40" : "hover:border-accent-warm/40"
      }`}
    >
      <div className="flex items-start gap-2">
        <GripVertical
          className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/50"
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p
              className={`text-sm font-medium ${
                task.status === "done"
                  ? "text-muted-foreground line-through"
                  : "text-foreground"
              }`}
            >
              {task.title}
            </p>
            <Flag
              className={`h-3.5 w-3.5 shrink-0 ${priorityStyles[task.priority]}`}
            />
          </div>
          {task.description && (
            <p className="mt-1.5 text-xs text-muted-foreground line-clamp-2">
              {task.description}
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {task.category && (
              <span className="flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                <Tag className="h-2.5 w-2.5" />
                {task.category}
              </span>
            )}
            {task.dueDate && (
              <span
                className={`flex items-center gap-1 text-[10px] ${
                  overdue
                    ? "font-medium text-destructive"
                    : "text-muted-foreground"
                }`}
              >
                <Calendar className="h-2.5 w-2.5" />
                {formatDueDate(task.dueDate)}
              </span>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}
