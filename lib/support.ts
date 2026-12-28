// Contact form: topics, limits and validation. Framework-free so the browser form and POST /api/support use the
// same rules (the server always re-validates).
import type { SupportStatus, SupportTopic } from "@prisma/client";

export const SUPPORT_TOPICS: { value: SupportTopic; label: string }[] = [
  { value: "BOOKING", label: "Webinar booking" },
  { value: "PAYMENT_REFUND", label: "Payment or refund" },
  { value: "VIDEOS", label: "Videos" },
  { value: "ACCOUNT", label: "My account" },
  { value: "OTHER", label: "Something else" },
];
export const TOPIC_LABEL = Object.fromEntries(
  SUPPORT_TOPICS.map((t) => [t.value, t.label]),
) as Record<SupportTopic, string>;

export const SUPPORT_STATUS_LABEL: Record<SupportStatus, string> = {
  NEW: "New",
  IN_PROGRESS: "In progress",
  RESOLVED: "Resolved",
};

export const NAME_MIN = 2;
export const NAME_MAX = 100;
export const MESSAGE_MIN = 10;
export const MESSAGE_MAX = 2000;
/** Contact-form messages allowed per hour, per IP and per email. */
export const SUPPORT_LIMIT_PER_HOUR = 5;
/** The hidden form field real people never fill in (bots do). */
export const HONEYPOT_FIELD = "website";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface SupportInput {
  name: string;
  email: string;
  /** Digits only, or null. */
  phone: string | null;
  topic: SupportTopic;
  message: string;
}
export type SupportField = "name" | "email" | "phone" | "topic" | "message";
export type SupportErrors = Partial<Record<SupportField, string>>;

export function validateSupport(
  raw: Record<string, unknown>,
): { ok: true; value: SupportInput } | { ok: false; errors: SupportErrors } {
  const str = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string) : "");
  const name = str("name").trim();
  const email = str("email").trim().toLowerCase();
  const phoneRaw = str("phone").replace(/[\s()+-]/g, "");
  const topic = SUPPORT_TOPICS.find((t) => t.value === raw.topic)?.value;
  const message = str("message").trim();

  const errors: SupportErrors = {};
  if (name.length < NAME_MIN || name.length > NAME_MAX)
    errors.name = `Please enter your name (${NAME_MIN} to ${NAME_MAX} characters).`;
  if (!EMAIL_RE.test(email) || email.length > 254)
    errors.email = "Please enter a valid email address.";
  if (phoneRaw && !/^\d{6,15}$/.test(phoneRaw))
    errors.phone = "Enter a phone number using digits only, or leave it empty.";
  if (!topic) errors.topic = "Please choose a topic.";
  if (message.length < MESSAGE_MIN || message.length > MESSAGE_MAX)
    errors.message = `Please write ${MESSAGE_MIN} to ${MESSAGE_MAX} characters.`;
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: { name, email, phone: phoneRaw || null, topic: topic!, message },
  };
}
