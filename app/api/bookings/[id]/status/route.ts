// GET /api/bookings/:id/status: lets the checkout poll for the outcome of a payment. Read-only: the status
// only ever changes through the webhook (lib/payment-processing.ts), never because the browser says so.
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ ok: false }, { status: 401 });
  const { id } = await params;
  const b = await prisma.booking.findUnique({
    where: { id },
    select: { status: true, userId: true, flaggedForReview: true },
  });
  // Someone else's booking looks exactly like a missing one.
  if (!b || b.userId !== session.user.id) return NextResponse.json({ ok: false }, { status: 404 });
  return NextResponse.json(
    { ok: true, status: b.status, underReview: b.flaggedForReview },
    { headers: { "Cache-Control": "no-store" } },
  );
}
