import { cleanup, prisma, resetDb } from "./helpers";
import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { createRateLimiter } from "../lib/rate-limit";

// Each "server" is its own PrismaClient: its own connection pool to the same (test) database, as separate Next.js
// processes would have.
const servers: PrismaClient[] = [];
function startServer() {
  const db = new PrismaClient();
  servers.push(db);
  return { db, allow: createRateLimiter(db) };
}

beforeEach(resetDb);
after(async () => {
  await Promise.all(servers.map((s) => s.$disconnect()));
  await cleanup();
});

const WINDOW = 15 * 60_000;
// Fixed, mid-window clock, so the test never straddles a window boundary.
const T = Math.floor(Date.now() / WINDOW) * WINDOW + 60_000;

describe("rate limit (PostgreSQL, shared by servers)", () => {
  it("three servers hitting one key in parallel get exactly `limit` allowed in total", async () => {
    const [a, b, c] = [startServer(), startServer(), startServer()];
    const hits = Array.from({ length: 30 }, (_, i) =>
      [a, b, c][i % 3].allow("test:ip:1.2.3.4", 10, WINDOW, T),
    );
    const results = await Promise.all(hits);
    assert.equal(results.filter(Boolean).length, 10);
    const row = await prisma.rateLimitCounter.findFirstOrThrow();
    assert.equal(row.count, 30, "every hit was counted, none lost to a race");
  });

  it("server B sees what server A used up", async () => {
    const a = startServer();
    const b = startServer();
    for (let i = 0; i < 3; i++) assert.equal(await a.allow("test:email:x", 3, WINDOW, T), true);
    assert.equal(await b.allow("test:email:x", 3, WINDOW, T), false);
  });

  it("survives a restart: a new server process starts from the stored count", async () => {
    const first = startServer();
    for (let i = 0; i < 5; i++) await first.allow("test:restart", 5, WINDOW, T);
    await first.db.$disconnect();
    const restarted = startServer();
    assert.equal(await restarted.allow("test:restart", 5, WINDOW, T + 1000), false);
  });

  it("a new window starts fresh; keys and window lengths are independent", async () => {
    const a = startServer();
    for (let i = 0; i < 2; i++) await a.allow("test:k", 2, WINDOW, T);
    assert.equal(await a.allow("test:k", 2, WINDOW, T), false);
    assert.equal(await a.allow("test:other", 2, WINDOW, T), true, "another key");
    assert.equal(await a.allow("test:k", 2, 60_000, T), true, "same key, another window length");
    assert.equal(await a.allow("test:k", 2, WINDOW, T + WINDOW), true, "next window");
  });
});
