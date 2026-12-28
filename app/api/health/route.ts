// GET /api/health: liveness check for the load balancer. 200 { ok: true } whenever the server is up; no database
// call (that is /api/health/deep). No auth, never cached.
import { NextResponse } from "next/server";
import { NO_STORE } from "@/lib/health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
