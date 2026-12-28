import Link from "next/link";
import { notFound } from "next/navigation";
import { updateSession } from "@/app/admin/actions";
import { SessionForm } from "@/components/admin/SessionForm";
import { requireAdminPage } from "@/lib/admin";
import { getSessionRefundSummary } from "@/lib/admin-queries";
import { prisma } from "@/lib/prisma";

export default async function AdminEditSession({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { id } = await params;
  await requireAdminPage(`/admin/webinar-sessions/${id}`);
  const sp = await searchParams;
  const session = await prisma.webinarSession.findUnique({ where: { id } });
  if (!session) notFound();
  const refunds = session.status === "CANCELLED" ? await getSessionRefundSummary(id) : null;

  return (
    <>
      <p className="adm-sub" style={{ marginBottom: 6 }}>
        <Link href="/admin/webinar-sessions">← All sessions</Link>
      </p>
      <h1>Edit session</h1>
      {sp.error && (
        <p className="adm-error" role="alert">
          {sp.error}
        </p>
      )}
      {sp.notice && (
        <p className="adm-notice" role="status">
          {sp.notice}
        </p>
      )}
      {refunds && refunds.cancelled > 0 && (
        <section className="adm-card" aria-labelledby="s-refunds" style={{ marginBottom: 16 }}>
          <h3 id="s-refunds">Refunds for this cancelled session</h3>
          <p>
            {refunds.cancelled} booking{refunds.cancelled === 1 ? "" : "s"} cancelled at 100%.
            {refunds.sending > 0
              ? ` Still sending ${refunds.sending}: reload this page to update.`
              : " All refunds have been sent."}
          </p>
          <ul>
            <li>{refunds.processed} refunded</li>
            <li>{refunds.pendingAtGateway} accepted by Razorpay, outcome not in yet</li>
            <li>
              {refunds.failed} failed
              {refunds.failed > 0 && (
                <>
                  {" "}
                  (
                  <Link href={`/admin/bookings?session=${encodeURIComponent(id)}&refund=failed`}>
                    see them
                  </Link>
                  )
                </>
              )}
            </li>
            {refunds.noRefundDue > 0 && <li>{refunds.noRefundDue} with nothing to refund</li>}
          </ul>
        </section>
      )}
      {session.status !== "UPCOMING" ? (
        <p className="adm-warnbox">This session is {session.status} and can no longer be edited.</p>
      ) : (
        <>
          <p className="adm-warnbox">
            Price changes apply to future bookings only. Existing bookings keep the price they were
            made at.
          </p>
          <SessionForm action={updateSession} session={session} submitLabel="Save changes" />
        </>
      )}
    </>
  );
}
