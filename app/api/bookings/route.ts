// POST /api/bookings: create (or return) the signed-in user's PENDING_PAYMENT booking for a webinar session.
// Also creates the gateway order for the booking (simulated or Razorpay, per PAYMENT_GATEWAY_MODE).
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { createPendingBooking, ensurePaymentOrder } from "@/lib/booking-service";
import { COUNTRY_CODES } from "@/lib/country-codes";
import { GatewayError } from "@/lib/payment-gateway";

type Fields = Partial<Record<"phone" | "countryCode" | "location" | "sessionId", string>>;

const error = (status: number, code: string, message: string, fields?: Fields) =>
  NextResponse.json({ ok: false, error: { code, message, fields } }, { status });

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return error(401, "unauthenticated", "Please sign in to book.");

  if (!request.headers.get("content-type")?.includes("application/json")) {
    return error(415, "bad_request", "Unsupported request.");
  }
  let body: Record<string, unknown>;
  try {
    body = ((await request.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return error(400, "bad_request", "Invalid request.");
  }

  const fields: Fields = {};
  // Phone: the national number only (the country code is a separate field). Stored as digits.
  const phone = typeof body.phone === "string" ? body.phone.replace(/[\s()-]/g, "") : "";
  if (!/^\d{6,15}$/.test(phone))
    fields.phone = "Enter a valid phone number (digits only, without the country code).";
  // Country code: the dial code of a country we list (e.g. "+91").
  const countryCode = typeof body.countryCode === "string" ? body.countryCode.trim() : "";
  if (!COUNTRY_CODES.some((c) => c.dial === countryCode))
    fields.countryCode = "Choose a valid country code.";
  const location = typeof body.location === "string" ? body.location.trim() : "";
  if (location.length < 2 || location.length > 100)
    fields.location = "Enter your location (2 to 100 characters).";
  const sessionId =
    typeof body.sessionId === "string" && body.sessionId ? body.sessionId : undefined;
  if (sessionId && sessionId.length > 64) fields.sessionId = "Invalid session.";
  if (Object.keys(fields).length)
    return error(400, "validation_error", "Please check the highlighted fields.", fields);

  const result = await createPendingBooking(session.user.id, {
    sessionId,
    phone,
    countryCode,
    location,
  });
  if (!result.ok) {
    const status =
      result.code === "session_not_found" ? 404 : result.code === "user_not_found" ? 401 : 409;
    return error(status, result.code, result.message);
  }
  // Create (or reuse) the payment order for the booking. The booking itself is already safely held.
  let payment = null;
  try {
    payment = await ensurePaymentOrder(result.booking.id);
  } catch (err) {
    console.error("[bookings] payment order creation failed", err);
    if (err instanceof GatewayError) {
      // A clear, specific code for the client; the gateway's own wording is only exposed outside production.
      const e = error(err.code === "network" ? 504 : 502, `gateway_${err.code}`, err.message);
      if (process.env.NODE_ENV === "production" || !err.detail) return e;
      return NextResponse.json(
        {
          ok: false,
          error: { code: `gateway_${err.code}`, message: err.message, detail: err.detail },
        },
        { status: err.code === "network" ? 504 : 502 },
      );
    }
    return error(
      503,
      "payment_unavailable",
      "Payments are temporarily unavailable. Please try again shortly.",
    );
  }
  return NextResponse.json(
    { ok: true, existing: result.existing, booking: result.booking, payment },
    { status: result.existing ? 200 : 201 },
  );
}
