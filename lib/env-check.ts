// Startup environment validation. Called from instrumentation.ts when the server boots.

/**
 * In production the payment gateway must be explicitly "razorpay". Anything else (including "simulated" and
 * simply forgetting to set it, which would default to simulated) is a deploy-time failure rather than a
 * silent hole where unsigned webhooks could confirm bookings. Outside production the default stays simulated.
 */
export function assertProductionEnv(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV !== "production") return;
  const mode = env.PAYMENT_GATEWAY_MODE?.trim().toLowerCase();
  if (mode !== "razorpay") {
    throw new Error(
      `Refusing to start: PAYMENT_GATEWAY_MODE must be "razorpay" when NODE_ENV is "production" ` +
        `(got ${mode ? `"${mode}"` : "nothing"}). The simulated gateway skips webhook signature checks.`,
    );
  }
}
