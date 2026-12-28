import {
  attemptsFor,
  cleanup,
  committedRefund,
  DAY,
  fakeGateway,
  makeConfirmedBooking,
  makeSession,
  makeUser,
  prisma,
  refundEvent,
  resetDb,
  uniq,
} from "./helpers";
import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { cancelBookingByCustomer, retryRefund } from "../lib/cancellation";
import { processPaymentEvent } from "../lib/payment-processing";

beforeEach(resetDb);
after(cleanup);

const inDays = (d: number) => new Date(Date.now() + d * DAY);
const FULL = 17582;

/** A booking cancelled 12 days out (100% refund) whose first refund attempt was sent to `gateway`. */
async function cancelled(gateway = fakeGateway()) {
  const u = await makeUser();
  const s = await makeSession(inDays(12));
  const b = await makeConfirmedBooking(u.id, s.id);
  const r = await cancelBookingByCustomer(u.id, b.id, null, { gateway: gateway.gateway });
  assert.ok(r.ok);
  return { b, ...gateway };
}

describe("refund retry safety", () => {
  it("slow refund then Retry clicked: refused while in flight, and refused while pending at the gateway", async () => {
    const u = await makeUser();
    const s = await makeSession(inDays(12));
    const b = await makeConfirmedBooking(u.id, s.id);
    const slow = fakeGateway({ delayMs: 600 });

    const cancelling = cancelBookingByCustomer(u.id, b.id, null, { gateway: slow.gateway });
    // Wait until the attempt exists and its refund call is in flight.
    for (let i = 0; i < 100 && slow.calls.length === 0; i++)
      await new Promise((r) => setTimeout(r, 10));
    assert.equal(slow.calls.length, 1);

    // The admin clicks Retry while the call has not answered yet.
    assert.equal(await retryRefund(b.id, { gateway: slow.gateway }), "still_pending");
    await cancelling;

    // The gateway now has the refund, still pending: Retry asks it, and is refused again.
    const [attempt] = await attemptsFor(b.id);
    assert.ok(attempt.razorpayRefundId);
    assert.equal(slow.remote.get(attempt.razorpayRefundId!)?.status, "pending");
    const later = new Date(Date.now() + 60 * 60_000);
    assert.equal(await retryRefund(b.id, { gateway: slow.gateway, now: later }), "still_pending");

    assert.equal(slow.calls.length, 1, "one refund call in total");
    assert.equal((await attemptsFor(b.id)).length, 1);
    assert.equal(await committedRefund(b.id), FULL);
  });

  it("Retry asks Razorpay first (GET refund): a refund it reports failed is recorded, then retried once", async () => {
    const { b, gateway, calls, remote } = await cancelled();
    const [first] = await attemptsFor(b.id);
    // No webhook arrived, but Razorpay now says the refund failed.
    remote.get(first.razorpayRefundId!)!.status = "failed";

    assert.equal(await retryRefund(b.id, { gateway }), "sent");
    const attempts = await attemptsFor(b.id);
    assert.deepEqual(
      attempts.map((a) => a.status),
      ["FAILED", "PENDING"],
    );
    assert.equal(calls.length, 2);
    // The fetched state went through the one processor, as a refund event.
    const ev = await prisma.paymentWebhookEvent.findFirstOrThrow({
      where: { razorpayEventId: `refund_check_${first.razorpayRefundId}_failed` },
    });
    assert.equal(ev.eventType, "refund.failed");
    assert.equal(await committedRefund(b.id), FULL);
  });

  it("a late refund.failed (or processed) for an OLD attempt never changes the newer one", async () => {
    const { b, gateway, calls } = await cancelled();
    const [old] = await attemptsFor(b.id);
    const pay = b.razorpayPaymentId!;

    // Attempt 1 fails by webhook; the admin retries; attempt 2 is processed.
    await processPaymentEvent(
      uniq("evt"),
      refundEvent("refund.failed", { id: old.razorpayRefundId!, paymentId: pay, amount: FULL }),
    );
    assert.equal(await retryRefund(b.id, { gateway }), "sent");
    const [, second] = await attemptsFor(b.id);
    await processPaymentEvent(
      uniq("evt"),
      refundEvent("refund.processed", {
        id: second.razorpayRefundId!,
        paymentId: pay,
        amount: FULL,
      }),
    );
    let row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.refundStatus, "PROCESSED");

    // A late, re-delivered refund.failed for attempt 1 (new event id): ignored.
    const late = await processPaymentEvent(
      uniq("evt"),
      refundEvent("refund.failed", { id: old.razorpayRefundId!, paymentId: pay, amount: FULL }),
    );
    assert.equal(late.result, "ignored");
    row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.refundStatus, "PROCESSED");
    let attempts = await attemptsFor(b.id);
    assert.deepEqual(
      attempts.map((a) => a.status),
      ["FAILED", "PROCESSED"],
    );

    // A refund.processed for the failed attempt 1 would mean money went out twice: flagged, nothing changed.
    const twice = await processPaymentEvent(
      uniq("evt"),
      refundEvent("refund.processed", { id: old.razorpayRefundId!, paymentId: pay, amount: FULL }),
    );
    assert.equal(twice.result, "flagged");
    row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.refundStatus, "PROCESSED");
    assert.match(row.flagReason ?? "", /double refund/);
    attempts = await attemptsFor(b.id);
    assert.deepEqual(
      attempts.map((a) => a.status),
      ["FAILED", "PROCESSED"],
    );
    assert.equal(calls.length, 2);
    assert.equal(await committedRefund(b.id), FULL);
    // Nothing is left to refund.
    assert.equal(await retryRefund(b.id, { gateway }), "already_processed");
  });

  it("a late refund.failed for an old attempt while the newer one is still pending leaves it pending", async () => {
    const { b, gateway } = await cancelled();
    const [old] = await attemptsFor(b.id);
    const pay = b.razorpayPaymentId!;
    await processPaymentEvent(
      uniq("evt"),
      refundEvent("refund.failed", { id: old.razorpayRefundId!, paymentId: pay, amount: FULL }),
    );
    assert.equal(await retryRefund(b.id, { gateway }), "sent");
    await processPaymentEvent(
      uniq("evt"),
      refundEvent("refund.failed", { id: old.razorpayRefundId!, paymentId: pay, amount: FULL }),
    );
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.refundStatus, "PENDING");
    assert.deepEqual(
      (await attemptsFor(b.id)).map((a) => a.status),
      ["FAILED", "PENDING"],
    );
  });

  it("parallel retries: exactly one new attempt and one refund call", async () => {
    const { b, gateway, calls } = await cancelled();
    const [old] = await attemptsFor(b.id);
    await processPaymentEvent(
      uniq("evt"),
      refundEvent("refund.failed", {
        id: old.razorpayRefundId!,
        paymentId: b.razorpayPaymentId!,
        amount: FULL,
      }),
    );

    const results = await Promise.all([
      retryRefund(b.id, { gateway }),
      retryRefund(b.id, { gateway }),
      retryRefund(b.id, { gateway }),
    ]);
    // One retry makes the new attempt; the others see it (pending) or nothing left to refund, and are refused.
    assert.equal(results.filter((r) => r === "sent").length, 1);
    for (const r of results.filter((x) => x !== "sent")) {
      assert.ok(r === "not_retryable" || r === "still_pending", r);
    }
    assert.equal(calls.length, 2, "the original call plus ONE retry");
    assert.deepEqual(
      (await attemptsFor(b.id)).map((a) => a.status),
      ["FAILED", "PENDING"],
    );
    assert.equal(await committedRefund(b.id), FULL);
  });

  it("parallel retries after a timed-out call: one gateway check wins, one refund is made", async () => {
    const broken = fakeGateway({ fail: true, failKind: "network" });
    const { b } = await cancelled(broken);
    const ok = fakeGateway();
    const later = new Date(Date.now() + 11 * 60_000);
    const results = await Promise.all([
      retryRefund(b.id, { gateway: ok.gateway, now: later }),
      retryRefund(b.id, { gateway: ok.gateway, now: later }),
    ]);
    assert.equal(results.filter((r) => r === "sent").length, 1);
    assert.ok(["not_retryable", "still_pending"].includes(results.find((r) => r !== "sent")!));
    assert.equal(ok.calls.length, 1);
    assert.equal(await committedRefund(b.id), FULL);
  });
});
