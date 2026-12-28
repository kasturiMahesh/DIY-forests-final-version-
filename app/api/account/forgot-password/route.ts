// POST /api/account/forgot-password: always answers with the same message (FORGOT_MESSAGE), whether or not the email
// has an account, and pads every response to the same minimum time so the timing does not tell either.
// Rate-limited per IP and per email.
import { NextResponse } from "next/server";
import { safeRedirect } from "@/lib/auth-routes";
import { FORGOT_MESSAGE, requestPasswordReset } from "@/lib/password-reset";
import { allow } from "@/lib/rate-limit";
import { clientIp } from "@/lib/request-ip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WINDOW = 15 * 60_000;
const PER_EMAIL = 3;
const PER_IP = 10;
/** Every answer takes at least this long (plus a little jitter). */
const MIN_RESPONSE_MS = 700;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const pad = async (started: number) => {
  const wait = MIN_RESPONSE_MS + Math.floor(Math.random() * 120) - (Date.now() - started);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
};

export async function POST(request: Request) {
  const started = Date.now();
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ ok: false, message: "Unsupported request." }, { status: 415 });
  }
  let body: { email?: unknown; redirect?: unknown };
  try {
    body = ((await request.json()) ?? {}) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
  }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(email) || email.length > 254) {
    return NextResponse.json(
      { ok: false, errors: { email: "Please enter a valid email address." } },
      { status: 400 },
    );
  }

  const ip = clientIp(request) ?? "unknown";
  const ipOk = allow(`forgot:ip:${ip}`, PER_IP, WINDOW);
  const emailOk = allow(`forgot:email:${email}`, PER_EMAIL, WINDOW);
  if (!ipOk || !emailOk) {
    await pad(started);
    return NextResponse.json(
      { ok: false, message: "Too many requests. Please wait 15 minutes and try again." },
      { status: 429 },
    );
  }

  try {
    await requestPasswordReset(email, {
      ip: clientIp(request),
      redirectTo: safeRedirect(typeof body.redirect === "string" ? body.redirect : null),
    });
  } catch (err) {
    // Same answer as success: an error must not become a way to tell accounts apart.
    console.error("[forgot-password] failed", err instanceof Error ? err.message : err);
  }
  await pad(started);
  return NextResponse.json(
    { ok: true, message: FORGOT_MESSAGE },
    { headers: { "Cache-Control": "no-store" } },
  );
}
