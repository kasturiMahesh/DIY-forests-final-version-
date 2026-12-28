import {
  attemptsFor,
  cleanup,
  committedRefund,
  DAY,
  emails,
  fakeGateway,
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
      const attempts = await attemptsFor(b.id);
      assert.equal(attempts.length, amount ? 1 : 0);
      if (amount) {
        // The receipt is the attempt id, so webhooks match this exact attempt.
        assert.deepEqual(calls[0], {
          paymentId: b.razorpayPaymentId,
          amount,
          receipt: attempts[0].id,
        });
        assert.equal(attempts[0].razorpayRefundId, `rfnd_test${attempts[0].id}`);
        assert.equal(attempts[0].amountMinor, amount);
        assert.equal(attempts[0].status, "PENDING");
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

  it("a refund the gateway refuses (4xx) is FAILED and flagged; retry makes one new attempt", async () => {
    const u = await makeUser();
    const s = await makeSession(inDays(12));
    const b = await makeConfirmedBooking(u.id, s.id);
    const refusing = fakeGateway({ fail: true, failKind: "rejected" });
    const r = await cancelBookingByCustomer(u.id, b.id, null, { gateway: refusing.gateway });
    assert.ok(r.ok);
    let row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.status, "CANCELLED");
    assert.equal(row.refundStatus, "FAILED");
    assert.equal(row.flaggedForReview, true);
    assert.match(row.flagReason ?? "", /Refund of 17582 INR failed/);
    let attempts = await attemptsFor(b.id);
    assert.deepEqual(
      attempts.map((a) => a.status),
      ["FAILED"],
    );

    const ok = fakeGateway();
    assert.equal(await retryRefund(b.id, { gateway: ok.gateway }), "sent");
    assert.equal(ok.calls.length, 1);
    row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.refundStatus, "PENDING");
    attempts = await attemptsFor(b.id);
    assert.deepEqual(
      attempts.map((a) => a.status),
      ["FAILED", "PENDING"],
    );
    assert.equal(ok.calls[0].receipt, attempts[1].id);
    // The new attempt is pending at the gateway: a second click is refused and sends nothing.
    assert.equal(await retryRefund(b.id, { gateway: ok.gateway }), "still_pending");
    assert.equal(ok.calls.length, 1);
    assert.equal(await committedRefund(b.id), 17582);
  });

  it("a refund call that times out is NOT treated as failed: retry waits, asks the gateway, then retries", async () => {
    const u = await makeUser();
    const s = await makeSession(inDays(12));
    const b = await makeConfirmedBooking(u.id, s.id);
    const broken = fakeGateway({ fail: true, failKind: "network" });
    await cancelBookingByCustomer(u.id, b.id, null, { gateway: broken.gateway });
    let row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.refundStatus, "PENDING", "unknown outcome: still pending");
    assert.equal(row.flaggedForReview, true);
    assert.match(row.flagReason ?? "", /may not have reached the gateway/);

    const ok = fakeGateway();
    // Straight away: the first call could still be in flight, so nothing is sent.
    assert.equal(await retryRefund(b.id, { gateway: ok.gateway }), "still_pending");
    assert.equal(ok.calls.length, 0);

    // 11 minutes later: the gateway has no refund with that receipt, so the attempt FAILED and one new one is made.
    const later = new Date(Date.now() + 11 * 60_000);
    assert.equal(await retryRefund(b.id, { gateway: ok.gateway, now: later }), "sent");
    assert.equal(ok.calls.length, 1);
    const attempts = await attemptsFor(b.id);
    assert.deepEqual(
      attempts.map((a) => a.status),
      ["FAILED", "PENDING"],
    );
    assert.match(attempts[0].failureReason ?? "", /never made at the gateway/);
    row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.refundStatus, "PENDING");
  });

  it("a timed-out call that DID reach the gateway is adopted, not repeated", async () => {
    const u = await makeUser();
    const s = await makeSession(inDays(12));
    const b = await makeConfirmedBooking(u.id, s.id);
    const broken = fakeGateway({ fail: true, failKind: "network" });
    await cancelBookingByCustomer(u.id, b.id, null, { gateway: broken.gateway });
    const [attempt] = await attemptsFor(b.id);
    // Razorpay did make it (we just never heard back), and it has since been processed.
    const gw = fakeGateway();
    gw.remote.set("rfnd_LOST", {
      id: "rfnd_LOST",
      paymentId: b.razorpayPaymentId!,
      amountMinor: 17582,
      currency: "INR",
      status: "processed",
      receipt: attempt.id,
    });
    const later = new Date(Date.now() + 11 * 60_000);
    assert.equal(await retryRefund(b.id, { gateway: gw.gateway, now: later }), "already_processed");
    assert.equal(gw.calls.length, 0, "no second refund");
    const [fresh] = await attemptsFor(b.id);
    assert.equal(fresh.status, "PROCESSED");
    assert.equal(fresh.razorpayRefundId, "rfnd_LOST");
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.refundStatus, "PROCESSED");
  });

  it("simulated mode: the refund is processed through the shared webhook processor", async () => {
    const u = await makeUser();
    const s = await makeSession(inDays(12));
    const b = await makeConfirmedBooking(u.id, s.id);
    const r = await cancelBookingByCustomer(u.id, b.id, null); // the configured (simulated) gateway
    assert.ok(r.ok);
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.refundStatus, "PROCESSED");
    const attempts = await attemptsFor(b.id);
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].status, "PROCESSED");
    assert.equal(attempts[0].razorpayRefundId, `rfnd_sim_${attempts[0].id}`);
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
    const { gateway, calls } = fakeGateway({
      failForPayment: new Set([bs[1].razorpayPaymentId!]),
      failKind: "rejected",
    });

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
