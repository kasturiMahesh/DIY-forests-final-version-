import {
  attemptsFor,
  cleanup,
  DAY,
  fakeGateway,
  makeConfirmedBooking,
  makeSession,
  makeUser,
  prisma,
  resetDb,
} from "./helpers";
import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  cancelBookingByCustomer,
  cancelSessionBookings,
  sendSessionRefunds,
  STUCK_REFUND_MS,
  sweepStuckRefunds,
} from "../lib/cancellation";
import type { PaymentGateway } from "../lib/payment-gateway";

beforeEach(resetDb);
after(cleanup);

const inDays = (d: number) => new Date(Date.now() + d * DAY);
const FULL = 17582;
/** Late enough that every attempt made in the test counts as stuck. */
const later = () => new Date(Date.now() + STUCK_REFUND_MS + 60_000);

/**
 * A cancelled booking whose refund call broke (timeout), so its attempt is PENDING with no gateway id: the same state
 * a server restart between "attempt created" and "gateway answered" leaves behind.
 */
async function stuckBooking() {
  const u = await makeUser();
  const s = await makeSession(inDays(12));
  const b = await makeConfirmedBooking(u.id, s.id);
  const broken = fakeGateway({ fail: true, failKind: "network" });
  const r = await cancelBookingByCustomer(u.id, b.id, null, { gateway: broken.gateway });
  assert.ok(r.ok);
  const [attempt] = await attemptsFor(b.id);
  assert.equal(attempt.status, "PENDING");
  assert.equal(attempt.razorpayRefundId, null);
  const booking = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
  return { booking, attempt };
}

/** A gateway for the sweep, counting lookups and refunds. */
function sweepGateway() {
  const g = fakeGateway();
  let lookups = 0;
  const gateway: PaymentGateway = {
    ...g.gateway,
    async findRefundByReceipt(paymentId, receipt) {
      lookups += 1;
      await new Promise((r) => setTimeout(r, 20));
      return g.gateway.findRefundByReceipt(paymentId, receipt);
    },
  };
  return { ...g, gateway, lookups: () => lookups };
}

describe("stuck refund sweep", () => {
  it("an attempt that never reached the gateway is FAILED and the booking flagged; nothing is sent", async () => {
    const { booking, attempt } = await stuckBooking();
    const g = sweepGateway(); // has no refund for this attempt

    const s = await sweepStuckRefunds({ gateway: g.gateway, now: later() });
    assert.deepEqual(s, { ran: true, checked: 1, adopted: 0, failed: 1, unresolved: 0 });

    const fresh = await prisma.bookingRefund.findUniqueOrThrow({ where: { id: attempt.id } });
    assert.equal(fresh.status, "FAILED");
    assert.match(fresh.failureReason ?? "", /never reached the gateway/);
    const b = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.equal(b.refundStatus, "FAILED");
    assert.equal(b.flaggedForReview, true);
    assert.equal(g.calls.length, 0, "the sweep never sends a refund");

    // A second sweep has nothing left to do.
    const again = await sweepStuckRefunds({ gateway: g.gateway, now: later() });
    assert.equal(again.checked, 0);
  });

  it("a refund the gateway already has is adopted through the processor (pending, then processed)", async () => {
    const { booking, attempt } = await stuckBooking();
    const g = sweepGateway();
    const refundId = "rfnd_adopted1";
    g.remote.set(refundId, {
      id: refundId,
      paymentId: booking.razorpayPaymentId!,
      amountMinor: FULL,
      currency: "INR",
      status: "pending",
      receipt: attempt.id,
    });

    const s1 = await sweepStuckRefunds({ gateway: g.gateway, now: later() });
    assert.deepEqual(s1, { ran: true, checked: 1, adopted: 1, failed: 0, unresolved: 0 });
    const fresh = await prisma.bookingRefund.findUniqueOrThrow({ where: { id: attempt.id } });
    assert.equal(fresh.razorpayRefundId, refundId);
    assert.equal(fresh.status, "PENDING", "still pending at the gateway");
    assert.ok(
      await prisma.paymentWebhookEvent.findUnique({
        where: { razorpayEventId: `refund_check_${refundId}_created` },
      }),
      "recorded as a refund event",
    );

    // Now it has an id, so the sweep leaves it alone; its outcome arrives by webhook like any other refund.
    const s2 = await sweepStuckRefunds({ gateway: g.gateway, now: later() });
    assert.equal(s2.checked, 0);
    assert.equal(g.calls.length, 0);
  });

  it("a refund the gateway already processed is recorded as PROCESSED", async () => {
    const { booking, attempt } = await stuckBooking();
    const g = sweepGateway();
    g.remote.set("rfnd_done1", {
      id: "rfnd_done1",
      paymentId: booking.razorpayPaymentId!,
      amountMinor: FULL,
      currency: "INR",
      status: "processed",
      receipt: attempt.id,
    });
    const s = await sweepStuckRefunds({ gateway: g.gateway, now: later() });
    assert.equal(s.adopted, 1);
    const fresh = await prisma.bookingRefund.findUniqueOrThrow({ where: { id: attempt.id } });
    assert.equal(fresh.status, "PROCESSED");
    assert.equal(
      (await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).refundStatus,
      "PROCESSED",
    );
  });

  it("a fresh attempt is left alone (its refund call may still be in flight)", async () => {
    const { attempt } = await stuckBooking();
    const g = sweepGateway();
    const soon = new Date(attempt.createdAt.getTime() + STUCK_REFUND_MS - 60_000);
    const s = await sweepStuckRefunds({ gateway: g.gateway, now: soon });
    assert.deepEqual(s, { ran: true, checked: 0, adopted: 0, failed: 0, unresolved: 0 });
    assert.equal(g.lookups(), 0);
    const fresh = await prisma.bookingRefund.findUniqueOrThrow({ where: { id: attempt.id } });
    assert.equal(fresh.status, "PENDING");
  });

  it("two sweeps at once: only one runs, and each attempt is handled once", async () => {
    const a = await stuckBooking();
    const b = await stuckBooking();
    const g = sweepGateway(); // no refunds: both attempts will be failed

    const [s1, s2] = await Promise.all([
      sweepStuckRefunds({ gateway: g.gateway, now: later() }),
      sweepStuckRefunds({ gateway: g.gateway, now: later() }),
    ]);
    assert.equal([s1, s2].filter((s) => s.ran).length, 1, "the advisory lock lets one through");
    assert.equal(s1.failed + s2.failed, 2);
    assert.equal(g.lookups(), 2, "each attempt looked up once");
    for (const { attempt } of [a, b]) {
      const rows = await prisma.bookingRefund.findMany({ where: { bookingId: attempt.bookingId } });
      assert.deepEqual(
        rows.map((r) => r.status),
        ["FAILED"],
      );
    }
    assert.equal(g.calls.length, 0);
  });

  it("session cancel interrupted before sending: the sweep fails every unsent refund and sends none", async () => {
    const s = await makeSession(inDays(5));
    const bookings = [];
    for (let i = 0; i < 3; i++)
      bookings.push(await makeConfirmedBooking((await makeUser()).id, s.id));

    // Step 1 committed; the server "stops" before step 2 (sendSessionRefunds) runs.
    const r = await cancelSessionBookings(s.id);
    assert.ok(r.ok);
    assert.equal(r.work.attemptIds.length, 3);

    const g = sweepGateway();
    const sweep = await sweepStuckRefunds({ gateway: g.gateway, now: later() });
    assert.equal(sweep.failed, 3);
    assert.equal(g.calls.length, 0);
    for (const b of bookings) {
      const row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
      assert.equal(row.refundStatus, "FAILED");
      assert.equal(row.flaggedForReview, true);
    }

    // Sending the old work afterwards does nothing: those attempts are no longer PENDING.
    const sent = await sendSessionRefunds(r.work, { gateway: g.gateway });
    assert.equal(sent.refunded, 0);
    assert.equal(g.calls.length, 0);
  });
});
