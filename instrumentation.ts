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
}
