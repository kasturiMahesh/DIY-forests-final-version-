// Tiny fixed-window, in-memory limiter for the two public video endpoints (anyone can call them).
// Per server process only; good enough to blunt casual spam. Swap for a shared store if you ever run
// several instances.
const hits = new Map<string, { count: number; resetAt: number }>();

export function allow(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  if (hits.size > 5000) for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
  const h = hits.get(key);
  if (!h || h.resetAt <= now) {
    hits.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  h.count += 1;
  return h.count <= limit;
}
