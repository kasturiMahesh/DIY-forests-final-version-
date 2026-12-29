// Admin two-step sign-in: TOTP (RFC 6238), secret encryption, setup, sign-in, recovery codes, rate limit, the admin
// gate, the JWT callback, and npm run admin:reset-2fa.
import { cleanup, makeUser, prisma, resetDb, uniq } from "./helpers";
import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import type { Session } from "next-auth";
import { adminLookupFor } from "../lib/admin";
import {
  confirmSetup,
  hashRecoveryCode,
  pendingSetup,
  resetTwoFactor,
  secondStepState,
  startAdminSignIn,
  TWO_FACTOR_ATTEMPTS,
  verifySecondStep,
} from "../lib/admin-two-factor";
import { refreshAuthToken } from "../lib/auth-token";
import { formatAdminList, listAdmins } from "../lib/admin-manage";
import { base32Decode, base32Encode, matchTotp, otpauthUri, totpCode, totpStep } from "../lib/totp";
import { decryptTotpSecret, encryptTotpSecret, parseTotpKey } from "../lib/totp-key";

beforeEach(resetDb);
after(cleanup);

const T0 = new Date("2027-01-05T10:00:10Z"); // 10 s into a 30-second step
const at = (ms: number) => new Date(T0.getTime() + ms);
const codeAt = (secret: string, when: Date, stepOffset = 0) =>
  totpCode(base32Decode(secret), totpStep(when.getTime()) + stepOffset);
const allowAll = async () => true;

async function makeAdmin() {
  const u = await makeUser(`${uniq("admin")}@example.com`);
  return prisma.user.update({ where: { id: u.id }, data: { role: "ADMIN" } });
}

/** An admin with two-step sign-in set up at T0; returns the secret and recovery codes. */
async function enrolledAdmin() {
  const admin = await makeAdmin();
  const signInId = await startAdminSignIn(admin.id, { now: T0 });
  const setup = (await pendingSetup(admin.id))!;
  const r = await confirmSetup(admin.id, signInId, codeAt(setup.secret, T0), {
    now: T0,
    allow: allowAll,
  });
  assert.ok(r.ok && r.recoveryCodes);
  return { admin, secret: setup.secret, codes: r.recoveryCodes! };
}

describe("TOTP (RFC 6238)", () => {
  it("matches the RFC 6238 SHA-1 test vectors", () => {
    const secret = Buffer.from("12345678901234567890");
    for (const [seconds, expected] of [
      [59, "94287082"],
      [1111111109, "07081804"],
      [1111111111, "14050471"],
      [1234567890, "89005924"],
      [2000000000, "69279037"],
      [20000000000, "65353130"],
    ] as const) {
      assert.equal(totpCode(secret, totpStep(seconds * 1000), 8), expected, `T=${seconds}`);
      assert.equal(totpCode(secret, totpStep(seconds * 1000)), expected.slice(2), "6 digits");
    }
  });

  it("base32 follows RFC 4648", () => {
    assert.equal(base32Encode(Buffer.from("foobar")), "MZXW6YTBOI");
    assert.equal(base32Decode("mzxw 6ytb oi======").toString(), "foobar");
    assert.throws(() => base32Decode("not*base32"));
  });

  it("accepts the previous, current and next code, nothing further, and never a used one", () => {
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    const now = T0.getTime();
    const step = totpStep(now);
    for (const off of [-1, 0, 1])
      assert.equal(matchTotp(secret, codeAt(secret, T0, off), now), step + off);
    for (const off of [-2, 2]) assert.equal(matchTotp(secret, codeAt(secret, T0, off), now), null);
    assert.equal(matchTotp(secret, codeAt(secret, T0), now, step), null, "replay of the used step");
    assert.equal(
      matchTotp(secret, codeAt(secret, T0, 1), now, step),
      step + 1,
      "a newer one is fine",
    );
    const c = codeAt(secret, T0);
    assert.equal(
      matchTotp(secret, `${c.slice(0, 3)} ${c.slice(3)}`, now),
      step,
      "spaces are ignored",
    );
    for (const bad of ["", "12345", "1234567", "abcdef"])
      assert.equal(matchTotp(secret, bad, now), null);
  });

  it("builds an otpauth link with 6 digits, 30 s, SHA-1", () => {
    const uri = otpauthUri("JBSWY3DPEHPK3PXP", "owner@example.com");
    assert.match(uri, /^otpauth:\/\/totp\/DIY%20Forests%3Aowner%40example\.com\?/);
    for (const p of [
      "secret=JBSWY3DPEHPK3PXP",
      "issuer=DIY+Forests",
      "digits=6",
      "period=30",
      "algorithm=SHA1",
    ])
      assert.ok(uri.includes(p), p);
  });
});

describe("secret encryption (ADMIN_TOTP_KEY)", () => {
  it("round-trips, never stores the secret readably, and fails with another key", () => {
    const stored = encryptTotpSecret("JBSWY3DPEHPK3PXP");
    assert.ok(!stored.includes("JBSWY3DPEHPK3PXP"));
    assert.notEqual(stored, encryptTotpSecret("JBSWY3DPEHPK3PXP"), "a fresh IV every time");
    assert.equal(decryptTotpSecret(stored), "JBSWY3DPEHPK3PXP");
    assert.throws(() => decryptTotpSecret(stored, { ADMIN_TOTP_KEY: "b2".repeat(32) }));
    const tampered = stored.slice(0, -2) + (stored.endsWith("A") ? "BB" : "AA");
    assert.throws(() => decryptTotpSecret(tampered));
  });

  it("accepts a 32-byte key as hex or base64 and nothing else; production needs it", () => {
    assert.equal(parseTotpKey("0f".repeat(32))?.length, 32);
    assert.equal(parseTotpKey(Buffer.alloc(32, 7).toString("base64"))?.length, 32);
    assert.equal(parseTotpKey("0f".repeat(16)), null);
    assert.equal(parseTotpKey(""), null);
    assert.throws(
      () => encryptTotpSecret("X", { NODE_ENV: "production", NEXTAUTH_SECRET: "y".repeat(40) }),
      /ADMIN_TOTP_KEY must be set/,
    );
    // Development without the key: derived from the session secret, so local sign-in still works.
    const dev = { NODE_ENV: "development", NEXTAUTH_SECRET: "y".repeat(40) };
    assert.equal(decryptTotpSecret(encryptTotpSecret("X", dev), dev), "X");
  });
});

describe("setup", () => {
  it("first admin sign-in: shows one stable secret, a code turns it on and returns 10 recovery codes once", async () => {
    const admin = await makeAdmin();
    const signInId = await startAdminSignIn(admin.id, { now: T0 });
    assert.deepEqual(await secondStepState(admin.id, signInId, { now: T0 }), { state: "setup" });

    const first = (await pendingSetup(admin.id))!;
    const again = (await pendingSetup(admin.id))!;
    assert.equal(again.secret, first.secret, "reloading the page keeps the same secret");
    assert.match(first.uri, /^otpauth:\/\/totp\//);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: admin.id } });
    assert.ok(row.totpSecretEnc && !row.totpSecretEnc.includes(first.secret), "stored encrypted");
    assert.equal(row.totpEnabledAt, null, "not on until a code confirms it");

    const wrong = await confirmSetup(admin.id, signInId, "000000", { now: T0, allow: allowAll });
    assert.equal(!wrong.ok && wrong.status, 400);

    const ok = await confirmSetup(admin.id, signInId, codeAt(first.secret, T0), {
      now: T0,
      allow: allowAll,
    });
    assert.ok(ok.ok);
    assert.equal(ok.recoveryCodes?.length, 10);
    assert.equal(new Set(ok.recoveryCodes).size, 10);
    for (const c of ok.recoveryCodes!) assert.match(c, /^[2-9A-HJKMNP-Z]{5}-[2-9A-HJKMNP-Z]{5}$/);

    const stored = await prisma.adminRecoveryCode.findMany({ where: { userId: admin.id } });
    assert.equal(stored.length, 10);
    const hashes = new Set(stored.map((s) => s.codeHash));
    for (const c of ok.recoveryCodes!) {
      assert.ok(hashes.has(hashRecoveryCode(c)), "only the hash is stored");
      assert.ok(!stored.some((s) => s.codeHash.includes(c.replace("-", ""))));
    }
    assert.deepEqual(await secondStepState(admin.id, signInId, { now: T0 }), { state: "verified" });
    assert.ok((await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).totpEnabledAt);
    assert.equal(await pendingSetup(admin.id), null, "no secret is shown once it is on");

    const twice = await confirmSetup(admin.id, signInId, codeAt(first.secret, T0, 1), {
      now: T0,
      allow: allowAll,
    });
    assert.equal(!twice.ok && twice.status, 409, "setup cannot run again (no new recovery codes)");
  });
});

describe("sign-in after setup", () => {
  it("every new sign-in asks for a code; each code works once", async () => {
    const { admin, secret } = await enrolledAdmin();
    const later = at(5 * 60_000);
    const signIn = await startAdminSignIn(admin.id, { now: later });
    assert.deepEqual(await secondStepState(admin.id, signIn, { now: later }), { state: "code" });

    const code = codeAt(secret, later);
    const ok = await verifySecondStep(admin.id, signIn, code, { now: later, allow: allowAll });
    assert.ok(ok.ok && ok.method === "totp");
    assert.deepEqual(await secondStepState(admin.id, signIn, { now: later }), {
      state: "verified",
    });

    const other = await startAdminSignIn(admin.id, { now: later });
    const replay = await verifySecondStep(admin.id, other, code, { now: later, allow: allowAll });
    assert.equal(!replay.ok && replay.status, 400, "the same code is refused on another sign-in");
    const next = await verifySecondStep(admin.id, other, codeAt(secret, later, 1), {
      now: later,
      allow: allowAll,
    });
    assert.ok(next.ok, "the next code works");
  });

  it("a recovery code works once, in any case or spacing", async () => {
    const { admin, codes } = await enrolledAdmin();
    const s1 = await startAdminSignIn(admin.id, { now: T0 });
    const typed = codes[3].toLowerCase().replace("-", " ");
    const r = await verifySecondStep(admin.id, s1, typed, { now: T0, allow: allowAll });
    assert.ok(r.ok && r.method === "recovery");
    assert.equal(r.recoveryCodesLeft, 9);
    const s2 = await startAdminSignIn(admin.id, { now: T0 });
    const reuse = await verifySecondStep(admin.id, s2, codes[3], { now: T0, allow: allowAll });
    assert.equal(!reuse.ok && reuse.status, 400);
    const bogus = await verifySecondStep(admin.id, s2, "ABCDE-FGHJK", { now: T0, allow: allowAll });
    assert.equal(!bogus.ok && bogus.status, 400);
  });

  it(`rate limit: after ${TWO_FACTOR_ATTEMPTS} attempts in 15 minutes even a right code is refused (429)`, async () => {
    const { admin, secret } = await enrolledAdmin();
    const signIn = await startAdminSignIn(admin.id, { now: T0 });
    for (let i = 0; i < TWO_FACTOR_ATTEMPTS; i++) {
      const r = await verifySecondStep(admin.id, signIn, "000000", { now: T0 });
      assert.equal(!r.ok && r.status, 400);
    }
    const blocked = await verifySecondStep(admin.id, signIn, codeAt(secret, T0, 1), { now: T0 });
    assert.equal(!blocked.ok && blocked.status, 429);
    assert.equal((await secondStepState(admin.id, signIn, { now: T0 })).state, "code");
    const nextWindow = at(15 * 60_000);
    const ok = await verifySecondStep(admin.id, signIn, codeAt(secret, nextWindow), {
      now: nextWindow,
    });
    assert.ok(ok.ok, "works again in the next window");
  });

  it("another admin's sign-in id, or none, cannot be verified", async () => {
    const { admin, secret } = await enrolledAdmin();
    const other = await makeAdmin();
    const theirs = await startAdminSignIn(other.id, { now: T0 });
    assert.deepEqual(await secondStepState(admin.id, theirs), { state: "invalid" });
    assert.deepEqual(await secondStepState(admin.id, undefined), { state: "invalid" });
    const r = await verifySecondStep(admin.id, theirs, codeAt(secret, T0, 1), {
      now: T0,
      allow: allowAll,
    });
    assert.equal(!r.ok && r.status, 401);
  });
});

describe("the admin gate and the session token", () => {
  const sessionFor = (id: string, adminSignInId?: string): Session => ({
    user: { id, role: "ADMIN", email: "x@example.com" },
    adminSignInId,
    expires: new Date(Date.now() + 3_600_000).toISOString(),
  });

  it("an admin can't use any admin page or action until the second step is done; customers are unaffected", async () => {
    const { admin, secret } = await enrolledAdmin();
    const now = at(60_000); // after enrolment (T0): its code step is already used
    const signIn = await startAdminSignIn(admin.id, { now });
    const before = await adminLookupFor(sessionFor(admin.id, signIn));
    assert.equal(before.state, "second-step");
    assert.equal(before.state === "second-step" && before.step, "code");

    const ok = await verifySecondStep(admin.id, signIn, codeAt(secret, now, 1), {
      now,
      allow: allowAll,
    });
    assert.ok(ok.ok);
    const afterVerify = await adminLookupFor(sessionFor(admin.id, signIn));
    assert.equal(afterVerify.state, "admin");

    const fresh = await makeAdmin();
    const setup = await adminLookupFor(sessionFor(fresh.id, await startAdminSignIn(fresh.id)));
    assert.equal(setup.state === "second-step" && setup.step, "setup");

    const customer = await makeUser();
    const c = await adminLookupFor({
      ...sessionFor(customer.id),
      user: { id: customer.id, role: "CUSTOMER" },
    });
    assert.equal(c.state, "not-admin");
    assert.equal((await adminLookupFor(null)).state, "anonymous");
  });

  it("JWT: an admin sign-in gets its own AdminSignIn row; a customer gets none; an old admin token is signed out", async () => {
    const admin = await makeAdmin();
    const t = await refreshAuthToken({}, { id: admin.id, role: "ADMIN", email: admin.email });
    assert.ok(t?.adminSignInId);
    const row = await prisma.adminSignIn.findUniqueOrThrow({ where: { id: t!.adminSignInId! } });
    assert.equal(row.userId, admin.id);
    assert.equal(row.verifiedAt, null);

    const customer = await makeUser();
    const c = await refreshAuthToken(
      {},
      { id: customer.id, role: "CUSTOMER", email: customer.email },
    );
    assert.equal(c?.adminSignInId, undefined);
    assert.ok(await refreshAuthToken(c!), "a customer's later requests are fine");

    const legacy = { id: admin.id, role: "ADMIN" as const, signedInAt: Date.now() };
    assert.equal(await refreshAuthToken(legacy), null, "admin token from before two-step sign-in");
    assert.ok(await refreshAuthToken({ ...t! }), "the new admin token is kept");
  });
});

describe("admin:reset-2fa and admin:list", () => {
  it("forgets the secret and recovery codes, signs out every session; next sign-in sets it up again", async () => {
    const { admin } = await enrolledAdmin();
    const signedIn = await refreshAuthToken(
      {},
      { id: admin.id, role: "ADMIN", email: admin.email },
    );
    await new Promise((r) => setTimeout(r, 5));
    const r = await resetTwoFactor(admin.email);
    assert.deepEqual(r, { action: "reset", email: admin.email, wasEnabled: true });
    const row = await prisma.user.findUniqueOrThrow({ where: { id: admin.id } });
    assert.equal(row.totpSecretEnc, null);
    assert.equal(row.totpEnabledAt, null);
    assert.equal(await prisma.adminRecoveryCode.count({ where: { userId: admin.id } }), 0);
    assert.equal(await prisma.adminSignIn.count({ where: { userId: admin.id } }), 0);
    assert.equal(await refreshAuthToken(signedIn!), null, "signed out");
    const next = await startAdminSignIn(admin.id);
    assert.deepEqual(await secondStepState(admin.id, next), { state: "setup" });

    const customer = await makeUser();
    assert.equal((await resetTwoFactor(customer.email)).action, "refused");
    assert.equal((await resetTwoFactor("nobody@example.com")).action, "refused");
  });

  it("admin:list shows 2FA on/off", async () => {
    await enrolledAdmin();
    await makeAdmin();
    const lines = formatAdminList(await listAdmins(prisma));
    assert.match(lines[0], /\s2FA$/);
    assert.match(lines[1], /\son$/);
    assert.match(lines[2], /\soff$/);
  });

  it("the script runs with no terminal, prints no secret or code, exit 1 when nothing changed", async () => {
    const { admin, secret, codes } = await enrolledAdmin();
    const root = path.resolve(__dirname, "..");
    const run = (env: Record<string, string>) =>
      new Promise<{ code: number; out: string }>((resolve) =>
        execFile(
          process.execPath,
          [
            path.join(root, "node_modules/tsx/dist/cli.mjs"),
            path.join(root, "scripts/admin-reset-2fa.ts"),
          ],
          { cwd: root, env: { ...process.env, ...env }, timeout: 60_000 },
          (err, stdout, stderr) =>
            resolve({
              code: err ? Number((err as { code?: number }).code ?? 1) : 0,
              out: stdout + stderr,
            }),
        ),
      );
    const ok = await run({ ADMIN_EMAIL: admin.email });
    assert.equal(ok.code, 0, ok.out);
    assert.match(ok.out, /was reset/);
    assert.ok(!ok.out.includes(secret) && !codes.some((c) => ok.out.includes(c)));
    const refused = await run({ ADMIN_EMAIL: "nobody@example.com" });
    assert.equal(refused.code, 1);
  });
});
