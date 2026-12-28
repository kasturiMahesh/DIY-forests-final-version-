import Link from "next/link";
import { notFound } from "next/navigation";
import { setSupportRequestStatus } from "@/app/admin/actions";
import { requireAdminPage } from "@/lib/admin";
import { fmtDateTime } from "@/lib/admin-format";
import { getSupportRequest } from "@/lib/admin-queries";
import { SUPPORT_STATUS_LABEL, TOPIC_LABEL } from "@/lib/support";

export default async function AdminSupportDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { id } = await params;
  await requireAdminPage(`/admin/support/${id}`);
  const sp = await searchParams;
  const r = await getSupportRequest(id);
  if (!r) notFound();
  const replySubject = `Re: your DIY Forests message (${TOPIC_LABEL[r.topic]})`;

  return (
    <>
      <p className="adm-sub" style={{ marginBottom: 6 }}>
        <Link href="/admin/support">← All support requests</Link>
      </p>
      <h1>
        {TOPIC_LABEL[r.topic]} from {r.name}
      </h1>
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

      <div className="adm-two">
        <section className="adm-card">
          <h3>Message</h3>
          <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{r.message}</p>
        </section>
        <section className="adm-card">
          <h3>Details</h3>
          <dl className="adm-dl">
            <dt>Status</dt>
            <dd>
              <span
                className={`adm-badge ${r.status === "NEW" ? "warn" : r.status === "RESOLVED" ? "ok" : ""}`}
              >
                {SUPPORT_STATUS_LABEL[r.status]}
              </span>
              {r.status === "RESOLVED" && r.resolvedAt && (
                <>
                  {" "}
                  by {r.resolvedBy?.name || r.resolvedBy?.email || "an admin"} on{" "}
                  {fmtDateTime(r.resolvedAt)}
                </>
              )}
            </dd>
            <dt>Name</dt>
            <dd>{r.name}</dd>
            <dt>Email</dt>
            <dd>
              <a href={`mailto:${r.email}?subject=${encodeURIComponent(replySubject)}`}>
                {r.email}
              </a>
            </dd>
            <dt>Phone</dt>
            <dd>{r.phone ?? "(not given)"}</dd>
            <dt>Account</dt>
            <dd>{r.user ? `Signed in as ${r.user.email}` : "Not signed in"}</dd>
            <dt>Received</dt>
            <dd>{fmtDateTime(r.createdAt)}</dd>
            <dt>Reference</dt>
            <dd>{r.id}</dd>
          </dl>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
            {r.status !== "IN_PROGRESS" && (
              <form action={setSupportRequestStatus}>
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="to" value="IN_PROGRESS" />
                <button className="adm-btn secondary" type="submit">
                  {r.status === "RESOLVED" ? "Reopen (in progress)" : "Mark in progress"}
                </button>
              </form>
            )}
            {r.status !== "RESOLVED" && (
              <form action={setSupportRequestStatus}>
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="to" value="RESOLVED" />
                <button className="adm-btn" type="submit">
                  Mark resolved
                </button>
              </form>
            )}
          </div>
        </section>
      </div>
    </>
  );
}
