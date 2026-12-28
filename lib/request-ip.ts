// Client IP for coarse analytics and rate limiting (never for access control).
//
// Behind the load balancer every request carries X-Forwarded-For. Each proxy APPENDS the address it received
// the request from, so only the last TRUSTED_PROXY_HOPS entries were written by proxies we run; anything
// before them came from the client and can be forged. The client's address is therefore the entry that the
// outermost trusted proxy (the ALB) appended: the N-th from the end.
//
//   TRUSTED_PROXY_HOPS  number of proxies in front of the app that append to X-Forwarded-For (default 1: the
//                       ALB). 0 = no proxy: X-Forwarded-For is ignored entirely.
import { isIP } from "node:net";

export function trustedProxyHops(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.TRUSTED_PROXY_HOPS ?? "1");
  return Number.isInteger(n) && n >= 0 && n <= 5 ? n : 1;
}

/** The client address from an X-Forwarded-For value, trusting the last `hops` entries. */
export function ipFromForwardedFor(header: string | null, hops: number): string | null {
  if (!header || hops <= 0) return null;
  const parts = header
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < hops) return null;
  const ip = parts[parts.length - hops];
  return isIP(ip) ? ip : null;
}

export function clientIp(request: Request): string | null {
  return ipFromForwardedFor(request.headers.get("x-forwarded-for"), trustedProxyHops());
}
