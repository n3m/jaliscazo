// In-memory rate limiting, per process.
//
// State lives only in memory on purpose: client IPs are never written to the
// database or to logs. Counters reset when the server restarts, and they are
// not shared between instances.
import { NextResponse } from "next/server";

interface Bucket {
  count: number;
  resetAt: number;
}

const MAX_BUCKETS = 100_000;
const PRUNE_INTERVAL_MS = 60_000;

const globalStore = globalThis as typeof globalThis & {
  __jaliscazoRateLimit?: { buckets: Map<string, Bucket>; lastPrune: number };
};
const state = (globalStore.__jaliscazoRateLimit ??= {
  buckets: new Map<string, Bucket>(),
  lastPrune: 0,
});

function prune(now: number) {
  if (
    now - state.lastPrune < PRUNE_INTERVAL_MS &&
    state.buckets.size < MAX_BUCKETS
  ) {
    return;
  }
  state.lastPrune = now;
  for (const [key, bucket] of state.buckets) {
    if (bucket.resetAt <= now) state.buckets.delete(key);
  }
  // Still full of live buckets: drop the tenth that expires soonest. That
  // keeps the long-lived buckets (votes, logins) and leaves headroom, so the
  // map is not rescanned on every call.
  if (state.buckets.size >= MAX_BUCKETS) {
    const bySoonest = [...state.buckets.entries()].sort(
      (a, b) => a[1].resetAt - b[1].resetAt
    );
    for (const [key] of bySoonest.slice(0, Math.ceil(MAX_BUCKETS / 10))) {
      state.buckets.delete(key);
    }
  }
}

/**
 * Counts one hit against `key`. Returns null when the hit is allowed, or the
 * number of seconds to wait when the limit is already used up.
 */
export function rateLimit(
  key: string,
  limit: number,
  windowMs: number
): number | null {
  const now = Date.now();
  prune(now);

  const bucket = state.buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    state.buckets.set(key, { count: 1, resetAt: now + windowMs });
    return null;
  }
  if (bucket.count >= limit) {
    return Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
  }
  bucket.count += 1;
  return null;
}

/** Gives back one hit, for a request that was counted but then did not go through. */
export function rateLimitRelease(key: string): void {
  const bucket = state.buckets.get(key);
  if (bucket && bucket.count > 0) bucket.count -= 1;
}

export function tooManyRequests(retryAfterSeconds: number): NextResponse {
  return NextResponse.json(
    { error: "Too many requests" },
    { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } }
  );
}

/**
 * Client address as seen by the reverse proxy.
 *
 * X-Forwarded-For is a list that each proxy appends to, and a client can send
 * its own value, so only the entries added by our own proxies can be trusted.
 * TRUSTED_PROXY_HOPS is the number of proxies in front of the app (default 1):
 * the client is the entry that many positions from the right.
 */
export function getClientIp(request: Request): string {
  const hops = Math.max(1, Number(process.env.TRUSTED_PROXY_HOPS) || 1);
  const forwarded = (request.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  // With fewer entries than hops, every entry was written by one of our own
  // proxies, so the leftmost one is the best trusted observation. Clamping
  // also means a client-supplied entry is never picked over a proxy's.
  const ip = forwarded[Math.max(0, forwarded.length - hops)];

  // No proxy header at all (direct connection, e.g. local development): the
  // connection address is not available here, so all such callers share one
  // bucket. That fails closed: limits get stricter, never looser.
  if (!ip) return "unknown";
  return normalizeIp(ip);
}

/** Groups IPv6 addresses by /64, since one client usually owns the whole prefix. */
function normalizeIp(ip: string): string {
  let lower = ip.toLowerCase();
  // Some proxies append the source port: "1.2.3.4:5678" or "[2001:db8::1]:5678"
  const bracketed = lower.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracketed) lower = bracketed[1];
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(lower)) lower = lower.split(":")[0];
  if (!lower.includes(":")) return lower;
  if (lower.startsWith("::ffff:") && lower.includes(".")) return lower.slice(7);

  const [head, tail = ""] = lower.split("::");
  const headParts = head ? head.split(":") : [];
  const tailParts = tail ? tail.split(":") : [];
  const fill = lower.includes("::")
    ? Array(Math.max(0, 8 - headParts.length - tailParts.length)).fill("0")
    : [];
  return [...headParts, ...fill, ...tailParts].slice(0, 4).join(":") + "::/64";
}
