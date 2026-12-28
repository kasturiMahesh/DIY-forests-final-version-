// THE one place payment AND refund events change booking state. Both the real webhook route and the dev-only simulate
// route call processPaymentEvent(), so there is a single idempotency check, a single transaction and a single
// set of anomaly rules. Never add a second code path.
//
// Anomalies are never auto-resolved: the booking (and the event row) get flaggedForReview + a reason and the
// booking status is left exactly as it was. No auto-refund, no auto-correction.
//
// Refunds are started by lib/cancellation.ts (customer cancel, admin session cancel, admin retry), but their
// OUTCOME (refund.processed / refund.failed) is only ever recorded here, matched on the refund id.
import { Prisma, type Booking, type BookingStatus, type RefundStatus } from "@prisma/client";
import { heldSeatsWhere, HOLD_MINUTES } from "./booking-service";
import { sendBookingConfirmation } from "./email";
import type { RazorpayWebhookPayload } from "./payment-gateway";
import { prisma } from "./prisma";

export type PaymentEventResult =
  | {
      result: "processed";
      bookingId: string;
      bookingStatus: BookingStatus;
      refundStatus?: RefundStatus;
    }
  | { result: "duplicate" }
  | { result: "ignored"; reason: string; bookingId?: string }
  | { result: "flagged"; reason: string; bookingId?: string };

interface ParsedPayment {
  paymentId: string;
  orderId: string;
  amount: number;
  currency: string;
}

function parsePayment(payload: RazorpayWebhookPayload): ParsedPayment | null {
  const e = payload?.payload?.payment?.entity;
  if (
    !e ||
    typeof e.id !== "string" ||
    typeof e.order_id !== "string" ||
    typeof e.amount !== "number" ||
    typeof e.currency !== "string"
  ) {
    return null;
  }
  return { paymentId: e.id, orderId: e.order_id, amount: e.amount, currency: e.currency };
}

interface ParsedRefund {
  refundId: string;
  paymentId: string;
  amount: number;
  currency: string;
  receipt: string | null;
}

function parseRefund(payload: RazorpayWebhookPayload): ParsedRefund | null {
  const e = payload?.payload?.refund?.entity;
  if (
    !e ||
    typeof e.id !== "string" ||
    typeof e.payment_id !== "string" ||
    typeof e.amount !== "number" ||
    typeof e.currency !== "string"
  ) {
    return null;
  }
  return {
    refundId: e.id,
    paymentId: e.payment_id,
    amount: e.amount,
    currency: e.currency,
    receipt: typeof e.receipt === "string" ? e.receipt : null,
  };
}

const isEventIdConflict = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError &&
  err.code === "P2002" &&
  JSON.stringify(err.meta ?? {}).includes("razorpayEventId");

/**
 * @param eventId  the gateway's unique id for this delivery (X-Razorpay-Event-Id); the idempotency key
 * @param payload  the event body in Razorpay's webhook shape
 */
export async function processPaymentEvent(
  eventId: string,
  payload: RazorpayWebhookPayload,
  now: Date = new Date(),
): Promise<PaymentEventResult> {
  let confirmedBookingId: string | null = null;
  let outcome: PaymentEventResult;

  try {
    outcome = await prisma.$transaction(
      async (tx): Promise<PaymentEventResult> => {
        // Idempotency: the unique insert is the first statement. A second delivery of the same event id
        // (even a concurrent one) hits P2002 and is skipped; the event row and the booking change commit
        // or roll back together, so a crash can never leave an event recorded but unapplied.
        await tx.paymentWebhookEvent.create({
          data: {
            razorpayEventId: eventId,
            eventType: String(payload?.event ?? "unknown").slice(0, 100),
            payload: payload as unknown as Prisma.InputJsonValue,
          },
        });

        const record = (data: { bookingId?: string; flagReason?: string }) =>
          tx.paymentWebhookEvent.update({
            where: { razorpayEventId: eventId },
            data: {
              bookingId: data.bookingId,
              ...(data.flagReason ? { flaggedForReview: true, flagReason: data.flagReason } : {}),
            },
          });

        const flag = async (reason: string, booking?: Booking): Promise<PaymentEventResult> => {
          if (booking) {
            await tx.booking.update({
              where: { id: booking.id },
              data: {
                flaggedForReview: true,
                flagReason: booking.flagReason ? `${booking.flagReason} | ${reason}` : reason,
              },
            });
          }
          await record({ bookingId: booking?.id, flagReason: reason });
          return { result: "flagged", reason, bookingId: booking?.id };
        };

        const type = payload?.event;

        // ---- refund.processed / refund.failed ----
        if (type === "refund.processed" || type === "refund.failed") {
          const rf = parseRefund(payload);
          if (!rf) return flag("Malformed refund payload (missing id/payment/amount/currency)");

          let match = await tx.booking.findUnique({ where: { razorpayRefundId: rf.refundId } });
          if (!match) {
            // The webhook can beat our own refund() call storing the id. Only then, match on the payment AND our
            // receipt (the booking id we send with every refund), so a refund made by hand in the dashboard is
            // never silently attached.
            const byPayment = await tx.booking.findFirst({
              where: {
                razorpayPaymentId: rf.paymentId,
                razorpayRefundId: null,
                status: "CANCELLED",
              },
            });
            if (byPayment && rf.receipt === byPayment.id) match = byPayment;
          }
          if (!match) {
            const related = await tx.booking.findFirst({
              where: { razorpayPaymentId: rf.paymentId },
            });
            return flag(
              `Unknown refund id ${rf.refundId} (payment ${rf.paymentId}, ${type})`,
              related ?? undefined,
            );
          }

          await tx.$queryRaw`SELECT "id" FROM "WebinarSession" WHERE "id" = ${match.webinarSessionId} FOR UPDATE`;
          await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${match.id} FOR UPDATE`;
          const booking = await tx.booking.findUniqueOrThrow({ where: { id: match.id } });

          if (booking.razorpayRefundId && booking.razorpayRefundId !== rf.refundId) {
            return flag(
              `${type} for refund ${rf.refundId}, but this booking's refund is ${booking.razorpayRefundId}`,
              booking,
            );
          }
          if (booking.status !== "CANCELLED" || !booking.refundAmountMinor) {
            return flag(
              `${type} ${rf.refundId} for a booking with no refund due (status ${booking.status})`,
              booking,
            );
          }
          if (rf.amount !== booking.refundAmountMinor || rf.currency !== booking.currency) {
            return flag(
              `Refund amount mismatch: ${type} ${rf.refundId} for ${rf.amount} ${rf.currency}, expected ${booking.refundAmountMinor} ${booking.currency}`,
              booking,
            );
          }

          if (type === "refund.processed") {
            if (booking.refundStatus === "PROCESSED") {
              await record({ bookingId: booking.id });
              return {
                result: "ignored",
                reason: "refund already processed",
                bookingId: booking.id,
              };
            }
            await tx.booking.update({
              where: { id: booking.id },
              data: { refundStatus: "PROCESSED", razorpayRefundId: rf.refundId },
            });
            await record({ bookingId: booking.id });
            return {
              result: "processed",
              bookingId: booking.id,
              bookingStatus: booking.status,
              refundStatus: "PROCESSED",
            };
          }

          // refund.failed
          if (booking.refundStatus === "PROCESSED") {
            return flag(
              `refund.failed for ${rf.refundId} after it was recorded as processed`,
              booking,
            );
          }
          await tx.booking.update({
            where: { id: booking.id },
            data: { refundStatus: "FAILED", razorpayRefundId: rf.refundId },
          });
          return flag(
            `Refund ${rf.refundId} failed at the gateway: retry it from the booking page or refund by hand`,
            booking,
          );
        }

        if (type !== "payment.captured" && type !== "payment.failed") {
          return { result: "ignored", reason: `unhandled event type ${String(type)}` };
        }
        const pay = parsePayment(payload);
        if (!pay) return flag("Malformed payment payload (missing id/order/amount/currency)");

        const found = await tx.booking.findUnique({ where: { razorpayOrderId: pay.orderId } });
        if (!found) return flag(`Unknown order id ${pay.orderId} (payment ${pay.paymentId})`);

        // Lock order matches booking creation: session row first, then the booking row. This serialises
        // this event against new bookings (capacity) and against any other event for the same booking.
        await tx.$queryRaw`SELECT "id" FROM "WebinarSession" WHERE "id" = ${found.webinarSessionId} FOR UPDATE`;
        await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${found.id} FOR UPDATE`;
        const booking = await tx.booking.findUniqueOrThrow({ where: { id: found.id } });

        if (type === "payment.failed") {
          if (booking.status !== "PENDING_PAYMENT") {
            await record({ bookingId: booking.id });
            return {
              result: "ignored",
              reason: `payment.failed for a booking in status ${booking.status}`,
              bookingId: booking.id,
            };
          }
          await tx.booking.update({ where: { id: booking.id }, data: { status: "FAILED" } });
          await record({ bookingId: booking.id });
          return { result: "processed", bookingId: booking.id, bookingStatus: "FAILED" };
        }

        // ---- payment.captured ----
        // Amount and currency must equal the immutable snapshot taken at booking time.
        if (pay.amount !== booking.totalAmountMinor || pay.currency !== booking.currency) {
          return flag(
            `Amount mismatch: captured ${pay.amount} ${pay.currency}, expected ${booking.totalAmountMinor} ${booking.currency} (payment ${pay.paymentId})`,
            booking,
          );
        }

        if (booking.status === "CONFIRMED") {
          if (booking.razorpayPaymentId === pay.paymentId) {
            await record({ bookingId: booking.id });
            return {
              result: "ignored",
              reason: "already confirmed by this payment",
              bookingId: booking.id,
            };
          }
          return flag(
            `Captured payment ${pay.paymentId} for an already-CONFIRMED booking paid by ${booking.razorpayPaymentId}`,
            booking,
          );
        }

        // A FAILED booking can still be paid: Razorpay lets the customer retry on the same order, so a failed
        // attempt may be followed by a successful capture. That is legitimate (it only needs a free seat,
        // checked below). Any other non-pending status is an anomaly and is flagged.
        if (booking.status !== "PENDING_PAYMENT" && booking.status !== "FAILED") {
          return flag(
            `Payment ${pay.paymentId} captured for a booking in status ${booking.status}; status left unchanged`,
            booking,
          );
        }

        const session = await tx.webinarSession.findUniqueOrThrow({
          where: { id: booking.webinarSessionId },
        });
        if (session.status !== "UPCOMING") {
          return flag(
            `Payment ${pay.paymentId} captured but the session is ${session.status}`,
            booking,
          );
        }
        const otherConfirmed = await tx.booking.count({
          where: {
            userId: booking.userId,
            webinarSessionId: booking.webinarSessionId,
            status: "CONFIRMED",
            id: { not: booking.id },
          },
        });
        if (otherConfirmed > 0) {
          return flag(
            `Payment ${pay.paymentId} captured but the user already holds a CONFIRMED booking for this session`,
            booking,
          );
        }
        // A payment that lands after the 15-minute hold, or on a FAILED booking (which holds no seat), needs a
        // seat to still be free: re-check capacity.
        const holdExpired = booking.createdAt.getTime() <= now.getTime() - HOLD_MINUTES * 60_000;
        if (holdExpired || booking.status === "FAILED") {
          const held = await tx.booking.count({
            where: { ...heldSeatsWhere(session.id, now), id: { not: booking.id } },
          });
          if (held >= session.capacity) {
            return flag(
              `Late payment ${pay.paymentId}: ${booking.status === "FAILED" ? "the booking had been marked FAILED" : `the ${HOLD_MINUTES}-minute hold had expired`} and the session is now full`,
              booking,
            );
          }
        }

        await tx.booking.update({
          where: { id: booking.id },
          data: { status: "CONFIRMED", razorpayPaymentId: pay.paymentId },
        });
        await record({ bookingId: booking.id });
        confirmedBookingId = booking.id;
        return { result: "processed", bookingId: booking.id, bookingStatus: "CONFIRMED" };
      },
      { maxWait: 15_000, timeout: 15_000 },
    );
  } catch (err) {
    if (isEventIdConflict(err)) return { result: "duplicate" };
    throw err;
  }

  // After the commit: the confirmation email. A mail problem must never undo or fail a confirmed payment.
  if (confirmedBookingId) {
    try {
      const b = await prisma.booking.findUniqueOrThrow({
        where: { id: confirmedBookingId },
        include: { user: { select: { email: true, name: true } }, webinarSession: true },
      });
      await sendBookingConfirmation(b);
    } catch (err) {
      console.error("[payments] booking confirmed but the confirmation email failed", err);
    }
  }
  return outcome;
}
