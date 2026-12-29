// Razorpay webhook endpoint. Authenticates the sender (HMAC over the RAW body), then hands the event to the
// shared processPaymentEvent(). In simulated mode the signature check passes through (see lib/payment-gateway).
//
// Always answers within WEBHOOK_DEADLINE_MS: processPaymentEvent has its own database time limits, and this
// deadline also covers reading the body and anything else that could stall. Past it the answer is 500, so
// Razorpay delivers the event again; processing is idempotent, so a retry of work that did finish is a duplicate.
import { NextResponse } from "next/server";
import { getPaymentGateway, type RazorpayWebhookPayload } from "@/lib/payment-gateway";
import { processPaymentEvent, WEBHOOK_DEADLINE_MS } from "@/lib/payment-processing";
import { StepTimer } from "@/lib/step-timer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

class DeadlineError extends Error {}

export async function POST(request: Request) {
  const steps = new StepTimer();
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DeadlineError()), WEBHOOK_DEADLINE_MS);
  });
  const eventIdHeader = request.headers.get("x-razorpay-event-id")?.trim().slice(0, 200) ?? "none";
  try {
    return await Promise.race([handle(request, steps), deadline]);
  } catch (err) {
    if (err instanceof DeadlineError) {
      console.error(
        `[webhook] ${eventIdHeader}: no answer within ${WEBHOOK_DEADLINE_MS} ms (${steps.summary()}); replying 500 so Razorpay retries`,
      );
    } else {
      console.error(`[webhook] ${eventIdHeader}: processing failed`, err);
    }
    return NextResponse.json({ ok: false, error: "Processing failed." }, { status: 500 });
  } finally {
    clearTimeout(timer);
  }
}

async function handle(request: Request, steps: StepTimer): Promise<Response> {
  let gateway;
  try {
    gateway = getPaymentGateway();
  } catch {
    return NextResponse.json({ ok: false, error: "Payments are misconfigured." }, { status: 503 });
  }

  // Read the body exactly as sent: the signature is computed over these bytes, so never re-serialise.
  const rawBody = await request.text();
  steps.mark("read");
  const signed = gateway.verifyWebhookSignature(
    rawBody,
    request.headers.get("x-razorpay-signature"),
  );
  steps.mark("verify");
  if (!signed) {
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
  steps.mark("parse");

  // 2xx for every handled outcome (processed / duplicate / ignored / flagged) so the gateway stops retrying.
  // An unexpected failure (including a database time limit) throws: POST answers 500 and the gateway redelivers.
  // Per-step times (read, verify, parse, then begin / limits / insert / apply / email inside processPaymentEvent).
  const result = await processPaymentEvent(eventId, payload, undefined, steps);
  console.log(
    `[webhook] ${eventId} ${payload.event}: ${result.result}${"reason" in result ? ` (${result.reason})` : ""} in ${steps.totalMs} ms (${steps.summary()})`,
  );
  return NextResponse.json({ ok: true, ...result });
}
