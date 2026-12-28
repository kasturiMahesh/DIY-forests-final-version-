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
}
