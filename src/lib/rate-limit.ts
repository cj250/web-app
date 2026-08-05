// A lightweight, in-memory rate limiter. Good enough for a single-instance
// student/internship deployment; it resets on server restart and does not
// share state across multiple server processes. If this app is ever run
// behind a load balancer with more than one instance, replace this with a
// shared store (e.g. Redis) keyed the same way.

type Bucket = { count: number; windowStart: number };

const buckets = new Map<string, Bucket>();

// Periodically clear old buckets so this Map doesn't grow forever.
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) {
    if (now - bucket.windowStart > 10 * 60 * 1000) buckets.delete(key);
  }
}, 5 * 60 * 1000).unref?.();

export function checkRateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const existing = buckets.get(key);

  if (!existing || now - existing.windowStart > windowMs) {
    buckets.set(key, { count: 1, windowStart: now });
    return true;
  }

  if (existing.count >= limit) {
    return false;
  }

  existing.count += 1;
  return true;
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip") ?? "unknown";
}
