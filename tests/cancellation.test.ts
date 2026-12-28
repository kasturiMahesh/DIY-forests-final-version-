import {
  cleanup,
  DAY,
  emails,
  makeConfirmedBooking,
  makeSession,
  makeUser,
  prisma,
  resetDb,
} from "./helpers";
import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createPendingBooking } from "../lib/booking-service";
import {
  cancelBookingByCustomer,
  cancelSessionWithRefunds,
  retryRefund,
} from "../lib/cancellation";
import { GatewayError, type PaymentGateway } from "../lib/payment-gateway";

/** A gateway that records refund calls. `failFor`: receipts (booking ids) whose refund throws. */
function fakeGateway(opts: { fail?: boolean; failFor?: Set<string> } = {}) {
  const calls: { paymentId: string; amount: number; receipt: string }[] = [];
  const gateway: PaymentGateway = {
    mode: "razorpay",
    async createOrder() {
      throw new Error("not used");
    },
    verifyWebhookSignature: () => false,
    async refund(paymentId, amount, receipt) {
      calls.push({ paymentId, amount, receipt });
      await new Promise((r) => setTimeout(r, 25));
      if (opts.fail || opts.failFor?.has(receipt)) {
        throw new GatewayError("network", "Could not reach the payment provider.", "timeout");
      }
      return { id: `rfnd_test_${receipt}`, status: "pending" };
    },
  };
  return { gateway, calls };
}

const inDays = (d: number) => new Date(Date.now() + d * DAY);

beforeEach(resetDb);
after(cleanup);

describe("customer cancel", () => {
  it("only the owner can cancel: someone else's booking is not_found and unchanged", async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const s = await makeSession(inDays(12));
    const b = await makeConfirmedBooking(owner.id, s.id);
    const { gateway, calls } = fakeGateway();
    const r = await cancelBookingByCustomer(other.id, b.id, null, { gateway });
    assert.deepEqual(r.ok ? null : r.code, "not_found");
    assert.equal(
      (await prisma.booking.findUniqueOrThrow({ where: { id: b.id } })).status,
      "CONFIRMED",
    );
    assert.equal(calls.length, 0);
  });

  it("only a CONFIRMED booking can be cancelled", async () => {
    const u = await makeUser();
    const s = await makeSession(inDays(12));
    const pending = await createPendingBooking(u.id, {
      sessionId: s.id,
      phone: "9876543210",
      countryCode: "+91",
      location: "Test",
    });
    assert.ok(pending.ok);
    const r = await cancelBookingByCustomer(u.id, pending.booking.id, null, fakeGateway());
    assert.equal(r.ok ? null : r.code, "not_cancellable");
  });

  it("cannot cancel after the session has started", async () => {
    const u = await makeUser();
    const s = await makeSession(inDays(5));
    const b = await makeConfirmedBooking(u.id, s.id);
    const r = await cancelBookingByCustomer(u.id, b.id, null, {
      ...fakeGateway(),
      now: inDays(6),
    });
    assert.equal(r.ok ? null : r.code, "session_started");
  });

  for (const [days, percent, amount] of [
    [12, 100, 17582],
    [7, 50, 8791],
    [2, 0, 0],
  ] as const) {
    it(`${days} days before: ${percent}% (${amount} paise), decided by the server`, async () => {
      const u = await makeUser();
      const s = await makeSession(inDays(days));
      const b = await makeConfirmedBooking(u.id, s.id);
      const { gateway, calls } = fakeGateway();
      const r = await cancelBookingByCustomer(u.id, b.id, "Plans changed", { gateway });
      assert.ok(r.ok);
      const row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
      assert.equal(row.status, "CANCELLED");
      assert.equal(row.refundPercent, percent);
      assert.equal(row.refundAmountMinor, amount);
      assert.equal(row.cancelReason, "Plans changed");
      assert.equal(row.refundStatus, amount ? "PENDING" : "NOT_APPLICABLE");
      assert.equal(calls.length, amount ? 1 : 0);
      if (amount) {
        assert.deepEqual(calls[0], { paymentId: b.razorpayPaymentId, amount, receipt: b.id });
        assert.equal(row.razorpayRefundId, `rfnd_test_${b.id}`);
      }
      // The price snapshot is untouched.
      assert.equal(row.totalAmountMinor, 17582);
      const mail = emails().find((m) => m.text.includes("booking is cancelled"));
      assert.ok(mail, "cancellation email sent");
      assert.ok(mail.text.includes(amount ? `${percent}% of the amount paid` : "Refund:    none"));
    });
  }

  it("is idempotent: two parallel cancels make exactly one refund call", async () => {
    const u = await makeUser();
    const s = await makeSession(inDays(12));
    const b = await makeConfirmedBooking(u.id, s.id);
    const { gateway, calls } = fakeGateway();
    const [r1, r2] = await Promise.all([
      cancelBookingByCustomer(u.id, b.id, null, { gateway }),
      cancelBookingByCustomer(u.id, b.id, null, { gateway }),
    ]);
    assert.ok(r1.ok && r2.ok);
    assert.equal(calls.length, 1);
    assert.deepEqual([r1.alreadyCancelled, r2.alreadyCancelled].sort(), [false, true]);
    // And a later repeat changes nothing.
    const r3 = await cancelBookingByCustomer(u.id, b.id, null, { gateway });
    assert.ok(r3.ok && r3.alreadyCancelled);
    assert.equal(calls.length, 1);
  });

  it("frees the seat: CANCELLED is not counted by heldSeatsWhere", async () => {
    const a = await makeUser();
    const other = await makeUser();
    const s = await makeSession(inDays(12), 1);
    const b = await makeConfirmedBooking(a.id, s.id);
    const input = { sessionId: s.id, phone: "9876543210", countryCode: "+91", location: "Test" };
    const full = await createPendingBooking(other.id, input);
    assert.equal(full.ok ? null : full.code, "sold_out");
    await cancelBookingByCustomer(a.id, b.id, null, fakeGateway());
    const now = await createPendingBooking(other.id, input);
    assert.ok(now.ok, "the freed seat can be booked");
  });

  it("a refund failure keeps the booking cancelled and flags it; retry sends it once", async () => {
    const u = await makeUser();
    const s = await makeSession(inDays(12));
    const b = await makeConfirmedBooking(u.id, s.id);
    const failing = fakeGateway({ fail: true });
    const r = await cancelBookingByCustomer(u.id, b.id, null, { gateway: failing.gateway });
    assert.ok(r.ok);
    let row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.status, "CANCELLED");
    assert.equal(row.refundStatus, "FAILED");
    assert.equal(row.flaggedForReview, true);
    assert.match(row.flagReason ?? "", /Refund of 17582 INR failed/);
    assert.equal(row.razorpayRefundId, null);

    const ok = fakeGateway();
    const [x, y] = await Promise.all([
      retryRefund(b.id, { gateway: ok.gateway }),
      retryRefund(b.id, { gateway: ok.gateway }),
    ]);
    assert.deepEqual([x, y].sort(), ["not_retryable", "sent"]);
    assert.equal(ok.calls.length, 1, "two retries, one refund");
    row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.refundStatus, "PENDING");
    assert.equal(row.razorpayRefundId, `rfnd_test_${b.id}`);
    assert.equal(await retryRefund(b.id, { gateway: ok.gateway }), "not_retryable");
  });

  it("simulated mode: the refund is processed through the shared webhook processor", async () => {
    const u = await makeUser();
    const s = await makeSession(inDays(12));
    const b = await makeConfirmedBooking(u.id, s.id);
    const r = await cancelBookingByCustomer(u.id, b.id, null); // the configured (simulated) gateway
    assert.ok(r.ok);
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.refundStatus, "PROCESSED");
    assert.equal(row.razorpayRefundId, `rfnd_sim_${b.id}`);
    const events = await prisma.paymentWebhookEvent.findMany({ where: { bookingId: b.id } });
    assert.deepEqual(
      events.map((e) => e.eventType),
      ["refund.processed"],
    );
  });
});

describe("admin: cancel session and refund everyone", () => {
  it("cancels every CONFIRMED booking at 100%, refunds one by one, emails each, and summarises", async () => {
    const s = await makeSession(inDays(2)); // 2 days out: a customer would get 0%, the session cancel gives 100%
    const users = await Promise.all([makeUser(), makeUser(), makeUser(), makeUser()]);
    const bs = await Promise.all(users.slice(0, 3).map((u) => makeConfirmedBooking(u.id, s.id)));
    const pending = await createPendingBooking(users[3].id, {
      sessionId: s.id,
      phone: "9876543210",
      countryCode: "+91",
      location: "Test",
    });
    assert.ok(pending.ok);
    const { gateway, calls } = fakeGateway({ failFor: new Set([bs[1].id]) });

    const r = await cancelSessionWithRefunds(s.id, { gateway });
    assert.ok(r.ok);
    assert.deepEqual(r.summary, { cancelled: 3, refunded: 2, failed: 1 });
    assert.equal(calls.length, 3);
    assert.equal(
      (await prisma.webinarSession.findUniqueOrThrow({ where: { id: s.id } })).status,
      "CANCELLED",
    );
    for (const b of bs) {
      const row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
      assert.equal(row.status, "CANCELLED");
      assert.equal(row.refundPercent, 100);
      assert.equal(row.refundAmountMinor, row.totalAmountMinor);
      assert.equal(row.refundStatus, b.id === bs[1].id ? "FAILED" : "PENDING");
    }
    // The unpaid booking is not touched.
    const p = await prisma.booking.findUniqueOrThrow({ where: { id: pending.booking.id } });
    assert.equal(p.status, "PENDING_PAYMENT");
    assert.equal(emails().filter((m) => m.text.includes("full refund")).length, 3);

    // Running it again picks up nothing new.
    const again = await cancelSessionWithRefunds(s.id, { gateway });
    assert.ok(again.ok);
    assert.deepEqual(again.summary, { cancelled: 0, refunded: 0, failed: 0 });
    assert.equal(calls.length, 3);
  });
});
