import { cleanup, emails, makeUser, prisma, resetDb } from "./helpers";
import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { MIN_PASSWORD_LENGTH } from "../lib/auth-routes";
import { verifyPassword } from "../lib/password";
import { CHANGE_PER_USER, handleChangePassword } from "../lib/password-change";
import { RESET_PER_IP } from "../lib/password-reset";
import { isSessionStillValid } from "../lib/session-check";

beforeEach(resetDb);
after(cleanup);

const OLD = "old-password-1234";
const NEW = "new-password-5678";
const ok = { current: OLD, password: NEW, confirm: NEW };
// Rate-limit windows are aligned to the clock; a fixed time keeps a test from straddling two windows.
const AT = new Date(Math.floor(Date.now() / 900_000) * 900_000 + 60_000);

describe("change password", () => {
  it("changes the password, signs out older sessions, drops reset links and emails the owner", async () => {
    const user = await makeUser(undefined, OLD);
    const signedInAt = Date.now() - 60_000;
    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: "b".repeat(64),
        expiresAt: new Date(Date.now() + 600_000),
      },
    });

    const r = await handleChangePassword(ok, { userId: user.id, ip: "203.0.113.1" });
    assert.deepEqual(r, { status: 200, body: { ok: true } });

    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    assert.ok(await verifyPassword(NEW, row.passwordHash));
    assert.equal(await verifyPassword(OLD, row.passwordHash), false);
    assert.ok(row.passwordChangedAt);
    assert.equal(
      await isSessionStillValid(user.id, signedInAt),
      false,
      "older sessions signed out",
    );
    assert.equal(
      await isSessionStillValid(user.id, Date.now() + 1),
      true,
      "signing in again works",
    );
    assert.equal(await prisma.passwordResetToken.count({ where: { userId: user.id } }), 0);
    assert.ok(
      emails().some(
        (m) => m.text.includes(`To: ${user.email}`) && m.text.includes("password was changed"),
      ),
    );
  });

  it("refuses a wrong current password and changes nothing", async () => {
    const user = await makeUser(undefined, OLD);
    const r = await handleChangePassword(
      { current: "not-my-password", password: NEW, confirm: NEW },
      { userId: user.id, ip: "203.0.113.2" },
    );
    assert.equal(r.status, 400);
    assert.ok(r.body.errors?.current);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    assert.ok(await verifyPassword(OLD, row.passwordHash));
    assert.equal(row.passwordChangedAt, null);
    assert.equal(emails().length, 0);
  });

  it("applies the reset rules: length, confirmation, and different from the current one", async () => {
    const user = await makeUser(undefined, OLD);
    const ctx = { userId: user.id, ip: "203.0.113.3" };
    const short = "x".repeat(MIN_PASSWORD_LENGTH - 1);
    const tooLong = "x".repeat(201);
    for (const [body, field] of [
      [{ current: OLD, password: short, confirm: short }, "password"],
      [{ current: OLD, password: tooLong, confirm: tooLong }, "password"],
      [{ current: OLD, password: OLD, confirm: OLD }, "password"],
      [{ current: OLD, password: NEW, confirm: NEW + "x" }, "confirm"],
      [{ current: "", password: NEW, confirm: NEW }, "current"],
      [{ current: 42, password: [NEW], confirm: null }, "current"],
    ] as const) {
      const r = await handleChangePassword(body as Record<string, unknown>, ctx);
      assert.equal(r.status, 400, JSON.stringify(body).slice(0, 60));
      assert.ok(r.body.errors?.[field], `expected an error on ${field}`);
    }
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    assert.ok(await verifyPassword(OLD, row.passwordHash));
  });

  it(`locks an account after ${CHANGE_PER_USER} attempts in 15 minutes, even from different IPs`, async () => {
    const user = await makeUser(undefined, OLD);
    for (let i = 0; i < CHANGE_PER_USER; i++) {
      const r = await handleChangePassword(
        { current: `guess-${i}-xxxxxxxx`, password: NEW, confirm: NEW },
        { userId: user.id, ip: `198.51.100.${i}`, now: AT },
      );
      assert.equal(r.status, 400);
    }
    const blocked = await handleChangePassword(ok, {
      userId: user.id,
      ip: "198.51.100.200",
      now: AT,
    });
    assert.equal(blocked.status, 429, "even the right password is refused while limited");
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    assert.ok(await verifyPassword(OLD, row.passwordHash));
  });

  it(`limits one IP to ${RESET_PER_IP} attempts in 15 minutes across accounts (the reset limit)`, async () => {
    const ip = "192.0.2.77";
    const users = await Promise.all(
      Array.from({ length: Math.ceil(RESET_PER_IP / CHANGE_PER_USER) + 1 }, () =>
        makeUser(undefined, OLD),
      ),
    );
    let n = 0;
    for (const u of users) {
      for (let i = 0; i < CHANGE_PER_USER - 1 && n < RESET_PER_IP; i++, n++) {
        const r = await handleChangePassword(
          { current: "wrong-password-xx", password: NEW, confirm: NEW },
          { userId: u.id, ip, now: AT },
        );
        assert.equal(r.status, 400);
      }
    }
    const last = users[users.length - 1];
    const blocked = await handleChangePassword(ok, { userId: last.id, ip, now: AT });
    assert.equal(blocked.status, 429);
    const elsewhere = await handleChangePassword(ok, {
      userId: last.id,
      ip: "192.0.2.78",
      now: AT,
    });
    assert.equal(elsewhere.status, 200, "another IP is not affected");
  });

  it("answers 401 for an account that no longer exists", async () => {
    const r = await handleChangePassword(ok, { userId: "no-such-user", ip: "203.0.113.9" });
    assert.equal(r.status, 401);
  });

  it("two changes racing with the same current password: exactly one wins", async () => {
    const user = await makeUser(undefined, OLD);
    const [a, b] = await Promise.all([
      handleChangePassword(ok, { userId: user.id, ip: "203.0.113.10" }),
      handleChangePassword(
        { current: OLD, password: "other-password-999", confirm: "other-password-999" },
        { userId: user.id, ip: "203.0.113.11" },
      ),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  });
});
