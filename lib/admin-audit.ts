// The admin audit trail (AdminAuditLog): who did what, about which booking / webinar session / support request,
// and when. Written by every admin mutation (app/admin/actions.ts), by admin sign-ins (lib/admin-two-factor.ts) and
// by the admin command-line scripts. Read-only in the app: Admin -> Activity. Never holds a secret or a code.
import type { AdminAction, Prisma, PrismaClient } from "@prisma/client";
import { prisma as defaultDb } from "./prisma";

/** actorEmail for entries made by the command-line scripts. */
export const CLI_ACTOR = "command line";
export const ACTIVITY_LIMIT = 200;

export interface AuditEntry {
  actor: { id: string; email: string } | null; // null: a command-line script
  action: AdminAction;
  bookingId?: string | null;
  webinarSessionId?: string | null;
  supportRequestId?: string | null;
  detail?: string | null;
}

type Db = PrismaClient | Prisma.TransactionClient;

const data = (e: AuditEntry): Prisma.AdminAuditLogUncheckedCreateInput => ({
  actorId: e.actor?.id ?? null,
  actorEmail: e.actor?.email ?? CLI_ACTOR,
  action: e.action,
  bookingId: e.bookingId || null,
  webinarSessionId: e.webinarSessionId || null,
  supportRequestId: e.supportRequestId || null,
  detail: e.detail ? e.detail.slice(0, 500) : null,
});

/** Inside a transaction: the entry commits (or rolls back) with the change it describes. Throws on failure. */
export function auditInTx(tx: Db, e: AuditEntry) {
  return tx.adminAuditLog.create({ data: data(e) });
}

/**
 * After a change that has already happened (e.g. a refund sent to Razorpay): records it, and if the write fails,
 * logs that and carries on, so a logging problem never turns a done refund into an error page.
 */
export async function recordAdminAction(e: AuditEntry, db: Db = defaultDb): Promise<void> {
  try {
    await db.adminAuditLog.create({ data: data(e) });
  } catch (err) {
    console.error(
      `[admin-audit] could not record ${e.action} by ${e.actor?.email ?? CLI_ACTOR}:`,
      err instanceof Error ? err.message : err,
    );
  }
}

/** The latest entries, newest first, for Admin -> Activity. */
export function listAdminActivity(limit = ACTIVITY_LIMIT, db: Db = defaultDb) {
  return db.adminAuditLog.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
  });
}

export const ACTION_LABEL: Record<AdminAction, string> = {
  SIGN_IN: "Signed in",
  TWO_FACTOR_SETUP: "Set up two-step sign-in",
  TWO_FACTOR_RESET: "Two-step sign-in reset",
  ADMIN_REMOVED: "Admin removed",
  REFUND_RETRY: "Refund retried",
  SESSION_CREATE: "Session created",
  SESSION_UPDATE: "Session edited",
  SESSION_STATUS: "Session status changed",
  SESSION_CANCEL_REFUND_ALL: "Session cancelled, everyone refunded",
  SUPPORT_STATUS: "Support status changed",
  BOOKING_REVIEWED: "Booking marked reviewed",
  EVENT_REVIEWED: "Payment event marked reviewed",
};
