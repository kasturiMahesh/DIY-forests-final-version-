import "./env";
import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { adminInputFromEnv, adminInputProblems } from "../lib/admin-account";
import { MIN_PASSWORD_LENGTH } from "../lib/auth-routes";

const strong = "correct-horse-battery";

describe("admin:create input", () => {
  it("asks at the terminal when neither ADMIN_EMAIL nor ADMIN_PASSWORD is set", () => {
    assert.equal(adminInputFromEnv({ ADMIN_NAME: "Only a name" }), null);
  });

  it("reads email (lower-cased), name and password from the environment", () => {
    assert.deepEqual(
      adminInputFromEnv({
        ADMIN_EMAIL: " Owner@Example.COM ",
        ADMIN_NAME: " Owner ",
        ADMIN_PASSWORD: strong,
      }),
      { input: { email: "owner@example.com", name: "Owner", password: strong } },
    );
    assert.deepEqual(adminInputFromEnv({ ADMIN_EMAIL: "o@example.com", ADMIN_PASSWORD: strong }), {
      input: { email: "o@example.com", name: null, password: strong },
    });
  });

  it("needs both ADMIN_EMAIL and ADMIN_PASSWORD once either is set", () => {
    assert.ok("problems" in adminInputFromEnv({ ADMIN_EMAIL: "o@example.com" })!);
    assert.ok("problems" in adminInputFromEnv({ ADMIN_PASSWORD: strong })!);
  });

  it("refuses passwords shorter than the sign-up minimum, without repeating them", () => {
    const short = "x".repeat(MIN_PASSWORD_LENGTH - 1);
    const result = adminInputFromEnv({ ADMIN_EMAIL: "o@example.com", ADMIN_PASSWORD: short });
    assert.ok(result && "problems" in result);
    assert.match(result.problems.join(" "), new RegExp(`at least ${MIN_PASSWORD_LENGTH}`));
    assert.ok(!result.problems.join(" ").includes(short));
    assert.deepEqual(adminInputProblems("o@example.com", "x".repeat(MIN_PASSWORD_LENGTH)), []);
  });

  it("refuses an invalid email", () => {
    assert.equal(adminInputProblems("not-an-email", strong).length, 1);
  });
});

describe("admin:create against the database (safe to re-run)", () => {
  // Loaded lazily so the input tests above need no database.
  const load = async () => {
    const h = await import("./helpers");
    const { hashPassword, verifyPassword } = await import("../lib/password");
    const { provisionAdmin } = await import("../lib/admin-account");
    const { isSessionStillValid } = await import("../lib/session-check");
    return { ...h, hashPassword, verifyPassword, provisionAdmin, isSessionStillValid };
  };

  after(async () => (await load()).cleanup());

  it("creates a new ADMIN", async () => {
    const { prisma, resetDb, uniq, provisionAdmin, hashPassword, verifyPassword } = await load();
    await resetDb();
    const email = `${uniq("admin")}@example.com`;
    const r = await provisionAdmin(
      prisma,
      { email, name: "Owner", password: strong },
      await hashPassword(strong),
    );
    assert.equal(r.action, "created");
    const row = await prisma.user.findUniqueOrThrow({ where: { email } });
    assert.equal(row.role, "ADMIN");
    assert.equal(row.name, "Owner");
    assert.equal(row.passwordChangedAt, null);
    assert.ok(await verifyPassword(strong, row.passwordHash));
  });

  it("promotes an existing customer, sets the new password and signs out old sessions", async () => {
    const {
      prisma,
      resetDb,
      makeUser,
      provisionAdmin,
      hashPassword,
      verifyPassword,
      isSessionStillValid,
    } = await load();
    await resetDb();
    const user = await makeUser(undefined, "old-password-123");
    const signedInAt = Date.now() - 60_000;
    assert.equal(await isSessionStillValid(user.id, signedInAt), true);
    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: "a".repeat(64),
        expiresAt: new Date(Date.now() + 600_000),
      },
    });

    const newPassword = "brand-new-admin-pass";
    const r = await provisionAdmin(
      prisma,
      { email: user.email, name: null, password: newPassword },
      await hashPassword(newPassword),
    );
    assert.deepEqual(r, { action: "updated", id: user.id, email: user.email, wasAdmin: false });

    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    assert.equal(row.role, "ADMIN");
    assert.equal(row.name, "Test User", "the name is kept when none is given");
    assert.ok(row.passwordChangedAt);
    assert.ok(await verifyPassword(newPassword, row.passwordHash));
    assert.equal(await verifyPassword("old-password-123", row.passwordHash), false);
    assert.equal(await isSessionStillValid(user.id, signedInAt), false, "old session signed out");
    assert.equal(await isSessionStillValid(user.id, Date.now() + 1), true, "a new sign-in works");
    assert.equal(await prisma.passwordResetToken.count({ where: { userId: user.id } }), 0);
    assert.equal(await prisma.user.count({ where: { email: user.email } }), 1);
  });

  it("re-running for an existing admin resets the password and can change the name", async () => {
    const { prisma, resetDb, uniq, provisionAdmin, hashPassword, verifyPassword } = await load();
    await resetDb();
    const email = `${uniq("admin")}@example.com`;
    await provisionAdmin(
      prisma,
      { email, name: "First", password: strong },
      await hashPassword(strong),
    );
    const second = "second-admin-password";
    const r = await provisionAdmin(
      prisma,
      { email, name: "Second", password: second },
      await hashPassword(second),
    );
    assert.equal(r.action, "updated");
    assert.equal(r.action === "updated" && r.wasAdmin, true);
    const row = await prisma.user.findUniqueOrThrow({ where: { email } });
    assert.equal(row.name, "Second");
    assert.ok(await verifyPassword(second, row.passwordHash));
  });
});
