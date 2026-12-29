import { cleanup, DAY, emails, makeSession, makeUser, prisma, resetDb, uniq } from "./helpers";
import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  getPaymentGateway,
  type GatewayPaymentInfo,
  type PaymentGateway,
  type RazorpayWebhookPayload,
} from "../lib/payment-gateway";
import { processPaymentEvent } from "../lib/payment-processing";
import {
  capturedEventId,
  checkPaymentOnPoll,
  reconcilePendingPayments,
  verifyCheckoutPayment,
} from "../lib/payment-verification";

beforeEach(resetDb);
after(cleanup);

const KEY_SECRET = "test_key_secret_for_checkout_signatures";
const sign = (orderId: string, paymentId: string, secret = KEY_SECRET) =>
  createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
const alnum = (prefix: string) => `${prefix}${uniq("x").replace(/[^A-Za-z0-9]/g, "")}`;
const TOTAL = 17582; // ₹149 + 18% GST, in paise

/**
 * A Razorpay stand-in: `payments` is what Razorpay "has". The Checkout signature is checked with the real HMAC
 * rule; every fetch is counted.
 */
function razorpayFake(payments: GatewayPaymentInfo[] = []) {
  const calls = { fetchPayment: 0, fetchOrderPayments: 0 };
  const gateway: PaymentGateway = {
    mode: "razorpay",
    async createOrder() {
      throw new Error("not used");
    },
    async refund() {
      throw new Error("not used");
    },
    async fetchRefund() {
      throw new Error("not used");
    },
    async findRefundByReceipt() {
      return null;
    },
    verifyWebhookSignature: () => false,
    verifyCheckoutSignature(orderId, paymentId, signature) {
      return signature === sign(orderId, paymentId);
    },
    async fetchPayment(id) {
      calls.fetchPayment += 1;
      await new Promise((r) => setTimeout(r, 20));
      const p = payments.find((x) => x.id === id);
      if (!p) throw new Error("unknown payment");
      return { ...p };
    },
    async fetchOrderPayments(orderId) {
      calls.fetchOrderPayments += 1;
      await new Promise((r) => setTimeout(r, 20));
      return payments.filter((x) => x.orderId === orderId).map((x) => ({ ...x }));
    },
  };
  return { gateway, payments, calls };
}

const payment = (orderId: string, over: Partial<GatewayPaymentInfo> = {}): GatewayPaymentInfo => ({
  id: alnum("pay_"),
  orderId,
  amountMinor: TOTAL,
  currency: "INR",
  status: "captured",
  method: "upi",
  createdAt: Math.floor(Date.now() / 1000),
  ...over,
});

async function pendingBooking(
  opts: { createdAt?: Date; status?: "PENDING_PAYMENT" | "FAILED" } = {},
) {
  const user = await makeUser();
  const session = await makeSession(new Date(Date.now() + 30 * DAY));
  const orderId = alnum("order_");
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
      status: opts.status ?? "PENDING_PAYMENT",
      razorpayOrderId: orderId,
      ...(opts.createdAt ? { createdAt: opts.createdAt } : {}),
    },
  });
  return { user, session, booking, orderId };
}

const verifyBody = (
  bookingId: string,
  userId: string,
  orderId: string,
  paymentId: string,
  sig?: string,
) => ({
  bookingId,
  userId,
  razorpay_order_id: orderId,
  razorpay_payment_id: paymentId,
  razorpay_signature: sig ?? sign(orderId, paymentId),
});

const confirmationEmails = (to: string) =>
  emails().filter(
    (m) => m.text.includes(`To: ${to}`) && m.text.includes("webinar booking is confirmed"),
  ).length;

const realWebhook = (orderId: string, paymentId: string): RazorpayWebhookPayload => ({
  entity: "event",
  event: "payment.captured",
  contains: ["payment"],
  payload: {
    payment: {
      entity: {
        id: paymentId,
        entity: "payment",
        order_id: orderId,
        amount: TOTAL,
        currency: "INR",
        status: "captured",
      },
    },
  },
});

describe("Checkout verify (POST /api/bookings/[id]/verify-payment)", () => {
  it("refuses a bad signature without asking Razorpay; the booking stays pending", async () => {
    const { user, booking, orderId } = await pendingBooking();
    const p = payment(orderId);
    const fake = razorpayFake([p]);
    for (const sig of [
      sign(orderId, p.id, "wrong-secret"),
      sign(orderId, p.id).replace(/.$/, "0"),
    ]) {
      if (sig === sign(orderId, p.id)) continue;
      const r = await verifyCheckoutPayment(verifyBody(booking.id, user.id, orderId, p.id, sig), {
        gateway: fake.gateway,
      });
      assert.equal(r.status, 400);
      assert.match(r.body.message ?? "", /signature/i);
    }
    assert.equal(fake.calls.fetchPayment, 0);
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.equal(row.status, "PENDING_PAYMENT");
    assert.equal(await prisma.paymentWebhookEvent.count(), 0);
  });

  it("good signature but Razorpay says not captured (authorized): stays pending", async () => {
    const { user, booking, orderId } = await pendingBooking();
    const p = payment(orderId, { status: "authorized" });
    const fake = razorpayFake([p]);
    const r = await verifyCheckoutPayment(verifyBody(booking.id, user.id, orderId, p.id), {
      gateway: fake.gateway,
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.captured, false);
    assert.equal(r.body.status, "PENDING_PAYMENT");
    assert.equal(fake.calls.fetchPayment, 1);
    assert.equal(await prisma.paymentWebhookEvent.count(), 0);
  });

  it("captured: confirms through processPaymentEvent with event id verify_<payment>_captured", async () => {
    const { user, booking, orderId } = await pendingBooking();
    const p = payment(orderId);
    const fake = razorpayFake([p]);
    const r = await verifyCheckoutPayment(verifyBody(booking.id, user.id, orderId, p.id), {
      gateway: fake.gateway,
    });
    assert.deepEqual(r, {
      status: 200,
      body: { ok: true, captured: true, status: "CONFIRMED", underReview: false },
    });
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.equal(row.status, "CONFIRMED");
    assert.equal(row.razorpayPaymentId, p.id);
    const ev = await prisma.paymentWebhookEvent.findUniqueOrThrow({
      where: { razorpayEventId: capturedEventId(p.id) },
    });
    assert.equal(ev.eventType, "payment.captured");
    assert.equal(ev.bookingId, booking.id);
    assert.equal(confirmationEmails(user.email), 1);
  });

  it("then the real webhook for the same payment arrives: harmless duplicate, nothing changes", async () => {
    const { user, booking, orderId } = await pendingBooking();
    const p = payment(orderId);
    const fake = razorpayFake([p]);
    await verifyCheckoutPayment(verifyBody(booking.id, user.id, orderId, p.id), {
      gateway: fake.gateway,
    });
    const before = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });

    const r = await processPaymentEvent(`evt_${alnum("real")}`, realWebhook(orderId, p.id));
    assert.equal(r.result, "ignored");
    assert.match(r.result === "ignored" ? r.reason : "", /already confirmed by this payment/);

    const afterRow = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.deepEqual(afterRow, before);
    assert.equal(afterRow.flaggedForReview, false);
    assert.equal(confirmationEmails(user.email), 1, "no second confirmation email");
    // The same check repeated (e.g. a second verify) is a duplicate of the first event.
    const again = await verifyCheckoutPayment(verifyBody(booking.id, user.id, orderId, p.id), {
      gateway: fake.gateway,
    });
    assert.equal(again.body.status, "CONFIRMED");
    assert.equal(await prisma.paymentWebhookEvent.count({ where: { bookingId: booking.id } }), 2);
  });

  it("parallel verify + status poll: exactly one confirmation", async () => {
    const { user, booking, orderId } = await pendingBooking();
    const p = payment(orderId);
    const fake = razorpayFake([p]);
    await Promise.all([
      verifyCheckoutPayment(verifyBody(booking.id, user.id, orderId, p.id), {
        gateway: fake.gateway,
      }),
      checkPaymentOnPoll(booking.id, { gateway: fake.gateway }),
      reconcilePendingPayments({ gateway: fake.gateway }),
    ]);
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.equal(row.status, "CONFIRMED");
    assert.equal(row.razorpayPaymentId, p.id);
    assert.equal(row.flaggedForReview, false);
    assert.equal(
      await prisma.paymentWebhookEvent.count({ where: { razorpayEventId: capturedEventId(p.id) } }),
      1,
    );
    assert.equal(fake.calls.fetchPayment + fake.calls.fetchOrderPayments >= 2, true);
    assert.equal(confirmationEmails(user.email), 1);
  });

  it("refuses a payment Razorpay says is on another order, even with a valid signature", async () => {
    const { user, booking, orderId } = await pendingBooking();
    const p = payment(alnum("order_other"));
    const fake = razorpayFake([p]);
    const r = await verifyCheckoutPayment(verifyBody(booking.id, user.id, orderId, p.id), {
      gateway: fake.gateway,
    });
    assert.equal(r.status, 400);
    assert.equal(
      (await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).status,
      "PENDING_PAYMENT",
    );
  });

  it("refuses an order id that is not this booking's, and another user's booking (404)", async () => {
    const { user, booking, orderId } = await pendingBooking();
    const p = payment(orderId);
    const fake = razorpayFake([p]);
    const other = alnum("order_x");
    const wrongOrder = await verifyCheckoutPayment(
      verifyBody(booking.id, user.id, other, p.id, sign(other, p.id)),
      { gateway: fake.gateway },
    );
    assert.equal(wrongOrder.status, 400);
    const stranger = await makeUser();
    const r = await verifyCheckoutPayment(verifyBody(booking.id, stranger.id, orderId, p.id), {
      gateway: fake.gateway,
    });
    assert.equal(r.status, 404);
    assert.equal(fake.calls.fetchPayment, 0);
  });

  it("keeps processPaymentEvent's checks: a wrong amount from Razorpay is flagged, not confirmed", async () => {
    const { user, booking, orderId } = await pendingBooking();
    const p = payment(orderId, { amountMinor: TOTAL - 100 });
    const fake = razorpayFake([p]);
    const r = await verifyCheckoutPayment(verifyBody(booking.id, user.id, orderId, p.id), {
      gateway: fake.gateway,
    });
    assert.equal(r.body.status, "PENDING_PAYMENT");
    assert.equal(r.body.underReview, true);
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.equal(row.flaggedForReview, true);
    assert.match(row.flagReason ?? "", /Amount mismatch/);
  });

  it("simulated mode: verify answers 409, polling and reconciliation do nothing", async () => {
    const { user, booking, orderId } = await pendingBooking();
    const sim = getPaymentGateway();
    assert.equal(sim.mode, "simulated");
    const r = await verifyCheckoutPayment(verifyBody(booking.id, user.id, orderId, alnum("pay_")));
    assert.equal(r.status, 409);
    await checkPaymentOnPoll(booking.id);
    const rec = await reconcilePendingPayments();
    assert.equal(rec.ran, false);
    assert.equal(
      (await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).status,
      "PENDING_PAYMENT",
    );
  });
});

describe("status polling fallback", () => {
  it("asks Razorpay at most once per 15 s per booking, and confirms a captured payment", async () => {
    const { booking, orderId } = await pendingBooking();
    const fake = razorpayFake([]);
    const t0 = new Date(Math.floor(Date.now() / 15_000) * 15_000 + 1_000);
    await checkPaymentOnPoll(booking.id, { gateway: fake.gateway, now: t0 });
    await checkPaymentOnPoll(booking.id, {
      gateway: fake.gateway,
      now: new Date(t0.getTime() + 5_000),
    });
    assert.equal(fake.calls.fetchOrderPayments, 1, "second poll within 15 s does not ask");

    fake.payments.push(payment(orderId, { status: "failed" }), payment(orderId));
    await checkPaymentOnPoll(booking.id, {
      gateway: fake.gateway,
      now: new Date(t0.getTime() + 15_000),
    });
    assert.equal(fake.calls.fetchOrderPayments, 2);
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.equal(row.status, "CONFIRMED");
    assert.equal(row.razorpayPaymentId, fake.payments[1].id);
  });

  it("a FAILED booking (earlier decline) is still confirmed by a later capture on the same order", async () => {
    const { booking, orderId } = await pendingBooking({ status: "FAILED" });
    const fake = razorpayFake([payment(orderId)]);
    await checkPaymentOnPoll(booking.id, { gateway: fake.gateway });
    assert.equal(
      (await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).status,
      "CONFIRMED",
    );
  });

  it("does not ask about confirmed bookings, and never throws when Razorpay is down", async () => {
    const { booking, orderId } = await pendingBooking();
    const fake = razorpayFake([payment(orderId)]);
    fake.gateway.fetchOrderPayments = async () => {
      fake.calls.fetchOrderPayments += 1;
      throw new Error("network down");
    };
    await checkPaymentOnPoll(booking.id, { gateway: fake.gateway });
    assert.equal(fake.calls.fetchOrderPayments, 1);
    await prisma.booking.update({ where: { id: booking.id }, data: { status: "CONFIRMED" } });
    await checkPaymentOnPoll(booking.id, {
      gateway: fake.gateway,
      now: new Date(Date.now() + 60_000),
    });
    assert.equal(fake.calls.fetchOrderPayments, 1);
  });
});

describe("background reconciliation", () => {
  it("confirms unpaid bookings from the last 24 h that Razorpay has captured; leaves older ones", async () => {
    const recent = await pendingBooking({ createdAt: new Date(Date.now() - 3 * 60 * 60_000) });
    const old = await pendingBooking({ createdAt: new Date(Date.now() - 25 * 60 * 60_000) });
    const unpaid = await pendingBooking();
    const fake = razorpayFake([payment(recent.orderId), payment(old.orderId)]);

    const s = await reconcilePendingPayments({ gateway: fake.gateway });
    assert.equal(s.ran, true);
    assert.equal(s.checked, 2, "the 25-hour-old booking is not checked");
    assert.equal(s.confirmed, 1);

    const status = async (id: string) =>
      (await prisma.booking.findUniqueOrThrow({ where: { id } })).status;
    assert.equal(await status(recent.booking.id), "CONFIRMED");
    assert.equal(await status(old.booking.id), "PENDING_PAYMENT");
    assert.equal(await status(unpaid.booking.id), "PENDING_PAYMENT");

    const again = await reconcilePendingPayments({ gateway: fake.gateway });
    assert.equal(again.checked, 1, "the confirmed booking is not checked again");
  });

  it("two reconciliations at once: only one runs (advisory lock)", async () => {
    const { orderId } = await pendingBooking();
    const fake = razorpayFake([payment(orderId)]);
    const [a, b] = await Promise.all([
      reconcilePendingPayments({ gateway: fake.gateway }),
      reconcilePendingPayments({ gateway: fake.gateway }),
    ]);
    assert.deepEqual([a.ran, b.ran].sort(), [false, true]);
    assert.equal(fake.calls.fetchOrderPayments, 1);
  });

  it("a second captured payment on a confirmed order is flagged for review, once", async () => {
    const { booking, orderId } = await pendingBooking();
    const fake = razorpayFake([payment(orderId), payment(orderId)]);
    await checkPaymentOnPoll(booking.id, { gateway: fake.gateway });
    let row = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.equal(row.status, "CONFIRMED");
    assert.equal(row.flaggedForReview, true);
    assert.match(row.flagReason ?? "", /already-CONFIRMED/);
    await prisma.booking.update({ where: { id: booking.id }, data: { status: "PENDING_PAYMENT" } });
    await reconcilePendingPayments({ gateway: fake.gateway });
    row = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.equal(row.flagReason?.split("|").length, 1, "the same payments are not re-flagged");
  });
});

describe("Razorpay gateway (real HTTP calls against a local stand-in)", () => {
  it("checks the Checkout signature with RAZORPAY_KEY_SECRET and parses payments", async () => {
    const saved = { ...process.env };
    const orderId = "order_Abc123";
    const p1 = {
      id: "pay_Old111",
      order_id: orderId,
      amount: TOTAL,
      currency: "INR",
      status: "failed",
      method: "card",
      created_at: 100,
    };
    const p2 = {
      id: "pay_New222",
      order_id: orderId,
      amount: TOTAL,
      currency: "INR",
      status: "captured",
      method: "upi",
      created_at: 200,
    };
    const seen: string[] = [];
    const server: Server = createServer((req, res) => {
      seen.push(
        `${req.method} ${req.url} ${req.headers.authorization?.startsWith("Basic ") ? "auth" : "noauth"}`,
      );
      res.setHeader("content-type", "application/json");
      if (req.url === `/v1/payments/${p2.id}`) return res.end(JSON.stringify(p2));
      if (req.url === `/v1/orders/${orderId}/payments`)
        return res.end(JSON.stringify({ entity: "collection", count: 2, items: [p2, p1] }));
      res.statusCode = 404;
      res.end(JSON.stringify({ error: { description: "not found" } }));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    try {
      Object.assign(process.env, {
        PAYMENT_GATEWAY_MODE: "razorpay",
        RAZORPAY_KEY_ID: "rzp_test_abc123",
        RAZORPAY_KEY_SECRET: KEY_SECRET,
        RAZORPAY_API_BASE: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      });
      delete process.env.RAZORPAY_ALLOW_LIVE;
      const g = getPaymentGateway();
      assert.equal(g.mode, "razorpay");
      assert.equal(g.verifyCheckoutSignature(orderId, p2.id, sign(orderId, p2.id)), true);
      assert.equal(g.verifyCheckoutSignature(orderId, p2.id, sign(orderId, p2.id, "other")), false);
      assert.equal(g.verifyCheckoutSignature(orderId, "pay_Other", sign(orderId, p2.id)), false);
      assert.equal(g.verifyCheckoutSignature(orderId, p2.id, null), false);
      assert.equal(g.verifyCheckoutSignature(orderId, p2.id, "short"), false);

      assert.deepEqual(await g.fetchPayment(p2.id), {
        id: p2.id,
        orderId,
        amountMinor: TOTAL,
        currency: "INR",
        status: "captured",
        method: "upi",
        createdAt: 200,
      });
      const list = await g.fetchOrderPayments(orderId);
      assert.deepEqual(
        list.map((x) => x.id),
        [p1.id, p2.id],
        "oldest first",
      );
      await assert.rejects(g.fetchPayment("pay_Missing"));
      await assert.rejects(g.fetchPayment("not-a-payment-id"));
      assert.deepEqual(seen.slice(0, 2), [
        `GET /v1/payments/${p2.id} auth`,
        `GET /v1/orders/${orderId}/payments auth`,
      ]);
    } finally {
      for (const k of [
        "PAYMENT_GATEWAY_MODE",
        "RAZORPAY_KEY_ID",
        "RAZORPAY_KEY_SECRET",
        "RAZORPAY_API_BASE",
        "RAZORPAY_ALLOW_LIVE",
      ]) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
      await new Promise((r) => server.close(r));
    }
  });
});
