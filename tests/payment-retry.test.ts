import { cleanup, DAY, makeSession, makeUser, prisma, resetDb } from "./helpers";
import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createPendingBooking, ensurePaymentOrder, HOLD_MINUTES } from "../lib/booking-service";
import { buildSimulatedWebhookPayload } from "../lib/payment-gateway";
import { processPaymentEvent } from "../lib/payment-processing";

beforeEach(resetDb);
after(cleanup);

const input = (sessionId: string) => ({
  sessionId,
  phone: "9876543210",
  countryCode: "+91",
  location: "Test",
});

/** Books (or rebooks) and makes sure the booking has its gateway order, as the checkout does. */
async function book(userId: string, sessionId: string, now = new Date()) {
  const r = await createPendingBooking(userId, input(sessionId), now);
  assert.ok(r.ok, r.ok ? "" : r.message);
  const payment = await ensurePaymentOrder(r.booking.id);
  assert.ok(payment, "payable");
  return { booking: r.booking, existing: r.existing, payment };
}

async function pay(
  outcome: "success" | "failed",
  p: { orderId: string; amountMinor: number; currency: "INR" | "USD" },
  now = new Date(),
) {
  const { eventId, payload } = buildSimulatedWebhookPayload(outcome, p);
  return processPaymentEvent(eventId, payload, now);
}

describe("decline then retry (payment-fixes)", () => {
  it("a declined booking keeps the LAST seat during the hold, and the retry confirms it", async () => {
    const s = await makeSession(new Date(Date.now() + 12 * DAY), 1);
    const a = await makeUser();
    const b = await makeUser();
    const first = await book(a.id, s.id);
    assert.equal((await pay("failed", first.payment)).result, "processed");
    assert.equal(
      (await prisma.booking.findUniqueOrThrow({ where: { id: first.booking.id } })).status,
      "FAILED",
    );

    // Someone else cannot take the seat while A retries.
    const other = await createPendingBooking(b.id, input(s.id));
    assert.equal(other.ok ? null : other.code, "sold_out");

    // A retries: same booking, back to pending, and the capture confirms it.
    const retry = await book(a.id, s.id);
    assert.equal(retry.booking.id, first.booking.id);
    const confirmed = await pay("success", retry.payment);
    assert.equal(confirmed.result, "processed");
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: first.booking.id } });
    assert.equal(row.status, "CONFIRMED");
    assert.equal(row.flaggedForReview, false);
  });

  it("rebooking after a decline reuses the same booking and the same gateway order", async () => {
    const s = await makeSession(new Date(Date.now() + 12 * DAY));
    const u = await makeUser();
    const first = await book(u.id, s.id);
    await pay("failed", first.payment);

    const again = await book(u.id, s.id);
    assert.equal(again.existing, true);
    assert.equal(again.booking.id, first.booking.id);
    assert.equal(again.booking.status, "PENDING_PAYMENT");
    assert.equal(again.payment.orderId, first.payment.orderId, "no second order to pay twice");
    assert.equal(again.payment.amountMinor, first.payment.amountMinor);
    assert.ok(
      again.payment.holdSecondsLeft > 0 && again.payment.holdSecondsLeft <= HOLD_MINUTES * 60,
    );
    assert.equal(await prisma.booking.count({ where: { userId: u.id } }), 1);
  });

  it("a capture on a FAILED booking after the hold ends is flagged when the session is full", async () => {
    const s = await makeSession(new Date(Date.now() + 12 * DAY), 1);
    const a = await makeUser();
    const b = await makeUser();
    const longAgo = new Date(Date.now() - (HOLD_MINUTES + 5) * 60_000);
    const first = await book(a.id, s.id, longAgo);
    await pay("failed", first.payment, longAgo);

    // The hold is over, so B can take the seat.
    const taken = await book(b.id, s.id);
    assert.notEqual(taken.booking.id, first.booking.id);

    // A's late capture: the hold expired and the session is full, so it is flagged and nothing changes.
    const late = await pay("success", first.payment);
    assert.equal(late.result, "flagged");
    assert.match(
      late.result === "flagged" ? late.reason : "",
      /hold had expired and the session is now full/,
    );
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: first.booking.id } });
    assert.equal(row.status, "FAILED");
    assert.equal(row.flaggedForReview, true);
  });

  it("a capture on a FAILED booking after the hold ends still confirms if a seat is free", async () => {
    const s = await makeSession(new Date(Date.now() + 12 * DAY), 2);
    const a = await makeUser();
    const longAgo = new Date(Date.now() - (HOLD_MINUTES + 5) * 60_000);
    const first = await book(a.id, s.id, longAgo);
    await pay("failed", first.payment, longAgo);
    assert.equal((await pay("success", first.payment)).result, "processed");
    assert.equal(
      (await prisma.booking.findUniqueOrThrow({ where: { id: first.booking.id } })).status,
      "CONFIRMED",
    );
  });
});
