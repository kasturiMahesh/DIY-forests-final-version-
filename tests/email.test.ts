import {
  cleanup,
  DAY,
  fakeGateway,
  makeConfirmedBooking,
  makeSession,
  makeUser,
  prisma,
  resetDb,
} from "./helpers";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { SendEmailCommand } from "@aws-sdk/client-sesv2";
import { cancelBookingByCustomer } from "../lib/cancellation";
import {
  createSesTransport,
  emailTransportName,
  sendEmail,
  sendPasswordResetEmail,
  setEmailTransportForTests,
} from "../lib/email";

beforeEach(resetDb);
afterEach(() => setEmailTransportForTests(null));
after(cleanup);

const failing = () =>
  setEmailTransportForTests(async () => {
    const err = new Error("Email address is not verified.");
    err.name = "MessageRejected";
    throw err;
  });

describe("email transport", () => {
  it("EMAIL_TRANSPORT: file by default outside production, ses by default in production", () => {
    assert.equal(emailTransportName({ NODE_ENV: "development" }), "file");
    assert.equal(emailTransportName({ NODE_ENV: "production" }), "ses");
    assert.equal(emailTransportName({ NODE_ENV: "development", EMAIL_TRANSPORT: "ses" }), "ses");
  });

  it("SES: one SendEmail with simple UTF-8 content, Reply-To, and line breaks stripped from headers", async () => {
    const sent: SendEmailCommand["input"][] = [];
    const ses = createSesTransport({
      send: (async (cmd: SendEmailCommand) => {
        sent.push(cmd.input);
        return { MessageId: "m-1", $metadata: {} };
      }) as never,
    });
    setEmailTransportForTests(ses);
    const ok = await sendEmail({
      to: "a@example.com\r\nBcc: evil@example.com",
      subject: "Hello\r\nBcc: evil@example.com",
      text: "Line 1\nLine 2",
      replyTo: "customer@example.com\n",
      kind: "support_notification",
    });
    assert.equal(ok, true);
    assert.equal(sent.length, 1);
    const input = sent[0];
    assert.deepEqual(input.Destination?.ToAddresses, ["a@example.com Bcc: evil@example.com"]);
    assert.deepEqual(input.ReplyToAddresses, ["customer@example.com"]);
    assert.equal(input.Content?.Simple?.Subject?.Data, "Hello Bcc: evil@example.com");
    assert.equal(input.Content?.Simple?.Subject?.Charset, "UTF-8");
    assert.equal(input.Content?.Simple?.Body?.Text?.Data, "Line 1\nLine 2");
    assert.ok(input.FromEmailAddress && !/[\r\n]/.test(input.FromEmailAddress));
  });

  it("a failed send returns false, never throws, and is recorded without the body", async () => {
    failing();
    const ok = await sendPasswordResetEmail({
      to: "someone@example.com",
      name: "Someone",
      link: "https://diyforests.example/account/reset-password?token=SECRET-TOKEN",
      userId: "user-123",
    });
    assert.equal(ok, false);
    const rows = await prisma.emailFailure.findMany();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].kind, "password_reset");
    assert.equal(rows[0].userId, "user-123");
    assert.equal(rows[0].toAddress, "someone@example.com");
    assert.match(rows[0].error, /MessageRejected: Email address is not verified/);
    assert.ok(!JSON.stringify(rows[0]).includes("SECRET-TOKEN"), "the reset link is never stored");
  });

  it("a cancellation still goes through when its email fails, and the failure names the booking", async () => {
    const u = await makeUser();
    const s = await makeSession(new Date(Date.now() + 12 * DAY));
    const b = await makeConfirmedBooking(u.id, s.id);
    failing();
    const r = await cancelBookingByCustomer(u.id, b.id, null, fakeGateway());
    assert.ok(r.ok);
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(row.status, "CANCELLED");
    assert.equal(row.refundStatus, "PENDING");
    const failures = await prisma.emailFailure.findMany({ where: { bookingId: b.id } });
    assert.equal(failures.length, 1);
    assert.equal(failures[0].kind, "cancellation");
  });
});
