import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SiteShell } from "@/components/SiteShell";
import { auth } from "@/lib/auth";
import { BOOKINGS_PATH, signInUrl } from "@/lib/auth-routes";
import { getBookingsForUser } from "@/lib/bookings";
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

export const metadata: Metadata = {
  title: "My bookings — DIY Forests",
  robots: { index: false },
};

export default async function BookingsPage() {
  const session = await auth();
  if (!session?.user) redirect(signInUrl(BOOKINGS_PATH));

  const bookings = await getBookingsForUser(session.user.id);

  return (
    <SiteShell>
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
                  <span>
                    {STATUS_LABEL[b.status] ?? b.status} ·{" "}
                    {formatMinor(b.currency, b.totalAmountMinor)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
    </SiteShell>
  );
}
