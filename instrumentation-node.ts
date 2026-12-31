// Node.js part of instrumentation.ts (kept in its own file so the edge build never bundles it).
// Next.js keeps serving (every request a 500) if this hook merely throws, so a bad production config
// logs the reason and exits the process: the deploy fails instead of limping along.
export async function registerNode() {
  const { assertProductionEnv, paymentModeLabel, productionEnvWarnings } =
    await import("./lib/env-check");
  try {
    assertProductionEnv();
  } catch (err) {
    console.error(`\n[startup] ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
  // Once per server start. Says which mode, never a key.
  const mode = paymentModeLabel();
  console.log(`[startup] payments: ${mode}${mode === "razorpay live" ? " (REAL MONEY)" : ""}`);
  for (const w of productionEnvWarnings()) console.warn(`[startup] WARNING: ${w}`);

  // Open the database connection now, so the first /api/health/deep check (2-second budget) does not
  // also pay for loading the Prisma engine. A failure here is not fatal: /api/health/deep reports it.
  try {
    const { prisma } = await import("./lib/prisma");
    await prisma.$connect();
  } catch (err) {
    console.error(
      "[startup] database not reachable yet:",
      err instanceof Error ? err.message : err,
    );
  }

  // `next dev` only: compile the webhook and session routes now, so the first Razorpay webhook (and the header's
  // first session check) after a restart does not wait several seconds for a compile. GET on the webhook route
  // just answers 405. Production builds have everything compiled already, so this never runs there.
  if (process.env.NODE_ENV === "development") {
    const base = `http://127.0.0.1:${process.env.PORT ?? 3000}`;
    setTimeout(() => {
      for (const path of ["/api/webhooks/razorpay", "/api/auth/session"]) {
        fetch(base + path).catch(() => {});
      }
    }, 3_000).unref();
  }

  // Stuck refund attempts (no gateway id after 10 minutes, e.g. the server stopped mid-refund): once now, then
  // every 10 minutes. Not awaited, so startup never waits on the gateway. The sweep takes a PostgreSQL advisory
  // lock, so with several containers only one sweeps at a time; `running` stops overlap within this process.
  const { sweepStuckRefunds, SWEEP_INTERVAL_MS } = await import("./lib/cancellation");
  let running = false;
  const sweep = async () => {
    if (running) return;
    running = true;
    try {
      const s = await sweepStuckRefunds();
      if (s.checked) {
        console.log(
          `[refund-sweep] checked ${s.checked}: ${s.adopted} found at the gateway, ${s.failed} marked failed, ${s.unresolved} unresolved`,
        );
      }
    } catch (err) {
      console.error("[refund-sweep] failed:", err instanceof Error ? err.message : err);
    } finally {
      running = false;
    }
  };
  void sweep();
  setInterval(sweep, SWEEP_INTERVAL_MS).unref();

  // Bookings still unpaid that Razorpay may have been paid for (a lost or late webhook): every 5 minutes, ask
  // Razorpay about bookings from the last 24 hours. Same pattern as above: advisory lock, not awaited, no overlap.
  const { reconcilePendingPayments, RECONCILE_INTERVAL_MS } =
    await import("./lib/payment-verification");
  let reconciling = false;
  const reconcile = async () => {
    if (reconciling) return;
    reconciling = true;
    try {
      const r = await reconcilePendingPayments();
      if (r.confirmed || r.flagged || r.errors) {
        console.log(
          `[payment-reconcile] checked ${r.checked}: ${r.confirmed} confirmed from Razorpay's answer, ${r.flagged} flagged, ${r.errors} errors`,
        );
      }
    } catch (err) {
      console.error("[payment-reconcile] failed:", err instanceof Error ? err.message : err);
    } finally {
      reconciling = false;
    }
  };
  void reconcile();
  setInterval(reconcile, RECONCILE_INTERVAL_MS).unref();
}
