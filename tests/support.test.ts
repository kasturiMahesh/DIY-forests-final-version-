import { cleanup, emails, prisma, resetDb } from "./helpers";
import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { SUPPORT_LIMIT_PER_HOUR, validateSupport } from "../lib/support";
import { submitSupportRequest } from "../lib/support-service";
import { supportInbox } from "../lib/email";
import { SUPPORT_EMAIL } from "../lib/support-info";

beforeEach(resetDb);
after(cleanup);

const good = {
  name: "Asha Rao",
  email: "Asha@Example.com",
  phone: "+91 98765-43210",
  topic: "PAYMENT_REFUND",
  message: "My refund hasn't arrived yet, can you check?",
};
let ipN = 0;
const ctx = () => ({ ip: `192.0.2.${++ipN}`, userId: null });

describe("support form validation", () => {
  it("accepts a valid message and normalises email and phone", () => {
    const v = validateSupport(good);
    assert.ok(v.ok);
    assert.equal(v.value.email, "asha@example.com");
    assert.equal(v.value.phone, "919876543210");
  });
  it("phone is optional", () => {
    const v = validateSupport({ ...good, phone: "" });
    assert.ok(v.ok && v.value.phone === null);
  });
  it("rejects each bad field with a message", () => {
    const v = validateSupport({
      name: "A",
      email: "not-an-email",
      phone: "12ab",
      topic: "NOPE",
      message: "too short",
    });
    assert.ok(!v.ok);
    assert.deepEqual(Object.keys(v.errors).sort(), ["email", "message", "name", "phone", "topic"]);
  });
  it("enforces the length limits", () => {
    assert.ok(!validateSupport({ ...good, name: "x".repeat(101) }).ok);
    assert.ok(!validateSupport({ ...good, message: "x".repeat(2001) }).ok);
    assert.ok(validateSupport({ ...good, message: "x".repeat(2000) }).ok);
  });
  it("an invalid request is not stored", async () => {
    const r = await submitSupportRequest({ ...good, email: "bad" }, ctx());
    assert.equal(r.status, 400);
    assert.equal(await prisma.supportRequest.count(), 0);
  });
});

describe("support form submission", () => {
  it("stores the request and sends the acknowledgement and the inbox notification", async () => {
    const r = await submitSupportRequest(good, ctx());
    assert.equal(r.status, 201);
    const row = await prisma.supportRequest.findFirstOrThrow();
    assert.equal(row.status, "NEW");
    assert.equal(row.topic, "PAYMENT_REFUND");
    const mail = emails();
    assert.equal(mail.length, 2);
    const inbox = mail.find((m) => m.text.includes("To: clients@afforestt.com"));
    assert.ok(inbox, "notification to the default inbox");
    assert.ok(inbox.text.includes("Reply-To: asha@example.com"));
    assert.ok(mail.some((m) => m.text.includes("To: asha@example.com")));
  });

  it("the address shown to visitors is display only: notifications still go to the support inbox", async () => {
    assert.equal(SUPPORT_EMAIL, "training@afforestt.com");
    const before = process.env.SUPPORT_INBOX_EMAIL;
    delete process.env.SUPPORT_INBOX_EMAIL;
    try {
      assert.equal(supportInbox(), "clients@afforestt.com");
      await submitSupportRequest(good, ctx());
      assert.equal(await prisma.supportRequest.count(), 1, "stored for the admin portal");
      const mail = emails();
      assert.ok(mail.some((m) => m.text.includes("To: clients@afforestt.com")));
      assert.ok(!mail.some((m) => m.text.includes("training@afforestt.com")));
    } finally {
      if (before === undefined) delete process.env.SUPPORT_INBOX_EMAIL;
      else process.env.SUPPORT_INBOX_EMAIL = before;
    }
  });

  it("strips line breaks from header values (no header injection via the name)", async () => {
    await submitSupportRequest({ ...good, name: "Eve\r\nBcc: victim@example.com" }, ctx());
    const inbox = emails().find((m) => m.text.includes("New support request"))!;
    const headers = inbox.text.split("\r\n\r\n")[0];
    assert.ok(!/^Bcc:/m.test(headers));
  });

  it("honeypot: a filled hidden field looks like success but stores and sends nothing", async () => {
    const r = await submitSupportRequest({ ...good, website: "http://spam.example" }, ctx());
    assert.equal(r.status, 201);
    assert.equal(await prisma.supportRequest.count(), 0);
    assert.equal(emails().length, 0);
  });

  it(`rate limit: ${SUPPORT_LIMIT_PER_HOUR} per hour per email (from different IPs)`, async () => {
    const body = { ...good, email: "limit-email@example.com" };
    for (let i = 0; i < SUPPORT_LIMIT_PER_HOUR; i++) {
      assert.equal((await submitSupportRequest(body, ctx())).status, 201);
    }
    assert.equal((await submitSupportRequest(body, ctx())).status, 429);
    assert.equal(await prisma.supportRequest.count(), SUPPORT_LIMIT_PER_HOUR);
  });

  it(`rate limit: ${SUPPORT_LIMIT_PER_HOUR} per hour per IP (different emails)`, async () => {
    const same = { ip: "198.51.100.200", userId: null };
    for (let i = 0; i < SUPPORT_LIMIT_PER_HOUR; i++) {
      const r = await submitSupportRequest({ ...good, email: `ip-${i}@example.com` }, same);
      assert.equal(r.status, 201);
    }
    const r = await submitSupportRequest({ ...good, email: "ip-last@example.com" }, same);
    assert.equal(r.status, 429);
  });
});
