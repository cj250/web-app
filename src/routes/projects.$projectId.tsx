import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { useRequireAuth } from "@/lib/route-guards";
import { useProjects } from "@/hooks/use-projects";
import {
  useTasks,
  validateTitle,
  completionPercent,
  type Priority,
} from "@/hooks/use-tasks";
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
  const { updateProject, addMembers, removeMember } = useProjects();
  const [project, setProject] = useState<Project | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const {
    tasks,
    hydrated,
    addTask,
    cycleStatus,
    removeTask,
    toggleAssigneeCompletion,
  } = useTasks({ projectId });
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<Priority>("med");
  const [formError, setFormError] = useState<string | null>(null);
  const [allUsers, setAllUsers] = useState<
    { id: string; name: string; email: string }[]
  >([]);
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [memberPickId, setMemberPickId] = useState("");

  useEffect(() => {
    if (!ready) return;
    authFetch(`/api/projects/${projectId}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("Project not found.");
        const data = await res.json();
        setProject(data.project);
      })
      .catch((err) =>
        setLoadError(
          err instanceof Error ? err.message : "Unable to load project.",
        ),
      );
  }, [ready, projectId]);

  useEffect(() => {
    if (!ready || !user) return;
    if (user.role !== "ADMIN" && user.role !== "EDITOR") return;
    authFetch("/api/users")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data?.users)) {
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
      })
      .catch(() => {});
  }, [ready, user]);

  if (!ready || !user) return null;

  const canManage =
    project &&
    (project.ownerId === user.id ||
      user.role === "ADMIN" ||
      user.role === "EDITOR");

  const handleAddTask = (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const result = validateTitle(title);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    addTask({
      title: result.value,
      priority,
      projectId,
      assigneeIds: assigneeIds.length > 0 ? assigneeIds : undefined,
    });
    setTitle("");
    setAssigneeIds([]);
  };

  const handleAddMember = async () => {
    if (!memberPickId) return;
    const updated = await addMembers(projectId, [memberPickId]).catch(
      () => null,
    );
    if (updated) setProject(updated);
    setMemberPickId("");
  };

  const handleRemoveMember = async (userId: string) => {
    const updated = await removeMember(projectId, userId).catch(() => null);
    if (updated) setProject(updated);
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-3xl px-6 py-16 sm:py-20">
        <Link
          to="/projects"
          className="text-sm text-muted-foreground hover:text-foreground"
        >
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
                <h1 className="font-display text-4xl sm:text-5xl leading-none text-foreground">
                  {project.name}
                </h1>
                {project.status === "archived" ? (
                  <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                    Archived
                  </span>
                ) : null}
              </div>
              {project.description ? (
                <p className="mt-3 max-w-2xl text-muted-foreground">
                  {project.description}
                </p>
              ) : null}
              {canManage ? (
                <button
                  onClick={() =>
                    updateProject(project.id, {
                      status:
                        project.status === "archived" ? "active" : "archived",
                    }).then((p) => setProject(p))
                  }
                  className="mt-4 rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground"
                >
                  {project.status === "archived"
                    ? "Unarchive project"
                    : "Archive project"}
                </button>
              ) : null}
            </header>

            <section className="mb-8 rounded-xl border border-border bg-surface-elevated p-5 shadow-sm">
              <h2 className="mb-3 text-sm font-medium uppercase tracking-[0.14em] text-muted-foreground">
                Team ({project.members?.length ?? project.memberCount ?? 0})
              </h2>
              <div className="flex flex-wrap gap-2">
                {(project.members ?? []).map((m) => (
                  <span
                    key={m.userId}
                    className="flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1 text-xs text-foreground"
                  >
                    {m.name}
                    {m.roleInProject === "owner" ? (
                      <span className="text-muted-foreground">(owner)</span>
                    ) : canManage ? (
                      <button
                        onClick={() => handleRemoveMember(m.userId)}
                        className="ml-1 text-muted-foreground hover:text-destructive"
                        aria-label={`Remove ${m.name}`}
                      >
                        ×
                      </button>
                    ) : null}
                  </span>
                ))}
              </div>
              {canManage && allUsers.length > 0 ? (
                <div className="mt-3 flex gap-2">
                  <select
                    value={memberPickId}
                    onChange={(e) => setMemberPickId(e.target.value)}
                    className="rounded-lg border border-border bg-background px-3 py-2 text-xs outline-none"
                  >
                    <option value="">Add a member…</option>
                    {allUsers
                      .filter(
                        (u) =>
                          !(project.members ?? []).some(
                            (m) => m.userId === u.id,
                          ),
                      )
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                  </select>
                  <button
                    onClick={handleAddMember}
                    disabled={!memberPickId}
                    className="rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
                  >
                    Add
                  </button>
                </div>
              ) : null}
            </section>

            <form
              onSubmit={handleAddTask}
              className="mb-8 rounded-xl border border-border bg-surface-elevated p-5 shadow-sm"
            >
              {formError ? (
                <div className="mb-3 text-sm text-destructive">{formError}</div>
              ) : null}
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
              {(user.role === "ADMIN" || user.role === "EDITOR") &&
              allUsers.length > 0 ? (
                <div className="mt-3 flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">
                    Assign to (leave empty for yourself; pick several to share
                    the task)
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
            </form>

            {!hydrated ? (
              <div className="text-sm text-muted-foreground">
                Loading tasks…
              </div>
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
                          className={
                            task.status === "done"
                              ? "text-muted-foreground line-through"
                              : undefined
                          }
                        >
                          {task.title}
                        </span>
                        <span className="ml-2 text-xs text-muted-foreground">
                          {task.status === "in_progress"
                            ? "In progress"
                            : task.status === "done"
                              ? "Done"
                              : "To do"}
                        </span>
                      </button>
                      <button
                        onClick={() => removeTask(task.id)}
                        className="text-xs text-muted-foreground hover:text-destructive"
                      >
                        Remove
                      </button>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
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
                            >
                              <input
                                type="checkbox"
                                checked={a.completed}
                                onChange={(e) =>
                                  toggleAssigneeCompletion(
                                    task.id,
                                    a.userId,
                                    e.target.checked,
                                  )
                                }
                                disabled={a.userId !== user.id}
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
