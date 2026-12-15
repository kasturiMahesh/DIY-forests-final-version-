// DEV ONLY: drives a simulated payment outcome. Reachable only while PAYMENT_GATEWAY_MODE=simulated; in any
// other mode it answers 404 as if it did not exist. It builds a Razorpay-shaped event and passes it through
// the SAME processPaymentEvent() as the real webhook, so there is no separate booking-update logic here.
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { buildSimulatedWebhookPayload, isSimulationEnabled } from "@/lib/payment-gateway";
import { processPaymentEvent } from "@/lib/payment-processing";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const notFound = () => NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });

export async function POST(request: Request) {
  if (!isSimulationEnabled()) return notFound(); // checked first, before anything else
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ ok: false, error: "Please sign in." }, { status: 401 });
  }
  let body: { bookingId?: unknown; outcome?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }
  if (
    typeof body.bookingId !== "string" ||
    (body.outcome !== "success" && body.outcome !== "failed")
  ) {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }

  // A user can only simulate payment for their own simulated order.
  const booking = await prisma.booking.findUnique({ where: { id: body.bookingId } });
  if (!booking || booking.userId !== session.user.id) return notFound();
  if (!booking.razorpayOrderId?.startsWith("sim_")) {
    return NextResponse.json(
      { ok: false, error: "This booking has no simulated order." },
      { status: 409 },
    );
  }

  const { eventId, payload } = buildSimulatedWebhookPayload(body.outcome, {
    orderId: booking.razorpayOrderId,
    amountMinor: booking.totalAmountMinor,
    currency: booking.currency,
  });
  const result = await processPaymentEvent(eventId, payload);
  const after = await prisma.booking.findUniqueOrThrow({
    where: { id: booking.id },
    select: { id: true, status: true },
  });
  return NextResponse.json({ ok: true, result, booking: after });
}
