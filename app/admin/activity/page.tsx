import Link from "next/link";
import { requireAdminPage } from "@/lib/admin";
import { ACTION_LABEL, ACTIVITY_LIMIT, listAdminActivity } from "@/lib/admin-audit";
import { fmtDateTime } from "@/lib/admin-format";

/** Read-only: what admins did (lib/admin-audit.ts). Nothing on this page changes anything. */
export default async function AdminActivity() {
  await requireAdminPage("/admin/activity");
  const entries = await listAdminActivity();
  return (
    <>
      <h1>Activity</h1>
      <p className="adm-sub">
        What admins did, newest first (the latest {ACTIVITY_LIMIT}): sign-ins, refunds and refund
        retries, session changes and cancellations, support status changes, and the command-line
        admin scripts. This list can&apos;t be edited.
      </p>
      {entries.length === 0 ? (
        <div className="adm-card adm-empty">No admin activity yet.</div>
      ) : (
        <div className="adm-table-wrap">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Who</th>
                <th>What</th>
                <th>About</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td>{fmtDateTime(e.createdAt)}</td>
                  <td>{e.actorEmail}</td>
                  <td>{ACTION_LABEL[e.action]}</td>
                  <td>
                    {e.bookingId && <Link href={`/admin/bookings/${e.bookingId}`}>Booking</Link>}
                    {e.webinarSessionId && (
                      <Link href={`/admin/webinar-sessions/${e.webinarSessionId}`}>Session</Link>
                    )}
                    {e.supportRequestId && (
                      <Link href={`/admin/support/${e.supportRequestId}`}>Support request</Link>
                    )}
                  </td>
                  <td>
                    <small>{e.detail}</small>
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
