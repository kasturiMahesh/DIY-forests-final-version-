import {
  attemptsFor,
  cleanup,
  DAY,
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
import { processPaymentEvent } from "../lib/payment-processing";

beforeEach(resetDb);
after(cleanup);

/** A CANCELLED booking with a 50% refund (8791 paise) and one PENDING attempt, sent as `refundId` (null = no answer yet). */
async function cancelledWithRefund(refundId: string | null = "rfnd_A1") {
  const u = await makeUser();
  const s = await makeSession(new Date(Date.now() + 7 * DAY));
  const b = await makeConfirmedBooking(u.id, s.id);
  const booking = await prisma.booking.update({
    where: { id: b.id },
    data: {
      status: "CANCELLED",
      cancelledAt: new Date(),
      refundPercent: 50,
      refundAmountMinor: 8791,
      refundStatus: "PENDING",
    },
  });
  const attempt = await prisma.bookingRefund.create({
    data: { bookingId: b.id, amountMinor: 8791, razorpayRefundId: refundId },
  });
  return { ...booking, attempt };
}

describe("refund webhooks", () => {
  it("refund.processed marks the refund PROCESSED", async () => {
    const b = await cancelledWithRefund();
    const r = await processPaymentEvent(
      uniq("evt"),
      refundEvent("refund.processed", {
        id: "rfnd_A1",
        paymentId: b.razorpayPaymentId!,
        amount: 8791,
      }),
    );
    assert.equal(r.result, "processed");
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.refundStatus, "PROCESSED");
    assert.equal(row.status, "CANCELLED");
    assert.equal(row.flaggedForReview, false);
    assert.equal((await attemptsFor(b.id))[0].status, "PROCESSED");
  });

  it("refund.failed marks it FAILED and flags the booking for review", async () => {
    const b = await cancelledWithRefund();
    const r = await processPaymentEvent(
      uniq("evt"),
      refundEvent("refund.failed", {
        id: "rfnd_A1",
        paymentId: b.razorpayPaymentId!,
        amount: 8791,
      }),
    );
    assert.equal(r.result, "flagged");
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.refundStatus, "FAILED");
    assert.equal(row.flaggedForReview, true);
    assert.match(row.flagReason ?? "", /failed at the gateway/);
    assert.equal((await attemptsFor(b.id))[0].status, "FAILED");
  });

  it("the same event id twice is a duplicate and changes nothing", async () => {
    const b = await cancelledWithRefund();
    const evt = uniq("evt");
    const payload = refundEvent("refund.processed", {
      id: "rfnd_A1",
      paymentId: b.razorpayPaymentId!,
      amount: 8791,
    });
    assert.equal((await processPaymentEvent(evt, payload)).result, "processed");
    assert.equal((await processPaymentEvent(evt, payload)).result, "duplicate");
    assert.equal(await prisma.paymentWebhookEvent.count({ where: { razorpayEventId: evt } }), 1);
  });

  it("an unknown refund id is flagged and changes no booking", async () => {
    const b = await cancelledWithRefund();
    const r = await processPaymentEvent(
      uniq("evt"),
      refundEvent("refund.processed", {
        id: "rfnd_UNKNOWN",
        paymentId: "pay_nobody",
        amount: 8791,
      }),
    );
    assert.equal(r.result, "flagged");
    const ev = await prisma.paymentWebhookEvent.findFirstOrThrow({
      where: { flaggedForReview: true },
    });
    assert.match(ev.flagReason ?? "", /Unknown refund id rfnd_UNKNOWN/);
    assert.equal(ev.bookingId, null);
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.refundStatus, "PENDING");
  });

  it("an amount that differs from refundAmountMinor is flagged; the refund status is unchanged", async () => {
    const b = await cancelledWithRefund();
    const r = await processPaymentEvent(
      uniq("evt"),
      refundEvent("refund.processed", {
        id: "rfnd_A1",
        paymentId: b.razorpayPaymentId!,
        amount: 17582,
      }),
    );
    assert.equal(r.result, "flagged");
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.refundStatus, "PENDING");
    assert.equal(row.flaggedForReview, true);
    assert.match(row.flagReason ?? "", /Refund amount mismatch/);
  });

  it("a webhook that beats our own refund call is matched by payment id + our receipt (the attempt id)", async () => {
    const b = await cancelledWithRefund(null);
    const r = await processPaymentEvent(
      uniq("evt"),
      refundEvent("refund.processed", {
        id: "rfnd_EARLY",
        paymentId: b.razorpayPaymentId!,
        amount: 8791,
        receipt: b.attempt.id,
      }),
    );
    assert.equal(r.result, "processed");
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.refundStatus, "PROCESSED");
    const [attempt] = await attemptsFor(b.id);
    assert.equal(attempt.razorpayRefundId, "rfnd_EARLY");
    assert.equal(attempt.status, "PROCESSED");
  });

  it("a receipt that names an attempt of a DIFFERENT payment is not attached: it is flagged", async () => {
    const b = await cancelledWithRefund(null);
    const r = await processPaymentEvent(
      uniq("evt"),
      refundEvent("refund.processed", {
        id: "rfnd_OTHER",
        paymentId: "pay_someoneelse",
        amount: 8791,
        receipt: b.attempt.id,
      }),
    );
    assert.equal(r.result, "flagged");
    assert.equal((await attemptsFor(b.id))[0].status, "PENDING");
  });

  it("a refund made by hand (no receipt) is not attached silently: it is flagged", async () => {
    const b = await cancelledWithRefund(null);
    const r = await processPaymentEvent(
      uniq("evt"),
      refundEvent("refund.processed", {
        id: "rfnd_MANUAL",
        paymentId: b.razorpayPaymentId!,
        amount: 8791,
      }),
    );
    assert.equal(r.result, "flagged");
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.refundStatus, "PENDING");
    assert.equal(row.flaggedForReview, true);
  });
});
