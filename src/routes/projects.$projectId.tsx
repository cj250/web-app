import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { useRequireAuth } from "@/lib/route-guards";
import { useProjects } from "@/hooks/use-projects";
import { useTasks, validateTitle, type Priority } from "@/hooks/use-tasks";
import { authFetch } from "@/lib/auth";
import type { Project } from "@/hooks/use-projects";

export const Route = createFileRoute("/projects/$projectId")({
  head: () => ({
    meta: [{ title: "Project — Task Management" }],
  }),
  component: ProjectDetail,
});

function ProjectDetail() {
  const { projectId } = Route.useParams();
  const { user, ready } = useRequireAuth();
  const { updateProject } = useProjects();
  const [project, setProject] = useState<Project | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { tasks, hydrated, addTask, cycleStatus, removeTask } = useTasks({ projectId });
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<Priority>("med");
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    authFetch(`/api/projects/${projectId}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("Project not found.");
        const data = await res.json();
        setProject(data.project);
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : "Unable to load project."));
  }, [ready, projectId]);

  if (!ready || !user) return null;

  const canManage = project && (project.ownerId === user.id || user.role === "ADMIN" || user.role === "EDITOR");

  const handleAddTask = (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const result = validateTitle(title);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    addTask({ title: result.value, priority, projectId });
    setTitle("");
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-3xl px-6 py-16 sm:py-20">
        <Link to="/projects" className="text-sm text-muted-foreground hover:text-foreground">
          &larr; All projects
        </Link>

        {loadError ? (
          <div className="mt-6 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
            {loadError}
          </div>
        ) : !project ? (
          <div className="mt-6 text-sm text-muted-foreground">Loading…</div>
        ) : (
          <>
            <header className="mb-8 mt-4">
              <div className="flex items-center gap-3">
                <h1 className="font-display text-4xl sm:text-5xl leading-none text-foreground">{project.name}</h1>
                {project.status === "archived" ? (
                  <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                    Archived
                  </span>
                ) : null}
              </div>
              {project.description ? (
                <p className="mt-3 max-w-2xl text-muted-foreground">{project.description}</p>
              ) : null}
              {canManage ? (
                <button
                  onClick={() =>
                    updateProject(project.id, { status: project.status === "archived" ? "active" : "archived" }).then(
                      (p) => setProject(p),
                    )
                  }
                  className="mt-4 rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground"
                >
                  {project.status === "archived" ? "Unarchive project" : "Archive project"}
                </button>
              ) : null}
            </header>

            <form onSubmit={handleAddTask} className="mb-8 rounded-xl border border-border bg-surface-elevated p-5 shadow-sm">
              {formError ? <div className="mb-3 text-sm text-destructive">{formError}</div> : null}
              <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Add a task to this project…"
                  className="rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent-warm"
                />
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as Priority)}
                  className="rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none"
                >
                  <option value="low">Low</option>
                  <option value="med">Medium</option>
                  <option value="high">High</option>
                </select>
                <button
                  type="submit"
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
                >
                  Add task
                </button>
              </div>
            </form>

            {!hydrated ? (
              <div className="text-sm text-muted-foreground">Loading tasks…</div>
            ) : tasks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
                No tasks in this project yet.
              </div>
            ) : (
              <ul className="space-y-2">
                {tasks.map((task) => (
                  <li
                    key={task.id}
                    className="rounded-lg border border-border bg-surface-elevated px-4 py-3"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <button
                        onClick={() => cycleStatus(task.id)}
                        className="text-left text-sm text-foreground hover:underline"
                      >
                        <span
                          className={task.status === "done" ? "text-muted-foreground line-through" : undefined}
                        >
                          {task.title}
                        </span>
                        <span className="ml-2 text-xs text-muted-foreground">
                          {task.status === "in_progress" ? "In progress" : task.status === "done" ? "Done" : "To do"}
                        </span>
                      </button>
                      <button
                        onClick={() => removeTask(task.id)}
                        className="text-xs text-muted-foreground hover:text-destructive"
                      >
                        Remove
                      </button>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      Assigned to: {task.assignee?.name ?? "Unassigned"}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}
