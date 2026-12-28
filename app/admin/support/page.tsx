import Link from "next/link";
import type { SupportStatus, SupportTopic } from "@prisma/client";
import { requireAdminPage } from "@/lib/admin";
import { fmtDateTime } from "@/lib/admin-format";
import { listSupportRequests } from "@/lib/admin-queries";
import { SUPPORT_STATUS_LABEL, SUPPORT_TOPICS, TOPIC_LABEL } from "@/lib/support";

const STATUSES = Object.keys(SUPPORT_STATUS_LABEL) as SupportStatus[];
type SP = { status?: string; topic?: string; page?: string; error?: string };

const badge = (s: SupportStatus) => (s === "NEW" ? "warn" : s === "RESOLVED" ? "ok" : "");

export default async function AdminSupport({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdminPage("/admin/support");
  const sp = await searchParams;
  const status = STATUSES.find((s) => s === sp.status);
  const topic = SUPPORT_TOPICS.find((t) => t.value === sp.topic)?.value as SupportTopic | undefined;
  const data = await listSupportRequests({ status, topic, page: Number(sp.page) || 1 });
  const qs = (page: number) => {
    const p = new URLSearchParams();
    if (status) p.set("status", status);
    if (topic) p.set("topic", topic);
    p.set("page", String(page));
    return `/admin/support?${p}`;
  };

  return (
    <>
      <h1>Help &amp; Support</h1>
      <p className="adm-sub">
        Messages from the contact form, newest first.{" "}
        {data.total === 1 ? "1 request matches." : `${data.total} requests match.`}
      </p>
      {sp.error && (
        <p className="adm-error" role="alert">
          {sp.error}
        </p>
      )}

      <form className="adm-filters" method="get">
        <label>
          Status
          <select name="status" defaultValue={status ?? ""}>
            <option value="">All</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {SUPPORT_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Topic
          <select name="topic" defaultValue={topic ?? ""}>
            <option value="">All topics</option>
            {SUPPORT_TOPICS.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <button className="adm-btn" type="submit">
          Apply
        </button>
        <Link className="adm-btn secondary" href="/admin/support">
          Reset
        </Link>
      </form>

      {data.rows.length === 0 ? (
        <div className="adm-card adm-empty">No support requests match these filters.</div>
      ) : (
        <div className="adm-table-wrap">
          <table>
            <thead>
              <tr>
                <th>From</th>
                <th>Topic</th>
                <th>Message</th>
                <th>Status</th>
                <th>Received</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id} className={r.status === "NEW" ? "adm-flagged" : undefined}>
                  <td>
                    <Link href={`/admin/support/${r.id}`}>{r.name}</Link>
                    <br />
                    <small>{r.email}</small>
                  </td>
                  <td>{TOPIC_LABEL[r.topic]}</td>
                  <td>{r.message.length > 90 ? `${r.message.slice(0, 89)}…` : r.message}</td>
                  <td>
                    <span className={`adm-badge ${badge(r.status)}`}>
                      {SUPPORT_STATUS_LABEL[r.status]}
                    </span>
                  </td>
                  <td>{fmtDateTime(r.createdAt)}</td>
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
    </>
  );
}
