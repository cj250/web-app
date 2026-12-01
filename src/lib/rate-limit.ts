// A lightweight, in-memory rate limiter. Good enough for a single-instance
// deployment; it resets on server restart and does not share state across
// multiple server processes. If this app is ever run behind a load balancer
// with more than one instance, replace this with a shared store (e.g. Redis)
// keyed the same way.

type Bucket = { count: number; windowStart: number };

const buckets = new Map<string, Bucket>();

// Periodically clear old buckets so this Map doesn't grow forever.
setInterval(
  () => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (now - bucket.windowStart > 10 * 60 * 1000) buckets.delete(key);
    }
  },
  5 * 60 * 1000,
).unref?.();

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): boolean {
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

// Whether X-Forwarded-For may be trusted for client IP resolution. It is
// client-controlled unless the app sits behind a proxy that (re)writes the
// header. Deployments reachable directly (no trusted proxy in front) MUST set
// TRUST_PROXY=false; otherwise anyone can spoof the header and bypass the
// login/register limits. Defaults to true because this app's standard
// deployment (Cloudflare/Lovable) always sets X-Forwarded-For itself.
const TRUST_PROXY = process.env.TRUST_PROXY !== "false";

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IPV6_RE = /^[0-9a-f:]+$/i;

function isValidIp(ip: string): boolean {
  if (IPV4_RE.test(ip)) {
    // Each octet must be a number 0-255.
    return ip.split(".").every((octet) => Number(octet) <= 255);
  }
  if (ip.includes(":")) return IPV6_RE.test(ip);
  return false;
}

export function getClientIp(request: Request): string {
  if (TRUST_PROXY) {
    const forwarded = request.headers.get("x-forwarded-for");
    if (forwarded) {
      // Take the first valid IP in the chain; ignore garbage entries that
      // would otherwise poison the bucket key.
      const candidates = forwarded.split(",");
      for (const candidate of candidates) {
        const ip = candidate.trim();
        if (isValidIp(ip)) return ip;
      }
    }
    const realIp = request.headers.get("x-real-ip");
    if (realIp && isValidIp(realIp.trim())) return realIp.trim();
  }
  return "unknown";
}
