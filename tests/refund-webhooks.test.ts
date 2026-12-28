import {
  cleanup,
  DAY,
  makeConfirmedBooking,
  makeSession,
  makeUser,
  prisma,
  resetDb,
  uniq,
} from "./helpers";
import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { RazorpayWebhookPayload } from "../lib/payment-gateway";
import { processPaymentEvent } from "../lib/payment-processing";

beforeEach(resetDb);
after(cleanup);

/** A CANCELLED booking with a 50% refund (8791 paise) already sent to the gateway as `refundId`. */
async function cancelledWithRefund(refundId: string | null = "rfnd_A1") {
  const u = await makeUser();
  const s = await makeSession(new Date(Date.now() + 7 * DAY));
  const b = await makeConfirmedBooking(u.id, s.id);
  return prisma.booking.update({
    where: { id: b.id },
    data: {
      status: "CANCELLED",
      cancelledAt: new Date(),
      refundPercent: 50,
      refundAmountMinor: 8791,
      refundStatus: "PENDING",
      razorpayRefundId: refundId,
    },
  });
}

function refundEvent(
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

  it("a webhook that beats our own refund call is matched by payment id + our receipt", async () => {
    const b = await cancelledWithRefund(null);
    const r = await processPaymentEvent(
      uniq("evt"),
      refundEvent("refund.processed", {
        id: "rfnd_EARLY",
        paymentId: b.razorpayPaymentId!,
        amount: 8791,
        receipt: b.id,
      }),
    );
    assert.equal(r.result, "processed");
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.refundStatus, "PROCESSED");
    assert.equal(row.razorpayRefundId, "rfnd_EARLY");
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
