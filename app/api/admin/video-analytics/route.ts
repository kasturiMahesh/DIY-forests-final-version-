// GET /api/admin/video-analytics: polled by the analytics dashboard. Admin only.
import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin";
import { getAnalyticsSnapshot } from "@/lib/admin-analytics";

export const dynamic = "force-dynamic";

export async function GET() {
  const admin = await requireAdminApi();
  if (admin instanceof NextResponse) return admin;
  return NextResponse.json(await getAnalyticsSnapshot(), {
    headers: { "Cache-Control": "no-store" },
  });
}
