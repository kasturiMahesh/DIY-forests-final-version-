// All outgoing email goes through sendEmail(). DEV TRANSPORT ONLY: it prints to the console and writes a .eml file
// under tmp/emails/ (gitignored). Switching to real delivery (Amazon SES) is a change to sendEmail() alone: every
// template below only builds { to, subject, text, replyTo? } and calls it.
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { RESET_TOKEN_MINUTES } from "./auth-routes";
import { formatMinor, type Currency } from "./pricing";
import { HALF_REFUND_DAYS, REFUND_BANK_DAYS } from "./refund-policy";

export interface EmailMessage {
  to: string;
  subject: string;
  /** Plain text body. Lines may be joined with \n; they are sent as CRLF. */
  text: string;
  /** Optional Reply-To (e.g. the customer, on a support notification). */
  replyTo?: string;
}

/** Header values must never contain line breaks (header injection via a user-supplied value). */
export const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();

const fromAddress = () => process.env.EMAIL_FROM ?? "DIY Forests <bookings@diyforests.invalid>";

/** THE email transport. Returns the dev .eml path. */
export async function sendEmail(m: EmailMessage): Promise<string> {
  const to = oneLine(m.to);
  const subject = oneLine(m.subject);
  const replyTo = m.replyTo ? oneLine(m.replyTo) : undefined;
  const text = m.text.replace(/\r?\n/g, "\r\n");
  const id = `${Date.now()}-${randomBytes(4).toString("hex")}`;
  const eml = [
    `From: ${oneLine(fromAddress())}`,
    `To: ${to}`,
    ...(replyTo ? [`Reply-To: ${replyTo}`] : []),
    `Subject: ${subject}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${id}@diyforests.invalid>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
    "",
    text,
    "",
  ].join("\r\n");
  // EMAIL_OUTBOX_DIR lets the tests write their mail somewhere they can read and clean up.
  const dir = process.env.EMAIL_OUTBOX_DIR || path.join(process.cwd(), "tmp", "emails");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${id}.eml`);
  await writeFile(file, eml, "utf8");
  console.log(`[email:dev] To: ${to} | ${subject}\n[email:dev] saved ${file}`);
  return file;
}

/** "Saturday, 2 January 2027 at 9:00 am IST" */
export const istDateTime = (d: Date) =>
  `${d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "full", timeStyle: "short" })} IST`;

const greeting = (name: string | null) => `Hi ${oneLine(name ?? "") || "there"},`;
const SIGN_OFF = ["", "The DIY Forests team"];

// ---------- Booking confirmation ----------

export interface BookingEmailData {
  id: string;
  currency: Currency;
  baseAmountMinor: number;
  gstAmountMinor: number;
  totalAmountMinor: number;
  razorpayPaymentId: string | null;
  location: string;
  user: { email: string; name: string | null };
  webinarSession: { title: string; startsAt: Date };
}

/** Sends the confirmation for a CONFIRMED booking. Returns the dev .eml path. */
export function sendBookingConfirmation(b: BookingEmailData): Promise<string> {
  const lines = [
    greeting(b.user.name),
    "",
    "Your seat is confirmed. Thank you for booking with DIY Forests!",
    "",
    `Webinar:   ${oneLine(b.webinarSession.title)}`,
    `When:      ${istDateTime(b.webinarSession.startsAt)}`,
    `Booking:   ${b.id}`,
    "",
    "Payment summary",
    `  Price:   ${formatMinor(b.currency, b.baseAmountMinor)}`,
    ...(b.currency === "INR" ? [`  GST 18%: ${formatMinor(b.currency, b.gstAmountMinor)}`] : []),
    `  Total:   ${formatMinor(b.currency, b.totalAmountMinor)}`,
    ...(b.razorpayPaymentId ? [`  Payment: ${b.razorpayPaymentId}`] : []),
    "",
    "We will email the joining link before the session.",
    ...SIGN_OFF,
  ];
  return sendEmail({
    to: b.user.email,
    subject: "Your DIY Forests webinar booking is confirmed",
    text: lines.join("\n"),
  });
}

// ---------- Cancellation ----------

export interface CancellationEmailData {
  id: string;
  currency: Currency;
  cancelledAt: Date | null;
  refundPercent: number | null;
  refundAmountMinor: number | null;
  user: { email: string; name: string | null };
  webinarSession: { title: string; startsAt: Date };
}

/** Sent after a booking is cancelled. `bySession`: we cancelled the whole webinar (always a full refund). */
export function sendCancellationEmail(
  b: CancellationEmailData,
  opts: { bySession?: boolean } = {},
): Promise<string> {
  const amount = b.refundAmountMinor ?? 0;
  const refundLines =
    amount > 0
      ? [
          `Refund:    ${b.refundPercent ?? 0}% of the amount paid, ${formatMinor(b.currency, amount)}`,
          "",
          `The refund goes back to the payment method you used. Banks usually take ${REFUND_BANK_DAYS} to show it.`,
        ]
      : [`Refund:    none (cancelled less than ${HALF_REFUND_DAYS} days before the webinar)`];
  const lines = [
    greeting(b.user.name),
    "",
    opts.bySession
      ? "We're sorry: we've had to cancel this webinar session, so your booking is cancelled and you get a full refund."
      : "Your webinar booking is cancelled.",
    "",
    `Webinar:   ${oneLine(b.webinarSession.title)}`,
    `Was on:    ${istDateTime(b.webinarSession.startsAt)}`,
    `Cancelled: ${b.cancelledAt ? istDateTime(b.cancelledAt) : "just now"}`,
    `Booking:   ${b.id}`,
    ...refundLines,
    "",
    "You're welcome to book another monthly webinar any time.",
    ...SIGN_OFF,
  ];
  return sendEmail({
    to: b.user.email,
    subject: opts.bySession
      ? "Your DIY Forests webinar was cancelled: full refund"
      : "Your DIY Forests webinar booking is cancelled",
    text: lines.join("\n"),
  });
}

// ---------- Support requests ----------

export interface SupportEmailData {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  topicLabel: string;
  message: string;
  createdAt: Date;
}

/** Where contact-form notifications go. */
export const supportInbox = () => process.env.SUPPORT_INBOX_EMAIL?.trim() || "afforestt@gmail.com";

/** Acknowledgement to the customer who sent the contact form. */
export function sendSupportAcknowledgement(r: SupportEmailData): Promise<string> {
  return sendEmail({
    to: r.email,
    subject: "We've received your message",
    text: [
      greeting(r.name),
      "",
      "Thanks for getting in touch. We've received your message and will reply to this email address soon.",
      "",
      `Topic:     ${r.topicLabel}`,
      `Reference: ${r.id}`,
      "",
      "Your message:",
      r.message,
      ...SIGN_OFF,
    ].join("\n"),
  });
}

/** Notification to the support inbox. Reply-To is the customer, so answering the email reaches them. */
export function sendSupportNotification(r: SupportEmailData): Promise<string> {
  return sendEmail({
    to: supportInbox(),
    replyTo: r.email,
    subject: `New support request: ${r.topicLabel} from ${oneLine(r.name)}`,
    text: [
      "A new message arrived through the contact form.",
      "",
      `From:      ${oneLine(r.name)} <${oneLine(r.email)}>`,
      `Phone:     ${r.phone ?? "(not given)"}`,
      `Topic:     ${r.topicLabel}`,
      `Received:  ${istDateTime(r.createdAt)}`,
      `Reference: ${r.id}`,
      "",
      r.message,
      "",
      "Reply to this email to answer the customer, then update the request in the admin support inbox.",
    ].join("\n"),
  });
}

// ---------- Password reset ----------

/** The reset link. The link holds the raw token, so it is never logged (only the .eml file contains it). */
export function sendPasswordResetEmail(r: {
  to: string;
  name: string | null;
  link: string;
}): Promise<string> {
  return sendEmail({
    to: r.to,
    subject: "Reset your DIY Forests password",
    text: [
      greeting(r.name),
      "",
      "We received a request to reset the password for your DIY Forests account. Use this link to choose a new one:",
      "",
      r.link,
      "",
      `The link expires in ${RESET_TOKEN_MINUTES} minutes and works once.`,
      "",
      "If you didn't ask for this, ignore this email; your password stays the same.",
      ...SIGN_OFF,
    ].join("\n"),
  });
}

/** Sent after a password change, so the owner notices a change they did not make. */
export function sendPasswordChangedEmail(r: {
  to: string;
  name: string | null;
  at: Date;
}): Promise<string> {
  return sendEmail({
    to: r.to,
    subject: "Your DIY Forests password was changed",
    text: [
      greeting(r.name),
      "",
      `The password for your DIY Forests account was changed on ${istDateTime(r.at)}.`,
      "You have been signed out on your other devices.",
      "",
      "If you didn't do this, reset your password straight away from the sign-in page, and contact us.",
      ...SIGN_OFF,
    ].join("\n"),
  });
}
