// POST /api/account/two-factor { code }: an admin's second sign-in step. Setup (first time: the code confirms the
// new authenticator, and the answer carries the 10 recovery codes, once) or a normal sign-in (authenticator code or
// recovery code). Which one is decided on the server from the account's state, never by the browser.
// Codes are never logged. While ADMIN_TWO_STEP is off (lib/admin-two-step.ts) this route does not exist: 404.
import { NextResponse } from "next/server";
import { lookupAdmin } from "@/lib/admin";
import { confirmSetup, verifySecondStep } from "@/lib/admin-two-factor";
import { adminTwoStepEnabled } from "@/lib/admin-two-step";
import { auth } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };
const reply = (body: Record<string, unknown>, status = 200) =>
  NextResponse.json(body, { status, headers: noStore });

export async function POST(request: Request) {
  if (!adminTwoStepEnabled()) return reply({ ok: false, message: "Not found." }, 404);
  // JSON only: a cross-site HTML form cannot send this content type, so it cannot post here with the cookie.
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return reply({ ok: false, message: "Unsupported request." }, 415);
  }
  let code = "";
  try {
    const body = (await request.json()) as { code?: unknown };
    code = typeof body?.code === "string" ? body.code.slice(0, 64) : "";
  } catch {
    return reply({ ok: false, message: "Invalid request." }, 400);
  }
  if (!code.trim()) return reply({ ok: false, message: "Enter the code." }, 400);

  try {
    const who = await lookupAdmin();
    if (who.state === "anonymous")
      return reply({ ok: false, message: "Please sign in again." }, 401);
    if (who.state === "not-admin") return reply({ ok: false, message: "Not authorized." }, 403);
    if (who.state === "admin") return reply({ ok: true, already: true });
    const signInId = (await auth())?.adminSignInId;
    if (who.step === "invalid" || !signInId) {
      return reply({ ok: false, message: "This sign-in has expired. Sign in again." }, 401);
    }
    const r =
      who.step === "setup"
        ? await confirmSetup(who.admin.id, signInId, code)
        : await verifySecondStep(who.admin.id, signInId, code);
    if (!r.ok) return reply({ ok: false, message: r.error }, r.status);
    return reply({
      ok: true,
      method: r.method,
      recoveryCodes: r.recoveryCodes,
      recoveryCodesLeft: r.recoveryCodesLeft,
    });
  } catch {
    console.error("[2fa] the second step failed"); // deliberately no error object: it could carry the code
    return reply({ ok: false, message: "Something went wrong. Please try again." }, 500);
  }
}
