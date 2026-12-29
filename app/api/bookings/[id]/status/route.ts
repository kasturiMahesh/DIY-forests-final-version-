// GET /api/bookings/:id/status: lets the checkout poll for the outcome of a payment. The browser can never change
// the status. While the booking is unpaid, this also asks Razorpay directly (at most once every 15 s per booking)
// in case the webhook is late or lost; only Razorpay's own answer can confirm it (lib/payment-verification.ts).
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { checkPaymentOnPoll } from "@/lib/payment-verification";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const read = (id: string) =>
  prisma.booking.findUnique({
    where: { id },
    select: { status: true, userId: true, flaggedForReview: true },
  });

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ ok: false }, { status: 401 });
  const { id } = await params;
  let b = await read(id);
  // Someone else's booking looks exactly like a missing one.
  if (!b || b.userId !== session.user.id) return NextResponse.json({ ok: false }, { status: 404 });
  if (b.status === "PENDING_PAYMENT" || b.status === "FAILED") {
    await checkPaymentOnPoll(id); // never throws; throttled per booking
    b = (await read(id)) ?? b;
  }
  return NextResponse.json(
    { ok: true, status: b.status, underReview: b.flaggedForReview },
    { headers: { "Cache-Control": "no-store" } },
  );
}
