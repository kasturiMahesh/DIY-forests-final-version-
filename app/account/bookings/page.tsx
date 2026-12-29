import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CancelBooking } from "@/components/account/CancelBooking";
import { SiteShell } from "@/components/SiteShell";
import { auth } from "@/lib/auth";
import { BOOKINGS_PATH, signInUrl } from "@/lib/auth-routes";
import { getBookingsForUser, type BookingSummary } from "@/lib/bookings";
import { formatMinor } from "@/lib/pricing";

const STATUS_LABEL: Record<string, string> = {
  PENDING_PAYMENT: "Awaiting payment",
  CONFIRMED: "Confirmed",
  FAILED: "Payment failed",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired (unpaid)",
};

const when = (d: Date) =>
  d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) +
  " IST";

/** "Cancelled · Refund ₹87.91 pending" and friends, for a cancelled booking. */
function cancelLine(b: BookingSummary): string {
  const amount = b.refundAmountMinor ?? 0;
  if (!amount || b.refundStatus === "NOT_APPLICABLE") return "Cancelled · No refund";
  const money = formatMinor(b.currency, amount);
  if (b.refundStatus === "PROCESSED") return `Cancelled · Refund ${money} processed`;
  if (b.refundStatus === "FAILED") return `Cancelled · Refund ${money} failed, we'll contact you`;
  return `Cancelled · Refund ${money} pending`;
}

export const metadata: Metadata = {
  title: "My bookings — DIY Forests",
  robots: { index: false },
};

export default async function BookingsPage() {
  const session = await auth();
  if (!session?.user) redirect(signInUrl(BOOKINGS_PATH));

  const bookings = await getBookingsForUser(session.user.id);
  const now = Date.now();

  return (
    <SiteShell session={session}>
      <main id="top" className="auth auth-wide">
        <div className="wrap">
          <span className="section-tag">Account</span>
          <h1>My bookings</h1>
          <p className="auth-lede">
            Signed in as <strong>{session.user.name || session.user.email}</strong>.
          </p>

          {bookings.length === 0 ? (
            <div className="auth-card auth-empty">
              <h2>You haven&apos;t booked a webinar yet</h2>
              <p>When you reserve a seat at the monthly webinar, it will show up here.</p>
              <Link className="btn btn-primary" href="/#webinar">
                See the monthly webinar
              </Link>
            </div>
          ) : (
            <ul className="auth-bookings">
              {bookings.map((b) => (
                <li className="auth-card" key={b.id}>
                  <strong>{b.title}</strong>
                  <span>{when(b.startsAt)}</span>
                  {b.status === "CANCELLED" && b.cancelledAt ? (
                    <>
                      <span>
                        {cancelLine(b)} · Paid {formatMinor(b.currency, b.totalAmountMinor)}
                      </span>
                      <small className="bk-meta">Cancelled {when(b.cancelledAt)}</small>
                    </>
                  ) : (
                    <span>
                      {STATUS_LABEL[b.status] ?? b.status} ·{" "}
                      {formatMinor(b.currency, b.totalAmountMinor)}
                    </span>
                  )}
                  {b.status === "CONFIRMED" && b.startsAt.getTime() > now && (
                    <div className="bk-row-actions">
                      <CancelBooking
                        bookingId={b.id}
                        title={b.title}
                        startsAt={b.startsAt.toISOString()}
                        currency={b.currency}
                        totalAmountMinor={b.totalAmountMinor}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
    </SiteShell>
  );
}
