import { useEffect, useState, useCallback } from "react";
import { authFetch } from "../lib/auth";
import { useAuth } from "./use-auth";

export type ProjectStatus = "active" | "archived";

export type ProjectMember = {
  userId: string;
  name: string;
  email: string;
  roleInProject: string;
};

export type Project = {
  id: string;
  name: string;
  description?: string;
  status: ProjectStatus;
  ownerId: string;
  createdAt: number;
  updatedAt: number;
  taskCount?: number;
  memberCount?: number;
  members?: ProjectMember[];
};

export function useProjects() {
  const { ready } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch("/api/projects");
      if (res.ok) {
        const data = await res.json();
        setProjects(Array.isArray(data.projects) ? data.projects : []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!ready) return;
    refresh();
  }, [refresh, ready]);

  const createProject = useCallback(
    async (input: { name: string; description?: string }) => {
      const res = await authFetch("/api/projects", {
        method: "POST",
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Unable to create project.");
      }
      const data = await res.json();
      setProjects((prev) => [data.project, ...prev]);
      return data.project as Project;
    },
    [],
  );

  const updateProject = useCallback(
    async (
      id: string,
      patch: Partial<Pick<Project, "name" | "description" | "status">>,
    ) => {
      const res = await authFetch(`/api/projects/${id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Unable to update project.");
      }
      const data = await res.json();
      setProjects((prev) => prev.map((p) => (p.id === id ? data.project : p)));
      return data.project as Project;
    },
    [],
  );

  const deleteProject = useCallback(async (id: string) => {
    const res = await authFetch(`/api/projects/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error ?? "Unable to delete project.");
    }
    setProjects((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const addMembers = useCallback(async (id: string, userIds: string[]) => {
    const res = await authFetch(`/api/projects/${id}/members`, {
      method: "POST",
      body: JSON.stringify({ userIds }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error ?? "Unable to add members.");
    }
    const data = await res.json();
    setProjects((prev) => prev.map((p) => (p.id === id ? data.project : p)));
    return data.project as Project;
  }, []);

  const removeMember = useCallback(async (id: string, userId: string) => {
    const res = await authFetch(`/api/projects/${id}/members/${userId}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error ?? "Unable to remove member.");
    }
    const data = await res.json();
    setProjects((prev) => prev.map((p) => (p.id === id ? data.project : p)));
    return data.project as Project;
  }, []);

  return {
    projects,
    loading,
    refresh,
    createProject,
    updateProject,
    deleteProject,
    addMembers,
    removeMember,
  };
}
