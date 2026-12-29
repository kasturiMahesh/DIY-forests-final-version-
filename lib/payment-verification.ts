// Asking Razorpay directly whether a booking was paid, so a confirmation never depends on the webhook alone.
//
// Three ways in, one way to change a booking:
// - verifyCheckoutPayment(): Razorpay Checkout's success handler sends payment id, order id and signature. The
//   signature (HMAC-SHA256 of "order_id|payment_id" with the key secret) is checked, then the payment is FETCHED
//   from Razorpay (GET /v1/payments/{id}). Only Razorpay's own answer is used; the browser's values are not.
// - checkPaymentOnPoll(): the checkout's status polling, at most once every 15 s per booking, lists the order's
//   payments (GET /v1/orders/{id}/payments).
// - reconcilePendingPayments(): every 5 minutes (instrumentation-node.ts), the same check for bookings created in
//   the last 24 hours that are still PENDING_PAYMENT / FAILED. One server at a time (PostgreSQL advisory lock).
//
// A captured payment on the booking's order is recorded through processPaymentEvent() as a Razorpay-shaped
// payment.captured event with the id `verify_<payment_id>_captured`. Every path uses that same id, so whichever
// runs first records it and the others are duplicates; a later real webhook (its own event id) finds the booking
// already confirmed by this payment and changes nothing. All amount / currency / seat / status checks and flags
// stay in processPaymentEvent(). Simulated mode has nothing to ask: these all do nothing there.
import type { BookingStatus } from "@prisma/client";
import {
  GatewayError,
  getPaymentGateway,
  type GatewayPaymentInfo,
  type PaymentGateway,
  type RazorpayWebhookPayload,
} from "./payment-gateway";
import { processPaymentEvent, type PaymentEventResult } from "./payment-processing";
import { prisma } from "./prisma";
import { allow } from "./rate-limit";

/** How often the status poll may ask Razorpay about one booking. */
export const POLL_CHECK_MS = 15_000;
export const RECONCILE_INTERVAL_MS = 5 * 60_000;
/** Bookings older than this are left to the admin (and to a late webhook). */
export const RECONCILE_WINDOW_MS = 24 * 60 * 60_000;
const RECONCILE_LOCK_ID = 7_302_640_518_223n; // the refund sweep uses ...222
const RECONCILE_BATCH = 50;
/** Checkout verify calls per booking per 15 minutes (each one costs a Razorpay API call). */
export const VERIFY_PER_BOOKING = 20;
const VERIFY_WINDOW_MS = 15 * 60_000;

const UNPAID: BookingStatus[] = ["PENDING_PAYMENT", "FAILED"];

/** The one event id for "Razorpay says this payment is captured", whichever path found it. */
export const capturedEventId = (paymentId: string) => `verify_${paymentId}_captured`;

/** A payment.captured event in Razorpay's webhook shape, built only from what Razorpay returned. */
export function capturedEventFromGateway(
  p: GatewayPaymentInfo & { orderId: string },
): RazorpayWebhookPayload {
  return {
    entity: "event",
    event: "payment.captured",
    contains: ["payment"],
    payload: {
      payment: {
        entity: {
          id: p.id,
          entity: "payment",
          order_id: p.orderId,
          amount: p.amountMinor,
          currency: p.currency,
          status: p.status,
          ...(p.method ? { method: p.method } : {}),
        },
      },
    },
    created_at: p.createdAt ?? Math.floor(Date.now() / 1000),
  };
}

/** Records `p` if Razorpay says it is captured AND it is on `orderId`. Otherwise does nothing (null). */
async function recordIfCaptured(
  p: GatewayPaymentInfo,
  orderId: string,
  now?: Date,
): Promise<PaymentEventResult | null> {
  if (p.status !== "captured" || p.orderId !== orderId) return null;
  return processPaymentEvent(
    capturedEventId(p.id),
    capturedEventFromGateway({ ...p, orderId }),
    now,
  );
}

/** Lists the order's payments at Razorpay and records every captured one (oldest first). */
export async function checkOrderPayments(
  booking: { id: string; razorpayOrderId: string },
  gateway: PaymentGateway,
  now?: Date,
): Promise<{ captured: number; results: PaymentEventResult[] }> {
  const payments = await gateway.fetchOrderPayments(booking.razorpayOrderId);
  const results: PaymentEventResult[] = [];
  for (const p of payments) {
    const r = await recordIfCaptured(p, booking.razorpayOrderId, now);
    if (r) results.push(r);
  }
  return { captured: results.length, results };
}

function gatewayOrNull(opts: { gateway?: PaymentGateway }, who: string): PaymentGateway | null {
  try {
    const g = opts.gateway ?? getPaymentGateway();
    return g.mode === "razorpay" ? g : null;
  } catch (err) {
    console.error(
      `[${who}] payment gateway not available:`,
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}

// ---------- 1. Checkout success: POST /api/bookings/[id]/verify-payment ----------

export type VerifyResponse = {
  status: number;
  body: {
    ok: boolean;
    captured?: boolean;
    status?: BookingStatus;
    underReview?: boolean;
    message?: string;
  };
};

const PAY_ID = /^pay_[A-Za-z0-9]{1,40}$/;
const ORDER_ID = /^order_[A-Za-z0-9]{1,40}$/;
const SIGNATURE = /^[a-f0-9]{64}$/i;

export async function verifyCheckoutPayment(
  input: {
    bookingId: string;
    userId: string;
    razorpay_payment_id?: unknown;
    razorpay_order_id?: unknown;
    razorpay_signature?: unknown;
  },
  opts: { gateway?: PaymentGateway; now?: Date } = {},
): Promise<VerifyResponse> {
  const notFound: VerifyResponse = { status: 404, body: { ok: false } };
  const booking = await prisma.booking.findUnique({
    where: { id: input.bookingId },
    select: { id: true, userId: true, status: true, razorpayOrderId: true },
  });
  // Someone else's booking looks exactly like a missing one.
  if (!booking || booking.userId !== input.userId) return notFound;

  const gateway = gatewayOrNull(opts, "verify-payment");
  if (!gateway) {
    return {
      status: 409,
      body: { ok: false, message: "Payment checks are not used in this mode." },
    };
  }

  const paymentId = input.razorpay_payment_id;
  const orderId = input.razorpay_order_id;
  const signature = input.razorpay_signature;
  if (
    typeof paymentId !== "string" ||
    typeof orderId !== "string" ||
    typeof signature !== "string" ||
    !PAY_ID.test(paymentId) ||
    !ORDER_ID.test(orderId) ||
    !SIGNATURE.test(signature)
  ) {
    return { status: 400, body: { ok: false, message: "Invalid payment details." } };
  }
  if (!booking.razorpayOrderId || orderId !== booking.razorpayOrderId) {
    return {
      status: 400,
      body: { ok: false, message: "This payment is not for this booking." },
    };
  }
  if (
    !(await allow(
      `verify:booking:${booking.id}`,
      VERIFY_PER_BOOKING,
      VERIFY_WINDOW_MS,
      opts.now?.getTime(),
    ))
  ) {
    return {
      status: 429,
      body: { ok: false, message: "Too many attempts. Your booking will confirm automatically." },
    };
  }
  if (!gateway.verifyCheckoutSignature(booking.razorpayOrderId, paymentId, signature)) {
    console.warn(`[verify-payment] invalid Checkout signature for booking ${booking.id}`);
    return { status: 400, body: { ok: false, message: "Invalid payment signature." } };
  }

  let payment: GatewayPaymentInfo;
  try {
    payment = await gateway.fetchPayment(paymentId);
  } catch (err) {
    console.error(
      `[verify-payment] could not fetch payment ${paymentId} for booking ${booking.id}:`,
      err instanceof GatewayError ? `${err.code} ${err.detail ?? ""}` : err,
    );
    return {
      status: 502,
      body: {
        ok: false,
        status: booking.status,
        message: "We couldn't check the payment yet. Your booking will confirm automatically.",
      },
    };
  }
  // Trust Razorpay's answer, not the browser's: the payment must be on this booking's order.
  if (payment.orderId !== booking.razorpayOrderId) {
    console.warn(
      `[verify-payment] payment ${paymentId} is on order ${payment.orderId ?? "none"}, not booking ${booking.id}'s`,
    );
    return {
      status: 400,
      body: { ok: false, message: "This payment is not for this booking." },
    };
  }

  const recorded = await recordIfCaptured(payment, booking.razorpayOrderId, opts.now);
  const now = await prisma.booking.findUniqueOrThrow({
    where: { id: booking.id },
    select: { status: true, flaggedForReview: true },
  });
  return {
    status: 200,
    body: {
      ok: true,
      captured: recorded !== null,
      status: now.status,
      underReview: now.flaggedForReview,
    },
  };
}

// ---------- 2. Status polling fallback: GET /api/bookings/[id]/status ----------

/**
 * Called by the status route for the booking's owner. Asks Razorpay at most once every POLL_CHECK_MS per booking
 * (a database-backed limit, so it holds across servers). Never throws: a failure only means "ask again later".
 */
export async function checkPaymentOnPoll(
  bookingId: string,
  opts: { gateway?: PaymentGateway; now?: Date } = {},
): Promise<void> {
  const now = opts.now ?? new Date();
  try {
    const b = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: { id: true, status: true, razorpayOrderId: true, createdAt: true },
    });
    if (
      !b?.razorpayOrderId ||
      !UNPAID.includes(b.status) ||
      b.createdAt.getTime() < now.getTime() - RECONCILE_WINDOW_MS
    ) {
      return;
    }
    const gateway = gatewayOrNull(opts, "payment-poll");
    if (!gateway) return;
    if (!(await allow(`paycheck:${b.id}`, 1, POLL_CHECK_MS, now.getTime()))) return;
    const r = await checkOrderPayments(
      { id: b.id, razorpayOrderId: b.razorpayOrderId },
      gateway,
      now,
    );
    if (r.captured) {
      console.log(
        `[payment-poll] booking ${b.id}: ${r.results.map((x) => x.result).join(", ")} from Razorpay's own answer`,
      );
    }
  } catch (err) {
    console.error(
      `[payment-poll] check failed for booking ${bookingId}:`,
      err instanceof GatewayError
        ? `${err.code} ${err.detail ?? ""}`
        : err instanceof Error
          ? err.message
          : err,
    );
  }
}

// ---------- 3. Background reconciliation, every 5 minutes ----------

export interface ReconcileSummary {
  ran: boolean;
  checked: number;
  /** Bookings where Razorpay had at least one captured payment that was recorded now. */
  confirmed: number;
  /** Captured payments that processPaymentEvent flagged (amount mismatch, session full, ...). */
  flagged: number;
  errors: number;
}

export async function reconcilePendingPayments(
  opts: { gateway?: PaymentGateway; now?: Date } = {},
): Promise<ReconcileSummary> {
  const now = opts.now ?? new Date();
  const summary: ReconcileSummary = { ran: false, checked: 0, confirmed: 0, flagged: 0, errors: 0 };
  const gateway = gatewayOrNull(opts, "payment-reconcile");
  if (!gateway) return summary;

  return prisma.$transaction(
    async (tx) => {
      const [row] = await tx.$queryRaw<{ locked: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(CAST(${RECONCILE_LOCK_ID} AS bigint)) AS "locked"`;
      if (!row?.locked) return summary;
      summary.ran = true;

      // Read and changed outside the lock's transaction: processPaymentEvent takes its own row locks.
      const pending = await prisma.booking.findMany({
        where: {
          status: { in: UNPAID },
          razorpayOrderId: { not: null },
          createdAt: { gte: new Date(now.getTime() - RECONCILE_WINDOW_MS) },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: RECONCILE_BATCH,
        select: { id: true, razorpayOrderId: true },
      });
      for (const b of pending) {
        summary.checked += 1;
        try {
          const r = await checkOrderPayments(
            { id: b.id, razorpayOrderId: b.razorpayOrderId! },
            gateway,
            now,
          );
          if (r.results.some((x) => x.result === "processed")) summary.confirmed += 1;
          summary.flagged += r.results.filter((x) => x.result === "flagged").length;
        } catch (err) {
          summary.errors += 1;
          console.error(
            `[payment-reconcile] booking ${b.id}:`,
            err instanceof GatewayError
              ? `${err.code} ${err.detail ?? ""}`
              : err instanceof Error
                ? err.message
                : err,
          );
        }
      }
      return summary;
    },
    { maxWait: 10_000, timeout: 30 * 60_000 },
  );
}
