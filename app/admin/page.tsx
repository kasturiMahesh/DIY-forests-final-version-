import Link from "next/link";
import { requireAdminPage } from "@/lib/admin";
import { fmtDateTime, fmtMoney, fmtSeconds, videoLabel } from "@/lib/admin-format";
import { getOverview } from "@/lib/admin-queries";
import { getNextWebinar } from "@/lib/booking-service";
import { getVideoStats } from "@/lib/video-stats";

export default async function AdminOverview() {
  await requireAdminPage("/admin");
  const [o, next, top] = await Promise.all([
    getOverview(),
    getNextWebinar(),
    getVideoStats({ limit: 1 }),
  ]);
  const flaggedTotal = o.flaggedBookings + o.orphanEvents;
  const topVideo = top[0];

  return (
    <>
      <h1>Overview</h1>
      <p className="adm-sub">Everything at a glance. Revenue is kept separate per currency.</p>

      <div className="adm-grid">
        <section className="adm-card" aria-labelledby="c-confirmed">
          <h3 id="c-confirmed">Confirmed bookings</h3>
          <div className="adm-big">{o.confirmedCount}</div>
          <p>
            Revenue: <strong>{fmtMoney("INR", o.revenue.INR)}</strong> ({o.confirmedByCurrency.INR}{" "}
            INR)
            <br />
            and <strong>{fmtMoney("USD", o.revenue.USD)}</strong> ({o.confirmedByCurrency.USD} USD)
          </p>
          <p>
            <Link href="/admin/bookings?status=CONFIRMED">View confirmed bookings</Link>
          </p>
        </section>

        <section className="adm-card" aria-labelledby="c-pending">
          <h3 id="c-pending">Pending bookings</h3>
          <div className="adm-big">{o.pending}</div>
          <p>
            Unpaid and still holding a seat (15-minute hold). {o.expiredUnpaid} more expired unpaid.
          </p>
          <p>
            <Link href="/admin/bookings?status=PENDING_PAYMENT">View pending bookings</Link>
          </p>
        </section>

        <section className="adm-card" aria-labelledby="c-leads">
          <h3 id="c-leads">Video leads</h3>
          <div className="adm-big">{o.leads}</div>
          <p>{o.uniqueLeadEmails} unique email addresses.</p>
          <p>
            <Link href="/admin/video-leads">View video leads</Link>
          </p>
        </section>

        <section className="adm-card" aria-labelledby="c-top">
          <h3 id="c-top">Most-watched video</h3>
          {topVideo ? (
            <>
              <div style={{ fontWeight: 700, fontSize: "1.05rem" }}>
                {videoLabel(topVideo.videoId, topVideo.title, topVideo.language)}
              </div>
              <p>
                {topVideo.views} views · {topVideo.uniqueViewers} viewers ·{" "}
                {fmtSeconds(topVideo.watchedSeconds)} watched
              </p>
            </>
          ) : (
            <p>No views recorded yet.</p>
          )}
          <p>
            <Link href="/admin/video-analytics">Open analytics</Link>
          </p>
        </section>

        <section className="adm-card" aria-labelledby="c-next">
          <h3 id="c-next">Next webinar</h3>
          {next ? (
            <>
              <div className="adm-big">
                {next.seatsLeft}
                <span style={{ fontSize: "1rem", fontWeight: 500 }}>
                  {" "}
                  of {next.capacity} seats left
                </span>
              </div>
              <p>
                {next.title}
                <br />
                {fmtDateTime(next.startsAt)}
              </p>
            </>
          ) : (
            <p>No upcoming session is scheduled.</p>
          )}
          <p>
            <Link href="/admin/webinar-sessions">Manage sessions</Link>
          </p>
        </section>

        <section className={`adm-card${flaggedTotal ? " is-alert" : ""}`} aria-labelledby="c-flag">
          <h3 id="c-flag">Flagged for review</h3>
          <div className="adm-big">{flaggedTotal}</div>
          <p>
            <Link href="/admin/bookings?flagged=1">
              {o.flaggedBookings} flagged booking{o.flaggedBookings === 1 ? "" : "s"}
            </Link>
            <br />
            <Link href="/admin/bookings#orphans">
              {o.orphanEvents} payment event{o.orphanEvents === 1 ? "" : "s"} with no booking
            </Link>
          </p>
        </section>

        <section
          className={`adm-card${o.refundFailed + o.refundStuck ? " is-alert" : ""}`}
          aria-labelledby="c-refunds"
        >
          <h3 id="c-refunds">Refunds needing attention</h3>
          <div className="adm-big">{o.refundFailed + o.refundStuck}</div>
          <p>
            <Link href="/admin/bookings?refund=failed">
              {o.refundFailed} refund{o.refundFailed === 1 ? "" : "s"} failed
            </Link>
            <br />
            <Link href="/admin/bookings?refund=stuck">
              {o.refundStuck} refund{o.refundStuck === 1 ? "" : "s"} stuck (pending over 1 hour)
            </Link>
          </p>
        </section>

        <section
          className={`adm-card${o.emailFailures ? " is-alert" : ""}`}
          aria-labelledby="c-email"
        >
          <h3 id="c-email">Emails not sent</h3>
          <div className="adm-big">{o.emailFailures}</div>
          <p>In the last 7 days. The customer may need a follow-up by hand.</p>
          <p>
            <Link href="/admin/emails">View failed emails</Link>
          </p>
        </section>
      </div>
    </>
  );
}
