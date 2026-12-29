// Admin management for the CLI scripts (npm run admin:list / admin:remove). Like admin:create, these are the only
// ways to change who is an admin: there is no web page or API for it. Nothing here reads or prints a secret.
import type { PrismaClient } from "@prisma/client";
import { ADMIN_EMAIL_RE } from "./admin-account";
import { auditInTx } from "./admin-audit";

export interface AdminListing {
  email: string;
  name: string | null;
  createdAt: Date;
  lastSignInAt: Date | null;
  /** Set once two-step sign-in is set up. */
  totpEnabledAt: Date | null;
}

/** Every ADMIN account, oldest first. */
export async function listAdmins(db: PrismaClient): Promise<AdminListing[]> {
  return db.user.findMany({
    where: { role: "ADMIN" },
    orderBy: [{ createdAt: "asc" }, { email: "asc" }],
    select: { email: true, name: true, createdAt: true, lastSignInAt: true, totpEnabledAt: true },
  });
}

const when = (d: Date | null) =>
  d ? d.toISOString().replace("T", " ").slice(0, 16) + " UTC" : "never";

/** The listing as plain text lines (one header line, then one line per admin). */
export function formatAdminList(admins: AdminListing[]): string[] {
  if (!admins.length) return ["No admin accounts."];
  const rows = admins.map((a) => [
    a.email,
    a.name ?? "-",
    when(a.createdAt),
    when(a.lastSignInAt),
    a.totpEnabledAt ? "on" : "off",
  ]);
  const head = ["EMAIL", "NAME", "CREATED", "LAST SIGN-IN", "2FA"];
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells: string[]) =>
    cells
      .map((c, i) => c.padEnd(widths[i]))
      .join("  ")
      .trimEnd();
  return [line(head), ...rows.map(line), `${admins.length} admin account(s).`];
}

/** ADMIN_EMAIL from the environment, lower-cased; or a problem sentence. */
export function adminEmailFromEnv(
  env: Record<string, string | undefined> = process.env,
): { email: string } | { problem: string } {
  const email = env.ADMIN_EMAIL?.trim().toLowerCase() ?? "";
  if (!email) return { problem: "Set ADMIN_EMAIL to the admin's email address." };
  if (!ADMIN_EMAIL_RE.test(email)) return { problem: "ADMIN_EMAIL is not a valid email address." };
  return { email };
}

export type RemoveResult =
  | { action: "removed"; email: string; remaining: number }
  | { action: "refused"; reason: "no-account" | "not-admin" | "last-admin"; message: string };

/**
 * Takes away `email`'s admin rights: the account stays, as a normal CUSTOMER, and every session it has is signed out
 * (passwordChangedAt = now; lib/session-check.ts rejects any session that signed in before it). Refuses to remove
 * the last admin. The admin rows are locked first, so two removals at once can never remove both of the last two.
 */
export async function removeAdmin(
  db: PrismaClient,
  email: string,
  now = new Date(),
): Promise<RemoveResult> {
  return db.$transaction(async (tx) => {
    const admins = await tx.$queryRaw<
      { id: string; email: string }[]
    >`SELECT "id", "email" FROM "User" WHERE "role" = 'ADMIN' ORDER BY "id" FOR UPDATE`;
    const target = admins.find((a) => a.email === email);
    if (!target) {
      const exists = await tx.user.findUnique({ where: { email }, select: { id: true } });
      return exists
        ? {
            action: "refused",
            reason: "not-admin",
            message: `${email} is not an admin. Nothing was changed.`,
          }
        : {
            action: "refused",
            reason: "no-account",
            message: `There is no account for ${email}. Nothing was changed.`,
          };
    }
    if (admins.length <= 1) {
      return {
        action: "refused",
        reason: "last-admin",
        message: `${email} is the only admin, so it was not removed. Create another admin first (npm run admin:create).`,
      };
    }
    await tx.user.update({
      where: { id: target.id },
      data: { role: "CUSTOMER", passwordChangedAt: now },
    });
    await auditInTx(tx, {
      actor: null,
      action: "ADMIN_REMOVED",
      detail: `${email} is now a customer account; all sessions signed out (npm run admin:remove)`,
    });
    return { action: "removed", email, remaining: admins.length - 1 };
  });
}
