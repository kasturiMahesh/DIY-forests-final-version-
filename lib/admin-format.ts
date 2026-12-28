// Display helpers for the admin area (all times in IST, the webinar's time zone).
import type { BookingStatus, Currency, RefundStatus } from "@prisma/client";
import { HOLD_MINUTES } from "./booking-constants";
import { formatMinor } from "./pricing";

export const fmtDateTime = (d: Date | string) =>
  new Date(d).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }) + " IST";

export const fmtDate = (d: Date | string) =>
  new Date(d).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export const fmtMoney = (currency: Currency, minor: number) => formatMinor(currency, minor);

export const fmtSeconds = (s: number) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : m ? `${m}m ${s % 60}s` : `${s}s`;
};

export const STATUS_LABEL: Record<BookingStatus, string> = {
  PENDING_PAYMENT: "Pending payment",
  CONFIRMED: "Confirmed",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
};

export const REFUND_LABEL: Record<RefundStatus, string> = {
  NOT_APPLICABLE: "No refund due",
  PENDING: "Refund pending",
  PROCESSED: "Refunded",
  FAILED: "Refund failed",
};

/** An unpaid booking whose 15-minute hold has lapsed no longer holds a seat. */
export const holdExpired = (b: { status: BookingStatus; createdAt: Date }, now = new Date()) =>
  b.status === "PENDING_PAYMENT" && b.createdAt.getTime() <= now.getTime() - HOLD_MINUTES * 60_000;

/** Short chart label: "Ch:3 · Nursery Setup… (EN)". */
export function videoLabel(videoId: string, title: string | null, language: string) {
  const parts = (title ?? videoId).split("|").map((p) => p.trim());
  const short = (parts[0]?.startsWith("Ch:") ? parts.slice(0, 2).join(" · ") : parts[0]) || videoId;
  return `${short.length > 42 ? short.slice(0, 41) + "…" : short} (${language.toUpperCase()})`;
}
