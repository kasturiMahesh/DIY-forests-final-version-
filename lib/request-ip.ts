// Client IP for coarse analytics and rate limiting (never for access control).
//
// Behind a proxy every request carries X-Forwarded-For. A proxy APPENDS the address it received the request
// from, so only the last TRUSTED_PROXY_HOPS entries were written by proxies we run; anything before them came
// from the client and can be forged. The client's address is therefore the entry that the outermost trusted
// proxy appended: the N-th from the end.
//   - AWS load balancer (ECS): appends, so a forged "6.6.6.6, <client>" arrives; the last entry is the client.
//   - Caddy (Lightsail, deploy/lightsail/Caddyfile): with no trusted_proxies it REPLACES the header with the
//     single address it saw (IPv6 without brackets), so the last (only) entry is the client.
//
//   TRUSTED_PROXY_HOPS  number of proxies in front of the app that append to X-Forwarded-For (default 1: the
//                       load balancer or Caddy). 0 = no proxy: X-Forwarded-For is ignored entirely.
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
