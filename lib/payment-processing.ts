// THE one place payment AND refund events change booking state. The real webhook route, the dev-only simulate route
// and lib/payment-verification.ts (Razorpay's own answer, fetched after Checkout, on status polls and every 5 minutes)
// all call processPaymentEvent(), so there is a single idempotency check, a single transaction and a single set of
// anomaly rules. Never add a second code path.
//
// Anomalies are never auto-resolved: the booking (and the event row) get flaggedForReview + a reason and the
// booking status is left exactly as it was. No auto-refund, no auto-correction.
//
// Refunds are started by lib/cancellation.ts (customer cancel, admin session cancel, admin retry), but their
// OUTCOME (refund.processed / refund.failed) is only ever recorded here, matched to the exact refund attempt.
// refund.created only attaches the gateway's refund id to a PENDING attempt that has none yet (a webhook that beat
// our own refund() call, or the stuck-refund sweep adopting a refund the gateway already has).
import { Prisma, type Booking, type BookingStatus, type RefundStatus } from "@prisma/client";
import { heldSeatsWhere, HOLD_MINUTES } from "./booking-service";
import { sendBookingConfirmation } from "./email";
import type { RazorpayWebhookPayload } from "./payment-gateway";
import { prisma } from "./prisma";
import type { StepTimer } from "./step-timer";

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

/**
 * Hard time limits, so a payment event (webhook, verify-payment, status poll, reconcile) never waits for long:
 * - a free pooled connection: PROCESS_MAX_WAIT_MS; the whole transaction: PROCESS_TIMEOUT_MS (Prisma rolls back);
 * - inside the transaction, PostgreSQL's lock_timeout (any row lock, or the unique event id another transaction is
 *   still inserting) and statement_timeout (any single statement).
 * Hitting one throws, the transaction rolls back (including the event row), and the webhook answers 500, so
 * Razorpay delivers it again later. Processing is idempotent, so the retry is safe.
 */
export const PROCESS_MAX_WAIT_MS = 3_000;
export const PROCESS_TIMEOUT_MS = 5_000;
export const PROCESS_LOCK_TIMEOUT_MS = 2_000;
export const PROCESS_STATEMENT_TIMEOUT_MS = 4_000;
/** How long the caller waits for the confirmation email before answering; the email carries on in the background. */
export const CONFIRMATION_EMAIL_WAIT_MS = 2_000;
/** The webhook route answers within this, whatever happens (500 past it, so Razorpay retries). */
export const WEBHOOK_DEADLINE_MS = 8_000;

const isEventIdConflict = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError &&
  err.code === "P2002" &&
  JSON.stringify(err.meta ?? {}).includes("razorpayEventId");

/**
 * @param eventId  the gateway's unique id for this delivery (X-Razorpay-Event-Id); the idempotency key
 * @param payload  the event body in Razorpay's webhook shape
 * @param steps    optional: books the time of each step (begin, limits, insert, apply, email) for the log
 */
export async function processPaymentEvent(
  eventId: string,
  payload: RazorpayWebhookPayload,
  now: Date = new Date(),
  steps?: StepTimer,
): Promise<PaymentEventResult> {
  let confirmedBookingId: string | null = null;
  let outcome: PaymentEventResult;

  try {
    outcome = await prisma.$transaction(
      async (tx): Promise<PaymentEventResult> => {
        steps?.mark("begin");
        // Fail fast instead of queueing behind another transaction (SET LOCAL: this transaction only).
        await tx.$queryRaw`SELECT set_config('lock_timeout', ${`${PROCESS_LOCK_TIMEOUT_MS}ms`}, true), set_config('statement_timeout', ${`${PROCESS_STATEMENT_TIMEOUT_MS}ms`}, true)`;
        steps?.mark("limits");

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
        steps?.mark("insert");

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

        // ---- refund.created / refund.processed / refund.failed ----
        // Matched to ONE refund attempt (BookingRefund), never to "the booking's refund": a late event for an old
        // attempt can only touch that old attempt. An attempt only ever moves out of PENDING; the booking's
        // refundStatus summary follows only the LATEST attempt.
        if (type === "refund.created" || type === "refund.processed" || type === "refund.failed") {
          const rf = parseRefund(payload);
          if (!rf) return flag("Malformed refund payload (missing id/payment/amount/currency)");

          let match = await tx.bookingRefund.findUnique({
            where: { razorpayRefundId: rf.refundId },
            include: { booking: true },
          });
          if (!match && rf.receipt) {
            // The webhook can beat our own refund() call storing the id. Only then, match on our receipt (the
            // attempt id) AND the payment, so a refund made by hand in the dashboard is never silently attached.
            const byReceipt = await tx.bookingRefund.findUnique({
              where: { id: rf.receipt },
              include: { booking: true },
            });
            if (
              byReceipt &&
              byReceipt.razorpayRefundId === null &&
              byReceipt.booking.razorpayPaymentId === rf.paymentId
            ) {
              match = byReceipt;
            }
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

          // Lock order: session, booking, then the attempt.
          await tx.$queryRaw`SELECT "id" FROM "WebinarSession" WHERE "id" = ${match.booking.webinarSessionId} FOR UPDATE`;
          await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${match.bookingId} FOR UPDATE`;
          await tx.$queryRaw`SELECT "id" FROM "BookingRefund" WHERE "id" = ${match.id} FOR UPDATE`;
          const booking = await tx.booking.findUniqueOrThrow({ where: { id: match.bookingId } });
          const attempt = await tx.bookingRefund.findUniqueOrThrow({ where: { id: match.id } });

          if (attempt.razorpayRefundId && attempt.razorpayRefundId !== rf.refundId) {
            return flag(
              `${type} for refund ${rf.refundId}, but attempt ${attempt.id} is refund ${attempt.razorpayRefundId}`,
              booking,
            );
          }
          if (booking.status !== "CANCELLED" || !booking.refundAmountMinor) {
            return flag(
              `${type} ${rf.refundId} for a booking with no refund due (status ${booking.status})`,
              booking,
            );
          }
          if (rf.amount !== attempt.amountMinor || rf.currency !== booking.currency) {
            return flag(
              `Refund amount mismatch: ${type} ${rf.refundId} for ${rf.amount} ${rf.currency}, expected ${attempt.amountMinor} ${booking.currency}`,
              booking,
            );
          }

          const latest = await tx.bookingRefund.findFirstOrThrow({
            where: { bookingId: booking.id },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            select: { id: true },
          });
          const isLatest = latest.id === attempt.id;

          if (type === "refund.created") {
            // The refund exists at the gateway; its outcome comes later as processed / failed.
            if (attempt.status !== "PENDING" || attempt.razorpayRefundId === rf.refundId) {
              await record({ bookingId: booking.id });
              return {
                result: "ignored",
                reason: `refund ${rf.refundId} already known`,
                bookingId: booking.id,
              };
            }
            await tx.bookingRefund.update({
              where: { id: attempt.id },
              data: { razorpayRefundId: rf.refundId },
            });
            await record({ bookingId: booking.id });
            return {
              result: "processed",
              bookingId: booking.id,
              bookingStatus: booking.status,
              refundStatus: booking.refundStatus ?? undefined,
            };
          }

          if (type === "refund.processed") {
            if (attempt.status === "PROCESSED") {
              await record({ bookingId: booking.id });
              return {
                result: "ignored",
                reason: "refund already processed",
                bookingId: booking.id,
              };
            }
            if (attempt.status === "FAILED") {
              // We already treated this attempt as failed (and may have retried): money may have gone out twice.
              return flag(
                `refund.processed for ${rf.refundId} (attempt ${attempt.id}) after it was recorded as failed: check for a double refund by hand`,
                booking,
              );
            }
            await tx.bookingRefund.update({
              where: { id: attempt.id },
              data: { status: "PROCESSED", razorpayRefundId: rf.refundId },
            });
            if (isLatest) {
              await tx.booking.update({
                where: { id: booking.id },
                data: { refundStatus: "PROCESSED" },
              });
            }
            await record({ bookingId: booking.id });
            return {
              result: "processed",
              bookingId: booking.id,
              bookingStatus: booking.status,
              refundStatus: isLatest ? "PROCESSED" : (booking.refundStatus ?? undefined),
            };
          }

          // refund.failed
          if (attempt.status === "FAILED") {
            await record({ bookingId: booking.id });
            return {
              result: "ignored",
              reason: `refund ${rf.refundId} already recorded as failed`,
              bookingId: booking.id,
            };
          }
          if (attempt.status === "PROCESSED") {
            return flag(
              `refund.failed for ${rf.refundId} after it was recorded as processed`,
              booking,
            );
          }
          await tx.bookingRefund.update({
            where: { id: attempt.id },
            data: {
              status: "FAILED",
              razorpayRefundId: rf.refundId,
              failureReason: `${type} from the gateway`,
            },
          });
          if (isLatest) {
            await tx.booking.update({
              where: { id: booking.id },
              data: { refundStatus: "FAILED" },
            });
          }
          return flag(
            `Refund ${rf.refundId} failed at the gateway: retry it from the booking page or refund by hand`,
            await tx.booking.findUniqueOrThrow({ where: { id: booking.id } }),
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
        // A payment that lands after the 15-minute hold needs a seat to still be free: re-check capacity.
        // Within the hold the booking still owns its seat, even if an earlier attempt FAILED.
        const holdExpired = booking.createdAt.getTime() <= now.getTime() - HOLD_MINUTES * 60_000;
        if (holdExpired) {
          const held = await tx.booking.count({
            where: { ...heldSeatsWhere(session.id, now), id: { not: booking.id } },
          });
          if (held >= session.capacity) {
            return flag(
              `Late payment ${pay.paymentId}: the ${HOLD_MINUTES}-minute hold had expired and the session is now full`,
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
      { maxWait: PROCESS_MAX_WAIT_MS, timeout: PROCESS_TIMEOUT_MS },
    );
    steps?.mark("apply");
  } catch (err) {
    steps?.mark("apply");
    if (isEventIdConflict(err)) return { result: "duplicate" };
    throw err;
  }

  // After the commit: the confirmation email. A mail problem must never undo or fail a confirmed payment, and a slow
  // mail server must not hold up the answer: wait at most CONFIRMATION_EMAIL_WAIT_MS, then let it finish alone.
  if (confirmedBookingId) {
    const id = confirmedBookingId;
    const send = (async () => {
      try {
        const b = await prisma.booking.findUniqueOrThrow({
          where: { id },
          include: { user: { select: { email: true, name: true } }, webinarSession: true },
        });
        await sendBookingConfirmation(b);
      } catch (err) {
        console.error("[payments] booking confirmed but the confirmation email failed", err);
      }
    })();
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      send,
      new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          console.warn(
            `[payments] confirmation email for booking ${id} still sending; not waiting for it`,
          );
          resolve();
        }, CONFIRMATION_EMAIL_WAIT_MS);
        timer.unref();
      }),
    ]);
    clearTimeout(timer);
  }
  steps?.mark("email");
  return outcome;
}
