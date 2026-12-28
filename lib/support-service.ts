// Contact-form submission (server only). Kept out of the route handler so it can be tested without a Next server.
import { sendSupportAcknowledgement, sendSupportNotification } from "./email";
import { prisma } from "./prisma";
import { allow } from "./rate-limit";
import { HONEYPOT_FIELD, SUPPORT_LIMIT_PER_HOUR, TOPIC_LABEL, validateSupport } from "./support";

const HOUR = 60 * 60_000;

export interface ServiceResponse {
  status: number;
  body: { ok: boolean; message: string; errors?: Record<string, string> };
}

const SENT: ServiceResponse = {
  status: 201,
  body: { ok: true, message: "Thanks! We've received your message and will reply by email soon." },
};

/**
 * Validates, rate-limits (per IP and per email), stores and emails one contact-form message. A filled honeypot
 * answers exactly like a success and stores nothing.
 */
export async function submitSupportRequest(
  body: Record<string, unknown>,
  ctx: { ip: string | null; userId: string | null },
): Promise<ServiceResponse> {
  if (typeof body[HONEYPOT_FIELD] === "string" && body[HONEYPOT_FIELD].trim() !== "") return SENT;

  const v = validateSupport(body);
  if (!v.ok) {
    return {
      status: 400,
      body: { ok: false, message: "Please check the highlighted fields.", errors: v.errors },
    };
  }

  // Both limits are counted on every valid attempt (no short-circuit), so one cannot be used to dodge the other.
  const ipOk = await allow(`support:ip:${ctx.ip ?? "unknown"}`, SUPPORT_LIMIT_PER_HOUR, HOUR);
  const emailOk = await allow(`support:email:${v.value.email}`, SUPPORT_LIMIT_PER_HOUR, HOUR);
  if (!ipOk || !emailOk) {
    return {
      status: 429,
      body: {
        ok: false,
        message: "You've sent several messages in a short time. Please try again in an hour.",
      },
    };
  }

  const created = await prisma.supportRequest.create({
    data: { ...v.value, userId: ctx.userId },
  });
  // A mail problem must not lose the request: it is already saved and visible in the admin inbox.
  const data = { ...created, topicLabel: TOPIC_LABEL[created.topic] };
  await Promise.all([
    sendSupportAcknowledgement(data).catch((e) => console.error("[support] ack email failed", e)),
    sendSupportNotification(data).catch((e) => console.error("[support] inbox email failed", e)),
  ]);
  return SENT;
}
