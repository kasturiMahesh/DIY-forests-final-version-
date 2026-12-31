// ADMIN_TWO_STEP=off: admins sign in with the password only, while the database role check, the audit log and the
// admin scripts keep working. Switching back on: enrolments made earlier still work. (The rest of the two-step
// behaviour, with the switch on, is in tests/admin-two-factor.test.ts.)
import { cleanup, makeUser, prisma, resetDb, uniq } from "./helpers";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import type { JWT } from "@auth/core/jwt";
import type { Session } from "next-auth";
import { NextResponse } from "next/server";
import {
  adminLookupFor,
  requireAdminAction,
  requireAdminApi,
  setAdminSessionForTests,
} from "../lib/admin";
import {
  confirmSetup,
  pendingSetup,
  resetTwoFactor,
  secondStepState,
  startAdminSignIn,
  verifySecondStep,
} from "../lib/admin-two-factor";
import { formatAdminList, listAdmins, removeAdmin } from "../lib/admin-manage";
import { refreshAuthToken } from "../lib/auth-token";
import { base32Decode, totpCode, totpStep } from "../lib/totp";

const setSwitch = (v: "on" | "off" | undefined) => {
  if (v === undefined) delete process.env.ADMIN_TWO_STEP;
  else process.env.ADMIN_TWO_STEP = v;
};

beforeEach(async () => {
  await resetDb();
  setSwitch("off");
});
afterEach(() => {
  setSwitch("on"); // what tests/env.ts sets for every other test
  setAdminSessionForTests(undefined);
});
after(cleanup);

const allowAll = async () => true;

async function makeAdmin() {
  const u = await makeUser(`${uniq("admin")}@example.com`);
  return prisma.user.update({ where: { id: u.id }, data: { role: "ADMIN" } });
}

/** What the session callback in lib/auth.ts builds from a token. */
const sessionFrom = (t: JWT): Session => ({
  user: { id: t.id!, role: t.role!, email: "x@example.com" },
  adminSignInId: t.adminSignInId,
  expires: new Date(Date.now() + 3_600_000).toISOString(),
});

/** A password sign-in, as the Auth.js jwt callback sees it. */
const signIn = (u: { id: string; email: string; role: "ADMIN" | "CUSTOMER" }) =>
  refreshAuthToken({}, { id: u.id, email: u.email, role: u.role });

const status = (r: unknown) => (r instanceof NextResponse ? r.status : 200);

describe("ADMIN_TWO_STEP=off", () => {
  it("an admin gets in with the password only; no AdminSignIn row; the sign-in is still audited", async () => {
    for (const value of ["off", undefined] as const) {
      setSwitch(value); // unset means off
      const admin = await makeAdmin();
      const t = await signIn(admin);
      assert.ok(t);
      assert.equal(t.adminSignInId, undefined);
      assert.equal(await prisma.adminSignIn.count({ where: { userId: admin.id } }), 0);

      const who = await adminLookupFor(sessionFrom(t));
      assert.equal(who.state, "admin");
      setAdminSessionForTests(sessionFrom(t));
      const api = await requireAdminApi();
      assert.equal(status(api), 200);
      assert.equal((await requireAdminAction()).id, admin.id);
      assert.ok(await refreshAuthToken({ ...t }), "later requests keep the session");

      const audit = await prisma.adminAuditLog.findMany({ where: { actorId: admin.id } });
      assert.equal(audit.length, 1);
      assert.equal(audit[0].action, "SIGN_IN");
      assert.equal(audit[0].actorEmail, admin.email);
      assert.match(audit[0].detail ?? "", /Password only/);
    }
  });

  it("a non-admin is still refused (403), and nobody signed in gets 401", async () => {
    const customer = await makeUser();
    const t = await signIn({ ...customer, role: "CUSTOMER" });
    assert.equal((await adminLookupFor(sessionFrom(t!))).state, "not-admin");
    setAdminSessionForTests(sessionFrom(t!));
    assert.equal(status(await requireAdminApi()), 403);
    await assert.rejects(requireAdminAction(), /Not authorized/);
    // A customer token that claims ADMIN: the role comes from the database, not the token.
    setAdminSessionForTests({ ...sessionFrom(t!), user: { id: customer.id, role: "ADMIN" } });
    assert.equal(status(await requireAdminApi()), 403);
    setAdminSessionForTests(null);
    assert.equal(status(await requireAdminApi()), 401);
    assert.equal(await prisma.adminAuditLog.count(), 0, "customer sign-ins are not audited");
  });

  it("a demoted admin is locked out on the next request", async () => {
    const admin = await makeAdmin();
    await makeAdmin(); // removeAdmin keeps the last admin
    const t = (await signIn(admin))!;
    setAdminSessionForTests(sessionFrom(t));
    assert.equal(status(await requireAdminApi()), 200);

    // The database role check alone (the token still says ADMIN).
    await prisma.user.update({ where: { id: admin.id }, data: { role: "CUSTOMER" } });
    assert.equal((await adminLookupFor(sessionFrom(t))).state, "not-admin");
    assert.equal(status(await requireAdminApi()), 403);
    await assert.rejects(requireAdminAction(), /Not authorized/);

    // admin:remove also signs the session out.
    await prisma.user.update({ where: { id: admin.id }, data: { role: "ADMIN" } });
    assert.equal(status(await requireAdminApi()), 200);
    await new Promise((r) => setTimeout(r, 5));
    assert.equal((await removeAdmin(prisma, admin.email)).action, "removed");
    assert.equal(status(await requireAdminApi()), 403);
    assert.equal(await refreshAuthToken({ ...t }), null, "signed out");
  });

  it("the two-step API answers 404", async () => {
    const { POST } = await import("../app/api/account/two-factor/route");
    const res = await POST(
      new Request("http://localhost:3000/api/account/two-factor", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: "123456" }),
      }),
    );
    assert.equal(res.status, 404);
  });

  it("admin:reset-2fa and admin:list still work", async () => {
    const admin = await makeAdmin();
    const lines = formatAdminList(await listAdmins(prisma));
    assert.ok(lines.some((l) => l.includes(admin.email) && /\soff$/.test(l)));
    assert.deepEqual(await resetTwoFactor(admin.email), {
      action: "reset",
      email: admin.email,
      wasEnabled: false,
    });

    const root = path.resolve(__dirname, "..");
    const out = await new Promise<{ code: number; out: string }>((resolve) =>
      execFile(
        process.execPath,
        [
          path.join(root, "node_modules/tsx/dist/cli.mjs"),
          path.join(root, "scripts/admin-reset-2fa.ts"),
        ],
        {
          cwd: root,
          env: { ...process.env, ADMIN_TWO_STEP: "off", ADMIN_EMAIL: admin.email },
          timeout: 60_000,
        },
        (err, stdout, stderr) =>
          resolve({
            code: err ? Number((err as { code?: number }).code ?? 1) : 0,
            out: stdout + stderr,
          }),
      ),
    );
    assert.equal(out.code, 0, out.out);
    assert.match(out.out, /sessions are signed out/);
  });
});

describe("switching ADMIN_TWO_STEP back on", () => {
  it("existing enrolments still work; sessions from while it was off must sign in again", async () => {
    // Enrolled while it was on.
    setSwitch("on");
    const T0 = new Date(Date.now() - 10 * 60_000);
    const admin = await makeAdmin();
    const first = await startAdminSignIn(admin.id, { now: T0 });
    const setup = (await pendingSetup(admin.id))!;
    const code = (when: Date, offset = 0) =>
      totpCode(base32Decode(setup.secret), totpStep(when.getTime()) + offset);
    assert.ok((await confirmSetup(admin.id, first, code(T0), { now: T0, allow: allowAll })).ok);

    // Off: the password alone; nothing about the enrolment is touched.
    setSwitch("off");
    const offToken = (await signIn(admin))!;
    assert.equal((await adminLookupFor(sessionFrom(offToken))).state, "admin");
    const row = await prisma.user.findUniqueOrThrow({ where: { id: admin.id } });
    assert.ok(row.totpEnabledAt && row.totpSecretEnc);
    assert.equal(await prisma.adminRecoveryCode.count({ where: { userId: admin.id } }), 10);

    // On again: the token from while it was off has no AdminSignIn: signed out.
    setSwitch("on");
    assert.equal(await refreshAuthToken({ ...offToken }), null);
    assert.equal((await adminLookupFor(sessionFrom(offToken))).state, "second-step");

    // The next sign-in asks for a code (not setup), and the same authenticator still works.
    const onToken = (await signIn(admin))!;
    assert.ok(onToken.adminSignInId);
    assert.deepEqual(await secondStepState(admin.id, onToken.adminSignInId), { state: "code" });
    const now = new Date();
    const ok = await verifySecondStep(admin.id, onToken.adminSignInId!, code(now), {
      now,
      allow: allowAll,
    });
    assert.ok(ok.ok);
    assert.equal((await adminLookupFor(sessionFrom(onToken))).state, "admin");
  });
});
