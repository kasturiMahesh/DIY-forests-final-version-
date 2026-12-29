// Input checks and the create-or-update for scripts/create-admin.ts (the only way to create an ADMIN user). Kept
// here, free of Prisma imports and readline, so they can be tested.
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

/** The few Prisma calls provisionAdmin needs (a PrismaClient satisfies this), so this file stays Prisma-free. */
interface AdminDb {
  $transaction<T>(fn: (tx: AdminTx) => Promise<T>): Promise<T>;
}
interface AdminTx {
  user: {
    findUnique(args: {
      where: { email: string };
      select: { id: true; role: true };
    }): Promise<{ id: string; role: string } | null>;
    create(args: {
      data: { email: string; name: string | null; passwordHash: string; role: "ADMIN" };
      select: { id: true; email: true };
    }): Promise<{ id: string; email: string }>;
    update(args: {
      where: { id: string };
      data: {
        role: "ADMIN";
        passwordHash: string;
        passwordChangedAt: Date;
        name?: string;
      };
      select: { id: true; email: true };
    }): Promise<{ id: string; email: string }>;
  };
  passwordResetToken: {
    deleteMany(args: { where: { userId: string; usedAt: null } }): Promise<unknown>;
  };
}

export type ProvisionResult =
  | { action: "created"; id: string; email: string }
  | { action: "updated"; id: string; email: string; wasAdmin: boolean };

/**
 * Creates the admin, or, if the email already has an account, makes it an ADMIN and sets the new password. Safe
 * to re-run. An update sets passwordChangedAt (every session signed in before now is signed out, lib/auth.ts) and
 * deletes the account's unused forgot-password links. The name is changed only when one is given.
 */
export async function provisionAdmin(
  db: AdminDb,
  input: AdminInput,
  passwordHash: string,
  now = new Date(),
): Promise<ProvisionResult> {
  return db.$transaction(async (tx) => {
    const existing = await tx.user.findUnique({
      where: { email: input.email },
      select: { id: true, role: true },
    });
    if (!existing) {
      const user = await tx.user.create({
        data: { email: input.email, name: input.name, passwordHash, role: "ADMIN" },
        select: { id: true, email: true },
      });
      return { action: "created", ...user };
    }
    const user = await tx.user.update({
      where: { id: existing.id },
      data: {
        role: "ADMIN",
        passwordHash,
        passwordChangedAt: now,
        ...(input.name ? { name: input.name } : {}),
      },
      select: { id: true, email: true },
    });
    await tx.passwordResetToken.deleteMany({ where: { userId: existing.id, usedAt: null } });
    return { action: "updated", ...user, wasAdmin: existing.role === "ADMIN" };
  });
}
