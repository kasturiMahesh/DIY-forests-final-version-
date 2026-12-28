// POST /api/account/forgot-password: always the same message (FORGOT_MESSAGE) whether or not the email has an
// account, padded to the same minimum time, rate-limited per IP and per email. Logic: lib/password-reset.ts.
import { NextResponse } from "next/server";
import { handleForgotPassword } from "@/lib/password-reset";
import { clientIp } from "@/lib/request-ip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ ok: false, message: "Unsupported request." }, { status: 415 });
  }
  let body: { email?: unknown; redirect?: unknown };
  try {
    body = ((await request.json()) ?? {}) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
  }
  const r = await handleForgotPassword(body, { ip: clientIp(request) });
  return NextResponse.json(r.body, {
    status: r.status,
    headers: { "Cache-Control": "no-store" },
  });
}
