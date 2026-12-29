// AdminAuditLog: every admin action, admin sign-in and admin script writes one entry; Admin -> Activity reads the
// latest 200. The real server actions (app/admin/actions.ts) are called with a test session for the admin gate.
import {
  cleanup,
  DAY,
  makeConfirmedBooking,
  makeSession,
  makeUser,
  prisma,
  resetDb,
  uniq,
} from "./helpers";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import type { Session } from "next-auth";

// The server actions call revalidatePath() (needs Next's request store) and after() (runs after the response).
// Outside Next, stand in for both, before the actions are loaded: revalidatePath does nothing, after() collects.
const req = createRequire(__filename);
const afterWork: (() => unknown)[] = [];
function stub(id: string, exports: object) {
  const file = req.resolve(id);
  req.cache[file] = { id: file, filename: file, loaded: true, exports } as never;
}
stub("next/cache", { revalidatePath() {}, revalidateTag() {} });
stub("next/server", { ...req("next/server"), after: (fn: () => unknown) => afterWork.push(fn) });

import { setAdminSessionForTests } from "../lib/admin";
import {
  ACTIVITY_LIMIT,
  CLI_ACTOR,
  listAdminActivity,
  recordAdminAction,
} from "../lib/admin-audit";
import { removeAdmin } from "../lib/admin-manage";
import {
  confirmSetup,
  pendingSetup,
  resetTwoFactor,
  startAdminSignIn,
  verifySecondStep,
} from "../lib/admin-two-factor";
import { base32Decode, totpCode, totpStep } from "../lib/totp";

beforeEach(async () => {
  await resetDb();
  afterWork.length = 0;
});
afterEach(() => setAdminSessionForTests(undefined));
after(cleanup);

const allowAll = async () => true;
const actions = () => import("../app/admin/actions");

async function makeAdmin() {
  const u = await makeUser(`${uniq("admin")}@example.com`);
  return prisma.user.update({ where: { id: u.id }, data: { role: "ADMIN" } });
}

/** Signs `admin` in for the admin gate: verified (both steps done) unless `verified` is false. */
async function actAs(admin: { id: string }, verified = true) {
  const signInId = await startAdminSignIn(admin.id);
  if (verified)
    await prisma.adminSignIn.update({ where: { id: signInId }, data: { verifiedAt: new Date() } });
  const session: Session = {
    user: { id: admin.id, role: "ADMIN" },
    adminSignInId: signInId,
    expires: new Date(Date.now() + 3_600_000).toISOString(),
  };
  setAdminSessionForTests(session);
}

/** Runs a server action; returns where it redirected to (actions end with redirect()). */
async function run(fn: (fd: FormData) => Promise<unknown>, fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  try {
    await fn(fd);
    return null;
  } catch (err) {
    const digest = (err as { digest?: string }).digest ?? "";
    if (!digest.startsWith("NEXT_REDIRECT")) throw err;
    return decodeURIComponent(digest.split(";")[2]);
  }
}

const entries = () => prisma.adminAuditLog.findMany({ orderBy: { createdAt: "asc" } });

describe("admin actions are recorded", () => {
  it("support status, session create/edit/close, booking and event reviewed, refund retry", async () => {
    const admin = await makeAdmin();
    await actAs(admin);
    const a = await actions();

    const sr = await prisma.supportRequest.create({
      data: {
        name: "Customer",
        email: "c@example.com",
        topic: "OTHER",
        message: "Help please, my booking.",
      },
    });
    assert.match(
      (await run(a.setSupportRequestStatus, { id: sr.id, to: "RESOLVED" }))!,
      /notice=Marked as resolved/,
    );

    const start = new Date(Date.now() + 10 * DAY);
    const ist = new Date(start.getTime() + 5.5 * 3600_000).toISOString().slice(0, 16);
    const form = {
      title: "Audit webinar",
      startsAt: ist,
      capacity: "30",
      priceInr: "149",
      priceUsd: "9.99",
    };
    await run(a.createSession, form);
    const created = await prisma.webinarSession.findFirstOrThrow({
      where: { title: "Audit webinar" },
    });
    await run(a.updateSession, { ...form, id: created.id, capacity: "35" });
    await run(a.setSessionStatus, { id: created.id, to: "CLOSED" });

    const u = await makeUser();
    const s = await makeSession(new Date(Date.now() + 7 * DAY));
    const flagged = await makeConfirmedBooking(u.id, s.id);
    await prisma.booking.update({
      where: { id: flagged.id },
      data: { flaggedForReview: true, flagReason: "x" },
    });
    await run(a.markBookingReviewed, { id: flagged.id, returnTo: "/admin/bookings" });
    const ev = await prisma.paymentWebhookEvent.create({
      data: {
        razorpayEventId: "evt_audit1",
        eventType: "payment.captured",
        payload: {},
        flaggedForReview: true,
      },
    });
    await run(a.markEventReviewed, { id: ev.id });
    await run(a.retryBookingRefund, { id: flagged.id });

    const log = await entries();
    assert.deepEqual(
      log.map((e) => e.action),
      [
        "SUPPORT_STATUS",
        "SESSION_CREATE",
        "SESSION_UPDATE",
        "SESSION_STATUS",
        "BOOKING_REVIEWED",
        "EVENT_REVIEWED",
        "REFUND_RETRY",
      ],
    );
    for (const e of log) {
      assert.equal(e.actorId, admin.id);
      assert.equal(e.actorEmail, admin.email);
    }
    assert.equal(log[0].supportRequestId, sr.id);
    assert.equal(log[0].detail, "Resolved");
    assert.equal(log[1].webinarSessionId, created.id);
    assert.match(
      log[1].detail!,
      /"Audit webinar" · starts .* · 30 seats · INR 149\.00 \/ USD 9\.99/,
    );
    assert.match(log[2].detail!, /35 seats/);
    assert.equal(log[3].detail, "Closed to new bookings");
    assert.equal(log[4].bookingId, flagged.id);
    assert.equal(log[5].detail, "Razorpay event evt_audit1");
    assert.equal(log[6].bookingId, flagged.id);
    assert.equal(log[6].detail, "Result: not retryable");
  });

  it("cancelling a session and refunding everyone", async () => {
    const admin = await makeAdmin();
    await actAs(admin);
    const a = await actions();
    const s = await makeSession(new Date(Date.now() + 7 * DAY));
    await makeConfirmedBooking((await makeUser()).id, s.id);
    await makeConfirmedBooking((await makeUser()).id, s.id);
    await run(a.cancelSessionAndRefundAll, { id: s.id, confirm: "yes" });
    const [e] = await entries();
    assert.equal(e.action, "SESSION_CANCEL_REFUND_ALL");
    assert.equal(e.webinarSessionId, s.id);
    assert.match(e.detail!, /^2 confirmed booking\(s\) cancelled at 100%/);
    assert.equal(afterWork.length, 1, "the refunds go out after the response");
  });

  it("nothing is recorded when nothing changed, or when the admin hasn't done the second step", async () => {
    const admin = await makeAdmin();
    await actAs(admin);
    const a = await actions();
    await run(a.setSupportRequestStatus, { id: "missing", to: "RESOLVED" });
    await run(a.setSessionStatus, { id: "missing", to: "CLOSED" });
    assert.equal((await entries()).length, 0);

    await actAs(admin, false);
    const sr = await prisma.supportRequest.create({
      data: {
        name: "Customer",
        email: "c@example.com",
        topic: "OTHER",
        message: "Help please, my booking.",
      },
    });
    await assert.rejects(
      run(a.setSupportRequestStatus, { id: sr.id, to: "RESOLVED" }),
      /Not authorized/,
    );
    assert.equal(
      (await prisma.supportRequest.findUniqueOrThrow({ where: { id: sr.id } })).status,
      "NEW",
    );
    assert.equal((await entries()).length, 0);
  });
});

describe("admin sign-ins and scripts are recorded", () => {
  it("setup records the setup and the sign-in; later sign-ins say how; wrong codes record nothing", async () => {
    const admin = await makeAdmin();
    const now = new Date();
    const s1 = await startAdminSignIn(admin.id, { now });
    const { secret } = (await pendingSetup(admin.id))!;
    const code = (off: number) => totpCode(base32Decode(secret), totpStep(now.getTime()) + off);
    const setup = await confirmSetup(admin.id, s1, code(0), { now, allow: allowAll });
    assert.ok(setup.ok);

    const s2 = await startAdminSignIn(admin.id, { now });
    assert.equal(
      (await verifySecondStep(admin.id, s2, "000000", { now, allow: allowAll })).ok,
      false,
    );
    assert.ok((await verifySecondStep(admin.id, s2, code(1), { now, allow: allowAll })).ok);
    const s3 = await startAdminSignIn(admin.id, { now });
    assert.ok(
      (
        await verifySecondStep(admin.id, s3, setup.ok ? setup.recoveryCodes![0] : "", {
          now,
          allow: allowAll,
        })
      ).ok,
    );

    const log = await entries();
    assert.deepEqual(
      log.map((e) => [e.action, e.detail]),
      [
        ["TWO_FACTOR_SETUP", "Authenticator added; 10 recovery codes issued"],
        ["SIGN_IN", "Password and authenticator code (first setup)"],
        ["SIGN_IN", "Password and authenticator code"],
        ["SIGN_IN", "Password and a recovery code (9 left)"],
      ],
    );
    assert.ok(log.every((e) => e.actorId === admin.id && e.actorEmail === admin.email));
    const text = JSON.stringify(log);
    assert.ok(!text.includes(secret) && !text.includes(code(1)), "no secret or code in the log");
  });

  it("admin:remove and admin:reset-2fa are recorded as the command line", async () => {
    const keep = await makeAdmin();
    const gone = await makeAdmin();
    await resetTwoFactor(keep.email);
    await removeAdmin(prisma, gone.email);
    const log = await entries();
    assert.deepEqual(
      log.map((e) => e.action),
      ["TWO_FACTOR_RESET", "ADMIN_REMOVED"],
    );
    assert.ok(log.every((e) => e.actorId === null && e.actorEmail === CLI_ACTOR));
    assert.match(log[0].detail!, new RegExp(`^${keep.email.replace(/[.]/g, "\\.")}: `));
    assert.match(log[1].detail!, /is now a customer account/);
    // Refused runs change nothing and record nothing.
    await removeAdmin(prisma, keep.email);
    assert.equal((await entries()).length, 2);
  });
});

describe("Admin -> Activity", () => {
  it(`lists the latest ${ACTIVITY_LIMIT}, newest first; deleting the admin keeps their entries`, async () => {
    const admin = await makeAdmin();
    const base = Date.now() - 1_000_000;
    await prisma.adminAuditLog.createMany({
      data: Array.from({ length: ACTIVITY_LIMIT + 5 }, (_, i) => ({
        actorId: admin.id,
        actorEmail: admin.email,
        action: "SIGN_IN" as const,
        detail: `#${i}`,
        createdAt: new Date(base + i * 1000),
      })),
    });
    const list = await listAdminActivity();
    assert.equal(list.length, ACTIVITY_LIMIT);
    assert.equal(list[0].detail, `#${ACTIVITY_LIMIT + 4}`);
    assert.equal(list[ACTIVITY_LIMIT - 1].detail, "#5");

    await prisma.user.delete({ where: { id: admin.id } });
    const kept = await listAdminActivity(1);
    assert.equal(kept[0].actorId, null);
    assert.equal(kept[0].actorEmail, admin.email, "who did it is kept");
  });

  it("a failed write is logged and never breaks the action that already happened", async () => {
    const broken = {
      adminAuditLog: {
        create: async () => {
          throw new Error("db down");
        },
      },
    } as never;
    const errors: string[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => void errors.push(args.map(String).join(" "));
    try {
      await recordAdminAction({ actor: null, action: "SIGN_IN" }, broken);
    } finally {
      console.error = original;
    }
    assert.match(errors.join("\n"), /could not record SIGN_IN by command line: db down/);
  });

  it("the page is behind the admin gate and only reads", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(req.resolve("../app/admin/activity/page.tsx"), "utf8");
    assert.match(src, /await requireAdminPage\("\/admin\/activity"\)/);
    assert.doesNotMatch(src, /"use server"|<form|action=/);
  });
});
