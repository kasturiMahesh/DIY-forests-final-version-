"use server";

// Admin mutations. EVERY action starts with requireAdminAction(): a server action is a public POST endpoint,
// so it must verify the caller itself and never rely on the page that rendered the form.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireAdminAction } from "@/lib/admin";
import { heldSeatsWhere } from "@/lib/booking-service";
import { cancelSessionBookings, retryRefund, sendSessionRefunds } from "@/lib/cancellation";
import { prisma } from "@/lib/prisma";

const back = (path: string, kind: "notice" | "error", msg: string): never =>
  redirect(`${path}?${kind}=${encodeURIComponent(msg)}`);

// ---------- Mark as reviewed (acknowledgement only: never changes a booking's status) ----------

export async function markBookingReviewed(formData: FormData) {
  const admin = await requireAdminAction();
  const id = String(formData.get("id") ?? "");
  const returnTo = String(formData.get("returnTo") ?? "/admin/bookings");
  const safeReturn = returnTo.startsWith("/admin/") ? returnTo : "/admin/bookings";
  await prisma.booking.updateMany({
    where: { id, flaggedForReview: true },
    data: { flaggedForReview: false, reviewedAt: new Date(), reviewedByUserId: admin.id },
  });
  revalidatePath("/admin", "layout");
  redirect(safeReturn);
}

export async function markEventReviewed(formData: FormData) {
  const admin = await requireAdminAction();
  const id = String(formData.get("id") ?? "");
  await prisma.paymentWebhookEvent.updateMany({
    where: { id, flaggedForReview: true },
    data: { flaggedForReview: false, reviewedAt: new Date(), reviewedByUserId: admin.id },
  });
  revalidatePath("/admin", "layout");
  redirect("/admin/bookings#orphans");
}

// ---------- Refunds ----------

export async function retryBookingRefund(formData: FormData) {
  await requireAdminAction();
  const id = String(formData.get("id") ?? "");
  const path = `/admin/bookings/${encodeURIComponent(id)}`;
  const r = await retryRefund(id);
  revalidatePath("/admin", "layout");
  const messages: Record<typeof r, ["notice" | "error", string]> = {
    sent: ["notice", "A new refund was sent to Razorpay. Its outcome arrives by webhook."],
    failed: ["error", "Razorpay refused the new refund. See the flag reason for details."],
    unknown: [
      "error",
      "The new refund call did not finish, so it may or may not exist. Check again in 10 minutes.",
    ],
    skipped: ["error", "Nothing was sent."],
    still_pending: [
      "notice",
      "The current refund is still pending at Razorpay, so it was not retried. Wait for its outcome.",
    ],
    already_processed: ["notice", "The refund has already been processed. Nothing to retry."],
    could_not_check: [
      "error",
      "Could not confirm the refund's state with Razorpay, so it was not retried. Try again later or check the Razorpay dashboard.",
    ],
    not_retryable: ["error", "Nothing is left to refund on this booking."],
  };
  const [kind, text] = messages[r];
  back(path, kind, text);
}

// ---------- Webinar sessions ----------

const SESSIONS = "/admin/webinar-sessions";
const IST = "+05:30";

type Parsed = {
  title: string;
  startsAt: Date;
  capacity: number;
  pricePaise: number;
  priceUsdCents: number;
};

/** Money typed as "149" or "149.50" to minor units, rejecting anything else (no floats). */
function toMinor(raw: string): number | null {
  const m = /^\d{1,7}(\.\d{1,2})?$/.exec(raw.trim());
  if (!m) return null;
  const [whole, frac = ""] = raw.trim().split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

function parseSessionForm(fd: FormData, path: string): Parsed {
  const title = String(fd.get("title") ?? "").trim();
  const start = String(fd.get("startsAt") ?? "").trim(); // "YYYY-MM-DDTHH:mm", entered in IST
  const capacity = Number(fd.get("capacity"));
  const pricePaise = toMinor(String(fd.get("priceInr") ?? ""));
  const priceUsdCents = toMinor(String(fd.get("priceUsd") ?? ""));
  const startsAt = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(start)
    ? new Date(`${start}:00${IST}`)
    : null;
  if (title.length < 3 || title.length > 200)
    back(path, "error", "Title must be 3 to 200 characters.");
  if (!startsAt || Number.isNaN(startsAt.getTime()))
    back(path, "error", "Enter a valid start date and time.");
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 10000)
    back(path, "error", "Capacity must be a whole number from 1 to 10000.");
  if (pricePaise === null) back(path, "error", "INR price must be an amount like 149 or 149.50.");
  if (priceUsdCents === null) back(path, "error", "USD price must be an amount like 9.99.");
  return {
    title,
    startsAt: startsAt as Date,
    capacity,
    pricePaise: pricePaise as number,
    priceUsdCents: priceUsdCents as number,
  };
}

export async function createSession(formData: FormData) {
  await requireAdminAction();
  const p = parseSessionForm(formData, SESSIONS);
  if (p.startsAt.getTime() <= Date.now())
    back(SESSIONS, "error", "The start time must be in the future.");
  await prisma.webinarSession.create({ data: { ...p, status: "UPCOMING" } });
  revalidatePath(SESSIONS);
  back(
    SESSIONS,
    "notice",
    "Session created. It is live on the website now (the earliest upcoming session is shown).",
  );
}

export async function updateSession(formData: FormData) {
  await requireAdminAction();
  const id = String(formData.get("id") ?? "");
  const path = `${SESSIONS}/${encodeURIComponent(id)}`;
  const p = parseSessionForm(formData, path);
  const result = await prisma.$transaction(async (tx) => {
    // Lock the session like the booking flow does, so capacity can't be lowered under a booking in flight.
    const rows = await tx.$queryRaw<
      { status: string }[]
    >`SELECT "status" FROM "WebinarSession" WHERE "id" = ${id} FOR UPDATE`;
    if (!rows[0]) return "missing" as const;
    if (rows[0].status !== "UPCOMING") return "not-upcoming" as const;
    const held = await tx.booking.count({ where: heldSeatsWhere(id, new Date()) });
    if (p.capacity < held) return { tooSmall: held } as const;
    // Price changes only affect FUTURE bookings: existing ones keep their immutable snapshot (DB trigger).
    await tx.webinarSession.update({ where: { id }, data: p });
    return "ok" as const;
  });
  if (result === "missing") back(SESSIONS, "error", "Session not found.");
  if (result === "not-upcoming") back(path, "error", "Only an UPCOMING session can be edited.");
  if (typeof result === "object")
    back(
      path,
      "error",
      `Capacity can't be below the ${result.tooSmall} seats already held or booked.`,
    );
  revalidatePath(SESSIONS);
  back(SESSIONS, "notice", "Session updated. Existing bookings keep the price they were made at.");
}

export async function setSessionStatus(formData: FormData) {
  await requireAdminAction();
  const id = String(formData.get("id") ?? "");
  const to = String(formData.get("to") ?? "");
  if (to !== "CLOSED" && to !== "CANCELLED") back(SESSIONS, "error", "Invalid status.");
  const r = await prisma.webinarSession.updateMany({
    where: { id, status: "UPCOMING" },
    data: { status: to as "CLOSED" | "CANCELLED" },
  });
  revalidatePath(SESSIONS);
  if (!r.count) back(SESSIONS, "error", "Only an UPCOMING session can be closed or cancelled.");
  back(
    SESSIONS,
    "notice",
    to === "CANCELLED"
      ? 'Session cancelled WITHOUT refunds. Existing bookings were not changed and nobody was notified. Use "Cancel and refund everyone" to refund them.'
      : "Session closed to new bookings. Existing bookings were not changed.",
  );
}

export async function cancelSessionAndRefundAll(formData: FormData) {
  await requireAdminAction();
  const id = String(formData.get("id") ?? "");
  if (formData.get("confirm") !== "yes") {
    back(SESSIONS, "error", "Tick the confirmation box to cancel the session and refund everyone.");
  }
  // The bookings are cancelled now (one transaction); the refunds and emails go out after the response, so a
  // large session does not hold the request open. Progress shows on the session page.
  const r = await cancelSessionBookings(id);
  revalidatePath("/admin", "layout");
  if (!r.ok) return back(SESSIONS, "error", r.message);
  const work = r.work;
  after(async () => {
    try {
      await sendSessionRefunds(work);
    } catch (err) {
      console.error("[refund] sending session refunds failed", work.sessionId, err);
    }
  });
  const n = work.bookingIds.length;
  back(
    `${SESSIONS}/${encodeURIComponent(id)}`,
    "notice",
    n
      ? `Session cancelled. ${n} confirmed booking(s) cancelled at 100%. Refunds are being sent; the summary below updates when they are done.`
      : "Session cancelled. There were no confirmed bookings to refund.",
  );
}

// ---------- Support inbox ----------

export async function setSupportRequestStatus(formData: FormData) {
  const admin = await requireAdminAction();
  const id = String(formData.get("id") ?? "");
  const to = String(formData.get("to") ?? "");
  const path = `/admin/support/${encodeURIComponent(id)}`;
  if (to !== "IN_PROGRESS" && to !== "RESOLVED") back(path, "error", "Invalid status.");
  const r = await prisma.supportRequest.updateMany({
    where: { id },
    data:
      to === "RESOLVED"
        ? { status: "RESOLVED", resolvedAt: new Date(), resolvedByUserId: admin.id }
        : { status: "IN_PROGRESS", resolvedAt: null, resolvedByUserId: null },
  });
  revalidatePath("/admin", "layout");
  if (!r.count) back("/admin/support", "error", "Support request not found.");
  back(path, "notice", to === "RESOLVED" ? "Marked as resolved." : "Marked as in progress.");
}
