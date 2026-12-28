// Fixed-window rate limiter, stored in PostgreSQL (RateLimitCounter) so the limits are shared by every server and
// survive restarts. Each hit is ONE atomic statement: INSERT the window's row with count 1, or, if it exists,
// increment it, and return the new count. Concurrent hits from any number of servers are serialised by the row's
// primary key, so the count is exact.
//
// Windows are aligned to the clock (e.g. 10:00-10:15 for a 15-minute window). As with any fixed window, a burst
// that straddles a boundary can get up to 2x the limit in a short time.
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

export type AllowFn = (
  key: string,
  limit: number,
  windowMs: number,
  now?: number,
) => Promise<boolean>;

/** How often (per hit) to delete expired rows. */
const CLEANUP_CHANCE = 0.01;
const MAX_KEY = 500;

type Db = Pick<Prisma.TransactionClient, "$queryRaw" | "$executeRaw">;

/** A limiter over a given client. The app uses `allow` below; tests build one per simulated server. */
export function createRateLimiter(db: Db): AllowFn {
  return async function allow(key, limit, windowMs, now = Date.now()) {
    const start = Math.floor(now / windowMs) * windowMs;
    const windowStart = new Date(start);
    const expiresAt = new Date(start + windowMs);
    // The window length is part of the key, so two limits on the same key never share a counter.
    const k = `${key.slice(0, MAX_KEY)}|${windowMs}`;
    const rows = await db.$queryRaw<{ count: number }[]>`
      INSERT INTO "RateLimitCounter" ("key", "windowStart", "count", "expiresAt")
      VALUES (${k}, ${windowStart}, 1, ${expiresAt})
      ON CONFLICT ("key", "windowStart") DO UPDATE SET "count" = "RateLimitCounter"."count" + 1
      RETURNING "count"`;
    if (Math.random() < CLEANUP_CHANCE) {
      db.$executeRaw`DELETE FROM "RateLimitCounter" WHERE "expiresAt" < ${new Date(now)}`.catch(
        (err: unknown) => console.error("[rate-limit] cleanup failed", err),
      );
    }
    return Number(rows[0]?.count ?? Infinity) <= limit;
  };
}

/** Returns true if this hit is within `limit` hits per `windowMs` for `key`. */
export const allow: AllowFn = createRateLimiter(prisma);
