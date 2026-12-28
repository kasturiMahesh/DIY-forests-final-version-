// Booking cancellation and refund ISSUING (server only).
//
// The state change (CONFIRMED -> CANCELLED, with the refund decided) happens in one transaction under the same lock
// order as payments: the session row first, then the booking row. The refund API call happens AFTER the commit and
// never undoes the cancellation: if it fails, the booking stays CANCELLED with refundStatus FAILED and a review flag.
// Whether a refund actually went through is recorded only by processPaymentEvent() (refund.processed / failed).
import type { BookingStatus, Currency, RefundStatus } from "@prisma/client";
import { sendCancellationEmail } from "./email";
import {
  buildSimulatedRefundPayload,
  GatewayError,
  getPaymentGateway,
  type PaymentGateway,
} from "./payment-gateway";
import { processPaymentEvent } from "./payment-processing";
import { prisma } from "./prisma";
import { refundAmountFor, refundPercentFor } from "./refund-policy";

export const MAX_CANCEL_REASON = 500;
/** A PENDING refund that never got a gateway id this long after cancelling is treated as stuck (retryable). */
export const STUCK_REFUND_MS = 10 * 60_000;
const SESSION_CANCEL_REASON = "Webinar session cancelled by DIY Forests (full refund).";

export interface CancelView {
  id: string;
  status: BookingStatus;
  currency: Currency;
  cancelledAt: string | null;
  refundPercent: number | null;
  refundAmountMinor: number | null;
  refundStatus: RefundStatus | null;
}

export type CancelResult =
  | { ok: true; alreadyCancelled: boolean; booking: CancelView }
  | { ok: false; code: "not_found" | "not_cancellable" | "session_started"; message: string };

interface Options {
  now?: Date;
  /** Tests inject a gateway; the app uses the configured one. */
  gateway?: PaymentGateway;
}

const toView = (b: {
  id: string;
  status: BookingStatus;
  currency: Currency;
  cancelledAt: Date | null;
  refundPercent: number | null;
  refundAmountMinor: number | null;
  refundStatus: RefundStatus | null;
}): CancelView => ({
  id: b.id,
  status: b.status,
  currency: b.currency,
  cancelledAt: b.cancelledAt?.toISOString() ?? null,
  refundPercent: b.refundPercent,
  refundAmountMinor: b.refundAmountMinor,
  refundStatus: b.refundStatus,
});

/**
 * The customer cancels their own CONFIRMED booking before the session starts. Idempotent: cancelling an already
 * cancelled booking returns its existing result and never starts a second refund.
 */
export async function cancelBookingByCustomer(
  userId: string,
  bookingId: string,
  reason: string | null,
  opts: Options = {},
): Promise<CancelResult> {
  const now = opts.now ?? new Date();
  const outcome = await prisma.$transaction(
    async (tx) => {
      const own = await tx.booking.findUnique({
        where: { id: bookingId },
        select: { userId: true, webinarSessionId: true },
      });
      // Someone else's booking looks exactly like a missing one.
      if (!own || own.userId !== userId) return { kind: "not_found" as const };

      await tx.$queryRaw`SELECT "id" FROM "WebinarSession" WHERE "id" = ${own.webinarSessionId} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
      const booking = await tx.booking.findUniqueOrThrow({
        where: { id: bookingId },
        include: { webinarSession: { select: { startsAt: true } } },
      });

      if (booking.status === "CANCELLED") return { kind: "already" as const, booking };
      if (booking.status !== "CONFIRMED") return { kind: "not_cancellable" as const };
      if (booking.webinarSession.startsAt.getTime() <= now.getTime()) {
        return { kind: "started" as const };
      }

      // Decided HERE with the server clock; nothing about the refund comes from the browser.
      const percent = refundPercentFor(booking.webinarSession.startsAt, now);
      const amount = refundAmountFor(booking.totalAmountMinor, percent);
      const updated = await tx.booking.update({
        where: { id: booking.id },
        data: {
          status: "CANCELLED",
          cancelledAt: now,
          cancelReason: reason ? reason.slice(0, MAX_CANCEL_REASON) : null,
          refundPercent: percent,
          refundAmountMinor: amount,
          refundStatus: amount > 0 ? "PENDING" : "NOT_APPLICABLE",
        },
      });
      return { kind: "cancelled" as const, booking: updated };
    },
    { maxWait: 15_000, timeout: 15_000 },
  );

  if (outcome.kind === "not_found") {
    return { ok: false, code: "not_found", message: "Booking not found." };
  }
  if (outcome.kind === "not_cancellable") {
    return {
      ok: false,
      code: "not_cancellable",
      message: "Only a confirmed booking can be cancelled.",
    };
  }
  if (outcome.kind === "started") {
    return {
      ok: false,
      code: "session_started",
      message: "This webinar has already started, so the booking can no longer be cancelled.",
    };
  }
  if (outcome.kind === "already") {
    return { ok: true, alreadyCancelled: true, booking: toView(outcome.booking) };
  }

  if ((outcome.booking.refundAmountMinor ?? 0) > 0) await issueRefund(outcome.booking.id, opts);
  await emailCancellation(outcome.booking.id, false);
  const fresh = await prisma.booking.findUniqueOrThrow({ where: { id: outcome.booking.id } });
  return { ok: true, alreadyCancelled: false, booking: toView(fresh) };
}

/**
 * Sends the refund for a CANCELLED booking that has a refund amount and no gateway refund id yet. Callers must
 * make sure only one of them runs for a booking (the cancel transaction, or a claim in retryRefund).
 * Returns "sent" (the gateway accepted it), "failed" (flagged for review) or "skipped" (nothing to send).
 */
export async function issueRefund(
  bookingId: string,
  opts: Options = {},
): Promise<"sent" | "failed" | "skipped"> {
  const b = await prisma.booking.findUnique({ where: { id: bookingId } });
  if (!b || b.status !== "CANCELLED" || !b.refundAmountMinor || b.razorpayRefundId)
    return "skipped";
  if (b.refundStatus !== "PENDING") return "skipped";
  if (!b.razorpayPaymentId) {
    await markRefundFailed(b.id, "Refund not sent: the booking has no payment id");
    return "failed";
  }
  let gateway: PaymentGateway;
  try {
    gateway = opts.gateway ?? getPaymentGateway();
  } catch (err) {
    await markRefundFailed(b.id, `Refund not sent: ${err instanceof Error ? err.message : err}`);
    return "failed";
  }
  try {
    const refund = await gateway.refund(b.razorpayPaymentId, b.refundAmountMinor, b.id);
    // Store the id only if a racing refund webhook has not already done it.
    await prisma.booking.updateMany({
      where: { id: b.id, razorpayRefundId: null },
      data: { razorpayRefundId: refund.id },
    });
    if (gateway.mode === "simulated") {
      // Same pattern as the payment simulate route: a Razorpay-shaped event through the ONE processor.
      const { eventId, payload } = buildSimulatedRefundPayload("processed", {
        refundId: refund.id,
        paymentId: b.razorpayPaymentId,
        amountMinor: b.refundAmountMinor,
        currency: b.currency,
        receipt: b.id,
      });
      await processPaymentEvent(eventId, payload);
    }
    return "sent";
  } catch (err) {
    const detail =
      err instanceof GatewayError
        ? `${err.message}${err.detail ? ` (${err.detail})` : ""}`
        : err instanceof Error
          ? err.message
          : String(err);
    console.error("[refund] gateway refund failed", b.id, detail);
    await markRefundFailed(
      b.id,
      `Refund of ${b.refundAmountMinor} ${b.currency} failed: ${detail}`,
    );
    return "failed";
  }
}

/** PENDING -> FAILED plus a review flag. Never overwrites a refund a webhook has already marked PROCESSED. */
async function markRefundFailed(bookingId: string, reason: string) {
  await prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
      const b = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
      if (b.refundStatus !== "PENDING") return;
      await tx.booking.update({
        where: { id: bookingId },
        data: {
          refundStatus: "FAILED",
          flaggedForReview: true,
          flagReason: (b.flagReason ? `${b.flagReason} | ${reason}` : reason).slice(0, 2000),
        },
      });
    },
    { maxWait: 15_000, timeout: 15_000 },
  );
}

export type RetryResult = "sent" | "failed" | "not_retryable";

/**
 * Admin "Retry refund": for a FAILED refund, or a PENDING one that never got a gateway id (stuck). The claim is a
 * single conditional UPDATE, so two clicks (or two admins) can never send two refunds.
 */
export async function retryRefund(bookingId: string, opts: Options = {}): Promise<RetryResult> {
  const now = opts.now ?? new Date();
  const claimed = await prisma.booking.updateMany({
    where: {
      id: bookingId,
      status: "CANCELLED",
      refundAmountMinor: { gt: 0 },
      OR: [
        { refundStatus: "FAILED" },
        {
          refundStatus: "PENDING",
          razorpayRefundId: null,
          updatedAt: { lt: new Date(now.getTime() - STUCK_REFUND_MS) },
        },
      ],
    },
    // A failed refund's id is cleared so a new refund can be made (the gateway still dedupes by receipt).
    data: { refundStatus: "PENDING", razorpayRefundId: null },
  });
  if (!claimed.count) return "not_retryable";
  const r = await issueRefund(bookingId, opts);
  return r === "skipped" ? "not_retryable" : r;
}

export interface SessionCancelSummary {
  cancelled: number;
  refunded: number;
  failed: number;
}

/**
 * Admin "Cancel session and refund everyone": the session becomes CANCELLED and every CONFIRMED booking is
 * cancelled at 100% (whatever the dates), refunded one by one and emailed. Running it again only picks up bookings
 * that are still CONFIRMED, so it is safe to repeat (e.g. on a session cancelled earlier without refunds).
 */
export async function cancelSessionWithRefunds(
  sessionId: string,
  opts: Options = {},
): Promise<{ ok: true; summary: SessionCancelSummary } | { ok: false; message: string }> {
  const now = opts.now ?? new Date();
  const ids = await prisma.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<
        { status: string }[]
      >`SELECT "status" FROM "WebinarSession" WHERE "id" = ${sessionId} FOR UPDATE`;
      if (!rows[0]) return null;
      await tx.webinarSession.update({ where: { id: sessionId }, data: { status: "CANCELLED" } });
      // Same order as everywhere else: the session row is locked, then the UPDATE locks each booking row.
      const cancelled = await tx.$queryRaw<{ id: string }[]>`
        UPDATE "Booking"
        SET "status" = 'CANCELLED', "cancelledAt" = ${now}, "cancelReason" = ${SESSION_CANCEL_REASON},
            "refundPercent" = 100, "refundAmountMinor" = "totalAmountMinor",
            "refundStatus" = CASE WHEN "totalAmountMinor" > 0 THEN 'PENDING' ELSE 'NOT_APPLICABLE' END::"RefundStatus",
            "updatedAt" = ${now}
        WHERE "webinarSessionId" = ${sessionId} AND "status" = 'CONFIRMED'
        RETURNING "id"`;
      return cancelled.map((r) => r.id);
    },
    { maxWait: 15_000, timeout: 30_000 },
  );
  if (!ids) return { ok: false, message: "Session not found." };

  const summary: SessionCancelSummary = { cancelled: ids.length, refunded: 0, failed: 0 };
  for (const id of ids) {
    const r = await issueRefund(id, opts);
    if (r === "sent") summary.refunded += 1;
    if (r === "failed") summary.failed += 1;
    await emailCancellation(id, true);
  }
  return { ok: true, summary };
}

/** A mail problem must never undo or fail a cancellation. */
async function emailCancellation(bookingId: string, bySession: boolean) {
  try {
    const b = await prisma.booking.findUniqueOrThrow({
      where: { id: bookingId },
      include: {
        user: { select: { email: true, name: true } },
        webinarSession: { select: { title: true, startsAt: true } },
      },
    });
    await sendCancellationEmail(b, { bySession });
  } catch (err) {
    console.error("[cancel] booking cancelled but the email failed", err);
  }
}
