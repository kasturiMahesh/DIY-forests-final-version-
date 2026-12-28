import "./helpers";
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { cleanup, prisma } from "./helpers";
import { databaseHealthy } from "../lib/health";
import { GET as liveness } from "../app/api/health/route";
import { GET as deep } from "../app/api/health/deep/route";

// The server connects at startup (instrumentation-node.ts); do the same, so the first query is not a cold start.
before(() => prisma.$connect());
after(cleanup);

describe("health checks", () => {
  test("/api/health: 200 { ok: true }, no-store, and never queries the database", async () => {
    const original = prisma.$queryRaw;
    let queried = false;
    (prisma as unknown as { $queryRaw: unknown }).$queryRaw = () => {
      queried = true;
      throw new Error("must not be called");
    };
    try {
      const res = liveness();
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { ok: true });
      assert.match(res.headers.get("cache-control") ?? "", /no-store/);
      assert.equal(queried, false);
    } finally {
      (prisma as unknown as { $queryRaw: unknown }).$queryRaw = original;
    }
  });

  test("/api/health/deep: 200 { ok: true } when the database answers", async () => {
    const res = await deep();
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.match(res.headers.get("cache-control") ?? "", /no-store/);
  });

  test("/api/health/deep: 503 { ok: false } when the database fails, with no error detail", async () => {
    const original = prisma.$queryRaw;
    (prisma as unknown as { $queryRaw: unknown }).$queryRaw = () =>
      Promise.reject(new Error("connection refused at 10.0.0.5:5432"));
    try {
      const res = await deep();
      assert.equal(res.status, 503);
      assert.deepEqual(await res.json(), { ok: false });
    } finally {
      (prisma as unknown as { $queryRaw: unknown }).$queryRaw = original;
    }
  });

  test("databaseHealthy: false when the check takes longer than the timeout", async () => {
    const started = Date.now();
    const ok = await databaseHealthy({
      timeoutMs: 100,
      check: () => new Promise((r) => setTimeout(r, 2_000).unref()),
    });
    assert.equal(ok, false);
    assert.ok(Date.now() - started < 1_000, "answers at the timeout, not when the query ends");
  });

  test("databaseHealthy: true for a fast check", async () => {
    assert.equal(await databaseHealthy({ timeoutMs: 500, check: async () => 1 }), true);
  });
});
