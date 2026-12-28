// "My bookings" data access (server only).
import type { BookingStatus, Currency, RefundStatus } from "@prisma/client";
import { HOLD_MINUTES } from "./booking-service";
import { prisma } from "./prisma";

export interface BookingSummary {
  id: string;
  title: string;
  startsAt: Date;
  /** Raw status, except an unpaid PENDING_PAYMENT booking past its hold is reported as EXPIRED. */
  status: BookingStatus;
  currency: Currency;
  totalAmountMinor: number;
  createdAt: Date;
  cancelledAt: Date | null;
  refundPercent: number | null;
  refundAmountMinor: number | null;
  refundStatus: RefundStatus | null;
}

export async function getBookingsForUser(
  userId: string,
  now: Date = new Date(),
): Promise<BookingSummary[]> {
  const rows = await prisma.booking.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    include: { webinarSession: { select: { title: true, startsAt: true } } },
  });
  const cutoff = now.getTime() - HOLD_MINUTES * 60_000;
  return rows.map((b) => ({
    id: b.id,
    title: b.webinarSession.title,
    startsAt: b.webinarSession.startsAt,
    status:
      b.status === "PENDING_PAYMENT" && b.createdAt.getTime() <= cutoff ? "EXPIRED" : b.status,
    currency: b.currency,
    totalAmountMinor: b.totalAmountMinor,
    createdAt: b.createdAt,
    cancelledAt: b.cancelledAt,
    refundPercent: b.refundPercent,
    refundAmountMinor: b.refundAmountMinor,
    refundStatus: b.refundStatus,
  }));
}
