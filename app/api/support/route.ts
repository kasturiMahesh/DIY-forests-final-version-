// POST /api/support: the public contact form. Validated on the server, rate-limited per IP and per email, with a
// hidden honeypot field against bots. Signed-in senders are linked to their account.
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { sendSupportAcknowledgement, sendSupportNotification } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { allow } from "@/lib/rate-limit";
import { clientIp } from "@/lib/request-ip";
import {
  HONEYPOT_FIELD,
  SUPPORT_LIMIT_PER_HOUR,
  TOPIC_LABEL,
  validateSupport,
} from "@/lib/support";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HOUR = 60 * 60_000;

const fail = (status: number, message: string, errors?: Record<string, string>) =>
  NextResponse.json({ ok: false, message, errors }, { status });
const done = () =>
  NextResponse.json(
    { ok: true, message: "Thanks! We've received your message and will reply by email soon." },
    { status: 201 },
  );

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return fail(415, "Unsupported request.");
  }
  let body: Record<string, unknown>;
  try {
    body = ((await request.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return fail(400, "Invalid request.");
  }
  if (typeof body !== "object" || Array.isArray(body)) return fail(400, "Invalid request.");

  // A bot filled the hidden field: answer exactly like a success, store and send nothing.
  if (typeof body[HONEYPOT_FIELD] === "string" && body[HONEYPOT_FIELD].trim() !== "") return done();

  const v = validateSupport(body);
  if (!v.ok) return fail(400, "Please check the highlighted fields.", v.errors);

  const ip = clientIp(request) ?? "unknown";
  // Both limits are counted on every valid attempt (no short-circuit), so one cannot be used to dodge the other.
  const ipOk = allow(`support:ip:${ip}`, SUPPORT_LIMIT_PER_HOUR, HOUR);
  const emailOk = allow(`support:email:${v.value.email}`, SUPPORT_LIMIT_PER_HOUR, HOUR);
  if (!ipOk || !emailOk) {
    return fail(429, "You've sent several messages in a short time. Please try again in an hour.");
  }

  const session = await auth();
  let created;
  try {
    created = await prisma.supportRequest.create({
      data: { ...v.value, userId: session?.user?.id ?? null },
    });
  } catch (err) {
    console.error("[support] could not save request", err);
    return fail(500, "Something went wrong sending your message. Please try again.");
  }

  // A mail problem must not lose the request: it is already saved and visible in the admin inbox.
  const data = { ...created, topicLabel: TOPIC_LABEL[created.topic] };
  await Promise.all([
    sendSupportAcknowledgement(data).catch((e) => console.error("[support] ack email failed", e)),
    sendSupportNotification(data).catch((e) => console.error("[support] inbox email failed", e)),
  ]);
  return done();
}
