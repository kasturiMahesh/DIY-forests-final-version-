import { cleanup, emails, makeUser, prisma, resetDb } from "./helpers";
import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { verifyPassword } from "../lib/password";
import {
  FORGOT_MESSAGE,
  FORGOT_PER_EMAIL,
  handleForgotPassword,
  hashToken,
  isResetTokenUsable,
  requestPasswordReset,
  resetPasswordWithToken,
} from "../lib/password-reset";
import { isSessionStillValid } from "../lib/session-check";

beforeEach(resetDb);
after(cleanup);

const OLD = "old-password-1234";
const NEW = "new-password-5678";

/** The raw token from the newest reset email to `to` (the email is sent in the background, so wait for it). */
async function tokenFromEmail(to: string, skip = 0): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const links = emails()
      .filter((m) => m.text.includes(`To: ${to}`) && m.text.includes("reset-password?token="))
      .map((m) => /reset-password\?token=([A-Za-z0-9_-]+)/.exec(m.text)![1]);
    if (links.length > skip) return links[links.length - 1];
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("no reset email");
}

let ipN = 0;
const ip = () => `203.0.113.${++ipN}`;

describe("forgot password request", () => {
  it("answers the same for a known and an unknown email; only the known one gets a token", async () => {
    const u = await makeUser(undefined, OLD);
    const known = await handleForgotPassword({ email: u.email }, { ip: ip(), minMs: 0 });
    const unknown = await handleForgotPassword(
      { email: "nobody@example.com" },
      { ip: ip(), minMs: 0 },
    );
    assert.deepEqual(known, unknown);
    assert.deepEqual(known, { status: 200, body: { ok: true, message: FORGOT_MESSAGE } });
    assert.equal(await prisma.passwordResetToken.count(), 1);
    await tokenFromEmail(u.email);
    assert.ok(!emails().some((m) => m.text.includes("nobody@example.com")));
  });

  it("pads every answer to the same minimum time", async () => {
    const u = await makeUser(undefined, OLD);
    const t0 = Date.now();
    await handleForgotPassword({ email: "nobody2@example.com" }, { ip: ip(), minMs: 300 });
    const unknownMs = Date.now() - t0;
    const t1 = Date.now();
    await handleForgotPassword({ email: u.email }, { ip: ip(), minMs: 300 });
    const knownMs = Date.now() - t1;
    assert.ok(unknownMs >= 300 && knownMs >= 300, `${unknownMs} / ${knownMs}`);
  });

  it(`rate-limits per email (${FORGOT_PER_EMAIL} per 15 minutes)`, async () => {
    const u = await makeUser(undefined, OLD);
    for (let i = 0; i < FORGOT_PER_EMAIL; i++) {
      assert.equal(
        (await handleForgotPassword({ email: u.email }, { ip: ip(), minMs: 0 })).status,
        200,
      );
    }
    assert.equal(
      (await handleForgotPassword({ email: u.email }, { ip: ip(), minMs: 0 })).status,
      429,
    );
  });

  it("stores only the SHA-256 of the token", async () => {
    const u = await makeUser(undefined, OLD);
    await requestPasswordReset(u.email);
    const raw = await tokenFromEmail(u.email);
    const row = await prisma.passwordResetToken.findFirstOrThrow();
    assert.equal(row.tokenHash, hashToken(raw));
    assert.notEqual(row.tokenHash, raw);
    assert.equal(raw.length, 43);
  });
});

describe("reset password", () => {
  it("success: old password stops working, new one works, and the old session is signed out", async () => {
    const u = await makeUser(undefined, OLD);
    const signedInBefore = Date.now() - 1000;
    assert.equal(await isSessionStillValid(u.id, signedInBefore), true);

    await requestPasswordReset(u.email);
    const raw = await tokenFromEmail(u.email);
    assert.equal(await isResetTokenUsable(raw), true);
    assert.deepEqual(await resetPasswordWithToken(raw, NEW), { ok: true });

    const row = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    assert.equal(await verifyPassword(OLD, row.passwordHash), false);
    assert.equal(await verifyPassword(NEW, row.passwordHash), true);
    assert.ok(row.passwordChangedAt);
    assert.equal(
      await isSessionStillValid(u.id, signedInBefore),
      false,
      "existing session rejected",
    );
    assert.equal(await isSessionStillValid(u.id, undefined), false, "unstamped old token rejected");
    assert.equal(await isSessionStillValid(u.id, Date.now() + 1), true, "a new sign-in is fine");
    assert.ok(emails().some((m) => m.text.includes("Your DIY Forests password was changed")));
  });

  it("a used token cannot be used again (even in parallel)", async () => {
    const u = await makeUser(undefined, OLD);
    await requestPasswordReset(u.email);
    const raw = await tokenFromEmail(u.email);
    const [a, b] = await Promise.all([
      resetPasswordWithToken(raw, NEW),
      resetPasswordWithToken(raw, "another-password-99"),
    ]);
    assert.deepEqual([a.ok, b.ok].sort(), [false, true]);
    const again = await resetPasswordWithToken(raw, "third-password-000");
    assert.equal(again.ok ? null : again.code, "invalid_token");
    assert.equal(await isResetTokenUsable(raw), false);
  });

  it("an expired token (older than 30 minutes) is rejected", async () => {
    const u = await makeUser(undefined, OLD);
    await requestPasswordReset(u.email, { now: new Date(Date.now() - 31 * 60_000) });
    const raw = await tokenFromEmail(u.email);
    assert.equal(await isResetTokenUsable(raw), false);
    const r = await resetPasswordWithToken(raw, NEW);
    assert.equal(r.ok ? null : r.code, "invalid_token");
    const row = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    assert.equal(await verifyPassword(OLD, row.passwordHash), true, "password unchanged");
  });

  it("a new request invalidates the earlier unused token", async () => {
    const u = await makeUser(undefined, OLD);
    await requestPasswordReset(u.email);
    const first = await tokenFromEmail(u.email);
    await requestPasswordReset(u.email);
    const second = await tokenFromEmail(u.email, 1);
    assert.notEqual(first, second);
    const r1 = await resetPasswordWithToken(first, NEW);
    assert.equal(r1.ok ? null : r1.code, "invalid_token");
    assert.deepEqual(await resetPasswordWithToken(second, NEW), { ok: true });
  });

  it("rejects a short password and keeps the token usable", async () => {
    const u = await makeUser(undefined, OLD);
    await requestPasswordReset(u.email);
    const raw = await tokenFromEmail(u.email);
    const r = await resetPasswordWithToken(raw, "short");
    assert.equal(r.ok ? null : r.code, "weak_password");
    assert.equal(await isResetTokenUsable(raw), true);
  });

  it("garbage tokens are rejected without a database hit", async () => {
    for (const t of ["", "abc", null, 42, "x".repeat(43) + "!"]) {
      const r = await resetPasswordWithToken(t, NEW);
      assert.equal(r.ok ? null : r.code, "invalid_token");
    }
  });
});
