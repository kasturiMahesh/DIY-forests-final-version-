// Startup environment validation. Called from instrumentation.ts when the server boots, and by the Docker
// entrypoint (scripts/docker-entrypoint.ts) before it runs migrations, so a bad production config fails the
// deploy instead of limping along.
//
// LOCAL_PRODUCTION_CHECK=true is an escape hatch for ONE purpose: running the production image on a laptop
// (NODE_ENV=production against a local database) with the simulated payment gateway and file email. It is
// honoured only when the site URL is http(s)://localhost or 127.0.0.1, so it cannot switch those on in a real
// deployment: there, setting it is itself a startup error.
import {
  ADMIN_TWO_STEP_OFF_WARNING,
  adminTwoStepEnabled,
  adminTwoStepProblem,
} from "./admin-two-step";
import { totpKeyProblem } from "./totp-key";

type Env = NodeJS.ProcessEnv;

const PLACEHOLDER_SECRET = "replace-with-a-generated-secret";

const siteUrl = (env: Env) => env.AUTH_URL ?? env.NEXTAUTH_URL ?? "";

function isLocalhostUrl(value: string): boolean {
  try {
    const host = new URL(value).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  } catch {
    return false;
  }
}

/** True only for the documented local production check (see the header comment). */
export function isLocalProductionCheck(env: Env = process.env): boolean {
  return env.LOCAL_PRODUCTION_CHECK === "true" && isLocalhostUrl(siteUrl(env));
}

export type PaymentModeLabel = "simulated" | "razorpay test" | "razorpay live";

/** Razorpay is used in live mode only when RAZORPAY_ALLOW_LIVE is exactly "true". */
export const liveRazorpayAllowed = (env: Env = process.env) => env.RAZORPAY_ALLOW_LIVE === "true";

/**
 * Problems with the Razorpay keys, in ANY environment, whenever PAYMENT_GATEWAY_MODE is "razorpay":
 * RAZORPAY_ALLOW_LIVE=true needs an rzp_live_ key; without it only an rzp_test_ key is accepted. A mismatch in
 * either direction refuses to start, so live money can never be taken by accident (or tested by accident).
 */
export function razorpayKeyProblems(env: Env = process.env): string[] {
  if (env.PAYMENT_GATEWAY_MODE?.trim().toLowerCase() !== "razorpay") return [];
  const key = env.RAZORPAY_KEY_ID?.trim() ?? "";
  const live = liveRazorpayAllowed(env);
  if (
    env.RAZORPAY_ALLOW_LIVE !== undefined &&
    !["true", "false"].includes(env.RAZORPAY_ALLOW_LIVE)
  ) {
    return [`RAZORPAY_ALLOW_LIVE must be "true" or "false" (got "${env.RAZORPAY_ALLOW_LIVE}").`];
  }
  if (!key) return ["RAZORPAY_KEY_ID is not set."];
  if (live && !key.startsWith("rzp_live_")) {
    return [
      "RAZORPAY_ALLOW_LIVE=true but RAZORPAY_KEY_ID is not a live key (rzp_live_...). Use the live key, or remove RAZORPAY_ALLOW_LIVE to stay in Test Mode.",
    ];
  }
  if (!live && key.startsWith("rzp_live_")) {
    return [
      'RAZORPAY_KEY_ID is a LIVE key (rzp_live_...) but RAZORPAY_ALLOW_LIVE is not "true". Set RAZORPAY_ALLOW_LIVE=true to take real payments, or use a test key.',
    ];
  }
  if (!live && !key.startsWith("rzp_test_")) {
    return ["RAZORPAY_KEY_ID must be a test key (rzp_test_...) unless RAZORPAY_ALLOW_LIVE=true."];
  }
  return [];
}

/** Which payment mode is active, for the one startup log line. Never includes a key. */
export function paymentModeLabel(env: Env = process.env): PaymentModeLabel {
  if (env.PAYMENT_GATEWAY_MODE?.trim().toLowerCase() !== "razorpay") return "simulated";
  return liveRazorpayAllowed(env) ? "razorpay live" : "razorpay test";
}

/**
 * Every problem with a production configuration, as plain sentences (empty when it is fine, and always empty
 * outside production). Never includes a secret's value.
 */
export function productionEnvProblems(env: Env = process.env): string[] {
  if (env.NODE_ENV !== "production") return [];
  const problems: string[] = [];
  const local = isLocalProductionCheck(env);

  if (env.LOCAL_PRODUCTION_CHECK === "true" && !local) {
    problems.push(
      "LOCAL_PRODUCTION_CHECK=true is only allowed when NEXTAUTH_URL is a localhost URL. Remove it.",
    );
  }

  if (!env.DATABASE_URL) problems.push("DATABASE_URL is not set.");

  const secret = env.AUTH_SECRET ?? env.NEXTAUTH_SECRET ?? "";
  if (!secret || secret === PLACEHOLDER_SECRET || secret.length < 32) {
    problems.push("NEXTAUTH_SECRET must be set to a random value of at least 32 characters.");
  }

  const url = siteUrl(env);
  if (!url) {
    problems.push("NEXTAUTH_URL must be set to the public site URL (https://...).");
  } else if (!local && !url.startsWith("https://")) {
    problems.push(`NEXTAUTH_URL must start with https:// in production (got "${url}").`);
  }

  if (env.AUTH_TRUST_HOST !== "true") {
    problems.push(
      'AUTH_TRUST_HOST must be "true": the app runs behind a proxy (the load balancer or Caddy), which sets ' +
        "the Host and X-Forwarded-* headers.",
    );
  }

  const hops = env.TRUSTED_PROXY_HOPS;
  if (hops !== undefined && !/^[0-5]$/.test(hops)) {
    problems.push(`TRUSTED_PROXY_HOPS must be a whole number from 0 to 5 (got "${hops}").`);
  }

  // In production the payment gateway must be explicitly "razorpay". Anything else (including "simulated" and
  // simply forgetting to set it, which would default to simulated) would leave a hole where unsigned webhooks
  // could confirm bookings.
  const mode = env.PAYMENT_GATEWAY_MODE?.trim().toLowerCase();
  if (mode !== "razorpay" && !(local && mode === "simulated")) {
    problems.push(
      `PAYMENT_GATEWAY_MODE must be "razorpay" when NODE_ENV is "production" ` +
        `(got ${mode ? `"${mode}"` : "nothing"}). The simulated gateway skips webhook signature checks.`,
    );
  }
  if (mode === "razorpay") {
    if (!env.RAZORPAY_KEY_SECRET) problems.push("RAZORPAY_KEY_SECRET is not set.");
    if (!env.RAZORPAY_WEBHOOK_SECRET) {
      problems.push("RAZORPAY_WEBHOOK_SECRET is not set (every webhook would be rejected).");
    }
  }

  // Email: Amazon SES in production (file output would silently drop every customer email).
  const transport = env.EMAIL_TRANSPORT?.trim().toLowerCase();
  if (transport !== "ses" && !(local && transport === "file")) {
    problems.push(
      `EMAIL_TRANSPORT must be "ses" in production (got ${transport ? `"${transport}"` : "nothing"}).`,
    );
  }
  if (!env.EMAIL_FROM?.trim()) {
    problems.push(
      'EMAIL_FROM must be set to a verified SES sender, e.g. "DIY Forests <bookings@your-domain>".',
    );
  } else if (/[\r\n]/.test(env.EMAIL_FROM)) {
    problems.push("EMAIL_FROM must be a single line.");
  }

  // AWS keys (Lightsail: an IAM user's key in app.env; ECS uses the task role and sets neither). Half a pair
  // would make the SDK fail on the first email, long after the deploy looked fine.
  const keyId = Boolean(env.AWS_ACCESS_KEY_ID?.trim());
  const keySecret = Boolean(env.AWS_SECRET_ACCESS_KEY?.trim());
  if (keyId !== keySecret) {
    problems.push(
      "AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY must be set together (or both left out to use a role).",
    );
  }

  // Admin two-step sign-in (lib/admin-two-step.ts). Only when it is on: the key that encrypts each admin's TOTP
  // secret (lib/totp-key.ts). Off is allowed; productionEnvWarnings() says so at startup.
  const twoStepProblem = adminTwoStepProblem(env);
  if (twoStepProblem) problems.push(twoStepProblem);
  else if (adminTwoStepEnabled(env)) {
    const totpProblem = totpKeyProblem(env);
    if (totpProblem) problems.push(totpProblem);
  }

  return problems;
}

/**
 * Settings that are allowed but worth a line in the production log (empty outside production). The app still
 * starts. Never includes a secret's value.
 */
export function productionEnvWarnings(env: Env = process.env): string[] {
  if (env.NODE_ENV !== "production") return [];
  const warnings: string[] = [];
  if (!adminTwoStepProblem(env) && !adminTwoStepEnabled(env))
    warnings.push(ADMIN_TWO_STEP_OFF_WARNING);
  return warnings;
}

/**
 * Throws one error listing every problem: the production rules (production only) plus the Razorpay key rules
 * (any environment, whenever Razorpay is the gateway).
 */
export function assertProductionEnv(env: Env = process.env): void {
  const problems = [...productionEnvProblems(env), ...razorpayKeyProblems(env)];
  if (problems.length) {
    throw new Error(
      `Refusing to start: the production configuration is not valid.\n  - ${problems.join("\n  - ")}`,
    );
  }
}
