// POST /api/bookings/:id/verify-payment: Razorpay Checkout's success handler sends razorpay_payment_id,
// razorpay_order_id and razorpay_signature here (own booking only). The signature is checked, then the payment is
// fetched from Razorpay and only Razorpay's answer can confirm the booking (lib/payment-verification.ts).
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { verifyCheckoutPayment } from "@/lib/payment-verification";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ ok: false, message: "Unsupported request." }, { status: 415 });
  }
  const session = await auth();
  if (!session?.user?.id)
    return NextResponse.json({ ok: false }, { status: 401, headers: noStore });
  const { id } = await params;
  let body: Record<string, unknown>;
  try {
    body = ((await request.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
  }
  try {
    const r = await verifyCheckoutPayment({
      bookingId: id,
      userId: session.user.id,
      razorpay_payment_id: body.razorpay_payment_id,
      razorpay_order_id: body.razorpay_order_id,
      razorpay_signature: body.razorpay_signature,
    });
    return NextResponse.json(r.body, { status: r.status, headers: noStore });
  } catch (err) {
    console.error("[verify-payment] failed", id, err instanceof Error ? err.message : "");
    return NextResponse.json(
      {
        ok: false,
        message: "We couldn't check the payment yet. Your booking will confirm automatically.",
      },
      { status: 500, headers: noStore },
    );
  }
}
