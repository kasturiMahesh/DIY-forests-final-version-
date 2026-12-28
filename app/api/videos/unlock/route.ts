// POST /api/videos/unlock: records one email-gate unlock as a VideoLead row (append-only). Public: this is
// lead capture, not an account. Email verification stays format-only by design.
import { NextResponse } from "next/server";
import { getCoarseLocation } from "@/lib/geo";
import { prisma } from "@/lib/prisma";
import { allow } from "@/lib/rate-limit";
import { clientIp } from "@/lib/request-ip";
import { languageOfVideo } from "@/lib/video-catalog";
import { isValidEmail } from "@/lib/video-lead";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (status: number, message: string) =>
  NextResponse.json({ ok: false, error: message }, { status });

export async function POST(request: Request) {
  const ip = clientIp(request);
  if (!(await allow(`unlock:${ip ?? "unknown"}`, 20, 60_000)))
    return fail(429, "Too many requests.");
  if (!request.headers.get("content-type")?.includes("application/json"))
    return fail(415, "Unsupported request.");
  let body: { email?: unknown; videoId?: unknown };
  try {
    body = await request.json();
  } catch {
    return fail(400, "Invalid request.");
  }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (email.length > 254 || !isValidEmail(email))
    return fail(400, "Please enter a valid email address.");
  // The language comes from the catalog entry of the video that was open, never from the client's say-so.
  const language = typeof body.videoId === "string" ? languageOfVideo(body.videoId) : null;
  if (!language) return fail(400, "Unknown video.");

  const geo = await getCoarseLocation(ip); // null when the .mmdb is absent; never blocks the unlock
  const lead = await prisma.videoLead.create({
    data: { email, language, country: geo?.country ?? null, region: geo?.region ?? null },
    select: { id: true },
  });
  return NextResponse.json({ ok: true, id: lead.id }, { status: 201 });
}
