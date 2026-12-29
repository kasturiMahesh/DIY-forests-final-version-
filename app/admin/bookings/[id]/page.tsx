import Link from "next/link";
import { notFound } from "next/navigation";
import { markBookingReviewed, retryBookingRefund } from "@/app/admin/actions";
import { requireAdminPage } from "@/lib/admin";
import { fmtDateTime, fmtMoney, holdExpired, REFUND_LABEL, STATUS_LABEL } from "@/lib/admin-format";
import {
  getBookingDetail,
  getEmailFailuresForBooking,
  getEventsForBooking,
} from "@/lib/admin-queries";

export default async function AdminBookingDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  await requireAdminPage(`/admin/bookings/${id}`);
  const b = await getBookingDetail(id);
  if (!b) notFound();
  const [events, emailFailures] = await Promise.all([
    getEventsForBooking(b.id),
    getEmailFailuresForBooking(b.id),
  ]);

  return (
    <>
      <p className="adm-sub" style={{ marginBottom: 6 }}>
        <Link href="/admin/bookings">← All bookings</Link>
      </p>
      <h1>Booking {b.id}</h1>
      {sp.notice && (
        <p className="adm-notice" role="status">
          {sp.notice}
        </p>
      )}
      {sp.error && (
        <p className="adm-error" role="alert">
          {sp.error}
        </p>
      )}

      {b.flaggedForReview && (
        <div className="adm-flagbox" role="alert">
          <strong>FLAGGED FOR REVIEW</strong>
          <p style={{ margin: "6px 0 10px" }}>{b.flagReason}</p>
          <p style={{ margin: "0 0 10px", fontSize: ".88rem" }}>
            The booking&apos;s status was left unchanged. Resolve the payment discrepancy in the
            Razorpay dashboard or the database; &quot;Mark as reviewed&quot; only records that a
            human has looked at it.
          </p>
          <form action={markBookingReviewed}>
            <input type="hidden" name="id" value={b.id} />
            <input type="hidden" name="returnTo" value={`/admin/bookings/${b.id}`} />
            <button className="adm-btn" type="submit">
              Mark as reviewed
            </button>
          </form>
        </div>
      )}
      {!b.flaggedForReview && b.reviewedAt && (
        <p className="adm-notice">
          Flag reviewed by {b.reviewedBy?.name || b.reviewedBy?.email || "an admin"} on{" "}
          {fmtDateTime(b.reviewedAt)}.{b.flagReason ? ` Original reason: ${b.flagReason}` : ""}
        </p>
      )}

      <div className="adm-two">
        <section className="adm-card">
          <h3>Booking</h3>
          <dl className="adm-dl">
            <dt>Status</dt>
            <dd>
              <span className={`adm-badge ${b.status === "CONFIRMED" ? "ok" : ""}`}>
                {STATUS_LABEL[b.status]}
              </span>
              {holdExpired(b) && " (15-minute hold expired)"}
            </dd>
            <dt>Created</dt>
            <dd>{fmtDateTime(b.createdAt)}</dd>
            <dt>Last updated</dt>
            <dd>{fmtDateTime(b.updatedAt)}</dd>
            <dt>Session</dt>
            <dd>
              {b.webinarSession.title}
              <br />
              {fmtDateTime(b.webinarSession.startsAt)} ({b.webinarSession.status})
            </dd>
          </dl>
        </section>
        <section className="adm-card">
          <h3>Customer</h3>
          <dl className="adm-dl">
            <dt>Name</dt>
            <dd>{b.user.name || "(none)"}</dd>
            <dt>Email</dt>
            <dd>{b.user.email}</dd>
            <dt>Phone</dt>
            <dd>
              {b.countryCode} {b.phone}
            </dd>
            <dt>Location</dt>
            <dd>{b.location}</dd>
          </dl>
        </section>
        <section className="adm-card">
          <h3>Price snapshot (immutable)</h3>
          <dl className="adm-dl">
            <dt>Currency</dt>
            <dd>{b.currency}</dd>
            <dt>Base</dt>
            <dd>{fmtMoney(b.currency, b.baseAmountMinor)}</dd>
            <dt>GST</dt>
            <dd>{fmtMoney(b.currency, b.gstAmountMinor)}</dd>
            <dt>Total</dt>
            <dd>
              <strong>{fmtMoney(b.currency, b.totalAmountMinor)}</strong>
            </dd>
          </dl>
        </section>
        <section className="adm-card">
          <h3>Payment</h3>
          <dl className="adm-dl">
            <dt>Order id</dt>
            <dd>{b.razorpayOrderId ?? "(none yet)"}</dd>
            <dt>Payment id</dt>
            <dd>{b.razorpayPaymentId ?? "(none)"}</dd>
          </dl>
        </section>
        {b.cancelledAt && (
          <section className="adm-card">
            <h3>Cancellation and refund</h3>
            <dl className="adm-dl">
              <dt>Cancelled</dt>
              <dd>{fmtDateTime(b.cancelledAt)}</dd>
              <dt>Reason</dt>
              <dd>{b.cancelReason || "(none given)"}</dd>
              <dt>Refund</dt>
              <dd>
                {b.refundPercent ?? 0}% · {fmtMoney(b.currency, b.refundAmountMinor ?? 0)}
              </dd>
              <dt>Refund status</dt>
              <dd>
                {b.refundStatus ? (
                  <span
                    className={`adm-badge ${b.refundStatus === "PROCESSED" ? "ok" : b.refundStatus === "FAILED" ? "bad" : b.refundStatus === "PENDING" ? "warn" : ""}`}
                  >
                    {REFUND_LABEL[b.refundStatus]}
                  </span>
                ) : (
                  "(none)"
                )}
              </dd>
            </dl>
            {b.refunds.length > 0 && (
              <>
                <h4 style={{ margin: "12px 0 6px" }}>Refund attempts</h4>
                <ol style={{ margin: 0, paddingLeft: 20, fontSize: ".88rem" }}>
                  {b.refunds.map((r) => (
                    <li key={r.id} style={{ marginBottom: 6 }}>
                      {fmtDateTime(r.createdAt)} · {fmtMoney(b.currency, r.amountMinor)} ·{" "}
                      <strong>{REFUND_LABEL[r.status]}</strong>
                      <br />
                      <small>
                        {r.razorpayRefundId ?? "no refund id from the gateway"} (receipt {r.id})
                        {r.failureReason ? ` · ${r.failureReason}` : ""}
                      </small>
                    </li>
                  ))}
                </ol>
              </>
            )}
            {b.status === "CANCELLED" &&
              (b.refundAmountMinor ?? 0) > 0 &&
              (b.refundStatus === "FAILED" || b.refundStatus === "PENDING") && (
                <form action={retryBookingRefund} style={{ marginTop: 12 }}>
                  <input type="hidden" name="id" value={b.id} />
                  <p style={{ margin: "0 0 8px", fontSize: ".88rem" }}>
                    {b.refundStatus === "FAILED"
                      ? "The refund failed. Retrying makes a new refund (only once, even if clicked twice)."
                      : "We first ask Razorpay about the current refund. A new one is made only if Razorpay says it failed or never existed. A pending refund is never retried."}
                  </p>
                  <button className="adm-btn" type="submit">
                    {b.refundStatus === "FAILED" ? "Retry refund" : "Check with Razorpay and retry"}
                  </button>
                </form>
              )}
          </section>
        )}
      </div>

      {emailFailures.length > 0 && (
        <div className="adm-flagbox" role="alert" style={{ marginTop: 18 }}>
          <strong>EMAIL NOT SENT</strong>
          <ul style={{ margin: "6px 0 0", paddingLeft: 20 }}>
            {emailFailures.map((f) => (
              <li key={f.id}>
                {fmtDateTime(f.createdAt)} · {f.kind.replace(/_/g, " ")} to {f.toAddress}:{" "}
                <small>{f.error}</small>
              </li>
            ))}
          </ul>
        </div>
      )}

      <h2>Payment events</h2>
      {events.length === 0 ? (
        <div className="adm-card adm-empty">No payment events recorded for this booking.</div>
      ) : (
        <div className="adm-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Received</th>
                <th>Event</th>
                <th>Flag</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id} className={e.flaggedForReview ? "adm-flagged" : undefined}>
                  <td>{fmtDateTime(e.processedAt)}</td>
                  <td>
                    {e.eventType}
                    <br />
                    <small>{e.razorpayEventId}</small>
                  </td>
                  <td>{e.flagReason ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
