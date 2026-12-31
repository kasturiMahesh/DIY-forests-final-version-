// All outgoing email goes through sendEmail(). Every template below only builds { to, subject, text, replyTo? }
// plus what the mail is about (kind + booking / request ids) and calls it.
//
// Transport (EMAIL_TRANSPORT):
//   file (default outside production): writes a .eml file under tmp/emails/ (or EMAIL_OUTBOX_DIR) and logs To
//        and subject. Nothing leaves the machine.
//   ses  (required in production):      Amazon SES v2 SendEmail with simple content. Region AWS_REGION (default
//        ap-south-1), sender EMAIL_FROM. Credentials come from the default AWS chain (the ECS task role); there
//        are no access keys in code or env.
//
// sendEmail() NEVER throws: a mail problem must not break a booking, cancellation, refund or password reset.
// A failed send is logged (kind + ids, never the body) and stored in EmailFailure so an admin can see it.
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { SendEmailCommand, SESv2Client } from "@aws-sdk/client-sesv2";
import { RESET_TOKEN_MINUTES } from "./auth-routes";
import { formatMinor, type Currency } from "./pricing";
import { prisma } from "./prisma";
import { HALF_REFUND_DAYS, REFUND_BANK_DAYS } from "./refund-policy";

export type EmailKind =
  | "booking_confirmation"
  | "cancellation"
  | "support_acknowledgement"
  | "support_notification"
  | "password_reset"
  | "password_changed";

/** What an email is about, for logs and for the admin's list of failed emails. */
export interface EmailRef {
  bookingId?: string;
  supportRequestId?: string;
  userId?: string;
}

export interface EmailMessage {
  to: string;
  subject: string;
  /** Plain text body. Lines may be joined with \n; they are sent as CRLF. */
  text: string;
  /** Optional Reply-To (e.g. the customer, on a support notification). */
  replyTo?: string;
  kind: EmailKind;
  ref?: EmailRef;
}

/** A message with every header value already made safe. */
export interface OutgoingEmail {
  from: string;
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
}

/** Sends one message; throws on failure. Returns a provider message id when there is one. */
export type EmailTransport = (m: OutgoingEmail) => Promise<string | undefined>;

/** Header values must never contain line breaks (header injection via a user-supplied value). */
export const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();

const fromAddress = () => process.env.EMAIL_FROM ?? "DIY Forests <bookings@diyforests.invalid>";

export type TransportName = "file" | "ses";

/** EMAIL_TRANSPORT, defaulting to "file" outside production. lib/env-check.ts requires "ses" in production. */
export function emailTransportName(env: NodeJS.ProcessEnv = process.env): TransportName {
  const v = env.EMAIL_TRANSPORT?.trim().toLowerCase();
  if (v === "ses" || v === "file") return v;
  return env.NODE_ENV === "production" ? "ses" : "file";
}

/** Development transport: a .eml file per message. */
const fileTransport: EmailTransport = async (m) => {
  const id = `${Date.now()}-${randomBytes(4).toString("hex")}`;
  const eml = [
    `From: ${m.from}`,
    `To: ${m.to}`,
    ...(m.replyTo ? [`Reply-To: ${m.replyTo}`] : []),
    `Subject: ${m.subject}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${id}@diyforests.invalid>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
    "",
    m.text.replace(/\r?\n/g, "\r\n"),
    "",
  ].join("\r\n");
  // EMAIL_OUTBOX_DIR lets the tests write their mail somewhere they can read and clean up.
  const dir = process.env.EMAIL_OUTBOX_DIR || path.join(process.cwd(), "tmp", "emails");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${id}.eml`);
  await writeFile(file, eml, "utf8");
  console.log(`[email:dev] To: ${m.to} | ${m.subject}\n[email:dev] saved ${file}`);
  return id;
};

/** Amazon SES v2 transport over the given client (tests pass a fake one). */
export function createSesTransport(client: Pick<SESv2Client, "send">): EmailTransport {
  return async (m) => {
    const out = await client.send(
      new SendEmailCommand({
        FromEmailAddress: m.from,
        Destination: { ToAddresses: [m.to] },
        ...(m.replyTo ? { ReplyToAddresses: [m.replyTo] } : {}),
        Content: {
          Simple: {
            Subject: { Data: m.subject, Charset: "UTF-8" },
            Body: { Text: { Data: m.text, Charset: "UTF-8" } },
          },
        },
      }),
    );
    return out.MessageId;
  };
}

let sesTransport: EmailTransport | null = null;
let testTransport: EmailTransport | null = null;

/** Tests only: replace the transport (null restores the configured one). */
export function setEmailTransportForTests(t: EmailTransport | null) {
  testTransport = t;
}

function transport(): { name: string; send: EmailTransport } {
  if (testTransport) return { name: "test", send: testTransport };
  if (emailTransportName() === "file") return { name: "file", send: fileTransport };
  // The SDK has no request timeout by default: a stalled connection would hang whoever awaits the email.
  sesTransport ??= createSesTransport(
    new SESv2Client({
      region: process.env.AWS_REGION || "ap-south-1",
      maxAttempts: 2,
      requestHandler: { connectionTimeout: 3_000, requestTimeout: 5_000 },
    }),
  );
  return { name: "ses", send: sesTransport };
}

const refText = (ref: EmailRef = {}) =>
  Object.entries(ref)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${v}`)
    .join(" ") || "no-ref";

/**
 * THE way to send an email. Never throws. Returns true when the transport accepted it. A failure is logged
 * with the kind and ids (never the body: a reset link is a secret) and stored in EmailFailure.
 */
export async function sendEmail(m: EmailMessage): Promise<boolean> {
  const msg: OutgoingEmail = {
    from: oneLine(fromAddress()),
    to: oneLine(m.to),
    subject: oneLine(m.subject),
    text: m.text,
    ...(m.replyTo ? { replyTo: oneLine(m.replyTo) } : {}),
  };
  const t = transport();
  try {
    const messageId = await t.send(msg);
    if (t.name === "ses") {
      console.log(`[email] sent kind=${m.kind} ${refText(m.ref)} messageId=${messageId ?? "?"}`);
    }
    return true;
  } catch (err) {
    const error = (err instanceof Error ? `${err.name}: ${err.message}` : String(err)).slice(
      0,
      1000,
    );
    console.error(`[email] FAILED kind=${m.kind} ${refText(m.ref)} transport=${t.name}: ${error}`);
    try {
      await prisma.emailFailure.create({
        data: {
          kind: m.kind,
          transport: t.name,
          toAddress: msg.to.slice(0, 320),
          subject: msg.subject.slice(0, 300),
          error,
          bookingId: m.ref?.bookingId ?? null,
          supportRequestId: m.ref?.supportRequestId ?? null,
          userId: m.ref?.userId ?? null,
        },
      });
    } catch (dbErr) {
      console.error("[email] could not record the failure", dbErr);
    }
    return false;
  }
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

/** Sends the confirmation for a CONFIRMED booking. */
export function sendBookingConfirmation(b: BookingEmailData): Promise<boolean> {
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
    kind: "booking_confirmation",
    ref: { bookingId: b.id },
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
): Promise<boolean> {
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
    kind: "cancellation",
    ref: { bookingId: b.id },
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
export const supportInbox = () =>
  process.env.SUPPORT_INBOX_EMAIL?.trim() || "clients@afforestt.com";

/** Acknowledgement to the customer who sent the contact form. */
export function sendSupportAcknowledgement(r: SupportEmailData): Promise<boolean> {
  return sendEmail({
    to: r.email,
    subject: "We've received your message",
    kind: "support_acknowledgement",
    ref: { supportRequestId: r.id },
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
export function sendSupportNotification(r: SupportEmailData): Promise<boolean> {
  return sendEmail({
    to: supportInbox(),
    replyTo: r.email,
    subject: `New support request: ${r.topicLabel} from ${oneLine(r.name)}`,
    kind: "support_notification",
    ref: { supportRequestId: r.id },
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
  userId?: string;
}): Promise<boolean> {
  return sendEmail({
    to: r.to,
    subject: "Reset your DIY Forests password",
    kind: "password_reset",
    ref: { userId: r.userId },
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
  userId?: string;
}): Promise<boolean> {
  return sendEmail({
    to: r.to,
    subject: "Your DIY Forests password was changed",
    kind: "password_changed",
    ref: { userId: r.userId },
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
