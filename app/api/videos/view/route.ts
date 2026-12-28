// POST /api/videos/view: one watch ping (start / progress / end) as a VideoViewEvent. Public and anonymous:
// the only identifier is a random per-browser id. watchedSeconds is the playing time since the previous ping.
import { NextResponse } from "next/server";
import { getCoarseLocation } from "@/lib/geo";
import { prisma } from "@/lib/prisma";
import { allow } from "@/lib/rate-limit";
import { clientIp } from "@/lib/request-ip";
import { languageOfVideo } from "@/lib/video-catalog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TYPES = { start: "START", progress: "PROGRESS", end: "END" } as const;
const MAX_SECONDS = 600; // matches the DB CHECK; real pings are about 30 s apart
const ANON_RE = /^[A-Za-z0-9_-]{8,64}$/;

const fail = (status: number, message: string) =>
  NextResponse.json({ ok: false, error: message }, { status });

export async function POST(request: Request) {
  const ip = clientIp(request);
  if (!(await allow(`view:${ip ?? "unknown"}`, 240, 60_000)))
    return fail(429, "Too many requests.");
  if (!request.headers.get("content-type")?.includes("application/json"))
    return fail(415, "Unsupported request.");
  let b: { videoId?: unknown; anonSessionId?: unknown; type?: unknown; watchedSeconds?: unknown };
  try {
    b = await request.json();
  } catch {
    return fail(400, "Invalid request.");
  }
  const language = typeof b.videoId === "string" ? languageOfVideo(b.videoId) : null;
  const eventType = typeof b.type === "string" ? TYPES[b.type as keyof typeof TYPES] : undefined;
  const secs = typeof b.watchedSeconds === "number" ? Math.round(b.watchedSeconds) : NaN;
  if (!language || typeof b.videoId !== "string") return fail(400, "Unknown video.");
  if (!eventType) return fail(400, "Invalid event type.");
  if (typeof b.anonSessionId !== "string" || !ANON_RE.test(b.anonSessionId))
    return fail(400, "Invalid session id.");
  if (!Number.isFinite(secs) || secs < 0) return fail(400, "Invalid duration.");

  const geo = await getCoarseLocation(ip);
  await prisma.videoViewEvent.create({
    data: {
      videoId: b.videoId,
      language,
      eventType,
      anonSessionId: b.anonSessionId,
      watchedSeconds: eventType === "START" ? 0 : Math.min(secs, MAX_SECONDS),
      country: geo?.country ?? null,
      region: geo?.region ?? null,
    },
  });
  return new NextResponse(null, { status: 204 });
}
