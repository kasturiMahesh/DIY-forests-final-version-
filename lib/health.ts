// Health checks (server only).
// - GET /api/health: liveness, for the load balancer. Never touches the database, so a database outage does not make
//   ECS replace every healthy container (which would not help and would drop all traffic).
// - GET /api/health/deep: the database answers SELECT 1 within 2 seconds, for CloudWatch / uptime alarms.
import { prisma } from "./prisma";

export const DEEP_TIMEOUT_MS = 2_000;
export const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

/** True when `check` (default: SELECT 1) resolves within `timeoutMs`. Never throws; logs only the error message. */
export async function databaseHealthy(
  opts: { timeoutMs?: number; check?: () => Promise<unknown> } = {},
): Promise<boolean> {
  const check = opts.check ?? (() => prisma.$queryRaw`SELECT 1`);
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      check(),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("database timeout")),
          opts.timeoutMs ?? DEEP_TIMEOUT_MS,
        );
      }),
    ]);
    return true;
  } catch (err) {
    console.error("[health] database check failed:", err instanceof Error ? err.message : err);
    return false;
  } finally {
    clearTimeout(timer);
  }
}
