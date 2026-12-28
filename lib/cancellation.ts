// Booking cancellation and refund ISSUING (server only).
//
// The state change (CONFIRMED -> CANCELLED, with the refund decided) happens in one transaction under the same lock
// order as payments: the session row first, then the booking row. The same transaction creates the refund ATTEMPT
// (a BookingRefund row). The refund API call happens AFTER the commit and never undoes the cancellation.
//
// Refund attempts:
// - Every attempt is kept. A retry creates a new attempt; it never reuses or overwrites an old one.
// - createAttemptLocked() is the only place an attempt is created. Under the booking row lock it checks that
//   PENDING + PROCESSED attempts never add up to more than refundAmountMinor.
// - Only the code that created an attempt sends it, so an attempt is never sent twice.
// - A retry is allowed only once the current attempt is known to have FAILED: by a refund.failed webhook, by the
//   gateway refusing the request outright, or by asking the gateway right before retrying (GET /v1/refunds/{id}, or,
//   when no refund id came back, the payment's refund list by receipt). A PENDING refund is never retried.
// - Whether a refund actually went through is recorded only by processPaymentEvent() (refund.processed / failed);
//   a state fetched from the gateway goes through it too, as a Razorpay-shaped refund event.
// - sweepStuckRefunds() (every 10 minutes, see instrumentation.ts) settles attempts that never got a gateway id: it
//   adopts the refund if the gateway has one, otherwise marks the attempt FAILED and flags it. It never sends one.
import type { BookingStatus, Currency, Prisma, RefundStatus } from "@prisma/client";
import { sendCancellationEmail } from "./email";
import {
  buildRefundEventPayload,
  buildSimulatedRefundPayload,
  GatewayError,
  getPaymentGateway,
  type GatewayRefundInfo,
  type PaymentGateway,
} from "./payment-gateway";
import { processPaymentEvent } from "./payment-processing";
import { prisma } from "./prisma";
import { refundAmountFor, refundPercentFor } from "./refund-policy";

export const MAX_CANCEL_REASON = 500;
/**
 * An attempt whose refund call never returned a gateway id is only checked (and maybe retried) this long after it
 * was created, so a slow call that is still in flight can never be raced by a retry. The gateway call itself times
 * out after 10 seconds.
 */
export const STUCK_REFUND_MS = 10 * 60_000;
export const SESSION_CANCEL_REASON = "Webinar session cancelled by DIY Forests (full refund).";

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
      const attemptId = amount > 0 ? await createAttemptLocked(tx, booking.id) : null;
      return { kind: "cancelled" as const, booking: updated, attemptId };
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

  if (outcome.attemptId) await sendAttempt(outcome.attemptId, opts);
  await emailCancellation(outcome.booking.id, false);
  const fresh = await prisma.booking.findUniqueOrThrow({ where: { id: outcome.booking.id } });
  return { ok: true, alreadyCancelled: false, booking: toView(fresh) };
}

/**
 * Creates the next refund attempt for a CANCELLED booking, for whatever is still owed. The caller MUST hold the
 * booking row lock (SELECT ... FOR UPDATE, after the session row) in this same transaction. Returns null when
 * nothing is owed: PENDING + PROCESSED attempts already cover refundAmountMinor, so the sum can never exceed it.
 */
async function createAttemptLocked(
  tx: Prisma.TransactionClient,
  bookingId: string,
): Promise<string | null> {
  const b = await tx.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: { status: true, refundAmountMinor: true },
  });
  if (b.status !== "CANCELLED" || !b.refundAmountMinor) return null;
  const committed = await tx.bookingRefund.aggregate({
    where: { bookingId, status: { in: ["PENDING", "PROCESSED"] } },
    _sum: { amountMinor: true },
  });
  const remaining = b.refundAmountMinor - (committed._sum.amountMinor ?? 0);
  if (remaining <= 0) return null;
  const attempt = await tx.bookingRefund.create({ data: { bookingId, amountMinor: remaining } });
  await tx.booking.update({ where: { id: bookingId }, data: { refundStatus: "PENDING" } });
  return attempt.id;
}

export type SendResult = "sent" | "failed" | "unknown" | "skipped";

/**
 * Sends ONE refund attempt to the gateway. Only the code that created the attempt calls this.
 * - "sent": the gateway accepted it (its outcome arrives as a refund webhook).
 * - "failed": the gateway refused it outright (nothing was refunded); the attempt is FAILED and flagged.
 * - "unknown": the call broke (e.g. timeout), so the refund may or may not exist. The attempt stays PENDING and the
 *   booking is flagged; a retry first asks the gateway.
 */
async function sendAttempt(attemptId: string, opts: Options = {}): Promise<SendResult> {
  const a = await prisma.bookingRefund.findUnique({
    where: { id: attemptId },
    include: { booking: true },
  });
  if (!a || a.status !== "PENDING" || a.razorpayRefundId) return "skipped";
  const b = a.booking;
  if (!b.razorpayPaymentId) {
    await failAttempt(a.id, "Refund not sent: the booking has no payment id");
    return "failed";
  }
  let gateway: PaymentGateway;
  try {
    gateway = opts.gateway ?? getPaymentGateway();
  } catch (err) {
    await failAttempt(a.id, `Refund not sent: ${err instanceof Error ? err.message : err}`);
    return "failed";
  }
  try {
    const refund = await gateway.refund(b.razorpayPaymentId, a.amountMinor, a.id);
    // Store the id only if a racing refund webhook has not already done it.
    await prisma.bookingRefund.updateMany({
      where: { id: a.id, razorpayRefundId: null },
      data: { razorpayRefundId: refund.id },
    });
    if (gateway.mode === "simulated") {
      // Same pattern as the payment simulate route: a Razorpay-shaped event through the ONE processor.
      const { eventId, payload } = buildSimulatedRefundPayload("processed", {
        refundId: refund.id,
        paymentId: b.razorpayPaymentId,
        amountMinor: a.amountMinor,
        currency: b.currency,
        receipt: a.id,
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
    console.error("[refund] gateway refund call failed", b.id, a.id, detail);
    if (refusedOutright(err)) {
      await failAttempt(a.id, `Refund of ${a.amountMinor} ${b.currency} failed: ${detail}`);
      return "failed";
    }
    await flagBooking(
      b.id,
      `Refund of ${a.amountMinor} ${b.currency} (attempt ${a.id}) may not have reached the gateway: ${detail}. Retry refund checks with the gateway first, from ${STUCK_REFUND_MS / 60_000} minutes after the attempt.`,
    );
    return "unknown";
  }
}

/**
 * True only when the gateway certainly made no refund: it was never called (not configured), it refused our
 * credentials, or it answered with a 4xx (or we refused the input locally). Timeouts, network errors, 5xx and odd
 * responses are NOT certain, because the refund may exist.
 */
function refusedOutright(err: unknown): boolean {
  if (!(err instanceof GatewayError)) return false;
  if (err.code === "not_configured" || err.code === "auth") return true;
  return err.code === "rejected" && (err.httpStatus === undefined || err.httpStatus < 500);
}

/**
 * PENDING attempt -> FAILED, with a review flag. Never touches an attempt that has left PENDING, and with
 * `onlyWithoutGatewayId` never one that has a gateway id (a webhook may have attached one meanwhile). The booking's
 * refundStatus follows only if this is its latest attempt.
 */
async function failAttempt(
  attemptId: string,
  reason: string,
  { onlyWithoutGatewayId = false } = {},
): Promise<boolean> {
  return prisma.$transaction(
    async (tx) => {
      const a = await tx.bookingRefund.findUniqueOrThrow({
        where: { id: attemptId },
        include: { booking: { select: { webinarSessionId: true } } },
      });
      await tx.$queryRaw`SELECT "id" FROM "WebinarSession" WHERE "id" = ${a.booking.webinarSessionId} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${a.bookingId} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "BookingRefund" WHERE "id" = ${attemptId} FOR UPDATE`;
      const fresh = await tx.bookingRefund.findUniqueOrThrow({ where: { id: attemptId } });
      if (fresh.status !== "PENDING") return false;
      if (onlyWithoutGatewayId && fresh.razorpayRefundId) return false;
      await tx.bookingRefund.update({
        where: { id: attemptId },
        data: { status: "FAILED", failureReason: reason.slice(0, 2000) },
      });
      const latest = await tx.bookingRefund.findFirstOrThrow({
        where: { bookingId: a.bookingId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { id: true },
      });
      const b = await tx.booking.findUniqueOrThrow({ where: { id: a.bookingId } });
      await tx.booking.update({
        where: { id: a.bookingId },
        data: {
          ...(latest.id === attemptId ? { refundStatus: "FAILED" as const } : {}),
          flaggedForReview: true,
          flagReason: (b.flagReason ? `${b.flagReason} | ${reason}` : reason).slice(0, 2000),
        },
      });
      return true;
    },
    { maxWait: 15_000, timeout: 15_000 },
  );
}

async function flagBooking(bookingId: string, reason: string) {
  await prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
      const b = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
      await tx.booking.update({
        where: { id: bookingId },
        data: {
          flaggedForReview: true,
          flagReason: (b.flagReason ? `${b.flagReason} | ${reason}` : reason).slice(0, 2000),
        },
      });
    },
    { maxWait: 15_000, timeout: 15_000 },
  );
}

export type RetryResult =
  SendResult | "still_pending" | "already_processed" | "could_not_check" | "not_retryable";

/**
 * Admin "Retry refund". Asks the gateway about the current attempt first; a new attempt is made only if that one
 * has FAILED. The attempt is created in a locked transaction that re-checks the amount still owed, so two clicks
 * (or two admins) can never send two refunds.
 */
export async function retryRefund(bookingId: string, opts: Options = {}): Promise<RetryResult> {
  const now = opts.now ?? new Date();
  const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking || booking.status !== "CANCELLED" || !booking.refundAmountMinor) {
    return "not_retryable";
  }
  let gateway: PaymentGateway;
  try {
    gateway = opts.gateway ?? getPaymentGateway();
  } catch {
    return "could_not_check";
  }

  const current = await prisma.bookingRefund.findFirst({
    where: { bookingId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  if (current?.status === "PROCESSED") return "already_processed";
  if (current?.status === "PENDING") {
    const state = await checkAttemptWithGateway(current.id, gateway, now);
    if (state !== "failed") return state;
  }

  const attemptId = await prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "WebinarSession" WHERE "id" = ${booking.webinarSessionId} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
      return createAttemptLocked(tx, bookingId);
    },
    { maxWait: 15_000, timeout: 15_000 },
  );
  if (!attemptId) return "not_retryable";
  const r = await sendAttempt(attemptId, { ...opts, gateway });
  return r === "skipped" ? "not_retryable" : r;
}

/**
 * Asks the gateway what happened to a PENDING attempt and records the answer through the ONE processor.
 * Returns "failed" only when the gateway confirms the refund failed or does not exist.
 */
async function checkAttemptWithGateway(
  attemptId: string,
  gateway: PaymentGateway,
  now: Date,
): Promise<"failed" | "still_pending" | "already_processed" | "could_not_check"> {
  const attempt = await prisma.bookingRefund.findUniqueOrThrow({
    where: { id: attemptId },
    include: { booking: true },
  });
  const paymentId = attempt.booking.razorpayPaymentId;
  let info: GatewayRefundInfo | null;
  try {
    if (attempt.razorpayRefundId) {
      info = await gateway.fetchRefund(attempt.razorpayRefundId);
    } else {
      // No gateway id: the first call may still be in flight. Wait it out before asking.
      if (now.getTime() - attempt.createdAt.getTime() < STUCK_REFUND_MS) return "still_pending";
      info = paymentId ? await gateway.findRefundByReceipt(paymentId, attempt.id) : null;
    }
  } catch (err) {
    console.error("[refund] could not check refund with the gateway", attempt.id, err);
    return "could_not_check";
  }

  if (!info) {
    // The gateway has no refund for this attempt, so it was never made.
    await failAttempt(
      attempt.id,
      `Refund attempt ${attempt.id} was never made at the gateway (checked before retrying)`,
      { onlyWithoutGatewayId: true },
    );
    // Re-read: a parallel retry may have recorded the same answer first.
    const now2 = await prisma.bookingRefund.findUniqueOrThrow({ where: { id: attempt.id } });
    return now2.status === "FAILED" ? "failed" : "could_not_check";
  }
  if (info.status !== "processed" && info.status !== "failed") return "still_pending";

  const { eventId, payload } = buildRefundEventPayload(
    info.status,
    {
      refundId: info.id,
      paymentId: info.paymentId,
      amountMinor: info.amountMinor,
      currency: info.currency || attempt.booking.currency,
      receipt: info.receipt ?? attempt.id,
    },
    `refund_check_${info.id}_${info.status}`,
  );
  await processPaymentEvent(eventId, payload);
  const fresh = await prisma.bookingRefund.findUniqueOrThrow({ where: { id: attempt.id } });
  if (fresh.status === "FAILED") return "failed";
  if (fresh.status === "PROCESSED") return "already_processed";
  return "could_not_check"; // e.g. the processor flagged a mismatch: a human decides
}

export interface SessionCancelSummary {
  cancelled: number;
  refunded: number;
  failed: number;
}

/** What is left to do after the session's bookings were cancelled: send these attempts, email these bookings. */
export interface SessionCancelWork {
  sessionId: string;
  bookingIds: string[];
  attemptIds: string[];
}

/**
 * Admin "Cancel session and refund everyone", step 1 (fast, one transaction): the session becomes CANCELLED and
 * every CONFIRMED booking is cancelled at 100% (whatever the dates), each with its refund attempt. Running it again
 * only picks up bookings that are still CONFIRMED, so it is safe to repeat (e.g. on a session cancelled earlier
 * without refunds). The refunds are sent by sendSessionRefunds(), which the admin action runs in the background.
 */
export async function cancelSessionBookings(
  sessionId: string,
  opts: Options = {},
): Promise<{ ok: true; work: SessionCancelWork } | { ok: false; message: string }> {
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
      const attempts: string[] = [];
      for (const { id } of cancelled) {
        const attemptId = await createAttemptLocked(tx, id);
        if (attemptId) attempts.push(attemptId);
      }
      return { bookingIds: cancelled.map((r) => r.id), attempts };
    },
    { maxWait: 15_000, timeout: 30_000 },
  );
  if (!ids) return { ok: false, message: "Session not found." };
  return { ok: true, work: { sessionId, bookingIds: ids.bookingIds, attemptIds: ids.attempts } };
}

/**
 * Step 2: sends each refund attempt (one by one) and emails each customer. Never throws: one broken refund or email
 * does not stop the rest. If the server stops part way, the attempts it did not send stay PENDING with no gateway id;
 * sweepStuckRefunds() finds them, sees the gateway has nothing, and marks them FAILED and flagged for a retry.
 */
export async function sendSessionRefunds(
  work: SessionCancelWork,
  opts: Options = {},
): Promise<SessionCancelSummary> {
  const summary: SessionCancelSummary = {
    cancelled: work.bookingIds.length,
    refunded: 0,
    failed: 0,
  };
  for (const attemptId of work.attemptIds) {
    try {
      const r = await sendAttempt(attemptId, opts);
      if (r === "sent") summary.refunded += 1;
      if (r === "failed" || r === "unknown") summary.failed += 1;
    } catch (err) {
      summary.failed += 1;
      console.error("[refund] session refund could not be sent", work.sessionId, attemptId, err);
    }
  }
  for (const id of work.bookingIds) await emailCancellation(id, true);
  console.log(
    `[refund] session ${work.sessionId}: ${summary.cancelled} cancelled, ${summary.refunded} refund(s) sent, ${summary.failed} failed`,
  );
  return summary;
}

/** Both steps, waiting for the refunds. Used by tests and scripts; the admin action sends in the background. */
export async function cancelSessionWithRefunds(
  sessionId: string,
  opts: Options = {},
): Promise<{ ok: true; summary: SessionCancelSummary } | { ok: false; message: string }> {
  const r = await cancelSessionBookings(sessionId, opts);
  if (!r.ok) return r;
  return { ok: true, summary: await sendSessionRefunds(r.work, opts) };
}

// ---------- Stuck refund attempts ----------

/** How often the server runs sweepStuckRefunds(). */
export const SWEEP_INTERVAL_MS = 10 * 60_000;
/** One sweep runs at a time across all containers (PostgreSQL advisory lock, released when its transaction ends). */
const SWEEP_LOCK_ID = 7_302_640_518_222n;
const SWEEP_BATCH = 50;

export interface SweepSummary {
  /** False when another sweep held the lock, so this one did nothing. */
  ran: boolean;
  checked: number;
  /** The gateway had the refund: its state was recorded through processPaymentEvent. */
  adopted: number;
  /** The gateway had no refund: the attempt is FAILED and the booking flagged, ready for "Retry refund". */
  failed: number;
  /** Could not ask the gateway, or the answer was flagged for a person (e.g. an amount mismatch). Tried again next time. */
  unresolved: number;
}

/**
 * Finds refund attempts that are PENDING with no gateway refund id and older than STUCK_REFUND_MS: the server
 * stopped, or the refund call broke, between creating the attempt and hearing back from the gateway. For each, asks
 * the gateway for a refund with that receipt (the attempt id):
 * - found: its state is recorded through processPaymentEvent (pending -> the id is attached; processed / failed ->
 *   the outcome), exactly like a webhook;
 * - not found: nothing was refunded, so the attempt becomes FAILED and the booking is flagged.
 * It NEVER sends a refund. A new refund only ever comes from "Retry refund".
 */
export async function sweepStuckRefunds(opts: Options = {}): Promise<SweepSummary> {
  const now = opts.now ?? new Date();
  const summary: SweepSummary = { ran: false, checked: 0, adopted: 0, failed: 0, unresolved: 0 };
  let gateway: PaymentGateway;
  try {
    gateway = opts.gateway ?? getPaymentGateway();
  } catch (err) {
    console.error(
      "[refund-sweep] payment gateway not available:",
      err instanceof Error ? err.message : err,
    );
    return summary;
  }

  return prisma.$transaction(
    async (tx) => {
      const [row] = await tx.$queryRaw<{ locked: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(CAST(${SWEEP_LOCK_ID} AS bigint)) AS "locked"`;
      if (!row?.locked) return summary;
      summary.ran = true;

      // Read and changed outside the lock's transaction: each change takes its own row locks, as everywhere else.
      const stuck = await prisma.bookingRefund.findMany({
        where: {
          status: "PENDING",
          razorpayRefundId: null,
          createdAt: { lt: new Date(now.getTime() - STUCK_REFUND_MS) },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: SWEEP_BATCH,
        include: { booking: { select: { razorpayPaymentId: true, currency: true } } },
      });
      for (const a of stuck) {
        summary.checked += 1;
        const outcome = await sweepOne(a, gateway);
        summary[outcome] += 1;
      }
      return summary;
    },
    { maxWait: 10_000, timeout: 30 * 60_000 },
  );
}

async function sweepOne(
  a: {
    id: string;
    amountMinor: number;
    booking: { razorpayPaymentId: string | null; currency: Currency };
  },
  gateway: PaymentGateway,
): Promise<"adopted" | "failed" | "unresolved"> {
  const paymentId = a.booking.razorpayPaymentId;
  let info: GatewayRefundInfo | null = null;
  if (paymentId) {
    try {
      info = await gateway.findRefundByReceipt(paymentId, a.id);
    } catch (err) {
      console.error("[refund-sweep] could not ask the gateway about attempt", a.id, err);
      return "unresolved";
    }
  }

  if (!info) {
    const failed = await failAttempt(
      a.id,
      paymentId
        ? `Refund attempt ${a.id} never reached the gateway (found by the stuck-refund check). Nothing was refunded: use Retry refund.`
        : `Refund attempt ${a.id} could not be sent: the booking has no payment id`,
      { onlyWithoutGatewayId: true },
    );
    return failed ? "failed" : "unresolved";
  }

  const outcome = info.status === "processed" || info.status === "failed" ? info.status : "created";
  const { eventId, payload } = buildRefundEventPayload(
    outcome,
    {
      refundId: info.id,
      paymentId: info.paymentId,
      amountMinor: info.amountMinor,
      currency: info.currency || a.booking.currency,
      receipt: info.receipt ?? a.id,
    },
    // Same ids as the check before a retry, so one gateway state is applied once whichever path sees it first.
    `refund_check_${info.id}_${outcome}`,
  );
  await processPaymentEvent(eventId, payload);
  const fresh = await prisma.bookingRefund.findUniqueOrThrow({ where: { id: a.id } });
  return fresh.razorpayRefundId === info.id ? "adopted" : "unresolved";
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
