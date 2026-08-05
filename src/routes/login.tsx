import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { useAuth } from "@/hooks/use-auth";
import { clearSessionV1LocalStorage } from "@/lib/session";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Login — Task Management" },
      { name: "description", content: "Sign in to your task management workspace." },
    ],
  }),
  component: Login,
});

function Login() {
  const navigate = useNavigate();
  const { user, ready, login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    clearSessionV1LocalStorage();
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (user) {
      navigate({ to: user.role === "ADMIN" ? "/admin" : "/dashboard" });
    }
  }, [navigate, ready, user]);

  const fillAdminDemo = () => {
    setEmail("admin@tasks.app");
    setPassword("admin123");
    setError(null);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    const result = await login(email, password);
    setSubmitting(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    // Redirect is handled by the effect above once `user` updates from context.
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-md px-6 py-20">
        <div className="rounded-3xl border border-border bg-surface-elevated p-8 shadow-sm">
          <div className="mb-6">
            <h1 className="text-3xl font-semibold text-foreground">Sign in</h1>
            <p className="mt-2 text-sm text-muted-foreground">Enter your credentials to continue.</p>
          </div>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-2 block text-sm font-medium text-foreground">Email</label>
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                className="w-full rounded-xl border border-border bg-background px-4 py-3 text-sm outline-none focus:border-accent-warm"
              />
            </div>
            <div>
              <label className="mb-2 block text-sm font-medium text-foreground">Password</label>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                className="w-full rounded-xl border border-border bg-background px-4 py-3 text-sm outline-none focus:border-accent-warm"
              />
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
            >
              {submitting ? "Signing in…" : "Sign in"}
            </button>
            <div className="grid gap-3 pt-4 sm:grid-cols-2">
              <button
                type="button"
                onClick={fillAdminDemo}
                className="w-full rounded-xl border border-border bg-background px-4 py-3 text-sm font-medium text-foreground transition hover:bg-muted"
              >
                Use admin account
              </button>
              <a
                href="/register"
                className="inline-flex items-center justify-center rounded-xl border border-border bg-background px-4 py-3 text-sm font-semibold text-foreground transition hover:bg-muted"
              >
                Register as user
              </a>
            </div>
            <p className="text-center text-sm text-muted-foreground">
              Admin credentials: admin@tasks.app / admin123
            </p>
          </form>
        </div>
      </div>
    </div>
  );
}
