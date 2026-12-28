// Runs once when the Next.js server boots (not during `next build`).
// Next.js keeps serving (every request a 500) if this hook merely throws, so a bad production config
// logs the reason and exits the process: the deploy fails instead of limping along.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { assertProductionEnv, paymentModeLabel } = await import("./lib/env-check");
  try {
    assertProductionEnv();
  } catch (err) {
    console.error(`\n[startup] ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
  // Once per server start. Says which mode, never a key.
  const mode = paymentModeLabel();
  console.log(`[startup] payments: ${mode}${mode === "razorpay live" ? " (REAL MONEY)" : ""}`);

  // Open the database connection now, so the load balancer's first health check (2-second budget) does not
  // also pay for loading the Prisma engine. A failure here is not fatal: /api/health reports it.
  try {
    const { prisma } = await import("./lib/prisma");
    await prisma.$connect();
  } catch (err) {
    console.error(
      "[startup] database not reachable yet:",
      err instanceof Error ? err.message : err,
    );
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
}
