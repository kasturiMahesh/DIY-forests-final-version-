// Shared test setup. IMPORT THIS FIRST in every test file (it loads ./env, which points DATABASE_URL at the _test
// database, before lib/prisma.ts creates its client).
import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { OUTBOX } from "./env";
import { prisma } from "../lib/prisma";

export { OUTBOX, prisma };

/** Empties every table this test suite writes to. */
export async function resetDb() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE "PaymentWebhookEvent", "Booking", "WebinarSession", "SupportRequest", "PasswordResetToken", "User" CASCADE`,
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
