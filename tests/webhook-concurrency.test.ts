// Webhook races and hangs (fix/webhook-hang). Every case must answer quickly with exactly one confirmation.
import {
  cleanup,
  DAY,
  emails,
  makeConfirmedBooking,
  makeSession,
  makeUser,
  prisma,
  refundEvent,
  resetDb,
  uniq,
} from "./helpers";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { POST } from "../app/api/webhooks/razorpay/route";
import { setEmailTransportForTests } from "../lib/email";
import type {
  GatewayPaymentInfo,
  PaymentGateway,
  RazorpayWebhookPayload,
} from "../lib/payment-gateway";
import { PROCESS_LOCK_TIMEOUT_MS, WEBHOOK_DEADLINE_MS } from "../lib/payment-processing";
import { reconcilePendingPayments, verifyCheckoutPayment } from "../lib/payment-verification";

beforeEach(resetDb);
afterEach(() => setEmailTransportForTests(null));
after(cleanup);

const TOTAL = 17582;
const KEY_SECRET = "test_key_secret_for_checkout_signatures";
const id = (prefix: string) => `${prefix}${uniq("x").replace(/[^A-Za-z0-9]/g, "")}`;
const sign = (orderId: string, paymentId: string) =>
  createHmac("sha256", KEY_SECRET).update(`${orderId}|${paymentId}`).digest("hex");

async function pendingBooking() {
  const user = await makeUser();
  const session = await makeSession(new Date(Date.now() + 30 * DAY));
  const orderId = id("order_");
  const booking = await prisma.booking.create({
    data: {
      userId: user.id,
      webinarSessionId: session.id,
      currency: "INR",
      baseAmountMinor: 14900,
      gstAmountMinor: 2682,
      totalAmountMinor: TOTAL,
      phone: "9876543210",
      countryCode: "+91",
      location: "Test",
      status: "PENDING_PAYMENT",
      razorpayOrderId: orderId,
    },
  });
  return { user, booking, orderId, paymentId: id("pay_") };
}

const event = (type: string, orderId: string, paymentId: string): RazorpayWebhookPayload => ({
  entity: "event",
  event: type,
  contains: ["payment"],
  payload: {
    payment: {
      entity: {
        id: paymentId,
        entity: "payment",
        order_id: orderId,
        amount: TOTAL,
        currency: "INR",
        status: type === "payment.captured" ? "captured" : "authorized",
      },
    },
  },
});

/** POSTs to the real webhook route (simulated mode in tests: the signature check passes). Timed. */
async function deliver(eventId: string, payload: RazorpayWebhookPayload | ReadableStream) {
  const started = Date.now();
  const res = await POST(
    new Request("http://localhost/api/webhooks/razorpay", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-razorpay-event-id": eventId,
        "x-razorpay-signature": "simulated",
      },
      body: payload instanceof ReadableStream ? payload : JSON.stringify(payload),
      ...(payload instanceof ReadableStream ? { duplex: "half" } : {}),
    } as RequestInit),
  );
  const body = (await res.json()) as { ok: boolean; result?: string };
  return { status: res.status, body, ms: Date.now() - started };
}

/** Razorpay as the verify / reconcile paths see it: one captured payment on the order. */
function razorpayWith(p: GatewayPaymentInfo): PaymentGateway {
  return {
    mode: "razorpay",
    createOrder: async () => {
      throw new Error("not used");
    },
    refund: async () => {
      throw new Error("not used");
    },
    fetchRefund: async () => {
      throw new Error("not used");
    },
    findRefundByReceipt: async () => null,
    verifyWebhookSignature: () => false,
    verifyCheckoutSignature: (o, pay, s) => s === sign(o, pay),
    fetchPayment: async () => ({ ...p }),
    fetchOrderPayments: async (o) => (o === p.orderId ? [{ ...p }] : []),
  };
}

const confirmations = (to: string) =>
  emails().filter((m) => m.text.includes(`To: ${to}`) && m.text.includes("booking is confirmed"))
    .length;

async function expectConfirmedOnce(bookingId: string, paymentId: string, email: string) {
  const row = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
  assert.equal(row.status, "CONFIRMED");
  assert.equal(row.razorpayPaymentId, paymentId);
  assert.equal(row.flaggedForReview, false, row.flagReason ?? "");
  assert.equal(confirmations(email), 1, "exactly one confirmation email");
}

/** Holds a row lock on the booking in another transaction until release() is called. */
async function holdBookingLock(bookingId: string) {
  let release!: () => void;
  const released = new Promise<void>((r) => (release = r));
  let locked!: () => void;
  const isLocked = new Promise<void>((r) => (locked = r));
  const tx = prisma.$transaction(
    async (t) => {
      await t.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
      locked();
      await released;
    },
    { maxWait: 5_000, timeout: 60_000 },
  );
  await isLocked;
  return async () => {
    release();
    await tx;
  };
}

const FAST_MS = 3_000;

describe("webhook races (each answers quickly, one confirmation)", () => {
  it("the same event delivered twice at the same moment", async () => {
    const { user, booking, orderId, paymentId } = await pendingBooking();
    const evtId = id("evt");
    const payload = event("payment.captured", orderId, paymentId);
    const [a, b] = await Promise.all([deliver(evtId, payload), deliver(evtId, payload)]);
    assert.deepEqual([a.status, b.status], [200, 200]);
    assert.deepEqual([a.body.result, b.body.result].sort(), ["duplicate", "processed"]);
    assert.ok(a.ms < FAST_MS && b.ms < FAST_MS, `took ${a.ms} / ${b.ms} ms`);
    await expectConfirmedOnce(booking.id, paymentId, user.email);
    assert.equal(await prisma.paymentWebhookEvent.count(), 1);
  });

  it("two different events for the same payment at once (captured twice under new ids, and order.paid)", async () => {
    const { user, booking, orderId, paymentId } = await pendingBooking();
    const results = await Promise.all([
      deliver(id("evtA"), event("payment.captured", orderId, paymentId)),
      deliver(id("evtB"), event("payment.captured", orderId, paymentId)),
      deliver(id("evtC"), event("order.paid", orderId, paymentId)),
      deliver(id("evtD"), event("payment.authorized", orderId, paymentId)),
    ]);
    for (const r of results) {
      assert.equal(r.status, 200);
      assert.ok(r.ms < FAST_MS, `took ${r.ms} ms`);
    }
    const outcomes = results.map((r) => r.body.result).sort();
    assert.deepEqual(outcomes, ["ignored", "ignored", "ignored", "processed"]);
    await expectConfirmedOnce(booking.id, paymentId, user.email);
  });

  it("a webhook racing verify-payment and the background reconcile for the same payment", async () => {
    const { user, booking, orderId, paymentId } = await pendingBooking();
    const gateway = razorpayWith({
      id: paymentId,
      orderId,
      amountMinor: TOTAL,
      currency: "INR",
      status: "captured",
      method: "upi",
      createdAt: Math.floor(Date.now() / 1000),
    });
    const t0 = Date.now();
    const [hook, verify, reconcile] = await Promise.all([
      deliver(id("evt"), event("payment.captured", orderId, paymentId)),
      verifyCheckoutPayment(
        {
          bookingId: booking.id,
          userId: user.id,
          razorpay_order_id: orderId,
          razorpay_payment_id: paymentId,
          razorpay_signature: sign(orderId, paymentId),
        },
        { gateway },
      ),
      reconcilePendingPayments({ gateway }),
    ]);
    assert.ok(Date.now() - t0 < FAST_MS, `took ${Date.now() - t0} ms`);
    assert.equal(hook.status, 200);
    assert.equal(verify.status, 200);
    assert.equal(verify.body.status, "CONFIRMED");
    assert.equal(reconcile.errors, 0);
    await expectConfirmedOnce(booking.id, paymentId, user.email);
  });
});

describe("webhook never hangs", () => {
  it("a lock held elsewhere: answers 500 within the lock timeout, keeps nothing, and the retry succeeds", async () => {
    const { user, booking, orderId, paymentId } = await pendingBooking();
    const evtId = id("evt");
    const payload = event("payment.captured", orderId, paymentId);
    const release = await holdBookingLock(booking.id);
    let first;
    try {
      first = await deliver(evtId, payload);
    } finally {
      await release();
    }
    assert.equal(first.status, 500);
    assert.ok(first.ms < PROCESS_LOCK_TIMEOUT_MS + 1_500, `took ${first.ms} ms`);
    assert.equal(await prisma.paymentWebhookEvent.count(), 0, "the failed attempt rolled back");

    const retry = await deliver(evtId, payload); // Razorpay's redelivery, same event id
    assert.equal(retry.status, 200);
    assert.equal(retry.body.result, "processed");
    await expectConfirmedOnce(booking.id, paymentId, user.email);
  });

  it("a confirmation email that never finishes does not hold the answer", async () => {
    const { booking, orderId, paymentId } = await pendingBooking();
    setEmailTransportForTests(() => new Promise(() => {}));
    const r = await deliver(id("evt"), event("payment.captured", orderId, paymentId));
    assert.equal(r.status, 200);
    assert.equal(r.body.result, "processed");
    assert.ok(r.ms < FAST_MS + 1_000, `took ${r.ms} ms`);
    assert.equal(
      (await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).status,
      "CONFIRMED",
    );
  });

  it(
    "a request body that never arrives: 500 at the deadline",
    { timeout: WEBHOOK_DEADLINE_MS + 5_000 },
    async () => {
      const stalled = new ReadableStream({ start() {} });
      const r = await deliver(id("evt"), stalled);
      assert.equal(r.status, 500);
      assert.ok(
        r.ms >= WEBHOOK_DEADLINE_MS - 50 && r.ms < WEBHOOK_DEADLINE_MS + 1_500,
        `took ${r.ms} ms`,
      );
    },
  );
});

describe("webhook speed (fix/test-round-1)", () => {
  /** Runs fn while capturing console.log lines that start with "[webhook]". */
  async function webhookLogs<T>(fn: () => Promise<T>) {
    const lines: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => {
      const line = args.map(String).join(" ");
      if (line.startsWith("[webhook]")) lines.push(line);
      else original(...args);
    };
    try {
      return { value: await fn(), lines };
    } finally {
      console.log = original;
    }
  }

  it("captured, failed, refund.processed and a duplicate each answer well under 1 s, with per-step times logged", async () => {
    // The server opens the pool at startup (instrumentation-node.ts); do the same so this measures warm requests.
    await prisma.$connect();
    await prisma.$transaction(async (tx) => tx.$queryRaw`SELECT 1`);

    const paid = await pendingBooking();
    const failed = await pendingBooking();
    const u = await makeUser();
    const s = await makeSession(new Date(Date.now() + 7 * DAY));
    const refunded = await makeConfirmedBooking(u.id, s.id);
    await prisma.booking.update({
      where: { id: refunded.id },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
        refundPercent: 50,
        refundAmountMinor: 8791,
        refundStatus: "PENDING",
      },
    });
    const refundId = id("rfnd_");
    await prisma.bookingRefund.create({
      data: { bookingId: refunded.id, amountMinor: 8791, razorpayRefundId: refundId },
    });

    const capturedId = id("evt_");
    const { value: results, lines } = await webhookLogs(async () => [
      await deliver(capturedId, event("payment.captured", paid.orderId, paid.paymentId)),
      await deliver(id("evt_"), event("payment.failed", failed.orderId, failed.paymentId)),
      await deliver(
        id("evt_"),
        refundEvent("refund.processed", {
          id: refundId,
          paymentId: refunded.razorpayPaymentId!,
          amount: 8791,
        }),
      ),
      await deliver(capturedId, event("payment.captured", paid.orderId, paid.paymentId)),
    ]);

    assert.deepEqual(
      results.map((r) => [r.status, r.body.result]),
      [
        [200, "processed"],
        [200, "processed"],
        [200, "processed"],
        [200, "duplicate"],
      ],
    );
    for (const r of results) assert.ok(r.ms < 1000, `answered in ${r.ms} ms`);
    assert.equal(
      (await prisma.booking.findUniqueOrThrow({ where: { id: failed.booking.id } })).status,
      "FAILED",
    );
    assert.equal(
      (await prisma.booking.findUniqueOrThrow({ where: { id: refunded.id } })).refundStatus,
      "PROCESSED",
    );

    // One line per delivery, with the time of every step.
    assert.equal(lines.length, 4, lines.join("\n"));
    for (const line of lines.slice(0, 3)) {
      assert.match(
        line,
        /: processed in \d+ ms \(read \d+, verify \d+, parse \d+, begin \d+, limits \d+, insert \d+, apply \d+, email \d+ ms\)$/,
      );
    }
    assert.match(
      lines[3],
      /: duplicate in \d+ ms \(read \d+, verify \d+, parse \d+, begin \d+, limits \d+, apply \d+ ms\)$/,
    );
  });
});
