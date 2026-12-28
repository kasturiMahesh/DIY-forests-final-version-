import { HOLD_MINUTES } from "./booking-constants";
import { Prisma, type BookingStatus } from "@prisma/client";
import {
  computeMinorAmounts,
  toBookingAmount,
  type BookingAmount,
  type Currency as CurrencyCode,
} from "./pricing";
import { getPaymentGateway, type GatewayMode } from "./payment-gateway";
import { prisma } from "./prisma";
import type { WebinarInfo } from "./webinar-info";

export { HOLD_MINUTES };
const HOLD_MS = HOLD_MINUTES * 60_000;

export interface BookingContactInput {
  /** Optional: defaults to the next upcoming session. */
  sessionId?: string;
  phone: string;
  countryCode: string;
  location: string;
}

export interface BookingView {
  id: string;
  status: BookingStatus;
  createdAt: string;
  /** When an unpaid booking stops holding its seat. */
  expiresAt: string;
  phone: string;
  countryCode: string;
  location: string;
  session: { id: string; title: string; startsAt: string };
  amount: BookingAmount;
}

export type CreateBookingResult =
  | { ok: true; existing: boolean; booking: BookingView }
  | {
      ok: false;
      code:
        | "session_not_found"
        | "session_unavailable"
        | "sold_out"
        | "already_booked"
        | "user_not_found";
      message: string;
    };

interface LockedSession {
  id: string;
  title: string;
  startsAt: Date;
  pricePaise: number;
  priceUsdCents: number;
  capacity: number;
  status: string;
}

/**
 * The seats a session is holding right now: every CONFIRMED booking, plus PENDING_PAYMENT and FAILED bookings
 * created within the last HOLD_MINUTES. FAILED counts because Razorpay lets the customer retry a declined card
 * on the same order: reselling the seat mid-retry would charge them for a seat they can't have. Older unpaid
 * bookings are abandoned and do NOT count, so stuck carts cannot permanently eat seats. This one definition is used for the capacity check and (later) the
 * "seats remaining" shown in the UI.
 */
export function heldSeatsWhere(sessionId: string, now: Date): Prisma.BookingWhereInput {
  const cutoff = new Date(now.getTime() - HOLD_MS);
  return {
    webinarSessionId: sessionId,
    OR: [
      { status: "CONFIRMED" },
      { status: { in: ["PENDING_PAYMENT", "FAILED"] }, createdAt: { gt: cutoff } },
    ],
  };
}

/**
 * Creates a PENDING_PAYMENT booking, or returns the user's existing active one.
 *
 * Concurrency: the session row is locked with SELECT ... FOR UPDATE for the whole transaction, so booking
 * requests for the same session run one at a time. The capacity count, the per-user duplicate check and
 * the insert therefore cannot interleave, and capacity can never be oversold.
 */
export async function createPendingBooking(
  userId: string,
  input: BookingContactInput,
  now: Date = new Date(),
): Promise<CreateBookingResult> {
  try {
    return await prisma.$transaction(
      async (tx): Promise<CreateBookingResult> => {
        // 1. Lock the session row (the explicit one, or the next upcoming one).
        const rows = input.sessionId
          ? await tx.$queryRaw<LockedSession[]>`
              SELECT "id", "title", "startsAt", "pricePaise", "priceUsdCents", "capacity", "status"
              FROM "WebinarSession" WHERE "id" = ${input.sessionId} FOR UPDATE`
          : await tx.$queryRaw<LockedSession[]>`
              SELECT "id", "title", "startsAt", "pricePaise", "priceUsdCents", "capacity", "status"
              FROM "WebinarSession"
              WHERE "status" = 'UPCOMING' AND "startsAt" > ${now}
              ORDER BY "startsAt" ASC LIMIT 1 FOR UPDATE`;
        const session = rows[0];
        if (!session) {
          return {
            ok: false,
            code: "session_not_found",
            message: "That webinar session was not found.",
          };
        }
        if (session.status !== "UPCOMING" || session.startsAt <= now) {
          return {
            ok: false,
            code: "session_unavailable",
            message: "Booking is closed for this webinar session.",
          };
        }

        const view = (b: {
          id: string;
          status: BookingStatus;
          createdAt: Date;
          phone: string;
          countryCode: string;
          location: string;
          currency: CurrencyCode;
          baseAmountMinor: number;
          gstAmountMinor: number;
          totalAmountMinor: number;
        }): BookingView => ({
          id: b.id,
          status: b.status,
          createdAt: b.createdAt.toISOString(),
          expiresAt: new Date(b.createdAt.getTime() + HOLD_MS).toISOString(),
          phone: b.phone,
          countryCode: b.countryCode,
          location: b.location,
          session: {
            id: session.id,
            title: session.title,
            startsAt: session.startsAt.toISOString(),
          },
          // Always the amounts snapshotted on the booking, never recomputed from the session.
          amount: toBookingAmount({
            currency: b.currency,
            baseMinor: b.baseAmountMinor,
            gstMinor: b.gstAmountMinor,
            totalMinor: b.totalAmountMinor,
          }),
        });

        // 2. One active booking per user per session.
        const mine = await tx.booking.findFirst({
          where: { userId, ...heldSeatsWhere(session.id, now) },
          orderBy: { createdAt: "desc" },
        });
        if (mine?.status === "CONFIRMED") {
          return {
            ok: false,
            code: "already_booked",
            message: "You already have a confirmed booking for this webinar.",
          };
        }
        // Currency and amounts are decided HERE, server-side, from the country code (never from the client).
        const amount = computeMinorAmounts(input.countryCode, session);
        if (mine && mine.currency === amount.currency) {
          // Same unpaid booking (it already holds a seat): refresh the contact details, keep the snapshot.
          // A FAILED one goes back to pending so the retry reuses its order; a second order could be paid twice.
          const updated = await tx.booking.update({
            where: { id: mine.id },
            data: {
              status: "PENDING_PAYMENT",
              phone: input.phone,
              countryCode: input.countryCode,
              location: input.location,
            },
          });
          return { ok: true, existing: true, booking: view(updated) };
        }
        if (mine) {
          // The user switched to a country priced in the other currency. The old snapshot is immutable, so
          // release that unpaid hold (EXPIRED) and fall through to create a fresh booking at the new price.
          await tx.booking.update({ where: { id: mine.id }, data: { status: "EXPIRED" } });
        }

        // 3. Capacity: confirmed + recent pending bookings must leave room for one more.
        const held = await tx.booking.count({ where: heldSeatsWhere(session.id, now) });
        if (held >= session.capacity) {
          return { ok: false, code: "sold_out", message: "This webinar is fully booked." };
        }

        // 4. Create the pending booking with the price snapshotted from the session right now.
        const created = await tx.booking.create({
          data: {
            userId,
            webinarSessionId: session.id,
            currency: amount.currency,
            baseAmountMinor: amount.baseMinor,
            gstAmountMinor: amount.gstMinor,
            totalAmountMinor: amount.totalMinor,
            phone: input.phone,
            countryCode: input.countryCode,
            location: input.location,
            createdAt: now,
          },
        });
        return { ok: true, existing: false, booking: view(created) };
      },
      { maxWait: 15_000, timeout: 15_000 },
    );
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") {
      return { ok: false, code: "user_not_found", message: "Your account could not be found." };
    }
    throw err;
  }
}

/** What the client needs to continue to payment. */
export interface PaymentInfo {
  mode: GatewayMode;
  orderId: string;
  currency: CurrencyCode;
  /** Amount to pay, in minor units (always the booking's snapshotted total). */
  amountMinor: number;
  /** Seconds until the seat hold ends, by the server's clock (the visitor's clock may be wrong). */
  holdSecondsLeft: number;
  /** Razorpay mode only: the PUBLIC key id Checkout.js needs. */
  keyId?: string;
}

/**
 * Makes sure a PENDING_PAYMENT booking has a gateway order (created once, then reused on repeat requests).
 * Called outside the booking transaction because it talks to the gateway. Returns null if the booking is no
 * longer payable.
 */
export async function ensurePaymentOrder(bookingId: string): Promise<PaymentInfo | null> {
  const gateway = getPaymentGateway();
  const b = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
  if (b.status !== "PENDING_PAYMENT") return null;
  let orderId = b.razorpayOrderId;
  if (!orderId) {
    const order = await gateway.createOrder(b.totalAmountMinor, b.currency, b.id);
    // Only the first writer wins (razorpayOrderId stays null until set); a racing request reuses its order.
    const won = await prisma.booking.updateMany({
      where: { id: b.id, razorpayOrderId: null },
      data: { razorpayOrderId: order.id },
    });
    orderId = won.count
      ? order.id
      : (await prisma.booking.findUniqueOrThrow({ where: { id: b.id } })).razorpayOrderId;
  }
  if (!orderId) return null;
  return {
    mode: gateway.mode,
    orderId,
    currency: b.currency,
    amountMinor: b.totalAmountMinor,
    holdSecondsLeft: Math.max(0, Math.floor((b.createdAt.getTime() + HOLD_MS - Date.now()) / 1000)),
    ...(gateway.publicKeyId ? { keyId: gateway.publicKeyId } : {}),
  };
}

/** The next bookable session with live seats remaining, or null when none is scheduled. */
export async function getNextWebinar(now: Date = new Date()): Promise<WebinarInfo | null> {
  const s = await prisma.webinarSession.findFirst({
    where: { status: "UPCOMING", startsAt: { gt: now } },
    orderBy: { startsAt: "asc" },
  });
  if (!s) return null;
  // Same definition of "held" as the booking capacity check.
  const held = await prisma.booking.count({ where: heldSeatsWhere(s.id, now) });
  return {
    id: s.id,
    title: s.title,
    startsAt: s.startsAt.toISOString(),
    pricePaise: s.pricePaise,
    priceUsdCents: s.priceUsdCents,
    capacity: s.capacity,
    seatsLeft: Math.max(0, s.capacity - held),
  };
}
