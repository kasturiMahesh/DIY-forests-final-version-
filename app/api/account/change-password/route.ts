// POST /api/account/change-password: a signed-in user changes their password. Passwords are never logged.
import { NextResponse } from "next/server";
import { lookupAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { handleChangePassword } from "@/lib/password-change";
import { clientIp } from "@/lib/request-ip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  // JSON only: a cross-site HTML form cannot send this content type, so it cannot post here with the cookie.
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ ok: false, message: "Unsupported request." }, { status: 415 });
  }
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json(
      { ok: false, message: "Please sign in again." },
      { status: 401, headers: noStore },
    );
  }
  // An admin finishes two-step sign-in first: the password alone must not be enough to change the password.
  if ((await lookupAdmin()).state === "second-step") {
    return NextResponse.json(
      { ok: false, message: "Finish two-step sign-in first." },
      { status: 403, headers: noStore },
    );
  }
  let body: { current?: unknown; password?: unknown; confirm?: unknown };
  try {
    body = ((await request.json()) ?? {}) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
  }
  try {
    const r = await handleChangePassword(body, { userId: session.user.id, ip: clientIp(request) });
    return NextResponse.json(r.body, { status: r.status, headers: noStore });
  } catch {
    console.error("[change-password] failed"); // deliberately no error object: it could carry the request body
    return NextResponse.json(
      { ok: false, message: "Something went wrong. Please try again." },
      { status: 500, headers: noStore },
    );
  }
}
