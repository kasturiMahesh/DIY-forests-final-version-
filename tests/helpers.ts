// Shared test setup. IMPORT THIS FIRST in every test file (it loads ./env, which points DATABASE_URL at the _test
// database, before lib/prisma.ts creates its client).
import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { OUTBOX } from "./env";
import { prisma } from "../lib/prisma";
import {
  GatewayError,
  type GatewayRefundInfo,
  type PaymentGateway,
  type RazorpayWebhookPayload,
} from "../lib/payment-gateway";

export { OUTBOX, prisma };

/** Empties every table this test suite writes to. */
export async function resetDb() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE "AdminAuditLog", "AdminRecoveryCode", "AdminSignIn", "EmailFailure", "RateLimitCounter", "PaymentWebhookEvent", "BookingRefund", "Booking", "WebinarSession", "SupportRequest", "PasswordResetToken", "User" CASCADE`,
  );
  rmSync(OUTBOX, { recursive: true, force: true });
  mkdirSync(OUTBOX, { recursive: true });
}

export function emails(): { file: string; text: string }[] {
  try {
    return readdirSync(OUTBOX)
      .sort()
      .map((f) => ({ file: f, text: readFileSync(path.join(OUTBOX, f), "utf8") }));
  } catch {
    return [];
  }
}

export async function cleanup() {
  rmSync(OUTBOX, { recursive: true, force: true });
  await prisma.$disconnect();
}

let n = 0;
export const uniq = (p: string) => `${p}-${process.pid}-${Date.now()}-${++n}`;

export async function makeUser(email = `${uniq("user")}@example.com`, password?: string) {
  const { hashPassword } = await import("../lib/password");
  return prisma.user.create({
    data: {
      email,
      name: "Test User",
      passwordHash: await hashPassword(password ?? "correct-horse-battery"),
    },
  });
}

export const DAY = 24 * 60 * 60 * 1000;

export async function makeSession(startsAt: Date, capacity = 40) {
  return prisma.webinarSession.create({
    data: { title: "Test webinar", startsAt, pricePaise: 14900, priceUsdCents: 999, capacity },
  });
}

/** A CONFIRMED, paid INR booking (₹149 + 18% GST = 17582 paise), created the way the app does it. */
export async function makeConfirmedBooking(userId: string, sessionId: string, paymentId?: string) {
  return prisma.booking.create({
    data: {
      userId,
      webinarSessionId: sessionId,
      currency: "INR",
      baseAmountMinor: 14900,
      gstAmountMinor: 2682,
      totalAmountMinor: 17582,
      phone: "9876543210",
      countryCode: "+91",
      location: "Test",
      status: "CONFIRMED",
      razorpayOrderId: uniq("order"),
      razorpayPaymentId: paymentId ?? `pay_${uniq("T").replace(/[^A-Za-z0-9]/g, "")}`,
    },
  });
}

/**
 * A gateway that records refund calls and keeps the refunds it "made" in `remote` (status "pending" until a test
 * changes it), so fetchRefund / findRefundByReceipt answer like Razorpay would.
 * - `fail` / `failForPayment`: the refund call throws (`failKind` "network" = unknown outcome, "rejected" = a 4xx).
 * - `delayMs`: how long each refund call takes.
 */
export function fakeGateway(
  opts: {
    fail?: boolean;
    failForPayment?: Set<string>;
    failKind?: "network" | "rejected";
    delayMs?: number;
  } = {},
) {
  const calls: { paymentId: string; amount: number; receipt: string }[] = [];
  const remote = new Map<string, GatewayRefundInfo>();
  const gateway: PaymentGateway = {
    mode: "razorpay",
    async createOrder() {
      throw new Error("not used");
    },
    verifyWebhookSignature: () => false,
    verifyCheckoutSignature: () => false,
    async fetchPayment() {
      throw new Error("not used");
    },
    async fetchOrderPayments() {
      return [];
    },
    async refund(paymentId, amount, receipt) {
      calls.push({ paymentId, amount, receipt });
      await new Promise((r) => setTimeout(r, opts.delayMs ?? 25));
      if (opts.fail || opts.failForPayment?.has(paymentId)) {
        if (opts.failKind === "rejected") {
          throw new GatewayError(
            "rejected",
            "The payment provider could not make this refund.",
            "BAD_REQUEST",
            400,
          );
        }
        throw new GatewayError("network", "Could not reach the payment provider.", "timeout");
      }
      const id = `rfnd_test${receipt}`;
      remote.set(id, {
        id,
        paymentId,
        amountMinor: amount,
        currency: "INR",
        status: "pending",
        receipt,
      });
      return { id, status: "pending" };
    },
    async fetchRefund(id) {
      const r = remote.get(id);
      if (!r) throw new GatewayError("rejected", "Unknown refund.", undefined, 404);
      return { ...r };
    },
    async findRefundByReceipt(paymentId, receipt) {
      for (const r of remote.values()) {
        if (r.paymentId === paymentId && r.receipt === receipt) return { ...r };
      }
      return null;
    },
  };
  return { gateway, calls, remote };
}

/** A refund webhook body in Razorpay's shape. */
export function refundEvent(
  type: "refund.processed" | "refund.failed",
  r: { id: string; paymentId: string; amount: number; receipt?: string | null },
): RazorpayWebhookPayload {
  return {
    entity: "event",
    event: type,
    contains: ["refund"],
    payload: {
      refund: {
        entity: {
          id: r.id,
          entity: "refund",
          payment_id: r.paymentId,
          amount: r.amount,
          currency: "INR",
          status: type === "refund.processed" ? "processed" : "failed",
          receipt: r.receipt ?? null,
        },
      },
    },
  };
}

export const attemptsFor = (bookingId: string) =>
  prisma.bookingRefund.findMany({
    where: { bookingId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

/** PENDING + PROCESSED attempts: must never exceed the booking's refundAmountMinor. */
export async function committedRefund(bookingId: string) {
  const r = await prisma.bookingRefund.aggregate({
    where: { bookingId, status: { in: ["PENDING", "PROCESSED"] } },
    _sum: { amountMinor: true },
  });
  return r._sum.amountMinor ?? 0;
}
