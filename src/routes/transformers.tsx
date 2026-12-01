import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Plus, Zap } from "lucide-react";
import { useRequireAuth } from "@/lib/route-guards";
import { authFetch } from "@/lib/auth";

export const Route = createFileRoute("/transformers")({
  head: () => ({
    meta: [
      { title: "Transformers — UEDCL Operations" },
      {
        name: "description",
        content: "Track UEDCL transformer assets and operating status.",
      },
    ],
  }),
  component: Transformers,
});

type Transformer = {
  id: string;
  serialNumber: string;
  name: string;
  location: string;
  district: string;
  ratingKva: number;
  status: "active" | "maintenance" | "offline";
  lastInspectedAt?: number;
};

const statusLabel = {
  active: "Active",
  maintenance: "Maintenance",
  offline: "Offline",
};

function Transformers() {
  const { user, ready } = useRequireAuth();
  const [items, setItems] = useState<Transformer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [serialNumber, setSerialNumber] = useState("");
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [district, setDistrict] = useState("");
  const [ratingKva, setRatingKva] = useState("");
  const [status, setStatus] = useState<Transformer["status"]>("active");

  useEffect(() => {
    if (!ready) return;
    void authFetch("/api/transformers")
      .then((res) =>
        res.ok
          ? res.json()
          : Promise.reject(new Error("Unable to load transformers")),
      )
      .then((data) => setItems(data.transformers ?? []))
      .catch((err) =>
        setError(
          err instanceof Error ? err.message : "Unable to load transformers",
        ),
      )
      .finally(() => setLoading(false));
  }, [ready]);

  if (!ready || !user) return null;

  const canManage = user.role === "ADMIN" || user.role === "EDITOR";

  const updateTransformer = async (
    id: string,
    patch: Record<string, unknown>,
  ) => {
    setError("");
    const res = await authFetch(`/api/transformers/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error ?? "Unable to update transformer.");
      return;
    }
    setItems((current) =>
      current.map((item) =>
        item.id === id ? { ...item, ...data.transformer } : item,
      ),
    );
  };

  const markInspected = async (item: Transformer) => {
    await updateTransformer(item.id, { lastInspectedAt: Date.now() });
  };

  const removeTransformer = async (item: Transformer) => {
    if (!window.confirm(`Remove ${item.name} (${item.serialNumber})?`)) return;
    setError("");
    const res = await authFetch(`/api/transformers/${item.id}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Unable to remove transformer.");
      return;
    }
    setItems((current) => current.filter((t) => t.id !== item.id));
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    const res = await authFetch("/api/transformers", {
      method: "POST",
      body: JSON.stringify({
        serialNumber,
        name,
        location,
        district,
        ratingKva: Number(ratingKva),
        status,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Unable to add transformer.");
      return;
    }
    setItems((current) => [data.transformer, ...current]);
    setSerialNumber("");
    setName("");
    setLocation("");
    setDistrict("");
    setRatingKva("");
    setStatus("active");
    setOpen(false);
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-6xl px-6 py-16 sm:py-20">
        <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm uppercase tracking-[0.2em] text-muted-foreground">
              Asset registry
            </p>
            <h1 className="mt-3 font-display text-5xl leading-none text-foreground sm:text-6xl">
              Transformers
            </h1>
            <p className="mt-4 text-muted-foreground">
              Active distribution assets across Kampala and the wider network.
            </p>
          </div>
          {canManage && (
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
            >
              <Plus className="h-4 w-4" />
              Add transformer
            </button>
          )}
        </header>

        {error ? (
          <div className="mb-6 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        ) : null}

        {open && (
          <form
            onSubmit={submit}
            className="mb-8 rounded-xl border border-border bg-surface-elevated p-6"
          >
            <h2 className="mb-4 text-sm font-medium uppercase tracking-[0.14em] text-muted-foreground">
              New asset
            </h2>
            <div className="grid gap-3 md:grid-cols-2">
              <input
                required
                value={serialNumber}
                onChange={(event) => setSerialNumber(event.target.value)}
                placeholder="Serial number"
                className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
              <input
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Asset name"
                className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
              <input
                required
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                placeholder="Location"
                className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
              <input
                required
                value={district}
                onChange={(event) => setDistrict(event.target.value)}
                placeholder="District"
                className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
              <input
                required
                type="number"
                min="1"
                value={ratingKva}
                onChange={(event) => setRatingKva(event.target.value)}
                placeholder="Rating in kVA"
                className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
              <select
                value={status}
                onChange={(event) =>
                  setStatus(event.target.value as Transformer["status"])
                }
                className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
              >
                <option value="active">Active</option>
                <option value="maintenance">Maintenance</option>
                <option value="offline">Offline</option>
              </select>
            </div>
            <button
              type="submit"
              className="mt-4 min-h-11 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
            >
              Save transformer
            </button>
          </form>
        )}

        {loading ? (
          <p className="text-sm text-muted-foreground">
            Loading transformer registry…
          </p>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
            No transformers have been registered.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => (
              <article
                key={item.id}
                className="rounded-xl border border-border bg-surface-elevated p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Zap className="size-5" />
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                      item.status === "active"
                        ? "bg-primary/10 text-primary"
                        : item.status === "maintenance"
                          ? "bg-accent-warm/10 text-accent-warm"
                          : "bg-destructive/10 text-destructive"
                    }`}
                  >
                    {statusLabel[item.status]}
                  </span>
                </div>
                <h2 className="mt-4 font-display text-xl text-foreground">
                  {item.name}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {item.serialNumber}
                </p>
                <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-4 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">Location</dt>
                    <dd className="mt-1 text-foreground">{item.location}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Rating</dt>
                    <dd className="mt-1 text-foreground">
                      {item.ratingKva} kVA
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-xs text-muted-foreground">District</dt>
                    <dd className="mt-1 text-foreground">{item.district}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-xs text-muted-foreground">
                      Last inspected
                    </dt>
                    <dd className="mt-1 text-foreground">
                      {item.lastInspectedAt
                        ? new Date(item.lastInspectedAt).toLocaleDateString()
                        : "Never"}
                    </dd>
                  </div>
                </dl>
                {canManage && (
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
                    <label className="text-xs text-muted-foreground">
                      Status
                      <select
                        value={item.status}
                        onChange={(event) =>
                          updateTransformer(item.id, {
                            status: event.target.value,
                          })
                        }
                        className="ml-2 rounded-lg border border-border bg-background px-2 py-1 text-sm"
                      >
                        <option value="active">Active</option>
                        <option value="maintenance">Maintenance</option>
                        <option value="offline">Offline</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      onClick={() => markInspected(item)}
                      className="rounded-lg border border-border px-2 py-1 text-xs font-medium text-foreground transition hover:bg-muted"
                    >
                      Mark inspected
                    </button>
                    <button
                      type="button"
                      onClick={() => removeTransformer(item)}
                      className="rounded-lg border border-destructive/30 px-2 py-1 text-xs font-medium text-destructive transition hover:bg-destructive/10"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
