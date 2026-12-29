// POST /api/account/reset-password: sets a new password with a forgot-password token. The token is never logged.
import { NextResponse } from "next/server";
import { RESET_PER_IP, RESET_WINDOW_MS, resetPasswordWithToken } from "@/lib/password-reset";
import { allow } from "@/lib/rate-limit";
import { clientIp } from "@/lib/request-ip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ ok: false, message: "Unsupported request." }, { status: 415 });
  }
  if (!(await allow(`reset:ip:${clientIp(request) ?? "unknown"}`, RESET_PER_IP, RESET_WINDOW_MS))) {
    return NextResponse.json(
      { ok: false, message: "Too many attempts. Please wait 15 minutes and try again." },
      { status: 429, headers: noStore },
    );
  }
  let body: { token?: unknown; password?: unknown };
  try {
    body = ((await request.json()) ?? {}) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
  }
  try {
    const r = await resetPasswordWithToken(body.token, body.password);
    if (!r.ok) {
      return NextResponse.json(
        { ok: false, code: r.code, message: r.message },
        { status: r.code === "weak_password" ? 400 : 410, headers: noStore },
      );
    }
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch {
    console.error("[reset-password] failed"); // deliberately no error object: it could carry the request body
    return NextResponse.json(
      { ok: false, message: "Something went wrong. Please try again." },
      { status: 500, headers: noStore },
    );
  }
}
