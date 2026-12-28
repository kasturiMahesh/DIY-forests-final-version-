// Input checks for scripts/create-admin.ts (the only way to create an ADMIN user). Kept here, free of
// Prisma and readline, so they can be tested.
import { MIN_PASSWORD_LENGTH } from "./auth-routes";

export const ADMIN_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface AdminInput {
  email: string;
  name: string | null;
  password: string;
}

/** Problems with an admin's email and password, as sentences. Never repeats the password. */
export function adminInputProblems(email: string, password: string): string[] {
  const problems: string[] = [];
  if (!ADMIN_EMAIL_RE.test(email)) problems.push("The admin email is not a valid email address.");
  if (password.length < MIN_PASSWORD_LENGTH)
    problems.push(`The admin password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  return problems;
}

/**
 * Reads ADMIN_EMAIL, ADMIN_NAME and ADMIN_PASSWORD. Returns null when neither ADMIN_EMAIL nor ADMIN_PASSWORD
 * is set (the script then asks at the terminal). If either is set, both are required and nothing is asked:
 * this is how the script runs in a container with no terminal.
 */
export function adminInputFromEnv(
  env: Record<string, string | undefined> = process.env,
): { input: AdminInput } | { problems: string[] } | null {
  const rawEmail = env.ADMIN_EMAIL;
  const password = env.ADMIN_PASSWORD;
  if (rawEmail === undefined && password === undefined) return null;
  if (!rawEmail?.trim() || !password) {
    return { problems: ["Set both ADMIN_EMAIL and ADMIN_PASSWORD (ADMIN_NAME is optional)."] };
  }
  const email = rawEmail.trim().toLowerCase();
  const problems = adminInputProblems(email, password);
  if (problems.length) return { problems };
  return { input: { email, name: env.ADMIN_NAME?.trim() || null, password } };
}
