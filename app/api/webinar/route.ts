// GET /api/webinar: the next bookable webinar session with live seats remaining. Public (no personal data).
import { NextResponse } from "next/server";
import { getNextWebinar } from "@/lib/booking-service";

export const dynamic = "force-dynamic";

export async function GET() {
  const webinar = await getNextWebinar();
  return NextResponse.json({ webinar }, { headers: { "Cache-Control": "no-store" } });
}
