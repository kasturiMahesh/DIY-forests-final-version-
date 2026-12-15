// GET /api/admin/video-leads/export?language=&from=&to=: CSV of the currently filtered leads. Admin only.
import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin";
import { leadWhere } from "@/lib/admin-queries";
import { csvRow } from "@/lib/csv";
import { parseLeadFilters } from "@/lib/lead-filters";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
const MAX_ROWS = 100_000;

export async function GET(request: Request) {
  const admin = await requireAdminApi();
  if (admin instanceof NextResponse) return admin;
  const url = new URL(request.url);
  const filters = parseLeadFilters((k) => url.searchParams.get(k));
  const rows = await prisma.videoLead.findMany({
    where: leadWhere(filters),
    orderBy: { unlockedAt: "desc" },
    take: MAX_ROWS,
  });
  const lines = [csvRow(["email", "language", "unlocked_at_utc", "country", "region"])];
  for (const r of rows)
    lines.push(csvRow([r.email, r.language, r.unlockedAt.toISOString(), r.country, r.region]));
  return new NextResponse("\uFEFF" + lines.join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="video-leads-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
