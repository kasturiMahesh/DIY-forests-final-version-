// Client IP for coarse analytics and rate limiting. X-Forwarded-For is only trustworthy behind a proxy you
// control (set one up in production); here it is used for statistics and abuse throttling, never for access
// control, so a spoofed value at worst skews a country number.
import { isIP } from "node:net";

export function clientIp(request: Request): string | null {
  const fwd = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const real = request.headers.get("x-real-ip")?.trim();
  const ip = fwd || real || null;
  return ip && isIP(ip) ? ip : null;
}
