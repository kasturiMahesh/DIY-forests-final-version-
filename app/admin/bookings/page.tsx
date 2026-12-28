import Link from "next/link";
import type { BookingStatus } from "@prisma/client";
import { markEventReviewed } from "@/app/admin/actions";
import { requireAdminPage } from "@/lib/admin";
import { fmtDateTime, fmtMoney, holdExpired, REFUND_LABEL, STATUS_LABEL } from "@/lib/admin-format";
import {
  listBookings,
  listOrphanEvents,
  listReviewedOrphanEvents,
  listSessionOptions,
} from "@/lib/admin-queries";

const STATUSES = Object.keys(STATUS_LABEL) as BookingStatus[];
type SP = {
  status?: string;
  session?: string;
  flagged?: string;
  /** "failed" and/or "stuck" (both boxes ticked = either). */
  refund?: string | string[];
  page?: string;
};

export default async function AdminBookings({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdminPage("/admin/bookings");
  const sp = await searchParams;
  const status = STATUSES.find((s) => s === sp.status);
  const flaggedOnly = sp.flagged === "1";
  const refund = ([] as string[]).concat(sp.refund ?? []);
  const refundFailedOnly = refund.includes("failed");
  const refundStuckOnly = refund.includes("stuck");
  const [data, sessions, orphans, reviewedOrphans] = await Promise.all([
    listBookings({
      status,
      sessionId: sp.session || undefined,
      flaggedOnly,
      refundFailedOnly,
      refundStuckOnly,
      page: Number(sp.page) || 1,
    }),
    listSessionOptions(),
    listOrphanEvents(),
    listReviewedOrphanEvents(),
  ]);
  const qs = (page: number) => {
    const p = new URLSearchParams();
    if (status) p.set("status", status);
    if (sp.session) p.set("session", sp.session);
    if (flaggedOnly) p.set("flagged", "1");
    if (refundFailedOnly) p.append("refund", "failed");
    if (refundStuckOnly) p.append("refund", "stuck");
    p.set("page", String(page));
    return `/admin/bookings?${p}`;
  };

  return (
    <>
      <h1>Webinar bookings</h1>
      <p className="adm-sub">
        {data.total} booking{data.total === 1 ? "" : "s"} match. Flagged items are listed first.
      </p>

      <form className="adm-filters" method="get">
        <label>
          Status
          <select name="status" defaultValue={status ?? ""}>
            <option value="">All</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Session
          <select name="session" defaultValue={sp.session ?? ""}>
            <option value="">All sessions</option>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title.slice(0, 40)} · {fmtDateTime(s.startsAt)}
              </option>
            ))}
          </select>
        </label>
        <label style={{ gridAutoFlow: "column", alignItems: "center" }}>
          <input type="checkbox" name="flagged" value="1" defaultChecked={flaggedOnly} /> Flagged
          only
        </label>
        <label style={{ gridAutoFlow: "column", alignItems: "center" }}>
          <input type="checkbox" name="refund" value="failed" defaultChecked={refundFailedOnly} />{" "}
          Refund failed
        </label>
        <label
          style={{ gridAutoFlow: "column", alignItems: "center" }}
          title="A refund still pending more than an hour after it was made"
        >
          <input type="checkbox" name="refund" value="stuck" defaultChecked={refundStuckOnly} />{" "}
          Refund stuck
        </label>
        <button className="adm-btn" type="submit">
          Apply
        </button>
        <Link className="adm-btn secondary" href="/admin/bookings">
          Reset
        </Link>
      </form>

      {data.rows.length === 0 ? (
        <div className="adm-card adm-empty">No bookings match these filters.</div>
      ) : (
        <div className="adm-table-wrap">
          <table>
            <thead>
              <tr>
                <th>User</th>
                <th>Session</th>
                <th>Status</th>
                <th className="num">Amount</th>
                <th>Phone · location</th>
                <th>Created</th>
                <th>Cancellation</th>
                <th>Flag</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((b) => (
                <tr key={b.id} className={b.flaggedForReview ? "adm-flagged" : undefined}>
                  <td>
                    <Link href={`/admin/bookings/${b.id}`}>{b.user.name || b.user.email}</Link>
                    <br />
                    <small>{b.user.email}</small>
                  </td>
                  <td>
                    {b.webinarSession.title.slice(0, 40)}
                    <br />
                    <small>{fmtDateTime(b.webinarSession.startsAt)}</small>
                  </td>
                  <td>
                    <span
                      className={`adm-badge ${b.status === "CONFIRMED" ? "ok" : b.status === "PENDING_PAYMENT" && !holdExpired(b) ? "warn" : ""}`}
                    >
                      {STATUS_LABEL[b.status]}
                    </span>
                    {holdExpired(b) && <small> (hold expired)</small>}
                  </td>
                  <td className="num">
                    {b.currency} {fmtMoney(b.currency, b.totalAmountMinor)}
                  </td>
                  <td>
                    {b.countryCode} {b.phone}
                    <br />
                    <small>{b.location}</small>
                  </td>
                  <td>{fmtDateTime(b.createdAt)}</td>
                  <td>
                    {b.cancelledAt ? (
                      <>
                        {fmtDateTime(b.cancelledAt)}
                        <br />
                        <small>
                          {b.refundPercent ?? 0}% · {fmtMoney(b.currency, b.refundAmountMinor ?? 0)}
                        </small>{" "}
                        {b.refundStatus && (
                          <span
                            className={`adm-badge ${b.refundStatus === "PROCESSED" ? "ok" : b.refundStatus === "FAILED" ? "bad" : b.refundStatus === "PENDING" ? "warn" : ""}`}
                          >
                            {REFUND_LABEL[b.refundStatus]}
                          </span>
                        )}
                      </>
                    ) : (
                      ""
                    )}
                  </td>
                  <td>
                    {b.flaggedForReview ? (
                      <span className="adm-badge bad" title={b.flagReason ?? ""}>
                        FLAGGED
                      </span>
                    ) : b.reviewedAt ? (
                      <span className="adm-badge">Reviewed</span>
                    ) : (
                      ""
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.pages > 1 && (
        <div className="adm-pager">
          {data.page > 1 && <Link href={qs(data.page - 1)}>← Previous</Link>}
          <span>
            Page {data.page} of {data.pages}
          </span>
          {data.page < data.pages && <Link href={qs(data.page + 1)}>Next →</Link>}
        </div>
      )}

      <h2 id="orphans">Payment events with no matching booking</h2>
      <p className="adm-sub">
        The gateway reported a payment for an order we do not know (for example an unknown order
        id). Nothing was changed. Resolve it in the Razorpay dashboard or the database; marking it
        reviewed only records that you saw it.
      </p>
      {orphans.length === 0 ? (
        <div className="adm-card adm-empty">Nothing to review.</div>
      ) : (
        <div className="adm-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Received</th>
                <th>Event</th>
                <th>Reason</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {orphans.map((e) => (
                <tr key={e.id} className="adm-flagged">
                  <td>{fmtDateTime(e.processedAt)}</td>
                  <td>
                    {e.eventType}
                    <br />
                    <small>{e.razorpayEventId}</small>
                  </td>
                  <td>{e.flagReason}</td>
                  <td>
                    <form action={markEventReviewed}>
                      <input type="hidden" name="id" value={e.id} />
                      <button className="adm-btn secondary" type="submit">
                        Mark as reviewed
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {reviewedOrphans.length > 0 && (
        <p className="adm-sub" style={{ marginTop: 12 }}>
          Recently reviewed:{" "}
          {reviewedOrphans
            .map(
              (e) =>
                `${e.eventType} (${e.reviewedBy?.name || e.reviewedBy?.email || "unknown"}, ${e.reviewedAt ? fmtDateTime(e.reviewedAt) : ""})`,
            )
            .join("; ")}
        </p>
      )}
    </>
  );
}
