// Razorpay webhook endpoint. Authenticates the sender (HMAC over the RAW body), then hands the event to the
// shared processPaymentEvent(). In simulated mode the signature check passes through (see lib/payment-gateway).
import { NextResponse } from "next/server";
import { getPaymentGateway, type RazorpayWebhookPayload } from "@/lib/payment-gateway";
import { processPaymentEvent } from "@/lib/payment-processing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let gateway;
  try {
    gateway = getPaymentGateway();
  } catch {
    return NextResponse.json({ ok: false, error: "Payments are misconfigured." }, { status: 503 });
  }

  // Read the body exactly as sent: the signature is computed over these bytes, so never re-serialise.
  const rawBody = await request.text();
  if (!gateway.verifyWebhookSignature(rawBody, request.headers.get("x-razorpay-signature"))) {
    return NextResponse.json({ ok: false, error: "Invalid signature." }, { status: 400 });
  }

  const eventId = request.headers.get("x-razorpay-event-id")?.trim();
  if (!eventId || eventId.length > 200) {
    return NextResponse.json({ ok: false, error: "Missing event id." }, { status: 400 });
  }
  let payload: RazorpayWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as RazorpayWebhookPayload;
    if (!payload || typeof payload !== "object" || typeof payload.event !== "string")
      throw new Error();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid payload." }, { status: 400 });
  }

  // 2xx for every handled outcome (processed / duplicate / ignored / flagged) so the gateway stops retrying.
  // Only an unexpected failure is a 500, which makes the gateway redeliver (safe: processing is idempotent).
  try {
    const result = await processPaymentEvent(eventId, payload);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[webhook] processing failed", err);
    return NextResponse.json({ ok: false, error: "Processing failed." }, { status: 500 });
  }
}
