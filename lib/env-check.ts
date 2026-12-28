// Startup environment validation. Called from instrumentation.ts when the server boots, and by the Docker
// entrypoint (scripts/docker-entrypoint.ts) before it runs migrations, so a bad production config fails the
// deploy instead of limping along.
//
// LOCAL_PRODUCTION_CHECK=true is an escape hatch for ONE purpose: running the production image on a laptop
// (NODE_ENV=production against a local database) with the simulated payment gateway and file email. It is
// honoured only when the site URL is http(s)://localhost or 127.0.0.1, so it cannot switch those on in a real
// deployment: there, setting it is itself a startup error.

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
      'AUTH_TRUST_HOST must be "true": the app runs behind the load balancer, which sets the Host and ' +
        "X-Forwarded-* headers.",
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

  return problems;
}

/** Throws one error listing every problem. */
export function assertProductionEnv(env: Env = process.env): void {
  const problems = productionEnvProblems(env);
  if (problems.length) {
    throw new Error(
      `Refusing to start: the production configuration is not valid.\n  - ${problems.join("\n  - ")}`,
    );
  }
}
