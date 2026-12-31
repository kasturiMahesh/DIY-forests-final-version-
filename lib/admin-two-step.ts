// The ADMIN_TWO_STEP switch: is admin two-step sign-in (an authenticator code after the password) required?
//
//   ADMIN_TWO_STEP=on   every admin sign-in needs the second step (lib/admin-two-factor.ts); ADMIN_TOTP_KEY is
//                       required in production.
//   ADMIN_TWO_STEP=off  (or unset) the password alone signs an admin in. The role is still re-checked from the
//                       database on every admin request (lib/admin.ts).
//
// Turning it off deletes nothing: authenticator secrets, recovery codes and AdminSignIn rows stay in the database,
// so enrolled admins just enter codes again once it is switched back on.
//
// No imports on purpose: lib/env-check.ts and server components read it without pulling in Prisma.

type Env = Record<string, string | undefined>;

/** The raw value, trimmed and lower-cased ("" when unset). */
const raw = (env: Env) => env.ADMIN_TWO_STEP?.trim().toLowerCase() ?? "";

/** True only for ADMIN_TWO_STEP=on (any letter case). Unset or anything else: off. Read on every call. */
export function adminTwoStepEnabled(env: Env = process.env): boolean {
  return raw(env) === "on";
}

/** The problem with ADMIN_TWO_STEP as a sentence, or null. Unset is fine (off). */
export function adminTwoStepProblem(env: Env = process.env): string | null {
  const v = raw(env);
  if (v === "" || v === "on" || v === "off") return null;
  return `ADMIN_TWO_STEP must be "on" or "off" (got "${env.ADMIN_TWO_STEP}").`;
}

/** The one startup line printed in production while it is off. */
export const ADMIN_TWO_STEP_OFF_WARNING = "Admin two-step sign-in is OFF (ADMIN_TWO_STEP).";
