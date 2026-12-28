import Link from "next/link";
import { cancelSessionAndRefundAll, createSession, setSessionStatus } from "@/app/admin/actions";
import { SessionForm } from "@/components/admin/SessionForm";
import { requireAdminPage } from "@/lib/admin";
import { fmtDateTime, fmtMoney } from "@/lib/admin-format";
import { listSessionsWithSeats } from "@/lib/admin-queries";

type SP = { notice?: string; error?: string };

export default async function AdminSessions({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdminPage("/admin/webinar-sessions");
  const sp = await searchParams;
  const sessions = await listSessionsWithSeats();

  return (
    <>
      <h1>Manage webinar sessions</h1>
      <p className="adm-sub">
        The website shows the earliest UPCOMING session. Price changes only affect future bookings;
        existing bookings keep the price they were made at.
      </p>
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

      <div className="adm-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Session</th>
              <th>Starts</th>
              <th>Status</th>
              <th className="num">Seats left</th>
              <th className="num">India price</th>
              <th className="num">Intl price</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {sessions.length === 0 && (
              <tr>
                <td colSpan={7} className="adm-empty">
                  No sessions yet. Create one below.
                </td>
              </tr>
            )}
            {sessions.map((s) => (
              <tr key={s.id}>
                <td>
                  {s.title}
                  <br />
                  <small>{s.confirmed} confirmed</small>
                </td>
                <td>{fmtDateTime(s.startsAt)}</td>
                <td>
                  <span
                    className={`adm-badge ${s.status === "UPCOMING" ? "ok" : s.status === "CANCELLED" ? "bad" : ""}`}
                  >
                    {s.status}
                  </span>
                </td>
                <td className="num">
                  {s.seatsLeft} / {s.capacity}
                </td>
                <td className="num">{fmtMoney("INR", s.pricePaise)} + GST</td>
                <td className="num">{fmtMoney("USD", s.priceUsdCents)}</td>
                <td>
                  {s.status === "UPCOMING" ? (
                    <>
                      <Link href={`/admin/webinar-sessions/${s.id}`}>Edit</Link>{" "}
                      <details className="adm-confirm">
                        <summary>
                          <span className="adm-badge">Close</span>
                        </summary>
                        <p>Stops new bookings. Existing bookings are not changed.</p>
                        <form action={setSessionStatus}>
                          <input type="hidden" name="id" value={s.id} />
                          <input type="hidden" name="to" value="CLOSED" />
                          <button className="adm-btn secondary" type="submit">
                            Confirm close
                          </button>
                        </form>
                      </details>{" "}
                      <details className="adm-confirm">
                        <summary>
                          <span className="adm-badge bad">Cancel without refunds</span>
                        </summary>
                        <p className="adm-warnbox">
                          This does <strong>not</strong> refund anyone, change existing bookings, or
                          notify customers.
                          {s.confirmed + s.held > 0
                            ? ` This session has ${s.held} booked/held seat(s) that you must handle manually.`
                            : ""}
                        </p>
                        <form action={setSessionStatus}>
                          <input type="hidden" name="id" value={s.id} />
                          <input type="hidden" name="to" value="CANCELLED" />
                          <button className="adm-btn danger" type="submit">
                            Confirm cancel
                          </button>
                        </form>
                      </details>
                    </>
                  ) : null}
                  {s.confirmed > 0 ? (
                    <>
                      {" "}
                      <details className="adm-confirm">
                        <summary>
                          <span className="adm-badge bad">Cancel and refund everyone</span>
                        </summary>
                        <p className="adm-warnbox">
                          Cancels this session and all <strong>{s.confirmed}</strong> confirmed
                          booking(s). Every customer gets a <strong>100% refund</strong>, whatever
                          the date, and an email. This can&apos;t be undone.
                        </p>
                        <form action={cancelSessionAndRefundAll}>
                          <input type="hidden" name="id" value={s.id} />
                          <label style={{ display: "block", margin: "0 0 8px" }}>
                            <input type="checkbox" name="confirm" value="yes" required /> Yes,
                            cancel and refund {s.confirmed} booking(s)
                          </label>
                          <button className="adm-btn danger" type="submit">
                            Cancel and refund everyone
                          </button>
                        </form>
                      </details>
                    </>
                  ) : s.status === "CANCELLED" ? (
                    <Link href={`/admin/webinar-sessions/${s.id}`}>Refund summary</Link>
                  ) : s.status !== "UPCOMING" ? (
                    <small>No actions (not upcoming)</small>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Create a session</h2>
      <SessionForm action={createSession} submitLabel="Create session" />
    </>
  );
}
