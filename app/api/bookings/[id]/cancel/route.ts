// POST /api/bookings/:id/cancel: the signed-in customer cancels their OWN confirmed booking. Someone else's
// booking answers 404, exactly like a missing one. The refund percent and amount are decided on the server
// (lib/cancellation.ts + lib/refund-policy.ts); nothing about the refund is read from the request.
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { cancelBookingByCustomer, MAX_CANCEL_REASON } from "@/lib/cancellation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (status: number, code: string, message: string) =>
  NextResponse.json({ ok: false, error: { code, message } }, { status });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return fail(401, "unauthenticated", "Please sign in.");
  const { id } = await params;
  if (!id || id.length > 64) return fail(404, "not_found", "Booking not found.");

  let reason: string | null = null;
  const text = await request.text();
  if (text) {
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return fail(400, "bad_request", "Invalid request.");
    }
    const raw = (body as { reason?: unknown } | null)?.reason;
    if (raw !== undefined && raw !== null && typeof raw !== "string") {
      return fail(400, "bad_request", "Invalid request.");
    }
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (trimmed.length > MAX_CANCEL_REASON) {
      return fail(
        400,
        "validation_error",
        `Please keep the reason under ${MAX_CANCEL_REASON} characters.`,
      );
    }
    reason = trimmed || null;
  }

  try {
    const result = await cancelBookingByCustomer(session.user.id, id, reason);
    if (!result.ok) {
      return fail(result.code === "not_found" ? 404 : 409, result.code, result.message);
    }
    return NextResponse.json(
      { ok: true, alreadyCancelled: result.alreadyCancelled, booking: result.booking },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[cancel] failed", err);
    return fail(500, "server_error", "Something went wrong. Please try again.");
  }
}
