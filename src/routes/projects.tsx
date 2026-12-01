import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";

import { useRequireAuth } from "@/lib/route-guards";
import { useProjects } from "@/hooks/use-projects";

export const Route = createFileRoute("/projects")({
  head: () => ({
    meta: [
      { title: "Projects — Task Management" },
      { name: "description", content: "Create and manage projects." },
    ],
  }),
  component: Projects,
});

function Projects() {
  const { user, ready } = useRequireAuth();
  const { projects, loading, createProject, updateProject, deleteProject } =
    useProjects();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!ready || !user) return null;

  const canManage = (ownerId: string) =>
    ownerId === user.id || user.role === "ADMIN" || user.role === "EDITOR";

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Project name is required.");
      return;
    }
    setSubmitting(true);
    try {
      await createProject({
        name: trimmed,
        description: description.trim() || undefined,
      });
      setName("");
      setDescription("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to create project.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleArchiveToggle = async (
    id: string,
    status: "active" | "archived",
  ) => {
    await updateProject(id, {
      status: status === "active" ? "archived" : "active",
    }).catch(() => {});
  };

  const handleDelete = async (id: string) => {
    if (
      !window.confirm(
        "Delete this project? Tasks in it will be kept but unassigned from any project.",
      )
    )
      return;
    await deleteProject(id).catch(() => {});
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-4xl px-6 py-16 sm:py-20">
        <header className="mb-8">
          <p className="text-sm uppercase tracking-[0.2em] text-muted-foreground">
            Organize your work
          </p>
          <h1 className="mt-3 font-display text-5xl sm:text-6xl leading-none text-foreground">
            Projects
          </h1>
          <p className="mt-4 max-w-2xl text-muted-foreground">
            Group tasks under a project. Anyone can view all projects; only the
            project owner, admins, and editors can edit or delete one.
          </p>
        </header>

        <form
          onSubmit={handleCreate}
          className="mb-10 rounded-xl border border-border bg-surface-elevated p-6 shadow-sm"
        >
          <h2 className="mb-4 text-sm font-medium uppercase tracking-[0.14em] text-muted-foreground">
            New project
          </h2>
          {error ? (
            <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Project name"
              className="rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent-warm"
              maxLength={120}
            />
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Description (optional)"
              className="rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent-warm"
              maxLength={500}
            />
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60"
            >
              {submitting ? "Creating…" : "Create project"}
            </button>
          </div>
        </form>

        {loading ? (
          <div className="text-sm text-muted-foreground">Loading projects…</div>
        ) : projects.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
            No projects yet. Create your first one above.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {projects.map((project) => (
              <div
                key={project.id}
                className="flex flex-col rounded-xl border border-border bg-surface-elevated p-5 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <Link
                    to="/projects/$projectId"
                    params={{ projectId: project.id }}
                    className="font-display text-xl leading-tight text-foreground hover:underline"
                  >
                    {project.name}
                  </Link>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      project.status === "archived"
                        ? "bg-muted text-muted-foreground"
                        : "bg-accent/15 text-accent-foreground"
                    }`}
                  >
                    {project.status === "archived" ? "Archived" : "Active"}
                  </span>
                </div>
                {project.description ? (
                  <p className="mt-2 text-sm text-muted-foreground line-clamp-2">
                    {project.description}
                  </p>
                ) : null}
                <div className="mt-3 text-xs text-muted-foreground">
                  {project.taskCount ?? 0} task
                  {project.taskCount === 1 ? "" : "s"}
                </div>
                {canManage(project.ownerId) ? (
                  <div className="mt-4 flex gap-2 text-xs">
                    <button
                      onClick={() =>
                        handleArchiveToggle(project.id, project.status)
                      }
                      className="rounded-lg border border-border px-3 py-1.5 text-muted-foreground hover:text-foreground"
                    >
                      {project.status === "archived" ? "Unarchive" : "Archive"}
                    </button>
                    <button
                      onClick={() => handleDelete(project.id)}
                      className="rounded-lg border border-destructive/30 px-3 py-1.5 text-destructive hover:bg-destructive/10"
                    >
                      Delete
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
