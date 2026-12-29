// Read queries for the admin screens. Callers must already have passed requireAdmin*().
import {
  Prisma,
  type BookingStatus,
  type Currency,
  type SupportStatus,
  type SupportTopic,
} from "@prisma/client";
import { heldSeatsWhere, HOLD_MINUTES } from "./booking-service";
import { SESSION_CANCEL_REASON } from "./cancellation";
import { prisma } from "./prisma";

export const PAGE_SIZE = 50;

/** A refund attempt still PENDING this long after it was made is shown as "Refund stuck". */
export const REFUND_STUCK_AFTER_MS = 60 * 60_000;

/** Bookings with a refund attempt that has been PENDING for over an hour (at the gateway or never sent). */
export const refundStuckWhere = (now = new Date()): Prisma.BookingWhereInput => ({
  refunds: {
    some: {
      status: "PENDING",
      createdAt: { lt: new Date(now.getTime() - REFUND_STUCK_AFTER_MS) },
    },
  },
});

/** Orphan = a flagged payment event that matched no booking (e.g. unknown order id) and is not yet reviewed. */
export const orphanEventWhere: Prisma.PaymentWebhookEventWhereInput = {
  flaggedForReview: true,
  bookingId: null,
};

export async function getOverview(now = new Date()) {
  const cutoff = new Date(now.getTime() - HOLD_MINUTES * 60_000);
  const [
    confirmed,
    pending,
    expiredUnpaid,
    leads,
    leadEmails,
    flaggedBookings,
    orphanEvents,
    emailFailures,
    refundFailed,
    refundStuck,
  ] = await Promise.all([
    prisma.booking.groupBy({
      by: ["currency"],
      where: { status: "CONFIRMED" },
      _sum: { totalAmountMinor: true },
      _count: { _all: true },
    }),
    prisma.booking.count({ where: { status: "PENDING_PAYMENT", createdAt: { gt: cutoff } } }),
    prisma.booking.count({ where: { status: "PENDING_PAYMENT", createdAt: { lte: cutoff } } }),
    prisma.videoLead.count(),
    prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(DISTINCT "email") AS n FROM "VideoLead"`,
    prisma.booking.count({ where: { flaggedForReview: true } }),
    prisma.paymentWebhookEvent.count({ where: orphanEventWhere }),
    prisma.emailFailure.count({
      where: { createdAt: { gt: new Date(now.getTime() - 7 * DAY_MS) } },
    }),
    prisma.booking.count({ where: { refundStatus: "FAILED" } }),
    prisma.booking.count({ where: refundStuckWhere(now) }),
  ]);
  const byCurrency = (c: Currency) => confirmed.find((g) => g.currency === c);
  return {
    confirmedCount: confirmed.reduce((n, g) => n + g._count._all, 0),
    // Never summed across currencies.
    revenue: {
      INR: byCurrency("INR")?._sum.totalAmountMinor ?? 0,
      USD: byCurrency("USD")?._sum.totalAmountMinor ?? 0,
    },
    confirmedByCurrency: {
      INR: byCurrency("INR")?._count._all ?? 0,
      USD: byCurrency("USD")?._count._all ?? 0,
    },
    pending,
    expiredUnpaid,
    leads,
    uniqueLeadEmails: Number(leadEmails[0]?.n ?? 0),
    flaggedBookings,
    orphanEvents,
    /** Emails that failed to send in the last 7 days. */
    emailFailures,
    refundFailed,
    refundStuck,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The most recent emails that could not be sent. */
export const listEmailFailures = (take = 200) =>
  prisma.emailFailure.findMany({ orderBy: { createdAt: "desc" }, take });

export const getEmailFailuresForBooking = (bookingId: string) =>
  prisma.emailFailure.findMany({ where: { bookingId }, orderBy: { createdAt: "desc" } });

export interface BookingFilters {
  status?: BookingStatus;
  sessionId?: string;
  flaggedOnly?: boolean;
  /** With refundStuckOnly: bookings matching either one. */
  refundFailedOnly?: boolean;
  refundStuckOnly?: boolean;
  page?: number;
}

export async function listBookings(f: BookingFilters) {
  const where: Prisma.BookingWhereInput = {
    ...(f.status ? { status: f.status } : {}),
    ...(f.sessionId ? { webinarSessionId: f.sessionId } : {}),
    ...(f.flaggedOnly ? { flaggedForReview: true } : {}),
    ...refundFilter(f),
  };
  const page = Math.max(1, f.page ?? 1);
  const [rows, total] = await Promise.all([
    prisma.booking.findMany({
      where,
      // Flagged items first, then newest.
      orderBy: [{ flaggedForReview: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        user: { select: { name: true, email: true } },
        webinarSession: { select: { id: true, title: true, startsAt: true } },
      },
    }),
    prisma.booking.count({ where }),
  ]);
  return { rows, total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

function refundFilter(f: BookingFilters): Prisma.BookingWhereInput {
  const failed: Prisma.BookingWhereInput = { refundStatus: "FAILED" };
  if (f.refundFailedOnly && f.refundStuckOnly) return { OR: [failed, refundStuckWhere()] };
  if (f.refundFailedOnly) return failed;
  if (f.refundStuckOnly) return refundStuckWhere();
  return {};
}

export interface SessionRefundSummary {
  /** Bookings cancelled by "Cancel session and refund everyone". */
  cancelled: number;
  /** Still being sent: the latest attempt has no gateway refund id yet. */
  sending: number;
  /** Accepted by the gateway, outcome not in yet. */
  pendingAtGateway: number;
  processed: number;
  failed: number;
  /** Free bookings: nothing to refund. */
  noRefundDue: number;
}

/** Live refund progress for a session cancelled with refunds, from the bookings themselves (survives restarts). */
export async function getSessionRefundSummary(sessionId: string): Promise<SessionRefundSummary> {
  const bookings = await prisma.booking.findMany({
    where: {
      webinarSessionId: sessionId,
      status: "CANCELLED",
      cancelReason: SESSION_CANCEL_REASON,
    },
    select: {
      refundStatus: true,
      refunds: {
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 1,
        select: { razorpayRefundId: true },
      },
    },
  });
  const s: SessionRefundSummary = {
    cancelled: bookings.length,
    sending: 0,
    pendingAtGateway: 0,
    processed: 0,
    failed: 0,
    noRefundDue: 0,
  };
  for (const b of bookings) {
    if (b.refundStatus === "PROCESSED") s.processed += 1;
    else if (b.refundStatus === "FAILED") s.failed += 1;
    else if (b.refundStatus === "PENDING") {
      if (b.refunds[0]?.razorpayRefundId) s.pendingAtGateway += 1;
      else s.sending += 1;
    } else s.noRefundDue += 1;
  }
  return s;
}

export const listSessionOptions = () =>
  prisma.webinarSession.findMany({
    orderBy: { startsAt: "desc" },
    select: { id: true, title: true, startsAt: true },
  });

export const getBookingDetail = (id: string) =>
  prisma.booking.findUnique({
    where: { id },
    include: {
      user: { select: { id: true, name: true, email: true } },
      webinarSession: true,
      reviewedBy: { select: { name: true, email: true } },
      refunds: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
    },
  });

export const getEventsForBooking = (bookingId: string) =>
  prisma.paymentWebhookEvent.findMany({
    where: { bookingId },
    orderBy: { processedAt: "asc" },
    select: {
      id: true,
      razorpayEventId: true,
      eventType: true,
      flaggedForReview: true,
      flagReason: true,
      processedAt: true,
    },
  });

/** Flagged events with no booking, newest first (shown on the bookings page). */
export const listOrphanEvents = () =>
  prisma.paymentWebhookEvent.findMany({
    where: orphanEventWhere,
    orderBy: { processedAt: "desc" },
    take: 100,
    select: {
      id: true,
      razorpayEventId: true,
      eventType: true,
      flagReason: true,
      processedAt: true,
    },
  });

/** Orphan events an admin already acknowledged (kept for the audit trail). */
export const listReviewedOrphanEvents = () =>
  prisma.paymentWebhookEvent.findMany({
    where: { flaggedForReview: false, bookingId: null, reviewedAt: { not: null } },
    orderBy: { reviewedAt: "desc" },
    take: 20,
    select: {
      id: true,
      razorpayEventId: true,
      eventType: true,
      flagReason: true,
      reviewedAt: true,
      reviewedBy: { select: { name: true, email: true } },
    },
  });

export interface LeadFilters {
  language?: "en" | "hi" | "pa";
  from?: Date; // inclusive
  to?: Date; // exclusive
  page?: number;
}

export const leadWhere = (f: LeadFilters): Prisma.VideoLeadWhereInput => ({
  ...(f.language ? { language: f.language } : {}),
  ...(f.from || f.to
    ? { unlockedAt: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lt: f.to } : {}) } }
    : {}),
});

export async function listLeads(f: LeadFilters) {
  const where = leadWhere(f);
  const page = Math.max(1, f.page ?? 1);
  const [rows, total] = await Promise.all([
    prisma.videoLead.findMany({
      where,
      orderBy: { unlockedAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.videoLead.count({ where }),
  ]);
  return { rows, total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

/** Sessions with live seats remaining (same "held" definition the booking check uses). */
export async function listSessionsWithSeats(now = new Date()) {
  const sessions = await prisma.webinarSession.findMany({ orderBy: { startsAt: "desc" } });
  return Promise.all(
    sessions.map(async (s) => {
      const [held, confirmed] = await Promise.all([
        prisma.booking.count({ where: heldSeatsWhere(s.id, now) }),
        prisma.booking.count({ where: { webinarSessionId: s.id, status: "CONFIRMED" } }),
      ]);
      return { ...s, held, confirmed, seatsLeft: Math.max(0, s.capacity - held) };
    }),
  );
}

// ---------- Support inbox ----------

export interface SupportFilters {
  status?: SupportStatus;
  topic?: SupportTopic;
  page?: number;
}

export async function listSupportRequests(f: SupportFilters) {
  const where: Prisma.SupportRequestWhereInput = {
    ...(f.status ? { status: f.status } : {}),
    ...(f.topic ? { topic: f.topic } : {}),
  };
  const page = Math.max(1, f.page ?? 1);
  const [rows, total] = await Promise.all([
    prisma.supportRequest.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.supportRequest.count({ where }),
  ]);
  return { rows, total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

export const getSupportRequest = (id: string) =>
  prisma.supportRequest.findUnique({
    where: { id },
    include: {
      user: { select: { id: true, name: true, email: true } },
      resolvedBy: { select: { name: true, email: true } },
    },
  });

export const countNewSupportRequests = () =>
  prisma.supportRequest.count({ where: { status: "NEW" } });
