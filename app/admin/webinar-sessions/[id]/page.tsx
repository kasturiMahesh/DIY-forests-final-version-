import Link from "next/link";
import { notFound } from "next/navigation";
import { updateSession } from "@/app/admin/actions";
import { SessionForm } from "@/components/admin/SessionForm";
import { requireAdminPage } from "@/lib/admin";
import { prisma } from "@/lib/prisma";

export default async function AdminEditSession({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  await requireAdminPage(`/admin/webinar-sessions/${id}`);
  const sp = await searchParams;
  const session = await prisma.webinarSession.findUnique({ where: { id } });
  if (!session) notFound();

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
