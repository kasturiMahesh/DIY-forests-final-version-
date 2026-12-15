// Booking emails. DEV TRANSPORT ONLY: prints to the console and writes a .eml file under tmp/emails/
// (gitignored). Real delivery (Amazon SES) arrives in Phase B5; swap the body of deliver() then.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { formatMinor, type Currency } from "./pricing";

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

/** Header values must never contain line breaks (header injection via a user-supplied name). */
const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();

function compose(b: BookingEmailData) {
  const when = `${b.webinarSession.startsAt.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "full",
    timeStyle: "short",
  })} IST`;
  const lines = [
    `Hi ${oneLine(b.user.name ?? "there")},`,
    "",
    "Your seat is confirmed. Thank you for booking with DIY Forests!",
    "",
    `Webinar:   ${oneLine(b.webinarSession.title)}`,
    `When:      ${when}`,
    `Booking:   ${b.id}`,
    "",
    "Payment summary",
    `  Price:   ${formatMinor(b.currency, b.baseAmountMinor)}`,
    ...(b.currency === "INR" ? [`  GST 18%: ${formatMinor(b.currency, b.gstAmountMinor)}`] : []),
    `  Total:   ${formatMinor(b.currency, b.totalAmountMinor)}`,
    ...(b.razorpayPaymentId ? [`  Payment: ${b.razorpayPaymentId}`] : []),
    "",
    "We will email the joining link before the session.",
    "",
    "The DIY Forests team",
  ];
  return {
    from: process.env.EMAIL_FROM ?? "DIY Forests <bookings@diyforests.invalid>",
    to: oneLine(b.user.email),
    subject: "Your DIY Forests webinar booking is confirmed",
    text: lines.join("\r\n"),
  };
}

async function deliver(m: ReturnType<typeof compose>, bookingId: string) {
  const eml = [
    `From: ${m.from}`,
    `To: ${m.to}`,
    `Subject: ${m.subject}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${bookingId}.${Date.now()}@diyforests.invalid>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
    "",
    m.text,
    "",
  ].join("\r\n");
  const dir = path.join(process.cwd(), "tmp", "emails");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${Date.now()}-${bookingId}.eml`);
  await writeFile(file, eml, "utf8");
  console.log(`[email:dev] To: ${m.to} | ${m.subject}\n${m.text}\n[email:dev] saved ${file}`);
  return file;
}

/** Sends the confirmation for a CONFIRMED booking. Returns the dev .eml path. */
export async function sendBookingConfirmation(booking: BookingEmailData): Promise<string> {
  return deliver(compose(booking), booking.id);
}
