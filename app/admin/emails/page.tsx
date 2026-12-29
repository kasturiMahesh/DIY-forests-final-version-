import Link from "next/link";
import { requireAdminPage } from "@/lib/admin";
import { fmtDateTime } from "@/lib/admin-format";
import { listEmailFailures } from "@/lib/admin-queries";

export default async function AdminEmails() {
  await requireAdminPage("/admin/emails");
  const failures = await listEmailFailures();
  return (
    <>
      <h1>Emails not sent</h1>
      <p className="adm-sub">
        Emails the app could not send (most recent 200). The booking, cancellation, refund or
        password change itself went through; only the email is missing, so the customer may need a
        follow-up.
      </p>
      {failures.length === 0 ? (
        <div className="adm-card adm-empty">No failed emails.</div>
      ) : (
        <div className="adm-table-wrap">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Email</th>
                <th>To</th>
                <th>About</th>
                <th>Error</th>
              </tr>
            </thead>
            <tbody>
              {failures.map((f) => (
                <tr key={f.id}>
                  <td>{fmtDateTime(f.createdAt)}</td>
                  <td>
                    {f.kind.replace(/_/g, " ")}
                    <br />
                    <small>{f.subject}</small>
                  </td>
                  <td>{f.toAddress}</td>
                  <td>
                    {f.bookingId && <Link href={`/admin/bookings/${f.bookingId}`}>Booking</Link>}
                    {f.supportRequestId && (
                      <Link href={`/admin/support/${f.supportRequestId}`}>Support request</Link>
                    )}
                    {!f.bookingId && !f.supportRequestId && (f.userId ? "Account" : "")}
                  </td>
                  <td>
                    <small>{f.error}</small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
