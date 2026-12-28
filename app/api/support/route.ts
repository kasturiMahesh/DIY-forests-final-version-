// POST /api/support: the public contact form. The logic (validation, honeypot, rate limits, storing, emails) lives
// in lib/support-service.ts; this handler only parses the request and links a signed-in sender to their account.
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { clientIp } from "@/lib/request-ip";
import { submitSupportRequest } from "@/lib/support-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ ok: false, message: "Unsupported request." }, { status: 415 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
  }
  try {
    const session = await auth();
    const r = await submitSupportRequest(body as Record<string, unknown>, {
      ip: clientIp(request),
      userId: session?.user?.id ?? null,
    });
    return NextResponse.json(r.body, { status: r.status });
  } catch (err) {
    console.error("[support] could not save request", err);
    return NextResponse.json(
      { ok: false, message: "Something went wrong sending your message. Please try again." },
      { status: 500 },
    );
  }
}
