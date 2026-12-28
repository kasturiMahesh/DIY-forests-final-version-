// GET /api/health/deep: for CloudWatch / uptime monitoring. 200 { ok: true } when the database answers SELECT 1
// within 2 seconds, otherwise 503 { ok: false }. No auth, never cached, nothing about the error in the body.
import { NextResponse } from "next/server";
import { databaseHealthy, NO_STORE } from "@/lib/health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const ok = await databaseHealthy();
  return NextResponse.json({ ok }, { status: ok ? 200 : 503, headers: NO_STORE });
}
